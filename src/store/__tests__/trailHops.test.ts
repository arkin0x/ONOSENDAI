/**
 * trailHops.ts: what the page holds for Stirrings. Only other people's hops make routes; your own chain gives only
 * where you spawned and loaded in, and now and then a leg of this session's for one to follow.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { fastCoordBytes } from '../../lib/terrain/coords'
import type { ActionEvent, NostrEvent } from '../../lib/events'

const O = 1n << 40n
const NOW = 1_800_000_000
const ME = 'm'.repeat(64), ANN = 'a'.repeat(64)

/** Each made-up event carries the action it parses to. */
type Held = NostrEvent & { action: ActionEvent }
const chains = new Map<string, Held[]>()
let mine: Held[] = []

vi.mock('../../lib/neighborChains', () => ({ heldChains: () => chains.entries() }))
vi.mock('../../lib/events', async (orig) => ({ ...(await orig<typeof import('../../lib/events')>()), parseAction: (e: Held) => e.action }))
vi.mock('../useCyberspace', () => ({
  useCyberspace: { getState: () => ({ events: mine, identity: { pubkey: ME }, position: { x: O + 5000n, y: O, z: O }, headPlane: 0 }) },
  parsedActions: (events: Held[]) => events.map((e) => e.action),
}))

const { heldHopsNow, startTrailSession } = await import('../trailHops')

const hexAt = (x: bigint): string => bytesToHex(fastCoordBytes(x, O, O, 0))
/** A hop by `who` from x-7 to x at `at`; i names it. */
function hop(who: string, i: number, x: bigint, at: number, type = 'hop'): Held {
  const id = bytesToHex(sha256(new TextEncoder().encode(`${who}${i}`)))
  const action = { id, pubkey: who, createdAt: at, type, name: type, role: 'base', coordHex: '', position: { x, y: O, z: O }, plane: 0, prevCoordHex: type === 'spawn' ? null : hexAt(x - 7n) } as unknown as ActionEvent
  return { id, pubkey: who, created_at: at, kind: 3333, content: '', sig: '', tags: [], action }
}

beforeEach(() => {
  chains.clear()
  mine = []
  startTrailSession(NOW - 3600)
})

describe('the hops held for Stirrings', () => {
  it('are never your own: not your chain, nor your chain read back as someone nearby\'s', () => {
    mine = [hop(ME, 0, O, NOW - 7200, 'spawn'), ...Array.from({ length: 40 }, (_, i) => hop(ME, i + 1, O + BigInt(10 * i), NOW - 600 + i))]
    chains.set(ANN, Array.from({ length: 5 }, (_, i) => hop(ANN, i, O + 300n + BigInt(i), NOW - 100)))
    chains.set(ME, mine)
    const held = heldHopsNow(NOW)
    expect(held.hops.length).toBe(5)
    expect(held.hops.every((h) => h.pubkey === ANN)).toBe(true)
    expect(held.me).toBe(ME)
    expect(held.nowS).toBe(NOW)
  })

  it('keep where you spawned and where you loaded in clear', () => {
    mine = [hop(ME, 0, O, NOW - 7200, 'spawn'), hop(ME, 1, O + 7n, NOW - 60)]
    const held = heldHopsNow(NOW)
    expect(held.clear).toEqual([{ at: { x: O, y: O, z: O }, plane: 0 }, { at: { x: O + 5000n, y: O, z: O }, plane: 0 }])
  })

  it('name at most one leg of your own for a Stirring to follow, and only one made this session', () => {
    // Only legs from before this session: none to follow, however many.
    mine = Array.from({ length: 400 }, (_, i) => hop(ME, i, O + BigInt(7 * i), NOW - 20 * 3600 + i * 30))
    startTrailSession(NOW)
    expect(heldHopsNow(NOW + 10).own ?? null).toBeNull()
  })
})
