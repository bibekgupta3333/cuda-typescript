# agents/

Coding agents (Claude Code, Codex, Cursor, Gemini) do much of the work in this
repository. This folder gives them specialist roles and repeatable workflows.
The entry point is always [`AGENTS.md`](../AGENTS.md).

| Path                       | Purpose                                                                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`roles/`](roles/)         | One file per specialist. Frontmatter follows the Claude Code subagent format; `.claude/agents` links here. Other tools read them as plain Markdown. |
| [`workflows/`](workflows/) | Step-by-step procedures every agent (and human) follows                                                                                             |

## Roles

| Role                                                      | Owns                                                             |
| --------------------------------------------------------- | ---------------------------------------------------------------- |
| [core-api-engineer](roles/core-api-engineer.md)           | `packages/core`, `packages/cuda-typescript`, `packages/test-kit` |
| [cuda-backend-engineer](roles/cuda-backend-engineer.md)   | `packages/cuda-bindings`, `packages/cuda`                        |
| [metal-backend-engineer](roles/metal-backend-engineer.md) | `packages/metal` including `native/`                             |
| [reviewer](roles/reviewer.md)                             | Reviews any change against the standards and contracts           |

## Workflows

- [Implement a WBS task](workflows/implement-wbs-task.md)
- [Record a decision (ADR)](workflows/record-decision.md)

To add a role: create `roles/<name>.md` with `name`, `description` and `tools`
frontmatter, then add it to the table above.
