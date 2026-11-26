# TTL HR API — local development slices

NestJS 12 API on `127.0.0.1:3001` in local mode. The web app proxies `/api/v1/*`
to this API and sends browser requests from `APP_ORIGIN` (for example,
`http://localhost:3000`). The API reads the repository root `.env` but does not
override injected environment variables.

## Start

From repository root after `pnpm install` and local PostgreSQL startup:

```text
pnpm --filter @ttl-hr/contracts build
pnpm --filter @ttl-hr/api build
pnpm --filter @ttl-hr/api migrate
pnpm --filter @ttl-hr/api backfill:pii
pnpm --filter @ttl-hr/api bootstrap:admin
pnpm --filter @ttl-hr/api dev
```

The bootstrap command requires a private interactive terminal. It creates an
administrator only when the database has no users, asks for a password without
echoing it, displays a one-time authenticator URI, and requires a valid TOTP code
before saving the account. Do not paste the URI or password into chat or logs.
If an authenticator secret is exposed, run `pnpm --filter @ttl-hr/api rotate:mfa`
in a private interactive terminal. The command verifies the current password and
TOTP, enrolls and verifies a replacement secret, revokes existing sessions, and
records `mfa_rotated` in the authentication audit.

Required environment variables: `APP_ENV=local`, `APP_ORIGIN`, `API_PORT`,
`DATABASE_URL`, `MFA_ENCRYPTION_KEY`, `PII_ENCRYPTION_KEY`, `CSRF_SECRET`. Generate each key
independently as 32 random bytes encoded in base64. Production also requires
`APP_ENV=production`, HTTPS `APP_ORIGIN`, and `TRUSTED_PROXY_IPS` containing only
the literal IP addresses of the reverse proxy. The API refuses to start in
production without these settings.

For host-side local commands, secrets may be read directly from the ignored
`.env`. Docker uses ignored files created by `pnpm secrets:local` and injects
only `*_FILE` paths. Production accepts secret values only from absolute files:
`DATABASE_PASSWORD_FILE`, `MFA_ENCRYPTION_KEY_FILE`, `PII_ENCRYPTION_KEY_FILE`
and `CSRF_SECRET_FILE`; a direct secret environment value fails startup. See
`docs/PRODUCTION_SECRETS_RUNBOOK.md` for ownership, mode `0400`, backup and
rotation rules.

The local PII migration adds encrypted columns for INN and passport fields.
Run `backfill:pii` after `migrate` and before starting the API when a local
database contains older cards. The command converts old plaintext values in
one transaction, then clears the old columns. API startup fails while old
plaintext values remain. A separate `PII_ENCRYPTION_KEY` is required; losing
it makes encrypted fields unrecoverable. The app uses authenticated AES-256-GCM
for field values and keyed lookup digests for duplicate checks. This migration
does not erase older database backups or PostgreSQL WAL files, so the
production data migration and backup retention need a separate reviewed plan.

## First-slice routes

All routes start with `/api/v1`.

| Method | Route | Result |
|---|---|---|
| GET | `/health` | `{ "status": "ok" }` when PostgreSQL responds; otherwise 503 |
| POST | `/auth/login` | `{email,password,totpCode}` -> `{user,csrfToken}` and HttpOnly session cookie |
| GET | `/auth/session` | Current `{user,csrfToken}` or 401 |
| POST | `/auth/logout` | Requires session cookie, exact `Origin`, and `X-CSRF-Token`; returns 204 |
| POST | `/auth/reauth` | `{password}` + session, `Origin` and CSRF; grants 10 minutes for access changes or final decision |
| GET | `/organization/tree` | Approved 19.05.2026 structure with the effective lifecycle status of every branch |
| GET | `/organization/change-requests` | Versioned archive/restore projects for HR, director and platform admin |
| POST | `/organization/change-requests` | HR prepares archive/restore with an effective date and idempotency key |
| POST | `/organization/change-requests/:id/director-decision` | Freshly reauthenticated general director approves by order or rejects |

Login errors do not disclose whether an email exists. Ten failed attempts from
the same address or against the same email within 15 minutes trigger HTTP 429.
Session inactivity timeout is 30 minutes and absolute lifetime is 12 hours.
TOTP values are consumed once. Passwords use Argon2id; TOTP secrets are encrypted
with AES-256-GCM. Only session token hashes are saved in PostgreSQL.

