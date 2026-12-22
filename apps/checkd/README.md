# checkd: the Arena case check engine

The only grader for Whiparc Arena cases. A C++20 gRPC service that takes a
case's checks, the player's canvas graph, the compiled resources and (on a Run)
probes of what was applied, and returns one result per check. It keeps no state
and reads no database, file or network; the same request always gets the same
answer.

The contract is [proto/checks/v1/checks.proto](../../proto/checks/v1/checks.proto).

## Build and run

From the repository root. The image build also runs the unit tests.

```bash
docker build -f apps/checkd/Dockerfile -t whiparc/checkd:dev .
docker run --rm --read-only -p 127.0.0.1:50051:50051 whiparc/checkd:dev
```

The compose files start it as the `checkd` service and point the API at it with
`CHECKD_ADDR=checkd:50051`. It speaks plain text and has no authentication, so
its port must not be published outside the host. Without `CHECKD_ADDR` the API
runs as before and Validate answers that checks are busy.

## Commands

| Command | Does |
| --- | --- |
| `checkd serve [address]` | Serves gRPC and the standard health check. Default `0.0.0.0:50051`. |
| `checkd health [address]` | Exits 0 when the server answers. Used by the container health check. |
| `checkd eval --stdin` | Grades one JSON request without a server. |

`eval` takes an object with `mode` (`load`, `validate` or `run`), `checks`,
`graph`, `resources` and `probes`.

## Rules

A check passes when all its rules do. A field a rule does not know is an error,
so a broken check stops the case import.

| Rule | Fields | Passes when |
| --- | --- | --- |
| `count` | `type`, `min`, `max` | The number of resources of a type is in range. |
| `linked` | `from`, `to`, `all`, `min`, `distinct`, `min_distinct` | Enough `to` nodes have an edge from a `from` node. |
| `property` | `type`, `name`, `path`, `equals`, `in`, `min`, `max` | A compiled value matches on every matching resource. |
| `no_public_port` | `port` | No security group opens the port to the internet. |
| `port_open` | `port`, `instance`, `from_cidr` | Each instance has a group that lets the range reach the port. |
| `cidr_within` | `child`, `parent_key` | Each child block is inside its parent's and siblings do not overlap. |
| `probe` | `probe`, `path`, `equals`, `in`, `min`, `max` | An applied resource has the value. Only in `live` checks. |

## Changing the contract

Edit the `.proto`, then regenerate the Go code in `apps/api/checkspb` with
`sh proto/gen.sh`.
