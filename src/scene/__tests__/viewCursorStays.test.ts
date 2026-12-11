/**
 * viewCursorStays.test.ts - VIEW's cursor no longer follows the camera (owner item 58, 2026-12-10: "how about the
 * cursor doesn't automatically follow where the VIEW camera goes - it's kinda annoying how it pops in front of you. It
 * should only go to where the VIEW camera is when you hit enter or the HOP HERE button, for however long you touch it;
 * it will bring the cursor to where you are, but the cursor won't automatically follow you anymore").
 *
 * Against the real store, one frame at a time, as Scene.tsx's rig runs it (the harness viewFlyTick.test.ts uses):
 * - a fly, a rest however long, a pan and a zoom leave the cursor where it was; a zoom keeps the camera on the spot it
 *   was looking at;
 * - Enter or HOP HERE pressed (lib/viewFly.ts bringCursorDown) brings the cursor to where the old landing put it, the
 *   camera not moving; held, a fly drags it; let go, it stays where it was left;
 * - a pad press steps from the cursor, not from where the view has flown; BUILD and RECALL land nothing; recentre
 *   takes the camera back to the cursor.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { readFileSync } from 'node:fs'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { flyGesture, panGesture, viewOffset, viewRig, type RigCamera } from '../ViewFly'
import { bringCursorDown, bringCursorUp, bringingCursor, landFly, useViewFly, viewFollow } from '../../lib/viewFly'
import { EASE_BACK_MS, LAND_IDLE_MS, LAND_LERP_MS, useViewPan } from '../../lib/viewCamera'
import { ORBIT_MIN_DISTANCE } from '../camera'
import { alignedOrigin, samePosition, useCyberspace } from '../../store/useCyberspace'
import { switchMode } from '../../store/padMode'
import { useBuilder } from '../../store/useBuilder'
import { originShift, placeCentre, type Position } from '../../lib/space'

const cs = () => useCyberspace.getState()
const DT = 1 / 60

/** The rig as Scene.tsx drives it (viewFlyTick.test.ts's harness): the offset's frame, the frame shift, the offset applied. */
class Harness {
  cam: RigCamera = { position: new Vector3(0, 0, 10), target: new Vector3(), quaternion: new Quaternion(), fov: 55, heightPx: 800 }
  follow = new Vector3()
  private aim = new Vector3()
  private origin: Position | null = null
  private scale = -1

  frame(dt = DT): void {
    viewRig.before(this.cam, dt)
    const s = cs()
    const o = alignedOrigin(s.anchor, s.scaleExp)
    let shift: [number, number, number] | null = null
    if (this.origin && this.scale === s.scaleExp) {
      shift = originShift(this.origin, o, s.scaleExp, s.axes())
      this.cam.position.x += shift[0]; this.cam.position.y += shift[1]; this.cam.position.z += shift[2]
      this.follow.x += shift[0]; this.follow.y += shift[1]; this.follow.z += shift[2]
    }
    const zoomed = this.scale !== s.scaleExp
    const wasScale = this.scale
    this.origin = o
    this.scale = s.scaleExp
    const [x, y, z] = s.cursorOffset()
    this.aim.set(x, y, z)
    viewRig.apply(this.aim, shift, this.cam.position, this.follow, zoomed && wasScale >= 0)
    this.cam.position.add(this.aim).sub(this.follow)
    this.follow.copy(this.aim)
    this.cam.target.copy(this.follow)
  }

  run(ms: number): void {
    for (let t = 0; t < ms - 1e-9; t += DT * 1000) this.frame()
  }

  orbit(): Vector3 {
    return this.cam.position.clone().sub(this.cam.target)
  }

  cursorAt(): Vector3 {
    const [x, y, z] = cs().cursorOffset()
    return new Vector3(x, y, z)
  }
}

/** Frames until a let-go fly's coast has stopped. */
const coast = (): void => { for (let i = 0; viewOffset.moving && i < 600; i++) h.frame() }

