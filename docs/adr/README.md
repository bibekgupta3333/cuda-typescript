# Architecture Decision Records

One file per decision, numbered and never renumbered. To change a decision,
add a new ADR that supersedes the old one. Accepted ADRs are never otherwise
edited. The only allowed edits are:

- the status line: `Superseded by NNNN`, or `Partially superseded by NNNN (scope)`
  when only a named part of the decision changes;
- one `See also:` line under the status, pointing to a proposed ADR under
  review that would change it.

| ADR                                                | Decision                                                                     | Status   |
| -------------------------------------------------- | ---------------------------------------------------------------------------- | -------- |
| [0001](0001-monorepo-pnpm-workspaces.md)           | Monorepo with pnpm workspaces                                                | Accepted |
| [0002](0002-node-26-runtime.md)                    | Develop on Node 26 LTS, support Node >= 24                                   | Accepted |
| [0003](0003-ffi-for-cuda.md)                       | CUDA through koffi FFI with runtime library loading                          | Accepted |
| [0004](0004-native-addon-for-metal.md)             | Metal/MPS through an Objective-C++ N-API addon                               | Accepted |
| [0005](0005-toolchain.md)                          | TypeScript 6.0, ESLint + typescript-eslint, Prettier, Vitest                 | Accepted |
| [0006](0006-kernel-source-per-backend.md)          | One kernel source per backend dialect (MVP)                                  | Accepted |
| [0007](0007-agent-documentation.md)                | `AGENTS.md` + `agents/` as the agent guide                                   | Accepted |
| [0008](0008-async-gpu-synchronization.md)          | GPU waits are Promises; never block the event loop                           | Accepted |
| [0009](0009-cuda-completion-via-host-callbacks.md) | Async execution, completion and failure model (both backends)                | Proposed |
| [0010](0010-fault-injection-harness-placement.md)  | Fault-injection harness: generic plan in test-kit, fakes with their bindings | Accepted |

## Template

```md
# NNNN. Title

- Status: Proposed | Accepted | Superseded by NNNN
- Date: YYYY-MM-DD

## Context

## Decision

## Consequences
```
