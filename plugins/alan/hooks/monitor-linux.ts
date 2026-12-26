import type { EngineInterface } from 'claude-code'

import type { MachineTicks, Memory, ProcessSample, Reading } from './monitor-measure.js'

// The engine lets no mod read /proc/<pid> itself, so one tiny `sh` does, with nothing but
// builtins, and only for this session's processes: a few ms, where `ps` takes 15.

const PAGE_KIB = 4
const RUN_TIMEOUT_MS = 2_000

// A line for each process, the session's own first: the pages it holds alone, its swap,
// whether it is on the GPU, then its `stat`. Shared program files are left out, so the
// pages are what closing it would free. $1 and $2 say whether to look for swap and GPU.
const TREE = `
swap=$1 gpu=$2 pids=$PPID
while [ -n "$pids" ]; do
  below=
  for pid in $pids; do
    [ "$pid" = $$ ] && continue
    { read -r stat </proc/$pid/stat && read -r _ held shared _ </proc/$pid/statm; } 2>/dev/null || continue
    children= swapped=0 driver=0
    { read -r children </proc/$pid/task/$pid/children; } 2>/dev/null
    [ "$swap" = 1 ] && { while read -r key value _; do
      [ "$key" = VmSwap: ] && { swapped=$value; break; }
    done </proc/$pid/status; } 2>/dev/null
    [ "$gpu" = 1 ] && for file in /proc/$pid/fd/*; do
      [ "$file" -ef /dev/nvidiactl ] && { driver=1; break; }
    done
    echo "$((held - shared)) $swapped $driver $stat"
    below="$below $children"
  done
  set -- $below
  pids="$*"
done
`

/** The name in brackets may itself hold spaces and brackets, so the fields count from the last one. */
export const parseTree = (text: string): ProcessSample[] =>
  text.split('\n').flatMap(line => {
    const [, pages, swapKiB, driver, pid, name, rest] = /^(\d+) (\d+) ([01]) (\d+) \((.*)\) (.*)$/.exec(line) ?? []

    if (rest === undefined) {
      return []
    }
    const fields = rest.split(' ').map(Number)
    const at = (index: number) => fields[index] || 0

    return [{
      pid: Number(pid),
      name: name ?? '?',
      ramKiB: Number(pages) * PAGE_KIB,
      swapKiB: Number(swapKiB),
      isOnGpu: driver === '1',
      ownTicks: at(11) + at(12),
      endedTicks: at(13) + at(14),
    }]
  })

export const parseMemory = (meminfo: string): Memory => {
  const mib = (name: string) =>
    Math.round(Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(meminfo)?.[1] ?? 0) / 1024)

  return {
    ramMiB: mib('MemTotal'),
    ramUsedMiB: mib('MemTotal') - mib('MemAvailable'),
    swapMiB: mib('SwapTotal'),
    swapUsedMiB: mib('SwapTotal') - mib('SwapFree'),
  }
}

/** The first line of /proc/stat: user, nice, system, idle, iowait, irq, softirq, steal. */
export const parseMachineTicks = (stat: string): MachineTicks => {
  const ticks = (/^cpu +(.*)$/m.exec(stat)?.[1] ?? '').split(' ').slice(0, 8).map(Number)
  const all = ticks.reduce((sum, one) => sum + one, 0)

  return { all, busy: all - (ticks[3] ?? 0) - (ticks[4] ?? 0) }
}

export const machineCpu = (before: MachineTicks | undefined, after: MachineTicks) =>
  before === undefined || after.all <= before.all
    ? null
    : Math.round(Math.max(0, (after.busy - before.busy) / (after.all - before.all)) * 100)

// `0-15` or `0-3,8-11`.
export const parseCpuList = (text: string) =>
  text
    .trim()
    .split(',')
    .map(range => range.split('-').map(Number))
    .reduce((sum, [first = 0, last = first]) => sum + last - first + 1, 0) || 1

export async function readLinux($: EngineInterface, hasGpu: boolean, isDetailed: boolean): Promise<Reading> {
  const memory = parseMemory(await $.fs.read('/proc/meminfo'))
  const { stdout } = await $.process.run(['sh', '-c', TREE, 'sh', memory.swapUsedMiB > 0 ? '1' : '0', hasGpu ? '1' : '0'], {
    timeoutMs: RUN_TIMEOUT_MS,
  })
  const ticks = isDetailed ? parseMachineTicks(await $.fs.read('/proc/stat')) : undefined

  return { processes: parseTree(stdout), memory, ticks }
}

/** The command line of each process, its arguments cut by NUL. */
export async function linuxCommands($: EngineInterface, pids: number[]) {
  const { stdout } = await $.process.run(['head', '-v', '-c', '400', ...pids.map(pid => `/proc/${pid}/cmdline`)], {
    timeoutMs: RUN_TIMEOUT_MS,
  })
  const parts = stdout.split(/^==> \/proc\/(\d+)\/cmdline <==\n/m)

  return new Map(pids.map(pid => {
    const at = parts.indexOf(String(pid))

    return [pid, at < 0 ? '' : (parts[at + 1] ?? '')]
  }))
}
