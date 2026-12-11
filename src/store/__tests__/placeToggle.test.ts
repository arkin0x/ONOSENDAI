/**
 * placeToggle.test.ts - the GO/VIEW toggle over the placing cards (store/placeToggle.ts), and the hotbar under them
 * (store/hotbarPlace.ts), as the owner found them on his phone (2026-12-11):
 *   1. "going from VIEW to GO will reset any nudges you adjusted the shard by": the MOVE offset crosses both ways.
 *   2. "the hide setting cards reset completely when switching views": the very placement stays lined up across, so
 *      every setting stays (and the cards, never unmounted, keep their card).
 *   3. "touching any non-shard on the hotbar kicks you out of place mode ... tapping an empty hotbar item should simply
 *      open the bag": a block or a tool slot does nothing while placing, the wheel passes over them, and an empty slot
 *      chosen keeps the placement lined up.
 * And the review of #1202: the placed point never moves across the toggle at any zoom, the slots stay crossed out while
 * it crosses, an empty slot opens the bag on SHARDS (or ITEMS), the wheel leaves the hotbar alone while placing, Esc
 * or CANCEL mid-way says nothing, and a GO that MAIN refuses goes back to VIEW with the placement as it stood.
 *
 * The mode machine is the app's whole: here VIEW and MAIN are stood in for (pressView swaps them as the button does),
 * and the rest is real.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

const pad = vi.hoisted(() => ({ mode: 'terrain' as string, press: (): string => 'terrain', viewZoom: 0 }))
vi.mock('../padMode', async (orig) => {
  const real = await orig<typeof import('../padMode')>()
  return { ...real, currentPadMode: () => pad.mode, switchMode: (to: string) => { pad.mode = to }, enterTerrainMode: () => { pad.press(); return pad.mode === 'terrain' } }
})
vi.mock('../viewToggle', async (orig) => ({ ...(await orig<typeof import('../viewToggle')>()), pressView: () => pad.press() }))
vi.mock('../../hooks/useMouseLock', async (orig) => ({
  ...(await orig<typeof import('../../hooks/useMouseLock')>()),
  mouseLocked: () => false,
  freeMouse: () => {},
  recapture: () => true,
  recaptureSoon: () => false,
}))
vi.mock('../modeOrder', async (orig) => ({ ...(await orig<typeof import('../modeOrder')>()), customModesApply: () => true }))

import { setTerrainSession, terrainRefusal, useTerrain, type TerrainSession } from '../useTerrain'
import { emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { withHeld, type HeldEntry } from '../../lib/terrain/hotbarSlots'
import { TOO_CLOSE, terrainCursor } from '../../lib/terrain/terrainCursor'
import { placeHeldFromMain, placingOverBar, slotOffWhilePlacing, useHotbarReturn } from '../hotbarPlace'
import { mainPlacing } from '../mainPlace'
import { NOT_ACROSS, placedPointNow, placeToggleWay, togglePlacing } from '../placeToggle'
import { placeCrossing } from '../placeCrossing'
import { stepBuildCursor } from '../cursorStep'
import { buildAt } from '../../lib/buildCursor'
import '../placeSession'
import { useWorkshop } from '../useWorkshop'
import { useShards } from '../useShards'
import { useBuilder } from '../useBuilder'
import { useStash } from '../../hud/stash'
import { useCyberspace } from '../useCyberspace'
import { useViewToggle } from '../viewToggle'
import { pressSlot, tapSlot } from '../../terrain/Hotbar'
import { terrainWheel } from '../../terrain/TerrainView'
import { tapShard } from '../../terrain/BagShards'
import { useBagOpen } from '../../terrain/bagOpen'
import { useSlotPick } from '../../terrain/SlotStrip'
import type { Position } from '../../lib/space'

const lantern: HeldEntry = { kind: 'shard', id: 'lantern-1', name: 'Lantern' }
const beacon: HeldEntry = { kind: 'shard', id: 'beacon-1', name: 'Beacon' }
const origin = { x: 1000n, y: 2000n, z: 3000n }
const at = (c: [number, number, number]): Position => ({ x: origin.x + BigInt(c[0]), y: origin.y + BigInt(c[1]), z: origin.z + BigInt(c[2]) })
const tri = { unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 }

/** The Compiler in slot 1, a block in slot 2, the lantern in slot 5 (chosen), the beacon in slot 7, the rest empty. */
function bar(): Inventory {
  const inv = { ...emptyInventory(), hotbar: [1000, 5, 0, 0, 0, 0, 0, 0, 0], counts: { 5: 3 }, compiler: 'made' as const }
  return withHeld(withHeld(inv, beacon, 6), lantern, 4)
}

