/** Which chunks come first and which are drawn in full while you walk or fly (terrain/ahead.ts). */
import { afterEach, describe, expect, it } from 'vitest'
import { FINE_FURTHER, TURN_REST_MS, ahead, beside, chunkRank, drawnFull, fineWanted, fullOffsets, fullRank, keepRank, keptMax, noteAhead, pathOffsets, resetAhead, type V3 } from '../ahead'

const N: V3 = [0, 0, 1], E: V3 = [1, 0, 0]
const HERE: V3 = [0.5, 0.5, 0.5]
/** At rest at `at`, looking `look`: the second call is a second on, so no speed is made of the first. */
const stand = (look: V3, ship: boolean, ring = 2, at: V3 = HERE): void => { resetAhead(); noteAhead(true, look, at, ship, ring, 0); noteAhead(true, look, at, ship, ring, 1000) }
/** How many chunks straight along `d` are drawn in full. */
const reach = (d: V3): number => { let n = 0; while (drawnFull([d[0] * (n + 1), d[1] * (n + 1), d[2] * (n + 1)], false)) n++; return n }
const flat = (): number => fullOffsets().filter((o) => o[1] === 0).length

afterEach(resetAhead)

describe('the shape', () => {
  it('reaches four chunks ahead in a ship with a finger, six with a mouse, and less on foot', () => {
    stand(N, true); expect(reach(N)).toBe(4)
    stand(N, false); expect(reach(N)).toBe(3)
    stand(N, true, 3); expect(reach(N)).toBe(6)
    stand(N, false, 3); expect(reach(N)).toBe(5)
  })
  it('holds no more chunks on the flat than the even ring did, whichever way you look', () => {
    for (const ship of [true, false]) for (const ring of [2, 3]) for (let a = 0; a < 360; a += 15) {
      stand([Math.sin((a * Math.PI) / 180), 0, Math.cos((a * Math.PI) / 180)], ship, ring)
      expect(flat()).toBeLessThanOrEqual((2 * ring + 1) ** 2 + 4)
      expect(flat()).toBeGreaterThanOrEqual(5 * ring + 3)
      expect(fullOffsets().length).toBeLessThanOrEqual((2 * ring + 1) ** 3)
    }
  })
  it('always holds the chunks beside yours, your own first', () => {
    stand(N, true)
    const all = fullOffsets()
    expect(all[0]).toEqual([0, 0, 0])
    const near = all.slice(0, 27)
    for (const o of near) expect(beside(o)).toBe(true)
    expect(new Set(near.map(String)).size).toBe(27)
  })
  it('takes what is ahead before what is aside, and what is behind last', () => {
    stand(N, true)
    expect(chunkRank([0, 0, 3])).toBeLessThan(chunkRank([3, 0, 0]))
    expect(chunkRank([3, 0, 0])).toBeLessThan(chunkRank([0, 0, -3]))
    expect(chunkRank([0, 0, 2])).toBeLessThan(chunkRank([0, 0, 3]))
  })
  it('wants the finer copies only just past the full ones ahead', () => {
    stand(N, true)
    expect(fineWanted([0, 0, 6], false)).not.toBeNull()
    expect(fineWanted([0, 0, Math.ceil(fullRank() + FINE_FURTHER) + 1], false)).toBeNull()
    expect(fineWanted([4, 0, 0], false)).toBeNull()
    expect(fineWanted([0, 0, -3], false)).toBeNull()
  })
})

describe('calm', () => {
  it('a glance changes nothing; a look that stays is followed', () => {
    stand(N, true)
    const v = ahead.version
    expect(noteAhead(true, E, HERE, true, 2, 1100)).toBe(false)
    expect(noteAhead(true, N, HERE, true, 2, 1300)).toBe(false)
    expect(noteAhead(true, E, HERE, true, 2, 1400)).toBe(false)
    expect(ahead.version).toBe(v)
    expect(noteAhead(true, E, HERE, true, 2, 1400 + TURN_REST_MS)).toBe(true)
    expect(ahead.dir[0]).toBeCloseTo(1)
  })
  it('spinning round changes nothing until you stop', () => {
    stand(N, true)
    const v = ahead.version
    let t = 1000
    for (; t < 5000; t += 50) { const a = (t / 2000) * 2 * Math.PI; noteAhead(true, [Math.sin(a), 0, Math.cos(a)], HERE, true, 2, t) }
    expect(ahead.version).toBe(v)
    for (; t < 6000; t += 50) noteAhead(true, E, HERE, true, 2, t)
    expect(ahead.version).toBe(v + 1)
    expect(ahead.dir[0]).toBeCloseTo(1)
  })
  it('a small turn is never followed', () => {
    stand(N, true)
    const v = ahead.version
    for (let t = 1000; t < 9000; t += 100) noteAhead(true, [Math.sin(0.3), 0, Math.cos(0.3)], HERE, true, 2, t)
    expect(ahead.version).toBe(v)
  })
  it('one drawn in full stays so a good way past the line', () => {
    stand(N, true)
    const off: V3 = [0, 0, 5]
    expect(chunkRank(off)).toBeGreaterThan(fullRank()); expect(chunkRank(off)).toBeLessThan(keepRank())
    expect(drawnFull(off, false)).toBe(false); expect(drawnFull(off, true)).toBe(true)
  })
  it('flying fast, looking aside does not take the way you go out of what is drawn', () => {
    resetAhead()
    // 64 blocks a second along +z, looking along +x.
    for (let t = 0; t <= 3000; t += 100) noteAhead(true, E, [0.5, 0.5, 0.5 + (2 * t) / 1000], true, 2, t)
    expect(ahead.dir[2]).toBeGreaterThan(0.9)
  })
  it('a hop is not travel', () => {
    stand(N, true)
    noteAhead(true, N, [4000.5, 0.5, 0.5], true, 2, 2000)
    expect(ahead.vel).toEqual([0, 0, 0])
  })
  it('keeps no more made than the even ring could hold', () => {
    expect(keptMax(2)).toBeLessThanOrEqual(125); expect(keptMax(3)).toBeLessThanOrEqual(343)
  })
})

describe("a ground vehicle's way ahead (pathOffsets)", () => {
  it('along the way, the chunks under it and either side, nearest first, out to its reach and never past', () => {
    // At the middle of chunk (0, 0, 0), riding -z, down -y, 4 chunks ahead.
    const offs = pathOffsets([0.5, 0.5, 0.5], [0, 0, -1], [0, -1, 0], 4)
    const keys = offs.map((o) => o.join(','))
    expect(keys[0]).toBe('0,0,0')
    for (let z = 0; z >= -4; z--) expect(keys).toContain(`0,0,${z}`)
    // The ground under it, a quarter chunk down, from the middle of a chunk stays in it; either side, further on.
    expect(keys).toContain('-1,0,-4')
    expect(keys).toContain('1,0,-4')
    expect(offs.every((o) => o[2] <= 0 && o[2] >= -5)).toBe(true)
    expect(new Set(keys).size).toBe(keys.length)
    // Nearest first along the way.
    const along = offs.filter((o) => o[0] === 0 && o[1] === 0).map((o) => o[2])
    expect(along).toEqual([...along].sort((a, b) => b - a))
  })
  it('near a chunk floor, the chunk under it too; and never more than asked', () => {
    const offs = pathOffsets([0.5, 0.1, 0.5], [1, 0, 0], [0, -1, 0], 2)
    expect(offs.map((o) => o.join(','))).toContain('0,-1,0')
    expect(pathOffsets([0.5, 0.5, 0.5], [1, 0, 0], [0, -1, 0], 1000, 20)).toHaveLength(20)
  })
})
