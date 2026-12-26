import type { EngineInterface } from 'claude-code'

import { argumentsOf, baseName, TICKS_PER_SECOND } from './monitor-measure.js'
import type { Memory, ProcessSample, Reading } from './monitor-measure.js'

// macOS has no /proc: one `sh` asks `ps` for every process, and the system for its
// memory. It gives no process its swap, nor the time of a child that has ended.

const RUN_TIMEOUT_MS = 4_000

// The session's own process is this shell's parent; the shell and what it starts are not
// counted. LC_ALL keeps the decimal point a point.
const SCRIPT = `
export LC_ALL=C
echo "self $PPID $$"
ps -axo pid=,ppid=,rss=,time=,pcpu=,comm=
echo "memsize $(sysctl -n hw.memsize)"
echo "ncpu $(sysctl -n hw.ncpu)"
echo "swap $(sysctl -n vm.swapusage)"
vm_stat
`

// `1:02.50`, `1:02:03` or `2-01:02:03`, in hundredths of a second.
const ticksOf = (time: string) => {
  const [days, clock] = time.includes('-') ? time.split('-') : ['0', time]
  const seconds = (clock ?? '').split(':').reduce((sum, part) => sum * 60 + Number(part), 0)

  return Math.round((Number(days) * 86_400 + seconds) * TICKS_PER_SECOND)
}

const parseMemoryMac = (text: string): Memory => {
  const page = Number(/page size of (\d+) bytes/.exec(text)?.[1] ?? 4096)
  const pages = (name: string) => Number(new RegExp(`^Pages ${name}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0)
  const freeBytes = ['free', 'inactive', 'speculative', 'purgeable'].reduce((sum, name) => sum + pages(name), 0) * page
  const ramMiB = Math.round(Number(/^memsize (\d+)/m.exec(text)?.[1] ?? 0) / 1024 ** 2)
  const [, total = '0', used = '0'] = /^swap total = ([\d.]+)M\s+used = ([\d.]+)M/m.exec(text) ?? []

  return {
    ramMiB,
    ramUsedMiB: Math.max(0, Math.round(ramMiB - freeBytes / 1024 ** 2)),
    swapMiB: Math.round(Number(total)),
    swapUsedMiB: Math.round(Number(used)),
  }
}

export const parseMac = (text: string): Reading => {
  const [, root, shell] = /^self (\d+) (\d+)$/m.exec(text) ?? []
  const rows = text.split('\n').flatMap(line => {
    const [, pid, parent, rss, time, share, path] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d:.-]+)\s+([\d.]+)\s+(.+)$/.exec(line) ?? []

    return path === undefined
      ? []
      : [{ pid: Number(pid), parent: Number(parent), rss: Number(rss), time: time ?? '0', share: Number(share), path }]
  })
  const below = new Map<number, typeof rows>()

  for (const row of rows) {
    below.set(row.parent, [...(below.get(row.parent) ?? []), row])
  }
  const tree = rows.filter(row => row.pid === Number(root))

  // The list grows as it is walked, so each child is walked in turn.
  for (const row of tree) {
    tree.push(...(below.get(row.pid) ?? []).filter(child => child.pid !== Number(shell) && !tree.includes(child)))
  }
  const threads = Number(/^ncpu (\d+)/m.exec(text)?.[1] ?? 1) || 1
  const processes: ProcessSample[] = tree.map(row => ({
    pid: row.pid,
    name: baseName(row.path),
    ramKiB: row.rss,
    swapKiB: 0,
    isOnGpu: false,
    ownTicks: ticksOf(row.time),
    endedTicks: 0,
  }))

  return {
    processes,
    memory: parseMemoryMac(text),
    threads,
    // `ps` gives each process its share of one thread, averaged over the last while.
    cpu: Math.min(100, Math.round(rows.reduce((sum, row) => sum + row.share, 0) / threads)),
  }
}

export async function readMac($: EngineInterface): Promise<Reading> {
  const { stdout } = await $.process.run(['sh', '-c', SCRIPT], { timeoutMs: RUN_TIMEOUT_MS })

  return parseMac(stdout)
}

export async function macCommands($: EngineInterface, pids: number[]) {
  const { stdout } = await $.process.run(['ps', '-ww', '-o', 'pid=,command=', '-p', pids.join(',')], {
    timeoutMs: RUN_TIMEOUT_MS,
  })

  return new Map(stdout.split('\n').flatMap((line): [number, string][] => {
    const [, pid, command] = /^\s*(\d+)\s+(.*)$/.exec(line) ?? []

    return command === undefined ? [] : [[Number(pid), argumentsOf(command.slice(0, 400))]]
  }))
}
