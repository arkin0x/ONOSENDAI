/**
 * fuel.test.ts - what a glowcore ship burns, and its tank in the inventory
 * record (lib/ships/fuel.ts).
 */
import { describe, expect, it } from 'vitest'
import { emptyRecord, mergeRecords, validRecord, withDelta, type InventoryDelta, type InventoryRecord } from '../../inventoryRecord'
import { GLOWCORE, TANK, TANK_MINUTES, burnDelta, burnRate, burned, fuelItem, fuelLeft, refuelDelta, tankDelta, tankName } from '../fuel'
import { SHIP_KINDS, SKIFF } from '../shipDef'

const A = 'a'.repeat(16), B = 'b'.repeat(16)
const on = (r: InventoryRecord, dev: string, d: InventoryDelta | null): InventoryRecord => (d ? withDelta(r, dev, d, 1000) : r)
const cores = (n: number): InventoryDelta => ({ add: { [GLOWCORE]: n }, spend: {}, compiler: false })
const held = (r: InventoryRecord): number => Object.values(r.devices).reduce((n, d) => n + (d.a[GLOWCORE] ?? 0) - (d.s[GLOWCORE] ?? 0), 0)

/**
 * Fly a throttle that is on at `high` and off at `low` by turns, from `low`: the units burned, the gibsons covered, and
 * `burst`, the units a gibson while it went faster than `low` (the taps and their coasts alone).
 */
function pulse(low: number, high: number, onS: number, offS: number, accel: number, decel: number, dt = 1 / 60): { units: number; gibsons: number; mean: number; burst: number } {
  let v = low, units = 0, gibsons = 0, t = 0, burstUnits = 0, burstGibsons = 0
  const cycle = onS + offS
  while (t < cycle * 40) {
    const asked = t % cycle < onS ? high : low
    const was = v
    v = v < asked ? Math.min(asked, v + accel * dt) : Math.max(asked, v - decel * dt)
    const u = burned(dt, was, v, asked, decel), g = ((was + v) / 2) * dt
    units += u
    gibsons += g
    if (v > low || was > low) { burstUnits += u; burstGibsons += g }
    t += dt
  }
  return { units, gibsons, mean: gibsons / t, burst: burstUnits / burstGibsons }
}
const perGibson = (v: number): number => (burnRate(v) / 60 / v) * TANK

describe('the burn table', () => {
  it('a full tank lasts what the table says at each of its speeds', () => {
    expect(TANK_MINUTES).toEqual([[14, 60], [18, 40], [22, 24], [36, 10]])
    for (const [v, minutes] of TANK_MINUTES) {
      expect(1 / burnRate(v)).toBeCloseTo(minutes, 6)
      let left = TANK, t = 0
      while (left > 0) { left -= burned(0.05, v, v, v, 32); t += 0.05 }
      expect(t / 60).toBeCloseTo(minutes, 1)
    }
  })

  it('is smooth and always rising, a gibson too costing more the faster it is flown', () => {
    for (let v = 0.5; v < 40; v += 0.25) {
      expect(burnRate(v + 0.25)).toBeGreaterThan(burnRate(v))
      if (v >= 14) expect(perGibson(v + 0.25)).toBeGreaterThan(perGibson(v))
    }
    // No corner at a point: the slope just before and just after agree.
    for (const v of [18, 22]) expect((burnRate(v + 1e-4) - burnRate(v)) / (burnRate(v) - burnRate(v - 1e-4))).toBeCloseTo(1, 2)
  })

  it('under the slowest step it costs in proportion, and standing still nothing', () => {
    expect(burnRate(7)).toBeCloseTo(burnRate(14) / 2, 9)
    expect(burnRate(0)).toBe(0)
    expect(burned(1, 0, 0, 14, 32)).toBe(0)
    expect(burned(1, 0, 0, 0, 32)).toBe(0)
  })

  it('no thrust costs nothing, however fast it goes: a coast, or a well\'s pull', () => {
    expect(burned(1, 36, 30, 0, 32)).toBe(0)
    expect(burned(1, 20, 60, 0, 32)).toBe(0)
  })

  it('speed past what the thrust asks for is not charged to it', () => {
    expect(burned(1, 36, 34, 22, 32)).toBeCloseTo(burned(1, 22, 22, 22, 32), 6)
    // Pulled faster while it thrusts: the pull's own gain is free too.
    expect(burned(1, 30, 50, 22, 32)).toBeCloseTo(burned(1, 22, 22, 22, 32), 6)
  })

  it('a frame of no time, or backwards, burns nothing', () => {
    expect(burned(0, 10, 20, 36, 32)).toBe(0)
    expect(burned(-5, 10, 20, 36, 32)).toBe(0)
  })

  it('tapping the afterburner is never cheaper a gibson than holding it', () => {
    for (const [accel, decel] of [[24, 32], [48, 64], [12, 40], [40, 12]]) {
      for (const low of [0, 14, 18, 22]) for (const onS of [0.05, 0.1, 0.25, 0.5, 1, 3]) for (const offS of [0.05, 0.1, 0.25, 0.5, 1]) {
        const p = pulse(low, 36, onS, offS, accel, decel)
        // Against steady flight at the same average speed, which is the fair price of that ground.
        expect(p.units / p.gibsons, `${low} ${onS}/${offS} ${accel}/${decel}`).toBeGreaterThanOrEqual(perGibson(Math.max(14, p.mean)) * 0.995)
        // And every gibson the taps carried it past its step, their coasts too, at no less than the afterburner's own price.
        expect(p.burst, `burst ${low} ${onS}/${offS} ${accel}/${decel}`).toBeGreaterThanOrEqual(perGibson(36) * 0.98)
      }
    }
  })

  it('from a standstill, bursts that coast right down cost more a gibson than holding the afterburner', () => {
    for (const onS of [0.25, 0.5, 0.75]) expect(pulse(0, 36, onS, 3, 48, 64).units / pulse(0, 36, onS, 3, 48, 64).gibsons).toBeGreaterThan(perGibson(36))
  })
})

