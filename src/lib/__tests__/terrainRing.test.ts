/**
 * terrainRing.test.ts: the cube of cells that wraps round you (scene/FollowDots.tsx). A cell keeps its slot however the
 * cube moves, only what came in is read, what arrives lands on its own cell, and the asking is the ball's, nearest first.
 */
import { describe, expect, it, vi } from 'vitest'
import type { Plane } from 'cyberspace-core'
import { VOLUME_RADIUS } from '../../hooks/useTerrainVolume'
import { blockKey, type RunSpec } from '../terrainCache'
import { leadCells, LEAD_MAX, RIM_QUIET, RING_RADIUS, RING_SIZE, ringOffset, SETTLED, slotDelay, TerrainRing, WAITING, wrap } from '../terrainRing'
import { UNKNOWN } from '../terrainUnknown'

const N = RING_SIZE
const R = RING_RADIUS
const MID = 1n << 84n
const MAX = (1n << 85n) - 1n

/** A made-up K for a block key: 0 to 16, the same every time. */
const kOf = (key: string): number => { let h = 7; for (let i = 0; i < key.length; i++) h = Math.imul(h, 31) + key.charCodeAt(i) | 0; return (h >>> 0) % 17 }

/** Every slot of `ring` against the K of the cell it stands for. */
function wrong(ring: TerrainRing, want: (x: bigint, y: bigint, z: bigint) => number): number {
  let bad = 0
  const at = (a: 0 | 1 | 2, slot: number): bigint => (ring.centre[a] + BigInt(ringOffset(slot, ring.base[a]))) << BigInt(ring.scaleExp)
  for (let s = 0; s < N ** 3; s++) {
    const x = at(0, s % N), y = at(1, Math.floor(s / N) % N), z = at(2, Math.floor(s / N / N))
    const inside = [x, y, z].every((v) => v >= 0n && v <= MAX)
    const k = inside ? want(x, y, z) : 0
    if (ring.values[s] !== k || ring.cells![s * 2] !== k) bad++
  }
  return bad
}
const truth = (plane: Plane) => (x: bigint, y: bigint, z: bigint): number => kOf(blockKey(x, y, z, plane))
/** A cache that knows everything and counts what it is asked. */
const known = () => vi.fn((key: string): number | undefined => kOf(key))

