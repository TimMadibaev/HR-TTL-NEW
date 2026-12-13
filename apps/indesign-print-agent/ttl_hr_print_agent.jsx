/*
 * TTL HR InDesign Print Agent
 * Version: 1.8.2
 *
 * Runs one server-assigned credential-print job in Adobe InDesign on Windows.
 * It intentionally has no HR database credentials, no employee filters and no
 * arbitrary-script execution path. TLS/mTLS transport is delegated to curl.exe.
 */

#target "InDesign"

var TTL_AGENT_VERSION = "1.8.2";
var TTL_CONFIG_PATH = scriptArgument("ttl_config_path") || "C:/ProgramData/TTL-HR-Print/agent.config.json";
var TTL_MAX_FIELD_LENGTH = 240;

function die(message) { throw new Error("TTL HR Print Agent: " + message); }
function scriptArgument(name) {
    try { return trim(app.scriptArgs.getValue(name)); }
    catch (ignore) { return ""; }
}
function notify(message) {
    if (scriptArgument("ttl_silent") !== "1") alert(message);
}
function writeResult(status, message) {
    var path = scriptArgument("ttl_result_path");
    if (!path) return;
    var file = new File(path);
    file.encoding = "UTF-8";
    if (!file.open("w")) return;
    file.write(status + "\n" + message);
    file.close();
}
function own(object, key) { return Object.prototype.hasOwnProperty.call(object, key); }
function trim(value) { return String(value || "").replace(/^\s+|\s+$/g, ""); }
function pad2(value) { return value < 10 ? "0" + value : String(value); }
function isoNow() {
    var date = new Date();
    return date.getUTCFullYear() + "-" + pad2(date.getUTCMonth() + 1) + "-" + pad2(date.getUTCDate()) +
        "T" + pad2(date.getUTCHours()) + ":" + pad2(date.getUTCMinutes()) + ":" + pad2(date.getUTCSeconds()) + "Z";
}

function readUtf8(file) {
    if (!file.exists) die("File not found: " + file.fsName);
    if (!file.open("r")) die("Cannot read: " + file.fsName);
    file.encoding = "UTF-8";
    var text = file.read();
    file.close();
    return text.replace(/^\uFEFF/, "");
}

function writeUtf8(file, text) {
    file.encoding = "UTF-8";
    if (!file.open("w")) die("Cannot write: " + file.fsName);
    file.write(text);
    file.close();
}

