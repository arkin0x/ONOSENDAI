/**
 * bagDragEquip.test.tsx - a BAG tile dropped on a hotbar slot equips by the tile's own tap path, with its guards
 * (terrain/bagDrag.ts; owner, 2026-12-05: "touch-hold-drag from bag modal to hotbar should be a feature"). The real
 * bag (InventorySheet) and the real hotbar, a pointer driven through a stand-in window: a shard into the slot it is let
 * go over (TO SLOT's entry, the slot chosen, SHARDS remembered), refused as a tap is when a newer ONOSENDAI saved the
 * hotbar or it is still loading; a block into its slot, the Compiler's too (owner, 2026-12-05: anything in slots 1 and
 * 2); the Quarry Charges into any slot; an empty shard never picked up; let go off the bar, nothing. Under the drag the
 * slot under it lights, every slot taking anything. The gestures themselves, in a real browser: bagDragBrowser.test.tsx. No network.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ShardModel } from 'sno-core/shards'

const newer = vi.hoisted(() => ({ on: false }))
vi.mock('../../lib/terrain/terrainDb', async (orig) => ({ ...(await orig<typeof import('../../lib/terrain/terrainDb')>()), slotsFromNewer: () => newer.on }))
vi.mock('../../hud/ItemThumb', async () => {
  const { createElement: h } = await import('react')
  return { ItemThumb: ({ shard }: { shard?: { name?: string } }) => h('i', { 'data-thumb': shard?.name ?? '' }) }
})
vi.mock('../../lib/contacts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/contacts')>()), followsOf: vi.fn(async () => []) }))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { HOTBAR_LOADING, HOTBAR_NEWER, setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useCyberspace } from '../../store/useCyberspace'
import { COMPILER_ID, QUARRY_ID, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt } from '../../lib/terrain/hotbarSlots'
import { blockName } from '../../lib/terrain/blocks'
import { InventorySheet, terrainKeys } from '../TerrainView'
import { HotbarSlots, ViewHotbar } from '../Hotbar'
import { useViewToggle } from '../../store/viewToggle'
import { bagClosed, useBagOpen } from '../bagOpen'
import { HOLD_MS, IDLE, cancelBagDrag, useBagDrag } from '../bagDrag'
import { useSlotPick } from '../SlotStrip'
import { useSlotPulse } from '../slotPulseState'

const shard = (id: string, name: string, at: number, empty = false): ShardModel => ({ id, name, vertices: empty ? [] : [[0, 0, 0]], faces: [], updatedAt: at } as unknown as ShardModel)
const bar = (hotbar: number[], extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3, 7: 2 }, ...extra })
const cls = (h: Host): string => String(h.props.className ?? '')
const session = (): TerrainSession => {
  const cs = useCyberspace.getState()
  return { owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession
}

// A stand-in page: the hotbar's slot i under (100 + 50i, 900); anywhere else, no slot.
class Win extends EventTarget {
  innerWidth = 412
  innerHeight = 915
  setTimeout = (f: () => void, ms: number) => setTimeout(f, ms)
  clearTimeout = (t: ReturnType<typeof setTimeout>) => clearTimeout(t)
  setInterval = () => 0
  clearInterval = () => {}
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

/** Pick a button up with a mouse (moved past the start) and carry it to `at`, still held. */
function pickUp(b: Host, at: { clientX: number; clientY: number }): void {
  const down = b.props.onPointerDown as ((e: unknown) => void) | undefined
  if (!down) throw new Error(`${textOf(b)} cannot be picked up`)
  down({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 40, clientY: 300, preventDefault: () => {} })
  fire('pointermove', { pointerId: 1, clientX: 60, clientY: 320 })
  fire('pointermove', { pointerId: 1, ...at })
}
/** Pick a button up with a mouse and let it go at `at`. */
function dragTo(b: Host, at: { clientX: number; clientY: number }): void {
  pickUp(b, at)
  fire('pointerup', { pointerId: 1, ...at })
}
/** An Esc key event, as a keyboard sends it. */
const escKey = (): Event => Object.assign(new Event('keydown', { cancelable: true }), { code: 'Escape', key: 'Escape', repeat: false, metaKey: false, ctrlKey: false, altKey: false })
const tile = (m: Mounted, words: string): Host => {
  const b = m.buttons(words)[0]
  if (!b) throw new Error(`no tile says ${words}`)
  return b
}

