# TTL HR API — first local slice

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
pnpm --filter @ttl-hr/api bootstrap:admin
pnpm --filter @ttl-hr/api dev
```

The bootstrap command requires a private interactive terminal. It creates an
administrator only when the database has no users, asks for a password without
echoing it, displays a one-time authenticator URI, and requires a valid TOTP code
before saving the account. Do not paste the URI or password into chat or logs.

Required environment variables: `APP_ENV=local`, `APP_ORIGIN`, `API_PORT`,
`DATABASE_URL`, `MFA_ENCRYPTION_KEY`, `CSRF_SECRET`. Generate each encryption key
independently as 32 random bytes encoded in base64. Production also requires
`APP_ENV=production`, HTTPS `APP_ORIGIN`, and `TRUSTED_PROXY_IPS` containing only
the literal IP addresses of the reverse proxy. The API refuses to start in
production without these settings.

## First-slice routes

All routes start with `/api/v1`.

| Method | Route | Result |
|---|---|---|
| GET | `/health` | `{ "status": "ok" }` when PostgreSQL responds; otherwise 503 |
| POST | `/auth/login` | `{email,password,totpCode}` -> `{user,csrfToken}` and HttpOnly session cookie |
| GET | `/auth/session` | Current `{user,csrfToken}` or 401 |
| POST | `/auth/logout` | Requires session cookie, exact `Origin`, and `X-CSRF-Token`; returns 204 |
| GET | `/organization/tree` | Approved 19.05.2026 structure; requires session; 503 outside local mode |

Login errors do not disclose whether an email exists. Ten failed attempts from
the same address or against the same email within 15 minutes trigger HTTP 429.
Session inactivity timeout is 30 minutes and absolute lifetime is 12 hours.
TOTP values are consumed once. Passwords use Argon2id; TOTP secrets are encrypted
with AES-256-GCM. Only session token hashes are saved in PostgreSQL.

## Scope boundary

The current database supports the first administrator and sessions. Fine-grained
role permissions, employee cards, approvals, organization editing, printing,
OpenAPI generation, recovery and multi-admin enrollment belong to later slices.
The approved structure endpoint remains unavailable in production until its
database model and access rules are implemented.
