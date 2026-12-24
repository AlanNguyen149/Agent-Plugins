// Resource Guard: what happens around a heavy command, from the first look at its
// name to the slot it gives back. If any step fails or takes too long, the command
// runs as it was written: the guard never breaks normal work.

import type { EngineInterface } from 'claude-code'

import type { GuardCard, GuardLease, GuardMachine, GuardPass, GuardQueued, GuardSettings } from '../types'
import { cappedCommand, findCapFolder, isCapAllowed, readSlice, sliceOf, stopEmptySlices } from './guard-cap.js'
import type { Cap } from './guard-cap.js'
import { classify } from './guard-classify.js'
import type { HeavyHit } from './guard-classify.js'
import { canRunLighter, decide, denialOf, figure, ramOf } from './guard-decide.js'
import type { Verdict } from './guard-decide.js'
import { addHistory } from './guard-history.js'
import { claimLease, HEARTBEAT_MS, readLeases, releaseLease, renewLeases } from './guard-jobs.js'
import { limitsOf } from './guard-limits.js'
import type { Limits } from './guard-limits.js'
import { askGpu, hasNvidia, readHardware, readSample } from './guard-measure.js'
import type { Platform, Sample } from './guard-measure.js'
import { changeCard, changeGpu, changeHistory, changeIsPaneOpen, changeMachine, changeNow, changePassGiven, changeQueue, changeSettings, changeTrail, readIsPaneOpen, readOffUntil, readPassGiven, readQueue, settingsOf } from './guard-state.js'

export const PANE = 'guard'
const SAMPLE_MS = 5000
const PREPARE_MS = 6000
const MAX_SAMPLES = 120
const MAX_QUEUED = 5
const QUEUE_MS = 30 * 60_000
const PASS_MS = 10 * 60_000
// Checks in a row that must find room before a queued command is called back.
const GOOD_CHECKS = 2
// One command is called back this often at most: each time costs a turn.
const MAX_WAKES = 3
// A background command whose slice stays empty this many checks is over.
const EMPTY_CHECKS = 12
// A background command nobody can see the end of gives its slot back after this.
const UNSEEN_MS = 2 * 60 * 60_000
const LABEL_LENGTH = 90
const SETTINGS_KEY = 'guardSettings'
const GPU_KEY = 'guardGpuGiB'
const CAP_ERROR = /^Failed to (?:find executable|start transient|connect to|create)/m

type Machine = { platform: Platform; facts: GuardMachine }

type Job = Omit<GuardLease, 'expiresAt'> & {
  slice: string | null
  taskId: string | null
  isBackground: boolean
  isNear: boolean
  isAllowed: boolean
  usesGpu: boolean
  peakGiB: number | null
  emptyChecks: number
  text: string
}

type Call = { id: string; command: string; input: object; isTerminal: boolean; isSubagent: boolean; hits: HeavyHit[] }
type Plan = { deny: string } | { job: Job; command: string }

// This copy of the module alone; the shared facts are in `$.store` and `$.state`.
let machine: Promise<Machine | undefined> | undefined
let capFolder: Promise<string | undefined> | undefined
let ticker: { cancel: () => void } | undefined
let isTicking = false
let lastHeartbeat = 0
const running = new Map<string, Job>()
const wakes = new Map<string, number>()

// For work beside the command: a failure there is nobody's problem.
export const quietly = (work: Promise<unknown>): void => {
  work.catch(() => undefined)
}

const labelOf = (command: string): string => {
  const line = command.trim().replace(/\s+/g, ' ')

  return line.length > LABEL_LENGTH ? `${line.slice(0, LABEL_LENGTH - 1)}…` : line
}

async function findMachine($: EngineInterface): Promise<Machine | undefined> {
  const { platform, isHosted } = await $.session.info()

  if (isHosted === true || platform === 'windows' || platform === 'unknown' || platform === undefined) {
    if (platform === 'windows' && (await $.store.get('guardToldWindows')) !== true) {
      await $.store.set('guardToldWindows', true)
      $.ui.toast('Resource Guard không hỗ trợ Windows nên đã tự tắt.')
    }

    return undefined
  }
  const kind = platform === 'macos' ? 'macos' : 'linux'
  const [hardware, hasGpu, storedGpu] = await Promise.all([readHardware($, kind), hasNvidia($, kind), $.store.get(GPU_KEY)])
  const facts = { ...hardware, hasGpu, vramGiB: hasGpu && typeof storedGpu === 'number' ? storedGpu : 0 }

  await changeMachine($, () => facts)

  return { platform: kind, facts }
}

