// Resource Guard: what the machine is doing now. Linux is read from /proc, with no
// process started; macOS needs three short ones. `nvidia-smi` runs only when asked.

import type { EngineInterface } from 'claude-code'

import type { Hardware } from './guard-limits.js'

export type Platform = 'linux' | 'macos'

export type Sample = {
  at: number
  freeGiB: number
  load: number
  // Memory pressure, `some avg10` in percent; null where the system has none.
  psi: number | null
  // null when the GPU was not asked.
  vramUsedGiB: number | null
}

export type Gpu = { usedGiB: number; totalGiB: number }

const KIB_PER_GIB = 1024 ** 2
const BYTES_PER_GIB = 1024 ** 3
const GPU_TIMEOUT_MS = 4000
const RUN_TIMEOUT_MS = 2000

const numberIn = (text: string, pattern: RegExp): number => {
  const value = Number(pattern.exec(text)?.[1])

  if (!Number.isFinite(value)) {
    throw new Error(`Resource Guard: no number for ${pattern}`)
  }

  return value
}

export const parseMeminfo = (text: string): { totalGiB: number; freeGiB: number } => ({
  totalGiB: numberIn(text, /^MemTotal:\s+(\d+)/m) / KIB_PER_GIB,
  freeGiB: numberIn(text, /^MemAvailable:\s+(\d+)/m) / KIB_PER_GIB,
})

export const parseLoad = (text: string): number => numberIn(text, /^\D*([\d.]+)/)

export const parsePressure = (text: string): number => numberIn(text, /^some avg10=([\d.]+)/m)

// `0-15` or `0-3,8-11`.
export const parseCpuList = (text: string): number =>
  text
    .trim()
    .split(',')
    .map(range => range.split('-').map(Number))
    .reduce((sum, [first = 0, last = first]) => sum + last - first + 1, 0)

export const parseVmStat = (text: string): number => {
  const page = numberIn(text, /page size of (\d+) bytes/)
  const pages = ['free', 'inactive', 'speculative', 'purgeable'].map(name =>
    Number(new RegExp(`^Pages ${name}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0),
  )

  return (pages.reduce((sum, count) => sum + count, 0) * page) / BYTES_PER_GIB
}

export const parseGpu = (text: string): Gpu => {
  const [used, total] = (text.trim().split('\n')[0] ?? '').split(',').map(Number)

  if (!Number.isFinite(used) || !Number.isFinite(total)) {
    throw new Error('Resource Guard: nvidia-smi gave no numbers')
  }

  return { usedGiB: (used ?? 0) / 1024, totalGiB: (total ?? 0) / 1024 }
}

export async function readHardware($: EngineInterface, platform: Platform): Promise<Omit<Hardware, 'vramGiB'>> {
  if (platform === 'macos') {
    const { stdout } = await $.process.run(['sysctl', '-n', 'hw.memsize', 'hw.logicalcpu'], { timeoutMs: RUN_TIMEOUT_MS })
    const [bytes = 0, threads = 0] = stdout.trim().split('\n').map(Number)

    return { ramGiB: bytes / BYTES_PER_GIB, threads }
  }
  const [memory, cpus] = await Promise.all([$.fs.read('/proc/meminfo'), $.fs.read('/sys/devices/system/cpu/online')])

  return { ramGiB: parseMeminfo(memory).totalGiB, threads: parseCpuList(cpus) }
}

// Whether there is an NVIDIA GPU, without waking it.
export async function hasNvidia($: EngineInterface, platform: Platform): Promise<boolean> {
  return platform === 'linux' && (await $.fs.exists('/proc/driver/nvidia/version'))
}

export async function readGpu($: EngineInterface): Promise<Gpu> {
  const { stdout } = await $.process.run(
    ['nvidia-smi', '--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'],
    { timeoutMs: GPU_TIMEOUT_MS },
  )

  return parseGpu(stdout)
}

export async function readSample($: EngineInterface, platform: Platform): Promise<Sample> {
  const at = await $.clock.now()

  if (platform === 'macos') {
    const [memory, load] = await Promise.all([
      $.process.run(['vm_stat'], { timeoutMs: RUN_TIMEOUT_MS }),
      $.process.run(['sysctl', '-n', 'vm.loadavg'], { timeoutMs: RUN_TIMEOUT_MS }),
    ])

    return { at, freeGiB: parseVmStat(memory.stdout), load: parseLoad(load.stdout), psi: null, vramUsedGiB: null }
  }
  const [memory, load, pressure] = await Promise.all([
    $.fs.read('/proc/meminfo'),
    $.fs.read('/proc/loadavg'),
    // A kernel without pressure figures has no such file.
    $.fs.read('/proc/pressure/memory').catch(() => ''),
  ])

  return {
    at,
    freeGiB: parseMeminfo(memory).freeGiB,
    load: parseLoad(load),
    psi: pressure === '' ? null : parsePressure(pressure),
    vramUsedGiB: null,
  }
}
