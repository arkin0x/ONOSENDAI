/**
 * followCam.test.ts - VIEW's camera behind you: where it stands, that it leaves your eye's own camera untouched to the
 * bit, that its lag is the same at 20 frames a second as at 60, and what it does with no room (owner, 2026-12-21: on
 * foot it stays third person, only a ship slides into first).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { FollowCam, FreeGlide, lagStep, type FollowFrame } from '../followCam'
import { clearFollowLook, followLook } from '../../lib/followLook'
import { CAMERA_NEAR } from '../camera'
import { FOLLOW_DISTANCE, FOLLOW_NEAREST, FOLLOW_ROOM } from '../../lib/followSettings'

const UP = new Vector3(0, 1, 0)
const open = (_f: Vector3, _d: Vector3, length: number): number => length
/** A wall `at` cells behind the eye, all across. */
const wall = (at: number, eye: Vector3) => (from: Vector3, dir: Vector3, length: number): number => {
  if (dir.z <= 0.2) return length
  return Math.min(length, Math.max(0, (eye.z + at - from.z) / dir.z))
}
const frame = (o: Partial<FollowFrame> = {}): FollowFrame => ({ on: true, dt: 1 / 30, shift: [0, 0, 0], up: UP, body: 0.5, zoom: 1, slidesIn: false, free: open, ...o })

function rig(): { cam: PerspectiveCamera; eye: Vector3; look: Quaternion; f: FollowCam; step: (o?: Partial<FollowFrame>) => void } {
  const cam = new PerspectiveCamera(55, 0.46, CAMERA_NEAR, 6000)
  const eye = new Vector3(3, 1, -2)
  const look = new Quaternion()
  const f = new FollowCam()
  return { cam, eye, look, f, step: (o = {}) => { f.restore(cam); cam.position.copy(eye); cam.quaternion.copy(look); f.apply(cam, frame(o)) } }
}

afterEach(clearFollowLook)

describe('looking round yourself mid-ride or mid-jump (review of #1396)', () => {
  const drawnFwd = (r: ReturnType<typeof rig>): Vector3 => new Vector3(0, 0, -1).applyQuaternion(r.cam.quaternion)
  it('a drag turns the camera about you and never you; done, it swings back behind you', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step()
    followLook.asked = true
    followLook.yaw = Math.PI / 2
    r.step()
    // Dragged right, the camera goes round to your left, as a free one does, still on you.
    expect(r.cam.position.x).toBeLessThan(r.eye.x - 3)
    expect(drawnFwd(r).x).toBeGreaterThan(0.9)
    r.f.restore(r.cam)
    expect(r.cam.quaternion.toArray()).toEqual(r.look.toArray())
    expect(r.f.head.toArray()).toEqual(r.look.toArray())
    clearFollowLook()
    let last = r.cam.position.x
    for (let i = 0; i < 60; i++) { r.step(); last = r.cam.position.x }
    expect(last).toBeCloseTo(r.eye.x, 3)
  })
  it('up and down no further than straight, with nothing kept past it', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step()
    followLook.asked = true
    for (const p of [50, -50]) {
      followLook.pitch = p
      r.step()
      expect(Math.abs(followLook.pitch)).toBeLessThan(Math.PI / 2)
      expect(Math.sign(-drawnFwd(r).y)).toBe(Math.sign(p))
      expect(new Vector3(0, 1, 0).applyQuaternion(r.cam.quaternion).y).toBeGreaterThan(0)
    }
  })
})

