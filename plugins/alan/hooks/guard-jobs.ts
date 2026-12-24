// Resource Guard: the machine's list of heavy jobs, shared by every Claude session.
// Each job holds a lease that runs out by itself, so a session that crashed never
// keeps a slot for long. A running session renews its leases.

import type { EngineInterface } from 'claude-code'

export type Lease = {
  id: string
  sessionId: string
  // Which session, in words a person knows.
  who: string
  command: string
  startedAt: number
  expiresAt: number
  ramGiB: number | null
}

export const LEASE_MS = 90_000
export const HEARTBEAT_MS = 30_000
const LEASES_KEY = 'guardLeases'
const MAX_TRIES = 8

export const liveLeases = (stored: unknown, now: number): Lease[] =>
  (Array.isArray(stored) ? (stored as Lease[]) : []).filter(
    lease => typeof lease?.id === 'string' && lease.expiresAt > now,
  )

export async function readLeases($: EngineInterface, now: number): Promise<Lease[]> {
  return liveLeases(await $.store.get(LEASES_KEY), now)
}

// Applies `change` to the live leases, again if another session wrote meanwhile.
// `change` answers undefined to leave them as they are.
async function changeLeases(
  $: EngineInterface,
  now: number,
  change: (leases: Lease[]) => Lease[] | undefined,
): Promise<{ isChanged: boolean; leases: Lease[] }> {
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const held = await $.store.get(LEASES_KEY, { isVersioned: true })
    const leases = liveLeases(held.value, now)
    const next = change(leases)

    if (next === undefined) {
      return { isChanged: false, leases }
    }
    const { isSet } = await $.store.set(LEASES_KEY, next, { ifVersion: held.version })

    if (isSet) {
      return { isChanged: true, leases: next }
    }
  }
  throw new Error('Resource Guard: the job list is too busy')
}

// Takes a slot, unless `maxJobs` are taken. Two sessions never get the same last one.
export async function claimLease(
  $: EngineInterface,
  lease: Omit<Lease, 'expiresAt'>,
  maxJobs: number,
): Promise<{ isClaimed: boolean; leases: Lease[] }> {
  const { isChanged, leases } = await changeLeases($, lease.startedAt, held =>
    held.length >= maxJobs ? undefined : [...held, { ...lease, expiresAt: lease.startedAt + LEASE_MS }],
  )

  return { isClaimed: isChanged, leases }
}

// Renews this session's leases; one that ran out while the laptop slept comes back.
export async function renewLeases($: EngineInterface, own: readonly Omit<Lease, 'expiresAt'>[], now: number): Promise<Lease[]> {
  const ids = new Set(own.map(lease => lease.id))
  const { leases } = await changeLeases($, now, held => [
    ...held.filter(lease => !ids.has(lease.id)),
    ...own.map(lease => ({ ...lease, expiresAt: now + LEASE_MS })),
  ])

  return leases
}

export async function releaseLease($: EngineInterface, id: string, now: number): Promise<Lease[]> {
  const { leases } = await changeLeases($, now, held =>
    held.some(lease => lease.id === id) ? held.filter(lease => lease.id !== id) : undefined,
  )

  return leases
}
