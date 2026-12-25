/**
 * terrainEdits.test.ts - TERRAIN's edits on Cyberspace TV (the TERRAIN plan,
 * step 6): what a burst draws when a layer reaches tape time, what ghosts
 * before it does, and the effect that draws both (scene/tvTerrainEditsFx.ts).
 *
 * - A diff: placed and removed cells with their blocks, sampled to a cap;
 *   a mined-out box the size of a Quarry blast is a blast, a scattered dig
 *   of as many cells is not.
 * - A ghost: the cells soon-published layers place where the blocks now
 *   hold something else, in the plane asked, the latest layer's block, only
 *   within GHOST_AHEAD_S.
 * - The effect: a burst built once and let go when it ends, ghosts built
 *   again only when they change, everything disposed.
 * - pruneStays: BUILDING candidates that will not play hold a trip on
 *   screen not a moment.
 */

import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { BLAST_MIN, BURST_CELLS, BURST_MS, GHOST_AHEAD_S, GHOST_CELLS, cellOf, diffBlocks, ghostCells } from '../terrainEdits'
import { CELLS } from '../../terrain/coords'
import type { StackLayer } from '../../terrain/blockLayer'
import { Director, HISTORY_KEPT, HOLD_S, SEEN_KEPT, pruneStays, type Beat, type Shot } from '../director'
import { MAX_BURSTS } from '../../../store/useTvTerrain'
import { TvEditsFx } from '../../../scene/tvTerrainEditsFx'

const empty = (): Uint8Array => new Uint8Array(CELLS)

function layer(id: string, createdAt: number, cells: Array<[number, number]>, plane: 0 | 1 = 0): StackLayer {
  const values = new Int32Array(CELLS).fill(-1)
  for (const [c, v] of cells) values[c] = v
  return { id, author: 'a', builder: 'b', createdAt, cobuilders: [], planes: [{ plane, survey: false, ground: 2, surveyed: createdAt, values, changed: cells.map(([c]) => c) }] }
}

describe('a burst\'s diff', () => {
  it('placed cells with their new block, removed with their old, a changed block both', () => {
    const before = empty(), after = empty()
    before[cellOf(1, 1, 1)] = 3
    after[cellOf(2, 2, 2)] = 4
    before[cellOf(3, 3, 3)] = 1; after[cellOf(3, 3, 3)] = 2
    const d = diffBlocks(before, after)
    expect(d.placedAll).toBe(2)
    expect(d.removedAll).toBe(2)
    const pairs = (l: { cells: Int32Array; count: number }) => Array.from({ length: l.count }, (_, k) => [l.cells[2 * k], l.cells[2 * k + 1]])
    expect(pairs(d.placed)).toEqual([[cellOf(3, 3, 3), 2], [cellOf(2, 2, 2), 4]].sort((a, b) => a[0] - b[0]))
    expect(pairs(d.removed)).toEqual([[cellOf(1, 1, 1), 3], [cellOf(3, 3, 3), 1]].sort((a, b) => a[0] - b[0]))
    expect(d.blast).toBe(false)
  })

  it('a mined-out box the size of a Quarry blast is a blast; as many cells scattered across the chunk are not', () => {
    const before = empty().fill(1), box = empty().fill(1), scattered = empty().fill(1)
    for (let x = 10; x < 17; x++) for (let y = 10; y < 17; y++) for (let z = 10; z < 17; z++) box[cellOf(x, y, z)] = 0
    let n = 0
    for (let c = 0; c < CELLS && n < 343; c += 95, n++) scattered[c] = 0
    expect(343).toBeGreaterThanOrEqual(BLAST_MIN)
    expect(diffBlocks(before, box).blast).toBe(true)
    expect(diffBlocks(before, scattered).blast).toBe(false)
  })

  it('a mined-out box the size of a Quarry Charge+\'s blast, 15 on every side, is a blast; one 16 wide is not', () => {
    const dig = (side: number): Uint8Array => { const after = empty().fill(1); for (let x = 2; x < 2 + side; x++) for (let y = 2; y < 2 + side; y++) for (let z = 2; z < 2 + side; z++) after[cellOf(x, y, z)] = 0; return after }
    const before = empty().fill(1)
    expect(diffBlocks(before, dig(15)).blast).toBe(true)
    expect(diffBlocks(before, dig(16)).blast).toBe(false)
  })

  it('draws at most BURST_CELLS of each, evenly', () => {
    const before = empty(), after = empty().fill(2)
    const d = diffBlocks(before, after)
    expect(d.placedAll).toBe(CELLS)
    expect(d.placed.count).toBe(BURST_CELLS)
    expect(d.placed.cells[2 * (BURST_CELLS - 1)]).toBeGreaterThan(CELLS * 0.9)
  })
})