/** Let the subscribers' microtasks and the toggle's frames run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 40))

/** The main scene's canvas, as the wheel reads it (terrain/TerrainView.tsx onScene). */
class FakeCanvas extends EventTarget {
  tagName = 'CANVAS'
  dataset = { scene: 'main' }
  closest(): null { return null }
}

function wheel(on: EventTarget, deltaY: number): void {
  const e = new Event('wheel')
  Object.assign(e, { deltaY, deltaMode: 0 })
  on.dispatchEvent(e)
}

let you: Position
let stopWheel: () => void = () => {}

beforeEach(() => {
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin, blockCs: () => 0 } } as unknown as TerrainSession)
  useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', ...tri } as never, { id: 'beacon-1', name: 'Beacon', ...tri } as never] })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  useTerrain.setState({ inventory: bar(), message: null, active: true, sheet: false })
  // A bag closed in the last test (its card is not drawn here): a plain one again, no slot asked for.
  useBagOpen.setState({ forSlot: false, pick: null })
  useSlotPick.setState({ slot: null })
  // You two cells short of where the cross aims ([1, 3, 3], over the block it looks at).
  terrainCursor.hit = { cell: [1, 2, 3], normal: [0, 1, 0], distance: 2 }
  terrainCursor.air = null
  terrainCursor.ahead = [0, 0, 3]
  terrainCursor.eye = null
  you = at([1, 3, 1])
  useCyberspace.setState({ walking: false, position: you, cursor: { ...you }, focus: null, placeAim: null })
  pad.mode = 'terrain'
  pad.viewZoom = 0
  useCyberspace.setState({ scaleExp: 0, buildStep: null, buildExact: false, buildSettle: null })
  useBagOpen.setState({ lastFill: null, tab: 'resources' })
  // The VIEW button, as it swaps MAIN and VIEW: VIEW at your avatar, MAIN with the view gone.
  pad.press = () => {
    const s = useCyberspace.getState()
    if (pad.mode === 'terrain') {
      pad.mode = 'view'
      useTerrain.setState({ active: false })
      // TERRAIN gives back the zoom it was entered at (useTerrain restoreZoom): VIEW's, here pad.viewZoom.
      useCyberspace.setState({ focus: { position: { ...s.position }, plane: s.plane, label: 'VIEW', drive: true, view: true }, cursor: { ...s.position }, scaleExp: pad.viewZoom })
      useViewToggle.setState({ fromMain: true, terrainFrom: null })
    } else {
      // TERRAIN's own refusal (padMode enterTerrainMode): nothing opens while something is lined up, but for the toggle.
      if (terrainRefusal()) return pad.mode
      pad.mode = 'terrain'
      // TERRAIN walks at a gibson's zoom.
      useCyberspace.setState({ focus: null, cursor: { ...s.position }, scaleExp: 0 })
      useTerrain.setState({ active: true })
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
    }
    return pad.mode
  }
})
afterEach(() => {
  stopWheel()
  stopWheel = () => {}
  useShards.getState().cancelDeploy()
  useBuilder.setState({ active: false, quiet: false, via: null, leftAvatar: false, scrub: null })
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  useStash.getState().close()
  useCyberspace.setState({ placeAim: null, focus: null })
  setTerrainSession(null)
  terrainCursor.hit = null
  terrainCursor.ahead = null
})

