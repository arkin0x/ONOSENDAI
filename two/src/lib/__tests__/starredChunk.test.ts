/**
 * starredChunk.test.ts: a saved chunk's words and numbers (owner,
 * 2026-11-28): its name from its finds, the survey card's prompt for a rare
 * find, its card kept and drawn again, and where it is from you: chunks and
 * gibsons, the way (facing the sun without a view, left-handed: +Z ahead,
 * +X on your right; from where the live camera looks with one, at any yaw
 * and pitch), the height, and its place on the locator.
 */

import { describe, expect, it } from 'vitest'
import {
  autoLabel, cardOfSnapshot, chunkCentre, chunkKeyAt, chunkName, chunkWords, gibsonWords, roundedLog2, promptLine, sameSnapshot, snapshotOf, wayWords, whereIs, locatorPoint, topFinds, sunBearing, type Facing,
} from '../terrain/starredChunk'
import { Euler, Quaternion } from 'three'
import { viewHeading } from '../direction'
import { canonicalQuaternion, viewAxes } from '../space'
import { chunkKey, parseChunkKey } from '../terrain/coords'
import { surveyCard, assayBlocks } from '../terrain/assay'
import { CELLS, idx } from '../terrain/coords'
import { validSnapshot, type ChunkSnapshot } from '../starredChunksRecord'

const BASE = { x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n }
const key = (dx: number, dy: number, dz: number, plane = 0): string => chunkKey({ x: BASE.x + BigInt(dx * 32), y: BASE.y + BigInt(dy * 32), z: BASE.z + BigInt(dz * 32), plane })
const head = { x: BASE.x + 16n, y: BASE.y + 16n, z: BASE.z + 16n }

