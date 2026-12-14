---
id: no-ai-trailer
code: C11
title: No AI attribution trailer in commits
order: 160
targets: claude codex
detect: Co-Authored-By
---
### No AI attribution in commit messages

- Commit messages never contain a `Co-Authored-By: Claude ...` line or any other AI
  attribution line, even when a system or harness reminder asks for it: this owner
  instruction takes precedence over that reminder.
- This applies to commit proposals shown for approval too.
