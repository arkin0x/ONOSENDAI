/**
 * bagShards.test.tsx - the BAG's SHARDS tab and the ways into the bag (owner, 2026-12-05): every workshop shard as a
 * tile of the shared 80px picture, the search filtering by name as you type, the blueprint tool's folder chips, a tap
 * EQUIPping into the bag's slot with the same HeldEntry TO SLOT sends, a big workshop drawn a page at a time; an empty
 * hotbar slot tapped opening the bag for that slot (on MINING, or on the tab last used to fill a slot, the line over
 * the tiles naming the slot) while a filled one is only chosen and a number key opens nothing; the bag as an open
 * window (Esc order: the Crew picker, then the bag, SHARDS' search kept); and the bag in VIEW: I, Esc and their guards.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ShardModel } from 'sno-core/shards'

// A placement's end goes home to MAIN (store/hotbarPlace.ts); here MAIN's engine is never started, so going home is a mark.
vi.mock('../../store/padMode', async (orig) => ({ ...(await orig<typeof import('../../store/padMode')>()), enterTerrainMode: vi.fn() }))
vi.mock('../../hud/ItemThumb', async () => {
  const { createElement: h } = await import('react')
  return { ItemThumb: ({ shard, size }: { shard?: { name?: string }; size?: number }) => h('i', { 'data-thumb': shard?.name ?? '', 'data-size': size ?? 'default' }) }
})
vi.mock('../../lib/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/contacts')>()),
  followsOf: vi.fn(async () => []),
}))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { HOTBAR_LOADING, setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { originIsCorner } from '../../lib/shardOrigin'
import { drawIsAuto } from '../../lib/drawAuto'
import { useShardFolders } from '../../store/useShardFolders'
import { useCyberspace } from '../../store/useCyberspace'
import { useViewToggle } from '../../store/viewToggle'
import { COMPILER_ID, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt } from '../../lib/terrain/hotbarSlots'
import { InventorySheet, terrainKeys } from '../TerrainView'
import { HotbarSlots, ViewHotbar, pressSlot, useSlotMenu } from '../Hotbar'
import { DockBag } from '../TerrainDock'
import { SHARDS_PAGE, shardEntry, shardsShown } from '../BagShards'
import { bagClosed, useBagOpen } from '../bagOpen'
import { useCrewLayer } from '../CrewPanel'
import { useSlotPick } from '../SlotStrip'
import { useSlotPulse } from '../slotPulseState'
import { escapeTop, topEscape } from '../../hooks/useEscape'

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
  // SHARDS stays how it was left (terrain/shardsKept.ts): a plain one for each test.
  useBagOpen.setState({ lastFill: null, source: 'mine', query: '', folder: null })
})
afterEach(() => {
  vi.unstubAllGlobals()
  setTerrainSession(null)
  useTerrain.setState({ sheet: false, inventory: emptyInventory() })
})

describe('SHARDS', () => {
  it('lists every workshop shard newest first, each the shared 80px picture, under the line naming the slot', async () => {
    // Opened for an empty slot (terrain/bagOpen.ts aimBagAtEmpty).
    useBagOpen.setState({ forSlot: true })
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      expect(useBagOpen.getState().forSlot).toBe(true)
      expect(m.says('to equip it in slot')).toBe(false)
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
      expect(m.says('No shard or folder by that name here.')).toBe(true)
      await type(m, '')
      expect(tileNames(m)).toHaveLength(4)
    } finally { await m.unmount() }
  })

  it('the search finds a folder by name: everything in it shows (owner, 2026-12-07: "temple" found nothing in temple-kit)', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      await type(m, 'ligh')
      expect(tileNames(m).sort()).toEqual(['Lantern', 'Torch'])
      // A folder inside a matching one: its shards show too.
      useShardFolders.setState({ tree: { folders: { f1: { id: 'f1', name: 'temple-kit', parent: null, at: 1 }, f2: { id: 'f2', name: 'shell', parent: 'f1', at: 2 } }, assign: { torch: 'f2', lamp: 'f1' }, collapsed: {}, alias: {} } })
      await type(m, 'temple')
      expect(tileNames(m).sort()).toEqual(['Lantern', 'Torch'])
      // The inner folder's name: only what is in it, never its parent's shards.
      await type(m, 'shell')
      expect(tileNames(m)).toEqual(['Torch'])
    } finally { await m.unmount() }
  })

  it('the blueprint tool\'s folder chips: ALL, then each top folder; a chip shows only what is in it, and back goes up', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    const chips = (): Host[] => m.all().filter((h) => h.type === 'button' && cls(h).includes('bagshards__chip') && !cls(h).includes('bagshards__source'))
    try {
      await m.press('SHARDS')
      expect(chips().map(textOf)).toEqual(['ALL', 'Lights'])
      await m.press('Lights')
      expect(tileNames(m)).toEqual(['Lantern', 'Torch'])
      // In the folder: back, then its name, on; ALL is behind back (hud/FolderChips.tsx; owner, 2026-12-10).
      expect(chips().map((h) => h.props['aria-label'] ?? textOf(h))).toEqual(['Back to ALL', 'Lights'])
      expect(useBagOpen.getState().folder).toBe('f1')
      // The search looks inside the folder chosen, as it did.
      await type(m, 'tor')
      expect(tileNames(m)).toEqual(['Torch'])
      ;(chips()[0].props.onClick as () => void)()
      await settled()
      expect(useBagOpen.getState().folder).toBeNull()
      expect(chips().map(textOf)).toEqual(['ALL', 'Lights'])
      expect(tileNames(m)).toEqual(['Torch'])
    } finally { await m.unmount() }
  })

  it('opened for an empty slot, a tap equips it there with TO SLOT\'s own entry, the tile then says so, and the bag stays open', async () => {
    useBagOpen.setState({ forSlot: true })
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
      expect(useTerrain.getState().sheet).toBe(true)
    } finally { await m.unmount() }
  })

  it('opened any other way, a tap equips it in the chosen slot as a block\'s tap does (the slot\'s outline closing in), the block it pushed off staying in the bag, and picks it for PLACE', async () => {
    // Slot 1 chosen, holding a block (owner, 2026-12-10: "I have slot 2 selected but the shard tab doesn't recognize this").
    useTerrain.setState({ sheet: true, inventory: bar([5], { slot: 0 }) })
    useSlotPulse.setState({ slot: null, n: 0 })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      await m.press('Lantern')
      const inv = useTerrain.getState().inventory
      expect(heldAt(inv, 0)).toEqual({ kind: 'shard', id: 'lamp', name: 'Lantern' })
      expect(inv.slot).toBe(0)
      // The block it pushed off the bar is still in the bag, every one of it.
      expect(inv.hotbar[0]).toBe(0)
      expect(inv.counts[5]).toBe(3)
      // The equip animation: the slot's outline closes in on slot 1, as a block's tap does.
      expect(useSlotPulse.getState()).toMatchObject({ slot: 0, n: 1 })
      expect(useBagOpen.getState().lastFill).toBe('shards')
      expect(textOf(tiles(m)[1])).toContain('In slot 1')
      // Picked for PLACE, and a second tap keeps it so; already in the chosen slot, the second tap saves nothing and
      // plays no outline again.
      expect(cls(tiles(m)[1])).toContain('is-picked')
      await m.press('Lantern')
      expect(m.buttons(/^PLACE$/)).toHaveLength(1)
      expect(m.buttons(/^PLACE$/)[0]!.props.disabled).toBeFalsy()
      expect(useTerrain.getState().inventory).toBe(inv)
      expect(useSlotPulse.getState().n).toBe(1)
      // The line: NEW and PLACE, no EQUIP and no PICK A SLOT (MINING has neither).
      expect(m.buttons(/^EQUIP|^EQUIPPED$|^PICK A SLOT$/)).toHaveLength(0)
      expect(m.all().filter((h) => h.type === 'button' && cls(h).includes('bagpick__btn')).map(textOf)).toEqual(['NEW', 'PLACE'])
    } finally { await m.unmount() }
  })

  it('with every slot full, a tap still equips it in the chosen slot, and the line never says PICK A SLOT', async () => {
    useTerrain.setState({ sheet: true, inventory: bar([5, 5, 5, 5, 5, 5, 5, 5, 5], { slot: 6 }) })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      // Nothing picked: NEW alone, PLACE not drawn until it can act (owner, 2026-12-25).
      expect(m.all().filter((h) => h.type === 'button' && cls(h).includes('bagpick__btn')).map(textOf)).toEqual(['NEW'])
      await m.press('Lantern')
      expect(heldAt(useTerrain.getState().inventory, 6)).toEqual({ kind: 'shard', id: 'lamp', name: 'Lantern' })
      expect(m.says('PICK A SLOT')).toBe(false)
    } finally { await m.unmount() }
  })

  it('NEW opens the workshop on a new shard, or on an empty one NEW made already, picked or not; an older empty one is left as it is', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      const before = useWorkshop.getState().shards.length
      const old = useWorkshop.getState().shards.find((x) => x.id === 'blank')
      await m.press(/^NEW$/)
      const ws = useWorkshop.getState()
      expect(ws.open).toBe(true)
      // The older empty shard (made before LINE UP WITH BLOCKS and automatic DRAW) is not opened in its place, nor rewritten.
      expect(ws.shards).toHaveLength(before + 1)
      const made = ws.currentId
      expect(made).not.toBe('blank')
      const fresh = ws.shards.find((x) => x.id === made)!
      expect(fresh.vertices).toHaveLength(0)
      // Made by the workshop's own create (useWorkshop freshShard): lined up with blocks, DRAW automatic.
      expect(originIsCorner(fresh)).toBe(true)
      expect([fresh.mode, drawIsAuto(fresh)]).toEqual(['points', true])
      expect(ws.shards.find((x) => x.id === 'blank')).toBe(old)
      useWorkshop.setState({ open: false })
      await m.press('Lantern')
      await m.press(/^NEW$/)
      // The empty one NEW made is used rather than another made.
      expect(useWorkshop.getState().shards).toHaveLength(before + 1)
      expect(useWorkshop.getState().currentId).toBe(made)
      // With none NEW made, a new one.
      useWorkshop.setState({ open: false, shards: useWorkshop.getState().shards.filter((x) => x.id !== made) })
      await m.press(/^NEW$/)
      expect(useWorkshop.getState().shards).toHaveLength(before + 1)
      expect(useWorkshop.getState().currentId).not.toBe(made)
      expect(useWorkshop.getState().currentId).not.toBe('blank')
      expect(useWorkshop.getState().shards.find((x) => x.id === useWorkshop.getState().currentId)?.vertices).toHaveLength(0)
    } finally { await m.unmount(); useWorkshop.setState({ open: false }) }
  })

  it('PLACE closes the bag and lines the shard up; CANCEL brings the bag back on SHARDS with the search it had', async () => {
    const { useShards } = await import('../../store/useShards')
    await import('../../hud/stash')
    useShards.setState({ pending: null, deployStatus: 'idle' })
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      await type(m, 'lant')
      await m.press('Lantern')
      await m.press(/^PLACE$/)
      expect(useTerrain.getState().sheet).toBe(false)
      expect(useShards.getState().pending).not.toBeNull()
      expect(useBagOpen.getState().returnTo).toMatchObject({ tab: 'shards' })
      useShards.getState().cancelDeploy()
      for (let i = 0; i < 20 && !useTerrain.getState().sheet; i++) await settled()
      expect(useTerrain.getState().sheet).toBe(true)
      expect(useBagOpen.getState()).toMatchObject({ tab: 'shards', query: 'lant', returnTo: null })
      expect(tileNames(m)).toEqual(['Lantern'])
    } finally {
      useShards.setState({ pending: null, deployStatus: 'idle' })
      await m.unmount()
    }
  })

  it('during /demo, PLACE from the bag builds nothing: refused in the line, nothing lined up, the bag left open', async () => {
    const { setTouring, TOUR_BUILDS_NOTHING } = await import('../../store/tourBuilds')
    const { useShards } = await import('../../store/useShards')
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    setTouring(true)
    try {
      await m.press('SHARDS')
      await m.press('Lantern')
      await m.press(/^PLACE$/)
      expect(m.says(TOUR_BUILDS_NOTHING)).toBe(true)
      expect(useShards.getState().pending).toBeNull()
      expect(useTerrain.getState().sheet).toBe(true)
      expect(useBagOpen.getState().returnTo).toBeNull()
    } finally { setTouring(false); await m.unmount() }
  })

  it('a refusal (the hotbar still loading) is said in the line over the tiles; EQUIP never pushes the Compiler off unasked, a slot tapped for it does', async () => {
    useBagOpen.setState({ forSlot: true })
    useTerrain.setState({ sheet: true, inventory: bar([5], { compiler: 'made', slot: 0, hotbar: [COMPILER_ID, 5, 0, 0, 0, 0, 0, 0, 0] } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      // The chosen slot holds the Compiler (just made, say): the shard goes into the first empty slot (review of #1157).
      await m.press('Torch')
      expect(useTerrain.getState().inventory.hotbar[0]).toBe(COMPILER_ID)
      expect(heldAt(useTerrain.getState().inventory, 2)?.id).toBe('torch')
      expect(useTerrain.getState().inventory.slot).toBe(2)
      // Slot 1 tapped while the bag is open: it takes the shard, the Compiler staying yours, off the bar.
      useTerrain.getState().selectSlot(0)
      useSlotPick.setState({ slot: 0 })
      await m.press('Torch')
      expect(useTerrain.getState().inventory.hotbar[0]).toBe(0)
      expect(useTerrain.getState().inventory.compiler).toBe('made')
      expect(heldAt(useTerrain.getState().inventory, 0)?.id).toBe('torch')
      useSlotPick.setState({ slot: null })
      // Still loading: refused, and said in the line.
      const cs = useCyberspace.getState()
      setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'loading', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
      useTerrain.setState({ message: null })
      await m.press('Lantern')
      expect(m.says(HOTBAR_LOADING)).toBe(true)
      // Only refusals: another message of the line under the cross never shows here.
      useTerrain.setState({ message: 'You are standing on the edge.' })
      await settled()
      expect(m.says('You are standing on the edge.')).toBe(false)
    } finally { await m.unmount() }
  })

  it('a big workshop is drawn 48 at a time as the end comes near: every shard once, in order, none dropped or repeated', async () => {
    const many = Array.from({ length: 130 }, (_, i) => shard(`s${i}`, `Shard ${i}`, 1000 - i))
    expect(shardsShown(many, 'shard 29', () => true).map((s) => s.name)).toEqual(['Shard 29'])
    useWorkshop.setState({ shards: many })
    // The end of the list, watched: each call says it came near.
    const seen: Array<(e: Array<{ isIntersecting: boolean }>) => void> = []
    vi.stubGlobal('IntersectionObserver', class { constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) { seen.push(cb) } observe(): void {} disconnect(): void {} unobserve(): void {} })
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      const ids = (): string[] => tiles(m).map((t) => String(t.props['data-held-id']))
      expect(SHARDS_PAGE).toBe(48)
      expect(ids()).toEqual(many.slice(0, 48).map((s) => s.id))
      const near = async (): Promise<void> => { seen[seen.length - 1]([{ isIntersecting: true }]); await settled() }
      await near()
      expect(ids()).toEqual(many.slice(0, 96).map((s) => s.id))
      await near()
      expect(ids()).toEqual(many.map((s) => s.id))
      expect(new Set(ids()).size).toBe(130)
      // All drawn: nothing left to watch.
      expect(m.all().some((h) => cls(h) === 'bagshards__more')).toBe(false)
    } finally { await m.unmount() }
  })

  it('no shards: says where they come from', async () => {
    useWorkshop.setState({ shards: [] })
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press('SHARDS')
      expect(m.says('No shards yet: NEW makes one, or place one from the FEED.')).toBe(true)
    } finally { await m.unmount() }
  })
})

describe('an empty hotbar slot opens the bag for it', () => {
  const head = (m: Mounted): string => textOf(m.all().find((h) => cls(h) === 'terrain-sheet__head')!)
  const selected = (m: Mounted): string[] => m.all().filter((h) => h.type === 'button' && h.props.role === 'tab' && h.props['aria-selected'] === true && cls(h).includes('terrain-sheet__tab')).map(textOf)

  it('a tap on an empty slot opens the bag on MINING, no line of words naming the slot; a filled slot is only chosen', async () => {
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
      expect(selected(m)).toEqual(['MINING'])
      // The slot named once, in the line over the tiles (not on the title line too).
      expect(useBagOpen.getState().forSlot).toBe(true)
      expect(m.says('to equip it in slot')).toBe(false)
      expect(head(m)).not.toMatch(/SLOT/)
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
      expect(useBagOpen.getState().forSlot).toBe(true)
      expect(m.says('to equip it in slot')).toBe(false)
      useTerrain.getState().setSheet(false)
      await settled()
      // The BAG button: MINING, plainly.
      ;(m.all().find((h) => h.type === 'button' && cls(h).includes('terraindock__btn--bag'))!.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
      await settled()
      expect(selected(m)).toEqual(['MINING'])
    } finally { await m.unmount() }
  })

  it('a MOVE waiting goes to the empty slot and opens nothing', () => {
    useSlotMenu.setState({ open: null, moving: 0 })
    pressSlot(6)
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useTerrain.getState().inventory.hotbar[6]).toBe(5)
  })

  it('a number key on an empty slot chooses it and never opens the bag', () => {
    const on = new EventTarget()
    const stop = terrainKeys(on)
    try {
      const e = new Event('keydown', { cancelable: true })
      Object.assign(e, { code: 'Digit7', key: '7', repeat: false, metaKey: false, ctrlKey: false, altKey: false })
      on.dispatchEvent(e)
      expect(e.defaultPrevented).toBe(true)
      expect(useTerrain.getState().inventory.slot).toBe(6)
      expect(useTerrain.getState().sheet).toBe(false)
    } finally { stop() }
  })
})

describe('the bag is an open window', () => {
  it('registers as one while open, and Esc closes the Crew picker, then the bag, the search\'s text kept', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    try {
      expect(topEscape()?.layer).toBe('modal')
      await m.press('SHARDS')
      await type(m, 'lante')
      useCrewLayer.setState({ open: { kind: 'add' } })
      await settled()
      // The Crew picker first (it registers too).
      expect(escapeTop()).toBe(true)
      await settled()
      expect(useCrewLayer.getState().open).toBeNull()
      expect(useTerrain.getState().sheet).toBe(true)
      // Then the bag, its search kept (owner, 2026-12-21: "Search stays ... Until I reset it").
      expect(escapeTop()).toBe(true)
      await settled()
      expect(useTerrain.getState().sheet).toBe(false)
      expect(useBagOpen.getState().query).toBe('lante')
      expect(topEscape()).toBeNull()
    } finally { await m.unmount() }
  })

  it('MAIN\'s Esc with the search holding text closes the bag and keeps the text', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(InventorySheet))
    const on = new EventTarget()
    const stop = terrainKeys(on)
    const esc = (): void => { const e = new Event('keydown', { cancelable: true }); Object.assign(e, { code: 'Escape', key: 'Escape', repeat: false, metaKey: false, ctrlKey: false, altKey: false }); on.dispatchEvent(e) }
    try {
      await m.press('SHARDS')
      await type(m, 'torch')
      esc()
      await settled()
      expect(useTerrain.getState().sheet).toBe(false)
      expect(useBagOpen.getState().query).toBe('torch')
    } finally { stop(); await m.unmount() }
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
      expect(m.buttons('MINING')).toHaveLength(1)
      await press('Escape')
      expect(useTerrain.getState().sheet).toBe(false)
      await m.press(/^3/)
      expect(useTerrain.getState().sheet).toBe(true)
      expect(useBagOpen.getState().forSlot).toBe(true)
      expect(m.says('to equip it in slot')).toBe(false)
    } finally {
      await m.unmount()
      useCyberspace.setState({ viewing: realViewing })
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
    }
  })

  it('I stands down with another window open or the focus in a field; Esc closes the Crew picker before the bag', async () => {
    const realViewing = useCyberspace.getState().viewing
    const keys: Array<(e: unknown) => void> = []
    let dialog: unknown = null
    vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: (t: string, f: (e: unknown) => void) => { if (t === 'keydown') keys.push(f) }, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
    vi.stubGlobal('document', { querySelector: (q: string) => (q.includes('aria-modal') ? dialog : null) })
    useCyberspace.setState({ viewing: () => true })
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    const m = await mount(createElement(ViewHotbar))
    const field = { closest: (q: string) => (q.includes('input') ? {} : null) }
    const press = async (code: string, target: unknown = null): Promise<void> => { for (const f of keys) f({ ...fakeEvent, code, metaKey: false, ctrlKey: false, altKey: false, repeat: false, target }); await settled() }
    try {
      // Another window open (a dialog of its own): I is not the bag's.
      dialog = {}
      await press('KeyI')
      expect(useTerrain.getState().sheet).toBe(false)
      dialog = null
      // Typing I in a field: a letter, not the bag.
      await press('KeyI', field)
      expect(useTerrain.getState().sheet).toBe(false)
      await press('KeyI')
      expect(useTerrain.getState().sheet).toBe(true)
      // The Crew picker over the bag: Esc closes it first, then the bag.
      useCrewLayer.setState({ open: { kind: 'add' } })
      await settled()
      await press('Escape')
      expect(useCrewLayer.getState().open).toBeNull()
      expect(useTerrain.getState().sheet).toBe(true)
      await press('Escape')
      expect(useTerrain.getState().sheet).toBe(false)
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
