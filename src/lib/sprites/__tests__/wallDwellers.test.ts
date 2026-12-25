/**
 * Wall dwellers (DECK-0011 §3.11, draft): a patch of a wall of height 8 or more rolls once; its dweller stays on the
 * wall's plane, gliding each block to a point of its patch.
 */

import { describe, expect, it } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { PATCH_BITS, W_ODDS_SHIFT, WALL_CLASS, WALL_DOMAIN, WALL_MIN_HEIGHT } from '../constants'
import { SpriteEngine } from '../engine'
import { spriteTileName } from '../../codexSprites'
import { goneSprite, isSpriteIdEver } from '../gone'
import { spriteOfId } from '../id'
import { positionAt, MtpBook } from '../motion'
import { viewWidth } from '../near'
import { rhoOf } from '../resident'
import { spriteDetail } from '../detail'
import { lineHeight } from '../../hxWall'
import { W_THRESHOLD, wallHx, wallBytes, wallDwellerOf, wallDwellersNear, wallHeight, wallPatchesNear, wallTargetAt, type WallDweller } from '../wallDweller'
import { fixtureBlocks, hash, MTP_FLOOR, spriteVectors as V, time } from './spritesFixture'

const P = 1n << BigInt(PATCH_BITS)
const flat = (): number => 8

/** The first dweller on the x wall at `x`, scanning patches along y. */
function firstOn(x: bigint, y0 = 0n, z = 1n << 40n): WallDweller {
  for (let i = 0n; i < 200000n; i++) {
    const s = wallDwellerOf(0, x, y0 + i * P, z, 0, flat)
    if (s) return s
  }
  throw new Error('none found')
}

describe('walls', () => {
  it('a wall is as tall as the trailing zeros of its place, plus one', () => {
    expect([1n, 2n, 4n, 128n, 256n, 384n, 3n].map(wallHeight)).toEqual([1, 2, 3, 8, 9, 8, 1])
    expect(wallHeight(0n)).toBe(0)
  })

  it('the patches near a point are every patch of every tall wall in reach, and only those', () => {
    const at = { x: 1000n, y: 1000n, z: 1000n }
    const near = wallPatchesNear(at, 200)
    for (const [axis, bx, by, bz] of near) {
      const b = [bx, by, bz]
      expect(b[axis] % P).toBe(0n)
      expect(wallHeight(b[axis])).toBeGreaterThanOrEqual(WALL_MIN_HEIGHT)
      for (let a = 0; a < 3; a++) {
        if (a === axis) expect(b[a] >= 800n && b[a] <= 1200n).toBe(true)
        else expect(b[a] % P === 0n && b[a] + P > 800n && b[a] <= 1200n).toBe(true)
      }
    }
    // Walls at 896, 1024 and 1152 on each axis; patches 768 to 1152 on the others (4 x 4): 3 x 16 x 3.
    expect(near.length).toBe(144)
    // None past the end of an axis: no wall at 2^85 and no patch beyond it, whose id would name one on the near side.
    const edge = (1n << 85n) - 100n
    const far = wallPatchesNear({ x: edge, y: edge, z: edge }, 300)
    expect(far.length).toBeGreaterThan(0)
    for (const [, ...b] of far) for (const v of b) expect(v <= (1n << 85n) - 1n).toBe(true)
    expect(wallDwellerOf(0, 1n << 85n, 0n, 0n, 0, flat)).toBeNull()
    // None at 0.
    expect(wallPatchesNear({ x: 10n, y: 10n, z: 10n }, 100).filter(([a, ...b]) => b[a] === 0n)).toEqual([])
  })
})

