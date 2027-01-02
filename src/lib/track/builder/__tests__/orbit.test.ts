import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import {
  ORBIT_HOME, OrbitGestures, PITCH_MAX, PITCH_MIN, ZOOM_MAX, ZOOM_MIN, TILT_PER_PX, clampPitch, clampZoom, glideHome, isHome, orbitEye,
  orbitTarget, picksOnLift, pinchZoom, turnBy, twoFingerStep, wrapYaw,
} from '../orbit'

const home = () => ({ ...ORBIT_HOME })
// An open end on a level deck running along course -Z (the builder's socket frame), its up +Y, its right +X.
const T = new Vector3(0, 0, -1), U = new Vector3(0, 1, 0), R = new Vector3().crossVectors(T, U)

describe('the builder camera\'s tilt limits', () => {
  it('from nearly straight down to just under the deck\'s level, never over the top', () => {
    expect(PITCH_MAX).toBeLessThan(Math.PI / 2)
    expect(PITCH_MAX).toBeGreaterThan(1.4)
    expect(PITCH_MIN).toBeLessThan(0)
    expect(PITCH_MIN).toBeGreaterThan(-0.3)
    expect(clampPitch(3)).toBe(PITCH_MAX)
    expect(clampPitch(-3)).toBe(PITCH_MIN)
    expect(clampPitch(0.4)).toBe(0.4)
  })
  it('a long drag down stops nearly straight above, a long drag up just under the deck', () => {
    const o = home()
    turnBy(o, 0, 5000)
    expect(o.pitch).toBe(PITCH_MAX)
    turnBy(o, 0, -5000)
    expect(o.pitch).toBe(PITCH_MIN)
  })
  it('zoom stays within its range', () => {
    expect(clampZoom(100)).toBe(ZOOM_MAX)
    expect(clampZoom(0.01)).toBe(ZOOM_MIN)
  })
})

describe('gestures', () => {
  it('sideways turns, up and down tilts: a drag right turns left round the target, a drag down lifts the camera', () => {
    const o = home()
    turnBy(o, 100, 0)
    expect(o.yaw).toBeLessThan(0)
    expect(o.pitch).toBe(ORBIT_HOME.pitch)
    const o2 = home()
    turnBy(o2, 0, 40)
    expect(o2.yaw).toBe(0)
    expect(o2.pitch).toBeCloseTo(ORBIT_HOME.pitch + 40 * TILT_PER_PX)
  })
  it('two fingers together: their middle\'s move is the drag, their spread stays (no zoom)', () => {
    const st = twoFingerStep([100, 300], [200, 300], [100, 260], [200, 260])
    expect(st.dx).toBe(0)
    expect(st.dy).toBe(-40)
    expect(st.spread).toBe(100)
  })
  it('a pinch alone: the middle stays put, the spread grows, and the camera comes nearer', () => {
    const st = twoFingerStep([100, 300], [200, 300], [80, 300], [220, 300])
    expect(st.dx).toBe(0)
    expect(st.dy).toBe(0)
    expect(pinchZoom(1, 100, st.spread)).toBeCloseTo(100 / 140)
    expect(pinchZoom(1, 100, 0)).toBe(1)
    expect(pinchZoom(1, 0, 50)).toBe(1)
  })
  it('only the primary press picks a piece when it lifts: a right or middle click is the camera\'s', () => {
    expect(picksOnLift({ pointerType: 'mouse', button: 0 })).toBe(true)
    expect(picksOnLift({ pointerType: 'touch', button: 0 })).toBe(true)
    expect(picksOnLift({ pointerType: 'mouse', button: 2 })).toBe(false)
    expect(picksOnLift({ pointerType: 'mouse', button: 1 })).toBe(false)
  })
})

