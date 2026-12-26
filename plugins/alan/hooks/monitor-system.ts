import type { EngineInterface } from 'claude-code'

import type { MonitorProcess } from '../types'
import { linuxCommands, parseCpuList, readLinux } from './monitor-linux.js'
import { macCommands, readMac } from './monitor-macos.js'
import { argumentsOf, labelOf } from './monitor-measure.js'
import type { ProcessSample, Reading, Sample } from './monitor-measure.js'
import { readWindows } from './monitor-windows.js'

// Which system this is, how it is read and how often.

export type System = 'linux' | 'macos' | 'windows'

// In ms: with the pane open while something runs or nothing does, during a turn, while a
// command still runs after one, and the least between two measurements. The dearer a
// measurement, the further apart.
export const PACES = {
  linux: { paneBusy: 3_000, paneIdle: 15_000, turn: 10_000, children: 30_000, gap: 2_000 },
  macos: { paneBusy: 5_000, paneIdle: 15_000, turn: 15_000, children: 45_000, gap: 3_000 },
  windows: { paneBusy: 10_000, paneIdle: 30_000, turn: 60_000, children: 180_000, gap: 10_000 },
} as const

const MAX_LISTED = 8

export type Found = { system: System; threads: number; hasGpu: boolean }

/** Undefined where the monitor cannot measure. */
export async function findSystem($: EngineInterface): Promise<Found | undefined> {
  try {
    const { platform } = await $.session.info()

    if (platform === 'macos') {
      return { system: 'macos', threads: 1, hasGpu: false }
    }
    if (platform === 'windows') {
      const hasGpu = await $.process.run(['nvidia-smi', '-L']).then(({ exitCode }) => exitCode === 0, () => false)

      return { system: 'windows', threads: 1, hasGpu }
    }
    if (platform !== 'linux' && platform !== 'wsl') {
      return undefined
    }
    const threads = parseCpuList(await $.fs.read('/sys/devices/system/cpu/online'))
    const hasGpu = await $.fs.exists('/dev/nvidiactl').catch(() => false)

    return { system: 'linux', threads, hasGpu }
  } catch {
    return undefined
  }
}

/** One measurement; with `isDetailed`, what the open pane shows besides. */
export async function readSystem($: EngineInterface, { system, hasGpu }: Found, isDetailed: boolean): Promise<Reading> {
  const reading =
    system === 'linux'
      ? await readLinux($, hasGpu, isDetailed)
      : system === 'macos'
        ? await readMac($)
        : await readWindows($, hasGpu, isDetailed)

  // Not even the session's own process: the system did not answer.
  if (reading.processes.length === 0) {
    throw new Error('no process was read')
  }

  return reading
}

// Names found so far: a process keeps its command line, so it is asked for once.
const labels = new Map<string, string>()
const labelKey = (one: ProcessSample) => `${one.pid} ${one.name}`

async function nameThem($: EngineInterface, system: System, processes: ProcessSample[]) {
  const unnamed = processes.filter(one => !labels.has(labelKey(one)))

  if (unnamed.length === 0) {
    return
  }
  const pids = unnamed.map(one => one.pid)
  const commands =
    system === 'linux'
      ? await linuxCommands($, pids)
      : system === 'macos'
        ? await macCommands($, pids)
        : new Map(unnamed.map(one => [one.pid, argumentsOf(one.command ?? '')]))

  for (const one of unnamed) {
    labels.set(labelKey(one), labelOf(one.name, commands.get(one.pid) ?? ''))
  }
}

/** The heaviest processes, each named from its command line, which only the open pane needs. */
export async function largestOf(
  $: EngineInterface,
  system: System,
  { processes }: Sample,
  cpuOf: (one: ProcessSample) => number,
): Promise<MonitorProcess[]> {
  const root = processes[0]?.pid
  const largest = [...processes].sort((a, b) => b.ramKiB - a.ramKiB).slice(0, MAX_LISTED)
  await nameThem($, system, largest.filter(one => one.pid !== root))

  return largest.map(one => ({
    pid: one.pid,
    label: one.pid === root ? 'Claude (session này)' : (labels.get(labelKey(one)) ?? one.name),
    ramMiB: Math.round(one.ramKiB / 1024),
    cpu: Math.round(cpuOf(one)),
  }))
}
