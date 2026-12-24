// Resource Guard: the limits of a machine, worked out from its hardware.
// The "mine" profile must agree with skills/my-rules/my_rules.py (measure).

export type Hardware = {
  ramGiB: number
  threads: number
  // 0 when the machine has no NVIDIA GPU.
  vramGiB: number
}

export type ProfileName = 'mine' | 'safe'

export type Limits = {
  // Free RAM needed to start a heavy command, and to keep while it runs (GiB).
  startGiB: number
  keepGiB: number
  // MemoryMax of one command (GiB).
  memoryMaxGiB: number
  workers: number
  load: number
  // 0 when there is no GPU to check.
  vramGiB: number
  // Memory pressure, `some avg10`, in percent.
  psi: number
  heavyJobs: number
}

type Profile = {
  name: string
  start: number
  keep: number
  memoryMax: number
  workers: number
  load: number
  vram: number
  heavyJobs: number
}

// Shares of the machine, in percent. Swap has no limit, by the owner's decision.
export const PROFILES: Record<ProfileName, Profile> = {
  mine: { name: 'Của tôi', start: 20, keep: 10, memoryMax: 65, workers: 70, load: 80, vram: 85, heavyJobs: 3 },
  safe: { name: 'An toàn', start: 25, keep: 15, memoryMax: 40, workers: 60, load: 75, vram: 80, heavyJobs: 2 },
}

const PSI_LIMIT = 10
const SMALL_MACHINE_JOBS = 2

// Python's round(): a tie goes to the even number.
const roundEven = (value: number): number => {
  const floor = Math.floor(value)

  return value - floor === 0.5 ? floor + (floor % 2) : Math.round(value)
}

// One decimal. A true tie in binary ends in .25 or .75; toFixed is right for the rest.
const roundTenth = (value: number): number =>
  Math.abs(value * 4) % 2 === 1 ? roundEven(value * 10) / 10 : Number(value.toFixed(1))

export const limitsOf = (machine: Hardware, profile: ProfileName): Limits => {
  const share = PROFILES[profile]
  const isSmall = machine.ramGiB < 12 || machine.threads < 8

  return {
    startGiB: Math.max(2, roundTenth(machine.ramGiB * (share.start / 100))),
    keepGiB: Math.max(1, roundTenth(machine.ramGiB * (share.keep / 100))),
    memoryMaxGiB: Math.max(2, roundEven(machine.ramGiB * (share.memoryMax / 100))),
    workers: Math.max(2, roundEven(machine.threads * (share.workers / 100))),
    load: Math.max(2, roundEven(machine.threads * (share.load / 100))),
    vramGiB: roundTenth(machine.vramGiB * (share.vram / 100)),
    psi: PSI_LIMIT,
    heavyJobs: isSmall ? SMALL_MACHINE_JOBS : share.heavyJobs,
  }
}
