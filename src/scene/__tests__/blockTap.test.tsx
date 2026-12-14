/**
 * blockTap.test.tsx - a tap on a hyperspace block's cube selects it over VIEW's plane tap (owner, 2026-12-13: "its hard
 * to tap on a block because the plane-based tapping takes over").
 *
 * StopCubes on R3F's own click path (test/r3fRoot.ts), on a phone-sized canvas (390 by 844) and a desktop's (1440 by
 * 900), at three looks: the cell-sized cube held at 16 px in a wide view at 2^4, the same up close (a cube 86 px
 * across), and the orange fleet marker at 2^40 (10 px). Checked:
 *   - a finger a little off the cube (18 px, inside the 24 px reach) selects it, and claims the tap, so the canvas's
 *     tap (App onSceneTap: VIEW's plane, which moves the cursor) never runs;
 *   - a tap clearly off any block (70 px) selects nothing and leaves the tap to the plane;
 *   - a mouse takes 12 px, not a finger's 24;
 *   - between two blocks, a finger off both cubes' faces and within both reaches: the one nearer the finger has it;
 *   - the reach never takes a tap another target claims (a coin, a star, a shard round the block): theirs, by the
 *     click and by VIEW's finger; a shard keeps a tap the block's reach only grazes (TapTarget stopTakesTap);
 *   - VIEW's own finger (ViewTapLayer opensUnder) counts a block under it as a press on it (no ghost, no aim).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { Mesh, Raycaster, Vector2, Vector3, type Intersection, type PerspectiveCamera, type Ray } from 'three'
import { xyzToCoord } from 'cyberspace-core'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import type { ViewAxes } from '../../lib/space'
import type { Stop } from '../../lib/hyperspace/stops'

vi.hoisted(() => {
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))
const claimed = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../hooks/useCanvasTap', async (real) => ({ ...(await real<object>()), markSceneTapHandled: () => { claimed.n++ } }))

import { useCyberspace } from '../../store/useCyberspace'
import { getStopByHeight, getStopIndex, useHyperspace } from '../../store/useHyperspace'
import { appendStops, mergeAll } from '../../lib/hyperspace/compactIndex'
import { viewStop } from '../../hud/HyperspacePanel'
import { setFingerInput } from '../../hooks/useFingerInput'
import { BLOCK_FINGER_REACH_PX, BLOCK_MOUSE_REACH_PX } from '../blockTap'
import { opensUnder } from '../ViewTapLayer'
import { StopCubes } from '../StopCubes'
import { STOP_TAP, stopTakesTap } from '../TapTarget'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const ZOOM = 4
const BLOCK = 710001
const NEIGHBOUR = 710002
const COARSE = 40
const COARSE_BLOCK = 710011
const COARSE_NEIGHBOUR = 710012
const BASE = { x: (1n << 84n) + (22345n << 20n), y: (1n << 84n) + (1777n << 20n), z: (1n << 84n) + (5242n << 20n) }

function stop(height: number, dx: bigint, dy = 0n): Stop {
  const c = xyzToCoord(BASE.x + dx, BASE.y + dy, BASE.z, 1)
  return { height, kind: 'port', merkleRoot: c.toString(16).padStart(64, '0'), blockHash: null, coordExact: c, coordApprox: c }
}

let loaded = false
let r: R3fRoot

beforeEach(() => {
  if (!loaded) {
    const far = 1n << 70n
    appendStops(getStopIndex(), [
      stop(BLOCK, 0n), stop(NEIGHBOUR, 3n << BigInt(ZOOM)),
      stop(COARSE_BLOCK, 0n, far), stop(COARSE_NEIGHBOUR, 3n << BigInt(COARSE), far),
    ])
    mergeAll(getStopIndex())
    useHyperspace.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
    loaded = true
  }
  useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null })
  useCyberspace.getState().clearFocus()
  claimed.n = 0
  setFingerInput(true)
})

afterEach(async () => { await r?.unmount() })

/** A view of the place the block is at, at 2^zoom, nothing selected; StopCubes drawn, the camera `distance` cells off. */
async function scene(size: { width: number; height: number }, height: number, zoom: number, distance: number, extra: ReturnType<typeof createElement> | null = null): Promise<void> {
  r = await r3fRoot(size)
  viewStop(getStopByHeight(height)!, 'LOOK', zoom)
  useHyperspace.setState({ viewOwned: false, viewedStop: null })
  await r.render(createElement('group', null, createElement(StopCubes, { axes: AXES }), extra))
  const cam = r.state().camera as PerspectiveCamera
  cam.position.set(0, 0, distance)
  cam.updateMatrixWorld()
  for (let i = 0; i < 3; i++) await r.frame()
}

/** Where a block's cube is on screen, CSS pixels, and how wide. */
function cubeMesh(height: number): Mesh {
  let mesh: Mesh | null = null
  r.state().scene.traverse((o) => { if ((o as Mesh).isMesh && o.userData.height === height) mesh = o as Mesh })
  expect(mesh).not.toBeNull()
  return mesh!
}

