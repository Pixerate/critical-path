---
"@critical-path/core": minor
"@critical-path/server": minor
"@critical-path/client": minor
"@critical-path/mcp": minor
---

Add MCP attachment tools (`list_attachments`, `get_attachment`, `add_attachment`), `attachments` metadata on `list_comments`, `GET /attachments/:id/content` in `@critical-path/server`, `getAttachmentContent` in `@critical-path/client`, and `readAttachmentBytes` in `@critical-path/core`.

A file that is only an external link is no longer downloaded by the server unless its host is listed in the new `uploads.allowedDownloadHosts` option. This also applies to `readAttachmentText`: if your attachments keep an `https:` URL and no `storageKey`, list the host that serves them.
