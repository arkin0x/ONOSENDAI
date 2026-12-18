/**
 * viewTap.test.ts - VIEW's tap on a touch screen (owner, 2026-12-03): the
 * snapped work plane by the camera's pitch and yaw, a tap told from a drag
 * and from an aim, far taps held to MAX_TAP_CELLS along the finger's ray, and
 * the cursor moved by whole cells through the view's axes.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  aimPoint, AIM_EDGE_PX, AIM_LIFT_PX,
  AIM_HOLD_MS, MAX_TAP_CELLS, STEEP_PITCH_DEG, TAP_SLOP_PX,
  cellsFrom, cursorMovedBy, heldAlongRay, viewTapOn, workPlaneAxis, workPlanePoint, MouseClickGesture, ViewTapGesture, type Vec3,
} from '../viewTap'
import type { ViewAxes } from '../space'

/** A camera direction `pitch` degrees below level, turned `yaw` degrees from looking down -z. */
const look = (pitch: number, yaw: number): Vec3 => {
  const p = (pitch * Math.PI) / 180, y = (yaw * Math.PI) / 180
  return [-Math.sin(y) * Math.cos(p), -Math.sin(p), -Math.cos(y) * Math.cos(p)]
}
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

describe('the work plane follows the camera', () => {
  it('lies flat when the camera looks steeply down or up, past the ruled pitch', () => {
    expect(STEEP_PITCH_DEG).toBe(45)
    expect(workPlaneAxis(look(60, 0))).toBe(1)
    expect(workPlaneAxis(look(-60, 30))).toBe(1)
    expect(workPlaneAxis(look(89, 170))).toBe(1)
    expect(workPlaneAxis(look(46, 10))).toBe(1)
  })

  it('stands upright facing the camera nearer level, snapped to the axis it faces most', () => {
    expect(workPlaneAxis(look(20, 0))).toBe(2)
    expect(workPlaneAxis(look(20, 180))).toBe(2)
    expect(workPlaneAxis(look(-30, 30))).toBe(2)
    expect(workPlaneAxis(look(10, 60))).toBe(0)
    expect(workPlaneAxis(look(44, -90))).toBe(0)
    // The yaw's 45 degrees is where the plane changes over.
    expect(workPlaneAxis(look(0, 44))).toBe(2)
    expect(workPlaneAxis(look(0, 46))).toBe(0)
  })

  it('takes any length of direction', () => {
    expect(workPlaneAxis([0, -10, -1])).toBe(1)
    expect(workPlaneAxis([0, 0, 0])).toBe(1)
  })
})

describe('where the finger meets the plane', () => {
  it('a near tap lands where the ray crosses the plane through the cursor', () => {
    // From 10 cells up, looking straight down at a point 3 cells right of the cursor.
    const p = workPlanePoint([3, 10, 0], [0, -1, 0], [0, 0, 0], 1)!
    expect(p).toEqual([3, 0, 0])
    expect(cellsFrom(p, [0, 0, 0])).toEqual([3, 0, 0])
  })

  it('an upright plane through the cursor, the camera level', () => {
    const p = workPlanePoint([0, 0, 12], [0.2, 0.1, -1], [0, 0, 0], 2)!
    expect(p[2]).toBeCloseTo(0)
    expect(cellsFrom(p, [0, 0, 0])).toEqual([2, 1, 0])
  })

  it('a far tap is held to MAX_TAP_CELLS from the cursor, along the finger\'s ray', () => {
    // Nearly level over a flat plane: the ray meets it hundreds of cells off.
    const o: Vec3 = [0, 2, 10]
    const d: Vec3 = [0, -0.004, -1]
    const p = workPlanePoint(o, d, [0, 0, 0], 1)!
    expect(dist(p, [0, 0, 0])).toBeCloseTo(MAX_TAP_CELLS, 5)
    // On the ray: the same direction from the eye.
    const t = (p[2] - o[2]) / d[2]
    expect(p[0]).toBeCloseTo(o[0] + d[0] * t)
    expect(p[1]).toBeCloseTo(o[1] + d[1] * t)
  })

  it('a ray that never meets the plane ahead (looking away, or along it) is held along the ray too', () => {
    const up = workPlanePoint([0, 2, 10], [0, 0.3, -1], [0, 0, 0], 1)!
    expect(dist(up, [0, 0, 0])).toBeCloseTo(MAX_TAP_CELLS, 5)
    const along = workPlanePoint([0, 0, 10], [1, 0, 0], [0, 0, 0], 2)!
    expect(dist(along, [0, 0, 0])).toBeCloseTo(MAX_TAP_CELLS, 5)
  })

  it('an eye further off than the cap: held on the plane toward the hit', () => {
    const p = workPlanePoint([0, 500, 0], [0.9, -0.1, 0], [0, 0, 0], 1)!
    expect(p[1]).toBeCloseTo(0)
    expect(dist(p, [0, 0, 0])).toBeCloseTo(MAX_TAP_CELLS, 5)
    expect(heldAlongRay([0, 500, 0], [1, 0, 0], [0, 0, 0], MAX_TAP_CELLS, Infinity)).toBeNull()
  })
})

