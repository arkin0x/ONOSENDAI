/**
 * farBuild.test.ts - far chunks' copies made in the background
 * (store/farBuild.ts): your own blocks as the device knows them (the ground at
 * the chunk's revision, your layer, your log), made without touching the
 * field: nothing is put in the world, so nothing that reads blocks (SURVEY,
 * SMASH, the walls) can ever meet a copy; nothing the field keeps is changed.
 */
import { describe, expect, it } from 'vitest'
import { CELLS, chunkKey, idx, type ChunkBase } from '../../lib/terrain/coords'
import { generate } from '../../lib/terrain/generate'
import { diffLayer, type Layer } from '../../lib/terrain/layer'
import { OPEN_GROUND } from '../../lib/terrain/groundRevision'
import { blocksSum, lodOf } from '../../lib/terrain/farLod'
import { lodAsync } from '../../lib/terrain/blocksClient'
import { fineQuads } from '../../lib/terrain/fineLod'
import { TerrainWorld } from '../../lib/terrain/world'
import { terrainWallItems } from '../../lib/terrain/walls'
import { farLods } from '../../terrain/farTerrain'
import { farBlocks, farBuildSettled, farBuildStats, wantFar } from '../farBuild'
import type { TerrainSession } from '../useTerrain'

const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const
const base: ChunkBase = { x: 32n * 500n, y: 32n * 20n, z: 32n * 700n, plane: 0 }
const key = chunkKey(base)

function field(over: Partial<TerrainSession> = {}): TerrainSession {
  return {
    owner: 'a'.repeat(64), plane: 0, world: new TerrainWorld({ x: 0n, y: 0n, z: 0n, plane: 0 }, AXES), pending: new Map(), layers: new Map(), surveyedKeys: new Set([key]),
    revisions: new Map([[key, { revision: 5, surveyed: 1 }]]), unreadable: new Set(), unknown: new Set(), building: new Set(), nextSeq: 1, db: null, version: 0, ready: Promise.resolve(), ...over,
  } as TerrainSession
}

describe('a far chunk\'s blocks for its copy', () => {
  it('are the generator\'s ground at the chunk\'s revision where you changed nothing', async () => {
    const got = await farBlocks(field(), key)
    expect(got && Array.from(got)).toEqual(Array.from(generate(base, null, 5).blocks))
  }, 60_000)

  it('carry your layer and your log over it', async () => {
    const ground = generate(base, null, 5).blocks
    const mine = ground.slice()
    for (let y = 0; y < 8; y++) for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) mine[idx(x, 24 + y, z)] = 12
    const layer: Layer = diffLayer(ground, mine, 0, 5)
    const s = field({ layers: new Map([[key, layer]]), pending: new Map([[key, [{ seq: 1, change: { chunk: key, cell: idx(31, 31, 31), id: 41, was: 0 } }]]]) })
    const got = await farBlocks(s, key)
    expect(got![idx(0, 24, 0)]).toBe(12)
    expect(got![idx(31, 31, 31)]).toBe(41)
    mine[idx(31, 31, 31)] = 41
    expect(Array.from(got!)).toEqual(Array.from(mine))
  }, 60_000)

  it('open ground (a plot) is empty but for what you built', async () => {
    const s = field({ revisions: new Map([[key, { revision: OPEN_GROUND, surveyed: 1 }]]) })
    const got = await farBlocks(s, key)
    expect(got!.every((v) => v === 0)).toBe(true)
  })

  it('a chunk you did not survey, or claimed at a revision this build does not know, is not made', async () => {
    expect(await farBlocks(field({ surveyedKeys: new Set() }), key)).toBeNull()
    expect(await farBlocks(field({ unknown: new Set([key]) }), key)).toBeNull()
  })
})