describe('diving and climbing straight (owner, 2026-12-25: "my sail fin seems to want to lean to the left or the right")', () => {
  const X = new Vector3(1, 0, 0)
  /** The look as the orbit makes it: `yaw` about up, then `pitch` up (radians). */
  const lookAt = (q: Quaternion, yaw: number, pitch: number): Quaternion => q.setFromAxisAngle(UP, yaw).multiply(new Quaternion().setFromAxisAngle(X, pitch))
  /** How far your heading (the ship drawn as you look: its up is the look's) is rolled in the picture, degrees. */
  const rolled = (r: ReturnType<typeof rig>): number => {
    const up = new Vector3(0, 1, 0).applyQuaternion(r.look)
    const inv = r.cam.quaternion.clone().invert()
    up.applyQuaternion(inv)
    return (Math.atan2(up.x, up.y) * 180) / Math.PI
  }
  /** Most roll over a steady turn of `rate` radians a second for a second at `pitch`, at 60 frames a second. */
  const mostRoll = (pitch: number, rate: number): number => {
    const r = rig()
    let yaw = 0.4
    lookAt(r.look, yaw, pitch)
    for (let i = 0; i < 40; i++) r.step({ dt: 1 / 60 })
    let most = 0
    for (let i = 0; i < 60; i++) { yaw += rate / 60; lookAt(r.look, yaw, pitch); r.step({ dt: 1 / 60 }); most = Math.max(most, Math.abs(rolled(r))) }
    return most
  }
  const POLE = Math.PI / 2 - 0.006

  it('straight down, turning the look leaves the ship level in the picture', () => {
    for (const pitch of [-POLE, -1.55, -1.5]) for (const rate of [1, -3]) expect(mostRoll(pitch, rate), `pitch ${pitch} rate ${rate}`).toBeLessThan(1)
  })

  it('straight up, the same', () => {
    for (const rate of [1, -3]) expect(mostRoll(POLE, rate)).toBeLessThan(1)
  })

  it('held still straight down, level, and the camera still behind you', () => {
    const r = rig()
    lookAt(r.look, 0.4, -POLE)
    for (let i = 0; i < 40; i++) r.step({ dt: 1 / 60 })
    expect(Math.abs(rolled(r))).toBeLessThan(0.1)
    expect(r.cam.position.y).toBeGreaterThan(r.eye.y + FOLLOW_DISTANCE * 0.9)
  })

  it('level, a turn still swings the camera out behind you as it lags, with no roll', () => {
    const r = rig()
    let yaw = 0
    for (let i = 0; i < 40; i++) r.step({ dt: 1 / 60 })
    for (let i = 0; i < 30; i++) { yaw += 1.2 / 60; lookAt(r.look, yaw, 0); r.step({ dt: 1 / 60 }) }
    const drawn = new Vector3(0, 0, -1).applyQuaternion(r.cam.quaternion)
    expect(yaw - Math.atan2(-drawn.x, -drawn.z)).toBeGreaterThan(0.05)
    expect(Math.abs(rolled(r))).toBeLessThan(0.1)
  })
})

describe('the glide into the free camera near a gravity well', () => {
  it('starts where the camera was drawn, ends on the free one, and leaves that one alone', () => {
    const cam = new PerspectiveCamera()
    const at = new Vector3(2, 0, 0)
    const free = { pos: new Vector3(2, 0, 8), quat: new Quaternion() }
    const from = { pos: new Vector3(4, 0, 0), quat: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.5) }
    const g = new FreeGlide()
    g.begin(from.pos, from.quat)
    let was = at.clone().add(from.pos)
    const steps: number[] = []
    for (let i = 0; i < 30; i++) {
      g.restore(cam)
      if (i > 0) expect(cam.position.toArray()).toEqual(free.pos.toArray())
      cam.position.copy(free.pos); cam.quaternion.copy(free.quat)
      g.apply(cam, at, 1 / 30)
      steps.push(cam.position.distanceTo(was))
      was = cam.position.clone()
    }
    expect(Math.max(...steps)).toBeLessThan(1.5)
    expect(cam.position.toArray()).toEqual(free.pos.toArray())
    expect(cam.quaternion.toArray()).toEqual(free.quat.toArray())
  })
  it('a hand that takes the camera meanwhile keeps it', () => {
    const cam = new PerspectiveCamera()
    const g = new FreeGlide()
    g.begin(new Vector3(4, 0, 0), new Quaternion())
    g.apply(cam, new Vector3(), 1 / 30)
    cam.position.set(1, 2, 3)
    g.restore(cam)
    expect(cam.position.toArray()).toEqual([1, 2, 3])
    g.apply(cam, new Vector3(), 1 / 30)
    expect(cam.position.toArray()).toEqual([1, 2, 3])
  })
})