describe('the cursor moves by whole cells through the view\'s axes', () => {
  const at = { x: 1000n, y: 2000n, z: 3000n }
  const level: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
  const turned: ViewAxes = { right: { axis: 'z', dir: -1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'x', dir: 1 } }

  it('one render cell is one cell of the zoom', () => {
    expect(cursorMovedBy(at, [3, 0, -2], level, 0)).toEqual({ x: 1003n, y: 2000n, z: 2998n })
    expect(cursorMovedBy(at, [1, 1, 0], level, 4)).toEqual({ x: 1016n, y: 2016n, z: 3000n })
  })

  it('a turned view maps right, up and out onto its own axes', () => {
    expect(cursorMovedBy(at, [2, 1, 1], turned, 0)).toEqual({ x: 1001n, y: 2001n, z: 2998n })
  })

  it('a finer step snaps finer, and never past the axis\'s ends', () => {
    expect(cursorMovedBy(at, [1, 0, 0], level, 4, 2)).toEqual({ x: 1016n, y: 2000n, z: 3000n })
    expect(cursorMovedBy({ x: 1n, y: 0n, z: 0n }, [-5, 0, 0], level, 0)).toEqual({ x: 0n, y: 0n, z: 0n })
  })
})

describe('a tap, a drag and an aim', () => {
  it('a quick lift that never moved past the slop is a tap', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0)
    expect(g.showing).toBe(true)
    g.move(1, 100 + TAP_SLOP_PX - 1, 100, 50)
    expect(g.up(1, 100 + TAP_SLOP_PX - 1, 100, 120)).toBe('tap')
    expect(g.showing).toBe(false)
  })

  it('a move past the slop is an orbit: no ghost, no tap', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0)
    g.move(1, 100, 100 + TAP_SLOP_PX + 1, 40)
    expect(g.phase).toBe('orbit')
    expect(g.showing).toBe(false)
    g.move(1, 100, 100, 80)
    expect(g.up(1, 100, 100, 120)).toBeNull()
  })

  it('a drag whose first moves come late (the page busy a moment) is still a drag, by the moves\' own times', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0)
    // A frame ran first and took the press for an aim...
    g.tick(AIM_HOLD_MS + 50)
    expect(g.aiming).toBe(true)
    // ...but the move it was waiting on was stamped before the hold was up.
    g.move(1, 100, 140, 120)
    expect(g.phase).toBe('orbit')
    expect(g.up(1, 100, 200, AIM_HOLD_MS + 200)).toBeNull()
  })

  it('a quick tap a late frame took for an aim is still a tap, by the lift\'s own time (owner, 2026-12-07: a star tapped only moved the cursor)', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0)
    // The page stalled: the first frame after the press runs well past the hold...
    g.tick(AIM_HOLD_MS + 50)
    expect(g.aiming).toBe(true)
    // ...but the lift was stamped 100ms after the press.
    expect(g.up(1, 100, 100, 100)).toBe('tap')
  })

  it('still while within the slop of where it landed, held or not; not once it slid away, even when it lifts there', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0)
    g.tick(AIM_HOLD_MS + 10)
    g.move(1, 100 + TAP_SLOP_PX - 1, 100, AIM_HOLD_MS + 20)
    expect(g.still).toBe(true)
    g.move(1, 160, 100, AIM_HOLD_MS + 40)
    expect(g.still).toBe(false)
    expect(g.up(1, 160, 100, AIM_HOLD_MS + 60)).toBe('aim')
    expect(g.still).toBe(false)
  })

  it('held still, it aims: then a slide moves the ghost, and the lift places', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0)
    g.tick(AIM_HOLD_MS - 1)
    expect(g.aiming).toBe(false)
    g.tick(AIM_HOLD_MS)
    expect(g.aiming).toBe(true)
    g.move(1, 180, 140, AIM_HOLD_MS + 100)
    expect(g.aiming).toBe(true)
    expect([g.x, g.y]).toEqual([180, 140])
    expect(g.up(1, 190, 150, AIM_HOLD_MS + 200)).toBe('aim')
  })

  it('a second finger makes it the camera\'s, and a cancel places nothing', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0)
    g.down(2, 200, 100, 30)
    expect(g.showing).toBe(false)
    expect(g.up(1, 100, 100, 60)).toBeNull()
    expect(g.up(2, 200, 100, 60)).toBeNull()
    g.down(3, 100, 100, 100)
    expect(g.up(3, 100, 100, 150, true)).toBeNull()
  })
})

