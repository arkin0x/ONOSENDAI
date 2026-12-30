/**
 * follow.test.ts - riding the test course at 128 g/s (lib/track/follow.ts): along every kind of piece, round the loop
 * and up the wall, across every joint, over an edge onto the underside, off the kicker onto its landing, and a whole lap
 * timed by its gate (lib/track/lap.ts). Plain numbers: nothing here is drawn, stored or sent.
 */
import { describe, expect, it } from 'vitest'
import { appendFileSync } from 'node:fs'
import { meridianCourse, type Placed } from '../course'
import { freshRider, placeRider, stepRider, type RideInput, type Rider } from '../follow'
import { steerRate } from '../../ships/ground/ride'
import { HORNET } from '../../ships/shipDef'
import { CourseIndex, frameAt, freshFrame, freshSurf, surfAt } from '../surface'
import { edgeL, edgeR } from '../pieces'
import { crossCheck, crossStart, freshLaps, lapNow, lapText, dropLap } from '../lap'
import { LANE_CAPTURE, laneAcrossShare, lanePull, laneSpeedShare, laneStrength } from '../lane'

const course = meridianCourse()
const index = new CourseIndex(course.placed)
const DT = 1 / 30
const full = (o: Partial<RideInput> = {}): RideInput => ({ target: 128, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: true, laneStrength: 1, jump: 0, ...o })
const piece = (id: string, nth = 0): Placed => course.placed.filter((q) => q.def.id === id)[nth]
const S = freshSurf()

/** Ride from `s` on a piece at 128 for `seconds`, checking every frame; returns what happened. */
function ride(start: Placed, s: number, seconds: number, input: (r: Rider) => Partial<RideInput> = () => ({})) {
  const r = freshRider()
  placeRider(course, r, start.index, s)
  r.v = 128
  const seen = { pieces: new Set<string>(), maxStep: 0, offSurface: 0, minUpY: 1, air: 0, events: [] as string[], faces: new Set<string>(), wallUp: 0 }
  let was = [...r.at]
  for (let t = 0; t < seconds; t += DT) {
    const ev = stepRider(course, index, r, DT, full(input(r)), t)
    for (const e of ev) seen.events.push(e.kind === 'line' ? `${e.line}${e.forward ? '' : '-back'}` : e.kind)
    if (r.mode === 'road') {
      const pl = course.placed[r.piece]
      seen.pieces.add(pl.def.id)
      seen.faces.add(r.face)
      // The drawn point is on the surface the two numbers name.
      surfAt(pl, r.face, Math.max(0, Math.min(pl.L, r.s)), r.w, S)
      seen.offSurface = Math.max(seen.offSurface, Math.hypot(S.p[0] - r.at[0], S.p[1] - r.at[1], S.p[2] - r.at[2]))
      if (pl.def.id === 'WALL') seen.wallUp = Math.max(seen.wallUp, -r.w)
    } else seen.air++
    seen.minUpY = Math.min(seen.minUpY, r.up[1])
    // Never a jump: each frame moves about the speed's distance, never more.
    seen.maxStep = Math.max(seen.maxStep, Math.hypot(r.at[0] - was[0], r.at[1] - was[1], r.at[2] - was[2]))
    was = [...r.at]
    if (ev.some((e) => e.kind === 'lost')) break
  }
  return { r, seen }
}

