// Resource Guard: whether a heavy command may start, from numbers alone.

import type { Limits } from './guard-limits.js'
import type { Sample } from './guard-measure.js'

// What the person allowed: `once` passes every limit; `light` is for a smaller run,
// which is held to the RAM that must stay free and not to the load.
export type Pass = 'once' | 'light'

export type Cause = 'ram' | 'load' | 'psi' | 'jobs' | 'vram'

export type Verdict = {
  kind: 'run' | 'near' | 'deny'
  causes: Cause[]
  // One short line a person can read.
  text: string
}

// Close to a limit: this much free RAM above it, or this share of the load limit.
const NEAR_RAM_GIB = 1
const NEAR_LOAD = 0.85

// `2.9`, never `2.90` or `3.0`.
export const figure = (value: number): string => String(Math.round(value * 10) / 10)

// The RAM of a job, which may be tiny.
export const ramOf = (gib: number): string => (gib < 0.1 ? 'dưới 0.1 GiB' : `${figure(gib)} GiB`)

type Given = { sample: Sample; jobs: number; limits: Limits; pass?: Pass | undefined }

export const decide = ({ sample, jobs, limits, pass }: Given): Verdict => {
  const needed = pass === 'light' ? limits.keepGiB : limits.startGiB
  const vramGiB = sample.vramUsedGiB
  const over: [Cause, boolean, string][] = [
    ['ram', sample.freeGiB < needed, `RAM trống ${figure(sample.freeGiB)} GiB, cần ${figure(needed)} GiB`],
    ['load', pass !== 'light' && sample.load > limits.load, `load ${figure(sample.load)}, tối đa ${limits.load}`],
    ['psi', sample.psi !== null && sample.psi > limits.psi, `áp lực RAM ${figure(sample.psi ?? 0)}%, dừng ở ${limits.psi}%`],
    ['jobs', jobs >= limits.heavyJobs, `đang có ${jobs} việc nặng, tối đa ${limits.heavyJobs}`],
    ['vram', vramGiB !== null && limits.vramGiB > 0 && vramGiB > limits.vramGiB, `VRAM ${figure(vramGiB ?? 0)} GiB, tối đa ${figure(limits.vramGiB)} GiB`],
  ]
  const broken = over.filter(([, isOver]) => isOver)

  if (broken.length > 0 && pass !== 'once') {
    return { kind: 'deny', causes: broken.map(([cause]) => cause), text: broken.map(([, , text]) => text).join('; ') }
  }
  const spareGiB = sample.freeGiB - limits.startGiB

  if (spareGiB < NEAR_RAM_GIB) {
    const text = spareGiB < 0
      ? `RAM trống còn ${figure(sample.freeGiB)} GiB, dưới ngưỡng ${figure(limits.startGiB)} GiB`
      : `RAM trống còn ${figure(sample.freeGiB)} GiB, chỉ hơn ngưỡng ${figure(spareGiB)} GiB`

    return { kind: 'near', causes: ['ram'], text }
  }
  if (sample.load > limits.load * NEAR_LOAD) {
    return { kind: 'near', causes: ['load'], text: `Load ${figure(sample.load)}, gần ngưỡng ${limits.load}` }
  }
  if (broken.length > 0) {
    return { kind: 'near', causes: broken.map(([cause]) => cause), text: broken.map(([, , text]) => text).join('; ') }
  }

  return { kind: 'run', causes: [], text: '' }
}

// A smaller run helps against low RAM or a high load, not against a full house.
export const canRunLighter = (causes: readonly Cause[]): boolean =>
  causes.length > 0 && causes.every(cause => cause === 'ram' || cause === 'load')

// What Claude reads when a command is refused.
export const denialOf = (verdict: Verdict, limits: Limits, isQueued: boolean): string =>
  [
    `Resource Guard chặn lệnh này: ${verdict.text}.`,
    'Lệnh chưa chạy. Đừng chạy lại ngay.',
    isQueued
      ? 'Lệnh đã vào hàng chờ, guard sẽ nhắn khi đủ tài nguyên; trong lúc đó hãy làm việc khác hoặc kết thúc lượt.'
      : 'Hãy đợi việc nặng đang chạy xong.',
    canRunLighter(verdict.causes) ? `Cũng có thể đề nghị một bản nhỏ hơn (tối đa ${Math.max(1, Math.floor(limits.workers / 2))} luồng, chia đợt nhỏ).` : '',
    'Chỉ người dùng mới có thể cho qua, bằng nút trên thẻ hoặc /guard allow.',
  ]
    .filter(line => line !== '')
    .join(' ')
