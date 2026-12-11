/**
 * courseWalk.test.ts - the tutorial's bounce course, walked with the real
 * WALK code (store/walkWalls.ts stepLimit, store/walkGravity.ts fallLimit,
 * store/walkStep.ts walkStep) over the shards the stager really seals,
 * opened from the covering bag as discovery opens them, in all four ways the
 * layout can face (review of A3, 2026-11-10):
 *
 * - the gaps are 2, 3 and 3, edge to edge (the presses from the last cell
 *   a walker stands on to the first of the next), as the kit counts them:
 *   EASY at three presses a second (maze-kit docs/aerocarnival/README.md);
 * - the finish deck is 8 above the trampoline and further above everything
 *   else, out of reach of a jump and its double jump (7);
 * - the catch floor holds a walker under every gap, and from it the step
 *   behind the start walks back up onto the start square (risers 2, 1);
 * - the trampoline still bounces 12 once sealed and opened;
 * - with the avatar's body (#33: 1, the Ship's 1.4 and 2 gibsons tall) the
 *   whole course is still walkable: every platform end to end, the gaps in
 *   the air, the trampoline onto the deck, the deck, and from anywhere on
 *   the catch floor back to the step and up it.
 */
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig<typeof import('../../lib/relay')>()), query: vi.fn(async () => []), publish: vi.fn(), publishMany: vi.fn() }))

import { generateSecretKey } from 'nostr-tools/pure'
import { regionKeyAt } from '../../lib/shardCrypto'
import { unbag } from '../../lib/hidden'
import { bounceOf } from '../../lib/walkBounce'
import type { Position } from '../../lib/space'
import { JUMP_HEIGHT, fallLimit, jumpRise } from '../../store/walkGravity'
import { walkStep } from '../../store/walkStep'
import { clearWalls, type WallItem } from '../../store/walkWalls'
import { regionBase, type TutorialLayout } from '../layout'
import { buildStage, type KeyAt } from '../stage'
import { PLOT_AT, PLOT_STAND, START_STAND, atStart, courseToWorld, onPlot, targetAt } from '../course'
import { toWorld } from '../layout'

const keyAt: KeyAt = async (at, h) => { const rk = regionKeyAt(at, h, 20); return { key: rk.key, lookupId: rk.lookupId } }
const BASE = 1n << 40n

/** A layout facing `fwd` and `side`, in the largest cover around a spawn far from its edges. */
function layoutFacing(fwd: 1 | -1, side: 1 | -1): TutorialLayout {
  const spawn: Position = { x: BASE + 2000n, y: BASE + 2000n, z: BASE + 2000n }
  const own = regionBase(spawn, 3)
  return { plane: 0, spawn, frame: { fwd, side, boxBase: { x: own.x, y: own.y, z: own.z + BigInt(fwd) * 8n } }, cover: { height: 12, base: regionBase(spawn, 12) } }
}

/** The course's shards as WALK meets them: opened from the covering bag, at the places they were sealed. */
async function courseWalls(layout: TutorialLayout): Promise<{ items: WallItem[]; bounces: number[] }> {
  const stage = await buildStage(generateSecretKey(), 'a'.repeat(64), layout, keyAt)
  const cover = stage.bags[0]
  const rk = regionKeyAt(layout.cover.base, layout.cover.height, 20)
  const found = await unbag(cover, rk.key, undefined, { at: regionBase(layout.cover.base, layout.cover.height), plane: layout.plane }, layout.cover.height)
  const items: WallItem[] = found.filter((h) => h.type === 'shard' && h.shard && h.eventId !== stage.ids.blueBox).map((h) => ({ key: h.eventId, at: h.at, height: h.height, plane: h.plane, shard: h.shard!, author: h.author, mine: false }))
  return { items, bounces: items.map((w) => { const b = bounceOf(w.shard); return typeof b === 'number' ? b : -1 }).filter((b) => b > 0) }
}

/** Where a walker dropped over course (x, z) from high up comes to stand, as a course y, or null for nowhere. */
function standAt(layout: TutorialLayout, items: WallItem[], x: number, z: number): number | null {
  const from = courseToWorld(layout.frame, [x, 30, z])
  const f = fallLimit(from, items, () => true)
  if (!f.lands) return null
  return 30 - Number(f.drop)
}

/** Where a walker dropped over box-frame (f, r) comes to stand, as a box-frame u, or null. */
function standAt0(layout: TutorialLayout, items: WallItem[], f: number, r: number): number | null {
  const fall = fallLimit(toWorld(layout.frame, f, r, 20), items, () => true)
  return fall.lands ? 20 - Number(fall.drop) : null
}

/** The course z cells along x 0 where a walker stands at course height `y`. */
function cellsAt(layout: TutorialLayout, items: WallItem[], y: number, from: number, to: number): number[] {
  const out: number[] = []
  for (let z = from; z <= to; z++) if (standAt(layout, items, 0, z) === y) out.push(z)
  return out
}