describe('the GO/VIEW toggle over the placing cards (owner, 2026-12-11)', () => {
  it('keeps the very placement and every setting on its cards, GO to VIEW and back', async () => {
    placeHeldFromMain()
    const p = useShards.getState().pending
    expect(p).not.toBeNull()
    // SCALE up, TURN about X, HEIGHT by hand, COLLISION off, the bag's height hint off.
    const sh = useShards.getState()
    sh.setDeployUnit(sh.deployUnit + 1)
    sh.turnDeploy(0)
    useShards.setState({ deployHeightAuto: false })
    sh.setDeployHeight(7)
    sh.setDeployConstrain('off')
    const set = (): unknown => { const s = useShards.getState(); return { unit: s.deployUnit, turn: s.deployTurn, height: s.deployHeight, auto: s.deployHeightAuto, constrain: s.deployConstrain, bag: s.deployBag } }
    const before = set()
    expect(placeToggleWay()).toBe('view')
    await togglePlacing()
    await settle()
    expect(useCyberspace.getState().viewing()).toBe(true)
    expect(useBuilder.getState().active).toBe(true)
    expect(useHotbarReturn.getState().on).toBe(true)
    // Never let go of: the same placement, nothing lined up again.
    expect(useShards.getState().pending).toBe(p)
    expect(set()).toEqual(before)
    expect(placeToggleWay()).toBe('go')
    await togglePlacing()
    await settle()
    expect(pad.mode).toBe('terrain')
    expect(mainPlacing()).toBe(true)
    expect(useShards.getState().pending).toBe(p)
    expect(set()).toEqual(before)
    expect(placeToggleWay()).toBe('view')
  })

  it('carries the MOVE offset both ways: VIEW stands on the nudged aim, and GO keeps what VIEW moved it by', async () => {
    placeHeldFromMain()
    expect(useCyberspace.getState().placeAim).toEqual(at([1, 3, 3]))
    // Two nudges in GO: right, then up.
    stepBuildCursor({ axis: 'x', dir: 1 })
    stepBuildCursor({ axis: 'y', dir: 1 })
    expect(useCyberspace.getState().placeAim).toEqual(at([2, 4, 3]))
    await togglePlacing()
    await settle()
    // VIEW's cursor on the nudged aim.
    expect(buildAt(useCyberspace.getState())).toEqual(at([2, 4, 3]))
    // One more in VIEW: a cell farther along z.
    const cs = useCyberspace.getState()
    cs.aimView(at([2, 4, 4]), cs.plane)
    await togglePlacing()
    await settle()
    expect(mainPlacing()).toBe(true)
    // Back over MAIN at the cross [1, 3, 3], the three nudges kept.
    expect(useCyberspace.getState().placeAim).toEqual(at([2, 4, 4]))
  })
})