function parseJsonFallback(text) {
    var position = 0;
    function invalid(message) { throw new Error(message + " at character " + position); }
    function whitespace() { while (position < text.length && /[\u0009\u000A\u000D\u0020]/.test(text.charAt(position))) position++; }
    function stringValue() {
        var result = "";
        if (text.charAt(position++) !== '"') invalid("Expected string");
        while (position < text.length) {
            var character = text.charAt(position++);
            if (character === '"') return result;
            if (character === "\\") {
                if (position >= text.length) invalid("Unterminated escape");
                var escaped = text.charAt(position++);
                if (escaped === '"' || escaped === "\\" || escaped === "/") result += escaped;
                else if (escaped === "b") result += "\b";
                else if (escaped === "f") result += "\f";
                else if (escaped === "n") result += "\n";
                else if (escaped === "r") result += "\r";
                else if (escaped === "t") result += "\t";
                else if (escaped === "u") {
                    var hex = text.substr(position, 4);
                    if (!/^[0-9A-Fa-f]{4}$/.test(hex)) invalid("Invalid Unicode escape");
                    result += String.fromCharCode(parseInt(hex, 16));
                    position += 4;
                } else invalid("Invalid escape");
            } else {
                if (character.charCodeAt(0) < 32) invalid("Control character in string");
                result += character;
            }
        }
        invalid("Unterminated string");
    }
    function numberValue() {
        var match = text.substring(position).match(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/);
        if (!match) invalid("Invalid number");
        position += match[0].length;
        var number = Number(match[0]);
        if (!isFinite(number)) invalid("Number is not finite");
        return number;
    }
    function arrayValue() {
        var result = [];
        position++;
        whitespace();
        if (text.charAt(position) === "]") { position++; return result; }
        while (position < text.length) {
            result.push(value());
            whitespace();
            var separator = text.charAt(position++);
            if (separator === "]") return result;
            if (separator !== ",") invalid("Expected comma in array");
            whitespace();
        }
        invalid("Unterminated array");
    }
    function objectValue() {
        var result = {};
        var keys = {};
        position++;
        whitespace();
        if (text.charAt(position) === "}") { position++; return result; }
        while (position < text.length) {
            if (text.charAt(position) !== '"') invalid("Expected object key");
            var key = stringValue();
            if (own(keys, key)) invalid("Duplicate object key");
            keys[key] = true;
            whitespace();
            if (text.charAt(position++) !== ":") invalid("Expected colon");
            whitespace();
            result[key] = value();
            whitespace();
            var separator = text.charAt(position++);
            if (separator === "}") return result;
            if (separator !== ",") invalid("Expected comma in object");
            whitespace();
        }
        invalid("Unterminated object");
    }
    function value() {
        whitespace();
        var character = text.charAt(position);
        if (character === '"') return stringValue();
        if (character === "{") return objectValue();
        if (character === "[") return arrayValue();
        if (character === "-" || /[0-9]/.test(character)) return numberValue();
        if (text.substr(position, 4) === "true") { position += 4; return true; }
        if (text.substr(position, 5) === "false") { position += 5; return false; }
        if (text.substr(position, 4) === "null") { position += 4; return null; }
        invalid("Unexpected token");
    }
    var parsed = value();
    whitespace();
    if (position !== text.length) invalid("Trailing content");
    return parsed;
}

function quoteJson(value) {
    return '"' + String(value).replace(/["\\\u0000-\u001F]/g, function (character) {
        var escapes = {'"': '\\"', "\\": "\\\\", "\b": "\\b", "\f": "\\f", "\n": "\\n", "\r": "\\r", "\t": "\\t"};
        if (own(escapes, character)) return escapes[character];
        return "\\u" + ("0000" + character.charCodeAt(0).toString(16)).slice(-4);
    }) + '"';
}

function stringifyJsonFallback(value, stack) {
    if (value === null) return "null";
    if (typeof value === "string") return quoteJson(value);
    if (typeof value === "number") { if (!isFinite(value)) die("Cannot serialize a non-finite number."); return String(value); }
    if (typeof value === "boolean") return value ? "true" : "false";
    if (typeof value !== "object") die("Cannot serialize unsupported JSON value.");
    stack = stack || [];
    for (var stackIndex = 0; stackIndex < stack.length; stackIndex++) if (stack[stackIndex] === value) die("Cannot serialize cyclic JSON.");
    stack.push(value);
    var parts = [];
    if (value instanceof Array) {
        for (var arrayIndex = 0; arrayIndex < value.length; arrayIndex++) parts.push(stringifyJsonFallback(value[arrayIndex], stack));
        stack.pop();
        return "[" + parts.join(",") + "]";
    }
    for (var key in value) if (own(value, key)) parts.push(quoteJson(key) + ":" + stringifyJsonFallback(value[key], stack));
    stack.pop();
    return "{" + parts.join(",") + "}";
}

function parseJson(text, label) {
    try { return typeof JSON !== "undefined" && JSON.parse ? JSON.parse(text) : parseJsonFallback(text); }
    catch (error) { die("Invalid JSON in " + label + ": " + error.message); }
}

function toJson(value) {
    return typeof JSON !== "undefined" && JSON.stringify ? JSON.stringify(value) : stringifyJsonFallback(value, []);
}

function ensureFolder(folder) {
    if (!folder.exists && !folder.create()) die("Cannot create folder: " + folder.fsName);
    return folder;
}

function safeId(value, label) {
    value = String(value || "");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) die("Invalid " + label + ".");
    return value;
}

