import { describe, expect, it } from 'vitest'
import { SKIFF } from '../../../lib/ships/shipDef'
import { plainHullGeometry, shareOf, shipBodyKey, shipBodyOf } from '../shipBodies'

describe("other people's ships, by kind", () => {
  it('the Skiff is the light ship in black metal, built with its own fire', () => {
    const look = shipBodyOf(SKIFF.id)
    expect(typeof look.build).toBe('function')
    expect(look.width).toBe(3)
    expect(look.steps).toBe(SKIFF.steps)
  })
  it('a kind this version does not know is a plain hull, not the Skiff and not nothing', () => {
    for (const kind of [undefined, '', 'frigate-from-next-year']) {
      const look = shipBodyOf(kind)
      expect(look.build).toBeUndefined()
      expect(look.geometry).toBe(plainHullGeometry)
    }
  })
  it('the plain hull is pointed, wider than tall, and dark', () => {
    const g = plainHullGeometry()
    expect(g.index.length % 3).toBe(0)
    expect(g.positions.length).toBe(g.index.length * 3)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, atNose = 0
    for (let i = 0; i < g.positions.length; i += 3) {
      minX = Math.min(minX, g.positions[i]); maxX = Math.max(maxX, g.positions[i])
      minY = Math.min(minY, g.positions[i + 1]); maxY = Math.max(maxY, g.positions[i + 1])
      minZ = Math.min(minZ, g.positions[i + 2])
    }
    // The nose is one point, toward -Z, on the middle line.
    for (let i = 0; i < g.positions.length; i += 3) if (g.positions[i + 2] === minZ) { atNose++; expect(g.positions[i]).toBe(0) }
    expect(atNose).toBeGreaterThan(0)
    expect(maxX - minX).toBeGreaterThan((maxY - minY) * 2)
    expect(-minX).toBeCloseTo(maxX, 6)
    for (const c of g.colors) { expect(c).toBeGreaterThan(0.05); expect(c).toBeLessThan(0.5) }
  })
  it("a name that is something on every object is a kind not known, and is kept under one name", () => {
    for (const kind of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 42, null, {}, ['skiff']]) {
      const look = shipBodyOf(kind)
      expect(look.geometry).toBe(plainHullGeometry)
      expect(typeof look.width).toBe('number')
      expect(shipBodyKey(kind)).toBe('')
    }
    expect(shipBodyKey(SKIFF.id)).toBe(SKIFF.id)
  })
  it('a number out of a message is a share, and anything else is nothing', () => {
    expect(shareOf(0.4)).toBe(0.4)
    expect(shareOf(7)).toBe(1)
    expect(shareOf(Infinity)).toBe(1)
    for (const x of [-1, NaN, -Infinity, '1', null, undefined, {}]) expect(shareOf(x)).toBe(0)
  })
})
