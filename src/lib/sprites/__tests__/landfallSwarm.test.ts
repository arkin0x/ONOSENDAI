/**
 * The landfall swarm (DECK-0011 §3.10, draft): one in all of cyberspace, at the newest landfall at or below the
 * sprites' clock. Its id names it alone; the engine draws it near its landfall, and lets the old one go out when the
 * next landfall comes.
 */

import { describe, expect, it, vi } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { landfallCoord } from '../../hyperspace/landfall'
import { xyzOfHex } from '../../coordFast'
import { SWARM_CLASS, SWARM_DOMAIN, SWARM_LOOK_BACK } from '../constants'
import { SpriteEngine, SWARM_LEAVE_MS } from '../engine'
import { goneSprite, isSpriteIdEver } from '../gone'
import { spriteOfId } from '../id'
import { isSwarmId, newestLandfall, swarmIsReal, swarmBytes, swarmId, swarmInSight, swarmOf, swarmOfId, swarmStateAt } from '../landfallSwarm'
import { viewWidth } from '../near'
import { rhoOf } from '../resident'
import { spriteDetail } from '../detail'
import { spriteGroups } from '../../codexSprites'
import { fixtureBlocks, hash, spriteVectors as V, time } from './spritesFixture'

/** Block 975,256's hash: NTH's real anchor (seeds vectors), a landfall. */
const H975256 = '0000000000000000000141f15457e748a34aefc732f7ee674c7ef89b04d00de9'

describe('a landfall swarm', () => {
  const coord = landfallCoord(H975256)
  const s = swarmOf(coord, 975256)!

  it('sits on its landfall, in dataspace, with a genome from its place and block alone', () => {
    const at = xyzOfHex(coord.toString(16).padStart(64, '0'))!
    expect([s.bx, s.by, s.bz, s.plane]).toEqual([at.x, at.y, at.z, 0])
    expect(s.id).toBe(`${coord.toString(16).padStart(64, '0')}:L975256`)
    expect(swarmId(coord, 975256)).toBe(s.id)
    const pre = new Uint8Array([...SWARM_DOMAIN, ...swarmBytes(coord, 975256)])
    expect(bytesToHex(s.digest)).toBe(bytesToHex(sha256(pre)))
    expect(swarmBytes(coord, 975256).length).toBe(36)
    expect([s.kind, s.family, s.kindId, s.n, s.lights]).toEqual(['swarm', 'swarm', 'landfall-swarm', SWARM_CLASS, 21])
    expect(rhoOf(s)).toBe((128 + s.size) / 16)
  })

  it('its id names it for ever: read back, it is the same swarm; it is never a gone one; another plane names none', () => {
    expect(isSwarmId(s.id)).toBe(true)
    expect(swarmOfId(s.id)!.digest).toEqual(s.digest)
    expect(spriteOfId(s.id)!.id).toBe(s.id)
    expect(isSpriteIdEver(s.id)).toBe(true)
    expect(goneSprite(s.id)).toBeNull()
    for (const bad of [`${s.id.slice(0, 64)}:L01`, `${s.id.slice(0, 64)}:L`, `${s.id.slice(0, 64)}:L99999999999`, s.id.toUpperCase()]) expect(spriteOfId(bad)).toBeNull()
    // The plane is the coordinate's last bit: a swarm is only ever in dataspace.
    expect(swarmOf(coord | 1n, 975256)).toBeNull()
  })

  it('is seen from 512 gibsons on every axis, in its plane only', () => {
    const near = { x: s.bx + 512n, y: s.by - 512n, z: s.bz }
    expect(swarmInSight(s, near, 0)).toBe(true)
    expect(swarmInSight(s, { ...near, x: s.bx + 513n }, 0)).toBe(false)
    expect(swarmInSight(s, near, 1)).toBe(false)
  })
})

describe('the newest landfall', () => {
  const book = (m: Record<number, boolean>) => (h: number): boolean | undefined => m[h]

  it('is the highest at or below the clock; a port leaves the swarm where it is', () => {
    expect(newestLandfall(12, book({ 10: true, 11: false, 12: false }))).toEqual({ height: 10 })
    expect(newestLandfall(12, book({ 12: true }))).toEqual({ height: 12 })
  })

  it('asks for the plane bits it lacks above the first landfall, and none past it', () => {
    expect(newestLandfall(12, book({ 10: true, 11: false }))).toEqual({ missing: [12] })
    expect(newestLandfall(12, book({ 10: true, 12: false }))).toEqual({ missing: [11] })
    expect(newestLandfall(12, book({}))).toEqual({ missing: Array.from({ length: SWARM_LOOK_BACK }, (_, i) => 12 - i).filter((h) => h >= 0) })
    // Every block of the look back a port: none (2^-48 at even odds).
    const ports: Record<number, boolean> = {}
    for (let h = 1000 - SWARM_LOOK_BACK + 1; h <= 1000; h++) ports[h] = false
    expect(newestLandfall(1000, book(ports))).toBeNull()
  })

  it('a swarm is before its block, here till a newer landfall, then gone; unknown while a bit between is', () => {
    const s = { height: 10 }
    expect(swarmStateAt(s, 9, book({}))).toBe('before')
    expect(swarmStateAt(s, 10, book({}))).toBe('here')
    expect(swarmStateAt(s, 12, book({ 11: false, 12: false }))).toBe('here')
    expect(swarmStateAt(s, 12, book({ 11: false, 12: true }))).toBe('left')
    expect(swarmStateAt(s, 12, book({ 12: false }))).toBeNull()
  })
})

