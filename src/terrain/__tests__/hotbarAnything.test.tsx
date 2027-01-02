/**
 * hotbarAnything.test.tsx - the hotbar takes anything (terrain/Hotbar.tsx,
 * terrain/SlotStrip.tsx, store/hotbarPlace.ts): TO SLOT with its lit slot, a
 * number key over a tile, a drag onto a slot, the long press's EMPTY SLOT and
 * MOVE, PLACE in MAIN leaving TERRAIN be, PLACE HERE in VIEW opening the
 * right deploy, the cards staying for AGAIN, VIEW's greyed block slots and its
 * keys stepping aside for the workshop, and the MOVE card's distance.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'

// The pad's mode switches are the app's whole mode machine: here only what PLACE asks of them is watched.
const pad = vi.hoisted(() => ({ mode: 'terrain' as string, entered: 0 }))
vi.mock('../../store/padMode', async (orig) => {
  const real = await orig<typeof import('../../store/padMode')>()
  return {
    ...real,
    currentPadMode: () => pad.mode,
    switchMode: (to: string) => { pad.mode = to; if (to === 'build') useBuilder.getState().enter('build') },
    enterTerrainMode: () => { pad.entered++; pad.mode = 'terrain'; return true },
  }
})

import { HOTBAR_LOADING, setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { COMPILER_ID, QUARRY_ID, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt, slotOf, withHeld, type HeldEntry } from '../../lib/terrain/hotbarSlots'
import { HotbarSlots, ViewHotbar, pressSlot, tapSlot, useSlotMenu } from '../Hotbar'
import { bagClosed, useBagOpen } from '../bagOpen'
import { SLOT_DRAG_TYPE, SlotStrip, ToSlotButton, sendByKey, slotDropProps, suggestSlot, useSlotPick } from '../SlotStrip'
import { backFromPlacing, distanceWords, placeHeldFromMain, placeHeldFromView, useHotbarReturn } from '../../store/hotbarPlace'
import { useViewToggle } from '../../store/viewToggle'
import { useShip } from '../../store/useShip'
import { useNudge } from '../../store/nudge'
import { LONG_PRESS_MS } from '../TerrainView'
import { useWorkshop } from '../../store/useWorkshop'
import { useShards } from '../../store/useShards'
import { useBuilder } from '../../store/useBuilder'
import { useStash } from '../../hud/stash'
import { useCyberspace } from '../../store/useCyberspace'

const shardEntry: HeldEntry = { kind: 'shard', id: 'lantern-1', name: 'Lantern' }
const blueprintEntry: HeldEntry = { kind: 'blueprint', id: 'bp-1', name: 'Arch' }
const seedEntry: HeldEntry = { kind: 'seed', id: 'winter star' }

function bar(hotbar: number[], extra: Partial<Inventory> = {}): Inventory {
  return { ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3 }, ...extra }
}

const slotButtons = (all: Host[]): Host[] => all.filter((h) => h.type === 'button' && String(h.props.className ?? '').includes('terrain-slot'))
const fakeEvent = { preventDefault: () => {}, stopPropagation: () => {}, stopImmediatePropagation: () => {} }

beforeEach(() => {
  // A field whose saved inventory is read (no storage: 'memory'), so a slot set is kept, never overwritten by the read.
  // Its owner and plane are the screen's and it is never ready, so the field's follow (useTerrain syncTerrain) leaves it be.
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  // The hotbar keeps target markers clear of itself (hooks/useCover useGuard), which listens on the window.
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: () => {}, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
  useTerrain.setState({ inventory: bar([5]), message: null })
  useSlotPick.setState({ slot: null })
  useSlotMenu.setState({ open: null, moving: null })
  pad.mode = 'terrain'
  pad.entered = 0
})
afterEach(() => {
  vi.unstubAllGlobals()
  setTerrainSession(null)
  useHotbarReturn.setState({ on: false, terrainFrom: null })
})

describe('getting things into slots', () => {
  it('EQUIP lights its receiving slot (its words never name it, its title does); a tap on another slot of the strip changes it', async () => {
    const m = await mount(createElement('div', null, createElement(ToSlotButton, { entry: shardEntry }), createElement(SlotStrip, { entry: shardEntry })))
    const title = (h: Mounted): string => String(h.buttons('EQUIP')[0]?.props.title ?? '')
    // The chosen slot holds blocks: the first slot holding nothing receives it.
    expect(m.buttons('EQUIP')).toHaveLength(1)
    expect(m.buttons(/^EQUIP \d$/)).toHaveLength(0)
    expect(title(m)).toBe('Equip it in hotbar slot 2')
    const lit = m.all().filter((h) => String(h.props.className ?? '').includes('slotstrip__slot') && String(h.props.className).includes('is-on'))
    expect(lit.map((h) => h.props['aria-label'])).toEqual(['Slot 2: nothing'])
    await m.press('5')
    expect(title(m)).toBe('Equip it in hotbar slot 5')
    await m.press('EQUIP')
    expect(heldAt(useTerrain.getState().inventory, 4)).toEqual(shardEntry)
    expect(m.buttons('EQUIPPED')).toHaveLength(1)
    // The tap counted for that one TO SLOT: the next thing goes to the next free slot from the left again.
    expect(useSlotPick.getState().slot).toBeNull()
    await m.unmount()
    const n = await mount(createElement(ToSlotButton, { entry: seedEntry }))
    expect(title(n)).toBe('Equip it in hotbar slot 2')
    await n.unmount()
  })

  it('a slot tapped and the list closed: the next TO SLOT goes to the next free slot, not the tapped one', async () => {
    const m = await mount(createElement(SlotStrip, { entry: shardEntry }))
    await m.press('7')
    expect(useSlotPick.getState().slot).toBe(6)
    await m.unmount()
    expect(useSlotPick.getState().slot).toBeNull()
  })

  it('with every slot holding something, TO SLOT replaces nothing until a slot is tapped', async () => {
    let full = bar([5])
    for (let i = 1; i < 9; i++) full = withHeld(full, { kind: 'seed', id: `dna-${i}` }, i)
    useTerrain.setState({ inventory: full })
    expect(suggestSlot(full, shardEntry)).toBe(-1)
    const m = await mount(createElement('div', null, createElement(ToSlotButton, { entry: shardEntry }), createElement(SlotStrip, { entry: shardEntry })))
    const pick = m.buttons('PICK A SLOT')
    expect(pick).toHaveLength(1)
    expect(pick[0].props.disabled).toBe(true)
    await m.press('4')
    await m.press('EQUIP')
    expect(heldAt(useTerrain.getState().inventory, 3)).toEqual(shardEntry)
    expect(heldAt(useTerrain.getState().inventory, 5)).toEqual({ kind: 'seed', id: 'dna-5' })
    await m.unmount()
  })

  it('a number key over a tile sends it to that slot; typing in a field does not', () => {
    expect(sendByKey(seedEntry, { ...fakeEvent, code: 'Digit3', metaKey: false, ctrlKey: false, altKey: false, repeat: false, target: null })).toBe(true)
    expect(slotOf(useTerrain.getState().inventory, seedEntry)).toBe(2)
    const field = { closest: () => ({}) } as unknown as EventTarget
    expect(sendByKey(shardEntry, { ...fakeEvent, code: 'Digit4', metaKey: false, ctrlKey: false, altKey: false, repeat: false, target: field })).toBe(false)
    expect(slotOf(useTerrain.getState().inventory, shardEntry)).toBe(-1)
  })

  it('a tile dropped on a slot goes there; anything else dropped is ignored', () => {
    const drop = (data: Record<string, string>): void => slotDropProps(6).onDrop({ ...fakeEvent, dataTransfer: { getData: (t: string) => data[t] ?? '', types: Object.keys(data) } } as never)
    drop({ 'text/plain': 'hello' })
    expect(heldAt(useTerrain.getState().inventory, 6)).toBeNull()
    drop({ [SLOT_DRAG_TYPE]: JSON.stringify(shardEntry) })
    expect(heldAt(useTerrain.getState().inventory, 6)).toEqual(shardEntry)
  })

  it('before the saved hotbar is read, TO SLOT, a key and a drag are refused with a word, never kept in memory to be lost', () => {
    const cs = useCyberspace.getState()
    setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'loading', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
    expect(useTerrain.getState().toSlot(shardEntry, 4)).toBe(false)
    expect(useTerrain.getState().message).toBe(HOTBAR_LOADING)
    slotDropProps(6).onDrop({ ...fakeEvent, dataTransfer: { getData: () => JSON.stringify(shardEntry), types: [SLOT_DRAG_TYPE] } } as never)
    expect(slotOf(useTerrain.getState().inventory, shardEntry)).toBe(-1)
  })

  it('a MOVE waiting lands on the next slot chosen by a tap or a number key in MAIN', () => {
    useTerrain.setState({ inventory: { ...withHeld(bar([5]), shardEntry, 3), slot: 0 } })
    useSlotMenu.setState({ open: null, moving: 3 })
    tapSlot(5)
    expect(heldAt(useTerrain.getState().inventory, 5)).toEqual(shardEntry)
    expect(useSlotMenu.getState().moving).toBeNull()
  })

  it('the Compiler\'s slot takes anything (owner, 2026-12-05): TO SLOT never suggests it (it is not empty), but a slot tapped or dropped on takes the shard, the Compiler staying yours', () => {
    useTerrain.setState({ inventory: bar([1000, 5], { compiler: 'made', slot: 0 }) })
    expect(suggestSlot(useTerrain.getState().inventory, shardEntry)).toBe(2)
    expect(useTerrain.getState().toSlot(shardEntry, 0)).toBe(true)
    expect(heldAt(useTerrain.getState().inventory, 0)).toEqual(shardEntry)
    expect(useTerrain.getState().inventory.hotbar.includes(1000)).toBe(false)
    expect(useTerrain.getState().inventory.compiler).toBe('made')
  })

  it('a long press on a slot opens EMPTY SLOT and MOVE; EMPTY SLOT takes it off the bar, MOVE swaps it with the next slot tapped', async () => {
    useTerrain.setState({ inventory: { ...withHeld(bar([5]), shardEntry, 3), slot: 0 } })
    const m = await mount(createElement(HotbarSlots))
    const slot4 = slotButtons(m.all())[3]
    ;(slot4.props.onPointerDown as (e: unknown) => void)({ pointerType: 'touch', button: 0, clientX: 10, clientY: 10 })
    await new Promise((r) => setTimeout(r, LONG_PRESS_MS + 40))
    await settled()
    expect(m.buttons('EMPTY SLOT')).toHaveLength(1)
    // The click the long press ends in does not choose the slot.
    ;(slotButtons(m.all())[3].props.onClick as (e: unknown) => void)(undefined)
    expect(useTerrain.getState().inventory.slot).toBe(0)
    await m.press('MOVE')
    expect(m.says('Tap the slot it goes to')).toBe(true)
    tapSlot(7)
    await settled()
    expect(heldAt(useTerrain.getState().inventory, 7)).toEqual(shardEntry)
    expect(heldAt(useTerrain.getState().inventory, 3)).toBeNull()
    useSlotMenu.setState({ open: 7, moving: null })
    await settled()
    await m.press('EMPTY SLOT')
    expect(slotOf(useTerrain.getState().inventory, shardEntry)).toBe(-1)
    await m.unmount()
  })
})

describe('the hotbar under the BAG: its drop row (unified BAG plan, PR 5: the rows\' slot strips went)', () => {
  afterEach(() => { useTerrain.setState({ sheet: false }); bagClosed(); useBagOpen.setState({ lastFill: null }) })

  it('shut, an empty slot tapped opens the bag for it, on the tab last used to fill one', () => {
    useBagOpen.setState({ lastFill: 'items' })
    pressSlot(3)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useTerrain.getState().inventory.slot).toBe(3)
    expect(useBagOpen.getState()).toMatchObject({ forSlot: true, tab: 'items' })
  })

  it('open, a slot tapped is where EQUIP sends what is picked; an empty one makes the bag\'s taps equip there', async () => {
    useTerrain.setState({ sheet: true })
    const m = await mount(createElement(ToSlotButton, { entry: shardEntry }))
    expect(m.buttons(/^EQUIP$/)).toHaveLength(1)
    // A full slot: EQUIP follows it, and the bag stays as it was opened.
    useTerrain.setState({ inventory: bar([5, 6], { counts: { 5: 3, 6: 1 } }) })
    pressSlot(1)
    await settled()
    expect(useSlotPick.getState().slot).toBe(1)
    expect(m.buttons(/^EQUIP$/)).toHaveLength(1)
    expect(useBagOpen.getState().forSlot).toBe(false)
    // An empty slot: the bag is for that slot now.
    pressSlot(6)
    await settled()
    expect(m.buttons(/^EQUIP$/)).toHaveLength(1)
    expect(useBagOpen.getState().forSlot).toBe(true)
    expect(useTerrain.getState().sheet).toBe(true)
    await m.unmount()
  })
})

describe('PLACE from a typed slot', () => {
  const realViewing = useCyberspace.getState().viewing
  beforeEach(() => {
    useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 } as never] })
    useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  })
  afterEach(() => {
    useShards.getState().cancelDeploy()
    useBuilder.setState({ active: false, via: null, leftAvatar: false, scrub: null })
    useStash.getState().close()
    useCyberspace.setState({ viewing: realViewing })
    useViewToggle.setState({ fromMain: false, terrainFrom: null })
  })
  /** A VIEW opened from MAIN, as PLACE HERE finds it. */
  const inView = (): void => {
    pad.mode = 'view'
    useCyberspace.setState({ viewing: () => true })
    useViewToggle.setState({ fromMain: true, terrainFrom: useTerrain.getState().from })
  }

  it('in MAIN a typed slot never leaves TERRAIN: PLACE opens its cards over MAIN (terrain/__tests__/mainPlace.test.tsx)', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1) })
    expect(placeHeldFromMain()).toBe(true)
    expect(useTerrain.getState().message).toBeNull()
    expect(pad.mode).toBe('terrain')
    expect(useBuilder.getState().active).toBe(false)
    expect(useShards.getState().pending?.type).toBe('shard')
    expect(useCyberspace.getState().placeAim).not.toBeNull()
    expect(useHotbarReturn.getState().on).toBe(false)
    useShards.getState().cancelDeploy()
    expect(useCyberspace.getState().placeAim).toBeNull()
    // A block in hand: not the hotbar's to place.
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 0 } })
    expect(placeHeldFromMain()).toBe(false)
  })

  it('PLACE HERE in VIEW opens a shard\'s deploy in BUILD at the view\'s cursor', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1) })
    inView()
    const said: string[] = []
    expect(placeHeldFromView((w) => said.push(w))).toBe(true)
    const p = useShards.getState().pending
    expect(p?.type).toBe('shard')
    expect(p && p.type === 'shard' ? p.shardId : null).toBe('lantern-1')
    expect(useBuilder.getState().active).toBe(true)
    expect(useHotbarReturn.getState().on).toBe(true)
    expect(said).toEqual([])
  })

  it('a seed opens SEED on its DNA', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), seedEntry, 1) })
    inView()
    placeHeldFromView(() => {})
    expect(useStash.getState().seed).toBe(true)
    expect(useStash.getState().seedPick).toBe('winter star')
  })

  it('a shard gone from the workshop or a blueprint no longer held says so', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), { kind: 'shard', id: 'gone' }, 1) })
    inView()
    const said: string[] = []
    placeHeldFromView((w) => said.push(w))
    useTerrain.setState({ inventory: withHeld(bar([5]), blueprintEntry, 1) })
    placeHeldFromView((w) => said.push(w))
    expect(said).toEqual(['That shard is no longer in your workshop.', 'That blueprint is no longer held.'])
    expect(useShards.getState().pending).toBeNull()
    expect(pad.mode).toBe('view')
  })

  it('AGAIN: a placement lined up again keeps the cards; DONE stays in VIEW at the cursor, its hotbar up, VIEW\'s button still the way to MAIN (owner, 2026-12-09)', async () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1), from: 'hop' })
    // A real VIEW (not the stand-in): DONE's way back is read from it.
    useCyberspace.setState({ viewing: realViewing })
    const cs0 = useCyberspace.getState()
    cs0.viewAt({ ...cs0.cursor }, cs0.plane, 'VIEW')
    pad.mode = 'view'
    useViewToggle.setState({ fromMain: true, terrainFrom: 'hop' })
    expect(useCyberspace.getState().viewing()).toBe(true)
    placeHeldFromView(() => {})
    const first = useShards.getState().pending
    // A hide lines the same thing up again (useShards placedLast): a new pending, never null in between.
    useShards.setState({ pending: first ? { ...first } : null })
    await settled()
    expect(pad.entered).toBe(0)
    expect(useHotbarReturn.getState().on).toBe(true)
    // DONE: nothing lined up any more.
    const cursor = { ...useCyberspace.getState().cursor }
    useShards.setState({ pending: null })
    await settled()
    // Not back to first person: VIEW, where the cursor was, the cursor unmoved.
    expect(pad.entered).toBe(0)
    expect(useBuilder.getState().active).toBe(false)
    const cs = useCyberspace.getState()
    expect(cs.viewing()).toBe(true)
    expect(cs.cursor).toEqual(cursor)
    expect(cs.focus?.position).toEqual(cursor)
    expect(useViewToggle.getState()).toMatchObject({ fromMain: true, terrainFrom: 'hop' })
    expect(useHotbarReturn.getState().on).toBe(false)
  })

  it('MAIN back first (VIEW pressed with the copy docked, the tutorial\'s next step): no view is put over MAIN (review of the placing PR)', async () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1), from: 'hop' })
    useCyberspace.setState({ viewing: realViewing })
    const cs0 = useCyberspace.getState()
    cs0.viewAt({ ...cs0.cursor }, cs0.plane, 'VIEW')
    pad.mode = 'view'
    placeHeldFromView(() => {})
    const lined = useShards.getState().pending
    useShards.setState({ pending: lined ? { ...lined } : null })
    await settled()
    // MAIN comes back, then the copy stands down.
    pad.mode = 'terrain'
    useCyberspace.setState({ focus: null })
    useShards.setState({ pending: null })
    await settled()
    expect(useCyberspace.getState().focus).toBeNull()
    expect(useCyberspace.getState().viewing()).toBe(false)
  })

  it('a copy stood down and a new deploy lined up in its place: still in BUILD with the cards, and DONE still comes home', async () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1) })
    inView()
    placeHeldFromView(() => {})
    const lined = useShards.getState().pending
    // The copy goes (pending null) and the next is lined up before the queued way home runs.
    useShards.setState({ pending: null })
    useShards.setState({ pending: lined ? { ...lined } : null })
    await settled()
    expect(pad.entered).toBe(0)
    expect(useHotbarReturn.getState().on).toBe(true)
    useShards.setState({ pending: null })
    await settled()
    expect(pad.entered).toBe(0)
    expect(useCyberspace.getState().viewing()).toBe(true)
  })

  it('backFromPlacing does nothing when no placement from the hotbar is on', () => {
    backFromPlacing()
    expect(pad.entered).toBe(0)
  })
})