describe('riding at 128 g/s', () => {
  it('holds every kind of piece of the course, frame to frame, never stepping through or off it', () => {
    // From the gate's bays, a whole lap and a little more.
    const { seen, r } = ride(course.placed[course.gate], 40, 75)
    for (const q of course.placed) expect(seen.pieces.has(q.def.id), q.def.id).toBe(true)
    expect(seen.offSurface).toBeLessThan(1e-6)
    // 128 g/s at 30 frames a second is 4.27 g a frame: never more (no tunnelling, no snap at a joint).
    expect(seen.maxStep).toBeLessThan((128 * DT) * 1.02)
    expect(seen.events).not.toContain('lost')
    expect(r.mode).toBe('road')
  })

  it('goes round the loop upside down at its top and comes out on the road beyond', () => {
    const loop = piece('LOOP-96')
    const { seen, r } = ride(loop, 0, loop.L / 128 + 0.5)
    expect(seen.minUpY).toBeLessThan(-0.99)
    expect(seen.air).toBe(0)
    expect(course.placed[r.piece].index).toBe(loop.index + 1)
  })

  it('climbs the wall ride when steered onto it, glued sideways', () => {
    const wall = piece('WALL')
    let t = 0
    const { seen } = ride(wall, 72, 1.6, () => { t += DT; return { yawRate: t < 0.35 ? -1.2 : 0, push: 1 } })
    // Up past the curl: on the wall itself, its up level.
    expect(seen.wallUp).toBeGreaterThan(11 + (12 * Math.PI) / 2)
    expect(seen.air).toBe(0)
    expect(seen.offSurface).toBeLessThan(1e-6)
  })

  it('hands over at a joint with the same place across and the same heading', () => {
    const a = piece('ST-512'), r = freshRider()
    placeRider(course, r, a.index, a.L - 3)
    r.w = 4.5
    r.v = 128
    stepRider(course, index, r, DT, full({ laneOn: false }))
    expect(r.piece).toBe(a.next)
    expect(r.s).toBeCloseTo(128 * DT - 3, 3)
    expect(r.w).toBeCloseTo(4.5, 6)
    expect(r.psi).toBeCloseTo(0, 6)
  })

  it('wraps over a thick edge onto the underside and rides on, upside down', () => {
    const a = piece('ST-512', 1), r = freshRider()
    placeRider(course, r, a.index, 10)
    r.v = 64
    r.psi = 0.5
    const faces: string[] = []
    for (let i = 0; i < 40; i++) { stepRider(course, index, r, DT, full({ target: 64, laneOn: false })); faces.push(r.face) }
    expect(faces).toContain('capR')
    expect(r.face).toBe('under')
    expect(r.mode).toBe('road')
    expect(r.up[1]).toBeLessThan(-0.99)
  })

  it('leaves the kicker lip into the air and lands on its landing', () => {
    const kick = piece('KICK-10')
    const { seen, r } = ride(kick, 0, 1.6, () => ({ laneOn: true }))
    expect(seen.events.slice(0, 2)).toEqual(['air', 'land'])
    expect(seen.air).toBeGreaterThan(20)
    expect(course.placed[r.piece].def.id).not.toBe('KICK-10')
    expect(r.v).toBeGreaterThan(120)
  })

  it('falls with nothing to catch it off a blade edge and is lost (the failsafe)', () => {
    const land = piece('LAND-FLAT'), r = freshRider()
    placeRider(course, r, land.index, 4)
    r.v = 64
    r.psi = Math.PI / 2 - 0.2
    let lost = false
    for (let i = 0; i < 30 * 8 && !lost; i++) lost = stepRider(course, index, r, DT, full({ target: 64, laneOn: false })).some((e) => e.kind === 'lost')
    expect(lost).toBe(true)
  })

  it('jumps off the deck along its up and comes back down onto it', () => {
    const a = piece('ST-512', 2), r = freshRider()
    placeRider(course, r, a.index, 20)
    r.v = 128
    const kinds: string[] = []
    for (let i = 0; i < 45; i++) for (const e of stepRider(course, index, r, DT, full({ jump: i === 0 ? 25.8 : 0 }))) kinds.push(e.kind)
    expect(kinds).toEqual(['air', 'land'])
    expect(r.mode).toBe('road')
  })

  it('times a whole lap through the gate and both checkpoints in order: its length at 128 g/s', () => {
    const r = freshRider(), laps = freshLaps()
    placeRider(course, r, course.gate, course.def.startS)
    r.v = 128
    let t = 0, done: number | null = null
    for (let i = 0; i < 30 * 80 && done === null; i++) {
      for (const e of stepRider(course, index, r, DT, full(), t)) {
        if (e.kind !== 'line') continue
        if (e.line === 'start') done = crossStart(laps, e.at, course.checks.length, e.forward)
        else crossCheck(laps, course.checks.indexOf(e.piece), e.forward)
      }
      t += DT
    }
    expect(done).not.toBeNull()
    // The lane's small weave adds a little road to the centre line's.
    expect(done!).toBeGreaterThan(course.length / 128 - 0.1)
    expect(done!).toBeLessThan(course.length / 128 + 1.5)
    expect(laps.best).toBe(done)
  })
})

