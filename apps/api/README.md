# apps/api

The Whiparc backend: authentication and RBAC, project and canvas storage,
real-time collaboration, the credential vault, the HCL/YAML importer, and the
runner that executes deploy and destroy pipelines. A single Go module.

License: Business Source License 1.1 (see [NOTICE.md](../../NOTICE.md)).
Pull requests here require the [CLA](../../CLA.md).

## Run it

Start the sandbox first (SSH targets, plus LocalStack for AWS targets), then the API:

```bash
docker compose -f sandbox/docker-compose.sandbox.yml up -d   # from the repo root
docker compose up -d localstack                              # from the repo root; AWS targets only
cd apps/api
go run .
```

(`go run .`, not `go run main.go`: the package spans many files.)

- Listens on `PORT` (default `8080`).
- Uses SQLite at `apps/api/data/dev.db` unless `DB_DRIVER=postgres` and
  `DATABASE_URL` are set. No external database is needed for development.
- Does not read `.env` itself; export variables in your shell. See
  [`.env.example`](../../.env.example) for what exists.
- With no mail provider configured, verification and reset links are printed
  to the console.

Or use `npm run dev` at the repository root to start it next to the web app.

Arena cases are loaded from folders, not written through the API. This imports
one case folder, or every case folder inside a directory, then exits:

```bash
go run . arena-import path/to/cases
```

Each folder holds `case.yaml` and `seed.canvas.json`; the format is described at
the top of `arena_import.go`. Case content is not kept in this repository.

Arena players appear under a public handle they pick, never their account name
or email. `GET` and `PATCH /api/arena/me` read and change a player's handle and
leaderboard choice. Points are an append-only ledger (`arena_points`) with the
totals cached on `arena_players`; no endpoint accepts a result, and the code
that awards points (`arena_players.go`) is not reachable from any route yet. If
the cached totals are ever in doubt, this rebuilds them from the ledger and
reports how many players it had to correct:

```bash
go run . arena-recount
```

## Errors

A request that sends `X-Whiparc-Errors: json` gets every error as JSON:

```json
{"error": "Case not found", "code": "CASE_NOT_FOUND", "status": 404, "request_id": "...", "details": {}}
```

Without the header the body is what each handler has always written, which is
usually a plain-text sentence. Every response carries `X-Request-Id`, and each
5xx is logged with it. `errors.go` explains how to give an error its own code.

## Test it

```bash
cd apps/api
go vet ./...
go test ./...
```

Postgres integration tests are skipped unless `TEST_DATABASE_URL` is set; CI
provides a `postgres:16-alpine` service. To run them locally, point it at a
disposable database:

```bash
TEST_DATABASE_URL="postgres://postgres:postgres@localhost:5432/whiparc_test?sslmode=disable" go test ./...
```

## Layout

| Path | What is there |
| :--- | :--- |
| `main.go` | Startup, route registration, deploy handlers |
| `auth.go`, `oauth.go`, `password_*.go`, `email_*.go` | Sessions, social login, passwords, email flows |
| `projects.go`, `teams.go`, `snapshots.go` | Projects, members, canvas state |
| `errors.go` | Error body, error codes, request ids, panic recovery |
| `arena_cases.go`, `arena_import.go` | Arena case catalog: read endpoints and the folder importer |
| `arena_players.go`, `arena_profile.go` | Arena player profile: points ledger and recount, `/api/arena/me` |
| `importer/` | Server-side graph compiler and HCL/YAML/Kubernetes reverse importer |
| `runner/` | Deploy and destroy pipelines, log streaming |
| `vault/` | Credential encryption |
| `db_driver.go`, `migrations.go` | SQLite/Postgres abstraction and numbered migrations |

## Conventions

- Write SQL in SQLite's dialect; `db_driver.go` adapts it for Postgres. Add a
  numbered migration in `migrations.go` for any schema change.
- Add a `*_test.go` case next to any behavior change.
- Never log secrets; the runner scrubs known secrets from streamed output.
- Public endpoints that send mail to a caller-supplied address need abuse
  controls; follow the existing newsletter and contact handlers.