All API routes except `/health` and CORS preflight are additionally protected by
a shared PostgreSQL rate limit. The default is 600 requests per 60 seconds for
one trusted client IP, HTTP method and normalized route. Configure it with
`API_RATE_LIMIT_REQUESTS` and `API_RATE_LIMIT_WINDOW_SECONDS`. A blocked request
returns 429 with `Retry-After` and `X-RateLimit-*` headers. The first block in
each window is recorded in `api_rate_limit_audit_events`; raw session tokens and
request bodies are never stored. `TRUSTED_PROXY_IPS` must contain only the actual
reverse proxy addresses so a client cannot forge its source IP.

Organization lifecycle changes never overwrite the approved snapshot. Approval
closes the previous effective version and creates the next version. An archived
branch and all its descendants are rejected by both personnel-draft and staffing
flows for the requested effective date. Archiving is refused while the branch
still has active or planned appointments; restoration creates another version
and preserves the earlier history.

## Scope boundary

The local database supports administrator, HR, director and manager roles,
candidate/active cards, configurable read permissions for employee data,
hire approvals, and approved completion of a secondary appointment. The policy engine covers employee `work`, `personal`,
and `sensitive` categories. Document access, exports, restricted data,
organization editing, other personnel events, printing, OpenAPI generation, recovery,
and multi-admin enrollment belong to later slices. Employee, access and
approval routes are enabled locally by default. In production the release owner
must explicitly set `CORE_MODULES_ENABLED=true`; otherwise these routes fail
closed with HTTP 503.

## Local employee draft slice

After applying migrations with `pnpm --filter @ttl-hr/api migrate`, an authorized
operator can create an HR specialist locally with `pnpm --filter @ttl-hr/api
provision:hr` in a private interactive terminal. This command asks for a
password and TOTP enrollment, and records account creation in the auth audit.
It remains intentionally local-only; production account provisioning requires
the reviewed account-management flow rather than this bootstrap command.

Authenticated local routes: `GET /employees?limit=50&offset=0` returns
`{items,total,limit,offset}`; `GET /employees/:id` returns a candidate card and
planned assignments. `POST /personnel-change-drafts` requires an HR specialist,
exact `Origin`, and `X-CSRF-Token`. It accepts a `hire` project with employee
identity, one primary assignment, zero or more secondary assignments, dates,
FTE and a basis. Assignments reference position IDs from the approved
19.05.2026 snapshot. The server returns 409 `IDENTITY_DUPLICATE` for an existing
INN or passport; it returns 409 `NAME_BIRTH_MATCH` if name and date match until
HR confirms and retries. Confirmation is audited. Each assignment is at most
1.0 FTE and concurrent total is at most 2.0. The employee remains `candidate`,
all appointments remain `planned`, and the change remains `draft` until it is
submitted and approved. All new employee routes return 503 outside local mode.

## Local access and approval slice

Private interactive commands `provision:hr-admin`, `provision:director`, and
`provision:manager` creates an additional role account with password and TOTP
and requires the UUID of an existing employee card. Manager scope is then
derived from that employee's active appointment to an `is_head` staffing slot.
They are disabled outside local mode. Passwords and authenticator secrets are
never included in source or shared logs.

Platform admin sees all employee categories but cannot submit or approve a
personnel event. HR admin and HR specialist see `work`, `personal`, and
`sensitive` employee fields by default. The director sees `work` fields only.
Managers see `work` fields within explicitly mapped branches. An administrator
can add role or user allow/deny rules per employee field category and company
or approved tree branch. Explicit matching deny wins; an unknown branch never
grants access. No rule can remove the platform admin's full read access or
grant final approval to another role. `GET /employees` filters records before
pagination, and `GET /employees/:id` redacts personal/sensitive fields and
returns `visibility`. Each sensitive-card view is audited.
After submission, the general director always receives the work data needed
for the final decision, even if a card-read override denies `work`. The
override still applies to the employee card.