/** Fly forward for `ms`, let go, and let the coast stop. */
const flyFor = (ms: number): void => {
  useViewFly.getState().setButton(1)
  h.run(ms)
  useViewFly.getState().setButton(0)
  coast()
}

/** The gibson the view centres on now, at the zoom on show (what the old landing would have written). */
const viewSpot = (): Position => {
  const s = cs()
  const axes = s.axes()
  const out = { ...s.cursor }
  const flown = { x: 0, y: 0, z: 0 }
  flown[axes.right.axis] += viewOffset.fx * axes.right.dir
  flown[axes.up.axis] += viewOffset.fy * axes.up.dir
  flown[axes.out.axis] += viewOffset.fz * axes.out.dir
  for (const k of ['x', 'y', 'z'] as const) out[k] = s.cursor[k] + BigInt(Math.round(flown[k] * 2 ** s.scaleExp))
  return out
}

let h: Harness
beforeEach(() => {
  viewFollow.cursor = false
  useCyberspace.setState({ scaleExp: 0 })
  useViewFly.setState({ button: 0, pad: 0, key: 0, touch: 0, strafe: 0, vert: 0 })
  flyGesture.clear()
  panGesture.clear()
  viewRig.reset()
  bringCursorUp()
  h = new Harness()
})
afterEach(() => {
  bringCursorUp()
  useViewFly.setState({ button: 0, pad: 0, key: 0, touch: 0 })
  panGesture.clear()
  useBuilder.getState().exit()
  cs().clearFocus()
  if (cs().walking) useCyberspace.setState({ walking: false })
  viewRig.reset()
})