/** The ray a finger at (x, y) casts. */
function rayAt(x: number, y: number): Raycaster {
  const { width, height } = r.state().size
  const ray = new Raycaster()
  ray.setFromCamera(new Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1), r.state().camera)
  return ray
}

/** Whether a finger at (x, y) meets the block's cube on its own faces; and within its reach at all. */
function meets(height: number, x: number, y: number): { face: boolean; reach: boolean } {
  const m = cubeMesh(height)
  const face: Intersection[] = []
  Mesh.prototype.raycast.call(m, rayAt(x, y), face)
  const any: Intersection[] = []
  m.raycast(rayAt(x, y), any)
  return { face: face.length > 0, reach: any.length > 0 }
}

function onScreen(height: number): { x: number; y: number; px: number } {
  let mesh: Mesh | null = null
  r.state().scene.traverse((o) => { if ((o as Mesh).isMesh && o.userData.height === height) mesh = o as Mesh })
  expect(mesh).not.toBeNull()
  const m = mesh! as Mesh
  const { width, height: h } = r.state().size
  const cam = r.state().camera
  const at = m.getWorldPosition(new Vector3())
  const v = at.clone().project(cam)
  const edge = at.clone().add(new Vector3(m.scale.x, 0, 0)).project(cam)
  return { x: (v.x + 1) / 2 * width, y: (1 - v.y) / 2 * h, px: Math.abs(edge.x - v.x) / 2 * width }
}

const selected = (): number | null => useHyperspace.getState().viewedStop

/** Nothing selected again, and the cubes drawn for it (the selected cube is a mesh of its own). */
async function deselect(): Promise<void> {
  useHyperspace.setState({ viewOwned: false, viewedStop: null })
  claimed.n = 0
  for (let i = 0; i < 3; i++) await r.frame()
}

const SIZES = [{ name: 'a phone (390 by 844)', width: 390, height: 844 }, { name: 'a desktop (1440 by 900)', width: 1440, height: 900 }]
const LOOKS = [
  { name: 'a wide view at 2^4 (the cube held at 16 px)', height: BLOCK, zoom: ZOOM, distance: 100, small: true },
  { name: 'up close at 2^4 (the cube one cell, large)', height: BLOCK, zoom: ZOOM, distance: 10, small: false },
  { name: 'at 2^40 (the fleet marker, 10 px)', height: COARSE_BLOCK, zoom: COARSE, distance: 26, small: true },
]

describe('a finger on a block selects it over the plane', () => {
  for (const size of SIZES) {
    for (const look of LOOKS) {
      it(`${size.name}, ${look.name}: a finger near it selects it and claims the tap; one clearly off it does not`, async () => {
        await scene(size, look.height, look.zoom, look.distance)
        const b = onScreen(look.height)
        if (look.small) expect(b.px).toBeLessThan(18)
        // Beside the cube by more than the cube itself, inside the finger's reach.
        const off = Math.max(18, b.px + 6)
        if (off <= BLOCK_FINGER_REACH_PX) {
          await r.tap(b.x, b.y - off)
          expect(selected()).toBe(look.height)
          expect(claimed.n).toBe(1)
          await deselect()
        }
        // On it: always.
        await r.tap(b.x, b.y)
        expect(selected()).toBe(look.height)
        expect(claimed.n).toBe(1)
        await deselect()
        // Clearly off any block: nothing selected, the tap left to VIEW's plane (the canvas tap runs).
        await r.tap(b.x, b.y - Math.max(70, b.px + 50))
        expect(selected()).toBeNull()
        expect(claimed.n).toBe(0)
      })
    }
  }
})

describe('the reach', () => {
  it('a mouse takes 12 px round a small cube, not a finger\'s 24', async () => {
    setFingerInput(false)
    await scene(SIZES[1], BLOCK, ZOOM, 100)
    const b = onScreen(BLOCK)
    await r.tap(b.x, b.y - (BLOCK_MOUSE_REACH_PX + 6))
    expect(selected()).toBeNull()
    expect(claimed.n).toBe(0)
    await r.tap(b.x, b.y - (BLOCK_MOUSE_REACH_PX - 2))
    expect(selected()).toBe(BLOCK)
  })

  it('between two blocks, a finger off both cubes and within both reaches: the one nearer the finger has the tap', async () => {
    await scene(SIZES[0], BLOCK, ZOOM, 200)
    /** A finger `f` of the way from BLOCK to NEIGHBOUR, 14 px off the line between them: off both cubes' faces. */
    const between = (f: number): { x: number; y: number } => {
      const a = onScreen(BLOCK)
      const n = onScreen(NEIGHBOUR)
      const gap = Math.hypot(n.x - a.x, n.y - a.y)
      expect(gap).toBeGreaterThan(12)
      expect(gap).toBeLessThan(26)
      const px = -(n.y - a.y) / gap, py = (n.x - a.x) / gap
      const at = { x: a.x + (n.x - a.x) * f + px * 14, y: a.y + (n.y - a.y) * f + py * 14 }
      // Only the reach decides: neither cube is met on its faces, both are within reach.
      for (const h of [BLOCK, NEIGHBOUR]) expect(meets(h, at.x, at.y)).toEqual({ face: false, reach: true })
      return at
    }
    const toNeighbour = between(0.75)
    await r.tap(toNeighbour.x, toNeighbour.y)
    expect(selected()).toBe(NEIGHBOUR)
    await deselect()
    // The view moved onto the neighbour with its selection (no rig here to follow it): where they are now.
    const toBlock = between(0.25)
    await r.tap(toBlock.x, toBlock.y)
    expect(selected()).toBe(BLOCK)
  })
})

