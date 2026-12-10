# 0002. Develop on Node 26 LTS, support Node >= 24

- Status: Accepted
- Date: 2026-12-09

## Context

As of 2026-12-09: Node 26 "Lithium" is Active LTS (v26.15.0), 24 "Krypton" is
Maintenance LTS, and 22 reaches end of life around April 2027. Current tooling
(Vitest 5, cmake-js 9, node-gyp 13) requires `^22.22 || ^24.15 || >=26`.

## Decision

- `.node-version` pins `26`; developers use `fnm use` (fnm reads `.node-version`).
- Packages declare `"engines": { "node": ">=24" }`; CI tests Node 24 and 26.
- `.npmrc` sets `engine-strict=true`.

## Consequences

- We can rely on explicit resource management (`using`, `Symbol.dispose`),
  `require(esm)`, and a stable N-API, so packages ship ESM only.
- Since Node 25, corepack is no longer bundled. Install pnpm yourself (see the setup guide).
