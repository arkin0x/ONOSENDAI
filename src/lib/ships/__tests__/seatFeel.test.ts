/**
 * The saddle's feel (lib/ships/rideLook.ts seatFeelStep; owner, 2026-12-31: "if we are riding first person, we should
 * feel the bike under us"): subtle, none at rest, settled on its first frame, off under reduced motion.
 */
import { describe, expect, it, beforeEach } from 'vitest'
import { seatFeel, seatFeelReset, seatFeelStep } from '../rideLook'
import { HORNET } from '../shipDef'
import type { ShipFlight } from '../flight'

const f = HORNET.ground!.seat!
const flight = (o: Partial<ShipFlight>): ShipFlight => ({ seated: true, kind: 'hornet', step: 0, speed: 0, asked: 0, top: 128, burn: 0, yawRate: 0, pitchRate: 0, strafe: 0, lift: 0, reverse: false, fuel: 1, fuelLow: false, fuelEmpty: false, thrustShare: 1, lean: 0, accel: 0, air: false, ...o })

describe('the saddle feel', () => {
  beforeEach(() => seatFeelReset())
  it('is nothing at rest', () => {
    expect(seatFeelStep(0.016, f, false, flight({}))).toBe(false)
  })
  it('starts settled on its first frame: the lean share at once, no easing in', () => {
    seatFeelStep(0.016, f, false, flight({ lean: 0.4, speed: 40, asked: 40 }))
    expect(seatFeel.roll).toBeCloseTo(0.4 * f.roll)
  })
  it('a faint buzz that grows with speed, well under a tenth of a degree', () => {
    let most = 0
    for (let i = 0; i < 200; i++) { seatFeelStep(0.004, f, false, flight({ speed: 128, asked: 128 })); most = Math.max(most, Math.abs(seatFeel.buzz)) }
    expect(most).toBeGreaterThan(0)
    expect(most).toBeLessThan((0.1 * Math.PI) / 180)
  })
  it('a nod on landing, deeper for a longer flight, then settled', () => {
    const depth = (airS: number): number => {
      seatFeelReset()
      seatFeelStep(0.016, f, false, flight({ speed: 40, asked: 40 }))
      for (let t = 0; t < airS; t += 0.016) seatFeelStep(0.016, f, false, flight({ speed: 40, asked: 40, air: true }))
      let most = 0
      for (let t = 0; t < 1.5; t += 0.016) { seatFeelStep(0.016, f, false, flight({ speed: 40, asked: 40 })); most = Math.max(most, seatFeel.nod) }
      expect(seatFeel.nod).toBeLessThan(1e-3)
      return most
    }
    const short = depth(0.2), long = depth(0.6)
    expect(short).toBeGreaterThan(0)
    expect(long).toBeGreaterThan(short)
    expect(long).toBeLessThanOrEqual((f.land.most * Math.PI) / 180 + 1e-9)
  })
  it('tips back on ACCEL and forward braking', () => {
    for (let i = 0; i < 100; i++) seatFeelStep(0.016, f, false, flight({ speed: 40, asked: 60, accel: 1 }))
    expect(seatFeel.pitch).toBeGreaterThan(0)
    seatFeelReset()
    for (let i = 0; i < 100; i++) seatFeelStep(0.016, f, false, flight({ speed: 40, asked: 0 }))
    expect(seatFeel.pitch).toBeLessThan(0)
  })
  it('is off under the reduced-motion setting', () => {
    expect(seatFeelStep(0.016, f, true, flight({ lean: 0.4, speed: 128, asked: 128 }))).toBe(false)
  })
})
