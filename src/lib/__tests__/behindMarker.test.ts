/**
 * behindMarker.test.ts: a target behind you is pointed at the way you would
 * turn (lib/behindMarker). Level with you it stands on the left or the right
 * edge, by the sign of its sideways share; mostly above or below it stands
 * on the top or the foot, as the chevron did. Whether it counts as behind,
 * and its side, are both held a little past the turning point, so a target
 * near the camera's side, straight behind, or straight above or below does
 * not flick the marker between edges. At the camera's side its bearing is
 * the chevron's, so the handover does not leap. Every marker on the edge
 * moves along it clear of the HUD and of the markers before it.
 */
import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  BEHIND_BAND, SIDE_DEAD, backDirection, backMode, edgeRect, flipFrom, freeSpans, mirrorReach, onFrame,
  perimeterClear, perimeterOf, pickSide, pointAt, type BackSide,
} from '../behindMarker'
import { boxesOverlap, edgePlace, markerBox, type Reach } from '../markerClear'
import type { Box } from '../coverBand'

const DEG = Math.PI / 180
const INSET = 26
/** A marker's reach with its name to the right: chevron plus a 96px name. */
const REACH: Reach = { left: -10, top: -12, right: 114, bottom: 12 }
const CHEVRON: Reach = { left: -10, top: -10, right: 10, bottom: 10 }

/** A level camera at the origin looking down -z, as the rig leaves it. */
function camera(w: number, h: number): PerspectiveCamera {
  const c = new PerspectiveCamera(55, w / h, 0.1, 6000)
  c.lookAt(0, 0, -10)
  c.updateMatrixWorld()
  return c
}

/** The unit vector toward a world point, in the camera's frame. */
function unit(c: PerspectiveCamera, x: number, y: number, z: number): Vector3 {
  return new Vector3(x, y, z).applyMatrix4(c.matrixWorldInverse).normalize()
}

/** Where the chevron stands for a point off screen, as TargetProjector and Targets put it (the mirror undone behind). */
function chevronAt(c: PerspectiveCamera, w: number, h: number, p: Vector3): { x: number; y: number } {
  const v = p.clone().applyMatrix4(c.matrixWorldInverse)
  const q = p.clone().project(c)
  const behind = v.z >= 0
  const sx = behind ? -q.x : q.x
  const sy = behind ? -q.y : q.y
  return edgePlace(w, h, w / 2, h / 2, ((sx + 1) / 2) * w, ((1 - sy) / 2) * h, INSET, [], REACH, CHEVRON)
}

/** Where the marker for a target behind you stands, before the HUD moves it. */
function backAt(c: PerspectiveCamera, w: number, h: number, v: Vector3, side: BackSide): { x: number; y: number } {
  const lens = { x: c.projectionMatrix.elements[0], y: c.projectionMatrix.elements[5] }
  const d = backDirection(v.x, v.y, v.z, side, lens, w, h)
  return edgePlace(w, h, w / 2, h / 2, w / 2 + d.dx, h / 2 + d.dy, INSET, [], REACH, CHEVRON)
}

describe('whether a target counts as behind you', () => {
  it('is decided by the side of the camera it is on the first time', () => {
    expect(backMode(null, 0.5)).toBe(true)
    expect(backMode(null, -0.5)).toBe(false)
  })

  it('is held across the camera\'s side, inside the band, either way', () => {
    // Just behind the side: still in front if it was; just in front: still behind if it was.
    expect(backMode(false, BEHIND_BAND / 2)).toBe(false)
    expect(backMode(true, -BEHIND_BAND / 2)).toBe(true)
    // A target hovering over the camera, its z jittering about zero, keeps what it had.
    for (const start of [true, false]) {
      let back: boolean = start
      for (const vz of [0.01, -0.02, 0.03, -0.01, 0.005, -0.04]) back = backMode(back, vz)
      expect(back).toBe(start)
    }
  })

  it('changes once the target is past the band', () => {
    expect(backMode(false, BEHIND_BAND * 1.2)).toBe(true)
    expect(backMode(true, -BEHIND_BAND * 1.2)).toBe(false)
  })
})