describe('the cursor stays where it was left (owner item 58)', () => {
  it('is the default: viewFollow.cursor is off as shipped', () => {
    const src = readFileSync(new URL('../../lib/viewFly.ts', import.meta.url), 'utf8')
    expect(src).toMatch(/export const viewFollow = \{ cursor: false \}/)
  })

  it('a fly and a long rest: the cursor never moves and the camera stays where the fly stopped', () => {
    cs().viewHere()
    h.frame()
    const from = cs().cursor
    flyFor(1500)
    const cam = h.cam.position.clone()
    const target = h.cam.target.clone()
    // Far past the old landing's wait and glide.
    h.run(LAND_IDLE_MS + LAND_LERP_MS + 2000)
    expect(cs().cursor).toBe(from)
    expect(h.cam.position.distanceTo(cam)).toBeLessThan(1e-9)
    expect(h.cam.target.distanceTo(target)).toBeLessThan(1e-9)
    // The view is still flown off the cursor, which HOP HERE reads to stand ready (hud/TouchControls.tsx).
    expect(viewOffset.flown).toBe(true)
    expect(useViewFly.getState().flown).toBe(true)
    // The view still centres just ahead of the camera, as it did before.
    expect(h.orbit().length()).toBeCloseTo(ORBIT_MIN_DISTANCE, 9)
  })

  it('a pan leaves the cursor where it was', () => {
    cs().viewHere()
    h.frame()
    const from = cs().cursor
    panGesture.down(1, 100, 400); panGesture.down(2, 300, 400)
    for (let i = 1; i <= 10; i++) { panGesture.move(1, 100 + i * 20, 400); panGesture.move(2, 300 + i * 20, 400) }
    h.frame()
    panGesture.up(1); panGesture.up(2)
    h.run(1000)
    expect(cs().cursor).toBe(from)
  })

  it('a zoom after a fly leaves the cursor where it was and keeps the camera on the spot it was looking at', () => {
    cs().viewHere()
    h.frame()
    const from = cs().cursor
    flyFor(1000)
    const spot = viewSpot()
    const orbit = h.orbit()
    cs().adjustScale(1)
    h.frame()
    expect(cs().cursor).toBe(from)
    expect(viewOffset.flown).toBe(true)
    // The view centres where it did, now in cells twice the size: within a cell of the new zoom on every axis.
    const s = cs()
    const origin = alignedOrigin(s.anchor, s.scaleExp)
    const want = placeCentre(spot, origin, s.scaleExp, s.axes())
    expect(Math.abs(h.cam.target.x - want[0])).toBeLessThanOrEqual(1)
    expect(Math.abs(h.cam.target.y - want[1])).toBeLessThanOrEqual(1)
    expect(Math.abs(h.cam.target.z - want[2])).toBeLessThanOrEqual(1)
    // The orbit's distance and angle survive the zoom.
    expect(h.orbit().distanceTo(orbit)).toBeLessThan(1e-6)
    // And back out: still the cursor where it was, the view still off it.
    cs().adjustScale(-1)
    h.frame()
    h.run(500)
    expect(cs().cursor).toBe(from)
    expect(viewOffset.flown).toBe(true)
  })

  it('a pad press (NUDGE, the arrow keys) steps from the cursor, not from where the view has flown', () => {
    cs().viewHere()
    h.frame()
    const from = { ...cs().cursor }
    flyFor(1000)
    const up = cs().axes().up
    cs().moveCursor({ axis: up.axis, dir: up.dir as 1 | -1 })
    const to = cs().cursor
    // One cell up from where it was left, nothing else changed.
    for (const k of ['x', 'y', 'z'] as const) {
      expect(to[k] - from[k]).toBe(k === up.axis ? BigInt(up.dir) : 0n)
    }
    // The camera goes back to the cursor it moved, as it always follows a moved cursor.
    h.run(EASE_BACK_MS + 100)
    expect(h.cam.target.distanceTo(h.cursorAt())).toBeLessThan(1e-6)
  })

  it('BUILD and placing are as they were: entering lands the fly where the view is, and a fly in it lands again', () => {
    cs().viewHere()
    h.frame()
    const from = cs().cursor
    flyFor(1000)
    useBuilder.getState().enter('build')
    expect(cs().cursor).not.toEqual(from)
    expect(useBuilder.getState().leftAvatar).toBe(true)
    expect(viewOffset.flown).toBe(false)
  })

  it('RECALL (landFly home) lands nothing on its way home, and the view lets go of the fly', () => {
    cs().viewHere()
    h.frame()
    const from = cs().cursor
    flyFor(1000)
    landFly(true)
    expect(cs().cursor).toBe(from)
    expect(viewOffset.flown).toBe(false)
  })

  it('VIEW left with the view flown off and the cursor on you: the cursor never passes through the flown spot, and the view comes home as RECALL brings it', () => {
    cs().viewHere()
    h.frame()
    const from = cs().cursor
    flyFor(1000)
    expect(viewOffset.flown).toBe(true)
    // Every cursor the store holds on the way out (review of #1230's phone fixes: VIEW's press went through viewToHop,
    // whose landFly() landed the cursor on the flown spot before clearFocus put it back).
    const seen: Position[] = []
    const off = useCyberspace.subscribe((s, p) => { if (s.cursor !== p.cursor) seen.push(s.cursor) })
    try { switchMode('hop') } finally { off() }
    expect(cs().viewing()).toBe(false)
    expect(seen.every((c) => samePosition(c, from))).toBe(true)
    expect(viewOffset.flown).toBe(false)
  })

  it('recentre takes the camera back to the cursor wherever it was left', () => {
    cs().viewHere()
    h.frame()
    flyFor(1000)
    expect(h.cam.target.distanceTo(h.cursorAt())).toBeGreaterThan(5)
    expect(viewRig.recentre()).toBe(true)
    h.run(EASE_BACK_MS + 100)
    expect(viewOffset.flown).toBe(false)
    expect(h.cam.target.distanceTo(h.cursorAt())).toBeLessThan(1e-6)
  })
})

