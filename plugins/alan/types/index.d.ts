// The values the alan mod keeps in `$.state`, all of them the session monitor's.

// The row above the prompt. Rounded, so it is written, and drawn, only when it changes.
export type MonitorLine = { ramMiB: number; cpu: number; level: 'ok' | 'warn' | 'bad' }

export type MonitorProcess = { pid: number; label: string; ramMiB: number; cpu: number }

// What the pane shows; written only while the pane is open.
export type MonitorDetail = {
  ramMiB: number
  cpu: number
  // The largest first.
  processes: MonitorProcess[]
  processCount: number
  machine: { ramMiB: number; freeMiB: number; swapMiB: number; swapUsedMiB: number }
}

export type MonitorGpu =
  | { kind: 'measuring' }
  | { kind: 'failed' }
  | { kind: 'done'; sessionMiB: number; usedMiB: number; totalMiB: number }

declare module 'claude-code' {
  interface PluginState {
    alan: {
      monitorLine: MonitorLine | null
      monitorDetail: MonitorDetail | null
      monitorGpu: MonitorGpu | null
      isMonitorAsking: boolean
    }
  }
}
