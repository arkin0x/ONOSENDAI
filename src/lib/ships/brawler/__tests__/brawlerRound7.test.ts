/**
 * brawlerRound7.test.ts - a missile leaving a tube from the seat (owner, 2026-12-28, the third time: "look closely.
 * missiles are still behind the swarm pod tubes during launch from cockpit view"): its first frame is the tube's own
 * missile, drawn through the same matrices as the cockpit draws the tube's missile, and it slides out along the tube;
 * from a moving seat it keeps the ship's motion as it leaves, all of it given up by the curve's end.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import * as packed from '../brawlerData'
import { setBrawlerDataForTest } from '../data'
import { tubeMissileGeometry, tubeMissileShape } from '../tubeMissiles'
import { SEAT_LEAVE, seatHandOver, seatLeavePoint } from '../launch'
import { BRAWLER_EYE, BRAWLER_SCALE, SEAT_UPRIGHT, launcherMatrix } from '../model'
import { BRAWLER_DIP_UPRIGHT } from '../brawlerCockpit'
import { TUBES } from '../tubeRack'
import { DART_NOSE, DART_NOSE_BASE, DART_NOSE_R, dartTriangles } from '../../../swarm/dartShape'
import { PATH_FLOATS, carryTime, frameOf, planFlight } from '../../../swarm/swarmFlight'

beforeAll(() => setBrawlerDataForTest(packed as never))
afterAll(() => setBrawlerDataForTest(null))

/** The cockpit's matrix at rest on an upright phone (look/cockpitSway.ts: the dip, then the eye), with a little sway. */
const rig = new Matrix4().makeRotationZ(0.04).multiply(new Matrix4().makeRotationX(BRAWLER_DIP_UPRIGHT)).multiply(new Matrix4().makeTranslation(-BRAWLER_EYE[0], -BRAWLER_EYE[1], -BRAWLER_EYE[2]))

describe('a seat launch, its first frame', () => {
  it('is the tube missile, where the seat draws it: its point and its base', () => {
    const sh = tubeMissileShape()
    expect(sh).not.toBeNull()
    const g = tubeMissileGeometry()
    // The dart's Prismite nose: its point and its six base corners.
    const nose = [[0, 0, DART_NOSE], ...Array.from({ length: 6 }, (_, i) => [Math.cos((i / 6) * Math.PI * 2) * DART_NOSE_R, Math.sin((i / 6) * Math.PI * 2) * DART_NOSE_R, DART_NOSE_BASE])]
    for (const side of [1, -1] as const) {
      const seat = rig.clone().multiply(launcherMatrix(SEAT_UPRIGHT, side))
      for (let tube = 0; tube < TUBES; tube++) {
        // The tube missile's corners in the cockpit's eye space, as tubeMissiles.ts draws them (the model's own, kept
        // to its packing's step).
        const there: Vector3[] = []
        for (let i = 0; i < g.tube.length; i++) if (g.tube[i] === tube) { const v = new Vector3(g.pos[3 * i], g.pos[3 * i + 1], g.pos[3 * i + 2]).applyMatrix4(seat); if (!there.some((w) => w.distanceTo(v) < 1e-6)) there.push(v) }
        expect(there.length).toBe(7)
        // The leaving dart's nose at travel 0, as the seat's pass draws it (launch.ts seatLeavePoint, through the same
        // matrices): each of its corners on one of the tube missile's, every one of those met.
        const met = new Set<number>()
        for (const d of nose) {
          const v = new Vector3(...seatLeavePoint(sh!, tube, 0, 0, d, [0, 0, 0])).applyMatrix4(seat)
          const near = there.map((w) => w.distanceTo(v))
          const j = near.indexOf(Math.min(...near))
          expect(near[j]).toBeLessThan(2e-3)
          met.add(j)
        }
        expect(met.size).toBe(7)
      }
    }
  })

  it('slides out along the tube, the way the tube points, never back into it', () => {
    const sh = tubeMissileShape()!
    const tip = (travel: number): Vector3 => new Vector3(...seatLeavePoint(sh, 0, travel, 0, [0, 0, DART_NOSE], [0, 0, 0]))
    const t0 = tip(0)
    let was = -1
    for (const travel of [0.05, 0.2, 0.5, 1, 1.6, 2.4, 3.2]) {
      const d = tip(travel).sub(t0)
      // Straight along the launcher's -Z (the tube's way), ever further.
      expect(Math.hypot(d.x, d.y)).toBeLessThan(1e-9)
      expect(-d.z).toBeGreaterThan(was)
      was = -d.z
    }
    // Grown to a dart's own size by the time it is handed over to the world, and handed over only once out.
    const len = (travel: number): number => tip(travel).distanceTo(new Vector3(...seatLeavePoint(sh, 0, travel, 0, [0, 0, DART_NOSE_BASE], [0, 0, 0])))
    expect(len(SEAT_LEAVE.grow)).toBeCloseTo((DART_NOSE - DART_NOSE_BASE) / BRAWLER_SCALE, 6)
    expect(seatHandOver(0)).toBe(0)
    expect(seatHandOver(SEAT_LEAVE.from)).toBe(0)
    expect(seatHandOver(SEAT_LEAVE.to)).toBe(1)
    // A dart's whole length at its own size is out of the tube before the hand over begins.
    const tail = Math.min(...dartTriangles().pos.filter((_, i) => i % 3 === 2))
    expect(SEAT_LEAVE.from).toBeGreaterThanOrEqual((DART_NOSE - tail) / BRAWLER_SCALE - 0.01)
  })
})

describe('a missile from a moving seat', () => {
  it('keeps the ship motion as it leaves and gives it all up by the end', () => {
    expect(carryTime(0, 0)).toBe(0)
    // At first, the ship's own motion: as far as the ship goes.
    expect(carryTime(0.01, 0.0005) / 0.01).toBeGreaterThan(0.99)
    expect(carryTime(0.5, 1)).toBe(0)
    const p = new Float32Array(PATH_FLOATS)
    planFlight(p, 0, { p0: [0, 0, 0], p3: [0, 0, -16], frame: frameOf([0, 0, -1]), side: 1, launchS: 0, seed: 3, lead: 3, leadDir: [0, 0, -1], carry: [0, 0, -12], tube: 4 })
    expect([...p.slice(28, 32)]).toEqual([0, 0, -12, 5])
    // Not from a seat: no carry, no tube, as before.
    planFlight(p, 0, { p0: [0, 0, 0], p3: [0, 0, -16], frame: frameOf([0, 0, -1]), side: 1, launchS: 0, seed: 3 })
    expect([...p.slice(28, 32)]).toEqual([0, 0, 0, 0])
  })
})
