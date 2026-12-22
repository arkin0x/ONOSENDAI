/**
 * spriteClick.test.tsx - a mouse's click on a sprite opens its offer, in
 * MAIN, VIEW and GO, the mouse captured and free (owner, 2026-12-21: "i cant
 * click on sprites on desktop at all - cursor captured or not captured").
 *
 * The page as it runs: the scene's own layers (Sprites, TerrainLayer over a
 * real field of blocks) on R3F's click path with the scene's pointer events
 * (sceneEvents), and round it the window's listeners each mode has (the mouse
 * lock, TERRAIN's pointer, the offer's and the page's taps), with every event
 * going down through the window, to the scene, and back up.
 *
 * And what a click must never do for a sprite's sake: a mine, a launch, a
 * placement, a shard in front, a dot and a held press keep what is theirs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/terrain/blocksClient', () => ({ meshChunkAsync: () => new Promise(() => {}) }))
vi.mock('../../store/terrainShare', async (real) => ({ ...(await real<object>()), sceneDraws: () => {}, aimAt: () => 'ground' }))
// Sprites ask the relay for the time while they are mounted (lib/worldClock.ts): nothing leaves a test.
vi.mock('../../lib/worldClock', async (real) => ({ ...(await real<object>()), noteMoving: () => {} }))
// The lights straight into the frame: no buffer to draw into here.
vi.mock('../composerBudget', async (real) => ({ ...(await real<object>()), useComposerBufferType: () => 1009 }))

import { createElement, useRef, type RefObject } from 'react'
import { Vector2, Vector3, type Group, type InstancedBufferGeometry, type Mesh, type PerspectiveCamera } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Sprites } from '../Sprites'
import { TapTarget } from '../TapTarget'
import { TerrainLayer } from '../TerrainLayer'
import { guardClick, sceneEvents } from '../sceneEvents'
import { installCanvasTap } from '../../hooks/useCanvasTap'
import { claimMouseLock, mouseLocked, recaptureOnTap, resetMouseLockForTests } from '../../hooks/useMouseLock'
import { installSpriteOfferTaps, useSpriteOffer } from '../../hud/spriteOffer'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import type { ViewAxes } from '../../lib/space'
import { idx } from '../../lib/terrain/coords'
import { TerrainWorld } from '../../lib/terrain/world'
import { useCyberspace } from '../../store/useCyberspace'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { terrainInput } from '../../terrain/terrainInput'
import { useFollowView } from '../../store/followView'
import { terrainMouseLock, terrainPointer } from '../../terrain/TerrainView'

const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
const ORIGIN = { x: 0x1000000n, y: 0x2000000n, z: 0x3000000n, plane: 0 }
const ANCHOR = { x: ORIGIN.x + 16n, y: ORIGIN.y + 16n, z: ORIGIN.z + 16n, plane: 0 }
const SIZE = 800, MID = SIZE / 2

/** A slab of blocks across the view at render z -3.5 to -0.5, in reach; the camera stands at z 10. Behind the camera, open sky. */
function session(): TerrainSession {
  const world = new TerrainWorld(ORIGIN, AXES)
  const slot = world.slotAt(0, 0, 0, true)!
  const blocks = new Uint8Array(32 * 32 * 32)
  for (let x = 0; x < 32; x++) for (let y = 0; y < 32; y++) for (let z = 13; z <= 15; z++) blocks[idx(x, y, z)] = 1
  slot.blocks = blocks; slot.own = blocks; slot.surveyed = true
  const owner = useCyberspace.getState().identity.pubkey || 'local'
  return { owner, plane: 0, world, pending: new Map(), layers: new Map(), surveyedKeys: new Set(), unreadable: new Set(), building: new Set(), nextSeq: 0, db: null } as unknown as TerrainSession
}

type Listener = (e: unknown) => void
/** The window or the document: listeners on the way down (capture) and on the way back up. */
class Page {
  private list: Array<{ t: string; f: Listener; down: boolean }> = []
  addEventListener(t: string, f: Listener, o?: boolean | { capture?: boolean }): void { this.list.push({ t, f, down: o === true || (typeof o === 'object' && o.capture === true) }) }
  removeEventListener(t: string, f: Listener, o?: boolean | { capture?: boolean }): void { const down = o === true || (typeof o === 'object' && o.capture === true); this.list = this.list.filter((l) => !(l.t === t && l.f === f && l.down === down)) }
  fire(t: string, e: unknown, down?: boolean): void { for (const l of [...this.list]) if (l.t === t && (down === undefined || l.down === down)) l.f(e) }
}