describe('the engine draws it', () => {
  const p = V.sprites[1].positions[1]
  const k = p.k as number
  const hk = hash(k)!

  it('near its landfall at the clock, centred on it; the old one goes out when the next landfall comes, then leaves the frame', async () => {
    const bits: Record<number, boolean> = { [k]: true }
    const wantLandfalls = vi.fn()
    const blocks = { ...fixtureBlocks(970600), landfall: (h: number) => bits[h], wantLandfalls }
    const engine = new SpriteEngine(blocks)
    const s = swarmOf(landfallCoord(hk), k)!
    engine.setView({ at: { x: s.bx, y: s.by, z: s.bz }, plane: 0, width: viewWidth(0) })
    const f = engine.frame(p.t_ms)
    const i = f.sprites.findIndex((x) => x.id === s.id)
    expect(i).toBeGreaterThanOrEqual(0)
    expect(i).toBeLessThan(f.count)
    expect(Array.from(f.centre.subarray(i * 3, i * 3 + 3))).toEqual([0, 0, 0])
    expect([f.show[i], f.cls[i]]).toEqual([1, SWARM_CLASS])
    // The block it gathered at turns out a port, and the one below a landfall: it leaves for that one, which is elsewhere.
    bits[k] = false
    bits[k - 1] = true
    const g = engine.frame(p.t_ms + 1)
    const j = g.sprites.findIndex((x) => x.id === s.id)
    expect(j).toBeGreaterThanOrEqual(0)
    expect(g.show[j]).toBe(0)
    const later = engine.frame(p.t_ms + 1 + SWARM_LEAVE_MS)
    expect(later.sprites.slice(0, later.count).some((x) => x.kind === 'swarm')).toBe(false)
  })

  it('asks for the plane bits it lacks, and draws none meanwhile; none in the other plane', () => {
    const wantLandfalls = vi.fn()
    const engine = new SpriteEngine({ ...fixtureBlocks(970600), landfall: () => undefined, wantLandfalls })
    const s = swarmOf(landfallCoord(hk), k)!
    engine.setView({ at: { x: s.bx, y: s.by, z: s.bz }, plane: 0, width: viewWidth(0) })
    const f = engine.frame(p.t_ms)
    expect(f.sprites.slice(0, f.count).some((x) => x.kind === 'swarm')).toBe(false)
    expect(wantLandfalls).toHaveBeenCalled()
    expect(wantLandfalls.mock.calls[0][0][0]).toBe(k)
    const other = new SpriteEngine({ ...fixtureBlocks(970600), landfall: () => true, wantLandfalls })
    other.setView({ at: { x: s.bx, y: s.by, z: s.bz }, plane: 1, width: viewWidth(0) })
    const o = other.frame(p.t_ms)
    expect(o.sprites.slice(0, o.count).some((x) => x.kind === 'swarm')).toBe(false)
  })

  it('its card says where its landfall is and whether it is there', () => {
    const s = swarmOf(landfallCoord(hk), k)!
    const ctx = { wallMs: p.t_ms, clock: 970600, time, hash }
    const here = spriteDetail(s.id, null, { ...ctx, landfall: (h: number) => (h === k ? true : h > k ? false : undefined) })!
    expect(here.landfall).toEqual({ height: k, state: 'here' })
    expect(here.name).toBe('Landfall swarm')
    expect(here.homePoint).toEqual({ x: s.bx, y: s.by, z: s.bz })
    expect(here.now!.at).toEqual({ x: s.bx, y: s.by, z: s.bz })
    expect(here.ground.oneIn).toBe(1)
    const gone = spriteDetail(swarmOf(landfallCoord(hash(k - 1)!), k - 1)!.id, null, { ...ctx, landfall: (h: number) => h === k || h === k - 1 })!
    expect(gone.landfall!.state).toBe('left')
  })
})

describe('a made-up swarm id', () => {
  it('names no swarm once its block is known: another place, or a block that is a port', () => {
    const p = V.sprites[1].positions[1]
    const k = p.k as number
    const ctx = { wallMs: p.t_ms, clock: 970600, time, hash, landfall: (h: number) => h === k }
    const real = swarmOf(landfallCoord(hash(k)!), k)!
    expect(swarmIsReal(real, hash, ctx.landfall)).toBe(true)
    expect(spriteDetail(real.id, null, ctx)).not.toBeNull()
    // The landfall of another block, under this block's height.
    const elsewhere = swarmOf(landfallCoord(hash(k - 1)!), k)!
    expect(swarmIsReal(elsewhere, hash, ctx.landfall)).toBe(false)
    expect(spriteDetail(elsewhere.id, null, ctx)).toBeNull()
    // A port's block.
    const port = swarmOf(landfallCoord(hash(k - 1)!), k - 1)!
    expect(spriteDetail(port.id, null, ctx)).toBeNull()
    // A block this reader has no header for: nothing said yet.
    expect(swarmIsReal({ id: real.id, height: 1 }, () => undefined)).toBeUndefined()
  })
})

describe('the CODEX', () => {
  it('holds one tile for the swarm, wherever it was seen: from the first time, opening the newest landfall', () => {
    const a = swarmOf(landfallCoord(H975256), 975256)!
    const b = swarmOf(landfallCoord(hash(970550)!), 970550)!
    const groups = spriteGroups({ watched: {}, seen: { [a.id]: 200, [b.id]: 100 } })
    const g = groups.find((x) => x.family === 'swarm')!
    expect(g.word).toBe('SWARMS')
    expect(g.tiles.map((t) => [t.id, t.name, t.first])).toEqual([[a.id, 'Landfall swarm', 100]])
  })
})
