---
id: no-em-dash
code: A1
title: No em dash
order: 10
targets: claude codex
detect: Never use the em dash
---
### No em dash

- **Never use the em dash character (U+2014)** in anything you write: replies, files,
  commit messages, docs, code comments. Use a colon, a comma, a period or a plain
  hyphen instead. Avoid the en dash (U+2013) as well.
- Code that has to match the character writes the escape `{{EMDASH_ESCAPE}}`, never the
  literal character.
- Gotcha: an escape typed into a file-writing tool (Write, Edit, a shell heredoc) can
  land in the file as the literal character. When a file must contain the escape, write
  it from a script (Python `chr(92) + "u2014"`), then grep the file for the literal
  character to confirm none landed.