const win = new Page()
let canvas: Record<string, unknown>
/** What the browser has yet to do about the lock: it answers after the press, never within it. */
let lock: (() => void) | null = null
const doc = Object.assign(new Page(), {
  pointerLockElement: null as unknown, visibilityState: 'visible', activeElement: null, body: { appendChild: () => {} },
  exitPointerLock: () => { lock = () => { doc.pointerLockElement = null; doc.fire('pointerlockchange', {}) } },
  querySelector: (sel: string): unknown => (sel.includes('data-scene') ? canvas : null),
  querySelectorAll: (): unknown[] => [],
  createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {}, getContext: () => null }),
  documentElement: { setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false },
})

let clock = 1000
let r: R3fRoot
let events: ReturnType<typeof sceneEvents>
let stops: Array<() => void> = []
const mined = vi.fn(() => true)
const shardTap = vi.fn()
const pageTap = vi.fn()

/** The one sprite drawn: `lights` of them round `at` (render units), moving `v` a second. */
const flock = { at: [0, 0, 20] as [number, number, number], v: [0, 0, 0] as [number, number, number], since: 0, lights: 1, rho: 1 }
const spritesOf = new Map<number, unknown[]>()
function source(): unknown {
  const list = spritesOf.get(flock.lights) ?? [{ id: `s${flock.lights}`, idBytes: Uint8Array.from({ length: 33 }, (_, i) => (i * 37) & 255), lights: flock.lights, reachQ: 200, boidSeed: Uint8Array.from([1, 2, 3, 4]), side: 'blue', hardness: 7, hue: 128 }]
  spritesOf.set(flock.lights, list)
  const t = (clock - flock.since) / 1000
  const p = flock.at.map((x, i) => x + flock.v[i] * t)
  return { state: 'glide', block: 1, count: 1, sprites: list, centre: p.map((x) => x + 0.5), units: p.map((x) => (x + 1000) * 65536), rho: [flock.rho], cls: [4] }
}

const settle = (): void => { const f = lock; lock = null; f?.() }
const frames = async (n: number): Promise<void> => { for (let i = 0; i < n; i++) { clock += 16; await r.frame(); settle() } }
const camera = (): PerspectiveCamera => r.state().camera as PerspectiveCamera

/** Where each light drawn now stands: in the world, and on screen. */
function lights(): Array<{ at: Vector3; x: number; y: number }> {
  let g: InstancedBufferGeometry | null = null, mesh: Mesh | null = null
  r.state().scene.traverse((o) => { if (o.name === 'sprite-lights') { mesh = o as Mesh; g = (o as Mesh).geometry as InstancedBufferGeometry } })
  const head = g!.getAttribute('aHead').array
  camera().updateMatrixWorld()
  return Array.from({ length: g!.instanceCount }, (_, k) => {
    const at = new Vector3(head[k * 3], head[k * 3 + 1], head[k * 3 + 2]).applyMatrix4(mesh!.matrixWorld)
    const s = at.clone().project(camera())
    return { at, x: ((s.x + 1) / 2) * SIZE, y: ((1 - s.y) / 2) * SIZE }
  })
}

/** The view turned so that `at` stands `px`, `py` pixels from the middle of the screen. */
function look(at: Vector3, px = 0, py = 0): void {
  const c = camera()
  c.lookAt(at)
  const f = MID * c.projectionMatrix.elements[5]
  c.rotateY(Math.atan(px / f)); c.rotateX(Math.atan(py / f))
  c.updateMatrixWorld()
}

