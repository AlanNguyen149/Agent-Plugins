---
id: no-dev-server
code: C7
title: Never start a dev server without asking
order: 130
targets: claude codex
detect: Never start a dev
---
### Never start a dev server without asking

- Never start a dev or preview server on your own (`npm/bun run dev`, `next dev`,
  `next start`, a preview launch config). Ask the owner first and wait; they may
  already run one.
- Verify with typecheck, tests, lint, build and content checks instead. For an in-app
  check, use the owner's running server only if it is already up, or ask.
- Pass this rule into every spoke brief.