describe('the MOVE card', () => {
  it('shows the distance with no cap: exact, then as a power of two far off', () => {
    expect(distanceWords(4382)).toBe('4382')
    expect(distanceWords(2 ** 31)).toBe('2^31')
  })
})

describe('the hotbar in VIEW', () => {
  it('a block slot is greyed with its slash in place; choosing it stays in VIEW, says nothing; placeHeldFromView with it goes back to MAIN (PLACE HERE itself hides)', async () => {
    pad.mode = 'view'
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    useTerrain.setState({ message: null })
    const m = await mount(createElement(HotbarSlots, { view: true }))
    const block = slotButtons(m.all())[0]
    expect(String(block.props.className)).toContain('is-view-off')
    expect(block.children.some((c) => typeof c !== 'string' && String(c.props.className).includes('terrain-slot__slash'))).toBe(true)
    tapSlot(0, true)
    expect(pad.mode).toBe('view')
    expect(useTerrain.getState().inventory.slot).toBe(0)
    expect(useTerrain.getState().message).toBeNull()
    // PLACE HERE with a block in hand: back to MAIN, where blocks place, nothing said.
    const said: string[] = []
    expect(placeHeldFromView((w) => said.push(w))).toBe(true)
    expect(said).toEqual([])
    expect(pad.mode).toBe('terrain')
    useViewToggle.setState({ fromMain: false, terrainFrom: null })
    await m.unmount()
  })

  it('the tools\' slots (the Compiler, the Quarry Charges) are greyed too; choosing one arms nothing and says nothing', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, QUARRY_ID, 5], { charges: 17, slot: 2 }), message: null })
    const m = await mount(createElement(HotbarSlots, { view: true }))
    const [compiler, quarry, block] = slotButtons(m.all())
    for (const b of [compiler, quarry, block]) {
      expect(String(b.props.className)).toContain('is-view-off')
      expect(b.children.some((c) => typeof c !== 'string' && String(c.props.className).includes('terrain-slot__slash'))).toBe(true)
    }
    // A tap or its number key (the same tapSlot): chosen, still VIEW, nothing armed and nothing said.
    pad.mode = 'view'
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    tapSlot(1, true)
    expect(pad.mode).toBe('view')
    expect(useTerrain.getState().inventory.slot).toBe(1)
    expect(useTerrain.getState().inventory.charges).toBe(17)
    expect(useTerrain.getState().message).toBeNull()
    useViewToggle.setState({ fromMain: false, terrainFrom: null })
    // In MAIN the same taps choose them, as always.
    tapSlot(1)
    expect(useTerrain.getState().inventory.slot).toBe(1)
    await m.unmount()
  })

  it('a typed slot is not greyed in VIEW', async () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 2) })
    const m = await mount(createElement(HotbarSlots, { view: true }))
    expect(String(slotButtons(m.all())[2].props.className)).not.toContain('is-view-off')
    expect(String(slotButtons(m.all())[2].props.className)).toContain('terrain-slot--held')
    await m.unmount()
  })

  it('its number keys step aside while the workshop is open over it', async () => {
    const realViewing = useCyberspace.getState().viewing
    const keys: Array<(e: unknown) => void> = []
    vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: (t: string, f: (e: unknown) => void) => { if (t === 'keydown') keys.push(f) }, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
    vi.stubGlobal('document', { querySelector: () => null })
    useCyberspace.setState({ viewing: () => true })
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    const m = await mount(createElement(ViewHotbar))
    const press = (code: string): void => { for (const f of keys) f({ ...fakeEvent, code, metaKey: false, ctrlKey: false, altKey: false, repeat: false, target: null }) }
    expect(keys.length).toBeGreaterThan(0)
    useWorkshop.setState({ open: true })
    press('Digit3')
    expect(useTerrain.getState().inventory.slot).toBe(0)
    useWorkshop.setState({ open: false })
    press('Digit3')
    expect(useTerrain.getState().inventory.slot).toBe(2)
    await m.unmount()
    useCyberspace.setState({ viewing: realViewing })
    useViewToggle.setState({ fromMain: false, terrainFrom: null })
  })

  // Owner, 2027-01-02: in a hovercraft's seat E is the right airbrake by hand, never PLACE.
  it('in a hovercraft\'s seat, E with a typed slot in hand is left to the airbrake: not taken, nothing placed', async () => {
    const realViewing = useCyberspace.getState().viewing
    const keys: Array<(e: unknown) => void> = []
    vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: (t: string, f: (e: unknown) => void) => { if (t === 'keydown') keys.push(f) }, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
    vi.stubGlobal('document', { querySelector: () => null })
    useCyberspace.setState({ viewing: () => true })
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    useTerrain.setState({ inventory: withHeld({ ...bar([5]), slot: 2 }, shardEntry, 2) })
    const m = await mount(createElement(ViewHotbar))
    let taken = 0
    const press = (): void => { for (const f of keys) f({ ...fakeEvent, stopImmediatePropagation: () => { taken++ }, code: 'KeyE', metaKey: false, ctrlKey: false, altKey: false, repeat: false, target: null }) }
    try {
      expect(keys.length).toBeGreaterThan(0)
      useShip.setState({ seated: { id: 'undertow', ground: { hover: true } } as unknown as ReturnType<typeof useShip.getState>['seated'] })
      press()
      expect(taken).toBe(0)
      expect(useHotbarReturn.getState().on).toBe(false)
      // (Out of the seat the same E on the same slot is the hotbar's: the test below.)
    } finally {
      useShip.setState({ seated: null })
      await m.unmount()
      useCyberspace.setState({ viewing: realViewing })
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
    }
  })

  // Owner, 2026-12-15: "when in view mode, if the nudge panel is open, E should only reduce zoom, not activate PLACE".
  it('with NUDGE open, E with a typed slot in hand is left to VIEW\'s zoom: not taken, nothing placed', async () => {
    const realViewing = useCyberspace.getState().viewing
    const keys: Array<(e: unknown) => void> = []
    vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: (t: string, f: (e: unknown) => void) => { if (t === 'keydown') keys.push(f) }, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
    vi.stubGlobal('document', { querySelector: () => null })
    useCyberspace.setState({ viewing: () => true })
    useViewToggle.setState({ fromMain: true, terrainFrom: null })
    useTerrain.setState({ inventory: withHeld({ ...bar([5]), slot: 2 }, shardEntry, 2) })
    const m = await mount(createElement(ViewHotbar))
    let taken = 0
    const press = (): void => { for (const f of keys) f({ ...fakeEvent, stopImmediatePropagation: () => { taken++ }, code: 'KeyE', metaKey: false, ctrlKey: false, altKey: false, repeat: false, target: null }) }
    try {
      expect(keys.length).toBeGreaterThan(0)
      useNudge.setState({ open: true })
      press()
      expect(taken).toBe(0)
      expect(useHotbarReturn.getState().on).toBe(false)
      // Shut, the same E is the hotbar's again: taken, so the case above tested a slot E would place.
      useNudge.setState({ open: false })
      press()
      expect(taken).toBe(1)
    } finally {
      useNudge.setState({ open: false })
      await m.unmount()
      useCyberspace.setState({ viewing: realViewing })
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
    }
  })
})

describe('the slot menu and the bag', () => {
  it('opening the bag puts the menu away, and a MOVE waiting with it (review, 2026-12-09)', async () => {
    useTerrain.setState({ sheet: false })
    const m = await mount(createElement(HotbarSlots, { view: true }))
    try {
      useSlotMenu.setState({ open: 3, moving: null })
      await settled()
      useTerrain.setState({ sheet: true })
      await settled()
      expect(useSlotMenu.getState()).toMatchObject({ open: null, moving: null })
      useTerrain.setState({ sheet: false })
      useSlotMenu.setState({ open: null, moving: 2 })
      await settled()
      useTerrain.setState({ sheet: true })
      await settled()
      expect(useSlotMenu.getState()).toMatchObject({ open: null, moving: null })
    } finally {
      useTerrain.setState({ sheet: false })
      await m.unmount()
    }
  })
})
