import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import type { MonitorDetail, MonitorLine, MonitorMenu } from '../types'
import { drawBar, drawDetail, levelOf } from './monitor-look.js'
import { cpuBetween, largestOf, machineCpu, parseCpuList, parseMachineTicks, parseMemory, readMachineGpu, readSessionGpu, readTree } from './monitor-measure.js'
import type { MachineTicks, Sample } from './monitor-measure.js'

// The session monitor: a small cluster above the prompt's right corner with what this
// session uses and a menu of the session skills, and a pane with the details. Each
// session measures itself alone. One that is idle, runs nothing and has its pane closed
// has no timer.

const PANE = 'alan-monitor'
const RESTORE = 'alan:restore-sessions'
const CLEAN = 'alan:clean-sessions'

const PANE_BUSY_MS = 3_000
const PANE_IDLE_MS = 15_000
const TURN_MS = 10_000
// Idle, but a server or another command of the session still runs.
const CHILDREN_MS = 30_000
// Closer together, the CPU figure is noise.
const MIN_GAP_MS = 2_000
// An open menu closes by itself.
const MENU_MS = 8_000

const isOn = atom({ plugin: 'alan', key: 'isMonitorOn' } as const, false)
const line = atom({ plugin: 'alan', key: 'monitorLine' } as const, null, { shape: 'line-2' })
const detail = atom({ plugin: 'alan', key: 'monitorDetail' } as const, null, { shape: 'detail-2' })
const menu = atom({ plugin: 'alan', key: 'monitorMenu' } as const, 'closed')

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Unset while the monitor is off, and where there is no /proc to measure from, as on
// macOS: nothing is measured then, and no timer is set.
let threads: number | undefined
let hasGpu = false
let last: Sample | undefined
let lastTicks: MachineTicks | undefined
let shownLine: MonitorLine | null = null
let shownDetail: MonitorDetail | null = null
let timer: Timer | undefined
let menuTimer: Timer | undefined
let isMeasuring = false
let isPaneOpen = false
const turns = new Set<string>()
const waiting = new Set<string>()

function schedule($: EngineInterface) {
  timer?.cancel()
  timer = undefined

  if (threads === undefined) {
    return
  }
  const isBusy = turns.size > 0
  const hasChildren = (last?.processes.length ?? 0) > 1
  const wait = isPaneOpen
    ? shownDetail?.machine.cpu === null ? MIN_GAP_MS : isBusy || hasChildren ? PANE_BUSY_MS : PANE_IDLE_MS
    : isBusy ? TURN_MS : hasChildren ? CHILDREN_MS : undefined

  if (wait !== undefined) {
    timer = $.clock.after(wait, () => void measure($))
  }
}

async function measure($: EngineInterface) {
  // The one under way sets the next timer.
  const all = threads

  if (all === undefined || isMeasuring) {
    return
  }
  isMeasuring = true

  try {
    const at = await $.clock.now()

    if (last !== undefined && at - last.at < MIN_GAP_MS && (!isPaneOpen || shownDetail !== null)) {
      return
    }
    const memory = parseMemory(await $.fs.read('/proc/meminfo'))
    const sample = { at, processes: await readTree($, memory.swapUsedMiB > 0, hasGpu) }
    const cpu = cpuBetween(last, sample, all)
    const kib = (of: 'ramKiB' | 'swapKiB') => sample.processes.reduce((sum, one) => sum + one[of], 0) / 1024
    const session = {
      cpu: Math.round(cpu.total),
      ramMiB: Math.round(kib('ramKiB') / 10) * 10,
      swapMiB: Math.round(kib('swapKiB')),
      ...(await readSessionGpu($, sample).catch(() => ({ gpu: 0, vramMiB: 0 }))),
    }
    const next: MonitorLine = { ...session, level: levelOf(session.ramMiB, memory.ramMiB) }

    if (!isSame(next, shownLine)) {
      shownLine = next
      await update($, line, () => next)
    }
    if (isPaneOpen) {
      const ticks = parseMachineTicks(await $.fs.read('/proc/stat'))
      const card = hasGpu ? await readMachineGpu($).catch(() => undefined) : undefined
      const found: MonitorDetail = {
        session,
        machine: {
          cpu: machineCpu(lastTicks, ticks),
          ramMiB: memory.ramUsedMiB,
          swapMiB: memory.swapUsedMiB,
          gpu: card?.gpu ?? 0,
          vramMiB: card?.vramMiB ?? 0,
        },
        totals: { ramMiB: memory.ramMiB, swapMiB: memory.swapMiB, vramMiB: card?.totalMiB ?? 0 },
        processes: await largestOf($, sample, cpu.of),
        processCount: sample.processes.length,
      }
      lastTicks = ticks

      if (!isSame(found, shownDetail)) {
        shownDetail = found
        await update($, detail, () => found)
      }
    }
    last = sample
  } catch {
    // The next one may do better.
  } finally {
    isMeasuring = false
    schedule($)
  }
}

