import type { EngineInterface } from 'claude-code'

// What one session uses: its own `claude` process and all that descends from it. Each
// system is read its own way, in monitor-linux.ts, monitor-macos.ts and
// monitor-windows.ts; what they share is here.

export const TICKS_PER_SECOND = 100
const GPU_TIMEOUT_MS = 4_000

export type ProcessSample = {
  pid: number
  name: string
  ramKiB: number
  swapKiB: number
  // It may be on the NVIDIA card. Only then is nvidia-smi worth asking.
  isOnGpu: boolean
  // CPU time of its own, and of the children it has seen end, where the system says.
  ownTicks: number
  endedTicks: number
  // The command line, on Windows alone: elsewhere it is asked for by name.
  command?: string
}

export type Sample = { at: number; processes: ProcessSample[] }

export type Memory = { ramMiB: number; ramUsedMiB: number; swapMiB: number; swapUsedMiB: number }

export type MachineTicks = { busy: number; all: number }

// One measurement. The session's own process is the first.
export type Reading = {
  processes: ProcessSample[]
  memory: Memory
  // macOS and Windows say these with the rest.
  threads?: number
  cpu?: number
  // Linux tells the machine's CPU from two of these.
  ticks?: MachineTicks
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

export const baseName = (path: string) => path.split(/[\\/]/).pop() ?? ''

/** A command line in one string, cut into arguments the way `labelOf` takes them. */
export const argumentsOf = (command: string) =>
  (command.match(/"[^"]*"|\S+/g) ?? []).map(part => part.replace(/^"|"$/g, '')).join('\0')

/**
 * `python3 train.py`, `node vite`: the program and the file it runs. Other arguments
 * are left out, since they may hold a password.
 */
export const labelOf = (name: string, cmdline: string) => {
  const [program = '', ...args] = cmdline.split('\0')

  if (args.some(arg => arg.replaceAll('\\', '/').includes('/shell-snapshots/'))) {
    return `${name} (lệnh của Claude)`
  }
  const isRunner = /^(node|bun|deno|python[\d.]*|ruby|perl|bash|sh|zsh)(\.exe)?$/i.test(baseName(program))
  const file = isRunner ? args[0] : undefined

  // Only a plain path: after an option, or with spaces, it is code or a value.
  return file !== undefined && /^([A-Za-z]:)?[\w@./\\+-]+$/.test(file) && !file.startsWith('-')
    ? `${name} ${baseName(file).slice(0, 40)}`
    : name
}

export type GpuUse = { gpu: number; vramMiB: number }

/** `nvidia-smi pmon`, a row a process; a dash is a zero. The columns differ by driver, so the header names them. */
export const parseGpuProcesses = (text: string, pids: ReadonlySet<number>): GpuUse => {
  const lines = text.split(/\r?\n/)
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

/** What the session has on the GPU. nvidia-smi is not started unless one of its processes may be there. */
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