describe('Enter or HOP HERE brings it (owner item 58)', () => {
  it('a press brings the cursor to where the view centres, just ahead of the camera, and the camera does not move', () => {
    cs().viewHere()
    h.frame()
    const from = cs().cursor
    flyFor(1500)
    const cam = h.cam.position.clone()
    const target = h.cam.target.clone()
    bringCursorDown('key')
    expect(bringingCursor()).toBe(true)
    expect(cs().cursor).not.toBe(from)
    h.frame()
    // Where the old landing put it: the cell under the view's centre, within half a cell on every axis.
    const at = h.cursorAt()
    expect(Math.abs(at.x - target.x)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(at.y - target.y)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(at.z - target.z)).toBeLessThanOrEqual(0.5)
    // Neither the camera nor what it orbits moved for it, then or after.
    h.run(EASE_BACK_MS + 100)
    expect(h.cam.position.distanceTo(cam)).toBeLessThan(1e-9)
    expect(h.cam.target.distanceTo(target)).toBeLessThan(1e-9)
    expect(viewOffset.flown).toBe(false)
    bringCursorUp('key')
  })

  it('held, a fly drags the cursor along; let go, the next fly leaves it where it was left', () => {
    cs().viewHere()
    h.frame()
    flyFor(500)
    bringCursorDown('pointer')
    const brought = cs().cursor
    useViewFly.getState().setButton(1)
    h.run(800)
    // Dragged: it moved with the camera, and sits just ahead of it.
    expect(cs().cursor).not.toBe(brought)
    expect(h.cursorAt().distanceTo(h.cam.target)).toBeLessThan(1.5)
    useViewFly.getState().setButton(0)
    coast()
    h.frame()
    bringCursorUp('pointer')
    expect(bringingCursor()).toBe(false)
    const left = cs().cursor
    flyFor(1000)
    h.run(1000)
    expect(cs().cursor).toBe(left)
    expect(h.cam.target.distanceTo(h.cursorAt())).toBeGreaterThan(5)
  })

  it('a press with the view on the cursor moves nothing', () => {
    cs().viewHere()
    h.frame()
    const from = cs().cursor
    const cam = h.cam.position.clone()
    bringCursorDown('key')
    h.run(200)
    expect(cs().cursor).toBe(from)
    expect(h.cam.position.distanceTo(cam)).toBeLessThan(1e-9)
    bringCursorUp('key')
  })

  it('held through a fly\'s stop, the cursor ends just ahead of the camera, as a press brings it', () => {
    cs().viewHere()
    h.frame()
    // The first fly from VIEW orbits 10 cells out: held, the cursor rides that far ahead while flying.
    bringCursorDown('key')
    useViewFly.getState().setButton(1)
    h.run(1000)
    useViewFly.getState().setButton(0)
    coast()
    h.frame()
    expect(h.orbit().length()).toBeCloseTo(ORBIT_MIN_DISTANCE, 6)
    expect(h.cursorAt().distanceTo(h.cam.position)).toBeLessThan(ORBIT_MIN_DISTANCE + Math.sqrt(3) / 2)
    bringCursorUp('key')
  })

  it('where a press would bring it is told (HOP HERE, the recenter button) only while the view is a cell or more off the cursor', () => {
    cs().viewHere()
    h.frame()
    expect(useViewFly.getState().bringTo).toBeNull()
    expect(useViewPan.getState().panned).toBe(false)
    // The view flown under half a cell off the cursor: still the cursor's cell, nothing to bring.
    viewOffset.setFlown(0.3, 0, 0)
    h.frame()
    expect(viewOffset.flown).toBe(true)
    expect(useViewFly.getState().bringTo).toBeNull()
    expect(useViewPan.getState().panned).toBe(false)
    viewRig.reset()
    h.frame()
    flyFor(1000)
    h.frame()
    const to = useViewFly.getState().bringTo
    expect(to).not.toBeNull()
    expect(useViewPan.getState().panned).toBe(true)
    // The press brings it exactly there.
    bringCursorDown('key')
    expect(cs().cursor).toEqual(to)
    bringCursorUp('key')
    h.frame()
    expect(useViewFly.getState().bringTo).toBeNull()
    expect(useViewPan.getState().panned).toBe(false)
  })

  it('one hand lifting does not end the other\'s hold', () => {
    bringCursorDown('key')
    bringCursorUp('pointer')
    expect(bringingCursor()).toBe(true)
    bringCursorUp('key')
    expect(bringingCursor()).toBe(false)
  })
})
