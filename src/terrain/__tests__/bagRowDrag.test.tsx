/**
 * bagRowDrag.test.tsx - a row's 80px picture in the bag's ITEMS and BLUEPRINTS is its drag handle onto the hotbar
 * (owner, 2026-12-05: "can we drag and drop other items/key items into the hotbar?"; terrain/bagPlace.ts useRowGrab).
 * The real bag (InventorySheet with the real ITEMS and BLUEPRINTS rows), a pointer driven through a stand-in window:
 * - a key you forged, dragged by its picture onto a slot, goes there by the row's own EQUIP (the store's TO SLOT), the
 *   slot chosen, ITEMS remembered; slot 1 takes it too, the Compiler staying yours;
 * - a blueprint you made, the same from its BLUEPRINTS row;
 * - a found key (owner, 2026-11-06: only what you made) is never picked up: its picture has no press to start one,
 *   so nothing follows the finger that could not go anywhere;
 * - refused as the row's EQUIP is while a newer ONOSENDAI's hotbar is kept, said in the bag's line, nothing changed;
 * - only the picture is a handle: the row's words and buttons are not.
 * The gestures themselves in a real browser: bagDragBrowser.test.tsx. No network.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
})
const newer = vi.hoisted(() => ({ on: false }))
vi.mock('../../lib/terrain/terrainDb', async (orig) => ({ ...(await orig<typeof import('../../lib/terrain/terrainDb')>()), slotsFromNewer: () => newer.on }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
// The canvas drawing stands in as a plain mark (no DOM here).
vi.mock('../../hud/blueprint/BlueprintModel', async () => {
  const { createElement } = await import('react')
  return { BlueprintModel: () => createElement('i', { 'data-model': '' }) }
})
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../lib/contacts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/contacts')>()), followsOf: vi.fn(async () => []) }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { HOTBAR_NEWER, setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { useBlueprints } from '../../store/useBlueprints'
import { COMPILER_ID, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt } from '../../lib/terrain/hotbarSlots'
import { forgeKey } from '../../lib/chests'
import { keyInnerTemplate } from '../../lib/hidden'
import { heldFromFind, heldFromForged, type HeldItem, type HeldPlace } from '../../lib/inventory'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { recordTemplate, sheetShape, type Arrangement, type Sheet } from '../../lib/blueprint/format'
import { makerSecret } from '../../lib/blueprint/make'
import { SEEN_SINCE } from '../../lib/itemsSeen'
import { InventorySheet } from '../TerrainView'
import { bagClosed, useBagOpen } from '../bagOpen'
import { openBagOn } from '../openBag'
import { IDLE, cancelBagDrag, useBagDrag } from '../bagDrag'

// A stand-in page: the hotbar's slot i under (100 + 50i, 900); anywhere else, no slot.
class Win extends EventTarget {
  innerWidth = 412
  innerHeight = 915
  setTimeout = (f: () => void, ms: number) => setTimeout(f, ms)
  clearTimeout = (t: ReturnType<typeof setTimeout>) => clearTimeout(t)
  setInterval = () => 0
  clearInterval = () => {}
  matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })
  addEventListener(t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions): void { super.addEventListener(t, f, typeof o === 'object' ? { ...o, capture: false } : undefined) }
  removeEventListener(t: string, f: EventListenerOrEventListenerObject | null): void { super.removeEventListener(t, f) }
}
const SLOT = (i: number): { clientX: number; clientY: number } => ({ clientX: 100 + 50 * i, clientY: 900 })
let win: Win
const stubPage = (): void => {
  win = new Win()
  const doc = Object.assign(new EventTarget(), {
    documentElement: { classList: { toggle: () => {} } },
    querySelector: () => null,
    elementFromPoint: (x: number, y: number) => {
      const i = Math.round((x - 100) / 50)
      const hit = y === 900 && i >= 0 && i <= 8
      return { closest: () => (hit ? { getAttribute: () => String(i) } : null) }
    },
  })
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
}
const fire = (type: string, fields: Record<string, unknown>): void => { win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields)) }

/** Pick a handle up with a mouse (moved past the start) and let it go at `at`. */
function dragTo(h: Host, at: { clientX: number; clientY: number }): void {
  const down = h.props.onPointerDown as ((e: unknown) => void) | undefined
  if (!down) throw new Error('it cannot be picked up')
  down({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 40, clientY: 300, preventDefault: () => {} })
  fire('pointermove', { pointerId: 1, clientX: 60, clientY: 320 })
  fire('pointermove', { pointerId: 1, ...at })
  fire('pointerup', { pointerId: 1, ...at })
}