/** One event as the page gives it out: down through the window, to the scene, and back up. */
async function send(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'click', x: number, y: number, over: Record<string, unknown> = {}): Promise<void> {
  const e = { type, target: canvas, currentTarget: canvas, clientX: x, clientY: y, offsetX: x, offsetY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerdown' ? 1 : 0, movementX: 0, movementY: 0, timeStamp: clock, stopPropagation: () => {}, preventDefault: () => {}, ...over }
  if (type !== 'click') doc.fire(type, e, true)
  win.fire(type, e, true)
  const name = { pointerdown: 'onPointerDown', pointermove: 'onPointerMove', pointerup: 'onPointerUp', click: 'onClick' }[type]
  if (type !== 'pointermove') (events.handlers as unknown as Record<string, (e: unknown) => void>)[name](e)
  win.fire(type, e, false)
}

/** A click: pressed at (x, y), held `ms`, let go and clicked. */
async function click(x: number, y: number, ms = 80, over: Record<string, unknown> = {}): Promise<void> {
  await send('pointerdown', x, y, over)
  settle()
  await frames(Math.max(1, Math.round(ms / 16)))
  await send('pointerup', x, y, over)
  await send('click', x, y, over)
  await frames(2)
}

const offered = (): string | null => useSpriteOffer.getState().offer?.id ?? null

function Shard({ z }: { z: number }): JSX.Element {
  const drawn = useRef<Group>(null)
  return createElement('group', { position: [0, 0, z] },
    createElement('group', { ref: drawn }, createElement('mesh', null, createElement('boxGeometry', { args: [2, 2, 2] }), createElement('meshBasicMaterial'))),
    createElement(TapTarget, { measure: drawn as RefObject<Group>, onTap: shardTap }))
}

/** A made-up landscape: a floor 40 units wide, below and ahead. All of it is before the eye: a shard whose box holds the eye takes no clicks at all. */
function Floor(): JSX.Element {
  const drawn = useRef<Group>(null)
  return createElement('group', { position: [0, -6, 50] },
    createElement('group', { ref: drawn }, createElement('mesh', null, createElement('boxGeometry', { args: [40, 1, 30] }), createElement('meshBasicMaterial'))),
    createElement(TapTarget, { measure: drawn as RefObject<Group>, onTap: shardTap, yieldsToStops: true }))
}

type Mode = 'MAIN' | 'VIEW' | 'GO'
async function enter(mode: Mode, captured: boolean, ...more: JSX.Element[]): Promise<void> {
  useCyberspace.setState({ anchor: ANCHOR, position: ANCHOR, cursor: ANCHOR, scaleExp: 0, plane: 0, anchorPlane: 0, headPlane: 0, walking: mode !== 'VIEW', placeAim: null } as never)
  commitAnchor(ANCHOR); commitScale(0)
  setTerrainSession(session())
  useTerrain.setState({ active: mode === 'MAIN', sheet: false, mine: mined as never })
  r = await r3fRoot({ width: SIZE, height: SIZE })
  await r.render(createElement('group'))
  canvas = r.state().gl.domElement as never
  Object.assign(canvas, {
    tagName: 'CANVAS', dataset: { scene: 'main' }, closest: () => null, ownerDocument: doc, setPointerCapture: () => {}, releasePointerCapture: () => {}, hasPointerCapture: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: SIZE, height: SIZE }),
    requestPointerLock: () => { lock = () => { doc.pointerLockElement = canvas; doc.fire('pointerlockchange', {}) } },
  })
  Object.assign(r.state().gl, { getDrawingBufferSize: (v: Vector2) => v.set(SIZE, SIZE) })
  events = sceneEvents({ getState: () => r.state() } as never)
  r.state().setEvents({ compute: events.compute })
  // The page's listeners, as each is there in the mode.
  stops.push(installSpriteOfferTaps(win as never), installCanvasTap(win as never, () => { if (!recaptureOnTap()) pageTap() }, () => clock))
  if (mode === 'GO') stops.push(claimMouseLock({ freeOnClick: true }))
  if (mode === 'MAIN') stops.push(terrainMouseLock(), terrainPointer(win as never))
  settle()
  if (mode !== 'VIEW' && !captured) { doc.exitPointerLock(); settle() }
  expect(mouseLocked()).toBe(captured)
  await r.render(createElement('group', null, createElement(TerrainLayer, { axes: AXES }), createElement(Sprites, { axes: AXES }), ...more))
  await r.frame()
  // The scene's development hook (Sprites.tsx devHook), made at its first frame: the sprites drawn are ours.
  ;(window as unknown as { __sprites: { source: unknown } }).__sprites.source = source
  camera().position.set(0, 0, 10)
  camera().lookAt(new Vector3(...flock.at))
  // Its fade in over.
  await frames(80)
}