describe.each([[1, 1], [1, -1], [-1, 1], [-1, -1]] as const)('the course, facing fwd %i side %i', (fwd, side) => {
  it('has gaps of 2, 3 and 3 edge to edge, a deck out of a jump\'s reach, a floor under it all and a way back up', async () => {
    clearWalls()
    const layout = layoutFacing(fwd, side)
    const { items, bounces } = await courseWalls(layout)
    expect(bounces).toEqual([12])

    // The run: where a walker stands at y 1 (or 2, on the trampoline), start square and line, then the squares.
    const run = [...cellsAt(layout, items, 1, -6, 27), ...cellsAt(layout, items, 2, -6, 27)].sort((a, b) => a - b)
    const groups: number[][] = []
    for (const z of run) { const g = groups[groups.length - 1]; if (g && z === g[g.length - 1] + 1) g.push(z); else groups.push([z]) }
    expect(groups.map((g) => [g[0], g[g.length - 1]])).toEqual([[-3, 6], [8, 12], [15, 19], [22, 27]])
    const gaps = groups.slice(1).map((g, i) => g[0] - groups[i][groups[i].length - 1])
    expect(gaps).toEqual([2, 3, 3])

    // The trampoline: a walker on it stands at 2; the deck at 10, 8 above it.
    expect(standAt(layout, items, 0, 25)).toBe(2)
    const deck = cellsAt(layout, items, 10, 26, 36)
    expect(deck[0]).toBe(28)
    expect(deck[deck.length - 1]).toBe(34)
    // Nothing a walker stands on without the trampoline is within 7 of the deck.
    for (const z of run) expect(10 - (standAt(layout, items, 0, z) ?? -99)).toBeGreaterThan(7)
    expect(10 - 2).toBeGreaterThan(7)

    // The catch floor under every gap and beside the run (stand at y -2).
    for (let z = -12; z <= 37; z++) {
      const s = standAt(layout, items, 6, z)
      expect(s, `floor at x 6 z ${z}`).toBe(-2)
    }
    for (const z of [7, 13, 14, 20, 21]) expect(standAt(layout, items, 0, z), `gap z ${z}`).toBe(-2)

    // The dirt plot (A5): a walker stands on it at u 1, on its 4 by 4 cells, which count as on the plot.
    for (const f of [12, 16]) for (const r of [2, 6]) {
      const top = toWorld(layout.frame, f, r, 20)
      const fall = fallLimit(top, items, () => true)
      expect(fall.lands, `plot f ${f} r ${r}`).toBe(true)
      expect(20 - Number(fall.drop)).toBe(PLOT_STAND.u)
      expect(onPlot(layout.frame, toWorld(layout.frame, f, r, 1))).toBe(true)
    }
    for (const [f, r] of [[11, 4], [17, 4], [14, 1], [14, 7]]) {
      expect(onPlot(layout.frame, toWorld(layout.frame, f, r, 1)), `off the plot f ${f} r ${r}`).toBe(false)
      expect(standAt0(layout, items, f, r)).not.toBe(PLOT_STAND.u)
    }
    void PLOT_AT

    // GRAVITY on at the hop target (owner, 2026-11-13): the walker falls the 2 onto the start square;
    // the target itself holds nobody up.
    const t = targetAt(layout.frame)
    const drop = fallLimit(t, items, () => true)
    expect(drop.lands).toBe(true)
    expect(drop.drop).toBe(2n)
    const landed = { ...t, y: t.y - drop.drop }
    expect(landed).toEqual(courseToWorld(layout.frame, START_STAND))
    expect(atStart(layout.frame, landed)).toBe(true)

    // Back up: from the floor behind the start, walking forward climbs the step and onto the start square.
    let at = courseToWorld(layout.frame, [0, -2, -10])
    const dir = layout.frame.fwd
    for (let n = 0; n < 10; n++) at = walkStep(at, 'z', dir, 1n, items, true).to
    const end = courseToWorld(layout.frame, [0, 1, 0])
    expect(at.y).toBe(end.y)
  })
})

/** One course gibson from `at` along course `x` or `z` (the frame turns it into a world axis and sign). */
function courseAxis(layout: TutorialLayout, along: 'x' | 'z', sign: 1 | -1): { axis: 'x' | 'y' | 'z'; dir: 1 | -1 } {
  const a = courseToWorld(layout.frame, [0, 0, 0])
  const b = courseToWorld(layout.frame, along === 'x' ? [sign, 0, 0] : [0, 0, sign])
  for (const k of ['x', 'y', 'z'] as const) if (a[k] !== b[k]) return { axis: k, dir: b[k] > a[k] ? 1 : -1 }
  throw new Error('no axis')
}