beforeEach(() => {
  newer.on = false
  setTerrainSession(session())
  stubPage()
  useWorkshop.setState({ shards: [shard('lamp', 'Lantern', 2), shard('blank', 'Blank', 0, true)] })
  useTerrain.setState({ sheet: true, message: null, inventory: bar([5], { slot: 0 }) })
  bagClosed()
  useBagOpen.setState({ lastFill: null })
})
afterEach(() => {
  cancelBagDrag()
  useBagDrag.setState(IDLE, true)
  vi.unstubAllGlobals()
  setTerrainSession(null)
  useTerrain.setState({ sheet: false, inventory: emptyInventory() })
})

describe('a shard dropped on a slot', () => {
  it('goes into that slot with TO SLOT\'s entry, the slot chosen, SHARDS remembered, as a tap does', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      dragTo(tile(m, 'Lantern'), SLOT(6))
      await settled()
      const inv = useTerrain.getState().inventory
      expect(heldAt(inv, 6)).toEqual({ kind: 'shard', id: 'lamp', name: 'Lantern' })
      expect(inv.slot).toBe(6)
      expect(useBagOpen.getState().lastFill).toBe('shards')
      // The bag opened by hand (not for a slot): its line is the plain one, and nothing was picked by the drop.
      expect(m.says('to place or equip it')).toBe(false)
      expect(useBagOpen.getState().pick).toBeNull()
    } finally { await m.unmount() }
  })

  it('is refused as a tap is when a newer ONOSENDAI saved the hotbar, or it is still loading, and says so', async () => {
    newer.on = true
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      dragTo(tile(m, 'Lantern'), SLOT(6))
      await settled()
      expect(heldAt(useTerrain.getState().inventory, 6)).toBeNull()
      expect(m.says(HOTBAR_NEWER)).toBe(true)
      // The tap: the very same answer.
      await m.press('Lantern')
      expect(heldAt(useTerrain.getState().inventory, 0)).toBeNull()
      newer.on = false
      setTerrainSession(null)
      dragTo(tile(m, 'Lantern'), SLOT(6))
      await settled()
      expect(heldAt(useTerrain.getState().inventory, 6)).toBeNull()
      expect(m.says(HOTBAR_LOADING)).toBe(true)
    } finally { await m.unmount() }
  })

  it('let go off the bar: nothing; an empty shard is never picked up', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      const before = useTerrain.getState().inventory
      dragTo(tile(m, 'Lantern'), { clientX: 200, clientY: 500 })
      await settled()
      expect(useTerrain.getState().inventory).toBe(before)
      const blank = tile(m, 'Blank')
      expect(blank.props.onPointerDown).toBeUndefined()
      // No browser drag of the picture, no menu on a long press.
      expect(blank.props.draggable).toBe(false)
      expect(typeof blank.props.onContextMenu).toBe('function')
    } finally { await m.unmount() }
  })
})

describe('MINING\'s blocks dropped on a slot', () => {
  it('a block goes into that slot, chosen, MINING remembered; into the Compiler\'s slot too, the Compiler staying yours', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, 5], { compiler: 'made', slot: 1 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      dragTo(tile(m, blockName(7)), SLOT(4))
      await settled()
      const inv = useTerrain.getState().inventory
      expect(inv.hotbar[4]).toBe(7)
      expect(inv.slot).toBe(4)
      expect(useBagOpen.getState().lastFill).toBe('resources')
      dragTo(tile(m, blockName(7)), SLOT(0))
      await settled()
      expect(useTerrain.getState().inventory.hotbar[0]).toBe(7)
      expect(useTerrain.getState().inventory.hotbar.includes(COMPILER_ID)).toBe(false)
      expect(useTerrain.getState().inventory.compiler).toBe('made')
    } finally { await m.unmount() }
  })

  it('the Quarry Charges go into any slot they are dropped on, chosen; the slot they were in is left empty', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, QUARRY_ID, 5], { compiler: 'made', charges: 3, slot: 2 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      const charges = m.all().find((h) => h.type === 'button' && cls(h).includes('terrain-kind--quarry'))!
      dragTo(charges, SLOT(5))
      await settled()
      let inv = useTerrain.getState().inventory
      expect(inv.hotbar[5]).toBe(QUARRY_ID)
      expect(inv.hotbar[1]).toBe(0)
      expect(inv.slot).toBe(5)
      expect(inv.charges).toBe(3)
      // Onto the Compiler's slot: the Compiler leaves the bar and stays yours.
      dragTo(charges, SLOT(0))
      await settled()
      inv = useTerrain.getState().inventory
      expect(inv.hotbar[0]).toBe(QUARRY_ID)
      expect(inv.hotbar.filter((id) => id === QUARRY_ID)).toHaveLength(1)
      expect(inv.compiler).toBe('made')
      expect(inv.slot).toBe(0)
    } finally { await m.unmount() }
  })
})