describe('a finger held on the HUD', () => {
  it('makes a press on the scene a stray: no ghost, no tap, until it lifts', () => {
    const g = new ViewTapGesture()
    g.hudDown(7)
    g.down(1, 100, 100, 0)
    expect(g.showing).toBe(false)
    expect(g.up(1, 100, 100, 60)).toBeNull()
    g.hudUp(7)
    g.down(2, 100, 100, 100)
    expect(g.up(2, 100, 100, 150)).toBe('tap')
  })

  it('landing while a finger is on the scene ends that press as nothing', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0)
    g.hudDown(7)
    expect(g.up(1, 100, 100, 60)).toBeNull()
    g.down(2, 100, 100, AIM_HOLD_MS + 100)
    g.tick(AIM_HOLD_MS * 3)
    expect(g.aiming).toBe(false)
    // The page losing focus lets every finger go.
    g.reset()
    g.down(3, 100, 100, 2000)
    expect(g.up(3, 100, 100, 2050)).toBe('tap')
  })
})

describe('a lift the page swallows never leaves a finger held', () => {
  it('a card\'s backdrop tapped shut (its lift stopped before the scene hears it): the next lone tap on the scene still places', () => {
    const g = new ViewTapGesture()
    // The shard tapped twice: its card opens.
    g.down(1, 100, 100, 0, true)
    expect(g.up(1, 100, 100, 50)).toBe('tap')
    g.down(2, 100, 100, 200, true)
    expect(g.up(2, 100, 100, 250)).toBe('tap')
    // The backdrop: a press off the scene, its lift swallowed (lib/tapGuard.ts), so no hudUp ever comes.
    g.hudDown(3)
    // The next tap in VIEW, the only finger on the glass: a tap again.
    g.down(4, 120, 140, 900, true)
    expect(g.showing).toBe(true)
    expect(g.up(4, 120, 140, 960)).toBe('tap')
  })

  it('nor a scene press whose lift never came', () => {
    const g = new ViewTapGesture()
    g.down(1, 100, 100, 0, true)
    // No up for 1. A lone finger later:
    g.down(2, 300, 300, 5000, true)
    expect(g.up(2, 300, 300, 5050)).toBe('tap')
  })

  it('a finger really held on the HUD still makes a second finger on the scene a stray (that one is not the primary)', () => {
    const g = new ViewTapGesture()
    g.hudDown(3)
    g.down(4, 100, 100, 0, false)
    expect(g.up(4, 100, 100, 50)).toBeNull()
  })
})

describe('when a tap moves the cursor', () => {
  const s = (o: Partial<{ walking: boolean; viewing: boolean; drive: boolean }> = {}) => ({ walking: o.walking ?? false, viewing: () => o.viewing ?? true, canDrive: () => o.drive ?? true })
  const on = { finger: true, building: false, scanning: false, region: false, tv: false }
  it('VIEW with a finger, the cursor free to drive', () => {
    expect(viewTapOn(s(), on)).toBe(true)
  })
  it('never with a mouse, nor outside VIEW, nor in BUILD, WALK, region picking or TV; with SCAN on, yes (a visor of VIEW\'s)', () => {
    expect(viewTapOn(s(), { ...on, finger: false })).toBe(false)
    expect(viewTapOn(s({ viewing: false }), on)).toBe(false)
    expect(viewTapOn(s({ walking: true }), on)).toBe(false)
    expect(viewTapOn(s({ drive: false }), on)).toBe(false)
    expect(viewTapOn(s(), { ...on, building: true })).toBe(false)
    expect(viewTapOn(s(), { ...on, scanning: true })).toBe(true)
    expect(viewTapOn(s(), { ...on, region: true })).toBe(false)
    expect(viewTapOn(s(), { ...on, tv: true })).toBe(false)
  })
})

