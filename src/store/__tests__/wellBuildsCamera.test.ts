/**
 * wellBuildsCamera.test.ts - the camera and the builds on a gravity well's curved surface (owner, 2026-12-29: "I can push
 * into a wall and my camera sees through the blocks. We need to fix that so it behaves like the chunks"): the camera's
 * own paths ask store/wellBuilds.ts as they ask the chunks' blocks. VIEW's room behind you shortens at a build and says
 * when it is inside one (scene/followRoom.ts); the WALK eye pressed into a wall, or into a corner, is kept out of it and
 * a near plane's room off every face (scene/walkEyeRig.ts wellEye). Nothing is sent.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gridOf, pointAt } from '../../lib/wellGrid/wellGrid'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { buildsOf, placedWell, resetWellBuildForTest, useWellBuilds, wellBuildAt, wellBuildsOpen } from '../wellBuilds'
import { EYE_ROOM, wellEye } from '../../scene/walkEyeRig'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

// The well's own gibson is the cursor, so a point from the walker's gibson middle is a point from the well's centre.
const AT = { x: (5n << 12n) + 2000n, y: (9n << 12n) + 2000n, z: (2n << 12n) + 2000n }
const mid = (q: readonly number[]): number[] => [q[0] + 0.5, q[1] + 0.5, q[2] + 0.5]

function room(cells: string[]): void {
  const w = placedWell(AT, 0)
  useWellBuilds.setState({ wells: [w] })
  for (const c of cells) buildsOf(w.id).blocks.set(c, 1)
}

/** The nearest build face from `p` (from the well's centre) over 26 ways, up to `upTo` gibsons. */
function clearance(p: readonly number[], upTo: number): number {
  let least = upTo
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (!x && !y && !z) continue
    const l = Math.hypot(x, y, z)
    least = Math.min(least, wellBuildsOpen(AT, 0, mid(p), [(x / l) * upTo, (y / l) * upTo, (z / l) * upTo]) * upTo)
  }
  return least
}

beforeEach(() => { localStorage.clear(); setWellBuildForTest(true); resetWellBuildForTest() })
afterEach(() => { resetWellBuildForTest(); setWellBuildForTest(null) })

const g = gridOf(32)!
// A wall 3 layers high along j on the +y face at i = 34; a second along i at j = 34 makes a corner with it.
const WALL = Array.from({ length: 64 }, (_, j) => [0, 1, 2].map((k) => `2:34:${j}:${k}`)).flat()
const CORNER = [...WALL, ...Array.from({ length: 34 }, (_, i) => [0, 1, 2].map((k) => `2:${i}:34:${k}`)).flat()]

describe('VIEW\'s room: the builds as the blocks (wellBuildsOpen, wellBuildAt)', () => {
  it('a line through a wall is open only to the wall; along the floor beside it, all of it; from inside a block, none', () => {
    room(WALL)
    const a = pointAt(g, 2, 32.5, 32.5, 1), b = pointAt(g, 2, 36.5, 32.5, 1)
    const way = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const share = wellBuildsOpen(AT, 0, mid(a), way)
    expect(share).toBeGreaterThan(0.3)
    expect(share).toBeLessThan(0.5)
    const c = pointAt(g, 2, 32.5, 20.5, 1)
    expect(wellBuildsOpen(AT, 0, mid(a), [c[0] - a[0], c[1] - a[1], c[2] - a[2]])).toBe(1)
    const inside = pointAt(g, 2, 34.5, 32.5, 1.5)
    expect(wellBuildAt(AT, 0, mid(inside))).toBe(true)
    expect(wellBuildAt(AT, 0, mid(a))).toBe(false)
    expect(wellBuildsOpen(AT, 0, mid(inside), way)).toBe(0)
  })
  it('with the sandbox off, nothing is in the way', () => {
    room(WALL)
    setWellBuildForTest(false)
    const a = pointAt(g, 2, 32.5, 32.5, 1), b = pointAt(g, 2, 36.5, 32.5, 1)
    expect(wellBuildsOpen(AT, 0, mid(a), [b[0] - a[0], b[1] - a[1], b[2] - a[2]])).toBe(1)
  })
})

describe('the WALK eye pressed into a build (wellEye)', () => {
  for (const [what, cells, toward] of [['a wall', WALL, [1, 0, 0]], ['a corner', CORNER, [Math.SQRT1_2, 0, Math.SQRT1_2]]] as const) {
    it(`pressed into ${what}, looking into it: the eye is out of the blocks and a near plane's room off every face`, () => {
      room(cells as string[])
      // The walker held just clear of the wall (lib/wellGrid/collide.ts CLEAR), its eye 1.6 up and 0.27 ahead.
      const feet = pointAt(g, 2, 33.97, what === 'a corner' ? 33.97 : 32.5, 0)
      const r = Math.hypot(...feet)
      const up = [feet[0] / r, feet[1] / r, feet[2] / r]
      const eye = [up[0] * 1.6 + toward[0] * 0.27, up[1] * 1.6 + toward[1] * 0.27, up[2] * 1.6 + toward[2] * 0.27]
      const drawn = (e: readonly number[]): number[] => [feet[0] + e[0], feet[1] + e[1], feet[2] + e[2]]
      // As it was: the eye inside the wall, so the blocks are seen from inside.
      expect(wellBuildAt(AT, 0, mid(drawn(eye)))).toBe(true)
      wellEye(AT, 0, feet, eye, EYE_ROOM, up, toward)
      expect(wellBuildAt(AT, 0, mid(drawn(eye)))).toBe(false)
      expect(clearance(drawn(eye), EYE_ROOM)).toBeGreaterThan(EYE_ROOM * 0.95)
      // Still about the eye's height: kept off the face, not dropped to the feet.
      const height = eye[0] * up[0] + eye[1] * up[1] + eye[2] * up[2]
      expect(height).toBeGreaterThan(1.3)
    })
  }
  it('in the open, the eye is left where it is', () => {
    room(WALL)
    const feet = pointAt(g, 2, 30.5, 32.5, 0)
    const r = Math.hypot(...feet)
    const up = [feet[0] / r, feet[1] / r, feet[2] / r]
    const eye = [up[0] * 1.6, up[1] * 1.6, up[2] * 1.6]
    const was = [...eye]
    wellEye(AT, 0, feet, eye, EYE_ROOM, up, [1, 0, 0])
    expect(eye).toEqual(was)
  })
})