describe('a RESOURCES tile tapped never pushes a tool off the bar by surprise (review of #1157)', () => {
  const tap = async (_m: Mounted, h: Host): Promise<void> => { (h.props.onClick as () => void)(); await settled() }
  const chargesOf = (m: Mounted): Host => m.all().find((h) => h.type === 'button' && cls(h).includes('terrain-kind--quarry'))!
  const T = () => useTerrain.getState()
  afterEach(() => { useSlotPick.setState({ slot: null }) })

  it('the charges on the bar: their tile chooses their slot and moves nothing ([Compiler, Charges, 5] stays as it is)', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, QUARRY_ID, 5], { compiler: 'made', charges: 3, slot: 2 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      await tap(m, chargesOf(m))
      expect(T().inventory.hotbar.slice(0, 3)).toEqual([COMPILER_ID, QUARRY_ID, 5])
      expect(T().inventory.slot).toBe(1)
    } finally { await m.unmount() }
  })

  it('the charges off the bar: into the chosen slot when it is empty, else the first empty slot', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, 0, 5], { compiler: 'made', charges: 3, slot: 0 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      // The Compiler chosen: the charges take the first empty slot, the Compiler stays.
      await tap(m, chargesOf(m))
      expect(T().inventory.hotbar.slice(0, 3)).toEqual([COMPILER_ID, QUARRY_ID, 5])
      expect(T().inventory.slot).toBe(1)
    } finally { await m.unmount() }
    useTerrain.setState({ inventory: bar([COMPILER_ID, 0, 5], { compiler: 'made', charges: 3, slot: 4 } as Partial<Inventory>) })
    const n = await mount(createElement(InventorySheet))
    try {
      await tap(n, chargesOf(n))
      expect(T().inventory.hotbar.slice(0, 5)).toEqual([COMPILER_ID, 0, 5, 0, QUARRY_ID])
      expect(T().inventory.slot).toBe(4)
    } finally { await n.unmount() }
  })

  it('the charges off a full bar: into the chosen slot, the block there staying in the bag', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, 1, 2, 3, 4, 5, 6, 7, 8], { compiler: 'made', charges: 3, slot: 3, counts: { 1: 1, 2: 1, 3: 4, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1 } } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      await tap(m, chargesOf(m))
      expect(T().inventory.hotbar).toEqual([COMPILER_ID, 1, 2, QUARRY_ID, 4, 5, 6, 7, 8])
      expect(T().inventory.counts[3]).toBe(4)
    } finally { await m.unmount() }
  })

  it('a block tapped with the Compiler chosen just after making it goes into the first empty slot; the Compiler stays', async () => {
    useTerrain.setState({ inventory: bar([5]) })
    T().gainCompiler()
    expect(T().inventory.hotbar.slice(0, 2)).toEqual([COMPILER_ID, 5])
    expect(T().inventory.slot).toBe(1)
    T().selectSlot(0)
    const m = await mount(createElement(InventorySheet))
    try {
      await tap(m, tile(m, blockName(7)))
      expect(T().inventory.hotbar.slice(0, 3)).toEqual([COMPILER_ID, 5, 7])
      expect(T().inventory.slot).toBe(2)
    } finally { await m.unmount() }
  })

  it('a block on the bar already, tapped with a tool chosen: its own slot is chosen, nothing moves', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, 5, 7], { compiler: 'made', slot: 0 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      await tap(m, tile(m, blockName(7)))
      expect(T().inventory.hotbar.slice(0, 3)).toEqual([COMPILER_ID, 5, 7])
      expect(T().inventory.slot).toBe(2)
    } finally { await m.unmount() }
  })

  it('a block tapped with a tool chosen and the bar full: into the chosen slot, the tool staying yours', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, 1, 2, 3, 4, 5, 6, 8, 9], { compiler: 'made', slot: 0, counts: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 2, 8: 1, 9: 1 } } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      await tap(m, tile(m, blockName(7)))
      expect(T().inventory.hotbar).toEqual([7, 1, 2, 3, 4, 5, 6, 8, 9])
      expect(T().inventory.compiler).toBe('made')
    } finally { await m.unmount() }
  })

  it('a slot asked for (tapped while the bag is open, or the bag opened for it) takes the tile, a tool\'s slot too; once', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, 5], { compiler: 'made', slot: 0 } as Partial<Inventory>) })
    useSlotPick.setState({ slot: 0 })
    const m = await mount(createElement(InventorySheet))
    try {
      await tap(m, tile(m, blockName(7)))
      expect(T().inventory.hotbar.slice(0, 2)).toEqual([7, 5])
      expect(T().inventory.compiler).toBe('made')
      // The tapped slot counted for that one tap.
      expect(useSlotPick.getState().slot).toBeNull()
    } finally { await m.unmount() }
    useTerrain.setState({ inventory: bar([COMPILER_ID, QUARRY_ID, 0, 5], { compiler: 'made', charges: 2, slot: 2 } as Partial<Inventory>) })
    useBagOpen.setState({ forSlot: true })
    const n = await mount(createElement(InventorySheet))
    try {
      await tap(n, chargesOf(n))
      expect(T().inventory.hotbar.slice(0, 4)).toEqual([COMPILER_ID, 0, QUARRY_ID, 5])
      expect(T().inventory.slot).toBe(2)
    } finally { await n.unmount() }
  })

  it('any other block tapped goes into the chosen slot, as a tap always put it', async () => {
    useTerrain.setState({ inventory: bar([5, 0, 0], { slot: 0 }) })
    const m = await mount(createElement(InventorySheet))
    try {
      await tap(m, tile(m, blockName(7)))
      expect(T().inventory.hotbar.slice(0, 2)).toEqual([7, 0])
    } finally { await m.unmount() }
  })
})