describe('the camera behind you', () => {
  it('asks how far is open twice a frame in the open, not three times', () => {
    const r = rig()
    for (let i = 0; i < 40; i++) r.step()
    let asked = 0
    r.step({ free: (_f, _d, length) => { asked++; return length } })
    expect(asked).toBe(2)
  })

  it('eases out to behind and above you, looking where you look, and back into your eye', () => {
    const r = rig()
    let last = 0
    for (let i = 0; i < 40; i++) {
      r.step()
      expect(r.f.distance).toBeGreaterThanOrEqual(last - 1e-9)
      expect(r.f.distance - last).toBeLessThan(FOLLOW_DISTANCE * 0.25)
      last = r.f.distance
    }
    expect(r.f.distance).toBeCloseTo(FOLLOW_DISTANCE, 5)
    expect(r.cam.position.z).toBeGreaterThan(r.eye.z + FOLLOW_DISTANCE * 0.95)
    expect(r.cam.position.y).toBeGreaterThan(r.eye.y + 0.5)
    expect(new Vector3(0, 0, -1).applyQuaternion(r.cam.quaternion).z).toBeLessThan(-0.97)
    for (let i = 0; i < 40; i++) r.step({ on: false })
    expect(r.f.applied).toBe(false)
    expect(r.cam.position.toArray()).toEqual(r.eye.toArray())
  })

  it('says it is away on every frame of the way back that is not drawn from your eye, at 20 to 120 frames a second', () => {
    for (const fps of [20, 30, 60, 120]) {
      const r = rig()
      for (let i = 0; i < fps; i++) r.step({ dt: 1 / fps })
      let away = 0
      for (let i = 0; i < fps; i++) {
        r.step({ dt: 1 / fps, on: false })
        // What the tools rest by (store/followView.ts `away`): never false while the picture is another's than your eye's.
        expect(r.f.applied).toBe(r.cam.position.distanceTo(r.eye) > 0)
        if (r.f.applied) away++
      }
      expect(away / fps).toBeGreaterThan(0.3)
      expect(r.f.applied).toBe(false)
    }
  })

  it('gives your eye its own camera back exactly, and says it to the keys', () => {
    const r = rig()
    r.look.setFromAxisAngle(UP, 0.7)
    for (let i = 0; i < 20; i++) r.step()
    expect(r.cam.position.distanceTo(r.eye)).toBeGreaterThan(3)
    r.f.restore(r.cam)
    expect(r.cam.position.toArray()).toEqual(r.eye.toArray())
    expect(r.cam.quaternion.toArray()).toEqual(r.look.toArray())
    expect(r.f.headValid).toBe(true)
    expect(r.f.head.toArray()).toEqual(r.look.toArray())
  })

  it('lags the same behind a steady turn at 20 frames a second as at 60', () => {
    const lagAt = (fps: number): number => {
      const r = rig()
      for (let i = 0; i < fps; i++) r.step({ dt: 1 / fps })
      let yaw = 0
      for (let i = 0; i < fps; i++) { yaw += 1.2 / fps; r.look.setFromAxisAngle(UP, yaw); r.step({ dt: 1 / fps }) }
      const drawn = new Vector3(0, 0, -1).applyQuaternion(r.cam.quaternion)
      return yaw - Math.atan2(-drawn.x, -drawn.z)
    }
    expect(lagAt(20)).toBeGreaterThan(0.05)
    expect(lagAt(20)).toBeCloseTo(lagAt(60), 4)
    expect(lagStep(0.3, 0, 0, 0.1)).toBe(0.3)
  })

  it('a moved render frame is no move: nothing lags across it', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step()
    const rel = r.cam.position.clone().sub(r.eye)
    r.eye.x += 1000
    r.step({ shift: [1000, 0, 0] })
    expect(r.cam.position.clone().sub(r.eye).distanceTo(rel)).toBeLessThan(1e-6)
    r.eye.x -= 5e6
    r.step({ shift: null })
    expect(r.cam.position.clone().sub(r.eye).distanceTo(rel)).toBeLessThan(1e-6)
  })

  it('comes in at once before a wall behind, and goes back out slowly', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step()
    r.step({ free: wall(3, r.eye) })
    expect(r.cam.position.z - r.eye.z).toBeLessThanOrEqual(3 - FOLLOW_ROOM + 0.02)
    expect(r.f.near).toBe(CAMERA_NEAR)
    const inAt = r.f.distance
    r.step()
    expect(r.f.distance).toBeGreaterThan(inAt)
    expect(r.f.distance).toBeLessThan(FOLLOW_DISTANCE - 0.5)
  })

  it('on foot, no room at all still leaves it outside you, with what is between cut away up to your back', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step({ free: () => 0 })
    expect(r.f.applied).toBe(true)
    expect(r.f.distance).toBeCloseTo(0.5 + FOLLOW_NEAREST, 5)
    // The near plane is past everything behind you and short of you.
    expect(r.f.near).toBeGreaterThan(0.5)
    expect(r.f.near).toBeLessThan(r.f.distance - 0.5)
    r.step()
    expect(r.f.near).toBe(CAMERA_NEAR)
  })

  it('under a low roof with the way behind open, it gives up its height instead of coming in', () => {
    const r = rig()
    // A tunnel along the way you look: open straight back, a roof half a cell over your eye.
    const tunnel = (from: Vector3, dir: Vector3, length: number): number => (dir.y <= 1e-6 ? length : Math.min(length, Math.max(0, (r.eye.y + 0.5 - from.y) / dir.y)))
    for (let i = 0; i < 90; i++) r.step({ free: tunnel })
    expect(r.f.distance).toBeGreaterThan(FOLLOW_DISTANCE * 0.8)
    expect(r.cam.position.y).toBeLessThan(r.eye.y + 0.5)
    for (let i = 0; i < 90; i++) r.step()
    expect(r.cam.position.y).toBeGreaterThan(r.eye.y + 0.5)
  })

  it('a ship slides to your eye with no room, and back out when there is', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step({ slidesIn: true })
    expect(r.f.applied).toBe(true)
    for (let i = 0; i < 30; i++) r.step({ slidesIn: true, free: () => 0.4 })
    expect(r.f.applied).toBe(false)
    expect(r.cam.position.toArray()).toEqual(r.eye.toArray())
    for (let i = 0; i < 60; i++) r.step({ slidesIn: true })
    expect(r.f.distance).toBeCloseTo(FOLLOW_DISTANCE, 1)
  })

  it.each([0.5, 0.65, 1, 2])('and back out at any zoom, near ones too (%s)', (zoom) => {
    const r = rig()
    const ship = { slidesIn: true, body: 2, zoom }
    for (let i = 0; i < 30; i++) r.step(ship)
    const was = r.f.distance
    for (let i = 0; i < 30; i++) r.step({ ...ship, free: () => 0.4 })
    expect(r.f.applied).toBe(false)
    for (let i = 0; i < 90; i++) r.step(ship)
    expect(r.f.distance).toBeCloseTo(was, 1)
  })

  it('RECALL comes back from where the free camera was, not through your eyes; from afar it is there at once', () => {
    const r = rig()
    r.f.recall(new Vector3(10, 4, 0), new Quaternion())
    r.step({ dt: 1 / 60 })
    expect(r.cam.position.distanceTo(r.eye.clone().add(new Vector3(10, 4, 0)))).toBeLessThan(1)
    for (let i = 0; i < 60; i++) { r.step(); expect(r.cam.position.distanceTo(r.eye)).toBeGreaterThan(3) }
    r.f.recall(null)
    r.step()
    expect(r.f.distance).toBeCloseTo(FOLLOW_DISTANCE, 5)
  })

  for (const slidesIn of [false, true]) {
    it(`VIEW pressed during RECALL's glide goes on from the camera as drawn, into your eye, and back again (${slidesIn ? 'a ship' : 'on foot'})`, () => {
      const r = rig()
      const turned = new Quaternion().setFromAxisAngle(UP, 2)
      const still = (o: Partial<FollowFrame> = {}): number => {
        const was = r.cam.position.clone(), quat = r.cam.quaternion.clone()
        r.step({ dt: 1 / 120, slidesIn, ...o })
        // No jump, in place or in turn, on any frame.
        expect(r.cam.position.distanceTo(was)).toBeLessThan(1.2)
        expect(r.cam.quaternion.angleTo(quat)).toBeLessThan(0.3)
        return r.cam.position.distanceTo(r.eye)
      }
      r.f.recall(new Vector3(10, 4, 0), turned)
      r.step({ dt: 1 / 120, slidesIn })
      for (let i = 0; i < 12; i++) still()
      let from = r.cam.position.distanceTo(r.eye)
      expect(from).toBeLessThan(10)
      // In: only ever nearer, till it is your eye's own camera to the bit.
      for (let i = 0; i < 12; i++) { const d = still({ on: false }); expect(d).toBeLessThanOrEqual(from + 1e-9); from = d }
      expect(r.f.applied).toBe(true)
      // And VIEW once more on the way: out behind you, from there.
      for (let i = 0; i < 12; i++) still()
      for (let i = 0; i < 240; i++) still({ on: false })
      expect(r.f.applied).toBe(false)
      expect(r.f.distance).toBe(0)
      expect(r.cam.position.toArray()).toEqual(r.eye.toArray())
      expect(r.cam.quaternion.toArray()).toEqual(r.look.toArray())
      // Nothing of it is left: VIEW opens from your eye as ever.
      expect(still()).toBeLessThan(0.5)
      for (let i = 0; i < 240; i++) still()
      expect(r.f.distance).toBeCloseTo(FOLLOW_DISTANCE, 1)
    })
  }

  it('RECALL of a ship with no room behind goes to your eye, not nowhere', () => {
    const r = rig()
    r.f.recall(new Vector3(10, 4, 0), new Quaternion())
    for (let i = 0; i < 120; i++) r.step({ slidesIn: true, free: () => 0.4 })
    expect(r.f.applied).toBe(false)
    expect(r.cam.position.toArray()).toEqual(r.eye.toArray())
  })
})

