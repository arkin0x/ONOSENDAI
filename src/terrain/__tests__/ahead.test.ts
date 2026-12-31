/**
 * Which chunks are drawn in full while you walk or fly, and in what order they are made (terrain/ahead.ts). Owner,
 * 2026-12-30: on the screen at all means full detail; the draw distance alone makes a chunk coarse.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { setFarReach } from '../farTerrain'
import {
  FINE_FURTHER, FULL_MAX_TOUCH, SEEN_HOLD_MS, TURN_REST_MS, ahead, beside, chunkDist, chunkRank, drawnFull, fineWanted, fullMax, fullOffsets, fullRadius, fullRank, keepRank,
  askedRadius, meshWanted, noteAhead, noteSeen, noteView, onScreen, pathOffsets, resetAhead, seenLately, setFullFit, type V3,
} from '../ahead'

const N: V3 = [0, 0, 1], E: V3 = [1, 0, 0], UP: V3 = [0, 1, 0]
const HERE: V3 = [0.5, 0.5, 0.5]
/** At rest at `at`, looking `look`: the second call is a second on, so no speed is made of the first. */
const stand = (look: V3, ship: boolean, ring = 3, at: V3 = HERE): void => { resetAhead(); noteAhead(true, look, at, ship, ring, 0); noteAhead(true, look, at, ship, ring, 1000) }
/** The camera at HERE looking north, a screen `w` by `h` with a vertical field of view of `fov` degrees. */
const screen = (w: number, h: number, fov = 70, now = 1000, f: V3 = N): void => {
  const ty = Math.tan((fov * Math.PI) / 360)
  const r: V3 = f === N ? [-1, 0, 0] : [0, 0, 1]
  noteView(HERE, f, r, UP, ty * (w / h), ty, now)
}
/** How many chunks straight along `d` are drawn in full. */
const reach = (d: V3): number => { let n = 0; while (drawnFull([d[0] * (n + 1), d[1] * (n + 1), d[2] * (n + 1)], false)) n++; return n }

afterEach(() => { resetAhead(); setFarReach(0) })

