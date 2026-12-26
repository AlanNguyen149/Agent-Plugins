import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import type { MonitorDetail, MonitorLine, MonitorMenu } from '../types'
import { drawBar, drawDetail, levelOf } from './monitor-look.js'
import { machineCpu } from './monitor-linux.js'
import { cpuBetween, readMachineGpu, readSessionGpu } from './monitor-measure.js'
import type { MachineTicks, Sample } from './monitor-measure.js'
import { findSystem, largestOf, PACES, readSystem } from './monitor-system.js'
import type { Found } from './monitor-system.js'

// The session monitor: a small cluster above the prompt's right corner with what this
// session uses and a menu of the session skills, and a pane with the details. Each
// session measures itself alone. One that is idle, runs nothing and has its pane closed
// has no timer.

const PANE = 'alan-monitor'
const RESTORE = 'alan:restore-sessions'
const CLEAN = 'alan:clean-sessions'

// An open menu closes by itself.
const MENU_MS = 8_000

const isOn = atom({ plugin: 'alan', key: 'isMonitorOn' } as const, false)
const line = atom({ plugin: 'alan', key: 'monitorLine' } as const, null, { shape: 'line-2' })
const detail = atom({ plugin: 'alan', key: 'monitorDetail' } as const, null, { shape: 'detail-3' })
const menu = atom({ plugin: 'alan', key: 'monitorMenu' } as const, 'closed')

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Unset while the monitor is off, and where the system cannot be read: nothing is
// measured then, and no timer is set.
let found: Found | undefined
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

  if (found === undefined) {
    return
  }
  const pace = PACES[found.system]
  const isBusy = turns.size > 0
  const hasChildren = (last?.processes.length ?? 0) > 1
  const wait = isPaneOpen
    ? shownDetail === null || shownDetail.machine.cpu === null ? pace.gap : isBusy || hasChildren ? pace.paneBusy : pace.paneIdle
    : isBusy ? pace.turn : hasChildren ? pace.children : undefined

  if (wait !== undefined) {
    timer = $.clock.after(wait, () => void measure($))
  }
}

async function measure($: EngineInterface) {
  // The one under way sets the next timer.
  const host = found

  if (host === undefined || isMeasuring) {
    return
  }
  isMeasuring = true

  try {
    const at = await $.clock.now()

    if (last !== undefined && at - last.at < PACES[host.system].gap && (!isPaneOpen || shownDetail !== null)) {
      return
    }
    // The pane may be opened while this is read: it then waits for the next one, which is soon.
    const isDetailed = isPaneOpen
    const reading = await readSystem($, host, isDetailed)
    const { memory } = reading
    const sample = { at, processes: reading.processes }
    const cpu = cpuBetween(last, sample, reading.threads ?? host.threads)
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
    if (isDetailed && isPaneOpen) {
      const card = host.hasGpu ? await readMachineGpu($).catch(() => undefined) : undefined
      const shown: MonitorDetail = {
        session,
        machine: {
          cpu: reading.ticks === undefined ? (reading.cpu ?? null) : machineCpu(lastTicks, reading.ticks),
          ramMiB: memory.ramUsedMiB,
          swapMiB: memory.swapUsedMiB,
          gpu: card?.gpu ?? 0,
          vramMiB: card?.vramMiB ?? 0,
        },
        totals: { ramMiB: memory.ramMiB, swapMiB: memory.swapMiB, vramMiB: card?.totalMiB ?? 0 },
        hasSessionSwap: host.system === 'linux',
        // Windows' nvidia-smi often says nothing of a process, so a zero there is no news.
        hasSessionGpu: host.system === 'linux' || session.gpu + session.vramMiB > 0,
        processes: await largestOf($, host.system, sample, cpu.of),
        processCount: sample.processes.length,
      }
      lastTicks = reading.ticks

      if (!isSame(shown, shownDetail)) {
        shownDetail = shown
        await update($, detail, () => shown)
      }
    }
    last = sample
  } catch {
    // The next one may do better; a pane with nothing to show says so meanwhile.
    if (isPaneOpen && shownDetail === null) {
      await update($, detail, () => 'failed' as const)
    }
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
  // Where the system cannot be read, the row keeps its menu and shows no figures.
  found = await findSystem($)
  // After a reload the pane may still stand.
  isPaneOpen = (await $.ui.panes().catch(() => [])).some(pane => pane.id === PANE)
  await measure($)
}

async function stopMonitor($: EngineInterface) {
  found = undefined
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

  if (found === undefined) {
    await update($, detail, () => 'failed' as const)
  }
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