/** Course coordinates of a world point. */
function toCourse(layout: TutorialLayout, p: Position): string {
  const o = courseToWorld(layout.frame, [0, 0, 0])
  const x = courseAxis(layout, 'x', 1), z = courseAxis(layout, 'z', 1)
  return `${Number((p[x.axis] - o[x.axis]) * BigInt(x.dir))},${Number(p.y - o.y)},${Number((p[z.axis] - o[z.axis]) * BigInt(z.dir))}`
}

describe.each([[1, 1], [-1, -1]] as const)('the course with the avatar\'s body (#33), facing fwd %i side %i', (fwd, side) => {
  it.each([1, 1.4, 2])('is walkable end to end by a body %f tall', async (body) => {
    clearWalls()
    const layout = layoutFacing(fwd, side)
    const { items } = await courseWalls(layout)
    const at = (x: number, y: number, z: number): Position => courseToWorld(layout.frame, [x, y, z])
    const step = (from: Position, along: 'x' | 'z', sign: 1 | -1, n = 1): Position => {
      const a = courseAxis(layout, along, sign)
      return walkStep(from, a.axis, a.dir, BigInt(n), items, true, undefined, body).to
    }
    const walkTo = (from: Position, sign: 1 | -1, n: number): Position => { let p = from; for (let k = 0; k < n; k++) p = step(p, 'z', sign); return p }

    // Every platform end to end, both ways, at its own height.
    const groups: Array<[number, number, number]> = [[-3, 6, 1], [8, 12, 1], [15, 19, 1], [22, 27, 1]]
    for (const [a, b] of groups) {
      const y = standAt(layout, items, 0, a)!
      const end = walkTo(at(0, y, a), 1, b - a)
      expect(toCourse(layout, end), `platform ${a}..${b} forward`).toBe(`0,${standAt(layout, items, 0, b)},${b}`)
      const back = walkTo(at(0, standAt(layout, items, 0, b)!, b), -1, b - a)
      expect(toCourse(layout, back), `platform ${a}..${b} back`).toBe(`0,${y},${a}`)
    }

    // The gaps: a jump from each platform's end rises its full height, and from 1 to 3 over it the air ahead is clear onto the next.
    for (let i = 0; i < groups.length - 1; i++) {
      const [, b] = groups[i]
      const [a2] = groups[i + 1]
      const y = standAt(layout, items, 0, b)!
      expect(jumpRise(at(0, y, b), items, () => true, JUMP_HEIGHT, undefined, body).rise, `jump from ${b}`).toBe(BigInt(JUMP_HEIGHT))
      for (let k = 1; k <= 3; k++) expect(toCourse(layout, step(at(0, y + k, b), 'z', 1, a2 - b)), `over the gap from ${b} at +${k}`).toBe(`0,${y + k},${a2}`)
    }

    // The trampoline (stand 2) onto the deck (stand 10): its bounce of 12 rises past the deck, the air over its edge is clear, and the fall lands on the deck.
    expect(jumpRise(at(0, 2, 25), items, () => true, 12, undefined, body).rise).toBeGreaterThanOrEqual(9n)
    const over = step(at(0, 11, 27), 'z', 1)
    expect(toCourse(layout, over)).toBe('0,11,28')
    const land = fallLimit(over, items, () => true)
    expect(land.lands && 11 - Number(land.drop)).toBe(10)

    // The deck end to end, and across it to the chest's side.
    expect(toCourse(layout, walkTo(at(0, 10, 28), 1, 6))).toBe('0,10,34')
    let across = at(-3, 10, 31)
    for (let k = 0; k < 6; k++) across = step(across, 'x', 1)
    expect(toCourse(layout, across)).toBe('3,10,31')

    // The catch floor (stand -2): from every cell a fall can land on, under the run, beside it and under the gaps, the step behind the start is reached.
    const seen = new Set<string>()
    const key = (x: number, z: number): string => `${x},${z}`
    const queue: Array<[number, number]> = [[0, -10]]
    seen.add(key(0, -10))
    while (queue.length) {
      const [x, z] = queue.shift()!
      for (const [along, sign] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
        const to = step(at(x, -2, z), along, sign)
        const c = toCourse(layout, to).split(',').map(Number)
        if (c[1] !== -2) continue
        if (c[0] < -7 || c[0] > 7 || c[2] < -12 || c[2] > 37) continue
        const k = key(c[0], c[2])
        if (!seen.has(k)) { seen.add(k); queue.push([c[0], c[2]]) }
      }
    }
    for (const z of [7, 13, 14, 20, 21]) expect(seen.has(key(0, z)), `back from the gap at z ${z}`).toBe(true)
    for (let z = -12; z <= 37; z++) expect(seen.has(key(6, z)), `back from the floor at x 6 z ${z}`).toBe(true)

    // And up the step behind the start onto the start square.
    expect(toCourse(layout, walkTo(at(0, -2, -10), 1, 10))).toBe('0,1,0')
  })
})
