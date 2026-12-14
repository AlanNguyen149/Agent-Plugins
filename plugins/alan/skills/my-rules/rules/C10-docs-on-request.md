---
id: docs-on-request
code: C10
title: Update project docs only when asked
order: 150
targets: claude codex
detect: project docs only when
---
### Update project docs only when asked

- Do not update project docs (`docs/`, architecture or API docs) as part of every code
  change. Change code and tests; update the docs when the owner asks ("update docs",
  "sync docs", a docs skill).
- In the closing message, say in one short line that the docs were not updated, so the
  owner knows a sync is pending.
