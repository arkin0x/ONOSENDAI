/**
 * brawlerRound8.test.ts - the owner, 2026-12-29, after flying it: "some of the missiles seem to jump after they exit
 * the launcher, and they jump very far to the right or left in the center of the frame", and his idea: the launchers
 * swing out while LAUNCH is held and back when it is let go. A seat's missile, sampled every 10 ms as it is drawn
 * (seatTrace.ts, the shader's sums), never steps further than its speed allows, across the hand-over from its tube to
 * the world and across its curve's end, whether the app's word on a dash comes on time or late.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import * as packed from '../brawlerData'
import { setBrawlerDataForTest } from '../data'
import { tubeMissileShape } from '../tubeMissiles'
import { TUBES_LOCAL, brawlerLaunch, brawlerSeat } from '../launch'
import { BRAWLER_EYE, BRAWLER_SCALE, SEAT_UPRIGHT, launcherMatrix, splayTurn } from '../model'
import { BRAWLER_DIP_UPRIGHT } from '../brawlerCockpit'
import { fillRack, lastTube } from '../tubeRack'
import { SPLAY_MS, holdSplay, resetSplay, splayAt } from '../splay'
import { seatDrawn, type SeatView } from '../seatTrace'
import { BURST_GREY, BURST_PIECES, burstBlock, makeBurstPool } from '../blockBurst'
import { GATLING_BARRELS, GATLING_COIL, coilDir, coilHalfAngle } from '../../gatling'
import { DART_NOSE } from '../../../swarm/dartShape'
import { DASH_SNAP, DASH_WAIT_S, PATH_FLOATS, dashTime, endOf, frameOf, planFlight, posAt, setDash, settle } from '../../../swarm/swarmFlight'

beforeAll(() => setBrawlerDataForTest(packed as never))
afterAll(() => setBrawlerDataForTest(null))
beforeEach(() => { resetSplay(); fillRack(); brawlerSeat.hand = 1 })

const DT = 0.01
const EYE_AT = [10.5, 20.5, 30.5]

/**
 * A seat at rest on an upright phone, the camera at EYE_AT (a cell a scene unit) looking along the scene's -Z. `mirror`:
 * the field drawn as the game draws it, cell Z outward (game/GameView.tsx AXES), so the look in cells is +Z.
 */
function seatView(mirror = false): SeatView {
  const rig = new Matrix4().makeRotationX(BRAWLER_DIP_UPRIGHT).multiply(new Matrix4().makeTranslation(-BRAWLER_EYE[0], -BRAWLER_EYE[1], -BRAWLER_EYE[2]))
  const view = new Matrix4().makeScale(1, 1, mirror ? -1 : 1).multiply(new Matrix4().makeTranslation(-EYE_AT[0], -EYE_AT[1], -EYE_AT[2]))
  return { rig, place: SEAT_UPRIGHT, shape: tubeMissileShape(), view, field: 1 }
}

/** One launch from the seat at `now` toward a target `ahead` cells along the look, offset sideways by `off`. */
function launch(side: 1 | -1, now: number, seed: number, ahead = 30, off = 0, mirror = false): Float32Array {
  brawlerSeat.place = SEAT_UPRIGHT
  brawlerSeat.dip = BRAWLER_DIP_UPRIGHT
  const z = mirror ? 1 : -1
  const f = frameOf([0, 0, z])
  const p0 = [0, 0, 0], dir = [0, 0, 0]
  brawlerLaunch(EYE_AT, f, side, now, p0, dir)
  const out = new Float32Array(PATH_FLOATS)
  planFlight(out, 0, { p0, p3: [EYE_AT[0] + off, EYE_AT[1] - 1, EYE_AT[2] + z * ahead], frame: f, side, launchS: 0, seed, lead: 3, leadDir: dir })
  return out
}

/**
 * Every 10 ms step of the drawn middle against the path's own speed: the largest step over what its speed allows (1.5
 * times its speed over the step, and 0.02 cells), the largest sideways turn (the step square to the one before, over
 * half that one), and the frames it was not drawn before its end (a gap is a jump).
 */
export function check(p: Float32Array, view: SeatView, until = endOf(p, 0)): { worst: number; side: number; steps: number; gaps: number } {
  const s0 = [0, 0, 0], s1 = [0, 0, 0]
  let prev: number[] | null = null, prevT = 0, step: number[] | null = null, worst = 0, sideMost = 0, steps = 0, gaps = 0
  for (let t = 0; t < until - 1e-9; t += DT) {
    const cur = [0, 0, 0]
    if (!seatDrawn(p, 0, t, view, cur)) { if (prev) gaps++; continue }
    if (prev) {
      const d = [cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2]], len = Math.hypot(d[0], d[1], d[2])
      // Its speed over the step, cells a second: the fastest of the path's own at the step's two ends.
      let speed = 0
      for (const at of [prevT, t]) { posAt(p, 0, Math.max(0, at - 5e-4), s0); posAt(p, 0, at + 5e-4, s1); speed = Math.max(speed, Math.hypot(s1[0] - s0[0], s1[1] - s0[1], s1[2] - s0[2]) / 1e-3) }
      worst = Math.max(worst, len / (speed * (t - prevT) * 1.5 + 0.02))
      if (step) {
        const sl = Math.hypot(step[0], step[1], step[2])
        if (sl > 0.02) {
          const along = (d[0] * step[0] + d[1] * step[1] + d[2] * step[2]) / sl
          const across = Math.sqrt(Math.max(0, len * len - along * along))
          sideMost = Math.max(sideMost, across / (0.5 * sl + 0.02))
        }
      }
      step = d; steps++
    }
    prev = cur; prevT = t
  }
  return { worst, side: sideMost, steps, gaps }
}