/** A target that claims a tap (a coin, a star, a shard: TapTarget's judge on its userData), `px` across, at (x, y) on screen at the block's depth. */
function claimer(at: Vector3, side: number, onTap: () => void, userData: Record<string, unknown> = {}): ReturnType<typeof createElement> {
  return createElement('mesh', {
    position: at.toArray(), scale: [side, side, side], onClick: onTap,
    userData: { tapJudge: (_ray: Ray, d: number) => ({ distance: d, soft: false }), ...userData },
  }, createElement('boxGeometry'))
}

/** The render point at (x, y) on screen at the depth of the block's cube. */
function atScreen(height: number, x: number, y: number): Vector3 {
  const cam = r.state().camera
  const m = cubeMesh(height).getWorldPosition(new Vector3())
  const z = m.clone().project(cam).z
  const { width, height: h } = r.state().size
  return new Vector3((x / width) * 2 - 1, -(y / h) * 2 + 1, z).unproject(cam)
}

describe('the reach never takes a tap another target claims', () => {
  for (const [name, userData] of [['a coin or a star', {}], ['a shard round the block (it leaves the block its faces)', { yieldsToStops: true, aimAt: () => null }]] as const) {
    it(`${name} 18 px off a small cube: the tap is the target's, by the click and by VIEW's finger; on the cube, the block's`, async () => {
      // Where the target goes: found with the scene drawn once without it.
      await scene(SIZES[0], BLOCK, ZOOM, 100)
      const b = onScreen(BLOCK)
      const where = atScreen(BLOCK, b.x, b.y - 18)
      const side = where.distanceTo(atScreen(BLOCK, b.x + 6, b.y - 18))
      await r.unmount()
      let taps = 0
      await scene(SIZES[0], BLOCK, ZOOM, 100, claimer(where, side, () => { taps++ }, userData))
      expect(meets(BLOCK, b.x, b.y - 18)).toEqual({ face: false, reach: true })
      await r.tap(b.x, b.y - 18)
      expect(selected()).toBeNull()
      expect(taps).toBe(1)
      const st = r.state()
      const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: st.size.width, height: st.size.height }) } as unknown as HTMLElement
      // VIEW's finger there: the target's (a coin opens; a shard is aimed at, as without the block), never the block's.
      expect(opensUnder(st.camera, canvas, b.x, b.y - 18, st.internal.interaction)).toBe(!('aimAt' in userData))
      // On the cube itself: the block's.
      await r.tap(b.x, b.y)
      expect(selected()).toBe(BLOCK)
    })
  }

  it("a shard keeps a tap the block's reach only grazes; one on the block's faces is the block's (stopTakesTap)", () => {
    const cube = Object.assign(new Mesh(), { userData: { tapPriority: STOP_TAP } })
    const shard = { userData: { tapJudge: () => ({ distance: 5, soft: false }), yieldsToStops: true } }
    expect(stopTakesTap([{ object: shard as never, distance: 4 }, { object: cube, distance: 5, distanceToRay: 0.3 } as never], () => false)).toBe(false)
    expect(stopTakesTap([{ object: shard as never, distance: 4 }, { object: cube, distance: 5 }], () => false)).toBe(true)
  })
})

describe("VIEW's own finger (ViewTapLayer opensUnder)", () => {
  it('a finger on or near a block is a press on it (no ghost, no aim); off it, the plane aims', async () => {
    await scene(SIZES[0], BLOCK, ZOOM, 100)
    const b = onScreen(BLOCK)
    const st = r.state()
    const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: st.size.width, height: st.size.height }) } as unknown as HTMLElement
    expect(opensUnder(st.camera, canvas, b.x, b.y, st.internal.interaction)).toBe(true)
    expect(opensUnder(st.camera, canvas, b.x, b.y - 18, st.internal.interaction)).toBe(true)
    expect(opensUnder(st.camera, canvas, b.x, b.y - 80, st.internal.interaction)).toBe(false)
  })
})