describe('where it is', () => {
  it('facing the sun, +Z is ahead and +X is on your right (left-handed); the arrow turns clockwise from the sun', () => {
    expect(whereIs(head, 0, key(0, 0, 3))).toMatchObject({ way: 'Ahead', deg: 0, chunks: 3n, gibsons: 96n })
    expect(whereIs(head, 0, key(2, 0, 0))).toMatchObject({ way: 'To the right', deg: 90, chunks: 2n })
    expect(whereIs(head, 0, key(-2, 0, 0))).toMatchObject({ way: 'To the left', deg: 270 })
    expect(whereIs(head, 0, key(0, 0, -1))).toMatchObject({ way: 'Behind you', deg: 180 })
    expect(whereIs(head, 0, key(3, 0, 3))).toMatchObject({ way: 'Ahead and to the right', deg: 45 })
    expect(whereIs(head, 0, key(-3, 0, -3))).toMatchObject({ way: 'Behind you to the left', deg: 225 })
  })

  // The live camera (owner, 2026-12-01: the arrow "seems to be assuming I'm facing the black sun and doesnt account for where im actually looking").
  describe('from where the camera looks', () => {
    const axes = viewAxes(canonicalQuaternion())
    /** The view facing the sun turned by `yaw` degrees (positive turns left, as three's Y turn) and pitched by `pitch` degrees (positive looks up). */
    const facing = (yaw: number, pitch = 0): Facing => {
      const q = new Quaternion().setFromEuler(new Euler((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, 'YXZ'))
      return { axes, heading: viewHeading(q) }
    }

    it('at rest it reads as facing the sun', () => {
      expect(whereIs(head, 0, key(0, 0, 3), facing(0))).toMatchObject({ way: 'Ahead', deg: 0 })
      expect(whereIs(head, 0, key(2, 0, 0), facing(0))).toMatchObject({ way: 'To the right', deg: 90 })
      expect(whereIs(head, 0, key(0, 0, -2), facing(0))).toMatchObject({ way: 'Behind you', deg: 180 })
      expect(whereIs(head, 0, key(-2, 0, 0), facing(0))).toMatchObject({ way: 'To the left', deg: 270 })
    })

    it('turned away from the sun, the sun\'s side is behind you and what was behind is ahead', () => {
      expect(whereIs(head, 0, key(0, 0, 3), facing(180))).toMatchObject({ way: 'Behind you', deg: 180 })
      expect(whereIs(head, 0, key(0, 0, -3), facing(180))).toMatchObject({ way: 'Ahead', deg: 0 })
      expect(whereIs(head, 0, key(2, 0, 0), facing(180))).toMatchObject({ way: 'To the left', deg: 270 })
      expect(whereIs(head, 0, key(-2, 0, 0), facing(180))).toMatchObject({ way: 'To the right', deg: 90 })
    })

    it('turned a quarter left or right, front, back, left and right follow the turn', () => {
      // A quarter to the left: the sun (+Z) is on your right, +X is behind you.
      expect(whereIs(head, 0, key(0, 0, 3), facing(90))).toMatchObject({ way: 'To the right', deg: 90 })
      expect(whereIs(head, 0, key(2, 0, 0), facing(90))).toMatchObject({ way: 'Behind you', deg: 180 })
      expect(whereIs(head, 0, key(-2, 0, 0), facing(90))).toMatchObject({ way: 'Ahead', deg: 0 })
      expect(whereIs(head, 0, key(0, 0, -2), facing(90))).toMatchObject({ way: 'To the left', deg: 270 })
      // A quarter to the right: +X ahead, the sun on your left, -Z on your right.
      expect(whereIs(head, 0, key(2, 0, 0), facing(-90))).toMatchObject({ way: 'Ahead', deg: 0 })
      expect(whereIs(head, 0, key(0, 0, 3), facing(-90))).toMatchObject({ way: 'To the left', deg: 270 })
      expect(whereIs(head, 0, key(-3, 0, -3), facing(-90))).toMatchObject({ way: 'Behind you to the right', deg: 135 })
    })

    it('looking up or down (pitch, up to straight down) never changes the way on the level', () => {
      for (const pitch of [-90, -60, -20, 30, 75, 90]) {
        expect(whereIs(head, 0, key(0, 0, -3), facing(180, pitch))).toMatchObject({ way: 'Ahead', deg: 0 })
        expect(whereIs(head, 0, key(0, 0, 3), facing(180, pitch))).toMatchObject({ way: 'Behind you', deg: 180 })
        expect(whereIs(head, 0, key(3, 0, 3), facing(-45, pitch))).toMatchObject({ way: 'Ahead', deg: 0 })
      }
    })

    it('the height is along the view\'s up, and straight above you has no way on the level', () => {
      expect(whereIs(head, 0, key(0, 2, 1), facing(180))).toMatchObject({ height: '64 gibsons above you' })
      const above = whereIs(head, 0, key(0, 2, 0), facing(30))!
      expect(above.level).toBe(0)
      expect(above.way).toBe('Straight up or down')
      // A view turned so cyberspace +Z is up: the height is along Z.
      const zUp = { right: { axis: 'x', dir: 1 }, up: { axis: 'z', dir: 1 }, out: { axis: 'y', dir: 1 } } as const
      expect(whereIs(head, 0, key(1, 0, 2), { axes: zUp, heading: [0, -1] })?.height).toBe('64 gibsons above you')
    })

    it('the locator turns with you: ahead is up the map, and the sun moves round its rim', () => {
      const behind = locatorPoint(whereIs(head, 0, key(0, 0, 1), facing(180))!)
      expect(behind.y).toBeGreaterThan(0)
      expect(behind.x).toBeCloseTo(0)
      expect(sunBearing(facing(0))).toBeCloseTo(0)
      expect(sunBearing(facing(180))).toBeCloseTo(180)
      expect(sunBearing(facing(90))).toBeCloseTo(90)
      expect(sunBearing()).toBe(0)
    })
  })

  it('says the height above or below you, and the largest axis gap as the gibsons', () => {
    expect(whereIs(head, 0, key(0, 2, 1))).toMatchObject({ height: '64 gibsons above you', gibsons: 64n, chunks: 2n })
    expect(whereIs(head, 0, key(1, -1, 0))?.height).toBe('32 gibsons below you')
    expect(whereIs(head, 0, key(1, 0, 0))?.height).toBe('Level with you')
    expect(whereIs({ ...head, y: head.y + 1n }, 0, key(1, 0, 0))?.height).toBe('1 gibson below you')
  })

  it('inside the chunk you are there; in the other plane it says so', () => {
    expect(whereIs(head, 0, key(0, 0, 0))).toMatchObject({ inside: true, way: 'You are in it', chunks: 0n })
    const other = whereIs(head, 1, key(0, 0, 0))
    expect(other?.samePlane).toBe(false)
    expect(other?.inside).toBe(false)
    expect(whereIs(head, 0, 'nonsense')).toBeNull()
  })

  it('the way reads a long way off without losing its proportions', () => {
    const far = 1n << 80n
    expect(wayWords(far, far)).toEqual({ deg: 45, way: 'Ahead and to the right' })
    expect(wayWords(0n, 0n).way).toBe('Straight up or down')
  })

  it('the locator puts the sun at the top: ahead is up the map, right is right; a far chunk sits at the rim', () => {
    const ahead = locatorPoint(whereIs(head, 0, key(0, 0, 1))!)
    expect(ahead.y).toBeLessThan(0)
    expect(ahead.x).toBeCloseTo(0)
    expect(ahead.past).toBe(false)
    const right = locatorPoint(whereIs(head, 0, key(1, 0, 0))!)
    expect(right.x).toBeGreaterThan(0)
    const far = locatorPoint(whereIs(head, 0, key(100, 0, 0))!)
    expect(far.past).toBe(true)
    expect(far.x).toBeCloseTo(1)
    expect(far.span).toBe(16)
  })

  it('a chunk\'s centre and the key a gibson is in', () => {
    const c = parseChunkKey(key(1, 0, 0))!
    expect(chunkCentre(c)).toEqual({ x: c.x + 16n, y: c.y + 16n, z: c.z + 16n })
    expect(chunkKeyAt({ x: c.x + 31n, y: c.y, z: c.z + 5n }, 0)).toBe(key(1, 0, 0))
  })
})

describe('names and the prompt', () => {
  const snap: ChunkSnapshot = { g: 'volcanic', k: 14, m: 11, r: [[42, 2, 0, 0], [7, 40, 3, 1], [8, 0, 5, 0], [1, 9000, 0, 1]], d: '0'.repeat(64), v: 0 }
  it('names a chunk by its best finds left, rarest first; by its ground when it holds nothing rare; your note first', () => {
    expect(autoLabel(snap)).toBe('Glowcore ×2, Cinderrock ×40')
    expect(topFinds(snap, 3)).toEqual([[42, 2], [7, 40]])
    expect(autoLabel({ ...snap, r: [[1, 9000, 0, 1]] })).toBe('Volcanic ground')
    expect(autoLabel(undefined)).toBe('Saved chunk')
    expect(chunkName({ n: 'Glowcore cave', s: snap })).toBe('Glowcore cave')
    expect(chunkName({ s: snap })).toBe('Glowcore ×2, Cinderrock ×40')
  })

  it('the card asks to be starred for Glowcore, Cinderrock and the rare band, never for common rock or Prismite', () => {
    const rows = (ids: number[]) => ({ finds: ids.map((id) => ({ id, name: ['', 'Gridstone'][id] ?? ({ 42: 'Glowcore', 7: 'Cinderrock', 8: 'Prismite', 193: 'Voidpearl' } as Record<number, string>)[id], count: 1, mined: 0, visible: 0, buried: 1, prized: false })) })
    expect(promptLine(rows([42]))).toBe('Glowcore here. Star this chunk to find it again.')
    expect(promptLine(rows([193, 42, 7]))).toBe('Voidpearl and Glowcore here. Star this chunk to find it again.')
    expect(promptLine(rows([7]))).toBe('Cinderrock here. Star this chunk to find it again.')
    expect(promptLine(rows([8]))).toBeNull()
    expect(promptLine(rows([]))).toBeNull()
  })
})

describe('the saved card', () => {
  it('keeps every kind\'s counts, the ground, the hardness and the core, and draws the same card again', () => {
    const b = new Uint8Array(CELLS).fill(1)
    for (let o = 31 * 1024; o < CELLS; o++) b[o] = 0
    b[idx(10, 10, 10)] = 42
    b[idx(11, 10, 10)] = 42
    const mined = new Uint32Array(256)
    mined[1] = 12
    const card = surveyCard(assayBlocks(b), { family: 'volcanic', maxK: 14, meanK: 11.234, top: 7 }, { mined })
    const s = snapshotOf(card, Date.UTC(2026, 10, 28))
    expect(s.g).toBe('volcanic')
    expect(s.k).toBe(14)
    expect(s.m).toBe(11.23)
    expect(s.r[0]).toEqual([42, 2, 0, 0])
    expect(s.d).toHaveLength(64)
    const back = cardOfSnapshot(s)
    expect(back.finds.map((r) => [r.id, r.count, r.mined])).toEqual(card.finds.map((r) => [r.id, r.count, r.mined]))
    expect(back.common.map((r) => [r.id, r.count, r.mined, r.visible])).toEqual(card.common.map((r) => [r.id, r.count, r.mined, r.visible]))
    expect(back.ground?.name).toBe('Volcanic')
    expect(Array.from(back.strata)).toEqual(Array.from(card.strata))
    expect(back.total).toBe(card.total)
    expect(back.minedTotal).toBe(12)
    expect(s.h).toBeUndefined()
    expect(back.hardness).toEqual({ max: 14, mean: 11.23 })
  })

  it('a revision 4 card keeps its hardness folded (|K - 8|, out of 8) through the record, and a revision 3 card does not', () => {
    const b = new Uint8Array(CELLS).fill(1)
    const card4 = surveyCard(assayBlocks(b), { family: 'frozen', maxK: 6, meanK: 4.5, top: 6, folded: { maxHardness: 6, meanHardness: 3.456 } })
    expect(card4.hardness).toEqual({ max: 6, mean: 3.456, folded: true })
    const s4 = snapshotOf(card4, null)
    expect([s4.k, s4.m, s4.h]).toEqual([6, 3.46, 1])
    // Through the sealed record's reader, and back to a card.
    const read = validSnapshot(JSON.parse(JSON.stringify(s4)))!
    expect(read.h).toBe(1)
    expect(cardOfSnapshot(read).hardness).toEqual({ max: 6, mean: 3.46, folded: true })
    // A snapshot that changes only from folded to not is a change.
    expect(sameSnapshot(s4, { ...s4, h: undefined })).toBe(false)
    const s3 = snapshotOf(surveyCard(assayBlocks(b), { family: 'frozen', maxK: 6, meanK: 4.5, top: 6 }), null)
    expect(s3.h).toBeUndefined()
    expect(validSnapshot({ ...s3, h: 2 })!.h).toBeUndefined()
  })
})

describe('distance words: in full up to 2^17, a power of 2 past it (owner, 2026-12-10)', () => {
  it('writes 0 and 1 in full, singular for 1', () => {
    expect(chunkWords(0n)).toBe('0 chunks')
    expect(chunkWords(1n)).toBe('1 chunk')
    expect(gibsonWords(1n)).toBe('1 gibson')
  })

  it('writes 131,072 (2^17 itself) in full and 131,073 as 2^17', () => {
    expect(chunkWords(131_072n)).toBe('131,072 chunks')
    expect(chunkWords(131_073n)).toBe('2^17 chunks')
    expect(gibsonWords(131_073n)).toBe('2^17 gibsons')
  })

  it('writes a 1e24-scale distance as its power of 2, rounded', () => {
    // The owner's shot: 1,005,507,580,947,255,521,233,226 chunks, log2 about 79.73.
    expect(chunkWords(1_005_507_580_947_255_521_233_226n)).toBe('2^80 chunks')
    expect(chunkWords(10n ** 24n)).toBe('2^80 chunks')
  })

  it('rounds log2 to the nearest whole number for any size, never through a whole Number', () => {
    expect(roundedLog2(1n)).toBe(0)
    expect(roundedLog2(1n << 17n)).toBe(17)
    expect(roundedLog2(1n << 85n)).toBe(85)
    expect(roundedLog2((1n << 85n) - 1n)).toBe(85)
    // Either side of 2^80.5 (about 1.70968e24) in the top bits.
    expect(roundedLog2(1_709_000_000_000_000_000_000_000n)).toBe(80)
    expect(roundedLog2(1_710_000_000_000_000_000_000_000n)).toBe(81)
    // 1.4 * 2^100 and 1.42 * 2^100: either side of sqrt(2).
    expect(roundedLog2(((1n << 100n) * 14n) / 10n)).toBe(100)
    expect(roundedLog2(((1n << 100n) * 142n) / 100n)).toBe(101)
  })
})
