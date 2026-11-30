---
"@critical-path/core": minor
"@critical-path/mcp": minor
"@critical-path/server": patch
---

- **BREAKING** (`@critical-path/core`, `@critical-path/mcp`): require `zod@^4.6.7` to resolve `GHSA-mrhx-c7xc-m3w5` (Zod 3 is unpatched) and generate MCP tool JSON Schemas with Zod 4's built-in `z.toJSONSchema` instead of `zod-to-json-schema`.
- (`@critical-path/server`): generate OpenAPI request/response schemas with Zod 4 `z.toJSONSchema` while preserving the `zod-to-json-schema` fallback for consumer plugins that still pass Zod 3 schemas.