| Method | Route | Result |
|---|---|---|
| GET | `/access/users` | Active users (admin only) |
| GET | `/access/policies` | Explicit policy overrides (admin only) |
| PUT | `/access/policies` | Upsert a policy with `subjectType`, `subjectId`, `category`, `effect`, `scope`, optional `unitId`, and `reason` |
| DELETE | `/access/policies/:id` | Delete a policy with JSON `{reason}` |
| GET | `/access/effective?userId=&employeeId=` | Calculated work/personal/sensitive view rights for a selected employee |
| GET | `/access/managers` | Computed active `is_head` branch managers (read-only) |
| GET | `/personnel-change-drafts` | Role-filtered project queue |
| GET | `/personnel-change-drafts/:id` | Project, assignments, and manager reviews |
| GET | `/employees/:employeeId/appointments/as-of?date=YYYY-MM-DD` | Effective appointment history on a selected date; platform admin may add ISO `recordedAt` to see what was known at that recorded time |
| POST | `/employees/:employeeId/appointments/:appointmentId/end-drafts` | HR creates a draft to end one active secondary appointment with `{effectiveDate,basis}` |
| POST | `/employees/:employeeId/appointments/:appointmentId/transfer-drafts` | HR creates a primary-position transfer with `{positionId,fte,effectiveDate,basis}` |
| POST | `/employees/:employeeId/termination-drafts` | HR prepares termination with `{effectiveDate,basis}`; date is the final working day |
| POST | `/personnel-change-drafts/:id/submit` | HR submits a draft; 409 `MANAGER_UNASSIGNED` when the required reviewer is not mapped |
| POST | `/personnel-change-drafts/:id/manager-decision` | Assigned manager approves or rejects with `{decision,reason?}` |
| POST | `/personnel-change-drafts/:id/director-decision` | General director approves with `{decision:'approve',orderNumber,orderDate}` or rejects with `{decision:'reject',reason}` |

All mutations require exact `Origin` and CSRF. Access changes require a fresh
password reauthentication within 10 minutes and a reason; the final director
decision also requires fresh reauthentication. Policy changes,
reviews, decisions, and sensitive reads are audited. Free-text `basis` is
decision data visible to authorized HR, assigned manager, and director: do not
enter passport, INN, or medical data there.
An intermediate manager rejection records the reason and keeps the draft
pending for the general director. The director can finalize its rejection;
approval after a manager rejection requires a corrected draft and new review.

The approval route is derived from the approved organization tree. A position
directly under the general director needs no duplicate manager step. Other
positions require an administrator to map the immediate parent branch to an
active manager or director occupying the branch's `is_head` staffing slot. A
missing or ambiguous active head appointment blocks submission. A future-dated
approved hire remains `candidate` with planned appointments. Ending a secondary
appointment follows the same manager/director route and never ends the primary
appointment. A primary transfer includes the current and proposed branches in
the review route, ends only the old primary appointment, and activates the new
one on the approved date. A local worker runs at API startup and every minute
to apply due approved hires, secondary-ending events, and primary transfers.
The operation is idempotent under a database lock.

Every appointment insert and state change also appends a full snapshot to
`appointment_state_events`. These snapshots preserve both the effective period
and the time the state was recorded. Ordinary history requests return current
knowledge; the platform-admin-only `recordedAt` query reconstructs the latest
state known by that instant. Backdated orders therefore change effective
history without erasing the earlier recorded state.

An approved termination uses the same manager and director decision endpoints.
Only the manager of the current primary position reviews it; a position directly
under the general director skips the intermediate review. Creation requires an
active employee and no open secondary-ending, transfer, or termination project.
The draft records the affected active and planned appointments. No further
secondary-ending or transfer draft can be opened while termination is pending.
The final director decision requires a fresh reauthentication and order number/date.
The worker applies termination at **23:59:59 Asia/Dushanbe on the final working
day**, closes all captured current assignments, cancels future planned ones,
marks the employee terminated, disables a linked user and deletes all their
sessions in one transaction. Repeated worker runs do not repeat the event.
The dismissal date is stored as the legal final working day. The existing
hire/end/transfer slices still need a single documented interval convention
before any as-of-date reporting or production release. Historical employee cards remain
available to HR according to the same category/branch policies; ordinary
manager branch access no longer grants access after termination.

The local database has no structured labor-contract lifecycle or issued ID-card
records. A document tagged `contract` is only a private attachment. Therefore
this slice does **not** close a contract or revoke a physical/digital ID card;
those cascades and their tests are required before production use.

## Local private-document slice

Set `PRIVATE_DOCUMENT_ROOT` to an absolute directory outside this repository.
The API creates `quarantine` and `clean` subdirectories there and uses random
storage names. In local Docker, start the optional antivirus with
`docker compose --env-file .env -f infra/compose/local.yml --profile documents up -d clamav`.
The API connects to `CLAMD_HOST:CLAMD_PORT` (default `127.0.0.1:3310`). Keep
this unauthenticated ClamAV TCP port on loopback or a private container network.
The service needs its signature database before files can pass scanning.

