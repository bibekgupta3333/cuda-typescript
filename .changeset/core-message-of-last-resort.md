---
'@cuda-typescript/core': patch
---

`dispose()` and the backend registry no longer throw when describing an error whose `Object.prototype.toString` throws too (a revoked `Proxy`, a throwing `Symbol.toStringTag`): the description falls back to `<unprintable>`.
