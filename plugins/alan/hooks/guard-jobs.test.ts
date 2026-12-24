import { expect, test } from 'claude-code/testing'

import { claimLease, HEARTBEAT_MS, LEASE_MS, readLeases, releaseLease, renewLeases } from './guard-jobs.js'

// The shared store, as two sessions see it: a versioned write lands only on the
// version it read.
const machine = () => {
  const held = new Map<string, { value: unknown; version: number }>()
  let version = 0
  const store = {
    get: async (key: string, options?: { isVersioned: true }) => {
      const read = held.get(key) ?? { value: undefined, version: 0 }
      await Promise.resolve()
      return options === undefined ? read.value : read
    },
    set: async (key: string, value: unknown, options: { ifVersion: number }) => {
      if ((held.get(key)?.version ?? 0) !== options.ifVersion) {
        return { isSet: false, version: held.get(key)?.version ?? 0 }
      }
      version += 7
      held.set(key, { value: JSON.parse(JSON.stringify(value)), version })
      return { isSet: true, version }
    },
  }

  return { store } as any
}
const job = (id: string, startedAt = 0) => ({ id, sessionId: id, who: 'x', command: 'make', startedAt, ramGiB: null })

test('two sessions want the last slot: one gets it', async () => {
  const $ = machine()
  await claimLease($, job('a'), 3)
  await claimLease($, job('b'), 3)

  const both = await Promise.all([claimLease($, job('c'), 3), claimLease($, job('d'), 3)])

  expect(both.filter(one => one.isClaimed).length).toBe(1)
  expect((await readLeases($, 1)).length).toBe(3)
})

test('a crashed session loses its slot when the lease runs out', async () => {
  const $ = machine()
  await claimLease($, job('dead'), 1)

  expect((await claimLease($, job('next', LEASE_MS - 1), 1)).isClaimed).toBe(false)
  expect((await claimLease($, job('next', LEASE_MS), 1)).isClaimed).toBe(true)
  expect((await readLeases($, LEASE_MS)).map(lease => lease.id)).toEqual(['next'])
})

test('a heartbeat keeps a slot, also after the laptop slept', async () => {
  const $ = machine()
  await claimLease($, job('a'), 1)
  await renewLeases($, [job('a')], HEARTBEAT_MS)

  expect((await readLeases($, LEASE_MS + 1)).length).toBe(1)

  await renewLeases($, [job('a')], LEASE_MS * 50)

  expect((await readLeases($, LEASE_MS * 50 + 1)).length).toBe(1)
})

test('a job gives back its own slot alone', async () => {
  const $ = machine()
  await claimLease($, job('a'), 3)
  await claimLease($, job('b'), 3)
  await releaseLease($, 'a', 1)
  await releaseLease($, 'gone', 1)

  expect((await readLeases($, 1)).map(lease => lease.id)).toEqual(['b'])
})

test('a broken list counts as empty', async () => {
  const $ = machine()
  await $.store.set('guardLeases', { odd: true }, { ifVersion: 0 })

  expect(await readLeases($, 0)).toEqual([])
  expect((await claimLease($, job('a'), 1)).isClaimed).toBe(true)
})