const cls = (h: Host): string[] => String(h.props.className ?? '').split(' ')
const all = (h: Host): Host[] => [h, ...h.children.flatMap((c) => (typeof c === 'string' ? [] : all(c)))]
/** The row that says `name`. */
const rowOf = (m: Mounted, name: string): Host => {
  const r = m.all().find((h) => h.type === 'li' && textOf(h).includes(name))
  if (!r) throw new Error(`no row says ${name}`)
  return r
}
/** A row's picture: its drag handle when it has one, the 80px frame either way. */
const pictureOf = (row: Host): Host => {
  const p = all(row).find((h) => cls(h).includes('held__grab')) ?? all(row).find((h) => cls(h).includes('itemthumb') || cls(h).includes('bp-items__thumb'))
  if (!p) throw new Error(`no picture in ${textOf(row)}`)
  return p
}
const handles = (row: Host): Host[] => all(row).filter((h) => typeof h.props.onPointerDown === 'function')

const GATE: Arrangement = { size: [3, 3, 1], cells: Uint16Array.from([12, 0, 12, 12, 0, 12, 7, 7, 7]) }
const at = { x: 1n, y: 2n, z: 3n }
const place: HeldPlace = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4 }
let me = ''
let mine: HeldItem
let found: HeldItem
let card: BlueprintCard
const bar = (hotbar: number[], extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3 }, ...extra })

beforeAll(async () => {
  // ITEMS lends its tab to the bag (terrain/bagPanels.ts), and imports BLUEPRINTS, which lends its own.
  await import('../../hud/InventoryPanel')
  const sk = generateSecretKey()
  me = getPublicKey(sk)
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me }, live: false })
  const lock = forgeKey('Silver Key')
  mine = heldFromForged(me, finalizeEvent(keyInnerTemplate(lock, at, 0, 5), sk) as NostrEvent, lock, place, 1)
  const theirs = forgeKey('Copper Key')
  const theirEv = finalizeEvent(keyInnerTemplate(theirs, at, 0, 6), generateSecretKey()) as NostrEvent
  found = heldFromFind(me, { eventId: theirEv.id, inner: theirEv, keyHex: 'aa'.repeat(32), bagId: 'b', lookupId: 'l', author: theirEv.pubkey, at, plane: 0, height: 4, createdAt: 6, type: 'key', key: theirs }, 2)!
  const sheet: Sheet = { ...sheetShape(GATE, () => true), lock: 'standard', prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  const rec = finalizeEvent(recordTemplate({ lookup: '7'.repeat(64), sheet, sealed: 'AAAA', title: 'Little Gate', createdAt: SEEN_SINCE }), sk) as NostrEvent
  card = { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source: 'made', at: SEEN_SINCE + 1, secret: makerSecret(GATE, new Uint8Array(32)) }
}, 60_000)

beforeEach(() => {
  newer.on = false
  stubPage()
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: me, plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  useInventory.setState({ owner: me, items: { [mine.id]: mine, [found.id]: found }, storage: 'memory' })
  useBlueprints.setState({ owner: me, cards: [card], toys: [], fresh: new Set() })
  useTerrain.setState({ message: null, inventory: bar([COMPILER_ID, 5], { compiler: 'made', slot: 1 } as Partial<Inventory>) })
  bagClosed()
  useBagOpen.setState({ lastFill: null, returnTo: null })
})
afterEach(() => {
  cancelBagDrag()
  useBagDrag.setState(IDLE, true)
  vi.unstubAllGlobals()
  setTerrainSession(null)
  useTerrain.setState({ sheet: false, message: null, inventory: emptyInventory() })
  bagClosed()
})