describe('the toggle, from the review of #1202', () => {
  it('never moves the placed point, at any zoom: VIEW zoomed before MAIN, zoomed in VIEW, and across again', async () => {
    useShards.setState({ deployHeightAuto: false })
    useShards.getState().setDeployHeight(6)
    pad.viewZoom = 3
    placeHeldFromMain()
    // One nudge in GO, off any 2^3 cell's centre: the point is [2, 3, 3] from the field's origin.
    stepBuildCursor({ axis: 'x', dir: 1 })
    const goPoint = placedPointNow()
    expect(goPoint).toEqual(at([2, 3, 3]))
    await togglePlacing()
    await settle()
    expect(useCyberspace.getState().viewing()).toBe(true)
    expect(useCyberspace.getState().scaleExp).toBe(3)
    expect(placedPointNow()).toEqual(goPoint)
    // Zoomed in VIEW (the MOVE card's +): still there.
    useCyberspace.getState().adjustScale(1)
    expect(placedPointNow()).toEqual(goPoint)
    await togglePlacing()
    await settle()
    expect(mainPlacing()).toBe(true)
    expect(placedPointNow()).toEqual(goPoint)
    // VIEW again, its zoom back (2^4): the point has not moved.
    await togglePlacing()
    await settle()
    expect(useCyberspace.getState().scaleExp).toBe(4)
    expect(placedPointNow()).toEqual(goPoint)
  })

  it('a nudge in VIEW at a zoom past 2^0 carries to GO as the placement moved, not as the cursor snapped', async () => {
    useShards.setState({ deployHeightAuto: false })
    useShards.getState().setDeployHeight(6)
    pad.viewZoom = 2
    placeHeldFromMain()
    await togglePlacing()
    await settle()
    const start = placedPointNow()
    expect(start).toEqual(at([1, 3, 3]))
    // One step right at 2^2: four gibsons.
    stepBuildCursor({ axis: 'x', dir: 1 })
    expect(placedPointNow()).toEqual(at([5, 3, 3]))
    await togglePlacing()
    await settle()
    expect(placedPointNow()).toEqual(at([5, 3, 3]))
  })

  it('keeps the hotbar crossed out the whole way across, both ways', async () => {
    placeHeldFromMain()
    const going = togglePlacing()
    expect(placeCrossing()).toBe(true)
    expect(placingOverBar()).toBe(true)
    await going
    await settle()
    const back = togglePlacing()
    // VIEW's session already off, MAIN's cards not up yet.
    expect(useBuilder.getState().active).toBe(false)
    expect(mainPlacing()).toBe(false)
    expect(placingOverBar()).toBe(true)
    await back
    await settle()
    expect(placeCrossing()).toBe(false)
    expect(placingOverBar()).toBe(true)
  })

  it('Esc or CANCEL on the way to GO is a cancel: nothing lined up, nothing said', async () => {
    placeHeldFromMain()
    await togglePlacing()
    await settle()
    useTerrain.setState({ message: null })
    const going = togglePlacing()
    useShards.getState().cancelDeploy(true)
    await going
    await settle()
    expect(useShards.getState().pending).toBeNull()
    expect(useTerrain.getState().message).not.toBe(NOT_ACROSS)
    expect(useTerrain.getState().message).toBeNull()
  })

  it('a GO that MAIN refuses goes back to VIEW with the placement and its settings as they stood, and says why', async () => {
    useShards.setState({ deployHeightAuto: false })
    useShards.getState().setDeployHeight(6)
    pad.viewZoom = 3
    placeHeldFromMain()
    useShards.getState().setDeployConstrain('off')
    await togglePlacing()
    await settle()
    const p = useShards.getState().pending
    const point = placedPointNow()
    // MAIN's cross now on your own head's cell: "Too close".
    terrainCursor.hit = null
    terrainCursor.ahead = [1, 3, 1]
    useTerrain.setState({ message: null })
    await togglePlacing()
    await settle()
    expect(useCyberspace.getState().viewing()).toBe(true)
    expect(useBuilder.getState().active).toBe(true)
    expect(useHotbarReturn.getState().on).toBe(true)
    expect(useShards.getState().pending).toBe(p)
    expect(useShards.getState().deployConstrain).toBe('off')
    expect(placedPointNow()).toEqual(point)
    expect(useTerrain.getState().message).toBe(TOO_CLOSE)
    expect(placeToggleWay()).toBe('go')
  })
})

