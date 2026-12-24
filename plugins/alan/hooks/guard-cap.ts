// Resource Guard: the cap on a heavy command (Linux with systemd). `systemd-run` is
// put right before the heavy program, so nothing else of the line changes: quotes,
// here-documents, `cd`, pipes, redirections and the exit code stay as they were.
// Each command gets a slice of its own, which tells its RAM and whether it still runs.

import type { EngineInterface } from 'claude-code'

import type { HeavyHit } from './guard-classify.js'

export type Cap = { memoryMaxGiB: number; workers: number }

const NICE = 5
const PROBE_TIMEOUT_MS = 3000
const PARENT_SLICE = 'alanguard.slice'
const OWN_SLICE = /^alanguard-[A-Za-z0-9]{4,24}\.slice$/
const BYTES_PER_GIB = 1024 ** 3

export const sliceOf = (toolUseId: string): string => `alanguard-${toolUseId.replace(/[^A-Za-z0-9]/g, '').slice(-16).padStart(4, '0')}.slice`

const capArguments = ({ memoryMaxGiB, workers }: Cap, slice?: string): string[] => [
  'systemd-run', '--user', '--scope', '-q',
  ...(slice === undefined ? [] : [`--slice=${slice}`]),
  '-p', `MemoryMax=${memoryMaxGiB}G`, '-p', `CPUQuota=${workers * 100}%`,
  'nice', '-n', String(NICE),
]

// The command with each heavy program capped, or undefined when none can be.
export const cappedCommand = (command: string, hits: readonly HeavyHit[], cap: Cap, slice: string): string | undefined => {
  const places = hits.filter(hit => hit.canCap && !hit.isCapped).map(hit => hit.at)

  if (places.length === 0) {
    return undefined
  }
  const prefix = `${capArguments(cap, slice).join(' ')} `

  return [...new Set(places)]
    .sort((one, other) => other - one)
    .reduce((text, at) => text.slice(0, at) + prefix + text.slice(at), command)
}

// Runs one tiny capped program. Answers the folder its slices are under, or undefined
// where systemd cannot cap for this user.
export async function findCapFolder($: EngineInterface): Promise<string | undefined> {
  const { exitCode, stdout } = await $.process.run([...capArguments({ memoryMaxGiB: 1, workers: 1 }), 'cat', '/proc/self/cgroup'], { timeoutMs: PROBE_TIMEOUT_MS })
  const folder = /^0::(\/.*\/user@\d+\.service)\//m.exec(stdout)?.[1]

  return exitCode === 0 && folder !== undefined ? `/sys/fs/cgroup${folder}/${PARENT_SLICE}` : undefined
}

// The permission rules read the capped text. It may be used only where they answer
// the same for both, so a cap never gets past a rule and never adds a question.
export async function isCapAllowed($: EngineInterface, original: object, capped: object): Promise<boolean> {
  const [before, after] = await Promise.all([
    $.tool.check({ tool: 'Bash', input: original }),
    $.tool.check({ tool: 'Bash', input: capped }),
  ])

  return before.decision !== 'deny' && before.decision === after.decision
}

export type SliceState = { isPopulated: boolean; ramGiB: number; peakGiB: number }

// undefined while the slice does not exist.
export async function readSlice($: EngineInterface, folder: string, slice: string): Promise<SliceState | undefined> {
  try {
    const [events, current, peak] = await Promise.all(
      ['cgroup.events', 'memory.current', 'memory.peak'].map(name => $.fs.read(`${folder}/${slice}/${name}`)),
    )

    return {
      isPopulated: /^populated 1$/m.test(events ?? ''),
      ramGiB: Number(current) / BYTES_PER_GIB,
      peakGiB: Number(peak) / BYTES_PER_GIB,
    }
  } catch {
    return undefined
  }
}

// Takes away slices this guard made that hold no process and belong to no live job.
export async function stopEmptySlices($: EngineInterface, folder: string, liveSlices: ReadonlySet<string>): Promise<string[]> {
  const entries = await $.fs.list(folder).catch(() => [])
  const names = entries.map(entry => entry.name).filter(name => OWN_SLICE.test(name) && !liveSlices.has(name))
  const states = await Promise.all(names.map(name => readSlice($, folder, name)))
  const empty = names.filter((_, index) => states[index]?.isPopulated === false)

  if (empty.length > 0) {
    await $.process.run(['systemctl', '--user', 'stop', ...empty], { timeoutMs: PROBE_TIMEOUT_MS })
  }

  return empty
}