The local slice accepts PDF, JPEG and PNG up to 20 MB. A document with type
`photo` accepts only JPEG/PNG up to 5 MB. The browser sends
the file as a raw request body with `X-File-Name` (URI encoded),
`X-Document-Type` (`contract`, `order`, `identity`, `photo`, `other`) and optional
`X-Expires-On`. The API checks the extension, declared MIME and file signature,
then scans the bytes with ClamAV `INSTREAM`. A scan error keeps the file in
quarantine with status `error`; an infected file remains in quarantine.
Only status `clean` can be downloaded after checking permissions, size,
signature and SHA-256 again. Documents use the `sensitive` access category.

| Method | Route | Result |
|---|---|---|
| GET | `/employees/:employeeId/documents` | Authorized metadata list; no filesystem path |
| POST | `/employees/:employeeId/documents` | HR upload to quarantine, scan, and return status |
| GET | `/employees/:employeeId/documents/:id/content` | Authorized attachment, only when clean |
| POST | `/employees/:employeeId/documents/:id/archive` | HR archive with JSON `{reason}`; blocks future downloads |
| GET | `/document-scan-alerts` | Open scan-failure alerts for the platform administrator |
| GET | `/employees/:employeeId/photo-consent` | Current explicit photo-publication decision and publishable-photo state |
| POST | `/employees/:employeeId/photo-consent` | HR append-only grant/revoke decision with a required basis |

Upload and archive require Origin and CSRF. Download and archive are audited.
The API never serves the private directory as static content. These routes
remain local-only. The API retries failed scans in the background after one
minute and then five minutes. It also recovers uploads left pending by a process
interruption. After three failed attempts, an administrator alert stays open
until the document is archived; the file cannot be downloaded. DOCX/XLSX,
photo normalization, retention enforcement, monitoring and encrypted off-host
backups are separate production gates.

The public ID endpoint exposes a photo URL only while the latest consent event
is `grant` and a clean photo exists. Revocation immediately removes the photo
from the public card and invalidates pending print-photo access. Print Agent
receives a SHA-256-bound photo URL plus a separate header token valid for ten
minutes and one successful download; the secret never enters the URL. The agent
additionally needs the `print.photos.read_once` scope.

## Controlled employee export slice

The local reporting slice exposes a CSV export with work-category fields only.
It never includes birth dates, INN, passport data, document metadata, or file
paths. Creating a job requires an HR/platform-admin role, exact Origin, CSRF,
and a fresh password reauthentication. The job and its outbox message are
created in one transaction.

| Method | Route | Result |
|---|---|---|
| POST | `/exports` | Queue an idempotent `{employeeStatus,idempotencyKey}` job |
| GET | `/exports` | Owner-visible queue; platform admin can review all jobs |
| GET | `/exports/:id/content` | Authorized encrypted artifact download before expiry |

The local DB worker rechecks access before rendering, writes an AES-256-GCM
envelope under `PRIVATE_DOCUMENT_ROOT/exports`, records SHA-256 and byte size,
and expires the artifact after 24 hours. Download rechecks current access for
every captured employee and invalidates the artifact if access changed. CSV
cells are quoted and formula-like prefixes are neutralized. All lifecycle and
download events are audited. A separate outbox relay and BullMQ worker process
are still required before the production exit gate; the API timer is only the
local development adapter.

## External scoped employee API

Machine-to-machine integrations use a dedicated `integration_clients` service
account and cannot authenticate to the web UI. Register a client only in a
private interactive terminal with `pnpm --filter @ttl-hr/api provision:integration`.
The generated 256-bit bearer token is shown once, stored only as SHA-256 in the
database, expires after at most 90 days, and must never be placed in a URL.

Requests use `Authorization: Bearer …` and `X-TTL-Integration-ID`. The route is
`GET /api/v1/integrations/employees`; it accepts `fields`, `status`, `limit`
(1–100), and an opaque `cursor`. Field `id` is mandatory. The cursor is signed,
bound to the client, requested fields and status filter, and expires after 24
hours. Responses are `private, no-store` and do not expose a total count.

| Scope | Fields |
|---|---|
| `employees.read` | route access and `id` |
| `employees.fields.work` | `fullName`, `status`, `primaryPositionId`, `primaryPositionName`, `totalFte`, `secondaryCount` |
| `employees.fields.personal` | `birthDate` |
| `employees.fields.sensitive` | `inn`, `passportSeries`, `passportNumber` |

Each client also has a required organizational allowlist. `ceo` means the
whole approved tree; a narrower unit or position limits the SQL result before
pagination. Unknown fields, missing scopes, altered/cross-query cursors and
invalid organization configuration fail closed. Successful and denied calls
are written to `integration_audit_events` without bearer tokens or returned
personal values; completed events retain the employee IDs disclosed on that page.
