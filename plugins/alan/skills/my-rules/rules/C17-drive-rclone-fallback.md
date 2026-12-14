---
id: drive-rclone-fallback
code: C17
title: Google Drive via connector, else rclone
order: 190
targets: claude codex
detect: rclone
---
### Google Drive: connector first, rclone otherwise

- For a Google Drive upload or lookup, use the Google Drive connector/MCP when it is
  connected. When it is not, use `rclone` on this machine (check `rclone listremotes`)
  instead of asking or driving a browser. Ask only when neither is set up.