beforeEach(async () => {
  Object.assign(flock, { at: [0, 0, 20], v: [0, 0, 0], since: 0, lights: 1, rho: 1 })
  clock = 1000
  lock = null
  doc.pointerLockElement = null
  for (const f of [mined, shardTap, pageTap]) f.mockClear()
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('Element', class { requestPointerLock(): void {} })
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.stubGlobal('innerWidth', SIZE)
  vi.stubGlobal('innerHeight', SIZE)
  const w = globalThis as unknown as Record<string, unknown>
  w.matchMedia = (q: string) => ({ matches: /fine/.test(q), addEventListener: () => {}, removeEventListener: () => {} })
  w.addEventListener = win.addEventListener.bind(win)
  w.removeEventListener = win.removeEventListener.bind(win)
  resetMouseLockForTests()
  useSpriteOffer.setState({ offer: null })
  terrainInput.action = null; terrainInput.hover = null; terrainInput.swallowTap = false
})
afterEach(async () => {
  await r?.unmount()
  for (const s of stops) s()
  stops = []
  setTerrainSession(null)
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false, placeAim: null })
  resetMouseLockForTests()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Clicked `px` pixels to the right of the light: at the pointer, or with the view turned so the middle of the screen is there. */
async function clickOff(captured: boolean, px: number, ms = 80): Promise<void> {
  const l = lights()[0]
  if (captured) { look(l.at, px, 0); await frames(1); await click(640, 200, ms) } else await click(l.x + px, l.y, ms)
}

