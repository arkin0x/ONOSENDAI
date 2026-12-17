/**
 * placeToggle.test.tsx - the GO/VIEW toggle over the placing cards (store/placeToggle.ts) and the hotbar under them
 * (store/hotbarPlace.ts, terrain/Hotbar.tsx), as the owner asked on 2026-12-11:
 *   1. "the object did not stay where it was when going from VIEW to GO mode", "going from VIEW to GO will reset any
 *      nudges": the placed point stays exactly where it is both ways, at any VIEW zoom, nudges and all;
 *   2. "the hide setting cards reset completely when switching views ... these should not reset and the card scroll
 *      position should not even change": the very placement stays lined up, every setting kept, and the cards stay
 *      mounted on the card they were on;
 *   3. "touching any non-shard on the hotbar kicks you out of place mode ... an errant scrollwheel ... tapping an empty
 *      hotbar item should simply open the bag": non-shard slots do nothing, the wheel does nothing, an empty slot opens
 *      the bag on SHARDS with the placement still up;
 *   4. "the first tap on a shard after opening the bag by its button does not put the shard in my selected hotbar
 *      slot": it does (v2 #1234's tap-to-equip), and the placement goes on with it;
 *   7. "if I go into VIEW from GO (first person) then I can't go back into first person because it gives me an error
 *      'too close to you'. this should never happen": VIEW to GO always comes back to first person.
 *
 * The mode machine is the app's whole: here VIEW and MAIN are stood in for (pressView swaps them as the button does,
 * with TERRAIN's own refusal), and the rest is real.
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
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
vi.mock('../../terrain/HeldShard', () => ({ HeldShard: () => null }))

const pad = vi.hoisted(() => ({ mode: 'terrain' as string, viewZoom: 0, press: (): string => 'terrain' }))
vi.mock('../padMode', async (orig) => {
  const real = await orig<typeof import('../padMode')>()
  const { useBuilder } = await import('../useBuilder')
  return {
    ...real,
    currentPadMode: () => pad.mode,
    switchMode: (to: string) => { if (to === 'build') useBuilder.getState().enter('build'); else pad.mode = to },
    enterTerrainMode: () => { pad.press(); return pad.mode === 'terrain' },
  }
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

import { createElement } from 'react'
import { mount, settled, type Host } from '../../test/elementRoot'
import { setTerrainSession, terrainRefusal, useTerrain, type TerrainSession } from '../useTerrain'
import { emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldInHand, withHeld, type HeldEntry } from '../../lib/terrain/hotbarSlots'
import { TOO_CLOSE, mainCell, terrainCursor } from '../../lib/terrain/terrainCursor'
import { placeHeldFromMain, placingOverBar, slotOffWhilePlacing, useHotbarReturn } from '../hotbarPlace'
import { beginMainPlacing, bodyNow, followCross, mainPlacing } from '../mainPlace'
import { placedPointNow, placeToggleWay, togglePlacing } from '../placeToggle'
import { setPlaceCrossing } from '../placeCrossing'
import { stepBuildCursor } from '../cursorStep'
import { walkFacing } from '../../lib/walkEye'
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
import { DockBag } from '../../terrain/TerrainDock'
import { DeployCards, type DeployCardSpec } from '../../hud/deploy/DeployCards'
import type { Position } from '../../lib/space'

const lantern: HeldEntry = { kind: 'shard', id: 'lantern-1', name: 'Lantern' }
const beacon: HeldEntry = { kind: 'shard', id: 'beacon-1', name: 'Beacon' }
const letter: HeldEntry = { kind: 'item', id: 'letter-1', name: 'Letter' }
const origin = { x: 1000n, y: 2000n, z: 3000n }
const at = (c: [number, number, number]): Position => ({ x: origin.x + BigInt(c[0]), y: origin.y + BigInt(c[1]), z: origin.z + BigInt(c[2]) })
const tri = { unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 }

/** The Compiler in slot 1, a block in slot 2, a letter in slot 3, the lantern in slot 5 (chosen), the rest empty. */
function bar(): Inventory {
  const inv = { ...emptyInventory(), hotbar: [1000, 5, 0, 0, 0, 0, 0, 0, 0], counts: { 5: 3 }, compiler: 'made' as const }
  return withHeld(withHeld(inv, letter, 2), lantern, 4)
}

