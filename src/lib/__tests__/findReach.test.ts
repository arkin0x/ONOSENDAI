/** findReach.test.ts: how far what a find draws reaches, never less than what is drawn, and how far anything is drawn. */

import { describe, expect, it } from 'vitest'
import { newShard, type ShardModel } from 'sno-core/shards'
import { reachOfFind } from '../findReach'
import { farCullUnits } from '../../scene/WorldShards'
import { sightOf } from '../../scene/buildZoom'
import type { Hidden } from '../hidden'

const at = { x: 1_000n, y: 1_000n, z: 1_000n }
const tower: ShardModel = { ...newShard('tower'), mode: 'points', unit: 4, extent: 30, vertices: [{ p: [0, 30, 0], c: [1, 1, 1] }, { p: [0, 0, 0], c: [1, 1, 1] }] }
const find = (more: Partial<Hidden>): Hidden => ({ type: 'shard', at, height: 12, ...more }) as Hidden

describe('reachOfFind', () => {
  it('is as far as the scene takes a shard to reach, at its scale', () => {
    expect(reachOfFind(find({ shard: tower })).far).toBeCloseTo(farCullUnits(tower) * 16)
    expect(reachOfFind(find({ shard: tower })).far).toBeGreaterThan(30 * 16)
  })

  it('takes in a glow', () => {
    const glows = { ...tower, extra: { glow: ['light', 2_400, 80] } } as ShardModel
    const more = reachOfFind(find({ shard: glows })).far - reachOfFind(find({ shard: tower })).far
    expect(farCullUnits(glows)).toBeGreaterThan(farCullUnits(tower))
    expect(more).toBeCloseTo((farCullUnits(glows) - farCullUnits(tower)) * 16)
  })

  it('is all of its cube where only a fetch would tell: placed objects, a look, a worn model', () => {
    expect(reachOfFind(find({ shard: { ...tower, parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }] } as ShardModel })).far).toBe(Infinity)
    expect(reachOfFind(find({ type: 'chest', inner: { tags: [['look', '{}']] } as unknown as Hidden['inner'] })).far).toBe(Infinity)
    expect(reachOfFind(find({ type: 'message', inner: { tags: [] } as unknown as Hidden['inner'] })).far).toBeLessThan(64)
  })
})

describe('sightOf', () => {
  it('grows with the zoom and with a view that reaches further', () => {
    expect(sightOf(384, 0)).toBeGreaterThanOrEqual(384)
    expect(sightOf(384, 4)).toBeGreaterThanOrEqual(384 * 16)
    expect(sightOf(1_536, 0)).toBeGreaterThanOrEqual(1_536)
    // Never under what every layer draws to at least.
    expect(sightOf(0, 0)).toBeGreaterThanOrEqual(192)
  })
})
