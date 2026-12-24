import { expect, test } from 'claude-code/testing'

import { canRunLighter, decide, denialOf } from './guard-decide.js'
import { limitsOf } from './guard-limits.js'
import { parseCpuList, parseGpu, parseLoad, parseMeminfo, parsePressure, parseVmStat } from './guard-measure.js'

const limits = limitsOf({ ramGiB: 14.4, threads: 16, vramGiB: 8 }, 'mine')
const CALM = { at: 0, freeGiB: 8, load: 3, psi: 0, vramUsedGiB: null }
const judge = (change: object, jobs = 0, pass?: 'once' | 'light') => decide({ sample: { ...CALM, ...change }, jobs, limits, pass })

test('a calm machine runs the command', async () => {
  expect(judge({}).kind).toBe('run')
  expect(judge({ psi: null }).kind).toBe('run')
})

test('each limit refuses on its own, and says its number', async () => {
  expect(judge({ freeGiB: 2.3 })).toEqual({ kind: 'deny', causes: ['ram'], text: 'RAM trống 2.3 GiB, cần 2.9 GiB' })
  expect(judge({ load: 13.5 }).text).toBe('load 13.5, tối đa 13')
  expect(judge({ psi: 14 }).causes).toEqual(['psi'])
  expect(judge({}, 3).causes).toEqual(['jobs'])
  expect(judge({ vramUsedGiB: 7 }).causes).toEqual(['vram'])
  expect(judge({ freeGiB: 1, load: 20 }, 3).causes).toEqual(['ram', 'load', 'jobs'])
})

test('standing exactly at a limit still runs, as a near miss', async () => {
  expect(judge({ freeGiB: 2.9 }).kind).toBe('near')
  expect(judge({ load: 13 }).kind).toBe('near')
  expect(judge({ psi: 10 }).kind).toBe('run')
  expect(judge({}, 2).kind).toBe('run')
})

test('near a limit it runs with a note', async () => {
  expect(judge({ freeGiB: 3.3 })).toEqual({ kind: 'near', causes: ['ram'], text: 'RAM trống còn 3.3 GiB, chỉ hơn ngưỡng 0.4 GiB' })
  expect(judge({ load: 11.5 }).kind).toBe('near')
  expect(judge({ load: 11 }).kind).toBe('run')
  expect(judge({ freeGiB: 4 }).kind).toBe('run')
})

test("the person's pass opens the way", async () => {
  expect(judge({ freeGiB: 0.5, load: 40, psi: 50 }, 5, 'once').kind).toBe('near')
  expect(judge({ freeGiB: 2, load: 20 }, 0, 'light').kind).toBe('near')
  expect(judge({ freeGiB: 1.2 }, 0, 'light').kind).toBe('deny')
  expect(judge({ freeGiB: 2 }, 3, 'light').causes).toEqual(['jobs'])
})

test('a lighter run is offered only where it helps', async () => {
  expect(canRunLighter(['ram', 'load'])).toBe(true)
  expect(canRunLighter(['ram', 'jobs'])).toBe(false)
  expect(canRunLighter(['psi'])).toBe(false)
})

test('the refusal says the numbers and what to do', async () => {
  const text = denialOf(judge({ freeGiB: 2.3 }), limits, true)

  expect(text).toContain('RAM trống 2.3 GiB, cần 2.9 GiB')
  expect(text).toContain('Đừng chạy lại ngay')
  expect(text).toContain('hàng chờ')
  expect(text).toContain('tối đa 5 luồng')
  expect(denialOf(judge({}, 3), limits, false)).not.toContain('luồng')
})

test('the system files are read right, and a broken one throws', async () => {
  const memory = parseMeminfo('MemTotal:       15062120 kB\nMemFree: 1971988 kB\nMemAvailable:    5845196 kB\n')

  expect(memory.totalGiB.toFixed(2)).toBe('14.36')
  expect(memory.freeGiB.toFixed(2)).toBe('5.57')
  expect(parseLoad('4.81 4.48 5.34 6/2613 2652542\n')).toBe(4.81)
  expect(parseLoad('{ 2.10 1.90 1.80 }\n')).toBe(2.1)
  expect(parsePressure('some avg10=3.25 avg60=0.04 avg300=0.20 total=1\nfull avg10=0.00')).toBe(3.25)
  expect(parseCpuList('0-15\n')).toBe(16)
  expect(parseCpuList('0-3,8-11,20')).toBe(9)
  expect(parseGpu('512, 8192\n').totalGiB).toBe(8)
  expect(parseVmStat('Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:  65536.\nPages inactive: 65536.\n')).toBe(2)
  expect(() => parseMeminfo('')).toThrow()
  expect(() => parseGpu('N/A')).toThrow()
})