describe('MINING\'s tool tiles (#1156\'s TOOLS): a tool off the bar goes back on, one on it is chosen; both drag onto a slot', () => {
  const named = (m: Mounted, label: string): Host => {
    const b = m.all().find((h) => h.type === 'button' && h.props['aria-label'] === label)
    if (!b) throw new Error(`no button named ${label}; ${m.all().filter((h) => h.type === 'button').map((h) => String(h.props['aria-label'])).join(' | ')}`)
    return b
  }
  const tap = async (h: Host): Promise<void> => { (h.props.onClick as () => void)(); await settled() }
  const T = () => useTerrain.getState()
  beforeEach(() => { useSlotPulse.setState({ slot: null, n: 0 }) })

  it('the Compiler off the bar: its tap puts it in the chosen slot when empty, else the first empty one; the slot\'s outline closes in', async () => {
    useTerrain.setState({ inventory: bar([0, QUARRY_ID, 5], { compiler: 'made', charges: 3, slot: 2 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      await tap(named(m, 'The Compiler: equip it'))
      expect(T().inventory.hotbar.slice(0, 3)).toEqual([COMPILER_ID, QUARRY_ID, 5])
      expect(T().inventory.slot).toBe(0)
      expect(useSlotPulse.getState()).toMatchObject({ slot: 0, n: 1 })
      // Now on the bar: the tile chooses its slot, nothing moves, the outline again.
      T().selectSlot(2)
      await settled()
      await tap(named(m, 'The Compiler: choose it'))
      expect(T().inventory.hotbar.slice(0, 3)).toEqual([COMPILER_ID, QUARRY_ID, 5])
      expect(T().inventory.slot).toBe(0)
      expect(useSlotPulse.getState()).toMatchObject({ slot: 0, n: 2 })
    } finally { await m.unmount() }
  })

  it('the Compiler, dragged by its tile onto a slot, goes there; the slot it was in is left empty', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, QUARRY_ID, 5], { compiler: 'made', charges: 3, slot: 2 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      dragTo(named(m, 'The Compiler: choose it'), SLOT(6))
      await settled()
      expect(T().inventory.hotbar).toEqual([0, QUARRY_ID, 5, 0, 0, 0, COMPILER_ID, 0, 0])
      expect(T().inventory.slot).toBe(6)
      expect(useSlotPulse.getState().slot).toBe(6)
    } finally { await m.unmount() }
  })

  it('the charges at 0, off the bar: their tile is not disabled; a tap puts them back (greyed at 0), a drag onto a slot too', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, 0, 5], { compiler: 'made', charges: 0, slot: 0 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      const tile0 = named(m, 'Quarry Charges, 0: equip them')
      expect(tile0.props.disabled).toBeFalsy()
      await tap(tile0)
      expect(T().inventory.hotbar.slice(0, 3)).toEqual([COMPILER_ID, QUARRY_ID, 5])
      expect(T().inventory.charges).toBe(0)
      expect(useSlotPulse.getState().slot).toBe(1)
      dragTo(named(m, 'Quarry Charges, 0: choose them'), SLOT(8))
      await settled()
      expect(T().inventory.hotbar.slice(0, 3)).toEqual([COMPILER_ID, 0, 5])
      expect(T().inventory.hotbar[8]).toBe(QUARRY_ID)
    } finally { await m.unmount() }
  })
})