describe('a chunk\'s ghost', () => {
  it('the cells layers published soon after tape time place where the blocks hold something else, the latest layer\'s block', () => {
    const now = empty()
    now[cellOf(5, 5, 5)] = 4
    const later = [
      layer('x', 1100, [[cellOf(1, 2, 3), 3], [cellOf(5, 5, 5), 4], [cellOf(6, 6, 6), 0]]),
      layer('y', 1200, [[cellOf(1, 2, 3), 7]]),
      layer('z', 1000 + GHOST_AHEAD_S + 1, [[cellOf(9, 9, 9), 3]]),
      layer('w', 1150, [[cellOf(8, 8, 8), 3]], 1),
    ]
    const g = ghostCells(later, 0, now, 1000)
    expect(g.count).toBe(1)
    expect([g.cells[0], g.cells[1]]).toEqual([cellOf(1, 2, 3), 7])
    // Nothing soon: no ghost.
    expect(ghostCells(later, 0, now, 2000).count).toBe(0)
  })

  it('draws at most GHOST_CELLS', () => {
    const cells: Array<[number, number]> = Array.from({ length: GHOST_CELLS * 2 }, (_, i) => [i, 3])
    expect(ghostCells([layer('x', 1100, cells)], 0, empty(), 1000).count).toBe(GHOST_CELLS)
  })
})

describe('the edits effect', () => {
  const base = { x: 0n, y: 0n, z: 0n, plane: 0 }
  it('builds a burst once, lets it go when it ends, builds a ghost again only when it changes, and disposes everything', () => {
    const fx = new TvEditsFx()
    const before = empty(), after = empty()
    before[cellOf(1, 1, 1)] = 3
    after[cellOf(2, 2, 2)] = 4
    const diff = diffBlocks(before, after)
    const g1 = ghostCells([layer('x', 1100, [[cellOf(4, 4, 4), 3]])], 0, empty(), 1000)
    const edits = { bursts: [{ id: 1, key: 'k', base, diff, start: 1000, swapAt: 1450 }], ghosts: new Map([['k', { key: 'k', base, cells: g1, from: 'a' }]]), version: 1 }
    expect(fx.frame(edits, 1000)).toBe(true)
    expect(fx.counts()).toEqual({ bursts: 1, ghosts: 1 })
    const ghostMesh = fx.group.children.find((c) => c.name.startsWith('tv-terrain-ghost'))
    // The same version: nothing built again.
    expect(fx.frame(edits, 1100)).toBe(false)
    // A new ghost for the chunk: the old one let go.
    edits.ghosts = new Map([['k', { key: 'k', base, cells: g1, from: 'b' }]])
    edits.version++
    fx.frame(edits, 1200)
    expect(fx.group.children.find((c) => c.name.startsWith('tv-terrain-ghost'))).not.toBe(ghostMesh)
    // Past its end: the burst let go.
    fx.frame(edits, 1000 + BURST_MS + 500)
    expect(fx.counts()).toEqual({ bursts: 0, ghosts: 1 })
    // Placed in the chunk's frame, in its plane only.
    let placed = 0
    fx.place((_b, out) => { placed++; out.makeTranslation(new Vector3(1, 2, 3)) }, 1)
    expect(placed).toBe(1)
    expect(fx.group.children.every((c) => !c.visible)).toBe(true)
    fx.dispose()
    expect(fx.counts()).toEqual({ bursts: 0, ghosts: 0 })
    expect(fx.group.children).toHaveLength(0)
  })
})

