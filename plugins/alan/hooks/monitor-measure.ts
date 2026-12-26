import type { EngineInterface } from 'claude-code'

import type { MonitorDetail, MonitorGpu } from '../types'

// What one session uses: its own `claude` process and all that descends from it. The
// engine lets no mod read /proc/<pid> itself, so one tiny `sh` does, with nothing but
// builtins, and only for this session's processes: under 2 ms, where `ps` takes 15.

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
  // CPU time of its own, and of the children it has seen end.
  ownTicks: number
  endedTicks: number
}

export type Sample = { at: number; processes: ProcessSample[] }

// A line for each process, the session's own first: the pages it holds alone, then its
// `stat`. Shared program files are left out, so this is what closing it would free.
const TREE = `
pids=$PPID
while [ -n "$pids" ]; do
  below=
  for pid in $pids; do
    [ "$pid" = $$ ] && continue
    { read -r stat </proc/$pid/stat && read -r _ held shared _ </proc/$pid/statm; } 2>/dev/null || continue
    children=
    { read -r children </proc/$pid/task/$pid/children; } 2>/dev/null
    echo "$((held - shared)) $stat"
    below="$below $children"
  done
  set -- $below
  pids="$*"
done
`

/** The name in brackets may itself hold spaces and brackets, so the fields count from the last one. */
export const parseTree = (text: string): ProcessSample[] =>
  text.split('\n').flatMap(line => {
    const [, pages, pid, name, rest] = /^(\d+) (\d+) \((.*)\) (.*)$/.exec(line) ?? []

    if (rest === undefined) {
      return []
    }
    const fields = rest.split(' ').map(Number)
    const at = (index: number) => fields[index] || 0

    return [{
      pid: Number(pid),
      name: name ?? '?',
      ramKiB: Number(pages) * PAGE_KIB,
      ownTicks: at(11) + at(12),
      endedTicks: at(13) + at(14),
    }]
  })

export async function readTree($: EngineInterface): Promise<ProcessSample[]> {
  const { stdout } = await $.process.run(['sh', '-c', TREE], { timeoutMs: RUN_TIMEOUT_MS })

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

export const parseMachine = (meminfo: string): MonitorDetail['machine'] => {
  const mib = (name: string) =>
    Math.round(Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(meminfo)?.[1] ?? 0) / 1024)

  return {
    ramMiB: mib('MemTotal'),
    freeMiB: mib('MemAvailable'),
    swapMiB: mib('SwapTotal'),
    swapUsedMiB: mib('SwapTotal') - mib('SwapFree'),
  }
}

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
export async function describe(
  $: EngineInterface,
  before: Sample | undefined,
  after: Sample,
  threads: number,
  machine: MonitorDetail['machine'],
): Promise<MonitorDetail> {
  const cpu = cpuBetween(before, after, threads)
  const root = after.processes[0]?.pid
  const largest = [...after.processes].sort((a, b) => b.ramKiB - a.ramKiB).slice(0, MAX_LISTED)
  await nameThem($, largest.filter(one => one.pid !== root))
  const processes = largest.map(one => ({
    pid: one.pid,
    label: one.pid === root ? 'Claude (session này)' : (labels.get(labelKey(one)) ?? one.name),
    ramMiB: Math.round(one.ramKiB / 1024),
    cpu: Math.round(cpu.of(one)),
  }))

  return {
    ramMiB: Math.round(ramOf(after) / 1024),
    cpu: Math.round(cpu.total),
    processes,
    processCount: after.processes.length,
    // Rounded to 0.1 GiB: the machine's own figure never stands still.
    machine: { ...machine, freeMiB: Math.round(machine.freeMiB / 102.4) * 102.4 },
  }
}

export const ramOf = ({ processes }: Sample) => processes.reduce((sum, one) => sum + one.ramKiB, 0)

/** Asks nvidia-smi, the one thing here that starts a program and wakes the GPU: on a press alone. */
export async function askGpu($: EngineInterface, pids: ReadonlySet<number>): Promise<MonitorGpu> {
  const ask = (query: string) =>
    $.process.run(['nvidia-smi', query, '--format=csv,noheader,nounits'], { timeoutMs: GPU_TIMEOUT_MS })

  try {
    const apps = await ask('--query-compute-apps=pid,used_memory')
    const card = await ask('--query-gpu=memory.used,memory.total')
    const [usedMiB = NaN, totalMiB = NaN] = card.stdout.split('\n')[0]?.split(',').map(Number) ?? []

    if (apps.exitCode !== 0 || Number.isNaN(usedMiB + totalMiB)) {
      return { kind: 'failed' }
    }
    const sessionMiB = apps.stdout
      .split('\n')
      .map(line => line.split(',').map(Number))
      .reduce((sum, [pid = 0, mib = 0]) => sum + (pids.has(pid) ? mib || 0 : 0), 0)

    return { kind: 'done', sessionMiB, usedMiB, totalMiB }
  } catch {
    return { kind: 'failed' }
  }
}
