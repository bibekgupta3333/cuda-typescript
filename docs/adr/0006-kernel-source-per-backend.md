# 0006. One kernel source per backend dialect (MVP)

- Status: Accepted
- Date: 2026-12-09

## Context

CUDA compiles CUDA C++ (NVRTC); Metal compiles Metal Shading Language
(`newLibraryWithSource`). They look alike but aren't source-compatible.
Translating between them (or from a DSL/WGSL) is a research project of its own.

## Decision

`Program` takes `{ cuda?: string; metal?: string }`. Compiling on a backend
whose dialect is missing throws `UnsupportedKernelLanguageError`, which names the
backend and the dialects that were provided. Examples ship both sources.

## Consequences

- Users write kernels twice for portability. The library adds no magic and no
  hidden translation bugs.
- A portable kernel language (WGSL or a TypeScript DSL to both dialects) is WBS 7.4
  (research). It can be added later without breaking the `Program` API.