describe("a ground vehicle's glide between the seat and behind (chase.glide; owner, 2026-12-31: \"not smooth\")", () => {
  const glide = { ms: 450, arc: 0.6 }
  /** The camera from the eye, after each frame of `n` at `dt`, VIEW `on`. */
  const run = (r: ReturnType<typeof rig>, n: number, on: boolean, up = UP, dt = 1 / 60): Vector3[] => {
    const out: Vector3[] = []
    for (let i = 0; i < n; i++) { r.step({ on, dt, glide, up, level: 0, nearest: 2.6, slidesIn: true }); out.push(r.cam.position.clone().sub(r.eye)) }
    return out
  }
  it('takes its time, eased at both ends, and arcs up and over: always over the straight way, highest at its middle', () => {
    const r = rig()
    const way = run(r, 40, true)
    const end = way[way.length - 1]
    // 0.45 s: 27 frames at 60 a second; there by then, moving until then.
    expect(way[26].distanceTo(end)).toBeLessThan(1e-3)
    expect(way[20].distanceTo(end)).toBeGreaterThan(0.05)
    // Eased: the first and last steps the shortest.
    const steps = way.slice(0, 27).map((p, i) => p.distanceTo(i ? way[i - 1] : new Vector3()))
    expect(steps[0]).toBeLessThan(steps[13] / 5)
    expect(steps[26]).toBeLessThan(steps[13] / 5)
    // Over the straight line from the eye to the end, by up to the arc, at its middle; it rises before it goes back.
    const over = way.slice(0, 27).map((p) => { const t = Math.max(0, Math.min(1, p.dot(end) / end.lengthSq())); return p.y - end.y * t })
    for (const h of over) expect(h).toBeGreaterThanOrEqual(-1e-6)
    expect(Math.max(...over)).toBeGreaterThan(0.4)
    // Steeply up from the eye: more than half as far up as back, the first frames.
    for (const p of way.slice(1, 4)) expect(p.y).toBeGreaterThan(0.5 * Math.abs(p.z))
    expect(r.f.share).toBe(1)
  })
  it('pressed again on the way, it turns back from where the camera is, with no jump', () => {
    const r = rig()
    const out = run(r, 12, true)
    const most = Math.max(...out.map((p, i) => (i ? p.distanceTo(out[i - 1]) : 0)))
    const back = run(r, 30, false)
    // No step back longer than the longest step out was.
    expect(back[0].distanceTo(out[out.length - 1])).toBeLessThan(most * 1.05)
    for (let i = 1; i < back.length; i++) expect(back[i].distanceTo(back[i - 1])).toBeLessThan(most * 1.05)
    expect(back[back.length - 1].length()).toBeLessThan(1e-6)
    expect(r.f.applied).toBe(false)
  })
  it('upside down (a loop, a tube) it lifts along your up, the bike\'s, never the world\'s', () => {
    const r = rig()
    r.look.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI)
    const down = new Vector3(0, -1, 0)
    const way = run(r, 13, true, down)
    expect(way[12].y).toBeLessThan(-0.3)
  })
})
