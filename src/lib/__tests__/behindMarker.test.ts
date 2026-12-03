/**
 * behindMarker.test.ts: a target behind you is pointed at from the left or
 * the right edge, the way you would turn to face it, and the side holds
 * while the target is nearly straight behind (lib/behindMarker). Its height
 * stays clear of the hotbar and the pad at that edge, and of the other
 * markers pinned there.
 */
import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { BEHIND_FLIP, backY, clearY, pickSide, pinBehind, viewBearing, type PinFrame } from '../behindMarker'
import { boxesOverlap, markerBox, type Reach } from '../markerClear'
import type { Box } from '../coverBand'

/** A camera at the origin looking down -z, as the scene's rig leaves it for a level view. */
function camera(): PerspectiveCamera {
  const c = new PerspectiveCamera(55, 375 / 812, 0.1, 6000)
  c.position.set(0, 0, 0)
  c.lookAt(0, 0, -10)
  c.updateMatrixWorld()
  return c
}

function bearingOf(c: PerspectiveCamera, x: number, y: number, z: number): ReturnType<typeof viewBearing> {
  const v = new Vector3(x, y, z).applyMatrix4(c.matrixWorldInverse)
  return viewBearing(v.x, v.y, v.z)
}

const DEG = Math.PI / 180

describe('the yaw to a target', () => {
  it('is plus to the right, minus to the left, and past 90 degrees behind', () => {
    const c = camera()
    expect(bearingOf(c, 0, 0, -10).yaw).toBeCloseTo(0, 9)
    expect(bearingOf(c, 10, 0, 0).yaw).toBeCloseTo(Math.PI / 2, 9)
    expect(bearingOf(c, -10, 0, 0).yaw).toBeCloseTo(-Math.PI / 2, 9)
    // Behind and a little right: just under +180 degrees.
    const backRight = bearingOf(c, 1, 0, 10).yaw
    expect(backRight).toBeGreaterThan(Math.PI / 2)
    expect(backRight).toBeLessThan(Math.PI)
    const backLeft = bearingOf(c, -1, 0, 10).yaw
    expect(backLeft).toBeLessThan(-Math.PI / 2)
  })

  it('follows the camera as it turns: a target straight behind is the short way round on the side you turned', () => {
    const c = camera()
    // Turned a little left: the target behind is nearer turning on round to the left.
    c.lookAt(-1, 0, -10)
    c.updateMatrixWorld()
    expect(bearingOf(c, 0, 0, 10).yaw).toBeLessThan(0)
    c.lookAt(1, 0, -10)
    c.updateMatrixWorld()
    expect(bearingOf(c, 0, 0, 10).yaw).toBeGreaterThan(0)
  })

  it('measures height as rise over the level distance, and stays finite straight above', () => {
    const c = camera()
    expect(bearingOf(c, 0, 10, 10).rise).toBeCloseTo(1, 9)
    expect(bearingOf(c, 0, -5, 10).rise).toBeCloseTo(-0.5, 9)
    expect(Number.isFinite(viewBearing(0, 3, 0).rise)).toBe(true)
    expect(viewBearing(0, 0, 0).rise).toBe(0)
  })
})

describe('which edge a target behind you is pinned to', () => {
  it('takes the side from the sign of the yaw when it has none yet', () => {
    expect(pickSide(null, 150 * DEG)).toBe('right')
    expect(pickSide(null, -150 * DEG)).toBe('left')
    expect(pickSide(null, 179.9 * DEG)).toBe('right')
    expect(pickSide(null, -179.9 * DEG)).toBe('left')
  })

  it('keeps its side while the target wobbles across straight behind, inside the band', () => {
    const inside = Math.PI - BEHIND_FLIP / 2
    expect(pickSide('right', -inside)).toBe('right')
    expect(pickSide('left', inside)).toBe('left')
    // A jitter of a few degrees either side of 180 never flips it.
    let side = pickSide(null, 178 * DEG)
    for (const yaw of [-179, 178, -177, 179.5, -178.5, 177]) side = pickSide(side, yaw * DEG)
    expect(side).toBe('right')
  })

  it('crosses once the target is past the band on the other side', () => {
    const outside = Math.PI - BEHIND_FLIP * 1.5
    expect(pickSide('right', -outside)).toBe('left')
    expect(pickSide('left', outside)).toBe('right')
  })

  it('never holds a side against a target well round to the other side', () => {
    expect(pickSide('left', 100 * DEG)).toBe('right')
    expect(pickSide('right', -100 * DEG)).toBe('left')
  })
})