export async function getMachine($: EngineInterface): Promise<Machine | undefined> {
  machine ??= findMachine($).catch(error => {
    machine = undefined
    throw error
  })

  return machine
}

export async function loadSettings($: EngineInterface): Promise<GuardSettings> {
  return settingsOf(await $.store.get(SETTINGS_KEY))
}

export async function saveSettings($: EngineInterface, change: Partial<GuardSettings>): Promise<void> {
  const settings = { ...(await loadSettings($)), ...change }

  await $.store.set(SETTINGS_KEY, settings)
  await changeSettings($, () => settings)
}

// Asks nvidia-smi, and remembers how much memory the GPU has.
export async function measureGpu($: EngineInterface): Promise<number> {
  const found = await getMachine($)
  const gpu = await askGpu($)
  const at = await $.clock.now()

  if (found !== undefined && Math.abs(found.facts.vramGiB - gpu.totalGiB) > 0.01) {
    found.facts = { ...found.facts, vramGiB: gpu.totalGiB }
    await $.store.set(GPU_KEY, gpu.totalGiB)
    await changeMachine($, () => found.facts)
  }
  await changeGpu($, () => ({ at, usedGiB: gpu.usedGiB }))

  return gpu.usedGiB
}

// The pass the person gave, used up by the one who takes it.
async function takePass($: EngineInterface, now: number): Promise<GuardPass | undefined> {
  if ((await readPassGiven($)) === null) {
    return undefined
  }
  let taken: GuardPass | undefined

  await changePassGiven($, pass => {
    taken = pass !== null && pass.expiresAt > now ? pass.kind : undefined

    return null
  })

  return taken
}

export async function givePass($: EngineInterface, kind: GuardPass): Promise<void> {
  const now = await $.clock.now()

  await changePassGiven($, () => ({ kind, expiresAt: now + PASS_MS }))
}

const capOf = (limits: Limits, sample: Sample, pass: GuardPass | undefined): Cap =>
  pass === 'light'
    ? {
        memoryMaxGiB: Math.min(limits.memoryMaxGiB, Math.max(1, Math.floor(sample.freeGiB - limits.keepGiB))),
        workers: Math.max(1, Math.floor(limits.workers / 2)),
      }
    : { memoryMaxGiB: limits.memoryMaxGiB, workers: limits.workers }

async function showNow($: EngineInterface, sample: Sample, jobs: GuardLease[]): Promise<void> {
  await changeNow($, () => ({ sample, jobs }))
  await changeTrail($, trail => [...trail, { at: sample.at, freeGiB: sample.freeGiB }].slice(-MAX_SAMPLES))
}

async function refuse($: EngineInterface, call: Call, verdict: Verdict, sample: Sample, limits: Limits, settings: GuardSettings): Promise<Plan> {
  // A subagent cannot be called back, so its commands are not queued.
  const isQueued = settings.queue && !call.isSubagent && !call.isTerminal && (wakes.get(call.command) ?? 0) < MAX_WAKES

  quietly(
    (async () => {
      await changeCard($, call.id, () => ({
        status: 'blocked', command: labelOf(call.command), text: verdict.text, causes: verdict.causes, sample,
        startedAt: sample.at, elapsedMs: 0, cap: null, peakGiB: null, usesGpu: call.hits.some(hit => hit.usesGpu), answer: isQueued ? 'queued' : 'none',
      }))
      if (isQueued) {
        await queueCommand($, call.id, call.command, verdict.causes, call.hits.some(hit => hit.usesGpu))
      }
      const history = await addHistory($, { at: sample.at, kind: 'blocked', command: labelOf(call.command), text: verdict.text })
      await changeHistory($, held => history ?? held)
    })(),
  )

  return { deny: denialOf(verdict, limits, isQueued) }
}