describe('round 8, round 9: the launchers flip up while LAUNCH is held', () => {
  it('eases out over SPLAY_MS while held and back from wherever it is when let go', () => {
    expect(splayAt(0)).toBe(0)
    holdSplay(true, 1000)
    expect(splayAt(1000)).toBe(0)
    expect(splayAt(1000 + SPLAY_MS / 2)).toBeCloseTo(0.5, 5)
    expect(splayAt(1000 + SPLAY_MS)).toBe(1)
    holdSplay(false, 1000 + SPLAY_MS / 4)
    const at = splayAt(1000 + SPLAY_MS / 4)
    expect(at).toBeGreaterThan(0)
    expect(splayAt(1000 + SPLAY_MS / 4 + 1)).toBeLessThan(at)
    expect(splayAt(1000 + SPLAY_MS / 4 + SPLAY_MS)).toBe(0)
  })

  it('flips the launchers up, a little back and outward (round 9), round a hinge that stays put', () => {
    // Outside, at their true place: the tubes point up, a little back (+Z) and out (+X for the right one).
    const d = new Vector3(0, 0, -1).transformDirection(launcherMatrix(null, 1, new Matrix4(), 1))
    expect(d.y).toBeGreaterThan(0.85)
    expect(d.z).toBeGreaterThan(0.05)
    expect(d.x).toBeGreaterThan(0.25)
    const l = new Vector3(0, 0, -1).transformDirection(launcherMatrix(null, -1, new Matrix4(), 1))
    expect(l.x).toBeLessThan(-0.25)
    // From the seat too: up (drawn true to its shape there, seatTrue, so about straight up rather than back).
    const s = new Vector3(0, 0, -1).transformDirection(launcherMatrix(SEAT_UPRIGHT, 1, new Matrix4(), 1))
    expect(s.y).toBeGreaterThan(0.6)
    expect(s.z).toBeGreaterThan(-0.1)
    // The flip is a turn: rest geometry carried by splayTurn lands where the flipped frame puts it.
    const p = new Vector3(0.1, 0.2, -0.5)
    const a = p.clone().applyMatrix4(launcherMatrix(SEAT_UPRIGHT, -1, new Matrix4(), 0.6))
    const b = p.clone().applyMatrix4(launcherMatrix(SEAT_UPRIGHT, -1)).applyMatrix4(splayTurn(SEAT_UPRIGHT, -1, 0.6))
    expect(a.distanceTo(b)).toBeLessThan(1e-9)
  })

  it('a missile leaves along the tube as it points now: up and back once flipped', () => {
    holdSplay(true, 0)
    const p = launch(1, SPLAY_MS, 7)
    const d = new Vector3(p[4] - p[0], p[5] - p[1], p[6] - p[2]).normalize()
    expect(d.y).toBeGreaterThan(0.5)
  })
})

