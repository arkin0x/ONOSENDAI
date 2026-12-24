/**
 * shipMesh.test.ts: the first ship's blocks are the owner's three layers (2026-12-21), and their faces are cut the
 * way the cockpit, the item model and the hotbar picture need: only what can be seen, every face turned outward.
 */
import { describe, expect, it } from 'vitest'
import { blockName } from '../../../terrain/blocks'
import { FIRST_SHIP_BLOCKS, FIRST_SHIP_CORE, FIRST_SHIP_SEAT } from '../firstShip'
import { meshShip, shipGeometry, tileRect } from '../shipMesh'
import { askedShare, makeShipFlightState, speedShare } from '../shipFlightState'

const at = (x: number, y: number, z: number): number | undefined => FIRST_SHIP_BLOCKS.find((b) => b[0] === x && b[1] === y && b[2] === z)?.[3]

describe('the first ship', () => {
  it('is the three layers the owner built, block for block', () => {
    const count = (y: number): number => FIRST_SHIP_BLOCKS.filter((b) => b[1] === y).length
    expect([count(4), count(5), count(6)]).toEqual([29, 12, 5])
    expect(new Set(FIRST_SHIP_BLOCKS.map((b) => b[1]))).toEqual(new Set([4, 5, 6]))
    const names = new Map<string, number>()
    for (const b of FIRST_SHIP_BLOCKS) names.set(blockName(b[3]), (names.get(blockName(b[3])) ?? 0) + 1)
    expect(Object.fromEntries(names)).toEqual({ Rustband: 14, Frostshale: 8, Umberslate: 4, Cobaltine: 4, 'Canopy glass': 10, Rimeglass: 3, 'Singularity core': 1, Magmaflow: 2 })
  })
  it('is the same on both sides of its middle', () => {
    for (const [x, y, z, id] of FIRST_SHIP_BLOCKS) expect(at(14 - x, y, z)).toBe(id)
  })
  it('has an empty seat in front of the core, glass ahead and above', () => {
    expect(at(...FIRST_SHIP_SEAT)).toBeUndefined()
    expect(FIRST_SHIP_CORE).toEqual([FIRST_SHIP_SEAT[0], FIRST_SHIP_SEAT[1], FIRST_SHIP_SEAT[2] - 1])
    expect(blockName(at(...FIRST_SHIP_CORE)!)).toBe('Singularity core')
    expect(blockName(at(7, 5, 11)!)).toBe('Rimeglass')
    expect(blockName(at(7, 6, 10)!)).toBe('Rimeglass')
  })
})

describe('the faces', () => {
  it('leaves out what is hidden and turns every face outward', () => {
    const all = meshShip(FIRST_SHIP_BLOCKS, [0, 0, 0], 'all')
    const faces = all.positions.length / 12
    expect(faces).toBeGreaterThan(100)
    expect(faces).toBeLessThan(FIRST_SHIP_BLOCKS.length * 6)
    expect(all.index.length).toBe(faces * 6)
    for (let t = 0; t < all.index.length; t += 3) {
      const p = [0, 1, 2].map((k) => [0, 1, 2].map((a) => all.positions[all.index[t + k] * 3 + a]))
      const u = p[1].map((v, a) => v - p[0][a]), v = p[2].map((w, a) => w - p[0][a])
      const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const n = [0, 1, 2].map((a) => all.normals[all.index[t] * 3 + a])
      expect(cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2]).toBeGreaterThan(0)
    }
  })
  it('splits into solid and see-through, and the nose points down -Z', () => {
    const solid = meshShip(FIRST_SHIP_BLOCKS, [0, 0, 0], 'solid'), clear = meshShip(FIRST_SHIP_BLOCKS, [0, 0, 0], 'clear')
    expect(new Set(clear.kind)).toEqual(new Set([10, 14]))
    expect(solid.kind.includes(10)).toBe(false)
    let minZ = Infinity
    for (let i = 2; i < solid.positions.length; i += 3) minZ = Math.min(minZ, solid.positions[i])
    expect(minZ).toBe(-15)
  })
  it('reads a tile from the middle of its atlas cell', () => {
    const r = tileRect(1, 0)
    expect(r.u).toBeCloseTo(8 / 512); expect(r.v).toBeCloseTo(8 / 512); expect(r.side).toBeCloseTo(16 / 512)
  })
  it('makes an item model centred on the ship, coloured by its tiles', () => {
    const g = shipGeometry(FIRST_SHIP_BLOCKS)
    expect(g.positions.length).toBe(g.colors.length)
    expect(g.index.length).toBe(g.positions.length / 3)
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < g.positions.length; i += 3) { lo = Math.min(lo, g.positions[i]); hi = Math.max(hi, g.positions[i]) }
    expect(lo).toBeCloseTo(-hi)
    for (const c of g.colors) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThanOrEqual(1) }
  })
})

describe('the flight state', () => {
  it('gives speeds as shares of the top speed, whatever the steps are', () => {
    const s = makeShipFlightState(40)
    s.speed = 10; s.speedAsked = 60
    expect(speedShare(s)).toBe(0.25)
    expect(askedShare(s)).toBe(1)
    s.topSpeed = 0
    expect(speedShare(s)).toBe(0)
    s.topSpeed = 40; s.speed = NaN
    expect(speedShare(s)).toBe(0)
  })
})