async function capCall($: EngineInterface, call: Call, cap: Cap, isSandboxed: boolean): Promise<string | undefined> {
  const slice = sliceOf(call.id)
  const command = isSandboxed || call.isTerminal ? undefined : cappedCommand(call.command, call.hits, cap, slice)

  if (command === undefined) {
    return undefined
  }
  capFolder ??= findCapFolder($).catch(() => undefined)

  if ((await capFolder) === undefined) {
    return undefined
  }

  return (await isCapAllowed($, call.input, { ...call.input, command })) ? command : undefined
}

async function isInSandbox($: EngineInterface, input: object): Promise<boolean> {
  const sandbox = (await $.settings.read({ key: 'sandbox' })) as { enabled?: boolean } | undefined

  return sandbox?.enabled === true && (input as { dangerouslyDisableSandbox?: boolean }).dangerouslyDisableSandbox !== true
}

// Everything before the command runs. undefined lets it run untouched.
async function prepare($: EngineInterface, call: Call, turn: { isLate: boolean }): Promise<Plan | undefined> {
  const now = await $.clock.now()

  if ((await readOffUntil($)) > now) {
    return undefined
  }
  const found = await getMachine($)

  if (found === undefined) {
    return undefined
  }
  const [measured, leases, settings, pass] = await Promise.all([
    readSample($, found.platform), readLeases($, now), loadSettings($), takePass($, now),
  ])
  const usesGpu = call.hits.some(hit => hit.usesGpu)
  const vramUsedGiB = usesGpu && settings.gpu && found.facts.hasGpu ? await measureGpu($).catch(() => null) : null
  const sample = { ...measured, vramUsedGiB }
  const limits = limitsOf(found.facts, settings.profile)
  let verdict = decide({ sample, jobs: leases.length, limits, pass })

  if (turn.isLate) {
    return undefined
  }
  if (verdict.kind === 'deny') {
    return refuse($, call, verdict, sample, limits, settings)
  }
  const [sessionId, folder] = await Promise.all([$.session.id(), $.session.cwd()])
  const lease = {
    id: call.id, sessionId, who: folder.split('/').filter(Boolean).at(-1) ?? folder,
    command: labelOf(call.command), startedAt: sample.at, ramGiB: null,
  }
  const claim = await claimLease($, lease, pass === 'once' ? Infinity : limits.heavyJobs)

  if (!claim.isClaimed) {
    // Another session took the last slot meanwhile.
    verdict = decide({ sample, jobs: claim.leases.length, limits, pass })

    return refuse($, call, verdict, sample, limits, settings)
  }
  const cap = capOf(limits, sample, pass)
  const command = await isInSandbox($, call.input)
    .then(isSandboxed => capCall($, call, cap, isSandboxed))
    .catch(() => undefined)

  if (turn.isLate) {
    quietly(releaseLease($, call.id, sample.at))

    return undefined
  }
  const job: Job = {
    ...lease, slice: command === undefined ? null : sliceOf(call.id), taskId: null, isBackground: false,
    isNear: verdict.kind === 'near', isAllowed: pass !== undefined, usesGpu, peakGiB: null, emptyChecks: 0, text: verdict.text,
  }

  if (!call.isTerminal) {
    // The end of a terminal command cannot be seen: its lease is left to run out.
    running.set(job.id, job)
    startTicker($)
  }
  quietly(
    (async () => {
      await changeCard($, call.id, () => ({
        status: verdict.kind === 'near' ? 'near' : 'run', command: lease.command, text: verdict.text, causes: verdict.causes, sample,
        startedAt: sample.at, elapsedMs: 0, cap: command === undefined ? null : cap, peakGiB: null, usesGpu, answer: 'none',
      }))
      await showNow($, sample, claim.leases)
      await dropQueued($, call.command)
      await changeSettings($, () => settings)
    })(),
  )
  if (verdict.kind === 'near' && settings.toast) {
    $.ui.toast(verdict.text)
  }

  return { job, command: command ?? call.command }
}

// The work, or undefined if it fails or is not done in time.
async function withDeadline<T>($: EngineInterface, ms: number, work: (turn: { isLate: boolean }) => Promise<T>): Promise<T | undefined> {
  const turn = { isLate: false }
  let timer: { cancel: () => void } | undefined
  const late = new Promise<undefined>(resolve => {
    timer = $.clock.after(ms, () => {
      turn.isLate = true
      resolve(undefined)
    })
  })

  try {
    return await Promise.race([work(turn).catch(() => undefined), late])
  } finally {
    timer?.cancel()
  }
}

