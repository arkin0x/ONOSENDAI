/**
 * roomsFollow.test.tsx - the hX boxes (scene/Rooms.tsx) hold the cursor or the avatar at every level, on the very
 * change that moves it.
 *
 * The owner, 2027-01-02: "the hX boxes don't seem to follow the cursor/avatar anymore. sometimes when I move the
 * cursor I move it outside of the hx box and it doesn't update. I need the cursor/avatar to always be within the
 * appropriate hx boxes so you can see where boundaries are going to be".
 *
 * The boxes were drawn round the scene's anchor, which is where your chain was last published. Fluid WALK publishes
 * on a stop, every 10 s or at a wall (#1343, movement anchoring), and VIEW's cursor roams a whole field before the
 * view re-anchors, so the walker and the cursor both left the boxes behind. Now the boxes surround what the camera
 * frames (useCyberspace cursorOffset): the cursor whenever it can be driven (the walker in WALK and MAIN, a ship's
 * seat, VIEW's cursor), the anchor otherwise (someone else's chain, your history, a plain look at a thing).
 *
 * Checked with no frame and no React render between the move and the read: a crossing lands inside a frame (the
 * walk's, a ship's), and the picture drawn that frame must already have the box round the new cell.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { Box3, Quaternion } from 'three'
import type { LineSegments, Mesh } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Rooms } from '../Rooms'
import { useCyberspace, alignedOrigin } from '../../store/useCyberspace'
import { cellDelta, viewAxes, type Position } from '../../lib/space'
import { AXIS_BITS } from 'cyberspace-core'

// The labels load a font (troika) and say nothing about where the box is.
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: () => null }))

const axes = viewAxes(new Quaternion())
const SLOTS = [axes.right, axes.up, axes.out]
const D = [3, 4, 5]

/** A place well inside everything: the middle of a 2^40 span on every axis. */
const HOME: Position = { x: (7n << 41n) + (1n << 40n), y: (3n << 41n) + (1n << 40n), z: (5n << 41n) + (1n << 40n) } as Position

let root: R3fRoot
beforeEach(async () => {
  useCyberspace.setState({ walking: false, focus: null, spectate: null, exploreIndex: null, transit: null, position: HOME, cursor: HOME, anchor: HOME, scaleExp: 0 })
  root = await r3fRoot()
})
afterEach(async () => {
  await root?.unmount()
  useCyberspace.setState({ walking: false, focus: null, spectate: null, exploreIndex: null, position: HOME, cursor: HOME, anchor: HOME, scaleExp: 0 })
})

const mount = async (): Promise<void> => {
  await root.render(createElement(Rooms, { axes }))
  await root.frame()
}

/** The render-space extent [min, max] on each render slot of every box Rooms draws now, outlines or walls. */
function drawnBoxes(): Array<{ min: number[]; max: number[] }> {
  const rooms = root.state().scene.getObjectByName('rooms')!
  const out: Array<{ min: number[]; max: number[] }> = []
  rooms.traverse((o) => {
    if ((o as LineSegments).isLineSegments) {
      const g = (o as LineSegments).geometry
      const b = new Box3().setFromBufferAttribute(g.getAttribute('position') as never)
      out.push({ min: b.min.toArray(), max: b.max.toArray() })
    } else if ((o as Mesh).isMesh) {
      const m = o as Mesh
      out.push({ min: [0, 1, 2].map((i) => m.position.getComponent(i) - m.scale.getComponent(i) / 2), max: [0, 1, 2].map((i) => m.position.getComponent(i) + m.scale.getComponent(i) / 2) })
    }
  })
  return out
}

/** The cell `p` occupies in render space at this zoom, [lo, hi] on each render slot (a cell n spans n - 0.5 to n + 0.5). */
function cellOf(p: Position, scaleExp: number): { lo: number[]; hi: number[] } {
  const origin = alignedOrigin(useCyberspace.getState().anchor, scaleExp)
  const c = SLOTS.map((a) => cellDelta(p[a.axis], origin[a.axis], scaleExp) * a.dir)
  return { lo: c.map((v) => v - 0.5), hi: c.map((v) => v + 0.5) }
}

/** Every drawn box holds `p`'s cell, and the boxes are the nest's sizes (2^3, 2^4, 2^5 cells) where the axis has room. */
function expectHeld(p: Position, scaleExp: number, what: string): void {
  const boxes = drawnBoxes()
  const levels = D.filter((d) => scaleExp + d <= AXIS_BITS).length
  expect(boxes.length, `${what}: boxes drawn`).toBeGreaterThanOrEqual(levels)
  const cell = cellOf(p, scaleExp)
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      expect(b.min[i], `${what}: low face on slot ${i}`).toBeLessThanOrEqual(cell.lo[i] + 1e-6)
      expect(b.max[i], `${what}: high face on slot ${i}`).toBeGreaterThanOrEqual(cell.hi[i] - 1e-6)
    }
  }
  const sides = boxes.map((b) => Math.round(b.max[0] - b.min[0])).sort((a, b) => a - b)
  expect(new Set(sides), `${what}: sizes`).toEqual(new Set(D.filter((d) => scaleExp + d <= AXIS_BITS).map((d) => 2 ** d)))
}