describe('the director\'s rule for ghosts (mayShow): as a BUILDING beat\'s', () => {
  const P = { x: 1n, y: 2n, z: 3n }
  const mv = (pk: string, at: number): Beat => ({ id: `${pk}${at}`.padEnd(64, '0'), pubkey: pk, at, action: { type: 'hop', position: P, plane: 0 } as never, from: { position: P, plane: 0 } })
  it('only once the tape has shown a move, and not after a move left off the tape until a public one', () => {
    const d = new Director()
    expect(d.mayShow('a', 100)).toBe(false)
    d.add(mv('a', 100))
    expect(d.mayShow('a', 99)).toBe(false)
    expect(d.mayShow('a', 100)).toBe(true)
    d.hide('a', 150)
    expect(d.mayShow('a', 140)).toBe(true)
    expect(d.mayShow('a', 150)).toBe(false)
    expect(d.mayShow('a', 199)).toBe(false)
    d.add(mv('a', 200))
    expect(d.mayShow('a', 200)).toBe(true)
    // Behind the read edge, it still knows the hidden stretch.
    expect(d.mayShow('a', 170)).toBe(false)
    expect(d.mayShow('b', 300)).toBe(false)
  })

  it('never fails open past its memory: with more hidden moves read ahead than it keeps, a time among the ones let go is not shown', () => {
    const d = new Director()
    d.add(mv('a', 100))
    for (let i = 1; i <= HISTORY_KEPT + 6; i++) d.hide('a', 100 + i)
    d.add(mv('a', 300))
    // 103 was in a hidden stretch whose start it has let go: not shown.
    expect(d.mayShow('a', 103)).toBe(false)
    expect(d.mayShow('a', 100 + HISTORY_KEPT)).toBe(false)
    // After the public move that ends the stretch: shown.
    expect(d.mayShow('a', 300)).toBe(true)
  })

  it('keeps at most HISTORY_KEPT times an author and SEEN_KEPT authors', () => {
    const d = new Director()
    for (let i = 0; i < HISTORY_KEPT + 10; i++) d.add(mv('a', 100 + i))
    const h = (d as unknown as { history: Map<string, { shown: number[] }> }).history
    expect(h.get('a')!.shown).toHaveLength(HISTORY_KEPT)
    for (let i = 0; i < SEEN_KEPT + 5; i++) d.add(mv(i.toString(16).padStart(8, '0'), 1))
    expect(h.size).toBe(SEEN_KEPT)
  })
})

describe('the effect\'s own bounds', () => {
  const base = { x: 0n, y: 0n, z: 0n, plane: 0 }
  it('lets a burst go as soon as the store drops it, and builds at most MAX_BURSTS', () => {
    const fx = new TvEditsFx()
    const before = empty(), after = empty()
    after[cellOf(2, 2, 2)] = 4
    const diff = diffBlocks(before, after)
    const burst = (id: number) => ({ id, key: 'k' + id, base, diff, start: 1000, swapAt: 1450 })
    const edits = { bursts: Array.from({ length: MAX_BURSTS + 3 }, (_, i) => burst(i + 1)), ghosts: new Map(), version: 1 }
    fx.frame(edits, 1000)
    expect(fx.counts().bursts).toBe(MAX_BURSTS)
    edits.bursts = []
    edits.version++
    fx.frame(edits, 1001)
    expect(fx.counts().bursts).toBe(0)
    fx.dispose()
  })
})

describe('pruneStays', () => {
  const P = { x: 1n, y: 2n, z: 3n }
  const b = (at: number, stay = false): Beat => ({ id: `${at}`.padStart(64, '0'), pubkey: 'p', at, action: { type: 'hop', position: P, plane: 0 } as never, from: { position: P, plane: 0 }, ...(stay ? { stay: true as const } : {}) })
  const shot = (beats: Beat[]): Shot => ({ id: beats[0].id, kind: 'trip', pubkey: 'p', beats, start: beats[0].at, end: beats[beats.length - 1].at, offsets: beats.map((_, i) => 1.2 + 3 * i), length: 1.2 + 3 * (beats.length - 1) + HOLD_S })

  it('candidates that will not play are taken out and the shot is shorter; one of nothing else is not played', () => {
    const s = shot([b(100), b(130, true), b(160, true), b(162)])
    const was = s.length
    expect(pruneStays(s, () => false)).toBe(true)
    expect(s.beats.map((x) => x.at)).toEqual([100, 162])
    expect(s.length).toBeLessThan(was)
    expect(s.end).toBe(162)
    expect(s.offsets).toHaveLength(2)
    const only = shot([b(200, true)])
    expect(pruneStays(only, () => false)).toBe(false)
    // Its first beat taken out: it starts where its first beat now is.
    const opens = shot([b(90, true), b(100), b(110)])
    expect(pruneStays(opens, () => false)).toBe(true)
    expect(opens.start).toBe(100)
    expect(opens.beats[0].at).toBe(100)
    const kept = shot([b(100), b(130, true)])
    expect(pruneStays(kept, () => true)).toBe(true)
    expect(kept.beats).toHaveLength(2)
  })
})