describe('the orbit target and the camera\'s place', () => {
  it('looks at the middle of the open end and the ghost\'s far end', () => {
    const t = orbitTarget(new Vector3(), new Vector3(0, 0, 0), new Vector3(0, 10, -100), T, 60)
    expect(t.toArray()).toEqual([0, 5, -50])
  })
  it('with nothing ghosted, looks ahead of the open end along its way', () => {
    const t = orbitTarget(new Vector3(), new Vector3(0, 0, 0), new Vector3(0, 0, 0), T, 60)
    expect(t.toArray()).toEqual([0, 0, -60])
  })
  it('the default view: behind the open end and over it, d from the target', () => {
    const look = new Vector3(0, 0, -50)
    const e = orbitEye(new Vector3(), look, T, R, U, ORBIT_HOME, 200)
    expect(e.distanceTo(look)).toBeCloseTo(200)
    expect(e.z).toBeGreaterThan(look.z) // behind (the way runs -Z)
    expect(e.y).toBeCloseTo(200 * Math.sin(ORBIT_HOME.pitch))
  })
  it('turning keeps the distance and the height: it goes round the target', () => {
    const look = new Vector3(0, 0, -50)
    const a = orbitEye(new Vector3(), look, T, R, U, { yaw: 1.2, pitch: 0.5 }, 200)
    const b = orbitEye(new Vector3(), look, T, R, U, { yaw: -2.4, pitch: 0.5 }, 200)
    expect(a.distanceTo(look)).toBeCloseTo(200)
    expect(b.distanceTo(look)).toBeCloseTo(200)
    expect(a.y).toBeCloseTo(b.y)
    expect(a.x * b.x).toBeLessThan(0) // one each side
  })
  it('at the lowest tilt the camera is just under the deck\'s level', () => {
    const look = new Vector3(0, 80, -50)
    const e = orbitEye(new Vector3(), look, T, R, U, { yaw: 0, pitch: PITCH_MIN }, 200)
    expect(e.y).toBeLessThan(look.y)
    expect(e.y).toBeGreaterThan(look.y - 200 * 0.3)
  })
  it('never under the ground: raised to the floor, still at the target\'s side', () => {
    const look = new Vector3(0, 2, -50)
    const e = orbitEye(new Vector3(), look, T, R, U, { yaw: 0, pitch: PITCH_MIN }, 200, 4)
    expect(e.y).toBe(4)
    expect(e.z).toBeGreaterThan(look.z)
  })
  it('the tilt follows the open end\'s own up (a banked or climbing socket)', () => {
    const climb = new Vector3(0, 1, -1).normalize(), up = new Vector3(0, 1, 1).normalize(), right = new Vector3().crossVectors(climb, up)
    const look = new Vector3()
    const e = orbitEye(new Vector3(), look, climb, right, up, { yaw: 0, pitch: PITCH_MAX }, 100)
    expect(e.clone().normalize().dot(up)).toBeGreaterThan(0.99)
  })
})

