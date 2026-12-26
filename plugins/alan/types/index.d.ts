// The values the alan mod keeps in `$.state`, all of them the session monitor's.

// Percentages are of the whole machine or of its GPU, sizes in MiB.
export type MonitorUse = { cpu: number; ramMiB: number; gpu: number; vramMiB: number; swapMiB: number }

// The row above the prompt. Rounded, so it is written, and drawn, only when it changes.
export type MonitorLine = MonitorUse & { level: 'ok' | 'warn' | 'bad' }

export type MonitorProcess = { pid: number; label: string; ramMiB: number; cpu: number }

// What the pane shows; written only while the pane is open.
export type MonitorDetail = {
  session: MonitorUse
  // `cpu` is null until a second sample tells how much was used since the first.
  machine: Omit<MonitorUse, 'cpu'> & { cpu: number | null }
  totals: { ramMiB: number; vramMiB: number; swapMiB: number }
  // Whether the system tells what of the swap and of the GPU is this session's.
  hasSessionSwap: boolean
  hasSessionGpu: boolean
  // The largest first.
  processes: MonitorProcess[]
  processCount: number
}

// The row's right end: the figures, the two commands, or the question before cleaning.
export type MonitorMenu = 'closed' | 'open' | 'ask'

declare module 'claude-code' {
  interface PluginState {
    alan: {
      // False until the session's start has read the person's choice.
      isMonitorOn: boolean
      monitorLine: Shaped<MonitorLine | null>
      // `failed` where nothing can be measured.
      monitorDetail: Shaped<MonitorDetail | 'failed' | null>
      monitorMenu: MonitorMenu
    }
  }
}
