# Architecture Overview

A map of how Whiparc fits together, aimed at someone reading the code for the
first time. For setup, see [DEVELOPMENT.md](DEVELOPMENT.md); for licensing of
each part, see [NOTICE.md](../NOTICE.md).

## The idea

A project is a **graph**: nodes are infrastructure building blocks (a cloud
target, a Terraform resource, an Ansible task, a Kubernetes object) and edges
express ordering and data flow between them. Everything else in the repo
either edits that graph, turns it into code, or executes the code.

```mermaid
flowchart LR
    subgraph Browser["apps/web (Next.js)"]
        Canvas["Canvas (ReactFlow + Zustand)"]
        Preview["Code Preview / ZIP export"]
        TSC["TypeScript compilers"]
    end
    subgraph API["apps/api (Go)"]
        REST["REST + WebSocket handlers"]
        GoC["importer: graph compiler + HCL/YAML importer"]
        Runner["runner: deploy / destroy pipelines"]
        Vault["vault: encrypted credentials"]
        DB[("SQLite (dev)\nPostgres (hosted)")]
    end
    subgraph Targets["Execution targets"]
        SB["Sandbox: LocalStack + SSH containers"]
        Cloud["Your cloud account"]
    end
    CLI["apps/cli (whiparc)"]

    Canvas --> TSC --> Preview
    Canvas <-->|"projects, autosave, live sync"| REST
    CLI -->|"login, projects, deploy, import"| REST
    REST --> DB
    REST --> GoC --> Runner
    Runner --> Vault
    Runner --> SB
    Runner --> Cloud
    Runner -->|"live logs (WebSocket)"| Canvas
```

## Components

### `apps/web`: workspace, dashboard and marketing site

Next.js 16 App Router with React 19. Each top-level folder under
`apps/web/app/` is a route (`dashboard`, `workspace`, `templates`, `runs`,
`credentials`, `team`, `account`, `docs`, `login`, and so on).

| Path | Role |
| :--- | :--- |
| `app/workspace/page.tsx` | The canvas editor: ReactFlow wiring, drag-and-drop, connections, autosave, run console |
| `app/workspace/LibraryPanelV2.tsx` | The left-hand node library; each entry sets `application/reactflow-*` drag data that the canvas reads on drop |
| `app/components/ReactFlowCanvasNode.tsx`, `canvas/` | Node and edge rendering |
| `app/store/` | Zustand stores: `useCanvasStore` (graph, selection, custom nodes) and `useAuthStore` (session) |
| `app/lib/exportYaml.ts`, `bundleGenerator.ts`, `terraformDefaults.ts` | TypeScript compilers that turn the graph into Terraform, Ansible and Kubernetes files, plus ZIP packaging |
| `app/components/arena/` | Arena screens; `ArenaLanding.tsx` is the home page at `/` |
| `app/docs/DocsPageV2.tsx` | In-app user documentation (including its search index) |

The UI is moving to the "blueprint" design system (`app/components/ui/blueprint.css`
and per-page `*.css` files). Pages ending in `V2` are on it; check a page's
imports before mixing styling approaches.

### `apps/api`: Go API and runner

A single Go `main` package plus a few sub-packages. Routes are registered in
`apps/api/main.go`.

| Area | Where |
| :--- | :--- |
| Auth, sessions, OAuth, email verification, password reset | `auth.go`, `oauth.go`, `email_*.go`, `password_*.go` |
| Projects, members, invitations, canvas state, snapshots | `projects.go`, `teams.go`, `snapshots.go` |
| Real-time collaboration | WebSocket handler at `GET /api/workspace/{projectId}/sync` |
| Graph compilation (server side) | `importer/compiler.go` |
| Reverse import of `.tf` / `.yml` / Kubernetes files | `importer/` (HCL via `hashicorp/hcl`) |
| Deploy and destroy pipelines, live logs | `runner/`, WebSocket at `/api/ws/runs/{id}` |
| Credential encryption | `vault/` |
| Custom node validation | `custom_node_validator.go` |
| Plans, entitlements, billing webhooks | `entitlements.go`, `billing.go` |
| Database abstraction and migrations | `db_driver.go`, `migrations.go` |