describe('round 8: a seat missile never jumps', () => {
  it('starts in the world where its tube is drawn, the field mirrored or not (the jump across the screen)', () => {
    for (const mirror of [false, true]) for (const side of [1, -1] as const) {
      const view = seatView(mirror)
      const at0 = (hand: 1 | -1): number => {
        brawlerSeat.hand = hand
        fillRack()
        const p = launch(side, 0, 31, 30, 0, mirror)
        // Its nose at launch in the eye's space, against the mouth of the tube it took as the cockpit draws it.
        const dl = Math.hypot(p[4] - p[0], p[5] - p[1], p[6] - p[2])
        const w = new Vector3(p[0] + (DART_NOSE * (p[4] - p[0])) / dl, p[1] + (DART_NOSE * (p[5] - p[1])) / dl, p[2] + (DART_NOSE * (p[6] - p[2])) / dl).applyMatrix4(view.view)
        const t = TUBES_LOCAL[lastTube(side)]
        const m = new Vector3(t[0], t[1], t[2]).applyMatrix4(new Matrix4().multiplyMatrices(view.rig, launcherMatrix(SEAT_UPRIGHT, side))).multiplyScalar(BRAWLER_SCALE)
        return w.distanceTo(m)
      }
      expect(at0(mirror ? -1 : 1)).toBeLessThan(0.1)
      // Before the fix (R taken as the screen's right in a mirrored field): the flight began at the other launcher.
      if (mirror) expect(at0(1)).toBeGreaterThan(2)
    }
  })

  for (const splay of [0, 1]) for (const side of [1, -1] as const) {
    it(`steps no further than its speed allows, splay ${splay}, side ${side}, every tube`, () => {
      if (splay) holdSplay(true, -SPLAY_MS)
      for (let k = 0; k < 7; k++) {
        // Every other one in a field drawn mirrored, as the game draws it.
        const mirror = k % 2 === 1
        brawlerSeat.hand = mirror ? -1 : 1
        const view = seatView(mirror)
        const p = launch(side, 0, 1000 + k * 37 + side, 20 + 5 * k, (k - 3) * 1.5, mirror)
        settle(p, 0)
        const r = check(p, view)
        expect(r.steps).toBeGreaterThan(40)
        expect(r.gaps).toBe(0)
        expect(r.worst).toBeLessThanOrEqual(1)
        expect(r.side).toBeLessThanOrEqual(1)
      }
    })
  }

  it('flies on along its way past the curve end, and a dash set late picks up without a jump', () => {
    const view = seatView()
    for (const late of [0, 0.01, 0.03, 0.06]) {
      const p = launch(1, 0, 4242, 25, 3)
      const tf = p[7]
      // Before the word: on along its way. Then a dash of 16 cells (fast: its time capped) from the word on.
      const pending = check(p, view, tf + late)
      expect(pending.worst).toBeLessThanOrEqual(1)
      const dir = [p[12] - p[8], p[13] - p[9], p[14] - p[10]], l = Math.hypot(dir[0], dir[1], dir[2])
      setDash(p, 0, [p[12] + (16 * dir[0]) / l, p[13] + (16 * dir[1]) / l, p[14] + (16 * dir[2]) / l], dashTime(p, 0, 16, undefined, late))
      const a = [0, 0, 0], b = [0, 0, 0]
      seatDrawn(p, 0, tf + late, view, a)
      // The place the pending missile was drawn at that moment, and the dash's: the same within a small share of a step.
      const q = new Float32Array(p); q[23] = 0
      seatDrawn(q, 0, tf + late, view, b)
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(DASH_SNAP + 1e-3)
      const all = check(p, view)
      expect(all.gaps).toBe(0)
      expect(all.worst).toBeLessThanOrEqual(1)
      expect(all.side).toBeLessThanOrEqual(1)
    }
  })

  it('is drawn no further than its curve once it strikes there, and at most DASH_WAIT_S on while unknown', () => {
    const p = launch(-1, 0, 99)
    expect(endOf(p, 0)).toBeCloseTo(p[7] + DASH_WAIT_S, 6)
    settle(p, 0)
    expect(endOf(p, 0)).toBeCloseTo(p[7], 6)
  })
})

describe('round 8: the gatling', () => {
  it('its fragments are mid grey whatever the block, each a little apart', () => {
    const pool = makeBurstPool()
    burstBlock(pool, [0.5, 0.5, 0.5], [0.02, 0.02, 0.03], 0)
    const srgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)
    const shades = new Set<string>()
    for (let i = 0; i < BURST_PIECES; i++) for (let a = 0; a < 3; a++) {
      const g = srgb(pool.rgb[i * 3 + a])
      expect(g).toBeGreaterThanOrEqual(BURST_GREY[0] - 0.02)
      expect(g).toBeLessThanOrEqual(BURST_GREY[1] + 0.02)
      shades.add(g.toFixed(3))
    }
    expect(shades.size).toBeGreaterThan(3)
  })

  it('the six barrels in turn strike the corners of a hexagon 2 gibsons across round the aim', () => {
    for (const D of [8, 20, 40]) {
      const look = [0.3, -0.2, -0.93], l = Math.hypot(...look)
      for (let a = 0; a < 3; a++) look[a] /= l
      const half = coilHalfAngle(D)
      const aim = look.map((x) => x * D)
      const corners: number[][] = []
      for (let b = 0; b < GATLING_BARRELS; b++) {
        const d = coilDir(look, b, half, () => 0, [0, 0, 0])
        // Where the round crosses the plane square to the look at the aimed range.
        const t = D / (d[0] * look[0] + d[1] * look[1] + d[2] * look[2])
        corners.push(d.map((x, k) => x * t - aim[k]))
      }
      for (let b = 0; b < GATLING_BARRELS; b++) {
        expect(Math.hypot(...corners[b])).toBeCloseTo(GATLING_COIL.across / 2, 1)
        const n = corners[(b + 1) % GATLING_BARRELS]
        // Neighbouring corners a side of the hexagon apart (as far as its radius).
        expect(Math.hypot(n[0] - corners[b][0], n[1] - corners[b][1], n[2] - corners[b][2])).toBeCloseTo(GATLING_COIL.across / 2, 1)
      }
    }
    expect(coilHalfAngle(null)).toBeCloseTo(Math.atan(GATLING_COIL.across / 2 / GATLING_COIL.unaimed), 9)
  })
})