describe('which side a target behind you is on', () => {
  it('takes the side from the sign of its sideways share when it has none yet', () => {
    expect(pickSide(null, 0.4)).toBe('right')
    expect(pickSide(null, -0.4)).toBe('left')
    expect(pickSide(null, 0.001)).toBe('right')
  })

  it('keeps its side while the target wobbles across straight behind', () => {
    let side = pickSide(null, 0.1)
    for (const vx of [-0.05, 0.02, -0.2, 0.1, -SIDE_DEAD * 0.9]) side = pickSide(side, vx)
    expect(side).toBe('right')
  })

  it('keeps its side for a target nearly straight above or below, whatever way it drifts round', () => {
    // Straight above: the sideways share is tiny however the level part turns.
    let side = pickSide(null, -0.01)
    for (let i = 0; i < 50; i++) side = pickSide(side, Math.sin(i) * 0.02)
    expect(side).toBe('left')
  })

  it('crosses once the target is past the dead band', () => {
    expect(pickSide('right', -SIDE_DEAD * 1.1)).toBe('left')
    expect(pickSide('left', SIDE_DEAD * 1.1)).toBe('right')
  })
})

describe('the way a marker behind you points', () => {
  const w = 375, h = 812
  const c = camera(w, h)
  const lens = { x: c.projectionMatrix.elements[0], y: c.projectionMatrix.elements[5] }

  it('is sideways for a target level and behind, on its side', () => {
    const v = unit(c, 0.3, 0, 10)
    const r = backDirection(v.x, v.y, v.z, 'right', lens, w, h)
    expect(r.dx).toBeGreaterThan(0)
    expect(Math.abs(r.dy)).toBeLessThan(1e-9)
    expect(backDirection(v.x, v.y, v.z, 'left', lens, w, h).dx).toBeLessThan(0)
    const p = backAt(c, w, h, v, 'right')
    expect(p.x).toBeCloseTo(w - INSET, 6)
  })

  it('is up or down, on the top or the foot, for a target mostly above or below', () => {
    const above = backAt(c, w, h, unit(c, 0.2, 10, 3), 'right')
    expect(above.y).toBeCloseTo(INSET, 6)
    const below = backAt(c, w, h, unit(c, -0.2, -10, 3), 'left')
    expect(below.y).toBeCloseTo(h - INSET, 6)
  })

  it('stays put on the top for a target hovering straight over the camera, however it jitters', () => {
    // A target just over the camera's eye: its x and z flick sign every frame.
    let back: boolean | null = null
    let side: BackSide | null = null
    let prev: { x: number; y: number } | null = null
    for (let i = 0; i < 200; i++) {
      const v = new Vector3(Math.sin(i * 1.7) * 0.02, 1, Math.cos(i * 2.3) * 0.02).normalize()
      back = backMode(back, v.z)
      side = back ? pickSide(side, v.x) : null
      const p = side ? backAt(c, w, h, v, side) : chevronAt(c, w, h, new Vector3(v.x, v.y, v.z))
      expect(p.y, `frame ${i}`).toBeCloseTo(INSET, 6)
      if (prev) expect(Math.abs(p.x - prev.x), `frame ${i}`).toBeLessThan(12)
      prev = p
    }
  })

  it('meets the chevron at the camera\'s side: no leap where it hands over', () => {
    for (const [W, H] of [[375, 812], [1440, 900]]) {
      const cam = camera(W, H)
      for (const rise of [-2, -0.5, 0, 0.3, 1, 4]) {
        // The handover is BEHIND_BAND past the side, going round either way.
        const past = Math.asin(BEHIND_BAND)
        for (const [yaw, side] of [[90 * DEG + past, 'right'], [-(90 * DEG + past), 'left']] as const) {
          const world = new Vector3(Math.sin(yaw), rise, -Math.cos(yaw))
          const chevron = chevronAt(cam, W, H, world)
          const pinned = backAt(cam, W, H, unit(cam, world.x, world.y, world.z), side)
          expect(Math.hypot(chevron.x - pinned.x, chevron.y - pinned.y), `${W}x${H} rise ${rise} ${side}`).toBeLessThan(W * 0.06)
        }
        // Exactly at the side, it is the same place.
        const world = new Vector3(1, rise, -1e-6)
        const a = chevronAt(cam, W, H, world)
        const b = backAt(cam, W, H, unit(cam, world.x, world.y, world.z), 'right')
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${W}x${H} rise ${rise} at the side`).toBeLessThan(0.5)
      }
    }
  })
})

describe('the frame round the screen', () => {
  const r = edgeRect(375, 812, INSET)

  it('goes round clockwise from the top left, and back', () => {
    expect(perimeterOf(r, INSET, INSET)).toBe(0)
    const corners = [[349, 26], [349, 786], [26, 786]] as const
    let last = 0
    for (const [x, y] of corners) {
      const p = perimeterOf(r, x, y)
      expect(p).toBeGreaterThan(last)
      expect(pointAt(r, p)).toEqual({ x, y })
      last = p
    }
    expect(pointAt(r, r.length + 5)).toEqual(pointAt(r, 5))
    expect(onFrame(r, 349, 400)).toBe(true)
    expect(onFrame(r, 200, 400)).toBe(false)
  })

  it('finds the free stretches along a side', () => {
    expect(freeSpans('y', 26, 26, 786, REACH, [{ left: 0, top: 500, right: 100, bottom: 700 }], 4)).toEqual([[26, 484], [716, 786]])
    // A box across the screen from that side is no reason to move.
    expect(freeSpans('y', 26, 26, 786, REACH, [{ left: 300, top: 500, right: 375, bottom: 700 }], 4)).toEqual([[26, 786]])
  })
})

describe('a marker on the edge, clear of the HUD', () => {
  const w = 375, h = 812
  const r = edgeRect(w, h, INSET)
  // A phone: the hotbar across the foot, the pad on the right above it, the chips top left, the compass top right.
  const hotbar: Box = { left: 8, top: 700, right: 367, bottom: 744 }
  const pad: Box = { left: 230, top: 540, right: 375, bottom: 700 }
  const chips: Box = { left: 8, top: 12, right: 150, bottom: 120 }
  const compass: Box = { left: 280, top: 12, right: 365, bottom: 130 }
  const hud = [hotbar, pad, chips, compass]
  const reachAt = (s: { flip: boolean }): Reach => (s.flip ? mirrorReach(REACH) : REACH)

  it('stays where it is when nothing is in the way', () => {
    expect(perimeterClear(r, w, INSET, 400, REACH, hud)).toEqual({ x: INSET, y: 400, flip: false })
  })

  it('moves along the edge out of the pad, the hotbar, the chips and the compass, wherever it starts', () => {
    for (let p = 0; p < r.length; p += 7) {
      const at = pointAt(r, p)
      const s = perimeterClear(r, w, at.x, at.y, REACH, hud)
      expect(s, `from ${p}`).not.toBeNull()
      expect(onFrame(r, s!.x, s!.y)).toBe(true)
      const box = markerBox(s!.x, s!.y, reachAt(s!))
      for (const b of hud) expect(boxesOverlap(box, b), `from ${p} at ${s!.x},${s!.y}`).toBe(false)
    }
  })

  it('goes round the corner when its whole side is taken', () => {
    // The whole right side covered: a marker there moves onto the top or the foot.
    const column: Box = { left: 300, top: 0, right: 375, bottom: 812 }
    const s = perimeterClear(r, w, w - INSET, 400, REACH, [column])!
    expect(s.x).toBeLessThan(w - INSET)
    expect(boxesOverlap(markerBox(s.x, s.y, reachAt(s)), column)).toBe(false)
  })

  it('puts the name left of the chevron near the right side, so it stays on the screen', () => {
    const right = perimeterClear(r, w, w - INSET, 400, REACH, [])!
    expect(right.flip).toBe(true)
    const markerRight = right.x + mirrorReach(REACH).right
    expect(markerRight).toBeLessThanOrEqual(w)
    expect(perimeterClear(r, w, INSET, 400, REACH, [])!.flip).toBe(false)
    expect(perimeterClear(r, w, flipFrom(w, REACH) + 5, INSET, REACH, [])!.flip).toBe(true)
  })

  it('stacks markers that want the same place, each clear of the ones before', () => {
    const taken: Box[] = [...hud]
    const placed: Box[] = []
    for (let i = 0; i < 6; i++) {
      const s = perimeterClear(r, w, INSET, 400, REACH, taken)!
      const box = markerBox(s.x, s.y, reachAt(s))
      for (const other of placed) expect(boxesOverlap(box, other)).toBe(false)
      placed.push(box)
      taken.push(box)
    }
  })

  it('says so when there is nowhere clear', () => {
    expect(perimeterClear(r, w, INSET, 400, REACH, [{ left: 0, top: 0, right: w, bottom: h }])).toBeNull()
  })
})
