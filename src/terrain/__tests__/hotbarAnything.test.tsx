/**
 * hotbarAnything.test.tsx - the hotbar takes anything (terrain/Hotbar.tsx,
 * terrain/SlotStrip.tsx, store/hotbarPlace.ts): TO SLOT with its lit slot, a
 * number key over a tile, a drag onto a slot, the long press's EMPTY SLOT and
 * MOVE, a typed slot's ghost aim, PLACE opening the right deploy, the cards
 * staying for AGAIN, and VIEW's greyed block slots.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, settled, type Host } from '../../test/elementRoot'

// The pad's mode switches are the app's whole mode machine: here only what PLACE asks of them is watched.
const pad = vi.hoisted(() => ({ mode: 'terrain' as string, entered: 0 }))
vi.mock('../../store/padMode', async (orig) => {
  const real = await orig<typeof import('../../store/padMode')>()
  return {
    ...real,
    currentPadMode: () => pad.mode,
    switchMode: (to: string) => { pad.mode = to },
    enterTerrainMode: () => { pad.entered++; pad.mode = 'terrain'; return true },
  }
})

import { HOTBAR_LOADING, setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt, slotOf, withHeld, type HeldEntry } from '../../lib/terrain/hotbarSlots'
import { HotbarSlots, tapSlot, useSlotMenu, useViewLine } from '../Hotbar'
import { SLOT_DRAG_TYPE, SlotStrip, ToSlotButton, sendByKey, slotDropProps, suggestSlot, useSlotPick } from '../SlotStrip'
import { BLOCKS_FIRST_PERSON, PAST_REACH, backToMain, placeHeldFromMain, placeHeldFromView, setHeldAim, useHotbarReturn } from '../../store/hotbarPlace'
import { LONG_PRESS_MS } from '../TerrainView'
import { useWorkshop } from '../../store/useWorkshop'
import { useShards } from '../../store/useShards'
import { useBuilder } from '../../store/useBuilder'
import { useStash } from '../../hud/stash'
import { useCyberspace } from '../../store/useCyberspace'

const shardEntry: HeldEntry = { kind: 'shard', id: 'lantern-1', name: 'Lantern' }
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
  setHeldAim('off', null, 0)
})

describe('getting things into slots', () => {
  it('TO SLOT n lights its receiving slot; a tap on another slot of the strip changes n', async () => {
    const m = await mount(createElement('div', null, createElement(ToSlotButton, { entry: shardEntry }), createElement(SlotStrip, { entry: shardEntry })))
    // The chosen slot holds blocks: the first slot holding nothing receives it.
    expect(m.buttons('TO SLOT 2')).toHaveLength(1)
    const lit = m.all().filter((h) => String(h.props.className ?? '').includes('slotstrip__slot') && String(h.props.className).includes('is-on'))
    expect(lit.map((h) => h.props['aria-label'])).toEqual(['Slot 2: nothing'])
    await m.press('5')
    expect(m.buttons('TO SLOT 5')).toHaveLength(1)
    await m.press('TO SLOT 5')
    expect(heldAt(useTerrain.getState().inventory, 4)).toEqual(shardEntry)
    expect(m.buttons('IN SLOT 5')).toHaveLength(1)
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

  it('the Compiler keeps slot 1: TO SLOT never offers it, and a drop there is refused with a word', () => {
    useTerrain.setState({ inventory: bar([1000, 5], { compiler: 'made', slot: 0 }) })
    expect(suggestSlot(useTerrain.getState().inventory, shardEntry)).toBe(2)
    expect(useTerrain.getState().toSlot(shardEntry, 0)).toBe(false)
    expect(useTerrain.getState().message).toContain('Compiler')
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

describe('PLACE from a typed slot', () => {
  beforeEach(() => {
    useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 } as never] })
    useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  })
  afterEach(() => {
    useShards.getState().cancelDeploy()
    useBuilder.setState({ active: false, via: null, leftAvatar: false, scrub: null })
    useStash.getState().close()
  })

  it('past 16 gibsons PLACE says so and opens nothing', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1) })
    setHeldAim('far', null, 22)
    expect(placeHeldFromMain()).toBe(true)
    expect(useTerrain.getState().message).toBe(PAST_REACH)
    expect(useShards.getState().pending).toBeNull()
  })

  it('within reach a shard opens its deploy at the ghost, in BUILD; a block slot is left to PLACE as ever', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1) })
    const at = { ...useCyberspace.getState().position, x: useCyberspace.getState().position.x + 6n }
    setHeldAim('ok', at, 6)
    expect(placeHeldFromMain()).toBe(true)
    const p = useShards.getState().pending
    expect(p?.type).toBe('shard')
    expect(p && p.type === 'shard' ? p.shardId : null).toBe('lantern-1')
    expect(useBuilder.getState().active).toBe(true)
    expect(useCyberspace.getState().cursor.x).toBe(at.x)
    expect(useHotbarReturn.getState().on).toBe(true)
    // A block in hand: not the hotbar's to place.
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 0 } })
    expect(placeHeldFromMain()).toBe(false)
  })

  it('a seed opens SEED on its DNA', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), seedEntry, 1) })
    setHeldAim('ok', { ...useCyberspace.getState().position }, 2)
    placeHeldFromMain()
    expect(useStash.getState().seed).toBe(true)
    expect(useStash.getState().seedPick).toBe('winter star')
  })

  it('a shard gone from the workshop says so', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), { kind: 'shard', id: 'gone' }, 1) })
    setHeldAim('ok', { ...useCyberspace.getState().position }, 2)
    placeHeldFromMain()
    expect(useTerrain.getState().message).toContain('no longer in your workshop')
    expect(useShards.getState().pending).toBeNull()
  })

  it('AGAIN: a placement lined up again keeps the cards; DONE goes back to MAIN, TERRAIN\'s way back kept', async () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1), from: 'view' })
    setHeldAim('ok', { ...useCyberspace.getState().position, x: useCyberspace.getState().position.x + 3n }, 3)
    placeHeldFromMain()
    pad.mode = 'build'
    const first = useShards.getState().pending
    // A hide lines the same thing up again (useShards placedLast): a new pending, never null in between.
    useShards.setState({ pending: first ? { ...first } : null })
    await settled()
    expect(pad.entered).toBe(0)
    expect(useHotbarReturn.getState().on).toBe(true)
    // DONE: nothing lined up any more.
    useShards.setState({ pending: null })
    await settled()
    expect(pad.entered).toBe(1)
    expect(useTerrain.getState().from).toBe('view')
    expect(useHotbarReturn.getState().on).toBe(false)
  })

  it('a copy stood down and a new deploy lined up in its place: still in BUILD with the cards, and DONE still comes home', async () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1) })
    setHeldAim('ok', { ...useCyberspace.getState().position, x: useCyberspace.getState().position.x + 3n }, 3)
    placeHeldFromMain()
    pad.mode = 'build'
    const lined = useShards.getState().pending
    // The copy goes (pending null) and the next is lined up before the queued way home runs.
    useShards.setState({ pending: null })
    useShards.setState({ pending: lined ? { ...lined } : null })
    await settled()
    expect(pad.entered).toBe(0)
    expect(useHotbarReturn.getState().on).toBe(true)
    useShards.setState({ pending: null })
    await settled()
    expect(pad.entered).toBe(1)
  })

  it('backToMain does nothing when no placement from the hotbar is on', () => {
    backToMain()
    expect(pad.entered).toBe(0)
  })
})

describe('the hotbar in VIEW', () => {
  it('a block slot is greyed with its slash in place; choosing it says blocks place in first person', async () => {
    const m = await mount(createElement(HotbarSlots, { view: true }))
    const block = slotButtons(m.all())[0]
    expect(String(block.props.className)).toContain('is-view-off')
    expect(block.children.some((c) => typeof c !== 'string' && String(c.props.className).includes('terrain-slot__slash'))).toBe(true)
    tapSlot(0, 'view')
    expect(useViewLine.getState().words).toBe(BLOCKS_FIRST_PERSON)
    const said: string[] = []
    expect(placeHeldFromView((w) => said.push(w))).toBe(true)
    expect(said).toEqual([BLOCKS_FIRST_PERSON])
    await m.unmount()
  })

  it('a typed slot is not greyed in VIEW', async () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 2) })
    const m = await mount(createElement(HotbarSlots, { view: true }))
    expect(String(slotButtons(m.all())[2].props.className)).not.toContain('is-view-off')
    expect(String(slotButtons(m.all())[2].props.className)).toContain('terrain-slot--held')
    await m.unmount()
  })
})