// Called by the plugin's one `session.start` hook, in register.tsx.
export async function startMonitor($: EngineInterface) {
  if ((await $.store.get('isAlanMonitorOff')) === true) {
    await update($, isOn, () => false)

    return
  }
  await update($, isOn, () => true)

  try {
    threads = parseCpuList(await $.fs.read('/sys/devices/system/cpu/online'))
  } catch {
    // The row keeps its menu and shows no figures.
    return
  }
  hasGpu = await $.fs.exists('/dev/nvidiactl').catch(() => false)
  // After a reload the pane may still stand.
  isPaneOpen = (await $.ui.panes().catch(() => [])).some(pane => pane.id === PANE)
  await measure($)
}

async function stopMonitor($: EngineInterface) {
  threads = undefined
  timer?.cancel()
  timer = undefined
  last = undefined
  shownLine = null
  await show($, 'closed')
  await update($, isOn, () => false)
  await update($, line, () => null)

  if (isPaneOpen) {
    await toggle($)
  }
}

async function toggle($: EngineInterface) {
  if (isPaneOpen) {
    isPaneOpen = false
    await $.ui.close({ id: PANE })

    return
  }
  isPaneOpen = true
  // Figures from an earlier opening would pass for the present ones.
  shownDetail = null
  lastTicks = undefined
  await update($, detail, () => null)
  await $.ui.open({ id: PANE, title: 'Tài nguyên', columns: 44 })
  void measure($)
}

async function runSkill($: EngineInterface, command: string, isWorking: boolean) {
  if (waiting.has(command)) {
    return
  }
  waiting.add(command)

  if (isWorking) {
    $.ui.toast(`/${command} sẽ chạy khi Claude xong lượt này.`)
  }
  try {
    await $.command.run({ command })
  } catch (error) {
    $.ui.toast(`Không chạy được /${command}: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    waiting.delete(command)
  }
}

async function show($: EngineInterface, next: MonitorMenu) {
  menuTimer?.cancel()
  menuTimer = next === 'closed' ? undefined : $.clock.after(MENU_MS, () => void update($, menu, () => 'closed' as const))
  await update($, menu, () => next)
}

export function registerMonitor(on: On) {
  on('command.run', { command: 'alan-monitor' }, async ($, e) => {
    const word = e.args.trim().toLowerCase()

    if (word !== '' && word !== 'on' && word !== 'off') {
      return { text: '/alan-monitor: bật hoặc tắt thanh giám sát. /alan-monitor on, off: chọn thẳng.' }
    }
    const isTurningOn = word === '' ? !(await read($, isOn)) : word === 'on'
    await $.store.set('isAlanMonitorOff', !isTurningOn)

    if (isTurningOn) {
      await startMonitor($)

      return { text: 'Đã bật thanh giám sát.' }
    }
    await stopMonitor($)

    return { text: 'Đã tắt thanh giám sát, không còn đo gì. Gõ /alan-monitor để bật lại.' }
  })

  on('turn.start', ($, e, next) => {
    turns.add(e.agentId ?? 'main')
    void measure($)

    return next(e)
  })

  on('turn.complete', ($, e, next) => {
    turns.delete(e.agentId ?? 'main')
    void measure($)

    return next(e)
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    const closed = await next(e)
    isPaneOpen = false

    return closed
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || !(await read($, isOn))) {
      return next(e)
    }
    const desktop = e.surface === 'desktop' ? $.ui.resolve(e) : undefined
    const ui = desktop ?? $.ui.resolve(e)
    const { isWorking } = e.props

    return drawBar({ ui, desktop }, await read($, line), await read($, menu), {
      toggle: () => toggle($),
      show: to => show($, to),
      restore: async () => {
        await show($, 'closed')
        await runSkill($, RESTORE, isWorking)
      },
      clean: async () => {
        await show($, 'closed')
        await runSkill($, CLEAN, isWorking)
      },
    })
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) =>
    drawDetail($.ui.resolve(e), e.surface === 'terminal', await read($, detail)),
  )
}
