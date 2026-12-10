# cuda-typescript documentation

Every document in the project is listed here. If you add a document, link it here.

## Plan

- [Work Breakdown Structure (WBS)](plan/wbs.md): milestones, tasks, status, risks, open questions

## Architecture

- [Overview](architecture/overview.md): packages, layers, runtime flow, cross-cutting rules
- [Backend contract](architecture/backend-contract.md): core types and how CUDA and Metal map onto them
- [Architecture Decision Records](adr/README.md): numbered decisions

## Research

- [Landscape](research/landscape.md): existing GPU-from-JS projects and the gap
- [NVIDIA cuda-python analysis](research/cuda-python.md): the reference design
- [Apple Metal and MPS](research/apple-metal-mps.md): concept mapping and feasibility probes
- [Metal on GitHub-hosted macOS runners](research/github-macos-metal.md): paravirtual device, compute works, capability gaps (WBS 10.16)
- [Spike S2: Metal completion to Promise](research/spike-metal-completion.md): completion latency, back-pressure, errors, lifetimes, exit and teardown (2026-12-10)
- [Reference repositories](research/reference-repos.md): patterns borrowed from industry monorepos

## Guides

- [Development setup](guides/development-setup.md): tools, commands, layout
- [Testing](guides/testing.md): levels, hardware gating, hardware matrix

## Standards

- [Coding standards](standards/coding-standards.md): 80/20 OOP/functional, DRY, naming, errors, async

## Outside `docs/`

- [`AGENTS.md`](../AGENTS.md): entry point for coding agents; [`agents/`](../agents/README.md) holds roles and workflows
- [`MEMORY.md`](../MEMORY.md): lasting decisions, constraints and gotchas
- [`CHANGELOG.md`](../CHANGELOG.md): repository-level changes (package changelogs come from changesets)
- Package READMEs: `packages/*/README.md`; repository scripts: [`scripts/check-links`](../scripts/check-links/README.md); examples: [`examples/vector-add`](../examples/vector-add/README.md)

## Maintenance rules

1. **Docs change in the same PR as the code.** A PR that changes behavior,
   a public API, a package boundary or a workflow updates the matching doc.
2. **Decisions go in ADRs.** Anything that would make a new contributor ask "why
   is it like this?" gets an ADR in `adr/`. Accepted ADRs are edited only as
   the [ADR rules](adr/README.md) allow (status line and one `See also:` line).
3. **The WBS is the plan of record.** Update task status in the same PR as the
   work.
4. **Research notes carry a date** and record what was verified and how.
   Replace a stale note with a new dated one; don't silently edit it.
5. **Gotchas go in `MEMORY.md`**, with a date and the reason.
6. **One topic, one place.** Link to it instead of copying text (DRY applies
   to docs too).
7. Use relative links so docs work on GitHub and locally. `pnpm check:links`
   (part of `pnpm check`) fails on a relative link or `#anchor` that does not
   resolve; anchors follow GitHub's heading slugs.