describe('the height on the edge', () => {
  it('is the picture middle for a level target, higher for one above, lower for one below', () => {
    expect(backY(375, 187.5, 406, 'left', 0, 26)).toBe(406)
    expect(backY(375, 187.5, 406, 'left', 0.5, 26)).toBeLessThan(406)
    expect(backY(375, 187.5, 406, 'right', -0.5, 26)).toBeGreaterThan(406)
  })

  it('meets the chevron where a target passes the side of the camera', () => {
    // A target just beside the camera at rise r: in front, its chevron on the
    // right edge stands at cy - r * (distance to the edge), the slope its
    // projection makes there (lib/markerClear edgePlace).
    const w = 1440, cx = 720, cy = 450, inset = 26, r = 0.2
    const c = new PerspectiveCamera(55, w / 900, 0.1, 6000)
    c.lookAt(0, 0, -10)
    c.updateMatrixWorld()
    const p = new Vector3(10, 10 * r, -0.01).project(c)
    const sx = ((p.x + 1) / 2) * w
    const sy = ((1 - p.y) / 2) * 900
    const t = (w - inset - cx) / (sx - cx)
    const chevronY = cy + (sy - cy) * t
    expect(backY(w, cx, cy, 'right', r, inset)).toBeCloseTo(chevronY, 0)
  })
})

/** A marker's reach on the left edge: chevron plus a name to its right. */
const REACH: Reach = { left: -10, top: -12, right: 120, bottom: 12 }

describe('clear of the HUD', () => {
  // A phone, 375 by 812: the hotbar across the foot and the pad on the left above it.
  const hotbar: Box = { left: 8, top: 700, right: 367, bottom: 744 }
  const pad: Box = { left: 0, top: 520, right: 170, bottom: 700 }

  it('moves up out of the hotbar and the pad, to the nearest clear height', () => {
    // The band a phone's markers keep to: 12% down to 75% of the height.
    const y = clearY(690, 97, 609, 26, REACH, [hotbar, pad])
    const box = markerBox(26, y, REACH)
    expect(boxesOverlap(box, hotbar)).toBe(false)
    expect(boxesOverlap(box, pad)).toBe(false)
    expect(y).toBeLessThanOrEqual(pad.top - REACH.bottom)
  })

  it('stays where it wants to be when nothing at its edge is in the way', () => {
    expect(clearY(400, 100, 700, 26, REACH, [hotbar, pad])).toBe(400)
    // A box across the screen from it is no reason to move.
    expect(clearY(600, 100, 700, 26, REACH, [{ left: 300, top: 560, right: 375, bottom: 640 }])).toBe(600)
  })

  it('keeps to the band', () => {
    expect(clearY(5, 100, 600, 26, REACH, [])).toBe(100)
    expect(clearY(900, 100, 600, 26, REACH, [])).toBe(600)
  })

  it('never stands on the hotbar, wherever the target is, on either edge', () => {
    const f: PinFrame = { width: 375, height: 812, cx: 187.5, cy: 406, inset: 26, lo: 97, hi: 786 }
    const mirror: Reach = { left: -REACH.right, top: REACH.top, right: -REACH.left, bottom: REACH.bottom }
    for (let r = -6; r <= 6; r += 0.05) {
      for (const side of ['left', 'right'] as const) {
        const reach = side === 'right' ? mirror : REACH
        const p = pinBehind(f, side, r, reach, [hotbar, pad], (_y, edgeX) => edgeX)
        expect(boxesOverlap(markerBox(p.x, p.y, reach), hotbar), `${side} rise ${r}`).toBe(false)
        expect(boxesOverlap(markerBox(p.x, p.y, reach), pad), `${side} rise ${r}`).toBe(false)
      }
    }
  })

  it('points out of the screen on its side', () => {
    const f: PinFrame = { width: 375, height: 812, cx: 187.5, cy: 406, inset: 26, lo: 97, hi: 609 }
    expect(pinBehind(f, 'right', 0, REACH, [], (_y, x) => x)).toMatchObject({ x: 349, angle: 0 })
    expect(pinBehind(f, 'left', 0, REACH, [], (_y, x) => x)).toMatchObject({ x: 26, angle: Math.PI })
  })

  it('stands beside a side column, and clear of the HUD where it then stands', () => {
    const f: PinFrame = { width: 1440, height: 900, cx: 720, cy: 450, inset: 26, lo: 108, hi: 675 }
    // A column covering the left edge stops the slide at x = 300; a chat box sits just right of it at the middle.
    const chat: Box = { left: 290, top: 420, right: 600, bottom: 520 }
    const p = pinBehind(f, 'left', 0, REACH, [chat], (_y, edgeX) => Math.max(edgeX, 300))
    expect(p.x).toBe(300)
    expect(boxesOverlap(markerBox(p.x, p.y, REACH), chat)).toBe(false)
  })

  it('stacks markers on one edge instead of piling them up', () => {
    const f: PinFrame = { width: 375, height: 812, cx: 187.5, cy: 406, inset: 26, lo: 97, hi: 609 }
    const blocks: Box[] = []
    const placed: Box[] = []
    // Five people all level and straight behind: the same wanted height.
    for (let i = 0; i < 5; i++) {
      const p = pinBehind(f, 'left', 0, REACH, blocks, (_y, x) => x)
      const box = markerBox(p.x, p.y, REACH)
      for (const other of placed) expect(boxesOverlap(box, other)).toBe(false)
      placed.push(box)
      blocks.push(box)
    }
  })
})
