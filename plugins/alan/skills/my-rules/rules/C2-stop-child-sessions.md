---
id: stop-child-sessions
code: C2
title: Stop child sessions by asking them
order: 64
targets: claude codex
detect: Stopping child sessions
---
### Stopping child sessions

- When the owner says stop, never queue new task messages to children. Message each
  running child (session or sub-agent) to stop itself, with an explicit list: kill only
  its own PIDs, cancel its monitors, start nothing new, write a short STOP STATUS (what
  is intact, what may be half-written, the command to resume), then end.
- Killing a child's processes from outside does not stop it: its scripts start the next
  item, and a message queued earlier wakes it again.
- Afterwards check `ps` for leftovers and tell the owner which files may be incomplete.
