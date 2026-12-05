/**
 * bagShards.test.tsx - the BAG's SHARDS tab and the ways into the bag (owner, 2026-12-05): every workshop shard as a
 * tile of the shared 80px picture, the search filtering by name as you type, the blueprint tool's folder chips, a tap
 * EQUIPping into the bag's slot with the same HeldEntry TO SLOT sends, a big workshop drawn a page at a time; an empty
 * hotbar slot tapped opening the bag for that slot (on RESOURCES, or on the tab last used to fill a slot, the title
 * line naming the slot) while a filled one is only chosen; and the bag in VIEW: its BAG button, I and Esc.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ShardModel } from 'sno-core/shards'

vi.mock('../../hud/ItemThumb', async () => {
  const { createElement: h } = await import('react')
  return { ItemThumb: ({ shard, size }: { shard?: { name?: string }; size?: number }) => h('i', { 'data-thumb': shard?.name ?? '', 'data-size': size ?? 'default' }) }
})
vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: vi.fn(async () => []),
}))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useShardFolders } from '../../store/useShardFolders'
import { useCyberspace } from '../../store/useCyberspace'
import { useViewToggle } from '../../store/viewToggle'
import { COMPILER_ID, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt } from '../../lib/terrain/hotbarSlots'
import { InventorySheet } from '../TerrainView'
import { HotbarSlots, ViewHotbar, pressSlot, useSlotMenu } from '../Hotbar'
import { DockBag } from '../TerrainDock'
import { SHARDS_PAGE, shardEntry, shardsShown } from '../BagShards'
import { bagClosed, useBagOpen } from '../bagOpen'

const shard = (id: string, name: string, at: number, empty = false): ShardModel => ({ id, name, vertices: empty ? [] : [[0, 0, 0]], faces: [], updatedAt: at } as unknown as ShardModel)
const bar = (hotbar: number[], extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3 }, ...extra })
const cls = (h: Host): string => String(h.props.className ?? '')
const tiles = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'li' && cls(h).split(' ').includes('bagshard'))
const tileNames = (m: Mounted): string[] => tiles(m).map((t) => textOf(t).replace(/In slot \d|Nothing in it yet/, '').trim())
const search = (m: Mounted): Host => m.all().find((h) => h.type === 'input')!
const type = async (m: Mounted, text: string): Promise<void> => { (search(m).props.onChange as (e: unknown) => void)({ target: { value: text, closest: () => null } }); await settled() }
const fakeEvent = { preventDefault: () => {}, stopPropagation: () => {}, stopImmediatePropagation: () => {} }

beforeEach(() => {
  // A field whose saved inventory is read (no storage), so a slot set is kept (as hotbarAnything.test.tsx has it).
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: () => {}, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
  useWorkshop.setState({ shards: [shard('torch', 'Torch', 1), shard('key', 'Silver Key', 3), shard('lamp', 'Lantern', 2), shard('blank', 'Blank', 0, true)] })
  useShardFolders.setState({ storage: 'memory', tree: { folders: { f1: { id: 'f1', name: 'Lights', parent: null, at: 1 } }, assign: { torch: 'f1', lamp: 'f1' }, collapsed: {}, alias: {} } })
  useTerrain.setState({ sheet: false, message: null, inventory: bar([5], { slot: 4 }) })
  useSlotMenu.setState({ open: null, moving: null })
  bagClosed()
  useBagOpen.setState({ lastFill: null })
})
afterEach(() => {
  vi.unstubAllGlobals()
  setTerrainSession(null)
  useTerrain.setState({ sheet: false, inventory: emptyInventory() })
})

describe('SHARDS', () => {
  it('lists every workshop shard newest first, each the shared 80px picture, under the line naming the slot', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      expect(m.says('Tap a shard to equip it in slot 5.')).toBe(true)
      expect(tileNames(m)).toEqual(['Silver Key', 'Lantern', 'Torch', 'Blank'])
      // The thumb's own default size: THUMB_PX, 80 (hud/ui/Chamfer.tsx).
      expect(m.all().filter((h) => h.type === 'i' && h.props['data-thumb'] !== undefined).map((h) => h.props['data-size'])).toEqual(['default', 'default', 'default', 'default'])
      // A shard with nothing in it cannot be held.
      const blank = tiles(m)[3]
      expect(textOf(blank)).toContain('Nothing in it yet')
      expect(m.buttons('Blank')[0].props.disabled).toBe(true)
    } finally { await m.unmount() }
  })

  it('the search filters by name as you type, and clearing it brings every shard back', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      await type(m, 'lante')
      expect(tileNames(m)).toEqual(['Lantern'])
      await type(m, 'zzz')
      expect(tiles(m)).toHaveLength(0)
      expect(m.says('No shard by that name here.')).toBe(true)
      await type(m, '')
      expect(tileNames(m)).toHaveLength(4)
    } finally { await m.unmount() }
  })

  it('the blueprint tool\'s folder chips: ALL, then each folder; a chip shows only what is in it', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      const chips = m.all().filter((h) => h.type === 'button' && cls(h).includes('bagshards__chip')).map(textOf)
      expect(chips).toEqual(['ALL', 'Lights'])
      await m.press('Lights')
      expect(tileNames(m)).toEqual(['Lantern', 'Torch'])
      // The search and the folder together.
      await type(m, 'tor')
      expect(tileNames(m)).toEqual(['Torch'])
      await m.press('ALL')
      expect(tileNames(m)).toEqual(['Torch'])
    } finally { await m.unmount() }
  })

  it('a tap equips it in the bag\'s slot with TO SLOT\'s own entry, and the tile then says so', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      await m.press('Lantern')
      const inv = useTerrain.getState().inventory
      expect(heldAt(inv, 4)).toEqual(shardEntry(shard('lamp', 'Lantern', 2)))
      expect(heldAt(inv, 4)).toEqual({ kind: 'shard', id: 'lamp', name: 'Lantern' })
      expect(inv.slot).toBe(4)
      expect(textOf(tiles(m)[1])).toContain('In slot 5')
      expect(tiles(m)[1].props['data-held-id']).toBe('lamp')
      expect(useBagOpen.getState().lastFill).toBe('shards')
    } finally { await m.unmount() }
  })

  it('a refusal (a tool\'s slot) is said in the line over the tiles, where the slot is named', async () => {
    useTerrain.setState({ sheet: true, inventory: bar([5], { compiler: 'made', slot: 0, hotbar: [COMPILER_ID, 5, 0, 0, 0, 0, 0, 0, 0] } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      await m.press('Torch')
      expect(m.says('Slot 1 holds the Compiler.')).toBe(true)
    } finally { await m.unmount() }
  })

  it('a big workshop is drawn a page at a time', () => {
    const many = Array.from({ length: 300 }, (_, i) => shard(`s${i}`, `Shard ${i}`, i))
    expect(shardsShown(many, '', () => true)).toHaveLength(300)
    expect(shardsShown(many, 'shard 29', () => true).map((s) => s.name)).toEqual(['Shard 29', ...Array.from({ length: 10 }, (_, i) => `Shard ${290 + i}`)])
    expect(SHARDS_PAGE).toBeLessThan(100)
  })

  it('no shards: says where they come from', async () => {
    useWorkshop.setState({ shards: [] })
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      expect(m.says('No shards yet: make one in the WORKSHOP')).toBe(true)
    } finally { await m.unmount() }
  })
})

describe('an empty hotbar slot opens the bag for it', () => {
  const head = (m: Mounted): string => textOf(m.all().find((h) => cls(h) === 'terrain-sheet__head')!)
  const selected = (m: Mounted): string[] => m.all().filter((h) => h.type === 'button' && h.props.role === 'tab' && h.props['aria-selected'] === true && cls(h).includes('terrain-sheet__tab')).map(textOf)

  it('a tap on an empty slot opens the bag on RESOURCES, the title line naming that slot; a filled slot is only chosen', async () => {
    const m = await mount(createElement('div', null, createElement(HotbarSlots), createElement(InventorySheet)))
    try {
      // Slot 1 holds blocks: chosen, no bag.
      await m.press(/^1/)
      expect(useTerrain.getState().inventory.slot).toBe(0)
      expect(useTerrain.getState().sheet).toBe(false)
      // Slot 7 holds nothing: chosen, and the bag opens for it.
      await m.press(/^7/)
      expect(useTerrain.getState().inventory.slot).toBe(6)
      expect(useTerrain.getState().sheet).toBe(true)
      expect(selected(m)).toEqual(['RESOURCES'])
      expect(head(m)).toContain('FOR SLOT 7')
      expect(m.says('Tap a block to equip it in slot 7.')).toBe(true)
    } finally { await m.unmount() }
  })

  it('after a slot was filled from SHARDS, the next empty slot opens on SHARDS; the BAG button still opens plainly', async () => {
    const m = await mount(createElement('div', null, createElement(HotbarSlots), createElement(InventorySheet), createElement(DockBag)))
    try {
      await m.press(/^6/)
      await m.press('SHARDS')
      await m.press('Torch')
      expect(heldAt(useTerrain.getState().inventory, 5)?.id).toBe('torch')
      useTerrain.getState().setSheet(false)
      await settled()
      await m.press(/^8/)
      expect(selected(m)).toEqual(['SHARDS'])
      expect(head(m)).toContain('FOR SLOT 8')
      useTerrain.getState().setSheet(false)
      await settled()
      // The BAG button: RESOURCES, no slot named.
      ;(m.all().find((h) => h.type === 'button' && cls(h).includes('terraindock__btn--bag'))!.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
      await settled()
      expect(selected(m)).toEqual(['RESOURCES'])
      expect(head(m)).not.toContain('FOR SLOT')
    } finally { await m.unmount() }
  })

  it('a MOVE waiting goes to the empty slot and opens nothing; a number key never opens the bag', () => {
    useSlotMenu.setState({ open: null, moving: 0 })
    pressSlot(6)
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useTerrain.getState().inventory.hotbar[6]).toBe(5)
  })
})

describe('the bag in VIEW', () => {
  it('VIEW\'s hotbar carries the bag: I opens it, Esc shuts it, and an empty slot tapped opens it for that slot', async () => {
    const realViewing = useCyberspace.getState().viewing
    const keys: Array<(e: unknown) => void> = []
    vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: (t: string, f: (e: unknown) => void) => { if (t === 'keydown') keys.push(f) }, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
    vi.stubGlobal('document', { querySelector: () => null })
    useCyberspace.setState({ viewing: () => true })
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    const m = await mount(createElement(ViewHotbar))
    const press = async (code: string): Promise<void> => { for (const f of keys) f({ ...fakeEvent, code, metaKey: false, ctrlKey: false, altKey: false, repeat: false, target: null }); await settled() }
    try {
      expect(m.all().some((h) => cls(h) === 'terrain-bagroom')).toBe(false)
      await press('KeyI')
      expect(useTerrain.getState().sheet).toBe(true)
      expect(m.all().some((h) => cls(h) === 'terrain-bagroom')).toBe(true)
      expect(m.buttons('RESOURCES')).toHaveLength(1)
      await press('Escape')
      expect(useTerrain.getState().sheet).toBe(false)
      await m.press(/^3/)
      expect(useTerrain.getState().sheet).toBe(true)
      expect(m.says('FOR SLOT 3')).toBe(true)
    } finally {
      await m.unmount()
      useCyberspace.setState({ viewing: realViewing })
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
    }
  })

  it('leaving VIEW puts the bag away', async () => {
    const realViewing = useCyberspace.getState().viewing
    useCyberspace.setState({ viewing: () => true })
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    const m = await mount(createElement(ViewHotbar))
    try {
      useTerrain.getState().setSheet(true)
      await settled()
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
      await settled()
      expect(useTerrain.getState().sheet).toBe(false)
    } finally {
      await m.unmount()
      useCyberspace.setState({ viewing: realViewing })
    }
  })
})
