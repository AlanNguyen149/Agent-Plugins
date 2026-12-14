---
id: format-touched-files-only
code: C8
title: Run formatters only on touched files
order: 140
targets: claude codex
detect: formatters only on
---
### Run formatters only on touched files

- Run formatters and auto-fixers (prettier, `eslint --fix`, black, ...) only on the
  exact files the change touched (explicit paths, or `git diff --name-only`), never on
  a whole folder or the whole repo: some files are formatted by hand on purpose.
- Check `git status` before committing for files you did not mean to change.
