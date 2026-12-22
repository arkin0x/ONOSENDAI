/**
 * blueprintLootTaken.test.tsx: a blueprint taken out of an opened chest
 * leaves the loot floating over it at once, for the one who took it
 * (arkinox, 2026-12-04: "taking the blueprints didnt cause the floating
 * scrolls to disappear"). A blueprint is taken into BLUEPRINTS, never ITEMS,
 * and the world read its loot again only when ITEMS changed: the sheets
 * stayed until something else redrew it. ChestLooks is mounted over an opened
 * chest holding two blueprints and a message, and TAKE A COPY on one, then
 * TAKE ALL, are each followed by the loot it hands the chest, with no reload.
 *
 * And a blueprint floats out as a blueprint sheet, never the message's scroll
 * ("aren't messages shown as scrolls too?").
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('@react-three/fiber', async (real) => ({ ...(await real<object>()), useFrame: () => undefined }))
vi.mock('../ShardMesh', async () => {
  const { createElement } = await import('react')
  return { CUBE_EDGES: 'outline', ShardMesh: (props: object) => createElement('shardmesh', props) }
})
// The chest drawn as what it holds: LookMark hands its body the dim, and ChestLoot is read by what it is given.
vi.mock('../LookMark', async (real) => ({ ...(await real<object>()), LookMark: ({ children }: { children: (s: { dim: number }) => unknown }) => children({ dim: 1 }) }))
vi.mock('../ChestLoot', async (real) => {
  const { createElement } = await import('react')
  return { ...(await real<object>()), ChestLoot: (props: object) => createElement('chestloot', props) }
})

import { createElement } from 'react'
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import type { ViewAxes } from '../../lib/space'
import type { ChestEntry } from '../../lib/chests'
import type { NostrEvent } from '../../lib/events'
import type { LootObject } from '../../lib/lootObjects'
import type { HeldPlace } from '../../lib/inventory'
import { recordTemplate, sheetShape, type Arrangement } from '../../lib/blueprint/format'
import { mount, settled, type Host } from '../../test/elementRoot'
import { ChestLooks } from '../ChestLooks'
import { takeContents } from '../../hud/ItemRows'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { standAt, fromYours } from '../../test/standAt'
import { useInventory } from '../../store/useInventory'
import { rememberOpened, useOpenedChests } from '../../store/useOpenedChests'
import { useShards } from '../../store/useShards'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const ARRANGEMENT: Arrangement = { size: [3, 1, 3], cells: Uint16Array.from([0, 1, 0, 1, 40, 1, 0, 1, 0]) }
const maker = generateSecretKey()

function record(title: string, lookup: string): NostrEvent {
  const shape = sheetShape(ARRANGEMENT, (i) => i !== 4)
  const t = recordTemplate({ lookup, sheet: { ...shape, lock: 'standard', prize: { reveal: 'description', text: 'A small lamp.' } }, sealed: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', title, createdAt: 1_790_000_000 })
  return finalizeEvent(t, maker) as unknown as NostrEvent
}

let n = 0
function entry(body: ChestEntry['body']): ChestEntry {
  const id = (++n).toString(16).padStart(64, '0')
  return { id, event: { id, pubkey: 'ab'.repeat(32), created_at: 1, kind: 1, tags: [], content: '', sig: '' }, verified: true, body }
}

const hat = record('Santa Hat', 'a1'.repeat(32))
const wreath = record('Christmas Wreath', 'a2'.repeat(32))
const cardHat = entry({ type: 'blueprint', blueprint: { record: hat, title: 'Santa Hat' } })
const cardWreath = entry({ type: 'blueprint', blueprint: { record: wreath, title: 'Christmas Wreath' } })
const note = entry({ type: 'message', text: 'merry christmas' })

const chestId = 'c7'.repeat(32)
const lock = 'cd'.repeat(32)
const author = 'ab'.repeat(32)
const place: HeldPlace = { lookupId: 'ab'.repeat(32), bagId: 'ff'.repeat(32), at: { x: '1', y: '2', z: '3' }, plane: 0, height: 3, author }

/** The loot ChestLoot is handed over the chest now. */
function loot(all: Host[]): LootObject[] {
  return (all.find((h) => h.type === 'chestloot')?.props.loot as LootObject[] | undefined) ?? []
}

beforeEach(() => {
  const me = useCyberspace.getState().identity.pubkey
  const here = { x: (1n << 60n) + 9n, y: 1n << 59n, z: 1n << 58n }
  standAt(here)
  useCyberspace.setState({ anchor: { ...here }, anchorPlane: 0, scaleExp: 0 })
  useInventory.setState({ owner: me, items: {}, storage: 'memory' })
  useBlueprints.setState({ owner: me, cards: [], fresh: new Set() })
  const chest = { name: "XOR's Christmas Loot", lockPubkey: lock, senderPubkey: 'ce'.repeat(32), requires: 'a key', payload: '' }
  const inner = { id: chestId, pubkey: author, kind: 1, created_at: 1, tags: [], content: '', sig: '0'.repeat(128) }
  useShards.getState().addDiscovered([{ eventId: chestId, keyHex: '11'.repeat(32), bagId: 'ff'.repeat(32), lookupId: 'ab'.repeat(32), author, at: { ...here, x: here.x + 2n }, plane: 0, height: 3, createdAt: 1, type: 'chest', chest, inner }] as never)
  rememberOpened(me, chestId, lock, [cardHat, cardWreath, note])
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
})

afterEach(() => {
  useOpenedChests.setState({ opened: {} })
  useShards.setState({ discovered: {} })
})

describe('blueprints over an opened chest', () => {
  it('float out as blueprint sheets, one each with its record, apart from the message’s scroll', async () => {
    const m = await mount(createElement(ChestLooks, { axes: AXES }))
    expect(loot(m.all()).map((o) => [o.kind, o.ids])).toEqual([['scroll', [note.id]], ['blueprint', [cardHat.id]], ['blueprint', [cardWreath.id]]])
    expect(loot(m.all()).find((o) => o.ids[0] === cardHat.id)?.record).toEqual(hat)
    await m.unmount()
  })

  it('TAKE A COPY on one takes its sheet off the chest at once, and leaves the rest', async () => {
    const m = await mount(createElement(ChestLooks, { axes: AXES }))
    expect(loot(m.all())).toHaveLength(3)
    // What TAKE A COPY does (ItemRows TakeCopy): the record into BLUEPRINTS, ITEMS untouched.
    expect(useBlueprints.getState().addFound(hat, author, fromYours())).not.toBeNull()
    await settled()
    expect(loot(m.all()).map((o) => o.ids[0])).toEqual([note.id, cardWreath.id])
    await m.unmount()
  })

  it('TAKE ALL takes every sheet and the scroll off the chest at once', async () => {
    const m = await mount(createElement(ChestLooks, { axes: AXES }))
    takeContents([cardHat, cardWreath, note], { chestId, chestName: "XOR's Christmas Loot" }, place)
    await settled()
    expect(loot(m.all())).toEqual([])
    await m.unmount()
  })
})