Data lives in SQLite for local development and in Postgres for hosted
deployments. `db_driver.go` is the single abstraction point: one
SQLite-dialect schema is the source of truth and a small rebinding layer
adapts queries to Postgres. New raw SQL should be written in SQLite's dialect
(see [DEVELOPMENT.md](DEVELOPMENT.md#testing-against-the-hosted-stack-postgres-locally)).
Schema changes go through numbered migrations in `migrations.go`.

### Two compilers

The graph is compiled in two places:

- In the browser (`apps/web/app/lib/`) for Code Preview and ZIP export.
- On the server (`apps/api/importer/compiler.go`) when a deploy request does
  not carry pre-built files.

When you change how a node type compiles, check both and keep their output
consistent.

### Run flow

1. The workspace (or `whiparc deploy`) calls the deploy endpoint for a project.
2. The API loads the saved canvas, compiles it if needed, resolves credentials
   from the vault, and records a run.
3. `runner.RunPipeline` writes the files to the project's workspace (see
   [Runner workspaces](#runner-workspaces)) and invokes Terraform, Ansible and
   kubectl as needed, scrubbing secrets from the output it streams. Those
   processes get a small allowlisted environment plus the run's own
   credentials, never the API's own environment, and run as a separate account
   where one is configured (see "Runner isolation").
4. Per-node status and log lines stream to the browser over the run
   WebSocket; the final log and status are persisted with the run.

A canvas whose target points at the local sandbox runs against LocalStack
and the SSH containers; any other target needs real credentials configured
for the project.

#### Runner isolation

Deploy files contain content a client controls (Terraform `local-exec`,
Ansible tasks, git hooks), and the runner executes it on the API host. Two
measures limit what that content can reach; neither stops it from executing.

- **Environment.** Every child process is built by `childCommand` in
  `apps/api/runner/env.go`: an allowlist (`PATH`, locale, proxy and CA
  settings, `TF_LOG`) plus the per-run credentials. The API's own secrets
  (JWT, vault key, OAuth and billing keys, database URL) are not passed. A
  test fails if any other file in the package starts a process directly. On
  a local-agent run, Ansible gets a short-lived credential that names one
  project, agent and run, for the SSH proxy command. The deployment-wide
  Gateway secret is never passed to a child.
- **Account.** When the API runs as root and `WHIPARC_RUNNER_USER` names an
  account (the API image creates `runner` and sets it), children run as that
  uid and gid with no supplementary groups, each in its own process group
  that is killed when the command ends. They then cannot read the API's
  environment or memory through `/proc`, signal it, or read files only root
  can. Setting the variable to an account that cannot be used fails the run
  rather than falling back to root, and so does setting it on an API that is
  not root. In Docker, a run with the variable unset logs a warning at its
  start.

Because the runner account owns the project workspaces, the API (root) must not
trust what it finds there. All writes, reads and removals under them go through
`os.Root` (`runner/confined.go`), which refuses symlinks that leave the
directory, and existing files are replaced rather than written through, so a
planted symlink or hard link cannot redirect an API write. Credential files
(cloud key, SSH keys) are written to a per-run directory in the system temp
directory and removed at the end of the run, not into the workspace. The
SQLite files are created `0600`.

What this does not do: the account still has the network, the run's own
credentials and everything it can read as `runner`, and every run uses the same
uid, so a process that escapes its process group (a `setsid` daemon) can
outlive its run and read the credential files of a later one. The shared uid
also means that content run for one project can read and change another
project's workspace, including its Terraform state, and the shared provider
cache. Strong isolation between runs needs a container or VM per run.

### Runner workspaces

Each project has its own workspace under `data/workspace/projects/<id>/`, with
separate `sandbox` and `live` directories. Only one deploy, plan or destroy
can run per project at a time; a second request gets `409 Conflict`. The lock
is held in memory, so run a single API process against a workspace volume.

- `terraform/` holds the applied configuration and local state. It is replaced
  only by a deploy that applies a new `terraform/main.tf`, and it is what
  destroy uses. A deploy that fails before apply, including at `init` or
  `validate`, puts the previous configuration back. Back up this directory: for
  live targets it is the only copy of the Terraform state.
- `plan/` is a scratch directory. A plan never writes the applied
  configuration or any state.
- `ansible/`, `k8s/` and `app/` are rebuilt by every deploy.
- Sandbox state is stored in the `whiparc-state-bucket` bucket under
  `projects/<id>/terraform.tfstate`, and each project uses its own LocalStack
  account.
- Credential files are written to a per-run temporary directory outside the
  workspace.
- S3 bucket names are shared by all sandbox projects, as they are in AWS. A
  second project that creates a bucket with a name already in use fails with
  `BucketAlreadyExists`, so give each bucket node its own name.

This separates projects from one another. It does not sandbox the Terraform,
Ansible or Kubernetes content that a run executes.

### Upgrading from the shared workspace

Earlier versions ran every project in `data/workspace/current`, with one local
state file and one sandbox state object shared by all of them. The API never
assigns that state to a project on its own. While it still holds resources,
Terraform deploys and destroys are refused for projects that applied Terraform
before the upgrade and have no state of their own.

An administrator resolves it once, from inside the API container
(`docker compose exec api ./api-server ...`) or with `go run . ...` in
`apps/api`:

```sh
./api-server legacy-state report
./api-server legacy-state adopt --source local --project <id> --target live
./api-server legacy-state dismiss --source s3
```

- `report` lists the resources in each old state and what the run history says
  about who created them. Stored logs are truncated, so confirm the owner
  before adopting: the chosen project gains control of those resources and can
  read the state, which may contain secrets.
- `adopt` copies a state to one project. `--source` is `local` or `s3`, and
  `--target` is `sandbox` or `live`. It never overwrites existing state, and
  nothing in the old workspace is moved or deleted. If it reports that the
  configuration was not copied, the owner runs Plan, reviews it, deploys once,
  and can then destroy.
- `dismiss` leaves a state unassigned and lifts the restriction for it.

Adoption cannot recover resources that another project's run had already
removed from the shared state. Check the cloud account for those.

### `sandbox`: local DevOps sandbox

`sandbox/docker-compose.sandbox.yml` starts two Ubuntu SSH containers (ports
2222 and 2223). LocalStack (an AWS API mock on port 4566) is the `localstack`
service in the root `docker-compose.yml` and in `docker-compose.hosted.yml`,
not in the sandbox file, so the sandbox and hosted stacks can run side by side
without a port clash. Together they give contributors something to deploy to
without a cloud account. It is a development fixture, not a security boundary.

### `apps/cli`: `whiparc` CLI

A Cobra-based Go program. Command groups:

| Command | Purpose |
| :--- | :--- |
| `login`, `logout` | Authenticate against an API and store or clear the token |
| `projects list`, `create`, `delete` | Manage projects |
| `import` | Parse local `.tf` / `.yml` files and upload them to a project's canvas |
| `deploy` | Execute a project's deployment pipeline |
| `config set <key> <value>` | Persist CLI settings in `~/.whiparc/config.json` |
| `sandbox up`, `status`, `down` | Start, inspect and stop the local sandbox and its Agent (opt-in beta) |
| `sandbox agent install`, `uninstall` | Run the Agent as a persistent OS service |

Installers for each OS live in `installers/` and are built by
`.github/workflows/cli-release.yml`.

### `spikes`

Throwaway experiments, for example the sandbox agent protocol prototype. Not
part of the product; do not depend on it.

## Repository boundaries

`apps/web` and `apps/api` are source-available (BSL 1.1); `apps/cli`,
`sandbox` and `spikes` are MIT. The CLI must not import compiler or
orchestration logic from the BSL-licensed code. See [NOTICE.md](../NOTICE.md).

## Where to start reading

- Adding or changing a node type: `LibraryPanelV2.tsx` (entry),
  `terraformDefaults.ts` and `exportYaml.ts` / `bundleGenerator.ts` (output),
  `importer/compiler.go` (server-side output).
- Adding an API endpoint: register the route in `apps/api/main.go`, add a
  `*_test.go` next to the handler, and a migration if you touch the schema.
- Changing a CLI command: `apps/cli/main.go`, then update the matching
  section of `apps/web/app/docs/DocsPageV2.tsx` as described in
  [DEVELOPMENT.md](DEVELOPMENT.md#cli-releases-and-installers).
