from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath


def parse_value(value: str):
    value = value.strip()
    if value.upper() == "NULL":
        return None
    if value.startswith("'"):
        output: list[str] = []
        index = 1
        while index < len(value) - 1:
            char = value[index]
            if char == "\\" and index + 1 < len(value) - 1:
                index += 1
                output.append({"n": "\n", "r": "\r", "t": "\t"}.get(value[index], value[index]))
            else:
                output.append(char)
            index += 1
        return "".join(output)
    return int(value) if re.fullmatch(r"-?\d+", value) else value


def table_rows(sql: str, table: str) -> list[dict[str, object]]:
    marker = f"INSERT INTO `{table}`"
    rows: list[dict[str, object]] = []
    search_from = 0
    while (start := sql.find(marker, search_from)) >= 0:
        header_end = sql.find(" VALUES", start)
        end = sql.find(";", header_end)
        columns = re.findall(r"`([^`]+)`", sql[start:header_end])[1:]
        body = sql[header_end + 7 : end]
        tuple_values: list[object] = []
        token: list[str] = []
        quoted = escaped = False
        depth = 0
        for char in body:
            if quoted:
                token.append(char)
                if escaped:
                    escaped = False
                elif char == "\\":
                    escaped = True
                elif char == "'":
                    quoted = False
                continue
            if char == "'":
                quoted = True
                token.append(char)
            elif char == "(":
                depth += 1
                if depth == 1:
                    tuple_values, token = [], []
            elif char == ")":
                depth -= 1
                if depth == 0:
                    tuple_values.append(parse_value("".join(token)))
                    rows.append(dict(zip(columns, tuple_values, strict=True)))
                    token = []
            elif char == "," and depth == 1:
                tuple_values.append(parse_value("".join(token)))
                token = []
            elif depth:
                token.append(char)
        search_from = end + 1
    if not rows:
        raise ValueError(f"No {table} rows found")
    return rows


def staff_number(name: str) -> str | None:
    match = re.search(r"ID(\d+)", name, re.IGNORECASE)
    return str(int(match.group(1))) if match else None


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit or upload legacy employee photographs")
    parser.add_argument("--sql", required=True, type=Path)
    parser.add_argument("--zip", required=True, dest="archive", type=Path)
    parser.add_argument("--apply-url")
    args = parser.parse_args()
    sql_rows = table_rows(args.sql.read_text(encoding="utf-8"), "staff")
    with zipfile.ZipFile(args.archive) as archive:
        images: dict[str, list[zipfile.ZipInfo]] = {}
        unsafe = 0
        for info in archive.infolist():
            path = PurePosixPath(info.filename.replace("\\", "/"))
            if path.is_absolute() or ".." in path.parts:
                unsafe += 1
                continue
            number = staff_number(info.filename)
            if not info.is_dir() and number and path.suffix.lower() in {".jpg", ".jpeg"}:
                images.setdefault(number, []).append(info)
        selected: list[tuple[dict[str, object], zipfile.ZipInfo]] = []
        ambiguous: list[str] = []
        for row in sql_rows:
            number = str(int(str(row["nn"])))
            candidates = images.get(number, [])
            if not candidates:
                continue
            expected = Path(str(row["photo"])).name.casefold() if row.get("photo") else None
            exact = [item for item in candidates if PurePosixPath(item.filename).name.casefold() == expected] if expected else []
            choice = exact[0] if len(exact) == 1 else candidates[0] if len(candidates) == 1 else None
            if choice is None:
                ambiguous.append(number)
            else:
                selected.append((row, choice))
        selected_with_hashes = [(row, info, hashlib.sha256(archive.read(info)).hexdigest())
                                for row, info in selected]
        hash_counts: dict[str, int] = {}
        for _, _, digest in selected_with_hashes:
            hash_counts[digest] = hash_counts.get(digest, 0) + 1
        placeholder_hashes = {digest for digest, count in hash_counts.items() if count > 1}
        uploadable = [(row, info, digest) for row, info, digest in selected_with_hashes
                      if digest not in placeholder_hashes]
        used = {info.filename for _, info, _ in selected_with_hashes}
        report = {"staff_records": len(sql_rows), "archive_images": sum(map(len, images.values())),
                  "archive_employee_ids": len(images), "selected": len(selected),
                  "uploadable_real_photos": len(uploadable),
                  "placeholder_files_excluded": len(selected_with_hashes) - len(uploadable),
                  "placeholder_hashes": len(placeholder_hashes), "ambiguous": len(ambiguous),
                  "unmatched_archive_files": sum(1 for values in images.values() for info in values if info.filename not in used),
                  "unsafe_paths": unsafe}
        if not args.apply_url:
            print(json.dumps(report, ensure_ascii=False))
            return 0 if not unsafe and not ambiguous else 2
        token = os.environ.get("LEGACY_PHOTO_UPLOAD_TOKEN")
        if not token:
            raise RuntimeError("LEGACY_PHOTO_UPLOAD_TOKEN is required")
        counters = {"uploaded": 0, "skipped": 0, "errors": 0, "not_clean": 0}
        failures: list[dict[str, object]] = []
        for row, info, _ in uploadable:
            content = archive.read(info)
            request = urllib.request.Request(args.apply_url, data=content, method="POST", headers={
                "Authorization": f"Bearer {token}", "Content-Type": "image/jpeg",
                "X-Legacy-Source-Key": str(row["public_id"] or row["nn"]),
                "X-File-Name": urllib.parse.quote(PurePosixPath(info.filename).name),
            })
            try:
                result = None
                last_error: Exception | None = None
                for attempt in range(3):
                    try:
                        with urllib.request.urlopen(request, timeout=45) as response:
                            result = json.loads(response.read().decode("utf-8"))
                        break
                    except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as error:
                        last_error = error
                        if attempt < 2:
                            time.sleep(attempt + 1)
                if result is None and shutil.which("curl"):
                    command = ["curl", "--silent", "--show-error", "--fail-with-body", "--retry", "3",
                               "--retry-all-errors", "--max-time", "60", "--request", "POST", args.apply_url,
                               "--header", f"Authorization: Bearer {token}", "--header", "Content-Type: image/jpeg",
                               "--header", f"X-Legacy-Source-Key: {row['public_id'] or row['nn']}",
                               "--header", f"X-File-Name: {urllib.parse.quote(PurePosixPath(info.filename).name)}",
                               "--data-binary", "@-"]
                    completed = subprocess.run(command, input=content, capture_output=True, timeout=240, check=False)
                    if completed.returncode == 0:
                        result = json.loads(completed.stdout.decode("utf-8"))
                    else:
                        last_error = OSError(f"curl exit {completed.returncode}")
                if result is None:
                    raise last_error or RuntimeError("Photo upload failed")
                if result.get("skipped"):
                    counters["skipped"] += 1
                elif result.get("status") == "clean":
                    counters["uploaded"] += 1
                else:
                    counters["not_clean"] += 1
                    failures.append({"staff_number": row["nn"], "status": result.get("status")})
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ConnectionError, OSError,
                    json.JSONDecodeError) as error:
                counters["errors"] += 1
                failures.append({"staff_number": row["nn"], "error": getattr(error, "code", type(error).__name__)})
        print(json.dumps({**report, **counters, "failures": failures}, ensure_ascii=False))
        return 0 if not counters["errors"] and not counters["not_clean"] else 1


if __name__ == "__main__":
    sys.exit(main())
