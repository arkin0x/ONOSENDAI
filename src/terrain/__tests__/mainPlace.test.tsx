/**
 * mainPlace.test.tsx - placing in MAIN, where you look (store/mainPlace.ts; owner, 2026-12-05: "view mode is for
 * VIEWING"): PLACE with a typed slot (a shard, an item, a seed, a blueprint) opens its cards over MAIN, aimed at the
 * crosshair's spot, with no VIEW and no BUILD session; the build cursor reads that aim; CANCEL leaves MAIN as it was;
 * with the cards up PLACE presses their main button and a right click does nothing; a seed's composer is aimed the
 * same way; a block slot (the Quarry Charges too) still places as ever; a placement lined up from anywhere in MAIN
 * opens over MAIN too, and leaving MAIN with the cards up hands it to VIEW. The PLACE button is never dimmed and
 * the line over the cross says nothing about VIEW.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The held Compiler and a held shard (v2 #1139) are WebGL canvases of their own; TerrainView is mounted here for its buttons.
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
vi.mock('../../terrain/HeldShard', () => ({ HeldShard: () => null }))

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

// The pad's mode switches are the app's whole mode machine: here only what placing asks of them is watched.
const pad = vi.hoisted(() => ({ mode: 'terrain' as string, entered: 0, views: 0 }))
vi.mock('../../store/padMode', async (orig) => {
  const real = await orig<typeof import('../../store/padMode')>()
  return {
    ...real,
    currentPadMode: () => pad.mode,
    switchMode: (to: string) => { pad.mode = to },
    enterTerrainMode: () => { pad.entered++; pad.mode = 'terrain'; return true },
  }
})
// The mouse capture, watched: whether it is held, and how often it was taken back.
const lock = vi.hoisted(() => ({ locked: false, back: 0 }))
vi.mock('../../hooks/useMouseLock', async (orig) => ({
  ...(await orig<typeof import('../../hooks/useMouseLock')>()),
  mouseLocked: () => lock.locked,
  freeMouse: () => { lock.locked = false },
  recapture: () => { lock.back++; lock.locked = true; return true },
  recaptureSoon: () => false,
}))
// Past the tour: every placement opens the cards (store/placeSession.ts buildRetired).
vi.mock('../../store/modeOrder', async (orig) => ({ ...(await orig<typeof import('../../store/modeOrder')>()), customModesApply: () => true }))
// VIEW opened for a placement handed over from MAIN: counted, not opened.
vi.mock('../../store/viewToggle', async (orig) => ({ ...(await orig<typeof import('../../store/viewToggle')>()), openViewAt: () => { pad.views++; pad.mode = 'view' } }))

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { QUARRY_ID, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { withHeld, type HeldEntry } from '../../lib/terrain/hotbarSlots'
import { TOO_CLOSE, mainCell, terrainCursor } from '../../lib/terrain/terrainCursor'
import { buildCursorOf } from '../../lib/buildCursor'
import { linedUpFromHand, linedUpHeld, placeHeldFromMain } from '../../store/hotbarPlace'
import { beginMainPlacing, followCross, mainPlacing } from '../../store/mainPlace'
import { placeToggleWay } from '../../store/placeToggle'
import { setTouring } from '../../store/tourBuilds'
import { aimHeld, canStepCursor, canStepDir, stepBuildCursor } from '../../store/cursorStep'
import { walkFacing } from '../../lib/walkEye'
import { solid } from '../../lib/terrain/blocks'
import type { Position } from '../../lib/space'
import '../../store/placeSession'
import { useWorkshop } from '../../store/useWorkshop'
import { putBackSelect, useShards } from '../../store/useShards'
import { useBuilder } from '../../store/useBuilder'
import { useStash } from '../../hud/stash'
import { useCyberspace } from '../../store/useCyberspace'
import { TerrainView } from '../TerrainView'
import { LINE_CLEAR, planLine, type LineSpot } from '../HudLine'

const shardEntry: HeldEntry = { kind: 'shard', id: 'lantern-1', name: 'Lantern' }
const seedEntry: HeldEntry = { kind: 'seed', id: 'winter star' }
const origin = { x: 1000n, y: 2000n, z: 3000n }

function bar(hotbar: number[], extra: Partial<Inventory> = {}): Inventory {
  return { ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3 }, ...extra }
}

beforeEach(() => {
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin } } as unknown as TerrainSession)
  useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 } as never] })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 1), message: null })
  // The cross on a block's top face: the cell above it is where a block, or anything placed, goes.
  terrainCursor.hit = { cell: [1, 2, 3], normal: [0, 1, 0], distance: 2 }
  terrainCursor.air = null
  terrainCursor.ahead = [0, 0, 3]
  pad.mode = 'terrain'
  lock.locked = false
  lock.back = 0
  pad.entered = 0
  pad.views = 0
})
afterEach(() => {
  useShards.getState().cancelDeploy()
  useBuilder.setState({ active: false, via: null, leftAvatar: false, scrub: null })
  useStash.getState().close()
  useCyberspace.setState({ placeAim: null })
  setTerrainSession(null)
  terrainCursor.hit = null
  terrainCursor.ahead = null
})

describe('PLACE in MAIN with a typed slot', () => {
  it('opens its cards over MAIN at the crosshair: no VIEW, no BUILD, and the build cursor is the look target', async () => {
    const walker = { ...useCyberspace.getState().cursor }
    expect(placeHeldFromMain()).toBe(true)
    await settled()
    const p = useShards.getState().pending
    expect(p && p.type === 'shard' ? p.shardId : null).toBe('lantern-1')
    expect(pad.mode).toBe('terrain')
    expect(pad.views).toBe(0)
    expect(useBuilder.getState().active).toBe(false)
    expect(useTerrain.getState().message).toBeNull()
    const aim = { x: 1001n, y: 2003n, z: 3003n }
    expect(useCyberspace.getState().placeAim).toEqual(aim)
    expect(buildCursorOf(useCyberspace.getState()).position).toEqual(aim)
    // The walker, which the camera rides, never moves for it.
    expect(useCyberspace.getState().cursor).toEqual(walker)
  })

  it('looking at nothing, it lands as far along the look as the ghost would stand', () => {
    terrainCursor.hit = null
    placeHeldFromMain()
    expect(useCyberspace.getState().placeAim).toEqual({ x: 1000n, y: 2000n, z: 3003n })
  })

  it('CANCEL closes the cards and MAIN is as it was', async () => {
    placeHeldFromMain()
    useShards.getState().cancelDeploy(true)
    await settled()
    expect(useShards.getState().pending).toBeNull()
    expect(mainPlacing()).toBe(false)
    expect(pad.mode).toBe('terrain')
    expect(pad.entered).toBe(0)
    expect(pad.views).toBe(0)
    expect(useTerrain.getState().message).toBeNull()
  })

  it('after a placement the same thing is lined up again (AGAIN, as in VIEW): the cards and the aim stay; DONE ends it', async () => {
    placeHeldFromMain()
    const lined = useShards.getState().pending!
    // What a hide that went out does (useShards deploy): the same thing lined up again, with what was placed.
    const again = { ...lined }
    useShards.setState({ pending: again, deployStatus: 'done', placedLast: { pending: again, settings: {}, step: 0, spot: 'x', count: 1 } as never })
    await settled()
    expect(mainPlacing()).toBe(true)
    expect(useCyberspace.getState().placeAim).not.toBeNull()
    useShards.getState().cancelDeploy(false)
    await settled()
    expect(mainPlacing()).toBe(false)
    expect(pad.mode).toBe('terrain')
    expect(pad.views).toBe(0)
  })

  it('with the cards up, PLACE presses their main button and a right click at a point does nothing', () => {
    placeHeldFromMain()
    const lined = useShards.getState().pending
    const click = vi.fn()
    vi.stubGlobal('document', { querySelector: (q: string) => (q === '.deploybar__deploy' ? { disabled: false, click } : null) })
    try {
      expect(placeHeldFromMain(true)).toBe(true)
      expect(click).not.toHaveBeenCalled()
      expect(placeHeldFromMain()).toBe(true)
      expect(click).toHaveBeenCalledTimes(1)
      // Nothing new lined up over it, and no refusal said.
      expect(useShards.getState().pending).toBe(lined)
      expect(useTerrain.getState().message).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a seed opens SEED aimed at the crosshair; its ✕ leaves MAIN as it was', async () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), seedEntry, 1) })
    placeHeldFromMain()
    expect(useStash.getState().seed).toBe(true)
    expect(useCyberspace.getState().placeAim).toEqual({ x: 1001n, y: 2003n, z: 3003n })
    useStash.getState().close()
    await settled()
    expect(mainPlacing()).toBe(false)
    expect(pad.mode).toBe('terrain')
  })

  it('a shard gone from the workshop says so, and nothing is aimed or lined up', () => {
    useTerrain.setState({ inventory: withHeld(bar([5]), { kind: 'shard', id: 'gone' }, 1) })
    expect(placeHeldFromMain()).toBe(true)
    expect(useTerrain.getState().message).toBe('That shard is no longer in your workshop.')
    expect(mainPlacing()).toBe(false)
    expect(useShards.getState().pending).toBeNull()
  })

  it('a block slot and the Quarry Charges are not the hotbar\'s to place: they place as ever', () => {
    useTerrain.setState({ inventory: bar([5]) })
    expect(placeHeldFromMain()).toBe(false)
    useTerrain.setState({ inventory: bar([QUARRY_ID], { charges: 2 }) })
    expect(placeHeldFromMain()).toBe(false)
    expect(mainPlacing()).toBe(false)
  })
})

describe('never inside you, a wall or the ground (review of #1135)', () => {
  const you: Array<readonly [number, number, number]> = [[0, 0, 0], [0, 1, 0]]

  it('at a wall: the cell on the face it looks at, never a step past the block', () => {
    // Looking along +z at a wall block two cells ahead: the cell on its near face.
    expect(mainCell({ hit: { cell: [0, 1, 2], normal: [0, 0, -1], distance: 2 }, air: null, ahead: [0, 1, 5] }, you)).toEqual({ cell: [0, 1, 1] })
    // At arm's length, the face's cell is the one your head takes: refused, never pushed on into the wall.
    expect(mainCell({ hit: { cell: [0, 1, 1], normal: [0, 0, -1], distance: 1 }, air: null, ahead: [0, 1, 5] }, you)).toEqual({ refused: TOO_CLOSE })
  })

  it('at your feet: the ground\'s top face is the cell you stand in, so it says Too close', () => {
    expect(mainCell({ hit: { cell: [0, -1, 0], normal: [0, 1, 0], distance: 1.6 }, air: null, ahead: [0, -3, 0] }, you)).toEqual({ refused: TOO_CLOSE })
  })

  it('at the sky: as far along the look as the ghost would stand; at nothing at all, nothing', () => {
    expect(mainCell({ hit: null, air: null, ahead: [0, 4, 3] }, you)).toEqual({ cell: [0, 4, 3] })
    expect(mainCell({ hit: null, air: { cell: [2, 1, 0], eye: null }, ahead: [0, 4, 3] }, you)).toEqual({ cell: [2, 1, 0] })
    expect(mainCell({ hit: null, air: null, ahead: null }, you)).toBeNull()
  })

  it('PLACE looking down at your feet says Too close, and nothing is aimed or lined up', () => {
    const cs = useCyberspace.getState()
    const was = { cursor: cs.cursor, position: cs.position, walking: cs.walking }
    // You stand in the cell over the block the cross looks at.
    const feet = { x: 1001n, y: 2003n, z: 3003n }
    useCyberspace.setState({ cursor: { ...feet }, position: { ...feet }, walking: true })
    try {
      expect(placeHeldFromMain()).toBe(true)
      expect(useTerrain.getState().message).toBe(TOO_CLOSE)
      expect(mainPlacing()).toBe(false)
      expect(useShards.getState().pending).toBeNull()
      // A placement lined up from elsewhere (the workshop's PLACE IT) is refused the same way.
      useShards.getState().startDeployShard('lantern-1')
      expect(useShards.getState().pending).toBeNull()
      expect(mainPlacing()).toBe(false)
    } finally {
      useCyberspace.setState(was)
    }
  })
})

describe('a portal\'s SELECT over MAIN (review of #1135)', () => {
  it('puts back the aim, never the walker: you stay where you walked to', () => {
    const cs = useCyberspace.getState()
    const walker = { x: 1005n, y: 2001n, z: 3009n }
    const was = { cursor: cs.cursor }
    useCyberspace.setState({ cursor: { ...walker }, placeAim: { x: 1001n, y: 2003n, z: 3003n } })
    try {
      const held = { at: { x: 1001n, y: 2003n, z: 3003n }, plane: cs.plane, cursor: { x: 1001n, y: 2003n, z: 3003n }, buildStep: null, height: 0, heightAuto: true }
      expect(putBackSelect(held as never)).toBe(true)
      expect(useCyberspace.getState().cursor).toEqual(walker)
      expect(useCyberspace.getState().placeAim).toEqual(held.cursor)
    } finally {
      useCyberspace.setState({ cursor: was.cursor, placeAim: null })
    }
  })
})

describe('another slot picked with the cards up over MAIN (review of #1135)', () => {
  it('a typed thing comes up in place of the old one; a block slot closes the cards', async () => {
    useWorkshop.setState({ shards: [...useWorkshop.getState().shards, { ...useWorkshop.getState().shards[0]!, id: 'lamp-2', name: 'Lamp' }] })
    useTerrain.setState({ inventory: withHeld(withHeld(bar([5]), shardEntry, 1), { kind: 'shard', id: 'lamp-2', name: 'Lamp' }, 2) })
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 1 } })
    placeHeldFromMain()
    const p1 = useShards.getState().pending
    expect(p1 && p1.type === 'shard' ? p1.shardId : null).toBe('lantern-1')
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 2 } })
    await settled()
    const p2 = useShards.getState().pending
    expect(p2 && p2.type === 'shard' ? p2.shardId : null).toBe('lamp-2')
    expect(mainPlacing()).toBe(true)
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 0 } })
    await settled()
    expect(useShards.getState().pending).toBeNull()
    expect(mainPlacing()).toBe(false)
  })

  it('EQUIP from the BAG into the chosen slot swaps too: the new thing comes up, never the old one', async () => {
    useWorkshop.setState({ shards: [...useWorkshop.getState().shards, { ...useWorkshop.getState().shards[0]!, id: 'lamp-2', name: 'Lamp' }] })
    placeHeldFromMain()
    const p1 = useShards.getState().pending
    expect(p1 && p1.type === 'shard' ? p1.shardId : null).toBe('lantern-1')
    // The BAG's EQUIP puts the Lamp into slot 2, the one in hand: the slot number never changes.
    useTerrain.setState({ inventory: withHeld(useTerrain.getState().inventory, { kind: 'shard', id: 'lamp-2', name: 'Lamp' }, 1) })
    await settled()
    expect(useTerrain.getState().inventory.slot).toBe(1)
    const p2 = useShards.getState().pending
    expect(p2 && p2.type === 'shard' ? p2.shardId : null).toBe('lamp-2')
    expect(mainPlacing()).toBe(true)
  })

  it('the same thing moved to another slot changes nothing: the cards stay as they are', async () => {
    placeHeldFromMain()
    const p1 = useShards.getState().pending
    const inv = useTerrain.getState().inventory
    const held = [...(inv.held ?? [])]
    held[3] = held[1] ?? null
    held[1] = null
    useTerrain.setState({ inventory: { ...inv, held, slot: 3 } })
    await settled()
    expect(useShards.getState().pending).toBe(p1)
  })

  it('a mouse captured before the cards stays free across a swap and is taken back when the last cards close', async () => {
    useWorkshop.setState({ shards: [...useWorkshop.getState().shards, { ...useWorkshop.getState().shards[0]!, id: 'lamp-2', name: 'Lamp' }] })
    useTerrain.setState({ inventory: withHeld(useTerrain.getState().inventory, { kind: 'shard', id: 'lamp-2', name: 'Lamp' }, 2) })
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 1 } })
    lock.locked = true
    placeHeldFromMain()
    expect(lock.locked).toBe(false)
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 2 } })
    await settled()
    expect(useShards.getState().pending?.type).toBe('shard')
    // Not taken back between the two.
    expect(lock.back).toBe(0)
    expect(lock.locked).toBe(false)
    useShards.getState().cancelDeploy(true)
    await settled()
    expect(lock.back).toBe(1)
    expect(lock.locked).toBe(true)
  })

  it('swapped for a block, the cards close and the mouse is taken back at once', async () => {
    lock.locked = true
    placeHeldFromMain()
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 0 } })
    await settled()
    expect(mainPlacing()).toBe(false)
    expect(lock.back).toBe(1)
  })
})

describe('any placement lined up in MAIN', () => {
  it('opens over MAIN at the crosshair, not in VIEW (the workshop\'s PLACE IT, PLACE from ITEMS)', async () => {
    useShards.getState().startDeployShard('lantern-1')
    await settled()
    expect(pad.views).toBe(0)
    expect(useBuilder.getState().active).toBe(false)
    expect(useCyberspace.getState().placeAim).toEqual({ x: 1001n, y: 2003n, z: 3003n })
  })

  it('MAIN left with the cards up: the aim goes, and what is lined up goes on in VIEW', async () => {
    useTerrain.setState({ active: true })
    placeHeldFromMain()
    pad.mode = 'hop'
    useTerrain.setState({ active: false })
    await settled()
    expect(mainPlacing()).toBe(false)
    expect(useShards.getState().pending?.type).toBe('shard')
    expect(useBuilder.getState().active).toBe(true)
  })
})

describe('where Too close to you shows (review of #1135)', () => {
  it('on the one line above the hotbar (terrain/HudLine.tsx), never the old line by the reticle', async () => {
    const cs = useCyberspace.getState()
    const was = { cursor: cs.cursor, position: cs.position, walking: cs.walking }
    const feet = { x: 1001n, y: 2003n, z: 3003n }
    useCyberspace.setState({ cursor: { ...feet }, position: { ...feet }, walking: true })
    useTerrain.setState({ active: true, loading: false, sheet: false })
    const m = await mount(createElement(TerrainView))
    try {
      placeHeldFromMain()
      await settled()
      expect(useTerrain.getState().message).toBe('Too close to you')
      expect(TOO_CLOSE).toBe('Too close to you')
      const said = m.all().filter((h) => textOf(h) === TOO_CLOSE && h.type === 'span' && !String(h.props.className).includes('hudline__probe'))
      expect(said).toHaveLength(1)
      expect(String(said[0]!.props.className)).toContain('hudline__text')
      expect(m.all().some((h) => String(h.props.className ?? '').includes('terrain-message'))).toBe(false)
      // The line stands over the hotbar: a hotbar 99px up on a 915px phone puts it 8px over that, its top edge well
      // under the cut (hudLineLayout.test.tsx measures it over the real controls).
      const spot = planLine({ vw: 412, vh: 915 }, { left: 0, top: 816, right: 412, bottom: 915 }, [], null, [], [], { nat: 120, oneLine: 28, lh: 16, pad: 28 }) as LineSpot
      expect(spot.top + 28).toBe(816 - 8)
      expect(spot.top).toBeGreaterThanOrEqual(915 / 2 + LINE_CLEAR)
    } finally {
      await m.unmount()
      useTerrain.setState({ active: false })
      useCyberspace.setState(was)
    }
  })
})

describe('MAIN\'s PLACE button and the line over the cross', () => {
  const place = (m: Mounted): Host | undefined => m.all().find((h) => String(h.props.className ?? '').includes('terrain-act--place'))
  it('a typed slot in hand: PLACE is lit as for a block, and nothing says to go to VIEW', async () => {
    useCyberspace.setState({ walking: true })
    useTerrain.setState({ active: true, loading: false, sheet: false })
    const m = await mount(createElement(TerrainView))
    try {
      expect(String(place(m)!.props.className)).not.toContain('is-dim')
      expect(m.all().some((h) => /IN VIEW/.test(String(h.props.children ?? '')))).toBe(false)
      expect(m.all().some((h) => String(h.props.className ?? '').includes('--hint'))).toBe(false)
    } finally {
      await m.unmount()
      useTerrain.setState({ active: false })
      useCyberspace.setState({ walking: false })
    }
  })
})

describe('the MOVE card\'s arrows over MAIN (review of #1149)', () => {
  // A block, somewhere in the field: the first id that is solid.
  const STONE = Array.from({ length: 200 }, (_, i) => i + 1).find((id) => solid(id))!
  const at = (c: [number, number, number]): Position => ({ x: origin.x + BigInt(c[0]), y: origin.y + BigInt(c[1]), z: origin.z + BigInt(c[2]) })
  let blocks: Set<string>
  let you: Position

  beforeEach(() => {
    blocks = new Set()
    const cs = useCyberspace.getState()
    setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin, blockCs: (x: number, y: number, z: number) => (blocks.has(`${x},${y},${z}`) ? STONE : 0) } } as unknown as TerrainSession)
    // You stand two cells short of where the cross aims (the cell over the block it looks at: [1, 3, 3]).
    you = at([1, 3, 1])
    terrainCursor.eye = null
    useCyberspace.setState({ walking: false, position: you, cursor: { ...you } })
  })
  afterEach(() => { terrainCursor.eye = null })

  it('never into you: the step toward you stops a cell short of your own, the aim stays, and its arrow is dimmed', () => {
    placeHeldFromMain()
    expect(useCyberspace.getState().placeAim).toEqual(at([1, 3, 3]))
    expect(canStepDir({ axis: 'z', dir: -1 })).toBe(true)
    stepBuildCursor({ axis: 'z', dir: -1 })
    expect(useCyberspace.getState().placeAim).toEqual(at([1, 3, 2]))
    // The next is your own cell: refused, nothing moves, nothing is said.
    stepBuildCursor({ axis: 'z', dir: -1 })
    expect(useCyberspace.getState().placeAim).toEqual(at([1, 3, 2]))
    expect(canStepDir({ axis: 'z', dir: -1 })).toBe(false)
    expect(useTerrain.getState().message).toBeNull()
    // Every other way is open.
    for (const d of [{ axis: 'x', dir: 1 }, { axis: 'x', dir: -1 }, { axis: 'y', dir: 1 }, { axis: 'z', dir: 1 }] as const) expect(canStepDir(d), `${d.axis}${d.dir}`).toBe(true)
  })

  it('never into a solid block: that arrow moves nothing and is dimmed', () => {
    blocks.add('2,3,3')
    placeHeldFromMain()
    expect(canStepDir({ axis: 'x', dir: 1 })).toBe(false)
    stepBuildCursor({ axis: 'x', dir: 1 })
    expect(useCyberspace.getState().placeAim).toEqual(at([1, 3, 3]))
    // A refused step does not hold the aim: it still follows the cross.
    expect(aimHeld()).toBe(false)
    // The block it looks at, under the aim, is solid too.
    blocks.add('1,2,3')
    expect(canStepDir({ axis: 'y', dir: -1 })).toBe(false)
    // One of the six named arrows, as the card asks it: some arrow is now dimmed, and not all of them.
    const dim = (['away', 'up', 'toward', 'left', 'down', 'right'] as const).filter((m) => !canStepCursor(m))
    expect(dim.length).toBeGreaterThan(0)
    expect(dim.length).toBeLessThan(6)
    stepBuildCursor({ axis: 'x', dir: -1 })
    expect(useCyberspace.getState().placeAim).toEqual(at([0, 3, 3]))
  })

  it('a step sets the aim off the cross, in your level frame: it follows the look at that offset and never snaps back (owner, 2026-12-09)', () => {
    placeHeldFromMain()
    const start = at([1, 3, 3])
    stepBuildCursor({ axis: 'x', dir: 1 })
    expect(aimHeld()).toBe(true)
    // The cross where it was: the stepped aim stays, however long.
    followCross(start)
    expect(useCyberspace.getState().placeAim).toEqual(at([2, 3, 3]))
    // The cross on another cell: the aim follows it, the same step off.
    followCross(at([4, 3, 6]))
    expect(useCyberspace.getState().placeAim).toEqual(at([5, 3, 6]))
    expect(aimHeld()).toBe(true)
    // A cell the offset would put inside a block: pulled back toward the cross, never left behind where you looked before.
    blocks.add('6,3,8')
    followCross(at([5, 3, 8]))
    expect(useCyberspace.getState().placeAim).toEqual(at([5, 3, 8]))
    // Turned round, the offset turns with you: the same arrow's way on the new axes.
    const cs = useCyberspace.getState()
    const axes = cs.screenAxes ?? cs.axes()
    useCyberspace.setState({ screenAxes: { ...axes, right: { axis: axes.right.axis, dir: (-axes.right.dir) as 1 | -1 } } })
    followCross(at([4, 3, 6]))
    const turned = useCyberspace.getState().placeAim!
    useCyberspace.setState({ screenAxes: axes })
    expect(turned).not.toEqual(at([5, 3, 6]))
    // The cards closing let it go.
    useShards.getState().cancelDeploy()
    expect(aimHeld()).toBe(false)
  })

  it('in WALK the offset turns with your heading, level, and a press after a pull back starts from the aim shown (review)', () => {
    const was = { valid: walkFacing.valid, forward: { ...walkFacing.forward }, right: { ...walkFacing.right } }
    try {
      // As WALK reads cyberspace: facing +z, right +x, up +y (gravity down y).
      Object.assign(walkFacing, { valid: true, forward: { x: 0, y: 0, z: 1 }, right: { x: 1, y: 0, z: 0 } })
      placeHeldFromMain()
      followCross(at([4, 3, 4]))
      stepBuildCursor({ axis: 'z', dir: 1 })
      stepBuildCursor({ axis: 'z', dir: 1 })
      expect(useCyberspace.getState().placeAim).toEqual(at([4, 3, 6]))
      // A quarter turn to the right: facing +x, right -z. Two farther is now two along +x.
      Object.assign(walkFacing, { forward: { x: 1, y: 0, z: 0 }, right: { x: 0, y: 0, z: -1 } })
      followCross(at([4, 3, 4]))
      expect(useCyberspace.getState().placeAim).toEqual(at([6, 3, 4]))
      // Looking down (pitched): still level, never into the floor.
      Object.assign(walkFacing, { forward: { x: 0.6, y: -0.8, z: 0 } })
      followCross(at([4, 3, 4]))
      expect(useCyberspace.getState().placeAim).toEqual(at([6, 3, 4]))
      // Straight down: the heading is gone but the right holds, so no jump.
      Object.assign(walkFacing, { forward: { x: 0, y: -1, z: 0 } })
      followCross(at([4, 3, 4]))
      expect(useCyberspace.getState().placeAim).toEqual(at([6, 3, 4]))
      // A block pulls the aim back to 5; one more farther goes on from there, to 6, not to a hidden 3 still in the block.
      Object.assign(walkFacing, { forward: { x: 1, y: 0, z: 0 } })
      blocks.add('6,3,4')
      followCross(at([4, 3, 4]))
      expect(useCyberspace.getState().placeAim).toEqual(at([5, 3, 4]))
      blocks.delete('6,3,4')
      stepBuildCursor({ axis: 'x', dir: 1 })
      followCross(at([4, 3, 4]))
      expect(useCyberspace.getState().placeAim).toEqual(at([6, 3, 4]))
    } finally {
      Object.assign(walkFacing, was)
    }
  })

  it('the GO/VIEW toggle crosses the hand\'s placement, AGAIN\'s copy of it, and anything else lined up over MAIN (owner, 2026-12-17)', async () => {
    placeHeldFromMain()
    expect(placeToggleWay()).toBe('view')
    // The tour builds nothing: the toggle is off while it runs.
    setTouring(true)
    try { expect(placeToggleWay()).toBeNull() } finally { setTouring(false) }
    expect(placeToggleWay()).toBe('view')
    // AGAIN: the copy crosses too.
    const again = { ...useShards.getState().pending! }
    useShards.setState({ pending: again, deployStatus: 'done', placedLast: { pending: again, settings: {}, step: 0, spot: 'x', count: 1 } as never })
    await settled()
    expect(placeToggleWay()).toBe('view')
    // Something lined up from elsewhere over MAIN, the same shard still in hand: it crosses as well (never greyed out).
    useShards.getState().cancelDeploy()
    await settled()
    beginMainPlacing()
    useShards.getState().startDeployShard('another-shard')
    expect(mainPlacing()).toBe(true)
    expect(placeToggleWay()).toBe('view')
    // ...but it is not the hand's: the same shard chosen again in the hotbar is no reason to keep it (stillLinedUp).
    expect(linedUpHeld()).toBe(false)
    // While it is being sent: off.
    useShards.setState({ deployStatus: 'working' })
    expect(placeToggleWay()).toBeNull()
    useShards.setState({ deployStatus: 'idle' })
    // Another shard put straight over the hand's AGAIN copy, with no cancel between (FEED's PLACE A COPY, the
    // workshop's PLACE): the hand's mark does not carry to it (review of the layout PR), so stillLinedUp lets it go.
    useShards.getState().cancelDeploy()
    await settled()
    placeHeldFromMain()
    const copy = { ...useShards.getState().pending! }
    useShards.setState({ pending: copy, deployStatus: 'done', placedLast: { pending: copy, settings: {}, step: 0, spot: 'x', count: 1 } as never })
    await settled()
    expect(linedUpFromHand(shardEntry), 'AGAIN\'s copy is still the hand\'s').toBe(true)
    useShards.getState().startDeployShard('from-the-feed')
    expect(linedUpFromHand(shardEntry)).toBe(false)
    expect(linedUpHeld()).toBe(false)
    useShards.setState({ deployStatus: 'idle' })
  })

  it('AGAIN keeps the offset: the next copy goes the same distance off the cross', async () => {
    placeHeldFromMain()
    stepBuildCursor({ axis: 'x', dir: 1 })
    expect(aimHeld()).toBe(true)
    const again = { ...useShards.getState().pending! }
    useShards.setState({ pending: again, deployStatus: 'done', placedLast: { pending: again, settings: {}, step: 0, spot: 'x', count: 1 } as never })
    await settled()
    expect(mainPlacing()).toBe(true)
    expect(aimHeld()).toBe(true)
  })

  it('another thing in hand lets the held aim go', async () => {
    useWorkshop.setState({ shards: [...useWorkshop.getState().shards, { ...useWorkshop.getState().shards[0]!, id: 'lamp-2', name: 'Lamp' }] })
    useTerrain.setState({ inventory: withHeld(withHeld(bar([5]), shardEntry, 1), { kind: 'shard', id: 'lamp-2', name: 'Lamp' }, 2) })
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 1 } })
    placeHeldFromMain()
    stepBuildCursor({ axis: 'x', dir: 1 })
    expect(aimHeld()).toBe(true)
    useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot: 2 } })
    await settled()
    const p = useShards.getState().pending
    expect(p && p.type === 'shard' ? p.shardId : null).toBe('lamp-2')
    expect(aimHeld()).toBe(false)
    // An edit of what is lined up (its settings) is not another thing: a hold made now stays.
    stepBuildCursor({ axis: 'x', dir: 1 })
    useShards.setState({ pending: { ...useShards.getState().pending! } })
    expect(aimHeld()).toBe(true)
  })
})