describe('the tank in the record', () => {
  it('a ship starts full, once: the same build seen again is the same tank, a second ship is another', () => {
    let r = emptyRecord()
    expect(fuelLeft(r, 'ember')).toBe(TANK)
    r = on(r, A, tankDelta(r, 'ember', 'one'))
    expect(fuelLeft(r, 'ember')).toBe(TANK)
    expect(tankDelta(r, 'ember', 'one')).toBeNull()
    // Seen on another device, before the two met: still one.
    r = mergeRecords(r, on(emptyRecord(), B, tankDelta(emptyRecord(), 'ember', 'one')))
    expect(fuelLeft(r, 'ember')).toBe(TANK)
    r = on(r, B, tankDelta(r, 'ember', 'two'))
    expect(fuelLeft(r, 'ember')).toBe(2 * TANK)
    // Another kind's fuel is its own.
    expect(fuelLeft(r, 'other')).toBe(TANK)
  })

  it('its names are ones every version of the record carries', () => {
    const name = tankName('sailfin', `${'f'.repeat(64)}/x/1-2/0`)
    const r = on(on(emptyRecord(), A, { add: { [fuelItem('sailfin')]: 5 }, spend: {}, compiler: false }), A, tankDelta(emptyRecord(), 'sailfin', `${'f'.repeat(64)}/x/1-2/0`))
    const back = validRecord(JSON.parse(JSON.stringify({ v: 1, ...r })))
    expect(back.tools[name]).toBe(1000)
    expect(back.devices[A].a[fuelItem('sailfin')]).toBe(5)
  })

  it('a refuel is one Glowcore for exactly a full tank, and nothing with none held or no room', () => {
    let r = on(emptyRecord(), A, cores(2))
    expect(refuelDelta(r, 'ember')).toBeNull()
    r = on(r, A, burnDelta(r, 'ember', 700_000))
    expect(fuelLeft(r, 'ember')).toBe(300_000)
    r = on(r, A, refuelDelta(r, 'ember'))
    expect([fuelLeft(r, 'ember'), held(r)]).toEqual([TANK, 1])
    expect(refuelDelta(r, 'ember')).toBeNull()
    r = on(on(r, A, burnDelta(r, 'ember', TANK)), A, { add: {}, spend: { [GLOWCORE]: 1 }, compiler: false })
    expect(refuelDelta(r, 'ember')).toBeNull()
  })

  it('burning stops at the bottom', () => {
    let r = on(emptyRecord(), A, burnDelta(emptyRecord(), 'ember', 3 * TANK))
    expect(fuelLeft(r, 'ember')).toBe(0)
    expect(burnDelta(r, 'ember', 10)).toBeNull()
    r = on(r, A, burnDelta(r, 'ember', 0.9))
    expect(fuelLeft(r, 'ember')).toBe(0)
  })

  it('two devices that each refuelled offline each spent a Glowcore and each keep the fuel', () => {
    let base = on(emptyRecord(), A, cores(2))
    base = on(base, A, burnDelta(base, 'ember', TANK))
    const a = on(base, A, refuelDelta(base, 'ember')), b = on(base, B, refuelDelta(base, 'ember'))
    const both = mergeRecords(a, b)
    expect([fuelLeft(both, 'ember'), held(both)]).toEqual([2 * TANK, 0])
    expect(fuelLeft(mergeRecords(both, a), 'ember')).toBe(2 * TANK)
  })

  it('two devices that burned the same fuel owe it, and one Glowcore still fills the tank', () => {
    const base = on(emptyRecord(), A, cores(1))
    const both = mergeRecords(on(base, A, burnDelta(base, 'ember', TANK)), on(base, B, burnDelta(base, 'ember', TANK / 2)))
    expect(fuelLeft(both, 'ember')).toBe(-TANK / 2)
    expect(fuelLeft(on(both, A, refuelDelta(both, 'ember')), 'ember')).toBe(TANK)
  })
})

describe('which ships burn', () => {
  it('the Skiff never does', () => {
    expect(SKIFF.power ?? 'singularity').toBe('singularity')
    for (const k of SHIP_KINDS) expect(['singularity', 'glowcore', undefined]).toContain(k.power)
  })
})