/** Let the subscribers' microtasks and the toggle's frames run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 40))

/** The main scene's canvas, as the wheel reads it (terrain/TerrainView.tsx onScene). */
class FakeCanvas extends EventTarget {
  tagName = 'CANVAS'
  dataset = { scene: 'main' }
  closest(): null { return null }
}

let you: Position

beforeEach(() => {
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin, blockCs: () => 0 } } as unknown as TerrainSession)
  useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', ...tri } as never, { id: 'beacon-1', name: 'Beacon', ...tri } as never] })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  useTerrain.setState({ inventory: bar(), message: null, active: true, sheet: false })
  useBagOpen.setState({ forSlot: false, pick: null, lastFill: null, tab: 'resources' })
  useSlotPick.setState({ slot: null })
  // The cross on a block's top face two cells ahead of you: the placement goes on the cell over it.
  terrainCursor.hit = { cell: [1, 2, 3], normal: [0, 1, 0], distance: 2 }
  terrainCursor.air = null
  terrainCursor.ahead = [0, 0, 3]
  terrainCursor.eye = null
  you = at([1, 3, 1])
  useCyberspace.setState({ walking: false, position: you, cursor: { ...you }, focus: null, placeAim: null, scaleExp: 0, buildStep: null, buildExact: false, buildSettle: null })
  pad.mode = 'terrain'
  pad.viewZoom = 0
  // The VIEW button, as it swaps MAIN and VIEW: VIEW at your avatar at VIEW's zoom, MAIN at 2^0 with the view gone.
  pad.press = () => {
    const s = useCyberspace.getState()
    if (pad.mode === 'terrain') {
      pad.mode = 'view'
      useTerrain.setState({ active: false })
      useCyberspace.setState({ focus: { position: { ...s.position }, plane: s.plane, label: 'VIEW', drive: true, view: true }, cursor: { ...s.position }, scaleExp: pad.viewZoom })
      useViewToggle.setState({ fromMain: true, terrainFrom: null })
    } else {
      // TERRAIN's own refusal (padMode enterTerrainMode): nothing opens while something is lined up, but for the toggle.
      if (terrainRefusal()) return pad.mode
      pad.mode = 'terrain'
      useCyberspace.setState({ focus: null, cursor: { ...s.position }, scaleExp: 0 })
      useTerrain.setState({ active: true })
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
    }
    return pad.mode
  }
})
afterEach(() => {
  walkFacing.valid = false
  setPlaceCrossing(null)
  useShards.getState().cancelDeploy()
  useBuilder.setState({ active: false, quiet: false, via: null, leftAvatar: false, scrub: null })
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  useStash.getState().close()
  useCyberspace.setState({ placeAim: null, focus: null, spectate: null, exploreIndex: null, transit: null })
  setTerrainSession(null)
  terrainCursor.hit = null
  terrainCursor.ahead = null
})

/** The cards over MAIN with the lantern, as PLACE puts them up. */
async function overMain(): Promise<void> {
  placeHeldFromMain()
  await settle()
  expect(mainPlacing()).toBe(true)
  expect(placeToggleWay()).toBe('view')
}

async function toggle(): Promise<void> {
  await togglePlacing()
  await settle()
}