describe('a wall dweller', () => {
  const s = firstOn(1024n)

  it('rolls once a patch: its genome from the wall, the patch and the axis', () => {
    expect(bytesToHex(s.digest)).toBe(bytesToHex(sha256(new Uint8Array([...WALL_DOMAIN, ...wallBytes(0, s.bx, s.by, s.bz, 0)]))))
    expect(s.roll).toBeLessThan(W_THRESHOLD)
    expect(W_THRESHOLD).toBe(2 ** (32 - W_ODDS_SHIFT))
    expect([s.kind, s.family, s.kindId, s.n, s.axis, s.height]).toEqual(['wall', 'wall', 'tessel', WALL_CLASS, 0, 11])
    expect(s.id).toMatch(/^[0-9a-f]{64}:W0$/)
    // No wall under height 8: a patch base off the 128 grid is refused, and a low wall holds none.
    expect(() => wallDwellerOf(0, 1000n, 0n, 0n, 0, flat)).toThrow()
  })

  it('a taller wall makes a larger one with more lights', () => {
    const low = firstOn(128n * 3n)
    const tall = firstOn(1n << 20n)
    expect([low.height, tall.height]).toEqual([8, 21])
    expect(rhoOf(tall) / rhoOf({ ...tall, height: 8 })).toBe(5)
    expect(tall.lights).toBeGreaterThanOrEqual(Math.min(21, 1 + 13))
  })

  it('its id names it for ever, and never a gone one', () => {
    expect(spriteOfId(s.id)!.digest).toEqual(s.digest)
    expect(isSpriteIdEver(s.id)).toBe(true)
    expect(goneSprite(s.id)).toBeNull()
    expect(spriteOfId(s.id.replace(':W0', ':W3'))).toBeNull()
  })

  it('each block sends it to a point of its patch on its wall, and it glides there', () => {
    const t = wallTargetAt(s, hash(970550)!)
    expect(t[0]).toBe(0)
    for (const a of [1, 2]) expect(t[a] >= 0 && t[a] < 2 ** (PATCH_BITS + 16) && Number.isInteger(t[a])).toBe(true)
    expect(wallTargetAt(s, hash(970551)!)).not.toEqual(t)
    const p = V.sprites[1].positions[1]
    const at = positionAt(s, p.t_ms, 970600, time, hash, flat, new MtpBook(time), MTP_FLOOR)!
    expect(at.P[0]).toBe(0)
  })

  it('the engine draws the dwellers near the view where positionAt puts them', () => {
    const p = V.sprites[1].positions[1]
    const engine = new SpriteEngine(fixtureBlocks(970600))
    engine.setView({ at: { x: s.bx, y: s.by + 64n, z: s.bz + 64n }, plane: 0, width: viewWidth(0) })
    const f = engine.frame(p.t_ms)
    const i = f.sprites.findIndex((x) => x.id === s.id)
    expect(i).toBeGreaterThanOrEqual(0)
    expect(i).toBeLessThan(f.count)
    const want = positionAt(spriteOfId(s.id)!, p.t_ms, 970600, time, hash, undefined, new MtpBook(time), MTP_FLOOR)!
    expect(Array.from(f.units.subarray(i * 3, i * 3 + 3))).toEqual(want.P)
    expect(f.show[i]).toBe(1)
  })

  it('its wall\'s hX is the number the first-person hX walls and the hX boxes give that wall', () => {
    expect([8, 11, 12, 16, 40].map(wallHx)).toEqual([7, 10, 11, 15, 39])
    for (const x of [128n, 384n, 1024n, 3n << 12n, 1n << 17n, 5n << 30n]) expect(wallHx(wallHeight(x))).toBe(lineHeight(x))
  })

  it('its card says its wall, and its home is the middle of its patch on the wall', () => {
    const real = spriteOfId(s.id) as WallDweller
    const d = spriteDetail(s.id, null, { wallMs: V.sprites[1].positions[1].t_ms, clock: 970600, time, hash })!
    expect(d.wall).toEqual({ axis: 0, height: 11 })
    expect(d.name).toBe('Tessel')
    expect(d.homePoint).toEqual({ x: real.bx, y: real.by + 64n, z: real.bz + 64n })
    expect(d.now!.at.x).toBe(real.bx)
    expect(d.ground.oneIn).toBe(2 ** W_ODDS_SHIFT)
  })

  it('a zoomed-out view rolls no more squares than a near one', () => {
    const p = V.sprites[1].positions[1]
    const engine = new SpriteEngine(fixtureBlocks(970600))
    engine.setView({ at: { x: s.bx, y: s.by + 64n, z: s.bz + 64n }, plane: 0, width: viewWidth(24) })
    const f = engine.frame(p.t_ms)
    expect(f.sprites.slice(0, f.count).some((x) => x.id === s.id)).toBe(true)
    expect(wallPatchesNear({ x: 0n, y: 0n, z: 0n }, 256 + 32).length).toBeLessThan(1000)
  })

  it('its CODEX tile is named for its wall, not its size', () => {
    expect(spriteTileName(s)).toBe(s.side === 'pale' ? 'Wall dweller' : `${s.side === 'blue' ? 'Blue' : 'Red'} wall dweller`)
  })

  it('about one patch in 2^W_ODDS_SHIFT holds one', () => {
    const near = wallDwellersNear({ x: 1n << 30n, y: 1n << 30n, z: 1n << 30n }, 0, 2048, flat)
    const patches = wallPatchesNear({ x: 1n << 30n, y: 1n << 30n, z: 1n << 30n }, 2048).length
    expect(near.length).toBeGreaterThan(patches / 2 ** W_ODDS_SHIFT / 3)
    expect(near.length).toBeLessThan((patches / 2 ** W_ODDS_SHIFT) * 3)
  })
})
