// The values the alan mod keeps in `$.state`, all of them the Resource Guard's.

export type GuardProfile = 'mine' | 'safe'
export type GuardPass = 'once' | 'light'
export type GuardCause = 'ram' | 'load' | 'psi' | 'jobs' | 'vram'

export type GuardSettings = {
  profile: GuardProfile
  // Check the GPU's memory when a command uses it.
  gpu: boolean
  // Queue a refused command by itself.
  queue: boolean
  band: boolean
  toast: boolean
  sound: boolean
}

export type GuardSample = {
  at: number
  freeGiB: number
  load: number
  psi: number | null
  vramUsedGiB: number | null
}

export type GuardLease = {
  id: string
  sessionId: string
  who: string
  command: string
  startedAt: number
  expiresAt: number
  ramGiB: number | null
}

// What the guard knows now; null while it rests and measures nothing.
export type GuardNow = { sample: GuardSample; jobs: GuardLease[] }

export type GuardMachine = { ramGiB: number; threads: number; vramGiB: number; hasGpu: boolean }

export type GuardQueued = {
  id: string
  command: string
  causes: GuardCause[]
  usesGpu: boolean
  addedAt: number
  // How many checks in a row found room.
  goodChecks: number
}

export type GuardCard = {
  status: 'run' | 'near' | 'blocked' | 'done' | 'failed'
  command: string
  text: string
  causes: GuardCause[]
  sample: GuardSample
  startedAt: number
  elapsedMs: number
  // What the command was capped with; null when it runs uncapped.
  cap: { memoryMaxGiB: number; workers: number } | null
  peakGiB: number | null
  usesGpu: boolean
  // What became of a refused command.
  answer: 'none' | 'queued' | 'woken' | 'lighter' | 'allowed'
}

export type GuardHistoryLine = {
  at: number
  kind: 'done' | 'failed' | 'near' | 'blocked' | 'allowed'
  command: string
  text: string
}

export type GuardHistory = {
  lines: GuardHistoryLine[]
  day: string
  heavy: number
  blocked: number
}

export type GuardTrail = { at: number; freeGiB: number }[]
export type GuardGpu = { at: number; usedGiB: number }
export type GuardPassGiven = { kind: GuardPass; expiresAt: number }

export type GuardTab = 'now' | 'jobs' | 'log' | 'set'

declare module 'claude-code' {
  interface PluginState {
    alan: {
      guardMachine: Shaped<GuardMachine | null>
      guardSettings: Shaped<GuardSettings>
      guardNow: Shaped<GuardNow | null>
      guardTrail: Shaped<GuardTrail>
      guardGpu: Shaped<GuardGpu | null>
      guardQueue: Shaped<GuardQueued[]>
      guardCards: StateFamily<Shaped<GuardCard | null>>
      guardHistory: Shaped<GuardHistory>
      guardKills: Shaped<number | null>
      guardPass: Shaped<GuardPassGiven | null>
      guardOffUntil: Shaped<number>
      guardTab: Shaped<GuardTab>
      guardIsPaneOpen: Shaped<boolean>
    }
  }
}