const WAYS: Array<[Mode, boolean]> = [['MAIN', true], ['MAIN', false], ['VIEW', false], ['GO', true], ['GO', false]]
for (const [mode, captured] of WAYS) {
  describe(`${mode}, the mouse ${captured ? 'captured' : 'free'}`, () => {
    // A press that takes the free mouse back (MAIN), or lets the captured one go (GO), is never a shard's.
    const shardHears = mode === 'MAIN' ? captured : !captured

    it('a click on a sprite offers its card', async () => {
      await enter(mode, captured)
      await clickOff(captured, 0)
      expect(offered()).toBe('s1')
      expect(mined).not.toHaveBeenCalled()
      expect(pageTap).not.toHaveBeenCalled()
    })

    it('comfortably: 20 pixels off the light is on it, 60 is not', async () => {
      flock.at = [0, 0, 60]
      await enter(mode, captured)
      await clickOff(captured, 60)
      expect(offered()).toBeNull()
      if (mouseLocked() !== captured) { if (captured) (canvas.requestPointerLock as () => void)(); else doc.exitPointerLock(); settle() }
      await clickOff(captured, 20)
      expect(offered()).toBe('s1')
    })

    it('a sprite crossing at 18 gibsons a second is clicked where it was seen 150 ms before', async () => {
      flock.at = [-18, 0, 30]
      flock.v = [18, 0, 0]
      flock.since = clock
      await enter(mode, captured)
      // Seen here; the press comes 150 ms on, the click longer still.
      const seen = lights()[0]
      if (captured) look(seen.at)
      await frames(9)
      const now = lights()[0]
      expect(Math.hypot(now.x - (captured ? MID : seen.x), now.y - (captured ? MID : seen.y))).toBeGreaterThan(60)
      await click(captured ? 640 : seen.x, captured ? 200 : seen.y, 110)
      expect(offered()).toBe('s1')
    })

    it("a click near one of a swarm's lights is on it; one in the space between them goes to what is seen through it", async () => {
      Object.assign(flock, { lights: 5, rho: 4, at: [0, 0, 30] })
      await enter(mode, captured)
      const at = async (p: { x: number; y: number }): Promise<void> => {
        if (mouseLocked() !== captured) { if (captured) (canvas.requestPointerLock as () => void)(); else doc.exitPointerLock(); settle() }
        if (!captured) return click(p.x, p.y)
        look(new Vector3((p.x / SIZE) * 2 - 1, 1 - (p.y / SIZE) * 2, 0.5).unproject(camera())); await frames(1); await click(640, 200)
      }
      // The emptiest place inside the swarm: the farthest from any light within half its width of its middle.
      const L = lights()
      const cx = L.reduce((s, l) => s + l.x, 0) / L.length, cy = L.reduce((s, l) => s + l.y, 0) / L.length
      const wide = Math.max(...L.map((l) => Math.hypot(l.x - cx, l.y - cy)))
      let best = { x: cx, y: cy, d: -1 }
      for (let x = -wide / 2; x <= wide / 2; x += 4) for (let y = -wide / 2; y <= wide / 2; y += 4) {
        const d = Math.min(...L.map((l) => Math.hypot(l.x - cx - x, l.y - cy - y)))
        if (Math.hypot(x, y) <= wide / 2 && d > best.d) best = { x: cx + x, y: cy + y, d }
      }
      // Well past any light's reach, and inside what was once all the swarm's (200 pixels round its middle).
      expect(best.d).toBeGreaterThan(45)
      expect(wide).toBeLessThan(200)
      await at(best)
      expect(offered()).toBeNull()
      // In VIEW that click is the page's own, as with no sprite there.
      if (mode === 'VIEW') expect(pageTap).toHaveBeenCalledTimes(1)
      const one = lights()[0]
      await at({ x: one.x + 12, y: one.y })
      expect(offered()).toBe('s5')
    })

    for (const [what, z, takes] of [['behind it leaves it the click', 40, true], ['in front of it keeps the click', 14, false]] as const) it(`the nearest to the eye has it: a shard ${what}`, async () => {
      await enter(mode, captured, createElement(Shard, { z }))
      look(new Vector3(0, 0, 40)); await frames(1)
      const on = lights()[0]
      flock.at = [flock.at[0] - on.at.x, flock.at[1] - on.at.y, 20]; await frames(12)
      await click(captured ? 640 : MID, captured ? 200 : MID)
      expect(offered()).toBe(takes ? 's1' : null)
      expect(shardTap).toHaveBeenCalledTimes(!takes && shardHears ? 1 : 0)
    })

    it('over a landscape: the click on a sprite over a floor is the sprite\'s; beside it, the floor\'s', async () => {
      flock.at = [0, 0, 24]
      await enter(mode, captured, createElement(Floor))
      camera().position.set(0, 4, 10); camera().lookAt(new Vector3(0, 0, 24)); await frames(2)
      await clickOff(captured, 0)
      expect(offered()).toBe('s1')
      expect(shardTap).not.toHaveBeenCalled()
      useSpriteOffer.setState({ offer: null })
      if (mouseLocked() !== captured) { if (captured) (canvas.requestPointerLock as () => void)(); else doc.exitPointerLock(); settle() }
      await clickOff(captured, 90)
      expect(offered()).toBeNull()
      expect(shardTap).toHaveBeenCalledTimes(shardHears ? 1 : 0)
    })

    it('a sprite behind blocks is not there', async () => {
      flock.at = [0, 0, -12]
      await enter(mode, captured)
      await clickOff(captured, 0)
      expect(offered()).toBeNull()
    })
  })
}

/** The slab's near face within the cross's reach (world.ts CURSOR_REACH), which it is not from z 10. */
const stepUp = async (): Promise<void> => { camera().position.set(0, 0, 3); await frames(2) }
/** The block each mine was made on, or null for a press at nothing. */
const minedAt = (): unknown[] => (mined.mock.calls as unknown as Array<[{ cell: unknown } | null]>).map(([h]) => h && h.cell)