describe('the hotbar under the placing cards (owner, 2026-12-11)', () => {
  it('a block or a tool slot does nothing: the slot stays, the placement stays', async () => {
    placeHeldFromMain()
    const p = useShards.getState().pending
    expect(placingOverBar()).toBe(true)
    const inv = useTerrain.getState().inventory
    expect(slotOffWhilePlacing(inv, 0)).toBe(true)
    expect(slotOffWhilePlacing(inv, 1)).toBe(true)
    expect(slotOffWhilePlacing(inv, 6)).toBe(false)
    expect(slotOffWhilePlacing(inv, 3)).toBe(false)
    pressSlot(1)
    tapSlot(0)
    await settle()
    expect(useTerrain.getState().inventory.slot).toBe(4)
    expect(useShards.getState().pending).toBe(p)
    expect(mainPlacing()).toBe(true)
  })

  it('the wheel leaves the hotbar alone while placing: the slot and the placement stay (ruled, review of #1202)', async () => {
    placeHeldFromMain()
    const p = useShards.getState().pending
    const canvas = new FakeCanvas()
    stopWheel = terrainWheel(canvas)
    wheel(canvas, 100)
    wheel(canvas, -100)
    wheel(canvas, -100)
    await settle()
    expect(useTerrain.getState().inventory.slot).toBe(4)
    expect(useShards.getState().pending).toBe(p)
    // Nothing lined up: the wheel chooses slots again.
    useShards.getState().cancelDeploy()
    await settle()
    wheel(canvas, 100)
    expect(useTerrain.getState().inventory.slot).toBe(5)
  })

  it('an empty slot opens the bag on SHARDS, or ITEMS if that filled the last, never MINING (ruled, review of #1202)', async () => {
    placeHeldFromMain()
    useBagOpen.setState({ lastFill: 'resources', tab: 'resources' })
    pressSlot(2)
    await settle()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('shards')
    useTerrain.setState({ sheet: false })
    useBagOpen.setState({ lastFill: 'items' })
    pressSlot(3)
    await settle()
    expect(useBagOpen.getState().tab).toBe('items')
    // Not placing: the tab last used to fill a slot, MINING among them, as ever.
    useTerrain.setState({ sheet: false })
    useShards.getState().cancelDeploy()
    await settle()
    useBagOpen.setState({ lastFill: 'resources' })
    pressSlot(7)
    expect(useBagOpen.getState().tab).toBe('resources')
  })

  it('an empty slot is chosen and the bag opens, the placement going on; the piece back in hand changes nothing', async () => {
    placeHeldFromMain()
    const p = useShards.getState().pending
    pressSlot(2)
    await settle()
    expect(useTerrain.getState().inventory.slot).toBe(2)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useShards.getState().pending).toBe(p)
    expect(mainPlacing()).toBe(true)
    // The toggle still takes it across.
    expect(placeToggleWay()).toBe('view')
    // Its own slot again: still the same placement, not lined up again.
    useTerrain.setState({ sheet: false })
    pressSlot(4)
    await settle()
    expect(useShards.getState().pending).toBe(p)
    // A shard put in the empty slot from the bag: that one is lined up in its place, as another shard slot does.
    useTerrain.getState().selectSlot(2)
    useTerrain.getState().toSlot(beacon, 2)
    await settle()
    const now = useShards.getState().pending
    expect(now?.type === 'shard' && now.shardId).toBe('beacon-1')
  })
})

describe('the BAG opened by its button while placing (owner, 2026-12-11)', () => {
  it('the first tap on a shard puts it in the chosen slot, and that shard is placed in place of the one lined up', async () => {
    placeHeldFromMain()
    // BAG over the cards: a plain opening, for no slot.
    useTerrain.getState().setSheet(true)
    expect(useBagOpen.getState().forSlot).toBeFalsy()
    tapShard(useWorkshop.getState().shards[1], beacon)
    await settle()
    const inv = useTerrain.getState().inventory
    expect(inv.slot).toBe(4)
    expect(inv.held?.[4]?.id).toBe('beacon-1')
    const now = useShards.getState().pending
    expect(now?.type === 'shard' && now.shardId).toBe('beacon-1')
    expect(mainPlacing()).toBe(true)
  })
})