type Ran = { deny?: string | undefined; isError?: boolean | undefined; text?: string | undefined; result?: unknown }

// Runs one call of a tool that takes a shell command, under the guard.
export async function guardCall<R extends Ran>(
  $: EngineInterface,
  e: { tool: string; tool_use_id: string; command: string; agentId?: string | undefined },
  run: (command: string) => Promise<R>,
): Promise<R | { deny: string }> {
  const hits = classify(e.command)

  if (hits.length === 0) {
    return run(e.command)
  }
  const { tool, tool_use_id: id, agentId, ...input } = e
  const call: Call = { id, command: e.command, input, isTerminal: tool !== 'Bash', isSubagent: agentId !== undefined, hits }
  const plan = await withDeadline($, PREPARE_MS, turn => prepare($, call, turn))

  if (plan === undefined) {
    return run(e.command)
  }
  if ('deny' in plan) {
    return plan
  }
  const { job, command } = plan
  let ran: R | undefined

  try {
    ran = await run(command)

    if (command !== e.command && CAP_ERROR.test(ran.text ?? '') && (await hasNeverStarted($, job))) {
      // systemd-run itself failed, so the heavy program never ran: cap nothing more
      // in this session, and run the line as written if it began with that program.
      capFolder = Promise.resolve(undefined)
      job.slice = null

      if (hits.length === 1 && /^\s*(?:cd\s+[^\s;&|]+\s*&&\s*)?$/.test(e.command.slice(0, hits[0]?.at))) {
        ran = await run(e.command)
      }
    }

    return ran
  } finally {
    settle($, job, ran, call.isTerminal)
  }
}

async function hasNeverStarted($: EngineInterface, job: Job): Promise<boolean> {
  const folder = await capFolder

  return folder !== undefined && job.slice !== null && (await readSlice($, folder, job.slice)) === undefined
}

function settle($: EngineInterface, job: Job, ran: Ran | undefined, isTerminal: boolean): void {
  const taskId = (ran?.result as { backgroundTaskId?: string } | undefined)?.backgroundTaskId

  if (ran !== undefined && ran.deny !== undefined) {
    // Refused by a rule or by the person: it never ran.
    running.delete(job.id)
    quietly(releaseLease($, job.id, job.startedAt).then(() => changeCard($, job.id, () => null)))
    quietly(stopIfIdle($))
  } else if (isTerminal) {
    quietly(changeCard($, job.id, card => card && { ...card, status: 'done', text: 'Đã gõ vào Terminal, guard không thấy được lúc nó xong' }))
  } else if (typeof taskId === 'string') {
    job.taskId = taskId
    job.isBackground = true
  } else {
    quietly(finishJob($, job, ran === undefined || ran.isError === true))
  }
}

async function finishJob($: EngineInterface, job: Job, isFailed: boolean): Promise<void> {
  if (!running.delete(job.id)) {
    return
  }
  const folder = job.slice === null ? undefined : await capFolder
  const slice = folder === undefined || job.slice === null ? undefined : await readSlice($, folder, job.slice)
  const peakGiB = slice?.peakGiB ?? job.peakGiB
  const now = await $.clock.now()
  const leases = await releaseLease($, job.id, now)
  const elapsedMs = now - job.startedAt

  await changeCard($, job.id, card => card && { ...card, status: isFailed ? 'failed' : 'done', elapsedMs, peakGiB })
  await changeNow($, held => held && { ...held, jobs: leases })
  const note = [
    job.isAllowed ? 'Bạn cho chạy một lần' : job.isNear ? 'Chạy sát ngưỡng' : isFailed ? 'Kết thúc có lỗi' : 'Chạy xong',
    peakGiB === null ? '' : `đỉnh ${ramOf(peakGiB)}`,
    durationOf(elapsedMs),
  ]
  const history = await addHistory($, {
    at: now, kind: job.isAllowed ? 'allowed' : isFailed ? 'failed' : job.isNear ? 'near' : 'done', command: job.command, text: note.filter(Boolean).join(' · '),
  })
  await changeHistory($, held => history ?? held)

  if ((await loadSettings($)).sound) {
    quietly($.audio.play({ base64: chime(), mime: 'audio/wav' }))
  }
  await stopIfIdle($)

  if (folder !== undefined) {
    await stopEmptySlices($, folder, new Set(leases.map(lease => sliceOf(lease.id))))
  }
}

