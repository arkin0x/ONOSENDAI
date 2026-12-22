/**
 * builderStepCorner.test.ts - STEP down, and a zoom, hold a "corner" shard
 * where its ghost stands (review of #988).
 *
 * Lowering STEP, and the first zoom while a deploy is lined up, put the build
 * cursor on the placement as it stands (store/buildStep.ts stepBuild,
 * store/useBuilder.ts). For a shard drawn from its gibson's centre that is
 * the old cell's centre; for a "corner" shard (DECK-0003 §1.21) it is the old
 * cell's low corner, which every finer cell keeps (lib/space.ts
 * cornerDeployPoint). Held at the centre instead, the corner ghost jumped by
 * half the old block on every axis.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The stores keep shards and deployments in localStorage; the test runs where
// there is none.
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { useShards } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useBuilder } from '../useBuilder'
import { stepBuild } from '../buildStep'
import { buildCursorOf, buildStepOf, moveStepOf } from '../../lib/buildCursor'
import { alignTo, deployPoint, shardDeployPoint, type Position } from '../../lib/space'
import { withOrigin } from '../../lib/shardOrigin'

const S = () => useCyberspace.getState()
const D = () => useShards.getState()

/** A spot with bits set all the way down, so no cell's corner or centre is it by accident. */
const SPOT: Position = { x: (1n << 70n) + 0x1d3c5a7f9n, y: (1n << 60n) + 0x2b4c3n, z: (1n << 72n) + 0x7e5a1n }

function benchShard(corner: boolean): ShardModel {
  const shard = withOrigin({ ...newShard('block'), unit: 0, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [1, 0, 0], c: [0, 1, 0] }, { p: [0, 1, 0], c: [0, 0, 1] }], faces: [[0, 1, 2]] } as ShardModel, corner)
  useWorkshop.setState({ shards: [shard], currentId: shard.id })
  return shard
}

function lineUp(corner: boolean, zoom: number, height: number): void {
  useCyberspace.setState({ scaleExp: zoom })
  D().startDeployShard(benchShard(corner).id)
  useShards.setState({ deployHeight: height, deployHeightAuto: false })
}

function stepTo(to: number): void {
  while (moveStepOf(S()) > to) stepBuild(-1)
  while (moveStepOf(S()) < to) stepBuild(1)
}

/** Where the ghost stands, as scene/ShardGhost.tsx works it out. */
const ghost = (corner: boolean): Position => shardDeployPoint(buildCursorOf(S()).position, buildStepOf(S()), D().deployHeight, corner)

beforeEach(() => {
  useShards.setState({ mine: [], deleted: {}, discovered: {}, pending: null, deployHeight: 0, deployUnit: 0, deployStatus: 'idle', deployError: null })
  useBuilder.getState().exit()
  S().clearFocus()
  useCyberspace.setState({ live: false, position: SPOT, anchor: SPOT, cursor: SPOT, scaleExp: 0, buildStep: null, buildSettle: null, buildExact: false, spectate: null, exploreIndex: null, transit: null })
})

afterEach(() => {
  useShards.setState({ pending: null, deployStatus: 'idle' })
  useBuilder.getState().exit()
  S().clearFocus()
})

describe('STEP down and up holds a corner ghost still', () => {
  it("a corner shard: at the 2^15 block's low corner through 2^10, 2^0 and back up to 2^15", () => {
    lineUp(true, 15, 20)
    expect(useBuilder.getState().active).toBe(true)
    const at = ghost(true)
    expect(at).toEqual({ x: alignTo(SPOT.x, 15), y: alignTo(SPOT.y, 15), z: alignTo(SPOT.z, 15) })
    for (const step of [10, 3, 0, 4, 12, 15]) {
      stepTo(step)
      expect(buildStepOf(S()), `step ${step}`).toBe(step)
      expect(ghost(true), `step ${step}`).toEqual(at)
      // Below the zoom the cursor is held on the corner, not the old cell's centre (back at the zoom it returns to the avatar).
      if (step < 15) expect(S().cursor, `step ${step}`).toEqual(at)
    }
  })

  it("a centre shard: unchanged, held at the block's centre", () => {
    lineUp(false, 15, 20)
    const at = ghost(false)
    expect(at).toEqual(deployPoint(SPOT, 15, 20))
    stepTo(10)
    stepTo(0)
    expect(S().cursor).toEqual(at)
    expect(ghost(false)).toEqual(at)
  })
})

describe('a zoom holds a corner ghost still', () => {
  it("a corner shard: zooming in holds the cursor on the block's low corner, and back out leaves it there", () => {
    lineUp(true, 15, 20)
    const at = ghost(true)
    S().adjustScale(-5)
    expect(S().buildExact).toBe(true)
    expect(S().cursor).toEqual(at)
    expect(ghost(true)).toEqual(at)
    S().adjustScale(5)
    expect(ghost(true)).toEqual(at)
  })

  it("a centre shard: unchanged, held at the block's centre", () => {
    lineUp(false, 15, 20)
    const at = ghost(false)
    S().adjustScale(-5)
    expect(S().cursor).toEqual(at)
    expect(ghost(false)).toEqual(at)
  })
})