describe('the lap timer', () => {
  it('starts on the line, counts a lap only with every checkpoint passed in order, and keeps the best', () => {
    const l = freshLaps(70)
    expect(crossStart(l, 1, 2, true)).toBeNull()
    expect(lapNow(l, 31)).toBe(30)
    crossCheck(l, 1, true) // out of order: not counted
    crossCheck(l, 0, true); crossCheck(l, 1, true)
    expect(crossStart(l, 66, 2, true)).toBe(65)
    expect(l.best).toBe(65)
    expect(l.last).toBe(65)
    // A lap that missed a checkpoint is thrown away, and a new one starts.
    crossCheck(l, 0, true)
    expect(crossStart(l, 100, 2, true)).toBeNull()
    expect(l.last).toBe(65)
    expect(l.startedAt).toBe(100)
    // A slower lap is the last, never the best.
    crossCheck(l, 0, true); crossCheck(l, 1, true)
    expect(crossStart(l, 180, 2, true)).toBe(80)
    expect(l.best).toBe(65)
    // Backwards over a line, or off the course: nothing runs.
    crossCheck(l, 0, false)
    expect(lapNow(l, 200)).toBeNull()
    crossStart(l, 210, 2, true); dropLap(l)
    expect(l.startedAt).toBeNull()
  })

  it('writes a lap as m:ss.cc', () => {
    expect(lapText(70.59)).toBe('1:10.59')
    expect(lapText(5.004)).toBe('0:05.00')
    expect(lapText(null)).toBe('-:--.--')
  })
})

describe('LANE', () => {
  it('pulls nothing under 32 g/s, fades in to a quarter at 64, and is full at 128', () => {
    expect(laneSpeedShare(20)).toBe(0)
    expect(laneSpeedShare(32)).toBe(0)
    expect(laneSpeedShare(48)).toBeGreaterThan(0)
    expect(laneSpeedShare(48)).toBeLessThan(0.25)
    expect(laneSpeedShare(64)).toBeCloseTo(0.25, 6)
    expect(laneSpeedShare(96)).toBeCloseTo(0.5625, 6)
    expect(laneSpeedShare(128)).toBe(1)
  })

  it('reaches only near the line, with no jolt at its edges', () => {
    expect(laneAcrossShare(0.3)).toBe(0)
    expect(laneAcrossShare(LANE_CAPTURE / 2)).toBe(1)
    expect(laneAcrossShare(LANE_CAPTURE - 0.01)).toBeLessThan(0.01)
    expect(laneAcrossShare(LANE_CAPTURE + 1)).toBe(0)
  })

  it('turns you toward the line, gives way to the steering, and takes a lane\'s own strength over the vehicle\'s', () => {
    const p = lanePull(6, 128, 0, 1)
    expect(p.heading).toBeLessThan(0)
    expect(p.share).toBe(1)
    expect(lanePull(6, 128, 1, 1).share).toBe(0)
    expect(lanePull(6, 128, 0.5, 1).share).toBeCloseTo(0.5, 6)
    expect(laneStrength(1)).toBe(1)
    expect(laneStrength(1, 4)).toBe(4)
    expect(lanePull(6, 64, 0, laneStrength(1, 4)).share).toBe(1)
  })
})