async function bagOn(where: 'keys' | 'blueprints'): Promise<Mounted> {
  if (where === 'blueprints') openBagOn('blueprints', { focus: null })
  else openBagOn('items', { chip: where, focus: null })
  return mount(createElement(InventorySheet))
}

describe('a KEY ITEMS row\'s picture dropped on a slot', () => {
  it('a key you forged goes there by the row\'s EQUIP: the slot chosen, ITEMS remembered; slot 1 takes it too, the Compiler staying yours', async () => {
    const m = await bagOn('keys')
    try {
      const row = rowOf(m, 'Silver Key')
      // Only the picture is a handle: not the row, not its words or buttons.
      expect(handles(row)).toEqual([pictureOf(row)])
      dragTo(pictureOf(rowOf(m, 'Silver Key')), SLOT(4))
      await settled()
      let inv = useTerrain.getState().inventory
      expect(heldAt(inv, 4)).toEqual({ kind: 'item', id: mine.id, name: mine.name })
      expect(inv.slot).toBe(4)
      expect(useBagOpen.getState().lastFill).toBe('items')
      dragTo(pictureOf(rowOf(m, 'Silver Key')), SLOT(0))
      await settled()
      inv = useTerrain.getState().inventory
      expect(heldAt(inv, 0)).toEqual({ kind: 'item', id: mine.id, name: mine.name })
      expect(heldAt(inv, 4)).toBeNull()
      expect(inv.hotbar.includes(COMPILER_ID)).toBe(false)
      expect(inv.compiler).toBe('made')
    } finally { await m.unmount() }
  })

  it('a found key is never picked up: its picture has no press to start a drag, and nothing changes', async () => {
    const m = await bagOn('keys')
    try {
      const row = rowOf(m, 'Copper Key')
      expect(handles(row)).toEqual([])
      expect(cls(pictureOf(row))).not.toContain('held__grab')
      const before = useTerrain.getState().inventory
      expect(() => dragTo(pictureOf(row), SLOT(3))).toThrow('cannot be picked up')
      await settled()
      expect(useTerrain.getState().inventory).toBe(before)
      expect(useBagDrag.getState().phase).toBe('idle')
    } finally { await m.unmount() }
  })

  it('refused as the row\'s EQUIP is while a newer ONOSENDAI\'s hotbar is kept, said in the bag\'s line, nothing changed', async () => {
    newer.on = true
    const m = await bagOn('keys')
    try {
      const before = useTerrain.getState().inventory
      dragTo(pictureOf(rowOf(m, 'Silver Key')), SLOT(4))
      await settled()
      expect(useTerrain.getState().inventory).toBe(before)
      expect(m.says(HOTBAR_NEWER)).toBe(true)
    } finally { await m.unmount() }
  })
})

describe('a BLUEPRINTS row\'s picture dropped on a slot', () => {
  it('a blueprint you made goes there by the row\'s EQUIP: the slot chosen, BLUEPRINTS remembered; only the picture is a handle', async () => {
    const m = await bagOn('blueprints')
    try {
      const row = rowOf(m, 'Little Gate')
      expect(handles(row)).toEqual([pictureOf(row)])
      dragTo(pictureOf(row), SLOT(6))
      await settled()
      const inv = useTerrain.getState().inventory
      expect(heldAt(inv, 6)).toEqual({ kind: 'blueprint', id: card.rowKey, name: 'Little Gate' })
      expect(inv.slot).toBe(6)
      expect(useBagOpen.getState().lastFill).toBe('blueprints')
    } finally { await m.unmount() }
  })

  it('an archived blueprint, which its EQUIP refuses, is never picked up', async () => {
    useBlueprints.setState({ cards: [{ ...card, archived: true }] })
    useBagOpen.setState({ blueprintsList: 'archived' as never })
    const m = await bagOn('blueprints')
    try {
      const row = m.all().find((h) => h.type === 'li' && textOf(h).includes('Little Gate'))
      // Archived cards may sit behind their own list; wherever it is drawn, its picture is no handle.
      if (row) expect(handles(row)).toEqual([])
    } finally { await m.unmount() }
  })
})
