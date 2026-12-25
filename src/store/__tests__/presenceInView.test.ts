/**
 * presenceInView.test.ts - the people where VIEW rests are asked for, to draw them (owner, 2026-12-24: "why dont i see
 * other avatars in view mode when i know they are there?"; 2026-12-25, of a second feed for the view: "draw people
 * where view? yes").
 *
 * Presence follows your avatar's 27 sectors. A VIEW resting in another sector gets one subscription of its own on that
 * sector's 27 (the same filter), opened after the view has rested, closed when it leaves or VIEW ends, never at a zoom
 * where no avatar is drawn, and never counted: the sector chip, the chime and the crew prompts read presence alone.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Filter } from 'nostr-tools/filter'

/** Every live subscription opened, with its handler; `open` false once closed. */
const subs: Array<{ filter: Filter; onEvent: (ev: NostrEvent) => void; open: boolean }> = []

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  subscribe: (filter: Filter, onEvent: (ev: NostrEvent) => void) => {
    const s = { filter, onEvent, open: true }
    subs.push(s)
    return () => { s.open = false }
  },
  query: async () => [],
  queryEach: async () => [{ url: 'wss://relay.test/', outcome: 'answered' as const, events: [] }],
}))
vi.mock('../../lib/neighborChains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/neighborChains')>()),
  readChain: async () => null,
}))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { hopTemplate, positionHex, type NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { useCyberspace } from '../useCyberspace'
import { startPresence, stopPresence, usePresence } from '../usePresence'

const SECTOR = 1n << 30n
const here: Position = { x: 5n * SECTOR + 7n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }
const far: Position = { x: 40n * SECTOR + 100n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }
const farther: Position = { x: 80n * SECTOR + 100n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }

function hopBy(sk: Uint8Array, to: Position, createdAt: number): NostrEvent {
  return finalizeEvent(hopTemplate({ createdAt, genesisId: 'a'.repeat(64), previousId: 'b'.repeat(64), prevCoordHex: positionHex(to, 0), to, plane: 0, proofHash: 'c'.repeat(64), mn: '0'.repeat(16), mp: '00' }), sk) as NostrEvent
}

/** The open neighborhood subscriptions (no authors) whose X list is the given sector and its two neighbours. */
const onSector = (p: Position) => subs.filter((s) => s.open && !s.filter.authors && (s.filter['#X'] as string[] | undefined)?.[1] === String(p.x / SECTOR))

const view = (at: Position, scaleExp = 0): void => {
  useCyberspace.setState({ focus: { position: at, plane: 0, label: 'VIEW', drive: true, view: true }, cursor: at, anchor: at, anchorPlane: 0, scaleExp, walking: false })
}

beforeEach(() => {
  stopPresence()
  localStorage.clear()
  subs.length = 0
  const me = getPublicKey(generateSecretKey())
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me }, position: here, cursor: here, anchor: here, anchorPlane: 0, plane: 0, focus: null, spectate: null, targets: {}, scaleExp: 0 })
})

describe('the people where VIEW rests', () => {
  it('a VIEW resting in another sector asks for its 27 sectors, once it has rested', async () => {
    startPresence()
    expect(onSector(here)).toHaveLength(1)
    view(far)
    // Not at once: a view on its way somewhere asks nothing of the sectors it passes.
    await new Promise((r) => setTimeout(r, 200))
    expect(onSector(far)).toHaveLength(0)
    await vi.waitFor(() => expect(onSector(far)).toHaveLength(1), { timeout: 3000 })
    const f = onSector(far)[0].filter
    expect(f['#X']).toEqual(['39', '40', '41'])
    expect(f['#Y']).toEqual(['8', '9', '10'])
    expect(f['#Z']).toEqual(['2', '3', '4'])
    // Your own neighborhood's feed stays as it was.
    expect(onSector(here)).toHaveLength(1)
  })

  it('never counts: someone there is not in the sector chip, not an arrival, no chime', async () => {
    startPresence()
    await vi.waitFor(() => expect(usePresence.getState().loading).toBe(false), { timeout: 3000 })
    view(far)
    await vi.waitFor(() => expect(onSector(far)).toHaveLength(1), { timeout: 3000 })
    const sk = generateSecretKey()
    onSector(far)[0].onEvent(hopBy(sk, { ...far, x: far.x + 3n }, Math.floor(Date.now() / 1000)))
    expect(usePresence.getState().people[getPublicKey(sk)]).toBeUndefined()
    expect(usePresence.getState().arrivals).toBe(0)
    expect(usePresence.getState().others()).toHaveLength(0)
  })

  it('closes when VIEW ends, and when the view moves on to rest somewhere else', async () => {
    startPresence()
    view(far)
    await vi.waitFor(() => expect(onSector(far)).toHaveLength(1), { timeout: 3000 })
    const first = onSector(far)[0]
    view(farther)
    // Left at once; the next sector's only once the view rests there.
    expect(first.open).toBe(false)
    await vi.waitFor(() => expect(onSector(farther)).toHaveLength(1), { timeout: 3000 })
    const second = onSector(farther)[0]
    useCyberspace.setState({ focus: null, anchor: here, cursor: here, walking: true })
    expect(second.open).toBe(false)
    expect(subs.filter((s) => s.open && !s.filter.authors)).toHaveLength(1)
  })

  it('asks nothing at a zoom where no avatar is drawn, nor for a view in your own sector', async () => {
    startPresence()
    view(far, 10)
    view({ ...here, x: here.x + 5000n })
    useCyberspace.setState({ scaleExp: 0 })
    await new Promise((r) => setTimeout(r, 1500))
    expect(onSector(far)).toHaveLength(0)
    expect(subs.filter((s) => s.open && !s.filter.authors)).toHaveLength(1)
    view(far, 10)
    await new Promise((r) => setTimeout(r, 1500))
    expect(onSector(far)).toHaveLength(0)
  })
})