describe('the guard rail (owner, 2026-12-30: hands off beat his best lap; "give me some room there")', () => {
  const g = HORNET.ground!
  const f0 = freshFrame(), f1 = freshFrame()
  /** Which way the road bends a little ahead: +1 right, -1 left, 0 straight. */
  function bend(pl: (typeof course.placed)[number], s: number): number {
    const A = frameAt(pl, Math.max(0, Math.min(pl.L, s)), f0), B = frameAt(pl, Math.max(0, Math.min(pl.L, s + 24)), f1)
    const d = B.T[0] * A.R[0] + B.T[1] * A.R[1] + B.T[2] * A.R[2]
    return Math.abs(d) < 0.02 ? 0 : Math.sign(d)
  }
  /**
   * A lap at 128 from the gate: hands off, steering to hold the middle, or racing the inside line (every bend's inside
   * lip clipped to within 0.3 g, straight again before the jump). Its time, how near the inside lip it came, or null
   * if it came off.
   */
  let lostAt = ''
  function lap(how: 'off' | 'middle' | 'apex', top = 128): { t: number; near: number } | null {
    const r = freshRider()
    placeRider(course, r, course.gate, course.def.startS)
    r.v = top
    let t = 0, start: number | null = null, near = Infinity
    for (let i = 0; i < 30 * 200; i++) {
      let push = 0
      if (how !== 'off' && r.mode === 'road' && r.face === 'top') {
        const pl = course.placed[r.piece]
        const next = pl.next !== null ? course.placed[pl.next] : null
        const jump = !!pl.def.kicker || (!!next?.def.kicker && pl.L - r.s < 250)
        let to = 0
        const b = how === 'apex' && !jump ? bend(pl, r.s) : 0
        if (b !== 0) {
          const sec = frameAt(pl, Math.max(0, Math.min(pl.L, r.s)), f0).sec
          to = b > 0 ? edgeR(sec) - 0.3 : edgeL(sec) + 0.3
          near = Math.min(near, b > 0 ? edgeR(sec) - r.w : r.w - edgeL(sec))
        }
        const want = Math.max(-0.35, Math.min(0.35, -0.05 * (r.w - to)))
        push = Math.max(-1, Math.min(1, -8 * (r.psi - want)))
      }
      const ev = stepRider(course, index, r, DT, { target: top, accel: (HORNET.accel * top) / HORNET.burn, decel: (HORNET.decel * top) / HORNET.burn, yawRate: steerRate(push, r.v, g), push, laneOn: true, laneStrength: g.lane!.strength, top, rail: g.lane!.rail, jump: 0 }, t)
      t += DT
      for (const e of ev) {
        if (e.kind === 'lost') { lostAt = `${course.placed[r.piece].def.id} at ${Math.round(r.s)} of ${Math.round(course.placed[r.piece].L)} g, ${Math.round(r.v)} g/s, ${Math.round(t)} s in`; return null }
        if (e.kind === 'line' && e.line === 'start' && e.forward) { if (start === null) start = e.at; else return { t: e.at - start, near } }
      }
    }
    return null
  }

  it('at the preview 256 (shipDef.ts HORNET_TOP), logs the hands-off and clean-line laps; never retuned for it', () => {
    const o = lap('off', 256), lostO = lostAt, m = lap('middle', 256), lostM = lostAt
    console.log(`[256] hands off ${o ? o.t.toFixed(2) + ' s' : 'came off: ' + lostO}; clean line ${m ? m.t.toFixed(2) + ' s' : 'came off: ' + lostM}`)
    if (process.env.LAP_LOG) appendFileSync(process.env.LAP_LOG, JSON.stringify({ off: o ?? lostO, middle: m ?? lostM }) + '\n')
    expect(true).toBe(true)
  })

  it('lets a rider who holds a clean line go at full speed', () => {
    const m = lap('middle')
    expect(m).not.toBeNull()
    expect(m!.t).toBeLessThan(73)
  })

  it('makes racing the inside line, within half a gibson of each inside lip, faster than the middle', () => {
    const m = lap('middle'), a = lap('apex')
    expect(a).not.toBeNull()
    expect(a!.near).toBeLessThan(0.5)
    expect(a!.t).toBeLessThan(m!.t)
  })

  it('never lets a bike that is not steered beat one that is', () => {
    const o = lap('off'), m = lap('middle')
    // Off the course at the jump, or round slower.
    if (o !== null) expect(o.t).toBeGreaterThan(m!.t)
  })

  it('acts only half a gibson from a lip, only while you slide toward it, and costs by how square you meet it', async () => {
    const { railStep } = await import('../lane')
    const rail = g.lane!.rail!
    expect(rail.band).toBe(0.5)
    // The middle of the deck, and a gibson from the lip: nothing.
    expect(railStep(8, true, 0.3, DT, rail, 1, 0, 128)).toEqual({ psi: 0.3, dw: 0, scrub: 0 })
    expect(railStep(1, true, 0.01, DT, rail, 1, 0, 128)).toEqual({ psi: 0.01, dw: 0, scrub: 0 })
    // Sliding into it: held, turned off it a little, and slowed.
    const near = railStep(0.2, true, 0.3, DT, rail, 1, 0, 128)
    expect(near.psi).toBeLessThan(0.3)
    expect(near.dw).toBeLessThan(0)
    expect(near.scrub).toBeGreaterThan(0)
    // A glance costs less than a square hit.
    expect(railStep(0.2, true, 0.05, DT, rail, 1, 0, 128).scrub).toBeLessThan(near.scrub)
    // Running along the lip, or turning away from it (the inside of a corner): free, however near.
    expect(railStep(0.05, true, 0, DT, rail, 1, 0, 128)).toEqual({ psi: 0, dw: 0, scrub: 0 })
    expect(railStep(0.05, true, -0.2, DT, rail, 1, 0, 128)).toEqual({ psi: -0.2, dw: 0, scrub: 0 })
    // Barely drifting toward it, under its outMin: free.
    expect(railStep(0.05, true, Math.asin(0.5 / 128), DT, rail, 1, 0, 128).scrub).toBe(0)
    // The lip on the left, heading left: turned right.
    expect(railStep(0.2, false, -0.3, DT, rail, 1, 0, 128).psi).toBeGreaterThan(-0.3)
  })
})