describe('RECENTER', () => {
  it('knows the default view, whichever way round the turn went', () => {
    expect(isHome(home())).toBe(true)
    expect(isHome({ ...home(), yaw: Math.PI * 4 })).toBe(true)
    expect(isHome({ ...home(), yaw: 0.2 })).toBe(false)
    expect(isHome({ ...home(), pitch: PITCH_MIN })).toBe(false)
    expect(isHome({ ...home(), zoom: 2 })).toBe(false)
  })
  it('wraps a turn into (-PI, PI], the same way round', () => {
    expect(wrapYaw(Math.PI * 2 + 0.5)).toBeCloseTo(0.5)
    expect(wrapYaw(-Math.PI * 2 - 0.5)).toBeCloseTo(-0.5)
    expect(wrapYaw(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2)
  })
  it('glides back the short way, with no jump, and lands exactly on the default', () => {
    const o = { yaw: Math.PI * 6 + 2.5, pitch: PITCH_MIN, zoom: 4 }
    let prev = { yaw: wrapYaw(o.yaw), pitch: o.pitch, zoom: o.zoom }
    let done = false, frames = 0
    while (!done && frames < 600) {
      done = glideHome(o, 1 / 60)
      frames++
      expect(Math.abs(o.yaw - prev.yaw)).toBeLessThan(0.5)
      expect(Math.abs(o.pitch - prev.pitch)).toBeLessThan(0.2)
      expect(Math.abs(o.yaw)).toBeLessThanOrEqual(Math.abs(prev.yaw) + 1e-9)
      prev = { ...o }
    }
    expect(done).toBe(true)
    expect(frames).toBeLessThan(90)
    expect(o).toEqual({ ...ORBIT_HOME })
  })
})

describe('the gestures on the scene (OrbitGestures)', () => {
  const drag = (g: OrbitGestures, id: number, from: [number, number], to: [number, number], button = 0, type = 'mouse', steps = 10) => {
    g.down(id, from[0], from[1], button, type)
    for (let i = 1; i <= steps; i++) g.move(id, from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps)
    return g.lift(id)
  }
  it('a right-button drag turns and tilts round the target, and its lift picks nothing', () => {
    const o = home(), g = new OrbitGestures(o)
    expect(drag(g, 1, [500, 400], [700, 340], 2)).toBe(false)
    expect(o.yaw).toBeLessThan(-1)
    expect(o.pitch).toBeLessThan(ORBIT_HOME.pitch)
    expect(o.zoom).toBe(1)
  })
  it('a right click without a drag picks nothing; a left click does', () => {
    const o = home(), g = new OrbitGestures(o)
    g.down(1, 300, 300, 2, 'mouse')
    expect(g.lift(1)).toBe(false)
    g.down(1, 300, 300, 0, 'mouse')
    expect(g.lift(1)).toBe(true)
    expect(o).toEqual({ ...ORBIT_HOME })
  })
  it('a left-button drag and a one-finger drag still turn and tilt, and are not taps', () => {
    const o = home(), g = new OrbitGestures(o)
    expect(drag(g, 1, [300, 300], [300, 400], 0, 'mouse')).toBe(false)
    expect(o.pitch).toBeCloseTo(ORBIT_HOME.pitch + 100 * TILT_PER_PX)
    expect(drag(g, 7, [300, 300], [200, 300], 0, 'touch')).toBe(false)
    expect(o.yaw).toBeGreaterThan(0.5)
  })
  it('a press that barely moves is still a tap and leaves the camera alone', () => {
    const o = home(), g = new OrbitGestures(o)
    expect(drag(g, 1, [300, 300], [304, 303], 0, 'touch')).toBe(true)
    expect(o).toEqual({ ...ORBIT_HOME })
  })
  it('two fingers dragged together turn and tilt (no zoom); dragged up they tilt down toward the deck', () => {
    const o = home(), g = new OrbitGestures(o)
    g.down(1, 150, 400, 0, 'touch'); g.down(2, 260, 400, 0, 'touch')
    for (let i = 1; i <= 20; i++) { g.move(1, 150, 400 - i * 10); g.move(2, 260, 400 - i * 10) }
    expect(o.pitch).toBeLessThan(ORBIT_HOME.pitch - 0.7)
    expect(o.zoom).toBeCloseTo(1)
    expect(o.yaw).toBeCloseTo(0)
    expect(g.lift(1)).toBe(false)
    expect(g.lift(2)).toBe(false)
  })
  it('two fingers dragged sideways turn round the target', () => {
    const o = home(), g = new OrbitGestures(o)
    g.down(1, 150, 400, 0, 'touch'); g.down(2, 260, 400, 0, 'touch')
    for (let i = 1; i <= 20; i++) { g.move(1, 150 + i * 6, 400); g.move(2, 260 + i * 6, 400) }
    expect(o.yaw).toBeLessThan(-0.5)
    expect(o.pitch).toBe(ORBIT_HOME.pitch)
    expect(o.zoom).toBeCloseTo(1)
  })
  it('a pinch still zooms and, its middle still, does not turn the camera', () => {
    const o = home(), g = new OrbitGestures(o)
    g.down(1, 150, 400, 0, 'touch'); g.down(2, 250, 400, 0, 'touch')
    for (let i = 1; i <= 10; i++) { g.move(1, 150 - i * 5, 400); g.move(2, 250 + i * 5, 400) }
    expect(o.zoom).toBeCloseTo(0.5)
    expect(o.yaw).toBe(0)
    expect(o.pitch).toBe(ORBIT_HOME.pitch)
  })
  it('the first few pixels of two fingers together never jump the camera', () => {
    const o = home(), g = new OrbitGestures(o)
    g.down(1, 150, 400, 0, 'touch'); g.down(2, 250, 400, 0, 'touch')
    g.move(1, 150, 380) // the middle 10 px
    expect(o.pitch).toBe(ORBIT_HOME.pitch)
    g.move(2, 250, 380) // 20 px: now a turn, from here
    g.move(1, 150, 370); g.move(2, 250, 370)
    expect(o.pitch).toBeCloseTo(ORBIT_HOME.pitch - 10 * TILT_PER_PX)
  })
  it('one finger left of two carries on turning, with no jump; a third finger does nothing', () => {
    const o = home(), g = new OrbitGestures(o)
    g.down(1, 150, 400, 0, 'touch'); g.down(2, 250, 400, 0, 'touch')
    g.down(3, 200, 500, 0, 'touch')
    expect(g.move(3, 260, 560)).toBe(false)
    expect(o).toEqual({ ...ORBIT_HOME })
    g.lift(3)
    g.lift(2)
    const before = o.yaw
    g.move(1, 160, 400)
    expect(o.yaw).toBeCloseTo(before - 10 * 0.006)
    expect(g.lift(1)).toBe(false)
  })
  it('a cancelled press never picks', () => {
    const o = home(), g = new OrbitGestures(o)
    g.down(1, 300, 300, 0, 'touch')
    expect(g.lift(1, true)).toBe(false)
  })
})
