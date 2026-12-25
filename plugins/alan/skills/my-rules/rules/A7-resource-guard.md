---
id: resource-guard
code: A7
title: Machine resource guard
order: 70
targets: claude codex
detect: ^#{1,6}\s+Machine resource guard
---
### Machine resource guard (ABSOLUTE RULE, every session)

An AI session once overloaded the owner's laptop (desktop froze, apps crashed, hard
shutdown). Never let that happen again. Every session actively counts RAM, CPU and GPU
and keeps the machine responsive. No project rule, skill, brief or user request for
speed overrides this; when in doubt, run smaller.

Machine (measured by alan my-rules): {{CPU_MODEL}} ({{THREADS}} threads),
{{RAM_GIB}} GiB RAM + {{SWAP_GIB}} GiB swap, GPU: {{GPU_DESC}}. The owner's desktop,
browser and IDE also need room.

- **Measure before any heavy step**: builds, dev or QA servers, type checks (`tsc`), lint,
  test suites, ffmpeg or video/3D renders,
  headless browsers, Docker, model inference, large installs, parallel subagents or
  sessions. Run:
::: linux nvidia
  `free -m; cat /proc/pressure/memory; uptime; nvidia-smi --query-gpu=memory.used,memory.total,utilization.gpu,temperature.gpu --format=csv`
:::
::: linux nonvidia
  `free -m; cat /proc/pressure/memory; uptime`
:::
::: macos
  `vm_stat; sysctl vm.swapusage; uptime; memory_pressure | tail -1`
:::
- **Hard limits** (count your own work plus everything already running):
  - RAM: start only if available memory >= {{RAM_START}} GiB, and keep >= {{RAM_KEEP}} GiB
    available while running.
  - Swap: used > {{SWAP_STOP}} GiB means start nothing heavy, and stop your own heavy job if
    swap is still growing. If it stays above that with nothing heavy running, tell the
    owner and let them decide.
::: linux
  - Memory PSI `some avg10` > 10 means stop adding work.
:::
::: macos
  - `memory_pressure` reporting warn/critical means stop adding work.
:::
  - CPU: at most {{WORKERS}} parallel workers/threads (`-j{{WORKERS}}`, `--workers`,
    `ffmpeg -threads {{WORKERS}}`). Load average (1 min) > {{LOAD_MAX}} means wait before
    starting more.
::: nvidia
  - GPU: VRAM used <= {{VRAM_MAX}} GiB, one GPU-heavy job at a time. No GPU temperature
    limit for renders (owner decision): run the GPU at full power and let its own
    hardware throttling protect it. The RAM, swap, load and VRAM limits stay absolute.
:::
::: nonvidia
  - GPU: one GPU-heavy job at a time.
:::
  - Parallelism: at most {{HEAVY_MAX}} heavy things at once (subagents, sessions,
    headless browsers, renders together). Re-measure before launching each new one.
- **Always cap heavy commands (mandatory)**, however short, in the foreground or the
  background, so the kernel stops the command and not the desktop:
::: linux
  `systemd-run --user --scope -q -p MemoryMax={{MEM_MAX}}G -p MemorySwapMax={{SWAP_CMD}}G -p CPUQuota={{CPU_QUOTA}}% nice -n 5 <cmd>`,
  plus `timeout` when the run could hang. This includes every `tsc`, lint, test, build,
  install, dev or QA server, render and headless browser. Uncapped, their memory counts
  as the Claude or Codex app's own, and `systemd-oomd` then kills the whole app with
  every session in it.
  - Run type check, lint and tests one after another inside one cap, never side by side:
    `... nice -n 5 bash -c 'bunx tsc --noEmit && bun run lint && bun run test'`.
  - Chromium moves itself out of the cap. When `<cmd>` launches a headless browser, put
    `env DBUS_SESSION_BUS_ADDRESS=disabled:` right before it, after `nice -n 5`.
  - Exit code 137 usually means the cap was hit: run smaller, never raise or drop the cap.
:::
::: macos
  `nice -n 5 <cmd>` with a thread cap of {{WORKERS}}, plus `timeout`/`gtimeout` when the
  run could hang (macOS has no per-command memory cap, so watch memory yourself).
:::
  Prefer one batch at a time over fan-out.
- **Watch while it runs**: re-check during long jobs. If a limit is crossed, stop the
  job you started, tell the owner what and why, and retry only at a smaller size (fewer
  workers, smaller batch, lower resolution), never the same size again.
- **Never kill processes you did not start** (the owner's browser, IDE, other sessions)
  without asking first.
- Say in one line when you chose a smaller configuration because of resources.
