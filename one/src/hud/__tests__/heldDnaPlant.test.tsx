/**
 * heldDnaPlant.test.tsx: a DNA held in ITEMS plants (owner, 2026-12-09: "how do i use my moon blossom dna? it seems
 * that i cant. i can only plant new seeds from the pre-approved dna list baked into the app"). Its row EQUIPs as a seed
 * slot and PLACEs into SEED on it; SEED lists it under YOUR DNA and plants it as its own event, at its own size limit.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
const { TUTORIAL_EVENT_ID, moonEvent } = await vi.hoisted(async () => {
  const { TUTORIAL_DNA_EVENT } = await import('../../tutorial/dna')
  return { TUTORIAL_EVENT_ID: TUTORIAL_DNA_EVENT.id, moonEvent: TUTORIAL_DNA_EVENT }
})
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  // The relays hold the moon blossom (the owner published it), and nothing else.
  query: vi.fn(async (f: { ids?: string[] }) => (f.ids?.includes(TUTORIAL_EVENT_ID) ? [JSON.parse(JSON.stringify(moonEvent))] : [])),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { createElement } from 'react'
import type { HeldItem } from '../../lib/inventory'
import { TUTORIAL_DNA_EVENT } from '../../tutorial/dna'
import { heldDnaById, heldDnaOf, heldDnas, isDnaId } from '../../lib/seeds/heldDna'
import { SEED_DNAS, seedDnaId } from '../../lib/seeds/seedDnas'
import { useShards } from '../../store/useShards'
import { itemEntry } from '../../terrain/bagPlace'
import { resolveHeld, startHeld } from '../../store/hotbarPlace'
import { useInventory } from '../../store/useInventory'
import { useStash } from '../stash'
import { SeedCompose } from '../SeedCompose'
import { mount, settled } from '../../test/elementRoot'

const ev = TUTORIAL_DNA_EVENT
/** The welcome chest's moon blossom, taken into ITEMS: found, written by the owner, not by you. */
const row: HeldItem = {
  rowKey: `me/${ev.id}`, owner: 'me', id: ev.id, type: 'dna', name: 'moon blossom DNA', event: ev, author: ev.pubkey, verified: true,
  source: 'taken', place: null, from: null, at: 1,
} as HeldItem

beforeEach(() => { useInventory.setState({ owner: 'me', items: { [row.id]: row }, storage: 'memory' }) })
afterEach(() => { useInventory.setState({ items: {} }); useStash.setState({ seed: false, seedPick: null }) })

describe('a DNA held in ITEMS', () => {
  it('reads as a DNA to plant: its event id, its name, its text and its own size limit; not once archived or cleared', () => {
    const d = heldDnaOf(row)!
    expect(d).toMatchObject({ id: ev.id, name: 'moon blossom', text: ev.content })
    expect(d.caps).toEqual({ vertices: 2048, symbols: 2048, generations: 32 })
    expect(heldDnaOf({ ...row, archived: 1 })).toBeNull()
    expect(heldDnaOf({ ...row, cleared: 1 })).toBeNull()
    expect(heldDnaOf({ ...row, type: 'message' })).toBeNull()
    // A mixed DNA (empty content) is not grown yet.
    expect(heldDnaOf({ ...row, event: { ...ev, content: '' } })).toBeNull()
    expect(heldDnas({ a: row, b: { ...row } }).map((x) => x.id)).toEqual([ev.id])
    expect(heldDnaById({ a: row }, ev.id)?.name).toBe('moon blossom')
    expect(isDnaId(SEED_DNAS[0].name)).toBe(false)
    expect(isDnaId(ev.id)).toBe(true)
  })

  it('its row in the BAG EQUIPs as a seed slot by its event id, though someone else wrote it', () => {
    expect(itemEntry(row, 'someone-else')).toEqual({ entry: { kind: 'seed', id: ev.id, name: 'moon blossom' } })
    expect(itemEntry({ ...row, archived: 1 }, 'me').entry).toBeNull()
    // A held copy of a DNA SEED lists is that one, by its name: one slot, and SEED opens on it (review).
    const listedId = seedDnaId(SEED_DNAS[0].name)!
    const listedRow = { ...row, id: listedId, event: { ...ev, id: listedId } }
    expect(itemEntry(listedRow, 'me')).toEqual({ entry: { kind: 'seed', id: SEED_DNAS[0].name } })
  })

  it('a seed slot naming it is found, by name; gone from ITEMS, the slot says so', () => {
    expect(resolveHeld({ kind: 'seed', id: ev.id })).toEqual({ name: 'moon blossom', missing: false })
    // A listed DNA is still found by its name.
    expect(resolveHeld({ kind: 'seed', id: SEED_DNAS[0].name }).missing).toBe(false)
    useInventory.setState({ items: {} })
    expect(resolveHeld({ kind: 'seed', id: ev.id, name: 'moon blossom' })).toEqual({ name: 'moon blossom', missing: true })
    expect(startHeld({ kind: 'seed', id: ev.id })).toBe('That DNA is no longer in your ITEMS.')
  })

  it('its PLACE opens SEED on it', () => {
    expect(startHeld({ kind: 'seed', id: ev.id })).toBeNull()
    expect(useStash.getState()).toMatchObject({ seed: true, seedPick: ev.id })
  })

  it('SEED lists it first, under YOUR DNA, opens on it, and plants it at the size limit its event sets', async () => {
    useStash.setState({ seedPick: ev.id })
    const m = await mount(createElement(SeedCompose, { onDone: () => {} }))
    try {
      await settled()
      const select = m.all().find((h) => h.type === 'select')!
      expect(select.props.value).toBe(`dna:${ev.id}`)
      const groups = m.all().filter((h) => h.type === 'optgroup').map((h) => h.props.label)
      expect(groups[0]).toBe('YOUR DNA')
      expect(m.says('MOON BLOSSOM')).toBe(true)
      expect(m.says('SIZE LIMIT SET BY THIS DNA')).toBe(true)
      expect(m.says('PRICE 16 BITS')).toBe(true)
      // PLANT lines the seed up naming the DNA's own event, at the size limit it sets.
      const start = vi.spyOn(useShards.getState(), 'startDeploySeed').mockImplementation(() => {})
      try {
        // SEED measures where the bloom lands first (useSeedFit, after 120ms): PLANT waits for it.
        for (let i = 0; i < 150 && m.buttons(/PLANT/)[0]?.props.disabled; i++) await new Promise((r) => setTimeout(r, 20))
        await m.press(/PLANT/)
        expect(start).toHaveBeenCalledWith(expect.objectContaining({ text: ev.content, dnaId: ev.id, caps: { vertices: 2048, symbols: 2048, generations: 32 } }))
      } finally { start.mockRestore() }
    } finally {
      await m.unmount()
    }
  })

  it('one no relay holds (a chest\'s, protected): SEED says nobody else could grow it, and PLANT stays off', async () => {
    const priv = { ...ev, id: 'f'.repeat(64) }
    useInventory.setState({ items: { [priv.id]: { ...row, id: priv.id, event: priv } } })
    useStash.setState({ seedPick: priv.id })
    const m = await mount(createElement(SeedCompose, { onDone: () => {} }))
    try {
      await settled()
      expect(m.says('THIS DNA IS NOT ON THE RELAYS, SO NOBODY ELSE COULD GROW IT')).toBe(true)
      expect(m.buttons(/PLANT/)[0]!.props.disabled).toBe(true)
    } finally {
      await m.unmount()
    }
  })
})