describe('a held aim points over the thumb (owner, 2026-12-03: "offset it upward about 50 or 75 pixels")', () => {
  it('a held touch aims AIM_LIFT_PX above the finger, between 50 and 75', () => {
    expect(AIM_LIFT_PX).toBeGreaterThanOrEqual(50)
    expect(AIM_LIFT_PX).toBeLessThanOrEqual(75)
    expect(aimPoint(200, 500, true)).toEqual({ x: 200, y: 500 - AIM_LIFT_PX })
    expect(aimPoint(200, 500, true, 40)).toEqual({ x: 200, y: 500 - AIM_LIFT_PX })
  })

  it('near the top edge the lift shrinks so the aim stays on the scene, and never goes below the finger', () => {
    expect(aimPoint(10, 30, true)).toEqual({ x: 10, y: AIM_EDGE_PX })
    expect(aimPoint(10, 70, true, 40)).toEqual({ x: 10, y: 40 + AIM_EDGE_PX })
    expect(aimPoint(10, 4, true)).toEqual({ x: 10, y: 4 })
  })

  it('a tap, or a press not yet held, keeps the finger\'s own point', () => {
    expect(aimPoint(200, 500, false)).toEqual({ x: 200, y: 500 })
    expect(aimPoint(200, 30, false, 40)).toEqual({ x: 200, y: 30 })
  })
})

describe('the scene uses the lifted point for held aims only', () => {
  const LAYER = readFileSync(new URL('../../scene/ViewTapLayer.tsx', import.meta.url), 'utf8')
  it('a tap places at the finger; a held aim places at the lifted point; the frame aims the ghost the same way', () => {
    expect(LAYER).toContain("if (end === 'tap') {\n        const aim = aimViewTap(st.camera, surface, e.clientX, e.clientY, st.internal.interaction)")
    expect(LAYER).toContain('const lifted = aimPoint(e.clientX, e.clientY, true, surface.getBoundingClientRect().top)')
    expect(LAYER).toContain('placeViewCursor(held.position)')
    expect(LAYER).toContain('const p = aimPoint(g.x, g.y, on && g.aiming, top)')
    // A mouse press never reaches the finger's gesture (no grid, no ghost, no aim): its click is told apart below.
    expect(LAYER).toContain("if (e.pointerType !== 'touch') { if (e.isPrimary) g.reset(); if (e.pointerType === 'mouse') viewTap.mouse.down(e.clientX, e.clientY, e.button); return }")
  })

  it('a mouse\'s click leaves its cell waiting for the page\'s tap, as a finger\'s tap does (owner, 2026-12-18)', () => {
    expect(LAYER).toContain("if (!viewTap.mouse.up(e.clientX, e.clientY, e.button, e.type === 'pointercancel') || !viewClickNow()) return")
  })
})

describe('a mouse\'s click in VIEW, told from the camera\'s drag (owner, 2026-12-18: "clicking somewhere with the mouse does not put my cursor there. it should, just like tapping does")', () => {
  it('the left button let go where it went down is a click, however long it was held (a mouse never aims)', () => {
    const m = new MouseClickGesture()
    m.down(100, 100, 0)
    expect(m.up(100 + TAP_SLOP_PX, 100, 0)).toBe(true)
    m.down(100, 100, 0)
    expect(m.up(101, 99, 0)).toBe(true)
  })

  it('moved past the slop it was the orbit\'s drag: no click', () => {
    const m = new MouseClickGesture()
    m.down(100, 100, 0)
    expect(m.up(100 + TAP_SLOP_PX + 1, 100, 0)).toBe(false)
  })

  it('the right or middle button (the pan, the zoom), a cancel, or a let-go with no press on the scene: no click', () => {
    const m = new MouseClickGesture()
    m.down(100, 100, 2)
    expect(m.up(100, 100, 2)).toBe(false)
    m.down(100, 100, 1)
    expect(m.up(100, 100, 1)).toBe(false)
    m.down(100, 100, 0)
    expect(m.up(100, 100, 0, true)).toBe(false)
    expect(m.up(100, 100, 0)).toBe(false)
    m.down(100, 100, 0)
    m.clear()
    expect(m.up(100, 100, 0)).toBe(false)
  })
})