describe('the background', () => {
  it('makes the copies asked for and touches nothing of the field: no chunk in the world, no wall, nothing kept changed', async () => {
    farLods.clear()
    const s = field()
    const before = { chunks: s.world.chunks.size, version: s.version, layers: s.layers.size, pending: s.pending.size, revisions: s.revisions.size, unreadable: s.unreadable.size }
    const made = farBuildStats.made
    wantFar(s, [key])
    await farBuildSettled()
    expect(farBuildStats.made).toBe(made + 1)
    const kept = farLods.get(key)
    expect(kept?.lod && Array.from(kept.lod)).toEqual(Array.from(lodOf(generate(base, null, 5).blocks)))
    expect({ chunks: s.world.chunks.size, version: s.version, layers: s.layers.size, pending: s.pending.size, revisions: s.revisions.size, unreadable: s.unreadable.size }).toEqual(before)
    // What reads blocks reads the world: it holds none of this.
    expect(s.world.slotByKey(key)).toBeFalsy()
    expect(terrainWallItems(s.world)).toEqual([])
    expect(s.world.blockCs(Number(base.x), Number(base.y) + 1, Number(base.z))).toBe(0)
    // Asked again, nothing is made twice.
    wantFar(s, [key])
    await farBuildSettled()
    expect(farBuildStats.made).toBe(made + 1)
    wantFar(null, [])
  }, 60_000)

  it('a copy the field made from the real blocks is never overwritten by the background', async () => {
    farLods.clear()
    const exact = new Uint8Array(512).fill(7)
    farLods.note(key, exact, 3)
    wantFar(field(), [key])
    await farBuildSettled()
    expect(farLods.get(key)?.lod).toBe(exact)
    expect(farLods.get(key)?.version).toBe(3)
    wantFar(null, [])
  })

  it('a finer copy that comes after the chunk was mined is not taken for the mined chunk\'s', async () => {
    farLods.clear()
    const s = field()
    // Between asking and the answer the chunk is held, mined, and its copy noted from its blocks as they are now.
    const mined = generate(base, null, 5).blocks.slice()
    mined.fill(0, 0, 4096)
    const note = farLods.note.bind(farLods)
    let once = false
    farLods.note = (...a) => { note(...a); if (!once) { once = true; queueMicrotask(() => note(key, lodOf(mined), 7, blocksSum(mined))) } }
    try { wantFar(s, [{ key, rank: 5, fine: true }]); await farBuildSettled() } finally { farLods.note = note }
    expect(farLods.get(key)!.version).toBe(7)
    expect(farLods.get(key)!.fine).toBeUndefined()
    // Left alone, it has one.
    farLods.clear()
    wantFar(s, [{ key, rank: 5, fine: true }]); await farBuildSettled()
    expect(farLods.get(key)!.fine).toEqual(fineQuads(generate(base, null, 5).blocks))
  }, 60_000)

  it('a finer copy is taken only for the copy it was asked for: not once the chunk has other blocks, nor in another field', () => {
    farLods.clear()
    const old = new Uint8Array([1]), now = new Uint8Array([2])
    farLods.note(key, new Uint8Array(1), 8, 100)
    const first = farLods.get(key)!
    farLods.noteFine(key, first, old)
    expect(farLods.get(key)!.fine).toBe(old)
    // The same blocks under another version: still its own.
    farLods.note(key, new Uint8Array(1), 9, 100)
    expect(farLods.get(key)!.fine).toBe(old)
    // A block mined: the one of before goes at once, and does not come back however late it is answered.
    farLods.note(key, new Uint8Array(1), 10, 101)
    expect(farLods.get(key)!.fine).toBeUndefined()
    farLods.noteFine(key, first, old)
    expect(farLods.get(key)!.fine).toBeUndefined()
    const second = farLods.get(key)!
    farLods.noteFine(key, second, now)
    farLods.noteFine(key, first, old)
    expect(farLods.get(key)!.fine).toBe(now)
    // Another identity's field, of the very same ground.
    farLods.clear()
    farLods.note(key, new Uint8Array(1), 10, 101)
    farLods.noteFine(key, second, now)
    expect(farLods.get(key)!.fine).toBeUndefined()
    farLods.clear()
  })

  it('of a chunk whose copy holds another player\'s blocks the background makes no finer one, and says so', async () => {
    farLods.clear()
    const s = field(), theirs = generate(base, null, 5).blocks.slice()
    theirs.fill(0, 0, 4096)
    farLods.note(key, lodOf(theirs), 7, blocksSum(theirs))
    wantFar(s, [{ key, rank: 5, fine: true }]); await farBuildSettled()
    expect([farLods.get(key)!.fine, farLods.get(key)!.noFine]).toEqual([undefined, true])
    // Its blocks are others now: it may be asked for again.
    farLods.note(key, lodOf(generate(base, null, 5).blocks), 8, blocksSum(generate(base, null, 5).blocks))
    expect(farLods.get(key)!.noFine).toBeUndefined()
    wantFar(s, [{ key, rank: 5, fine: true }]); await farBuildSettled()
    expect(farLods.get(key)!.fine).toEqual(fineQuads(generate(base, null, 5).blocks))
    farLods.clear()
  }, 60_000)

  it('a copy stands for the held chunk only while its blocks are the very ones it was made from', async () => {
    farLods.clear()
    const blocks = generate(base, null, 5).blocks.slice()
    expect(await lodAsync(blocks)).toEqual({ lod: lodOf(blocks), sum: blocksSum(blocks) })
    farLods.note(key, lodOf(blocks), -1, blocksSum(blocks))
    const kept = farLods.get(key)!, finer = new Uint8Array([3])
    farLods.noteFine(key, kept, finer)
    const changes = farLods.changes
    expect(farLods.stands(key, 4, blocksSum(blocks))).toBe(true)
    expect(farLods.get(key)).toBe(kept)
    expect([farLods.fresh(key, 4), kept.fine === finer, farLods.changes]).toEqual([true, true, changes])
    // One block gone: it does not, and says nothing of the version it was asked for.
    const cell = blocks.findIndex((id) => id !== 0)
    blocks[cell] = 0
    expect(farLods.stands(key, 5, blocksSum(blocks))).toBe(false)
    expect([farLods.fresh(key, 5), kept.version]).toEqual([false, 4])
    farLods.clear()
    expect(farLods.stands(key, 5, blocksSum(blocks))).toBe(false)
  })

  it('a chunk that left and is held again never has a version it had before', () => {
    const at = { x: 0n, y: 0n, z: 0n, plane: 0 as const }
    const one = new TerrainWorld(at, AXES).slotAt(0, 0, 0, true)!
    one.version += 5000
    expect(new TerrainWorld(at, AXES).slotAt(0, 0, 0, true)!.version).toBeGreaterThan(one.version)
  })

  it('counts every cell of a chunk', () => { expect(CELLS).toBe(32768) })
})
