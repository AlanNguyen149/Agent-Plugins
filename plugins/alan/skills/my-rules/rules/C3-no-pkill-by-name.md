---
id: no-pkill-by-name
code: C3
title: Never kill processes by name
order: 72
targets: claude codex
detect: Never kill processes by name
---
### Never kill processes by name

- Never stop a process with a name match (`pkill -f <pattern>`, `pkill -x node`,
  `killall`): it can hit other sessions' jobs that run in parallel, and even the shell
  that carries the pattern.
- Find the exact process (`pgrep -af "<specific command line>"`), confirm it is one you
  started, and kill only that PID (plus its own wrapper, such as its `systemd-run`
  scope). Better still: let it finish, then patch.
