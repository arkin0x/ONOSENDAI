/**
 * prizeTurn.test.ts - every prize that had only a flat icon on its tap card and in the bag's prize row has a model to
 * turn there (owner, 2026-12-25: "missile battery is missing its 3D graphic"; lib/blueprint/prizeTurn.ts): the Missile
 * Battery's own, the Compiler's, and the ones made in code as a shard (geometryShard.ts), the missiles' dart, each
 * Salvage, the Sailfin. The prizes that already turn are left to their own readers, and the Skiff keeps its mark.
 */

import { describe, expect, it } from 'vitest'
import { shardOfGeometry, GEOMETRY_SHARD_REACH } from '../geometryShard'
import { prizeTurnModel, turnsFromHere } from '../prizeTurn'
import { batteryModel } from '../batteryModel'
import { compilerModel } from '../compilerModel'
import { missileGeometry } from '../../swarm/missileModel'
import { MISSILE_BATTERY_COUNT, MISSILE_COUNT } from '../../swarm/swarmRules'
import { SAILFIN, SKIFF } from '../../ships/shipDef'

const at = (v: { p: number[]; t?: number[] }): number[] => v.p.map((x, a) => x + (v.t?.[a] ?? 0) / 120)

describe('a prize made in code, as a shard', () => {
  it('keeps every corner, face and colour, centred and at one size', () => {
    const g = missileGeometry()
    const s = shardOfGeometry(g, 'dart', 'Dart')
    expect(s.mode).toBe('solid')
    expect(s.vertices).toHaveLength(g.positions.length / 3)
    expect(s.faces).toHaveLength(g.index.length / 3)
    expect(s.facecolors).toHaveLength(s.faces.length)
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
    for (const v of s.vertices) at(v).forEach((x, a) => { lo[a] = Math.min(lo[a], x); hi[a] = Math.max(hi[a], x) })
    for (let a = 0; a < 3; a++) expect(Math.abs(lo[a] + hi[a])).toBeLessThan(0.02)
    expect(Math.max(...hi)).toBeCloseTo(GEOMETRY_SHARD_REACH, 1)
    // The dart stands nose up: its longest side is Y. Its colours are the dart's own.
    expect(hi[1]).toBeGreaterThan(hi[0] * 2)
    expect(s.vertices[0].c).toEqual([g.colors[0], g.colors[1], g.colors[2]])
    for (const v of s.vertices) for (const t of v.t ?? []) { expect(t).toBeGreaterThanOrEqual(0); expect(t).toBeLessThan(120) }
  })

  it('is turned from render axes to the shard\'s without being mirrored: Z negated, each face wound the other way', () => {
    const g = { positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), colors: new Float32Array(12).fill(1), index: [0, 1, 2, 0, 2, 3] }
    const s = shardOfGeometry(g, 'x', 'X')
    expect(s.faces).toEqual([[0, 2, 1], [0, 3, 2]])
    // The corner out along render +Z is the one furthest along the shard's -Z.
    const z = s.vertices.map((v) => at(v)[2])
    expect(z[3]).toBeLessThan(z[0])
  })

  it('an empty one is an empty shard', () => {
    const s = shardOfGeometry({ positions: new Float32Array(0), colors: new Float32Array(0), index: [] }, 'none', 'None')
    expect(s.vertices).toHaveLength(0)
    expect(s.faces).toHaveLength(0)
  })
})

describe('what turns on the tap card and stands in the bag\'s prize row', () => {
  const tool = (t: string, more: object = {}) => ({ type: 'tool', tool: t, ...more })

  it('the Missile Battery turns as its own model, and the Compiler as its own', async () => {
    expect(await prizeTurnModel(tool('missile', { count: MISSILE_BATTERY_COUNT }))).toBe(await batteryModel())
    expect(await prizeTurnModel(tool('compiler'))).toBe(await compilerModel())
  })

  it('the missiles, each Salvage and the Sailfin turn as the shapes they stand as in the world, made once each', async () => {
    const dart = await prizeTurnModel(tool('missile', { count: MISSILE_COUNT }))
    expect(dart!.faces).toHaveLength(missileGeometry().index.length / 3)
    expect(await prizeTurnModel(tool('missile', { count: MISSILE_COUNT }))).toBe(dart)
    const tiers = await Promise.all([1, 2, 3].map((tier) => prizeTurnModel(tool('salvage', { tier }))))
    for (const m of tiers) expect(m!.faces.length).toBeGreaterThan(20)
    // One more ring a tier.
    expect(tiers[1]!.faces.length).toBeGreaterThan(tiers[0]!.faces.length)
    expect(tiers[2]!.faces.length).toBeGreaterThan(tiers[1]!.faces.length)
    const sailfin = await prizeTurnModel(tool('ship', { ship: SAILFIN.id }))
    expect(sailfin!.faces.length).toBeGreaterThan(20)
  })

  it('the Skiff is left as it is, and so are the prizes that already turn, a block and a shard', async () => {
    expect(turnsFromHere(tool('ship', { ship: SKIFF.id }))).toBe(false)
    expect(await prizeTurnModel(tool('ship', { ship: SKIFF.id }))).toBeNull()
    for (const t of ['quarry-charge', 'quarry-charge-plus', 'swarm-pod', 'aurora', 'beacon-flare']) expect(turnsFromHere(tool(t))).toBe(false)
    expect(turnsFromHere({ type: 'block' })).toBe(false)
    expect(turnsFromHere({ type: 'sno' })).toBe(false)
    for (const t of ['missile', 'salvage', 'voidsiren', 'compiler']) expect(turnsFromHere(tool(t))).toBe(true)
    expect(turnsFromHere(tool('ship', { ship: SAILFIN.id }))).toBe(true)
  })
})