export const durationOf = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000))

  return seconds < 60 ? `${seconds} giây` : `${Math.floor(seconds / 60)} phút${seconds % 60 === 0 ? '' : ` ${seconds % 60} giây`}`
}

// Two short soft notes, made here so the plugin ships no sound file.
const chime = (): string => {
  const rate = 8000
  const length = rate * 0.36
  const bytes = new Uint8Array(44 + length)
  const view = new DataView(bytes.buffer)
  const write = (at: number, text: string) => bytes.set([...text].map(char => char.charCodeAt(0)), at)

  write(0, 'RIFF')
  view.setUint32(4, 36 + length, true)
  write(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  write(36, 'data')
  view.setUint32(40, length, true)

  for (let index = 0; index < length; index += 1) {
    const isSecond = index > length / 2
    const seconds = (isSecond ? index - length / 2 : index) / rate
    bytes[44 + index] = 128 + 45 * Math.exp(-14 * seconds) * Math.sin(2 * Math.PI * (isSecond ? 880 : 660) * seconds)
  }

  return btoa(String.fromCharCode(...bytes))
}

// The end of background commands, told by their notice or by the list at a turn's end.
export function endBackground($: EngineInterface, isOver: (job: { id: string; taskId: string }) => boolean, isFailed = false): void {
  for (const job of [...running.values()]) {
    if (job.isBackground && job.taskId !== null && isOver({ id: job.id, taskId: job.taskId })) {
      quietly(finishJob($, job, isFailed))
    }
  }
}

export const hasBackground = (): boolean => [...running.values()].some(job => job.isBackground)

export function startTicker($: EngineInterface): void {
  ticker ??= $.clock.every(SAMPLE_MS, () => quietly(tick($)))
}

// The timer lives only while a job of this session runs, a command waits or the pane is open.
async function stopIfIdle($: EngineInterface): Promise<void> {
  const [queue, isPaneOpen] = await Promise.all([readQueue($), readIsPaneOpen($)])

  if (running.size > 0 || queue.length > 0 || isPaneOpen) {
    return
  }
  ticker?.cancel()
  ticker = undefined
  await changeNow($, () => null)
}

export async function tick($: EngineInterface): Promise<void> {
  if (isTicking) {
    return
  }
  isTicking = true

  try {
    if ((await readIsPaneOpen($)) && !(await $.ui.panes()).some(pane => pane.id === PANE)) {
      await changeIsPaneOpen($, () => false)
    }
    await stopIfIdle($)
    const found = ticker === undefined ? undefined : await getMachine($)

    if (found === undefined) {
      return
    }
    const sample = await readSample($, found.platform)

    if ([...running.values()].some(job => job.usesGpu) && found.facts.hasGpu && (await loadSettings($)).gpu) {
      sample.vramUsedGiB = await measureGpu($).catch(() => null)
    }
    await Promise.all([...running.values()].map(job => watchJob($, job, sample.at)))
    let leases = await readLeases($, sample.at)

    if (running.size > 0 && sample.at - lastHeartbeat >= HEARTBEAT_MS) {
      lastHeartbeat = sample.at
      leases = await renewLeases($, [...running.values()].map(leaseOf), sample.at)
    }
    await showNow($, sample, leases)
    await checkQueue($, sample, leases, found)
  } finally {
    isTicking = false
  }
}

const leaseOf = ({ id, sessionId, who, command, startedAt, ramGiB }: Job): Omit<GuardLease, 'expiresAt'> => ({ id, sessionId, who, command, startedAt, ramGiB })

async function watchJob($: EngineInterface, job: Job, now: number): Promise<void> {
  const folder = job.slice === null ? undefined : await capFolder
  const slice = folder === undefined || job.slice === null ? undefined : await readSlice($, folder, job.slice)

  if (slice !== undefined) {
    job.ramGiB = slice.ramGiB
    job.peakGiB = slice.peakGiB
  }
  job.emptyChecks = slice?.isPopulated === false ? job.emptyChecks + 1 : 0

  if (job.isBackground && (job.emptyChecks >= EMPTY_CHECKS || (job.slice === null && now - job.startedAt > UNSEEN_MS))) {
    await finishJob($, job, false)

    return
  }
  await changeCard($, job.id, card => card && { ...card, elapsedMs: now - job.startedAt, peakGiB: job.peakGiB })
}

export async function queueCommand($: EngineInterface, id: string, command: string, causes: Verdict['causes'], usesGpu: boolean): Promise<void> {
  const addedAt = await $.clock.now()
  const item: GuardQueued = { id, command, causes, usesGpu, addedAt, goodChecks: 0 }

  await changeQueue($, queue => [...queue.filter(held => held.command !== command), item].slice(-MAX_QUEUED))
  startTicker($)
}

export async function dropQueued($: EngineInterface, command: string): Promise<void> {
  if ((await readQueue($)).some(item => item.command === command)) {
    await changeQueue($, queue => queue.filter(item => item.command !== command))
  }
}

async function checkQueue($: EngineInterface, sample: Sample, leases: GuardLease[], found: Machine): Promise<void> {
  const [item] = await readQueue($)

  if (item === undefined) {
    return
  }
  if (sample.at - item.addedAt > QUEUE_MS) {
    await dropQueued($, item.command)
    await changeCard($, item.id, card => card && { ...card, answer: 'none' })

    return
  }
  const settings = await loadSettings($)
  const limits = limitsOf(found.facts, settings.profile)
  let hasRoom = decide({ sample, jobs: leases.length, limits }).kind !== 'deny'

  if (hasRoom && item.usesGpu && settings.gpu && found.facts.hasGpu) {
    const vramUsedGiB = await measureGpu($).catch(() => null)
    hasRoom = decide({ sample: { ...sample, vramUsedGiB }, jobs: leases.length, limits }).kind !== 'deny'
  }
  const goodChecks = hasRoom ? item.goodChecks + 1 : 0

  if (goodChecks < GOOD_CHECKS) {
    if (goodChecks !== item.goodChecks) {
      await changeQueue($, queue => queue.map(held => (held.id === item.id ? { ...held, goodChecks } : held)))
    }

    return
  }
  wakes.set(item.command, (wakes.get(item.command) ?? 0) + 1)
  await dropQueued($, item.command)
  await changeCard($, item.id, card => card && { ...card, answer: 'woken' })
  quietly(
    $.prompt.submit({
      text: `Resource Guard: đã đủ tài nguyên (RAM trống ${figure(sample.freeGiB)} GiB, load ${figure(sample.load)}, ${leases.length} việc nặng đang chạy). Nếu vẫn còn cần, hãy chạy lại lệnh đã bị chặn:\n\n${item.command}`,
    }),
  )
}

// What the person's three buttons on a refused command do. `command` is the whole
// text, as the row holds it.
export async function answerBlocked($: EngineInterface, id: string, command: string, card: GuardCard, answer: 'queued' | 'lighter' | 'allowed' | 'none'): Promise<void> {
  await changeCard($, id, held => held && { ...held, answer })

  if (answer === 'queued') {
    await queueCommand($, id, command, card.causes, card.usesGpu)

    return
  }
  await dropQueued($, command)

  if (answer === 'none') {
    return
  }
  const found = await getMachine($)
  const workers = found === undefined ? 1 : Math.max(1, Math.floor(limitsOf(found.facts, (await loadSettings($)).profile).workers / 2))

  await givePass($, answer === 'lighter' ? 'light' : 'once')
  await $.prompt.submit(
    answer === 'lighter'
      ? {
          text: `Người dùng muốn một bản nhẹ hơn của lệnh vừa bị Resource Guard chặn. Hãy chạy nó với tối đa ${workers} luồng, chia thành đợt nhỏ hơn nếu được. Guard sẽ cho bản này qua một lần.\n\n${command}`,
          consent: 'Người dùng bấm "Chạy bản nhẹ hơn" trên thẻ Resource Guard',
        }
      : {
          text: `Người dùng đã bấm cho phép lệnh vừa bị Resource Guard chặn chạy một lần. Hãy chạy lại nó.\n\n${command}`,
          consent: 'Người dùng bấm "Cho chạy một lần" trên thẻ Resource Guard',
        },
  )
}

export const canOfferLighter = (card: GuardCard): boolean => canRunLighter(card.causes)