function safeHttpsUrl(value, label) {
    value = trim(value);
    if (!/^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[^\s"'`<>|^]*)?$/.test(value)) die(label + " must be a safe HTTPS URL.");
    return value;
}

function absoluteFile(value, label) {
    value = trim(value);
    if (!value || value.indexOf("\0") !== -1) die("Invalid " + label + ".");
    var file = new File(value);
    if (!file.exists) die(label + " does not exist: " + file.fsName);
    return file;
}

function commandQuote(value) {
    value = String(value);
    if (/["\r\n\u0000]/.test(value)) die("Unsafe Windows command argument.");
    return '"' + value + '"';
}

function vbString(value) { return '"' + String(value).replace(/"/g, '""') + '"'; }

function runCommandViaVisualBasic(command, ok, failed) {
    var nonce = String(new Date().getTime()) + "-" + String(Math.floor(Math.random() * 1000000));
    var commandFile = new File(Folder.temp.fsName + "/ttl-hr-command-" + nonce + ".cmd");
    var outputFile = new File(Folder.temp.fsName + "/ttl-hr-command-" + nonce + ".log");
    try {
        var batch = "@echo off\r\n(" + "\r\n" + command + "\r\n" +
            "if errorlevel 1 (echo " + failed + ") else (echo " + ok + ")\r\n" +
            ") > " + commandQuote(outputFile.fsName) + " 2>&1\r\n";
        writeUtf8(commandFile, batch);
        var invocation = commandQuote(commandFile.fsName);
        var visualBasic = "CreateObject(\"WScript.Shell\").Run " + vbString(invocation) + ", 0, True";
        app.doScript(visualBasic, ScriptLanguage.VISUAL_BASIC);
        if (!outputFile.exists) die("Windows command did not create its result file.");
        outputFile.encoding = "BINARY";
        if (!outputFile.open("r")) die("Cannot read Windows command result.");
        var output = outputFile.read();
        outputFile.close();
        return output;
    } finally {
        if (commandFile.exists) commandFile.remove();
        if (outputFile.exists) outputFile.remove();
    }
}

function runCommand(command) {
    var ok = "__TTL_COMMAND_OK__";
    var failed = "__TTL_COMMAND_FAILED__";
    var output;
    if (typeof system !== "undefined" && system.callSystem) {
        output = system.callSystem(command + " 2>&1 && echo " + ok + " || echo " + failed);
    } else output = runCommandViaVisualBasic(command, ok, failed);
    if (typeof output !== "string") die("Windows command did not return output.");
    if (output.indexOf(failed) !== -1) die("External command failed. Check the local agent log and network configuration.");
    if (output.indexOf(ok) === -1) die("External command finished without a verifiable status.");
    return output.replace(ok, "");
}

function hashSha256(file) {
    var output = runCommand("certutil -hashfile " + commandQuote(file.fsName) + " SHA256");
    var match = output.match(/\b[A-Fa-f0-9]{64}\b/) || output.match(/(?:[A-Fa-f0-9]{2}\s+){31}[A-Fa-f0-9]{2}/);
    if (!match) die("Cannot calculate SHA-256 for " + file.fsName + ".");
    return match[0].replace(/\s/g, "").toLowerCase();
}

function loadConfig() {
    var cfg = parseJson(readUtf8(new File(TTL_CONFIG_PATH)), "agent configuration");
    if (!cfg || typeof cfg !== "object") die("Configuration must be an object.");
    cfg.api_base_url = safeHttpsUrl(cfg.api_base_url, "api_base_url").replace(/\/$/, "");
    cfg.agent_id = safeId(cfg.agent_id, "agent_id");
    cfg.curl_path = absoluteFile(cfg.curl_path || "C:/Windows/System32/curl.exe", "curl_path");
    cfg.client_cert_type = trim(cfg.client_cert_type || "PEM").toUpperCase();
    if (!/^(?:PEM|P12|SCHANNEL)$/.test(cfg.client_cert_type)) die("client_cert_type must be PEM, P12 or SCHANNEL.");
    if (cfg.client_cert_type === "SCHANNEL") {
        cfg.client_cert_path = trim(cfg.client_cert_path);
        if (!/^(?:CurrentUser|LocalMachine)\\MY\\[A-Fa-f0-9]{40}$/.test(cfg.client_cert_path)) {
            die("Schannel certificate must use CurrentUser\\MY\\<SHA-1 thumbprint> or LocalMachine\\MY\\<SHA-1 thumbprint>.");
        }
    } else cfg.client_cert_path = absoluteFile(cfg.client_cert_path, "client_cert_path");
    cfg.client_key_path = cfg.client_cert_type === "PEM" ? absoluteFile(cfg.client_key_path, "client_key_path") : null;
    cfg.tls_revocation_mode = trim(cfg.tls_revocation_mode || "STRICT").toUpperCase();
    if (!/^(?:STRICT|BEST_EFFORT)$/.test(cfg.tls_revocation_mode)) {
        die("tls_revocation_mode must be STRICT or BEST_EFFORT.");
    }
    cfg.ca_bundle_path = absoluteFile(cfg.ca_bundle_path, "ca_bundle_path");
    cfg.access_token_path = absoluteFile(cfg.access_token_path, "access_token_path");
    cfg.template_root = ensureFolder(new Folder(trim(cfg.template_root)));
    cfg.workspace_root = ensureFolder(new Folder(trim(cfg.workspace_root)));
    cfg.template_manifest = absoluteFile(cfg.template_manifest, "template_manifest");
    if (!cfg.pdf_max_bytes || cfg.pdf_max_bytes < 1024 || cfg.pdf_max_bytes > 52428800) die("pdf_max_bytes must be between 1 KB and 50 MB.");
    return cfg;
}

function curlBase(cfg) {
    var certificate;
    if (cfg.client_cert_type === "SCHANNEL") certificate = " --cert " + commandQuote(cfg.client_cert_path);
    else if (cfg.client_cert_type === "P12") certificate = " --cert-type P12 --cert " + commandQuote(cfg.client_cert_path.fsName);
    else certificate = " --cert " + commandQuote(cfg.client_cert_path.fsName) + " --key " + commandQuote(cfg.client_key_path.fsName);
    var revocation = cfg.tls_revocation_mode === "BEST_EFFORT" ? " --ssl-revoke-best-effort" : "";
    return commandQuote(cfg.curl_path.fsName) +
        " --proto \"=https\" --tlsv1.2 --fail-with-body --silent --show-error" +
        revocation +
        " --connect-timeout 15 --max-time 90" +
        " --cacert " + commandQuote(cfg.ca_bundle_path.fsName) +
        certificate +
        " -H @" + commandQuote(cfg.access_token_path.fsName) +
        " -H " + commandQuote("X-TTL-Agent-ID: " + cfg.agent_id) +
        " -H " + commandQuote("X-TTL-Agent-Version: " + TTL_AGENT_VERSION);
}

function curlGet(cfg, url, outputFile) {
    safeHttpsUrl(url, "request URL");
    if (outputFile.exists && !outputFile.remove()) die("Cannot replace HTTPS response file.");
    runCommand(curlBase(cfg) + " -o " + commandQuote(outputFile.fsName) + " " + commandQuote(url));
    if (!outputFile.exists) die("HTTPS request did not create response file.");
}

function curlGetPhoto(cfg, url, token, outputFile) {
    safeHttpsUrl(url, "photo download URL");
    token = String(token || "");
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) die("Photo download token is invalid.");
    if (outputFile.exists && !outputFile.remove()) die("Cannot replace HTTPS response file.");
    runCommand(curlBase(cfg) + " -H " + commandQuote("X-TTL-Photo-Token: " + token) +
        " -o " + commandQuote(outputFile.fsName) + " " + commandQuote(url));
    if (!outputFile.exists) die("HTTPS request did not create photo file.");
}

function curlPostEmpty(cfg, url, outputFile) {
    safeHttpsUrl(url, "request URL");
    if (outputFile.exists && !outputFile.remove()) die("Cannot replace HTTPS response file.");
    runCommand(curlBase(cfg) + " -X POST -H " + commandQuote("Content-Length: 0") +
        " -o " + commandQuote(outputFile.fsName) + " " + commandQuote(url));
    if (!outputFile.exists) die("HTTPS request did not create response file.");
}

function curlUploadResult(cfg, url, metadataFile, pdfFile) {
    var command = curlBase(cfg) + " -X POST" +
        " -F " + commandQuote("metadata=@" + metadataFile.fsName + ";type=application/json");
    if (pdfFile) command += " -F " + commandQuote("pdf=@" + pdfFile.fsName + ";type=application/pdf");
    command += " " + commandQuote(url);
    return runCommand(command);
}

function sameApiOrigin(cfg, url) {
    var origin = cfg.api_base_url.match(/^(https:\/\/[^\/]+)/i);
    return !!origin && String(url).indexOf(origin[1] + "/") === 0;
}

function loadManifest(cfg) {
    var manifest = parseJson(readUtf8(cfg.template_manifest), "template manifest");
    if (!manifest || !manifest.templates || !(manifest.templates instanceof Array)) die("Template manifest must contain templates[].");
    return manifest;
}

function resolveTemplate(cfg, manifest, job) {
    var id = safeId(job.template_id, "template_id");
    var expectedHash = String(job.template_sha256 || "").toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expectedHash)) die("Job has invalid template SHA-256.");
    for (var index = 0; index < manifest.templates.length; index++) {
        var item = manifest.templates[index];
        if (item && item.id === id && item.approved === true) {
            if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.indd$/i.test(String(item.file || ""))) die("Manifest template filename is invalid.");
            var file = new File(cfg.template_root.fsName + "/" + item.file);
            if (!file.exists) die("Approved template is missing: " + item.file);
            var actualHash = hashSha256(file);
            if (actualHash !== expectedHash || actualHash !== String(item.sha256 || "").toLowerCase()) die("Template hash mismatch; refusing to render.");
            if (!item.pdf_preset || !item.required_labels || !(item.required_labels instanceof Array) || !item.photo_labels || !(item.photo_labels instanceof Array)) die("Approved template is incomplete in manifest.");
            return { file: file, entry: item };
        }
    }
    die("No approved template matches the job.");
}

function validateJob(raw) {
    var job = raw && raw.job ? raw.job : raw;
    if (!job || typeof job !== "object") return null;
    if (job.status === "empty") return null;
    job.id = safeId(job.id, "job id");
    job.template_id = safeId(job.template_id, "template_id");
    job.template_sha256 = String(job.template_sha256 || "").toLowerCase();
    if (!job.fields || typeof job.fields !== "object") die("Job fields are missing.");
    for (var key in job.fields) {
        if (own(job.fields, key)) {
            if (!/^ttl\.(?:ru|tg)\.[a-z0-9_]+$/.test(key)) die("Job contains an invalid field key.");
            var value = String(job.fields[key] === null ? "" : job.fields[key]);
            if (value.length > TTL_MAX_FIELD_LENGTH || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) die("Job field is invalid or too long: " + key);
            job.fields[key] = value;
        }
    }
    return job;
}

function fetchNextJob(cfg, folder) {
    var response = new File(folder.fsName + "/next-job.json");
    try {
        curlGet(cfg, cfg.api_base_url + "/api/v1/print-agent/jobs/next", response);
        if (response.length === 0) return null;
        return validateJob(parseJson(readUtf8(response), "next job response"));
    } finally {
        if (response.exists) response.remove();
    }
}

function beginRendering(cfg, job, folder) {
    var response = new File(folder.fsName + "/rendering.json");
    try {
        curlPostEmpty(cfg, cfg.api_base_url + "/api/v1/print-agent/jobs/" + job.id + "/rendering", response);
        var body = parseJson(readUtf8(response), "rendering response");
        if (!body || body.accepted !== true || body.status !== "rendering") die("API did not authorize rendering.");
    } finally {
        if (response.exists) response.remove();
    }
}

function downloadPhoto(cfg, job, folder) {
    if (!job.photo || !job.photo.download_url) return null;
    var url = safeHttpsUrl(job.photo.download_url, "photo download URL");
    if (!sameApiOrigin(cfg, url)) die("Photo URL must belong to the HR API origin.");
    var extension = String(job.photo.extension || "jpg").toLowerCase();
    if (!/^(jpg|jpeg|png|webp)$/.test(extension)) die("Photo extension is not allowed.");
    var file = new File(folder.fsName + "/photo." + extension);
    curlGetPhoto(cfg, url, job.photo.download_token, file);
    if (file.length < 16 || file.length > 5242880) die("Downloaded photo has an invalid size.");
    if (job.photo.sha256 && hashSha256(file) !== String(job.photo.sha256).toLowerCase()) die("Photo hash mismatch.");
    return file;
}

function copyFile(source, target) {
    if (target.exists && !target.remove()) die("Cannot replace " + target.fsName);
    if (!source.copy(target.fsName)) die("Cannot copy template into isolated job workspace.");
}

function removeTree(folder) {
    if (!folder || !folder.exists) return;
    var entries = folder.getFiles();
    for (var index = 0; index < entries.length; index++) {
        if (entries[index] instanceof Folder) removeTree(entries[index]);
        else if (!entries[index].remove()) die("Cannot remove temporary agent file.");
    }
    if (!folder.remove()) die("Cannot remove temporary agent workspace.");
}

function findByLabel(document, label) {
    var matches = [];
    var items = document.allPageItems;
    for (var index = 0; index < items.length; index++) {
        try { if (String(items[index].label) === label) matches.push(items[index]); } catch (ignore) {}
    }
    return matches;
}

function replaceTextFrames(document, label, value) {
    var matches = findByLabel(document, label);
    if (matches.length === 0) die("Template has no text frame labelled " + label + ".");
    for (var index = 0; index < matches.length; index++) {
        try { matches[index].contents = value; }
        catch (error) { die("Cannot fill " + label + ": " + error.message); }
    }
}

function placeQrCode(cfg, document, label, value) {
    var url = safeHttpsUrl(value, label);
    if (!sameApiOrigin(cfg, url)) die("QR URL must belong to the HR API origin.");
    var matches = findByLabel(document, label);
    if (matches.length === 0) die("Template has no QR frame labelled " + label + ".");
    for (var index = 0; index < matches.length; index++) {
        try {
            while (matches[index].graphics.length > 0) matches[index].graphics[0].remove();
            matches[index].createHyperlinkQRCode(url);
        } catch (error) { die("Cannot create QR code in " + label + ": " + error.message); }
    }
}

function placePhoto(document, photo, labels) {
    if (!photo) return;
    var count = 0;
    for (var labelIndex = 0; labelIndex < labels.length; labelIndex++) {
        var matches = findByLabel(document, labels[labelIndex]);
        if (matches.length === 0) die("Job has a photo but template has no frame labelled " + labels[labelIndex] + ".");
        for (var index = 0; index < matches.length; index++) {
            var frame = matches[index];
            try {
                while (frame.graphics.length > 0) frame.graphics[0].remove();
                frame.place(photo);
                frame.fit(FitOptions.FILL_PROPORTIONALLY);
                frame.fit(FitOptions.CENTER_CONTENT);
                count++;
            } catch (error) { die("Cannot place photo: " + error.message); }
        }
    }
    if (count === 0) die("Job has a photo but no approved photo frame was found.");
}

function assertPreflight(document, requiredLabels) {
    var index;
    for (index = 0; index < requiredLabels.length; index++) {
        if (findByLabel(document, requiredLabels[index]).length === 0) die("Required template label is absent: " + requiredLabels[index]);
    }
    for (var pageIndex = 0; pageIndex < document.pages.length; pageIndex++) {
        var frames = document.pages[pageIndex].textFrames;
        for (index = 0; index < frames.length; index++) {
            if (frames[index].overflows) die("Template has overset text on page " + (pageIndex + 1) + ".");
        }
    }
}

function renderJob(cfg, job, template, folder, photo) {
    var indd = new File(folder.fsName + "/credential.indd");
    var pdf = new File(folder.fsName + "/credential.pdf");
    copyFile(template.file, indd);
    if (pdf.exists && !pdf.remove()) die("Cannot replace stale PDF in job workspace.");
    var document = null;
    try {
        document = app.open(indd);
        for (var field in job.fields) if (own(job.fields, field)) {
            if (/\.qr_url$/.test(field)) placeQrCode(cfg, document, field, job.fields[field]);
            else replaceTextFrames(document, field, job.fields[field]);
        }
        placePhoto(document, photo, template.entry.photo_labels);
        assertPreflight(document, template.entry.required_labels);
        var preset = app.pdfExportPresets.itemByName(String(template.entry.pdf_preset));
        if (!preset.isValid) die("Required PDF preset is not installed: " + template.entry.pdf_preset);
        document.exportFile(ExportFormat.PDF_TYPE, pdf, false, preset);
    } finally {
        if (document) { try { document.close(SaveOptions.NO); } catch (ignore) {} }
    }
    if (!pdf.exists || pdf.length < 5 || pdf.length > cfg.pdf_max_bytes) die("PDF was not created or exceeds the configured size limit.");
    if (!pdf.open("r")) die("Cannot validate generated PDF.");
    pdf.encoding = "BINARY";
    var signature = pdf.read(5);
    pdf.close();
    if (signature !== "%PDF-") die("Generated artifact is not a PDF.");
    return pdf;
}

function postResult(cfg, job, folder, status, pdf, detail) {
    var metadata = new File(folder.fsName + "/result.json");
    var body = { job_id: job.id, status: status, agent_version: TTL_AGENT_VERSION, completed_at: isoNow() };
    if (pdf) { body.pdf_sha256 = hashSha256(pdf); body.pdf_bytes = pdf.length; }
    if (detail) body.detail = String(detail).substring(0, 500);
    writeUtf8(metadata, toJson(body));
    curlUploadResult(cfg, cfg.api_base_url + "/api/v1/print-agent/jobs/" + job.id + "/result", metadata, pdf);
}

function main() {
    var cfg = loadConfig();
    var pollFolder = ensureFolder(new Folder(cfg.workspace_root.fsName + "/poll"));
    var job = fetchNextJob(cfg, pollFolder);
    if (!job) { writeResult("EMPTY", "status=empty"); notify("TTL HR Print Agent: no queued jobs."); return; }
    var jobFolder = new Folder(cfg.workspace_root.fsName + "/job-" + job.id);
    if (jobFolder.exists) removeTree(jobFolder);
    ensureFolder(jobFolder);
    try {
        var template = resolveTemplate(cfg, loadManifest(cfg), job);
        beginRendering(cfg, job, jobFolder);
        var photo = downloadPhoto(cfg, job, jobFolder);
        var pdf = renderJob(cfg, job, template, jobFolder, photo);
        postResult(cfg, job, jobFolder, "pdf_ready", pdf, null);
        writeResult("OK", "job_id=" + job.id + "\nstatus=pdf_ready");
        notify("TTL HR Print Agent: PDF is ready for job " + job.id + ".");
    } catch (error) {
        try { postResult(cfg, job, jobFolder, "failed", null, error.message); } catch (reportError) {}
        writeResult("ERROR", "job_id=" + job.id + "\n" + error.message);
        notify("TTL HR Print Agent failed for job " + job.id + ":\n" + error.message);
    } finally {
        try { removeTree(jobFolder); } catch (cleanupError) {
            notify("TTL HR Print Agent: temporary workspace cleanup failed for job " + job.id + ".");
        }
    }
}

try { main(); }
catch (error) {
    writeResult("ERROR", error.message || String(error));
    notify("TTL HR Print Agent failed:\n" + (error.message || String(error)));
    throw error;
}
