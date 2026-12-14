---
id: title-format
code: A5
title: Session title format Prefix Title Case
order: 50
targets: claude codex
detect: Session title format
---
### Session title format

- **`<Prefix>: <Name1 Name2 Name3 ...>`, every word with a capital first letter.** Every
  session title you set starts with a short prefix, then a colon and a space, then the
  name as Title Case words. The prefix is a step id or a type label (`P4.5`, `Fix`,
  `Docs`, `Setup`), never the project name. The whole title, prefix included, still
  obeys the 30 character limit. Example: `Fix: Login Redirect Loop` (24 characters).
