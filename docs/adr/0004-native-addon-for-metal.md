# 0004. Metal/MPS through an Objective-C++ N-API addon

- Status: Accepted
- Date: 2026-12-09

## Context

Metal and MPS are Objective-C APIs; there is no flat C ABI to load with FFI.
Options: an Objective-C++ addon, koffi + `objc_msgSend`, or WebGPU (Dawn) on
top of Metal.

## Decision

`@cuda-typescript/metal` contains a small Objective-C++ N-API addon in
`native/` (node-addon-api, node-gyp, ARC on). It exposes a flat set of
handle-based functions; all object-oriented design stays on the TypeScript side.
Ship prebuilds for darwin-arm64 (prebuildify + node-gyp-build). N-API is
ABI-stable, so one binary per arch covers every Node version.

Probe: node-gyp 13 + node-addon-api 8.9 built an addon calling
`MTLCreateSystemDefaultDevice` on Node 26 with Command Line Tools only.

## Consequences

- Contributors on macOS need Xcode Command Line Tools to build from source; users
  get prebuilds.
- The two backends use different native strategies on purpose (FFI for a C
  ABI, an addon for Objective-C). Both sit behind the same core contracts.
- WebGPU stays an option for a future portable backend.