describe('Esc with a tile up', () => {
  it('in MAIN (its own key handler): the tile is put down, the bag stays open; the next Esc closes the bag', async () => {
    const m = await mount(createElement(InventorySheet))
    const on = new EventTarget()
    const stop = terrainKeys(on)
    try {
      await m.press('SHARDS')
      pickUp(tile(m, 'Lantern'), SLOT(6))
      expect(useBagDrag.getState().phase).toBe('dragging')
      on.dispatchEvent(escKey())
      await settled()
      expect(useBagDrag.getState().phase).toBe('idle')
      expect(useTerrain.getState().sheet).toBe(true)
      fire('pointerup', { pointerId: 1, ...SLOT(6) })
      expect(heldAt(useTerrain.getState().inventory, 6)).toBeNull()
      on.dispatchEvent(escKey())
      await settled()
      expect(useTerrain.getState().sheet).toBe(false)
    } finally { stop(); await m.unmount() }
  })

  it('in VIEW (the view hotbar\'s key handler): the tile is put down, the bag stays open', async () => {
    const realViewing = useCyberspace.getState().viewing
    useCyberspace.setState({ viewing: () => true })
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    const m = await mount(createElement(ViewHotbar))
    try {
      await m.press('SHARDS')
      pickUp(tile(m, 'Lantern'), SLOT(6))
      expect(useBagDrag.getState().phase).toBe('dragging')
      win.dispatchEvent(escKey())
      await settled()
      expect(useBagDrag.getState().phase).toBe('idle')
      expect(useTerrain.getState().sheet).toBe(true)
      win.dispatchEvent(escKey())
      await settled()
      expect(useTerrain.getState().sheet).toBe(false)
    } finally {
      await m.unmount()
      useCyberspace.setState({ viewing: realViewing })
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
    }
  })
})

describe('the slot under the drag', () => {
  it('lights the slot under what is up, any slot for anything (the tools\' too); it says which slot it is', async () => {
    useTerrain.setState({ sheet: false, inventory: bar([COMPILER_ID, QUARRY_ID, 5], { compiler: 'made', charges: 3 } as Partial<Inventory>) })
    const m = await mount(createElement(HotbarSlots))
    try {
      const slots = (): Host[] => m.all().filter((h) => h.type === 'button' && cls(h).split(' ').includes('terrain-slot'))
      const lit = (): number[] => slots().filter((h) => cls(h).split(' ').includes('is-over')).map((h) => Number(h.props['data-hotbar-slot']))
      expect(slots().map((h) => h.props['data-hotbar-slot'])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
      const up = async (load: unknown, over: number | null, phase: 'dragging' | 'pressing' = 'dragging'): Promise<number[]> => { useBagDrag.setState({ ...IDLE, phase, load: load as never, over, moved: true }, true); await settled(); return lit() }
      expect(await up({ kind: 'block', id: 7 }, 4)).toEqual([4])
      expect(await up({ kind: 'block', id: 7 }, 0)).toEqual([0])
      expect(await up({ kind: 'held', entry: { kind: 'shard', id: 'lamp', name: 'Lantern' } }, 1)).toEqual([1])
      expect(await up({ kind: 'held', entry: { kind: 'shard', id: 'lamp', name: 'Lantern' } }, 2)).toEqual([2])
      expect(await up({ kind: 'held', entry: { kind: 'item', id: 'k', name: 'Key' } }, 0)).toEqual([0])
      expect(await up({ kind: 'charges' }, 1)).toEqual([1])
      expect(await up({ kind: 'charges' }, 6)).toEqual([6])
      // Over no slot: nothing lit.
      expect(await up({ kind: 'block', id: 7 }, null)).toEqual([])
      // Pressed but not yet up: nothing lit.
      expect(await up({ kind: 'block', id: 7 }, 4, 'pressing')).toEqual([])
      // Held long enough to be meant, short of the slot menu's long press.
      expect(HOLD_MS).toBeGreaterThanOrEqual(350)
      expect(HOLD_MS).toBeLessThan(420)
    } finally { await m.unmount() }
  })
})
