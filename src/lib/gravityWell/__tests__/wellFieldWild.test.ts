/**
 * wellFieldWild.test.ts - wild wells in the walk's field (lib/gravityWell/wellField.ts setWild, tick): their centres
 * move with the clock, they pull across a room's walls, they sit beside the placed wells without touching them, and a
 * field with none of them is the field it was.
 */
import { describe, expect, it } from 'vitest'
import { WellField, vec3, type AppliedWell } from '../wellField'
import { T0_MS, stateAt, type Orbit } from '../../wildWells/wildWells'

const orbit: Orbit = { a: 300, b: 200, P: 600, Pp: 6000, phase: 0.1, sense: 1, pair: true, C: [2000, 2000, 2000], U0: [1, 0, 0], V0: [0, 0.2, 0.98] }
const base = { x: 40960n, y: 81920n, z: 122880n }
const wild = (member: 0 | 1): AppliedWell => ({ key: `wild:t:${member}`, at: base, plane: 0, cores: 4, strength: 1, instant: true, move: { orbit, member } })
const t = T0_MS + 123_456_789

describe('wild wells in the field', () => {
  it('each member\'s centre is where its orbit puts it at the tick, measured from the anchor', () => {
    const f = new WellField()
    f.setWild([wild(0), wild(1)], 0)
    f.tick(t)
    const p = new Float64Array(6), v = new Float64Array(6)
    stateAt(orbit, t, p, v)
    for (const m of [0, 1]) {
      // The anchor gibson holding member m's centre: its pull at the anchor's middle points at the centre.
      const at = { x: base.x + BigInt(Math.floor(p[3 * m])), y: base.y + BigInt(Math.floor(p[3 * m + 1])), z: base.z + BigInt(Math.floor(p[3 * m + 2])) }
      const out = new Float64Array(4)
      expect(f.coreFrom(f.slotOf(`wild:t:${m}`), at, 0, out)).toBe(true)
      expect(out[0]).toBeCloseTo((p[3 * m] % 1) - 0.5, 9)
      expect(out[1]).toBeCloseTo((p[3 * m + 1] % 1) - 0.5, 9)
      expect(out[2]).toBeCloseTo((p[3 * m + 2] % 1) - 0.5, 9)
      expect(out[3]).toBe(4)
    }
  })

  it('moves with the clock: what it moved in a tick, and its velocity, are its orbit\'s', () => {
    const f = new WellField()
    f.setWild([wild(0)], 0)
    f.tick(t)
    f.tick(t + 16)
    const p0 = new Float64Array(6), p1 = new Float64Array(6), v = new Float64Array(6)
    stateAt(orbit, t, p0, v)
    stateAt(orbit, t + 16, p1, v)
    const moved = vec3(), vel = vec3()
    f.movedBy(0, moved)
    f.velocityOf(0, vel)
    for (let i = 0; i < 3; i++) { expect(moved[i]).toBeCloseTo(p1[i] - p0[i], 9); expect(vel[i]).toBeCloseTo(v[i], 9) }
    expect(f.tickGap).toBe(16)
    // The same time again is nothing.
    f.tick(t + 16)
    expect(f.tickGap).toBe(16)
    expect(f.isMoving(0)).toBe(true)
  })

  it('pulls across a room\'s walls, where a placed well never does', () => {
    const p = new Float64Array(6), v = new Float64Array(6)
    stateAt(orbit, t, p, v)
    // Its region's base set so that at the tick its centre is 10 gibsons short of a room's wall (+X).
    const wall = 4096n * 100n
    const near = { ...base, x: wall - 10n - BigInt(Math.floor(p[0])) }
    const f = new WellField()
    f.setWild([{ ...wild(0), at: near }], 0)
    f.tick(t)
    const anchor = { x: wall, y: near.y + BigInt(Math.floor(p[1])), z: near.z + BigInt(Math.floor(p[2])) }
    f.setAnchor(anchor)
    f.io[0] = 10_000
    const here = vec3(0, 0, 0)
    expect(f.reaches(here, 0)).toBe(true)
    // A placed well at the same centre, in its own room: no pull across the wall.
    const g = new WellField()
    g.set([{ key: 'p', at: { x: wall - 10n, y: anchor.y, z: anchor.z }, plane: 0, cores: 4, strength: 1, instant: true }], 0)
    g.setAnchor(anchor)
    g.io[0] = 10_000
    expect(g.reaches(here, 0)).toBe(false)
  })

  it('the placed wells and the wild ones are set apart: setting one keeps the other', () => {
    const f = new WellField()
    f.set([{ key: 'p', at: base, plane: 0, cores: 1, strength: 1, instant: true }], 0)
    f.setWild([wild(0), wild(1)], 0)
    expect(f.n).toBe(3)
    f.set([], 0, true)
    f.set([], 1)
    expect(f.slotOf('p')).toBe(-1)
    expect(f.slotOf('wild:t:0')).toBeGreaterThanOrEqual(0)
    f.setWild([], 0)
    f.tick(t)
    // Ramping out from now; gone once out.
    f.set([], 10_000)
    expect(f.n).toBe(0)
  })

  it('with no wild well, a tick moves nothing and the field is the field it was', () => {
    const f = new WellField()
    f.set([{ key: 'p', at: base, plane: 0, cores: 2, strength: 1, instant: true }], 0)
    f.setAnchor({ x: base.x + 5n, y: base.y, z: base.z })
    f.io[0] = 1000
    const G1 = vec3(), G2 = vec3(), down = vec3(0, -1, 0), p = vec3(0.2, 0.1, -0.3)
    f.gravityAt(p, 0, down, G1)
    f.tick(t)
    f.tick(t + 5000)
    f.gravityAt(p, 0, down, G2)
    expect([...G2]).toEqual([...G1])
    expect(f.isMoving(0)).toBe(false)
  })
})
