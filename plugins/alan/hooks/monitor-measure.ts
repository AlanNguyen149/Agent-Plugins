import type { EngineInterface } from 'claude-code'

import type { MonitorProcess } from '../types'

// What one session uses: its own `claude` process and all that descends from it. The
// engine lets no mod read /proc/<pid> itself, so one tiny `sh` does, with nothing but
// builtins, and only for this session's processes: a few ms, where `ps` takes 15.

// Linux counts CPU time in hundredths of a second for every program that asks.
const TICKS_PER_SECOND = 100
const PAGE_KIB = 4
const MAX_LISTED = 8
const RUN_TIMEOUT_MS = 2_000
const GPU_TIMEOUT_MS = 4_000

export type ProcessSample = {
  pid: number
  name: string
  ramKiB: number
  swapKiB: number
  // It holds the NVIDIA driver open. Only then is nvidia-smi worth asking.
  isOnGpu: boolean
  // CPU time of its own, and of the children it has seen end.
  ownTicks: number
  endedTicks: number
}

export type Sample = { at: number; processes: ProcessSample[] }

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

export async function readTree($: EngineInterface, hasSwap: boolean, hasGpu: boolean): Promise<ProcessSample[]> {
  const { stdout } = await $.process.run(['sh', '-c', TREE, 'sh', hasSwap ? '1' : '0', hasGpu ? '1' : '0'], {
    timeoutMs: RUN_TIMEOUT_MS,
  })

  return parseTree(stdout)
}

/**
 * CPU between two samples, in percent of the whole machine. A child that ended counts
 * through its parent, which takes over its time, so short commands are not missed.
 */
export function cpuBetween(before: Sample | undefined, after: Sample, threads: number) {
  const seconds = before === undefined ? 0 : (after.at - before.at) / 1000
  const share = (ticks: number) => (seconds <= 0 ? 0 : Math.max(0, (ticks / TICKS_PER_SECOND / seconds / threads) * 100))
  const earlier = new Map(before?.processes.map(one => [one.pid, one]))
  const sum = (sample: Sample | undefined) =>
    sample?.processes.reduce((ticks, one) => ticks + one.ownTicks + one.endedTicks, 0) ?? 0

  return {
    total: Math.min(100, share(sum(after) - sum(before))),
    of: (one: ProcessSample) => share(one.ownTicks - (earlier.get(one.pid)?.ownTicks ?? 0)),
  }
}

export const parseMemory = (meminfo: string) => {
  const mib = (name: string) =>
    Math.round(Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(meminfo)?.[1] ?? 0) / 1024)

  return {
    ramMiB: mib('MemTotal'),
    ramUsedMiB: mib('MemTotal') - mib('MemAvailable'),
    swapMiB: mib('SwapTotal'),
    swapUsedMiB: mib('SwapTotal') - mib('SwapFree'),
  }
}

export type MachineTicks = { busy: number; all: number }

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

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/**
 * `python3 train.py`, `node vite`: the program and the file it runs. Other arguments
 * are left out, since they may hold a password.
 */
export const labelOf = (name: string, cmdline: string) => {
  const [program = '', ...args] = cmdline.split('\0')

  if (args.some(arg => arg.includes('/shell-snapshots/'))) {
    return `${name} (lệnh của Claude)`
  }
  const isRunner = /^(node|bun|deno|python[\d.]*|ruby|perl|bash|sh|zsh)$/.test(baseName(program))
  const file = isRunner ? args[0] : undefined

  // Only a plain path: after an option, or with spaces, it is code or a value.
  return file !== undefined && /^[\w@./+-]+$/.test(file) && !file.startsWith('-') ? `${name} ${baseName(file).slice(0, 40)}` : name
}

// Names found so far: a process keeps its command line, so it is asked for once.
const labels = new Map<string, string>()
const labelKey = (one: ProcessSample) => `${one.pid} ${one.name}`

async function nameThem($: EngineInterface, processes: ProcessSample[]) {
  const unnamed = processes.filter(one => !labels.has(labelKey(one)))

  if (unnamed.length === 0) {
    return
  }
  const { stdout } = await $.process.run(
    ['head', '-v', '-c', '400', ...unnamed.map(one => `/proc/${one.pid}/cmdline`)],
    { timeoutMs: RUN_TIMEOUT_MS },
  )
  const parts = stdout.split(/^==> \/proc\/(\d+)\/cmdline <==\n/m)

  for (const one of unnamed) {
    const at = parts.indexOf(String(one.pid))
    labels.set(labelKey(one), labelOf(one.name, at < 0 ? '' : (parts[at + 1] ?? '')))
  }
}

/** The heaviest processes, each named from its command line, which only the open pane needs. */
export async function largestOf(
  $: EngineInterface,
  { processes }: Sample,
  cpuOf: (one: ProcessSample) => number,
): Promise<MonitorProcess[]> {
  const root = processes[0]?.pid
  const largest = [...processes].sort((a, b) => b.ramKiB - a.ramKiB).slice(0, MAX_LISTED)
  await nameThem($, largest.filter(one => one.pid !== root))

  return largest.map(one => ({
    pid: one.pid,
    label: one.pid === root ? 'Claude (session này)' : (labels.get(labelKey(one)) ?? one.name),
    ramMiB: Math.round(one.ramKiB / 1024),
    cpu: Math.round(cpuOf(one)),
  }))
}

export type GpuUse = { gpu: number; vramMiB: number }

/** `nvidia-smi pmon`, a row a process; a dash is a zero. The columns differ by driver, so the header names them. */
export const parseGpuProcesses = (text: string, pids: ReadonlySet<number>): GpuUse => {
  const lines = text.split('\n')
  const columns = (lines.find(line => /^#\s*gpu\s/.test(line)) ?? '').slice(1).trim().split(/\s+/)
  const [pid, share, memory] = ['pid', 'sm', 'fb'].map(name => columns.indexOf(name)) as [number, number, number]

  return lines
    .filter(line => !line.startsWith('#'))
    .map(line => line.trim().split(/\s+/))
    .filter(cells => pids.has(Number(cells[pid])))
    .reduce(
      (sum, cells) => ({ gpu: sum.gpu + (Number(cells[share]) || 0), vramMiB: sum.vramMiB + (Number(cells[memory]) || 0) }),
      { gpu: 0, vramMiB: 0 },
    )
}

const NO_GPU: GpuUse = { gpu: 0, vramMiB: 0 }

/** What the session has on the GPU. nvidia-smi is not started unless one of its processes is there. */
export async function readSessionGpu($: EngineInterface, { processes }: Sample): Promise<GpuUse> {
  const onGpu = processes.filter(one => one.isOnGpu)

  if (onGpu.length === 0) {
    return NO_GPU
  }
  const { stdout } = await $.process.run(['nvidia-smi', 'pmon', '-c', '1', '-s', 'um'], { timeoutMs: GPU_TIMEOUT_MS })
  const { gpu, vramMiB } = parseGpuProcesses(stdout, new Set(onGpu.map(one => one.pid)))

  return { gpu: Math.min(100, gpu), vramMiB }
}

/** The whole GPU, for the open pane alone. */
export async function readMachineGpu($: EngineInterface): Promise<GpuUse & { totalMiB: number }> {
  const { stdout } = await $.process.run(
    ['nvidia-smi', '--query-gpu=utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'],
    { timeoutMs: GPU_TIMEOUT_MS },
  )
  const [gpu = 0, vramMiB = 0, totalMiB = 0] = (stdout.split('\n')[0] ?? '').split(',').map(cell => Number(cell) || 0)

  return { gpu, vramMiB, totalMiB }
}