describe('the wrapping cube', () => {
  it('is the size of the terrain volume', () => { expect(R).toBe(VOLUME_RADIUS) })

  it('a slot is its coordinate modulo the cube, and its place comes back from small whole numbers', () => {
    expect(wrap(-1n, N)).toBe(N - 1)
    expect(wrap(MID, N)).toBe(Number(MID % BigInt(N)))
    for (let base = 0; base < N; base++) {
      const seen = new Set<number>()
      for (let slot = 0; slot < N; slot++) {
        const off = ringOffset(slot, base)
        expect(Math.abs(off)).toBeLessThanOrEqual(R)
        expect((base + off + N) % N).toBe(slot)
        seen.add(off)
      }
      expect(seen.size).toBe(N)
    }
  })

  for (const scaleExp of [0, 2, 5]) for (const [name, d] of Object.entries({ right: [1, 0, 0], left: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], out: [0, 0, 1], in: [0, 0, -1] })) {
    it(`2^${scaleExp}: one step ${name}, all the way round and over the edge, holds every cell and writes one face`, () => {
      const ring = new TerrainRing(true)
      const read = known()
      ring.moveTo(MID >> 8n, MID >> 9n, MID >> 10n, scaleExp, 0, read)
      for (let i = 1n; i <= BigInt(N) + 2n; i++) {
        ring.clean()
        const before = ring.cells!.slice()
        const asked = read.mock.calls.length
        expect(ring.moveTo((MID >> 8n) + BigInt(d[0]) * i, (MID >> 9n) + BigInt(d[1]) * i, (MID >> 10n) + BigInt(d[2]) * i, scaleExp, 0, read)).toBe('moved')
        expect(wrong(ring, truth(0))).toBe(0)
        expect(read.mock.calls.length - asked).toBeLessThanOrEqual(N * N)
        let changed = 0
        for (let s = 0; s < N ** 3; s++) if (before[s * 2] !== ring.cells![s * 2]) changed++
        expect(changed).toBeLessThanOrEqual(N * N)
      }
    })
  }

  it('any path ends as a cube filled there afresh', () => {
    const ring = new TerrainRing(true)
    let [x, y, z] = [MID, MID, MID]
    let r = 1
    const next = (span: number): bigint => { r = Math.imul(r, 1103515245) + 12345 | 0; return BigInt(((r >>> 8) % (span * 2 + 1)) - span) }
    for (let i = 0; i < 300; i++) {
      const span = i % 10 === 0 ? 40 : 3
      x += next(span); y += next(span); z += next(span)
      ring.moveTo(x, y, z, 1, 1, kOf)
      if (i % 20 === 0) expect(wrong(ring, truth(1))).toBe(0)
    }
    expect(wrong(ring, truth(1))).toBe(0)
  })

  it('a jump past the cube, a jump of just its size, a zoom and the other plane read all of it again', () => {
    const ring = new TerrainRing(true)
    ring.moveTo(MID, MID, MID, 0, 0, kOf)
    for (const to of [MID + (1n << 70n), MID + (1n << 70n) - BigInt(N), 5n]) {
      expect(ring.moveTo(to, MID, MID, 0, 0, kOf)).toBe('refilled')
      expect(wrong(ring, truth(0))).toBe(0)
    }
    expect(ring.moveTo(5n >> 3n, MID >> 3n, MID >> 3n, 3, 0, kOf)).toBe('refilled')
    expect(wrong(ring, truth(0))).toBe(0)
    expect(ring.moveTo(5n >> 3n, MID >> 3n, MID >> 3n, 3, 1, kOf)).toBe('refilled')
    expect(wrong(ring, truth(1))).toBe(0)
    expect(ring.moveTo(5n >> 3n, MID >> 3n, MID >> 3n, 3, 1, kOf)).toBe('still')
  })

  it('outside the universe, and a K the workers say is, there is no dot and nothing waits', () => {
    const ring = new TerrainRing(true)
    ring.moveTo(0n, MAX, 0n, 0, 0, () => undefined)
    expect(ring.waiting).toBe((R + 1) ** 3)
    expect(wrong(ring, () => WAITING)).toBe(0)
    ring.takeIn(() => UNKNOWN, 1)
    expect(ring.values.every((k) => k === 0)).toBe(true)
  })
})

describe('values as they arrive', () => {
  it('land on their own cells, known from that moment, and nobody else is touched', () => {
    const cache = new Map<string, number>()
    const read = (key: string): number | undefined => cache.get(key)
    const ring = new TerrainRing(true)
    ring.moveTo(MID, MID, MID, 0, 0, read)
    expect(ring.waiting).toBe(N ** 3)
    // On the way, it moves on: the slots have other cells by the time the first answer comes.
    ring.moveTo(MID + 7n, MID - 4n, MID + 2n, 0, 0, read)
    const block = blockKey(MID + 8n, MID, MID, 0)
    cache.set(block, 9)
    ring.clean()
    expect(ring.takeIn(read, 12.5)).toBeGreaterThan(0)
    expect(wrong(ring, (x, y, z) => (blockKey(x, y, z, 0) === block ? 9 : WAITING))).toBe(0)
    for (let s = 0; s < N ** 3; s++) if (ring.values[s] === 9) {
      const d2 = [s % N, Math.floor(s / N) % N, Math.floor(s / N / N)].reduce((t, slot, a) => t + ringOffset(slot, ring.base[a]) ** 2, 0)
      expect(ring.cells![s * 2 + 1]).toBe(d2 >= RIM_QUIET ** 2 ? SETTLED : 12.5)
      expect(s).toBeGreaterThanOrEqual(ring.lo)
      expect(s).toBeLessThanOrEqual(ring.hi)
    }
    expect(ring.takeIn(read, 13)).toBe(0)
    expect(ring.waiting).toBe(ring.values.filter((k) => k === WAITING).length)
  })

  it('a value known as its cell comes in is settled, and one inside stays known when you turn back', () => {
    const ring = new TerrainRing(true)
    const c = MID >> 4n
    ring.moveTo(c, c, c, 4, 0, kOf)
    expect([...ring.cells!].filter((_, i) => i % 2 === 1).every((t) => t === SETTLED)).toBe(true)
    // The cache has lost it all, five steps on: what the cube still holds is still known.
    const lost = (): undefined => undefined
    ring.moveTo(c + 5n, c, c, 4, 0, lost)
    expect(ring.waiting).toBe(5 * N * N)
    ring.moveTo(c, c, c, 4, 0, lost)
    expect(ring.waiting).toBe(5 * N * N)
  })
})