describe('on the screen at all, and near: full', () => {
  it('a chunk in the very corner of a wide screen and of a tall one is on the screen, and drawn in full', () => {
    setFarReach(16)
    for (const [w, h] of [[1440, 900], [412, 915]] as const) {
      stand(N, true); screen(w, h)
      const ty = Math.tan((70 * Math.PI) / 360), tx = ty * (w / h)
      // Four chunks on, at the corner of the view.
      const corner: V3 = [Math.round(-4 * tx), Math.round(4 * ty), 4]
      expect(onScreen(corner)).toBe(true)
      expect(drawnFull(corner, false)).toBe(true)
    }
  })
  it('the tall screen leaves out what is well past its narrow sides, and keeps it in full all the same', () => {
    setFarReach(16)
    stand(N, true); screen(412, 915)
    const aside: V3 = [-6, 0, 2]
    expect(onScreen(aside)).toBe(false)
    expect(drawnFull(aside, false)).toBe(true)
  })
  it('where you look never makes a chunk coarse: the same reach straight ahead, aside, behind, up and down', () => {
    setFarReach(16)
    for (const ship of [true, false]) {
      stand(N, ship); screen(1440, 900)
      const ahead1 = reach(N)
      expect(ahead1).toBe(Math.floor(fullRadius(16, false)))
      for (const d of [E, [-1, 0, 0], [0, 0, -1], UP, [0, -1, 0]] as V3[]) expect(reach(d)).toBe(ahead1)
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
})

describe('just left the screen: still full', () => {
  it('a chunk that has turned out of view stays drawn, made and first in line for the budget while SEEN_HOLD_MS lasts', () => {
    setFarReach(16)
    stand(N, true); screen(1440, 900, 70, 1000)
    const off: V3 = [0, 0, 5]
    expect(onScreen(off)).toBe(true)
    noteSeen(off, 1000)
    const onRank = chunkRank(off)
    // Turned round to the east.
    screen(1440, 900, 70, 2000, E)
    expect(onScreen(off)).toBe(false)
    expect(drawnFull(off, true)).toBe(true)
    expect(meshWanted(off)).toBe(true)
    expect(seenLately(off, 1000 + SEEN_HOLD_MS)).toBe(true)
    expect(chunkRank(off)).toBe(onRank)
    // Long after, off the screen it ranks behind what is on it, and is still drawn while held.
    screen(1440, 900, 70, 1000 + SEEN_HOLD_MS + 1, E)
    expect(seenLately(off)).toBe(false)
    expect(chunkRank(off)).toBeGreaterThan(chunkRank([5, 0, 0]))
    expect(drawnFull(off, true)).toBe(true)
  })
  it('a turn changes nothing drawn: the same chunks are in full looking any way', () => {
    setFarReach(16)
    stand(N, true); screen(1440, 900)
    const all = fullOffsets().filter((o) => drawnFull(o, false)).map(String).sort()
    screen(1440, 900, 70, 1500, E)
    expect(fullOffsets().filter((o) => drawnFull(o, false)).map(String).sort()).toEqual(all)
  })
})

describe('far: lower', () => {
  it('past the radius a chunk is not drawn in full; one already drawn stays out to a chunk further', () => {
    setFarReach(18)
    stand(N, true); screen(1440, 900)
    const R = fullRank()
    const past: V3 = [0, 0, Math.ceil(R + 0.2)]
    expect(chunkDist(past)).toBeGreaterThan(R); expect(chunkDist(past)).toBeLessThan(keepRank())
    expect(drawnFull(past, false)).toBe(false); expect(drawnFull(past, true)).toBe(true)
    const far: V3 = [0, 0, Math.ceil(keepRank()) + 1]
    expect(drawnFull(far, true)).toBe(false)
  })
  it('wants the finer copies just past the full ones, and none further', () => {
    setFarReach(16)
    stand(N, true); screen(1440, 900)
    expect(fineWanted([0, 0, Math.ceil(fullRank()) + 1], false)).not.toBeNull()
    expect(fineWanted([0, 0, Math.ceil(fullRank() + FINE_FURTHER) + 1], false)).toBeNull()
  })
})

describe('the setting scales the radius', () => {
  it('a larger reach draws more in full, on a mouse and on a touch screen', () => {
    for (const touch of [false, true]) {
      const rs = [0, 8, 16, 24].map((r) => fullRadius(r, touch))
      for (let i = 1; i < rs.length; i++) expect(rs[i]).toBeGreaterThan(rs[i - 1])
      // Never less than the field's own ring held in full before (2 chunks with a finger, 3 with a mouse).
      expect(rs[0]).toBeGreaterThanOrEqual(touch ? 3.5 : 4)
    }
    expect(fullRadius(24, false)).toBe(10)
    expect(fullRadius(8, true)).toBe(4.5)
  })
  it('changing the setting changes what is drawn at once', () => {
    setFarReach(8)
    stand(N, true); screen(1440, 900)
    const small = reach(N)
    setFarReach(24)
    expect(noteAhead(true, N, HERE, true, 3, 2000)).toBe(true)
    expect(reach(N)).toBeGreaterThan(small)
  })
  it('the budget: a phone keeps 60 at any reach; a mouse 140, and more at the largest reach', () => {
    for (const r of [0, 8, 16, 24, 32]) expect(fullMax(r, true)).toBe(FULL_MAX_TOUCH)
    expect(fullMax(16, false)).toBe(140)
    expect(fullMax(24, false)).toBe(220)
    expect(fullMax(32, false)).toBeLessThanOrEqual(300)
  })
  it('a full budget shrinks the radius for every way round alike: on the screen or not, only distance', () => {
    setFarReach(24)
    stand(N, true); screen(412, 915)
    expect(fullRank()).toBe(askedRadius())
    setFullFit(3.2)
    expect(fullRank()).toBe(3.2)
    // Ahead on the screen and behind off it: the same.
    for (const d of [N, [0, 0, -1], E, [-1, 0, 0]] as V3[]) expect(reach(d)).toBe(3)
    expect(onScreen([0, 0, 3])).toBe(true); expect(onScreen([0, 0, -3])).toBe(false)
    expect(drawnFull([0, 0, 3], false)).toBe(true); expect(drawnFull([0, 0, -3], false)).toBe(true)
    expect(drawnFull([0, 0, 4], false)).toBe(false)
    // The offsets the field chooses from still reach as far as the setting asks.
    expect(fullOffsets().some((o) => chunkDist(o) > 5)).toBe(true)
    resetAhead()
    expect(fullRank()).toBe(fullRadius())
  })
  it('the build order: on the screen first, then off it, the nearer first', () => {
    setFarReach(24)
    stand(N, true); screen(412, 915)
    const order = fullOffsets()
    const at = (o: V3): number => order.findIndex((p) => p[0] === o[0] && p[1] === o[1] && p[2] === o[2])
    // At the same distance, on the screen first.
    expect(at([0, 0, 5])).toBeLessThan(at([0, 0, -4]))
    // A near one behind you before a far one in front.
    expect(at([0, 0, -2])).toBeLessThan(at([0, 0, 6]))
    // Off the screen the nearer comes first.
    expect(at([0, 0, -3])).toBeLessThan(at([0, 0, -6]))
  })
})

describe('calm', () => {
  it('a glance changes nothing; a look that stays is followed', () => {
    stand(N, true)
    const v = ahead.version
    expect(noteAhead(true, E, HERE, true, 3, 1100)).toBe(false)
    expect(noteAhead(true, N, HERE, true, 3, 1300)).toBe(false)
    expect(noteAhead(true, E, HERE, true, 3, 1400)).toBe(false)
    expect(ahead.version).toBe(v)
    expect(noteAhead(true, E, HERE, true, 3, 1400 + TURN_REST_MS)).toBe(true)
    expect(ahead.dir[0]).toBeCloseTo(1)
  })
  it('spinning round changes nothing until you stop', () => {
    stand(N, true)
    const v = ahead.version
    let t = 1000
    for (; t < 5000; t += 50) { const a = (t / 2000) * 2 * Math.PI; noteAhead(true, [Math.sin(a), 0, Math.cos(a)], HERE, true, 3, t) }
    expect(ahead.version).toBe(v)
    for (; t < 6000; t += 50) noteAhead(true, E, HERE, true, 3, t)
    expect(ahead.version).toBe(v + 1)
  })
  it('a hop is not travel', () => {
    stand(N, true)
    noteAhead(true, N, [4000.5, 0.5, 0.5], true, 3, 2000)
    expect(ahead.vel).toEqual([0, 0, 0])
  })
  it('flying, the chunks on the way are counted from where you will be', () => {
    resetAhead()
    for (let t = 0; t <= 3000; t += 100) noteAhead(true, E, [0.5, 0.5, 0.5 + (2 * t) / 1000], true, 3, t)
    const at = Math.floor(ahead.at[2])
    expect(chunkDist([0, 0, at + 3])).toBeLessThan(chunkDist([0, 0, at - 3]))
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