const moved = (p: Position, dx: bigint, dy = 0n, dz = 0n): Position => ({ x: p.x + dx, y: p.y + dy, z: p.z + dz } as Position)

describe('the hX boxes follow what the camera frames', () => {
  it('VIEW: the cursor stepped out of every box while you stand still takes the boxes with it, on the step', async () => {
    useCyberspace.getState().driveHere('VIEW', true)
    await mount()
    expectHeld(HOME, 0, 'at the start')
    // One step at a time along x, past the h3, h4 and h5 walls (HOME sits on a 2^40 multiple: the first step back crosses all three).
    let p = HOME
    for (let i = 1; i <= 40; i++) {
      p = moved(p, -1n)
      useCyberspace.setState({ cursor: p })
      expectHeld(p, 0, `after ${i} steps`)
    }
    expect(useCyberspace.getState().anchor, 'the anchor never moved').toBe(HOME)
  })

  it('WALK and MAIN: the walker crossing boundaries while the chain waits to publish keeps its walls round it', async () => {
    useCyberspace.setState({ walking: true })
    await mount()
    let p = HOME
    for (let i = 1; i <= 70; i++) {
      p = moved(p, 1n, i % 3 === 0 ? -1n : 0n, i % 5 === 0 ? 1n : 0n)
      useCyberspace.setState({ cursor: p })
      expectHeld(p, 0, `walker step ${i}`)
    }
  })

  it('a fast ship or vehicle: many crossings inside one frame, every one held, and after the frame too', async () => {
    useCyberspace.setState({ walking: true })
    await mount()
    let p = HOME
    for (let f = 0; f < 6; f++) {
      // 37 gibsons in one frame, one crossing at a time, as the walk's fluid crossings set them.
      for (let k = 0; k < 37; k++) {
        p = moved(p, 1n, 1n)
        useCyberspace.setState({ cursor: p })
        expectHeld(p, 0, `frame ${f} crossing ${k}`)
      }
      await root.frame()
      expectHeld(p, 0, `after frame ${f}`)
    }
  })

  it('a jump of many cells in one change (a teleport, a recall) lands the boxes on the new cell', async () => {
    useCyberspace.getState().driveHere('VIEW', true)
    await mount()
    for (const d of [1000n, -12345n, 1n << 20n, 77n]) {
      const p = moved(HOME, d, -d, d / 2n)
      useCyberspace.setState({ cursor: p })
      expectHeld(p, 0, `jump ${d}`)
    }
  })

  for (const scaleExp of [0, 7, 20, 41, 60, 81, 82, 84]) {
    it(`at 2^${scaleExp}: small and large levels follow a cursor stepping a cell at a time`, async () => {
      // The anchor and cursor on this zoom's grid, as the app keeps them.
      const at = alignedOrigin(HOME, scaleExp) as Position
      const step = 1n << BigInt(scaleExp)
      useCyberspace.setState({ scaleExp, position: at, cursor: at, anchor: at })
      useCyberspace.getState().driveHere('VIEW', true)
      await mount()
      // Up and along from the low corner of the space at the top zooms, never off its far side.
      const steps = Math.min(40, 2 ** (AXIS_BITS - scaleExp) - 1)
      let p = at
      for (let i = 1; i <= steps; i++) {
        p = moved(p, step, step)
        useCyberspace.setState({ cursor: p })
        expectHeld(p, scaleExp, `2^${scaleExp} step ${i}`)
      }
    })
  }

  it('a zoom change re-fits the boxes round the cursor, not the anchor', async () => {
    useCyberspace.getState().driveHere('VIEW', true)
    await mount()
    const p = moved(HOME, 100n, 0n, -60n)
    useCyberspace.setState({ cursor: p })
    useCyberspace.setState({ scaleExp: 2 })
    await root.render(createElement(Rooms, { axes }))
    expectHeld(alignedOrigin(p, 2) as Position, 2, 'after zooming to 2^2')
  })

  it('Cyberspace TV keeps the boxes round the tape\'s subject, where the scene is anchored, whatever your cursor does', async () => {
    useCyberspace.getState().driveHere('VIEW', true)
    await root.render(createElement(Rooms, { axes, onAnchor: true }))
    await root.frame()
    useCyberspace.setState({ cursor: moved(HOME, -100n, 50n) })
    expectHeld(HOME, 0, 'under TV')
  })

  it('someone else\'s chain and your own history stay on the anchor: no cursor of yours is on show', async () => {
    await mount()
    const elsewhere = moved(HOME, 1n << 30n)
    // History: the scene stands on an old action; the cursor is left at your head.
    useCyberspace.setState({ exploreIndex: 0, anchor: elsewhere, cursor: HOME })
    await root.render(createElement(Rooms, { axes }))
    expectHeld(elsewhere, 0, 'exploring history')
  })
})