describe('1. the placed point stays where it is across VIEW and GO, both ways, at any zoom', () => {
  it('GO nudged, VIEW at 2^3 nudged again, GO, VIEW: the placed point never moves on a crossing, and every nudge is kept', async () => {
    await overMain()
    const aim = useCyberspace.getState().placeAim!
    expect(placedPointNow()).toEqual(aim)
    // Nudged in GO: right, then up.
    stepBuildCursor({ axis: 'x', dir: 1 })
    stepBuildCursor({ axis: 'y', dir: 1 })
    const p0 = placedPointNow()
    expect(p0).toEqual({ x: aim.x + 1n, y: aim.y + 1n, z: aim.z })

    // Into VIEW: on the placed point exactly, held there (not the zoom's cell).
    await toggle()
    expect(pad.mode).toBe('view')
    expect(useBuilder.getState().active).toBe(true)
    expect(useHotbarReturn.getState().on).toBe(true)
    expect(placedPointNow()).toEqual(p0)
    // Zoomed out to 2^3: it stays.
    useCyberspace.getState().adjustScale(3)
    expect(useCyberspace.getState().scaleExp).toBe(3)
    expect(placedPointNow()).toEqual(p0)
    // Nudged in VIEW at 2^3: one cell of the zoom.
    stepBuildCursor({ axis: 'x', dir: 1 })
    const p1 = placedPointNow()
    expect(p1).toEqual({ ...p0, x: p0.x + 8n })

    // Back to GO, from 2^3: the aim on that very point, not the cross.
    expect(placeToggleWay()).toBe('go')
    await toggle()
    expect(pad.mode).toBe('terrain')
    expect(mainPlacing()).toBe(true)
    expect(useCyberspace.getState().placeAim).toEqual(p1)
    expect(placedPointNow()).toEqual(p1)
    // TERRAIN's crosses while it settles (the ground loading under the ray, the zoom coming back), the look unchanged:
    // it stays put, however far the cross jumps.
    followCross(at([1, 3, 3]))
    expect(placedPointNow()).toEqual(p1)
    followCross(at([40, 3, 200]))
    expect(placedPointNow()).toEqual(p1)
    followCross(at([1, 3, 4]))
    expect(placedPointNow()).toEqual(p1)
    // You turn: from then on it follows the look, at the offset it had from the cross.
    const was = useCyberspace.getState().placeAim!
    walkFacing.valid = true
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: 1 }
    followCross(at([1, 3, 4]))
    const turnedTo = useCyberspace.getState().placeAim!
    expect(turnedTo).not.toEqual(was)
    // The same distance off the cross, turned with you.
    const sq = (a: { x: bigint; y: bigint; z: bigint }, b: { x: bigint; y: bigint; z: bigint }): bigint => (a.x - b.x) ** 2n + (a.y - b.y) ** 2n + (a.z - b.z) ** 2n
    expect(sq(turnedTo, at([1, 3, 4]))).toBe(sq(was, at([1, 3, 4])))
    followCross(at([1, 3, 5]))
    expect(useCyberspace.getState().placeAim).toEqual({ ...turnedTo, z: turnedTo.z + 1n })
    walkFacing.valid = false
    // An arrow from there, and VIEW again.
    stepBuildCursor({ axis: 'y', dir: 1 })
    const p2 = placedPointNow()

    // VIEW again, now opening at 2^5: on the point still.
    pad.viewZoom = 5
    await toggle()
    expect(pad.mode).toBe('view')
    expect(useCyberspace.getState().scaleExp).toBe(5)
    expect(placedPointNow()).toEqual(p2)
    // And back: the same.
    await toggle()
    expect(useCyberspace.getState().placeAim).toEqual(p2)
  })

  it('a placement aimed in VIEW at 2^4, off the zoom\'s grid, comes to GO on its placed point', async () => {
    await overMain()
    pad.viewZoom = 4
    await toggle()
    // Lined up afresh in VIEW (CANCEL, then the hotbar's PLACE there): the cursor off the zoom's grid.
    useCyberspace.setState({ buildExact: false })
    useCyberspace.getState().aimView(at([5, 7, 9]), useCyberspace.getState().plane)
    const point = placedPointNow()
    await toggle()
    expect(useCyberspace.getState().placeAim).toEqual(point)
  })
})

describe('2. the cards keep their state across the switch', () => {
  it('the very placement stays lined up, with every setting on its cards, GO to VIEW and back', async () => {
    await overMain()
    const p = useShards.getState().pending
    const sh = useShards.getState()
    sh.setDeployUnit(sh.deployUnit + 1)
    sh.turnDeploy(0)
    useShards.setState({ deployHeightAuto: false })
    sh.setDeployHeight(7)
    sh.setDeployConstrain('off')
    const settings = (): unknown => { const s = useShards.getState(); return { unit: s.deployUnit, turn: s.deployTurn, height: s.deployHeight, auto: s.deployHeightAuto, constrain: s.deployConstrain } }
    const before = settings()
    await toggle()
    expect(useShards.getState().pending).toBe(p)
    expect(settings()).toEqual(before)
    await toggle()
    expect(useShards.getState().pending).toBe(p)
    expect(settings()).toEqual(before)
  })

  it('the deck is never drawn again from the start: the card in view and the track stay the same across a crossing', async () => {
    const cards: DeployCardSpec[] = ['MOVE', 'TURN', 'SCALE', 'HEIGHT'].map((label) => ({ id: label.toLowerCase(), label, icon: (() => null) as never, art: 'step', body: label }))
    const m = await mount(createElement(DeployCards, { cards }))
    const track = (): Host | undefined => m.all().find((h) => h.type === 'fieldset')
    const on = (): string => String(m.all().find((h) => String(h.props.className ?? '').split(' ').includes('is-on'))?.props['aria-label'] ?? '')
    const t = track()!
    // The third card chosen, its scroll where the finger left it.
    const tile = m.all().filter((h) => String(h.props.className ?? '').includes('dcards__tile'))[2]
    ;(tile.props.onClick as (e: unknown) => void)({ preventDefault: () => {}, currentTarget: { blur: () => {} } })
    await settled()
    ;(t as unknown as { scrollLeft: number }).scrollLeft = 480
    const chosen = on()
    expect(chosen).not.toMatch(/MOVE/)
    // The crossing as the bar sees it: the same cards, drawn again.
    setPlaceCrossing('go')
    await settled()
    setPlaceCrossing(null)
    await settled()
    expect(track()).toBe(t)
    expect((track() as unknown as { scrollLeft: number }).scrollLeft).toBe(480)
    expect(on()).toBe(chosen)
    await m.unmount()
  })
})

