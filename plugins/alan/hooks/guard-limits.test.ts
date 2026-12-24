import { expect, test } from 'claude-code/testing'

import { limitsOf } from './guard-limits.js'

const OWNER = { ramGiB: 14.4, threads: 16, vramGiB: 8 }

test("the owner's machine gets the numbers of my-rules", async () => {
  expect(limitsOf(OWNER, 'mine')).toEqual({
    startGiB: 2.9, keepGiB: 1.4, memoryMaxGiB: 9, workers: 11, load: 13, vramGiB: 6.8, psi: 10, heavyJobs: 3,
  })
})

test('the safe profile is stricter', async () => {
  expect(limitsOf(OWNER, 'safe')).toEqual({
    startGiB: 3.6, keepGiB: 2.2, memoryMaxGiB: 6, workers: 10, load: 12, vramGiB: 6.4, psi: 10, heavyJobs: 2,
  })
})

test('an 8 GiB laptop stands on the floors and runs two jobs', async () => {
  expect(limitsOf({ ramGiB: 8, threads: 8, vramGiB: 0 }, 'mine')).toEqual({
    startGiB: 2, keepGiB: 1, memoryMaxGiB: 5, workers: 6, load: 6, vramGiB: 0, psi: 10, heavyJobs: 2,
  })
})

test('a 32 GiB desktop gets more room', async () => {
  expect(limitsOf({ ramGiB: 32, threads: 24, vramGiB: 12 }, 'mine')).toEqual({
    startGiB: 6.4, keepGiB: 3.2, memoryMaxGiB: 21, workers: 17, load: 19, vramGiB: 10.2, psi: 10, heavyJobs: 3,
  })
})

test('a tie rounds to even, as Python does', async () => {
  // 15 threads at 70% is 10.5: Python answers 10.
  expect(limitsOf({ ramGiB: 16, threads: 15, vramGiB: 0 }, 'mine').workers).toBe(10)
  // A fifth of 36.25 GiB is 7.25: Python answers 7.2.
  expect(limitsOf({ ramGiB: 36.25, threads: 16, vramGiB: 0 }, 'mine').startGiB).toBe(7.2)
})
