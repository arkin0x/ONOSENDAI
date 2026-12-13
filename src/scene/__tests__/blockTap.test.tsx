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
 *   - between two blocks the one nearer the finger has the tap;
 *   - VIEW's own finger (ViewTapLayer opensUnder) counts a block under it as a press on it (no ghost, no aim).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { Vector3, type Mesh, type PerspectiveCamera } from 'three'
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
async function scene(size: { width: number; height: number }, height: number, zoom: number, distance: number): Promise<void> {
  r = await r3fRoot(size)
  viewStop(getStopByHeight(height)!, 'LOOK', zoom)
  useHyperspace.setState({ viewOwned: false, viewedStop: null })
  await r.render(createElement(StopCubes, { axes: AXES }))
  const cam = r.state().camera as PerspectiveCamera
  cam.position.set(0, 0, distance)
  cam.updateMatrixWorld()
  for (let i = 0; i < 3; i++) await r.frame()
}

/** Where a block's cube is on screen, CSS pixels, and how wide. */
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

  it('between two blocks, the one nearer the finger has the tap', async () => {
    await scene(SIZES[0], BLOCK, ZOOM, 160)
    const a = onScreen(BLOCK)
    const n = onScreen(NEIGHBOUR)
    const gap = Math.hypot(n.x - a.x, n.y - a.y)
    // Close enough that one finger is within reach of both.
    expect(gap).toBeLessThan(2 * BLOCK_FINGER_REACH_PX)
    await r.tap(a.x + (n.x - a.x) * 0.7, a.y + (n.y - a.y) * 0.7)
    expect(selected()).toBe(NEIGHBOUR)
    await deselect()
    // The view moved onto the neighbour with its selection (no rig here to follow it): where they are now.
    const a2 = onScreen(BLOCK)
    const n2 = onScreen(NEIGHBOUR)
    await r.tap(a2.x + (n2.x - a2.x) * 0.3, a2.y + (n2.y - a2.y) * 0.3)
    expect(selected()).toBe(BLOCK)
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