describe('3. the hotbar while placing', () => {
  it('every slot but a shard or an empty one is crossed out and does nothing, by tap or number key; nothing ends', async () => {
    await overMain()
    const p = useShards.getState().pending
    const inv = useTerrain.getState().inventory
    expect(placingOverBar()).toBe(true)
    // The Compiler, the block and the letter: off. The lantern (in hand) and the empty slots: not.
    expect([0, 1, 2, 3, 4, 5].map((i) => slotOffWhilePlacing(inv, i))).toEqual([true, true, true, false, false, false])
    for (const i of [0, 1, 2]) {
      pressSlot(i)
      tapSlot(i)
      await settle()
      expect(useTerrain.getState().inventory.slot).toBe(4)
      expect(useShards.getState().pending).toBe(p)
      expect(mainPlacing()).toBe(true)
    }
  })

  it('the same in VIEW\'s placing session', async () => {
    await overMain()
    await toggle()
    const p = useShards.getState().pending
    for (const i of [0, 1, 2]) pressSlot(i, true)
    await settle()
    expect(useTerrain.getState().inventory.slot).toBe(4)
    expect(useShards.getState().pending).toBe(p)
    expect(useBuilder.getState().active).toBe(true)
  })

  it('the mouse wheel does nothing while placing, and picks slots again once the cards close', async () => {
    const canvas = new FakeCanvas()
    const stop = terrainWheel(canvas)
    const turn = (deltaY: number): void => { const e = new Event('wheel'); Object.assign(e, { deltaY, deltaMode: 0 }); canvas.dispatchEvent(e) }
    try {
      await overMain()
      const p = useShards.getState().pending
      for (const d of [120, 120, -120, -120, -120]) turn(d)
      await settle()
      expect(useTerrain.getState().inventory.slot).toBe(4)
      expect(useShards.getState().pending).toBe(p)
      useShards.getState().cancelDeploy()
      await settle()
      turn(120)
      expect(useTerrain.getState().inventory.slot).toBe(5)
    } finally {
      stop()
    }
  })

  it('an empty slot is chosen and opens the bag on SHARDS, the placement still up; GO and VIEW alike', async () => {
    await overMain()
    const p = useShards.getState().pending
    pressSlot(6)
    await settle()
    expect(useTerrain.getState().inventory.slot).toBe(6)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('shards')
    expect(useBagOpen.getState().forSlot).toBe(true)
    expect(useShards.getState().pending).toBe(p)
    expect(mainPlacing()).toBe(true)
    // The lantern's slot again: still the same placement.
    useTerrain.setState({ sheet: false })
    pressSlot(4)
    await settle()
    expect(useShards.getState().pending).toBe(p)
    // In VIEW.
    await toggle()
    pressSlot(7, true)
    await settle()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('shards')
    expect(useShards.getState().pending).toBe(p)
    expect(useBuilder.getState().active).toBe(true)
    expect(useHotbarReturn.getState().on).toBe(true)
  })
})