describe('the asking', () => {
  const askAll = (ring: TerrainRing, pending = new Set<string>()) => {
    const runs: Array<{ run: RunSpec; keys: readonly string[] }> = []
    const left = ring.ask((run, keys) => { runs.push({ run, keys }); for (const k of keys) { expect(pending.has(k)).toBe(false); pending.add(k) } }, (k) => pending.has(k))
    return { runs, left, pending }
  }

  for (const scaleExp of [0, 1, 3, 6]) it(`2^${scaleExp}: asks for each block of the ball once, by runs whose cells are the ones named`, () => {
    const ring = new TerrainRing(true)
    ring.moveTo(MID >> 6n, (MID >> 6n) + 3n, (MID >> 6n) - 5n, scaleExp, 0, () => undefined)
    const { runs, left, pending } = askAll(ring)
    for (const { run, keys } of runs) {
      expect(run.count).toBe(keys.length)
      keys.forEach((k, i) => expect(blockKey(run.originX + run.step * BigInt(i), run.originY, run.originZ, run.plane)).toBe(k))
    }
    // Every cell a dot could show at is in it.
    const want = new Set<string>()
    let cells = 0
    for (let z = -R; z <= R; z++) for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      if (x * x + y * y + z * z > (R + 0.5) ** 2) continue
      cells++
      want.add(blockKey((ring.centre[0] + BigInt(x)) << BigInt(scaleExp), (ring.centre[1] + BigInt(y)) << BigInt(scaleExp), (ring.centre[2] + BigInt(z)) << BigInt(scaleExp), 0))
    }
    expect(pending).toEqual(want)
    expect(left).toBe(cells)
    // The middle row first.
    expect(runs[0].keys).toContain(blockKey(ring.centre[0] << BigInt(scaleExp), ring.centre[1] << BigInt(scaleExp), ring.centre[2] << BigInt(scaleExp), 0))
    // Again, with all of it on its way: nothing twice.
    expect(askAll(ring, pending).runs).toEqual([])
    ring.takeIn(kOf, 0)
    expect(askAll(ring).left).toBe(0)
  })

  it('leads you by where you are going, and never farther than the cap', () => {
    expect(leadCells(0)).toBe(0)
    expect(leadCells(16)).toBe(5)
    expect(leadCells(-32)).toBe(-10)
    expect(leadCells(1e9)).toBe(LEAD_MAX)
    expect(leadCells(NaN)).toBe(0)
  })
})

describe('the moment each dot starts to ease', () => {
  it('is its slot\'s own, the same every time, and spread evenly with no pattern between neighbours', () => {
    const all = Array.from({ length: N ** 3 }, (_, s) => slotDelay(s))
    expect(all).toEqual(Array.from({ length: N ** 3 }, (_, s) => slotDelay(s)))
    expect(all.every((d) => d >= 0 && d < 1)).toBe(true)
    const tenths = new Array(10).fill(0)
    for (const d of all) tenths[Math.floor(d * 10)]++
    for (const t of tenths) expect(t / all.length).toBeCloseTo(0.1, 1)
    for (const by of [1, N, N * N]) {
      let sum = 0
      for (let s = 0; s + by < all.length; s++) sum += Math.abs(all[s] - all[s + by])
      expect(sum / (all.length - by)).toBeGreaterThan(0.3)
    }
  })
})
