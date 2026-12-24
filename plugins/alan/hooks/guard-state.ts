// Resource Guard: the values its drawings read, and the settings of this machine.
// The engine lists the values a file names, so each is read and changed from here.

import { atom, memberOf, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { GuardCard, GuardGpu, GuardHistory, GuardMachine, GuardNow, GuardPassGiven, GuardQueued, GuardSettings, GuardTab, GuardTrail } from '../types'

const SHAPE = { shape: 'guard-1' }

export const DEFAULT_SETTINGS: GuardSettings = { profile: 'mine', gpu: true, queue: true, band: true, toast: true, sound: false }
export const EMPTY_HISTORY: GuardHistory = { lines: [], day: '', heavy: 0, blocked: 0 }

const machineState = atom({ plugin: 'alan', key: 'guardMachine' } as const, null, SHAPE)
const settingsState = atom({ plugin: 'alan', key: 'guardSettings' } as const, DEFAULT_SETTINGS, SHAPE)
const nowState = atom({ plugin: 'alan', key: 'guardNow' } as const, null, SHAPE)
const trailState = atom({ plugin: 'alan', key: 'guardTrail' } as const, [], SHAPE)
const gpuState = atom({ plugin: 'alan', key: 'guardGpu' } as const, null, SHAPE)
const queueState = atom({ plugin: 'alan', key: 'guardQueue' } as const, [], SHAPE)
const historyState = atom({ plugin: 'alan', key: 'guardHistory' } as const, EMPTY_HISTORY, SHAPE)
// How often systemd-oomd killed something today; null when it cannot be read.
const killsState = atom({ plugin: 'alan', key: 'guardKills' } as const, null, SHAPE)
const passState = atom({ plugin: 'alan', key: 'guardPass' } as const, null, SHAPE)
const offUntilState = atom({ plugin: 'alan', key: 'guardOffUntil' } as const, 0, SHAPE)
const tabState = atom({ plugin: 'alan', key: 'guardTab' } as const, 'now', SHAPE)
const isPaneOpenState = atom({ plugin: 'alan', key: 'guardIsPaneOpen' } as const, false, SHAPE)

// One card for each heavy command, by the id of its tool call.
const cardState = atom({ plugin: 'alan', key: 'guardCards' } as const, null, SHAPE)

// Whatever the store holds, the answer is whole.
export const settingsOf = (stored: unknown): GuardSettings => {
  const given = typeof stored === 'object' && stored !== null ? (stored as Partial<GuardSettings>) : {}
  const isOn = (key: 'gpu' | 'queue' | 'band' | 'toast' | 'sound') => (typeof given[key] === 'boolean' ? given[key] : DEFAULT_SETTINGS[key])

  return {
    profile: given.profile === 'safe' ? 'safe' : 'mine',
    gpu: isOn('gpu'),
    queue: isOn('queue'),
    band: isOn('band'),
    toast: isOn('toast'),
    sound: isOn('sound'),
  }
}

type Change<T> = (held: T) => T

export async function readMachine($: EngineInterface): Promise<GuardMachine | null> {
  return read($, machineState)
}
export async function changeMachine($: EngineInterface, change: Change<GuardMachine | null>): Promise<void> {
  await update($, machineState, change)
}

export async function readSettings($: EngineInterface): Promise<GuardSettings> {
  return read($, settingsState)
}
export async function changeSettings($: EngineInterface, change: Change<GuardSettings>): Promise<void> {
  await update($, settingsState, change)
}

export async function readNow($: EngineInterface): Promise<GuardNow | null> {
  return read($, nowState)
}
export async function changeNow($: EngineInterface, change: Change<GuardNow | null>): Promise<void> {
  await update($, nowState, change)
}

export async function readTrail($: EngineInterface): Promise<GuardTrail> {
  return read($, trailState)
}
export async function changeTrail($: EngineInterface, change: Change<GuardTrail>): Promise<void> {
  await update($, trailState, change)
}

export async function readGpu($: EngineInterface): Promise<GuardGpu | null> {
  return read($, gpuState)
}
export async function changeGpu($: EngineInterface, change: Change<GuardGpu | null>): Promise<void> {
  await update($, gpuState, change)
}

export async function readQueue($: EngineInterface): Promise<GuardQueued[]> {
  return read($, queueState)
}
export async function changeQueue($: EngineInterface, change: Change<GuardQueued[]>): Promise<void> {
  await update($, queueState, change)
}

export async function readHistory($: EngineInterface): Promise<GuardHistory> {
  return read($, historyState)
}
export async function changeHistory($: EngineInterface, change: Change<GuardHistory>): Promise<void> {
  await update($, historyState, change)
}

export async function readKills($: EngineInterface): Promise<number | null> {
  return read($, killsState)
}
export async function changeKills($: EngineInterface, change: Change<number | null>): Promise<void> {
  await update($, killsState, change)
}

export async function readPassGiven($: EngineInterface): Promise<GuardPassGiven | null> {
  return read($, passState)
}
export async function changePassGiven($: EngineInterface, change: Change<GuardPassGiven | null>): Promise<void> {
  await update($, passState, change)
}

export async function readOffUntil($: EngineInterface): Promise<number> {
  return read($, offUntilState)
}
export async function changeOffUntil($: EngineInterface, change: Change<number>): Promise<void> {
  await update($, offUntilState, change)
}

export async function readTab($: EngineInterface): Promise<GuardTab> {
  return read($, tabState)
}
export async function changeTab($: EngineInterface, change: Change<GuardTab>): Promise<void> {
  await update($, tabState, change)
}

export async function readIsPaneOpen($: EngineInterface): Promise<boolean> {
  return read($, isPaneOpenState)
}
export async function changeIsPaneOpen($: EngineInterface, change: Change<boolean>): Promise<void> {
  await update($, isPaneOpenState, change)
}

export async function readCard($: EngineInterface, id: string): Promise<GuardCard | null> {
  return read($, memberOf(cardState, { requestId: id }))
}
export async function changeCard($: EngineInterface, id: string, change: Change<GuardCard | null>): Promise<void> {
  await update($, memberOf(cardState, { requestId: id }), change)
}