describe('4. the bag opened by its button: the first tap on a shard puts it in the chosen slot', () => {
  it('over MAIN: BAG, then one tap on the beacon: it is in the chosen slot, and the placement goes on with it', async () => {
    await overMain()
    // The bag's button, as a finger presses it.
    const m = await mount(createElement(DockBag))
    const b = m.all().find((h) => h.type === 'button')!
    ;(b.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
    await settled()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().forSlot).toBe(false)
    tapShard({ id: 'beacon-1', name: 'Beacon' } as never, beacon)
    await settle()
    const inv = useTerrain.getState().inventory
    expect(inv.slot).toBe(4)
    expect(heldInHand(inv)).toEqual(beacon)
    const p = useShards.getState().pending
    expect(p && p.type === 'shard' ? p.shardId : null).toBe('beacon-1')
    expect(mainPlacing()).toBe(true)
    await m.unmount()
  })

  it('an empty slot chosen first: the tap fills that slot', async () => {
    await overMain()
    pressSlot(7)
    await settle()
    tapShard({ id: 'beacon-1', name: 'Beacon' } as never, beacon)
    await settle()
    const inv = useTerrain.getState().inventory
    expect(inv.slot).toBe(7)
    expect(heldInHand(inv)).toEqual(beacon)
    expect(mainPlacing()).toBe(true)
  })
})

describe('7. VIEW to GO always comes back to first person', () => {
  it('with the placement on your own cell, and the cross looking at your feet (TOO_CLOSE): MAIN, the placement where it was, nothing said', async () => {
    await overMain()
    await toggle()
    const p = useShards.getState().pending
    // In VIEW, the placement put on your own cell.
    useCyberspace.getState().aimView(you, useCyberspace.getState().plane)
    expect(placedPointNow()).toEqual(you)
    // And the cross now on your own body: what refused before.
    terrainCursor.hit = { cell: [1, 2, 1], normal: [0, 1, 0], distance: 1 }
    terrainCursor.ahead = null
    expect(mainCell(terrainCursor, bodyNow())).toEqual({ refused: TOO_CLOSE })
    await toggle()
    expect(pad.mode).toBe('terrain')
    expect(useTerrain.getState().active).toBe(true)
    expect(useCyberspace.getState().viewing()).toBe(false)
    expect(useShards.getState().pending).toBe(p)
    expect(mainPlacing()).toBe(true)
    expect(useCyberspace.getState().placeAim).toEqual(you)
    expect(useTerrain.getState().message).toBeNull()
    // The first look from there keeps it where it was, though MAIN could not aim there itself.
    followCross(at([1, 3, 3]))
    expect(useCyberspace.getState().placeAim).toEqual(you)
    // And the toggle goes on working, both ways.
    expect(placeToggleWay()).toBe('view')
    await toggle()
    expect(pad.mode).toBe('view')
    expect(placedPointNow()).toEqual(you)
  })
})

describe('7, watching. VIEW to GO never refuses while watching someone or looking back along a chain', () => {
  /** VIEW's placing session, from MAIN's cards by the toggle. */
  async function inView(): Promise<unknown> {
    await overMain()
    await toggle()
    expect(pad.mode).toBe('view')
    expect(placeToggleWay()).toBe('go')
    return useShards.getState().pending
  }

  /** GO came, the very placement still lined up over MAIN, and nothing in the way of the next crossing. */
  function landedInGo(p: unknown): void {
    expect(pad.mode).toBe('terrain')
    expect(useTerrain.getState().active).toBe(true)
    expect(useShards.getState().pending).toBe(p)
    expect(mainPlacing()).toBe(true)
    expect(useCyberspace.getState().spectate).toBeNull()
    expect(useCyberspace.getState().exploreIndex).toBeNull()
    expect(placeToggleWay()).toBe('view')
  }

  it('a spectate begun during the session: the toggle ends it and lands in GO, the placement kept', async () => {
    const p = await inView()
    useCyberspace.setState({ spectate: { pubkey: 'f'.repeat(64), returnView: useCyberspace.getState().view } as never })
    expect(placeToggleWay()).toBe('go')
    await toggle()
    landedInGo(p)
  })

  it('looking back along the chain ends VIEW\'s session on its own (useBuilder: the view no longer stands), so the toggle is off, never a refusal', async () => {
    await inView()
    useCyberspace.setState({ exploreIndex: 0 })
    await settle()
    // No session for the toggle to take across: history is never met by a crossing (toGo still comes back to the head
    // first, endSpectate clearing exploreIndex with the spectate, should the two ever stand together).
    expect(useBuilder.getState().active).toBe(false)
    expect(placeToggleWay()).toBeNull()
    await toggle()
    expect(pad.mode).toBe('view')
  })

  it('on a ride (transit), which cannot be ended: the toggle is off, and a press leaves the session as it is', async () => {
    const p = await inView()
    useCyberspace.setState({ transit: {} as never })
    expect(placeToggleWay()).toBeNull()
    await toggle()
    expect(pad.mode).toBe('view')
    expect(useBuilder.getState().active).toBe(true)
    expect(useHotbarReturn.getState().on).toBe(true)
    expect(useShards.getState().pending).toBe(p)
    useCyberspace.setState({ transit: null })
    expect(placeToggleWay()).toBe('go')
  })
})