describe('riding off an edge on purpose, the rail on (owner, 2026-12-30: "I can\'t ride off of edges now?")', () => {
  const g = HORNET.ground!
  for (const v of [40, 128]) {
    it(`steered at the side lip at ${v} g/s: over it, round the edge and onto the underside`, () => {
      const a = piece('ST-512', 1), r = freshRider()
      placeRider(course, r, a.index, 20)
      r.v = v
      const faces = new Set<string>()
      for (let i = 0; i < 30 * 4 && r.face !== 'under'; i++) {
        const push = r.face === 'top' ? 1 : 0
        stepRider(course, index, r, DT, { target: v, accel: HORNET.accel, decel: HORNET.decel, yawRate: steerRate(push, r.v, g), push, laneOn: true, laneStrength: 1, rail: g.lane!.rail, jump: 0 })
        faces.add(r.face)
      }
      expect(faces.has('capR')).toBe(true)
      expect(r.face).toBe('under')
      expect(r.mode).toBe('road')
    })
  }

  it('lets go wholly as soon as you steer toward the lip, and still holds one sliding into it with no steering', async () => {
    const { railStep, RAIL_LET_GO } = await import('../lane')
    const rail = g.lane!.rail!
    expect(railStep(0.2, true, 0.3, DT, rail, 1, RAIL_LET_GO + 0.01, 128).scrub).toBe(0)
    expect(railStep(0.2, true, 0.3, DT, rail, 1, 0, 128).scrub).toBeGreaterThan(0)
    // Steering away from the lip but still sliding into it: it still guards.
    expect(railStep(0.2, true, 0.3, DT, rail, 1, -1, 128).scrub).toBeGreaterThan(0)
  })
})

describe('the rail never turns you round (owner, 2026-12-30: "I literally get pushed into doing a 180")', () => {
  const g = HORNET.ground!
  const rail = g.lane!.rail!
  for (const v of [40, 128]) for (const deg of [10, 30, 60]) for (const back of [false, true]) {
    it(`toward the lip at ${deg} degrees, ${v} g/s, ${back ? 'riding the course backwards' : 'along it'}, no steering: the heading turns no more than ${rail.turnDeg} degrees a second`, () => {
      const a = piece('ST-512', 1), r = freshRider()
      placeRider(course, r, a.index, 250)
      r.v = v
      const psi0 = back ? Math.PI - (deg * Math.PI) / 180 : (deg * Math.PI) / 180
      r.psi = psi0
      let t = 0
      for (let i = 0; i < 30 * 3 && r.mode === 'road' && r.face === 'top' && r.piece === a.index; i++) {
        stepRider(course, index, r, DT, { target: v, accel: HORNET.accel, decel: HORNET.decel, yawRate: 0, push: 0, laneOn: true, laneStrength: 1, rail, jump: 0 })
        t += DT
        if (r.face !== 'top') break
        // Never more than the rail's turn a second, and never past the road's line: still pointed the same way along it.
        expect(Math.abs(r.psi - psi0)).toBeLessThanOrEqual(((rail.turnDeg * Math.PI) / 180) * t + 1e-6)
        expect(back ? Math.abs(r.psi) > Math.PI / 2 : Math.abs(r.psi) < Math.PI / 2).toBe(true)
        expect(r.v).toBeGreaterThan(0)
      }
    })
  }
})