describe('MAIN, the mouse captured: what the press is for keeps it', () => {
  it('a block at the cross in reach is mined, and a sprite in front of it opens nothing', async () => {
    flock.at = [0, 0, 1]
    await enter('MAIN', true)
    await stepUp()
    await clickOff(true, 0)
    expect(minedAt()).toEqual([[16, 16, 15]])
    expect(offered()).toBeNull()
  })

  it('a sprite in front of a block too far to mine opens, and no swing is made at the block', async () => {
    flock.at = [0, 0, 4]
    await enter('MAIN', true)
    await clickOff(true, 0)
    expect(offered()).toBe('s1')
    expect(minedAt()).toEqual([])
  })

  it('a press held opens no card: neither over a block, nor over open sky', async () => {
    await enter('MAIN', true)
    await clickOff(true, 0, 900)
    expect(offered()).toBeNull()
    flock.at = [0, 0, 1]; await stepUp()
    await clickOff(true, 0, 900)
    expect(offered()).toBeNull()
  })

  it('a block mined at the press does not leave the click to the sprite behind it', async () => {
    flock.at = [0, 0, -12]
    await enter('MAIN', true)
    await stepUp()
    const s = lights()[0]
    look(s.at); await frames(1)
    mined.mockImplementationOnce(() => { const b = (window as unknown as { __blocks: Uint8Array }).__blocks; b.fill(0); return true })
    ;(window as unknown as { __blocks: unknown }).__blocks = (await import('../../store/useTerrain')).terrainSession!.world.slotAt(0, 0, 0)!.blocks
    await click(640, 200)
    expect(minedAt()).toEqual([[16, 16, 15]])
    expect(offered()).toBeNull()
  })

  it("with a placement's cards up nothing is offered", async () => {
    await enter('MAIN', true)
    const l = lights()[0]
    look(l.at); await frames(1)
    useCyberspace.setState({ placeAim: { x: 1n, y: 2n, z: 3n } } as never)
    await click(640, 200)
    expect(offered()).toBeNull()
  })

  it("on the camera's way back into your eye from VIEW the hidden cross opens nothing; home, it does", async () => {
    await enter('MAIN', true)
    await frames(2)
    look(lights()[0].at)
    useFollowView.setState({ away: true })
    try { await click(MID, MID); expect(offered()).toBeNull() } finally { useFollowView.setState({ away: false }) }
    look(lights()[0].at)
    await click(MID, MID)
    expect(offered()).not.toBeNull()
  })

  it('from behind you a captured click reaches nothing in the scene, a shard, a stop or somebody else; home, or with a finger, it does', async () => {
    await enter('MAIN', true)
    const heard = vi.fn()
    const click = guardClick(heard)
    try {
      for (const s of [{ on: true, away: true }, { on: true, away: false }, { on: false, away: true }]) { useFollowView.setState(s); click({} as Event) }
      expect(heard).not.toHaveBeenCalled()
      useFollowView.setState({ on: false, away: false })
      click({} as Event)
      expect(heard).toHaveBeenCalledTimes(1)
      doc.exitPointerLock(); settle()
      useFollowView.setState({ on: true, away: true })
      click({} as Event)
      expect(heard).toHaveBeenCalledTimes(2)
    } finally { useFollowView.setState({ on: false, away: false }) }
  })

  it('the click keeps the mouse captured, and free it still takes the mouse back', async () => {
    await enter('MAIN', true)
    await clickOff(true, 0)
    expect(mouseLocked()).toBe(true)
    doc.exitPointerLock(); settle()
    useSpriteOffer.setState({ offer: null })
    const l = lights()[0]
    camera().lookAt(l.at); await frames(1)
    await clickOff(false, 0)
    expect(offered()).toBe('s1')
    expect(mouseLocked()).toBe(true)
  })
})

describe('a sprite put somewhere else at once', () => {
  it('is not clickable all the way back to where it was', async () => {
    flock.at = [-40, 0, -50]
    await enter('VIEW', false)
    camera().position.set(0, 0, 10); camera().lookAt(new Vector3(0, 0, -50))
    useCyberspace.setState({ walking: false } as never); setTerrainSession(null)
    await frames(2)
    const was = lights()[0].x
    flock.at = [0, 0, -50]; await frames(6)
    const l = lights()[0]
    expect(l.x - was).toBeGreaterThan(150)
    await click((was + l.x) / 2, l.y)
    expect(offered()).toBeNull()
    await click(l.x, l.y)
    expect(offered()).toBe('s1')
  })
})

describe('a drag, and a finger', () => {
  it('a drag that began on a sprite is the camera\'s', async () => {
    await enter('VIEW', false)
    const l = lights()[0]
    await send('pointerdown', l.x, l.y)
    await frames(2)
    await send('pointermove', l.x + 40, l.y)
    await send('pointermove', l.x, l.y)
    await send('pointerup', l.x, l.y)
    await frames(1)
    expect(offered()).toBeNull()
  })

  for (const mode of ['MAIN', 'VIEW', 'GO'] as const) it(`a finger's tap in ${mode} is as it was`, async () => {
    await enter(mode, false)
    const l = lights()[0]
    await click(l.x + 6, l.y, 80, { pointerType: 'touch' })
    expect(offered()).toBe('s1')
  })
})