describe('5. VIEW and back works for anything lined up over MAIN (owner, 2026-12-17: "I should be able to switch to VIEW and back - why is it disabled?")', () => {
  /** What the cards hold, beyond the point: the turn, the size, the height (FOUND BY) and its AUTO, the look. */
  const settings = (): unknown => { const s = useShards.getState(); return { unit: s.deployUnit, turn: s.deployTurn, height: s.deployHeight, auto: s.deployHeightAuto } }

  it('a chest from the bag\'s MAKE (HIDE CHEST): VIEW and back keep the same chest, point, turn and FOUND BY', async () => {
    // As the bag's CHEST tile lines it up over MAIN (hud/BagMake.tsx lineUp: aimed first, then the chest).
    beginMainPlacing()
    useShards.getState().startPlaceChest(null)
    await settle()
    const p = useShards.getState().pending
    expect(p?.type).toBe('chest')
    expect(mainPlacing()).toBe(true)
    // Never greyed out: the toggle takes it across.
    expect(placeToggleWay()).toBe('view')
    stepBuildCursor({ axis: 'x', dir: 1 })
    const sh = useShards.getState()
    sh.turnDeploy(0)
    useShards.setState({ deployHeightAuto: false })
    sh.setDeployHeight(6)
    const point = placedPointNow()
    const before = settings()

    await toggle()
    expect(pad.mode).toBe('view')
    expect(useBuilder.getState().active).toBe(true)
    expect(useShards.getState().pending).toBe(p)
    expect(placedPointNow()).toEqual(point)
    expect(settings()).toEqual(before)
    // The lantern in hand never takes the chest's place.
    expect(useShards.getState().pending?.type).toBe('chest')

    expect(placeToggleWay()).toBe('go')
    await toggle()
    expect(pad.mode).toBe('terrain')
    expect(mainPlacing()).toBe(true)
    expect(useShards.getState().pending).toBe(p)
    expect(useCyberspace.getState().placeAim).toEqual(point)
    expect(settings()).toEqual(before)
    expect(placeToggleWay()).toBe('view')
  })

  it('a letter lined up from ITEMS over MAIN crosses too, and CANCEL in VIEW ends it with nothing left lined up', async () => {
    beginMainPlacing()
    useShards.setState({ pending: { type: 'message', text: 'hello', name: 'Letter' } as never })
    await settle()
    const p = useShards.getState().pending
    expect(placeToggleWay()).toBe('view')
    await toggle()
    expect(pad.mode).toBe('view')
    expect(useShards.getState().pending).toBe(p)
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(useShards.getState().pending).toBeNull()
  })
})

describe('5, a door. Sealed in VIEW after the toggle, what is placed next still goes into its room (review of #1314)', () => {
  it('HIDE DOOR from MAKE over MAIN, VIEW, PLACE DOOR: deployInto is kept and the session stays for the next thing', async () => {
    beginMainPlacing()
    useShards.getState().startPlaceDoor()
    await settle()
    expect(placeToggleWay()).toBe('view')
    await toggle()
    expect(pad.mode).toBe('view')
    expect(useBuilder.getState().active).toBe(true)
    // The door seals, as the deploy leaves it: nothing lined up, done, the door the last of yours (useBuilder sets
    // deployInto to its height from this change).
    const mine = useShards.getState().mine
    useShards.setState({ deployStatus: 'working' })
    useShards.setState({ pending: null, deployStatus: 'done', mine: [...mine, { chest: { door: 4 } } as never] })
    await settle()
    expect(useShards.getState().deployInto, 'the next placement goes into the door\'s room').toBe(4)
    expect(useBuilder.getState().active, 'the session stays, as a door sealed in VIEW keeps it').toBe(true)
    expect(useHotbarReturn.getState().on, 'its way home kept').toBe(true)
    // The session ended (the bag closed, EXIT): the room lets go, and the way home runs, VIEW staying.
    useBuilder.getState().exit()
    await settle()
    expect(useShards.getState().deployInto).toBeNull()
    expect(useHotbarReturn.getState().on).toBe(false)
    expect(pad.mode).toBe('view')
    useShards.setState({ mine })
  })
})
