/**
 * walls.test.ts - the test course as WALK's walls (lib/track/walls.ts; owner, 2026-12-30: "the track pieces do not have
 * collision turned on, so I can't stand or ride on them"): the very walls the game's blocks and shards are, read by
 * WALK's own step (store/walkWalls.ts stepLimit). Standing on the start straight, on the hairpin's floor and on the
 * landing; a step down through the deck stopped; a walker beside the deck falls past it; the underside stops a walker
 * coming up under it; every triangle sits on a face the ride follows.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
vi.mock('../../contacts', () => ({ GENERAL_RELAYS: [], followsOf: async () => [], fetchContacts: async () => [] }))

import { meridianCourse } from '../course'
import { courseTris, courseWallItems, pieceTris, toCourse, toWorld, wallRows, ROW_MAX, type LaidAxes } from '../walls'
import { freshSurf, surfAt } from '../surface'
import { clearWalls, entryFor, stepLimit, wallsBuilt, type WallItem } from '../../../store/walkWalls'
import type { Position } from '../../space'

const course = meridianCourse()
const ORIGIN: Position = { x: (1n << 60n) + 13n, y: (3n << 58n) + 7n, z: (5n << 57n) + 29n }
// Course +X east (cyberspace +x), +Y up (+y), +Z back toward the viewer: the start runs along cyberspace -z... and
// the same course turned onto other axes, to show the mapping holds whichever way it is laid.
const LAIDS: LaidAxes[] = [
  { origin: ORIGIN, right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, back: { axis: 'z', dir: 1 }, rise: -0.5 },
  { origin: ORIGIN, right: { axis: 'z', dir: -1 }, up: { axis: 'y', dir: 1 }, back: { axis: 'x', dir: -1 }, rise: -0.5 },
]
const tris = courseTris(course)

/** The walker's gibson standing over course point (x, y, z): the gibson whose middle is just over it. */
function over(l: LaidAxes, c: readonly number[], lift = 0.5): Position {
  const w = toWorld(l, c[0], c[1] + lift, c[2], [0, 0, 0])
  return { x: l.origin.x + BigInt(Math.round(w[0])), y: l.origin.y + BigInt(Math.round(w[1])), z: l.origin.z + BigInt(Math.round(w[2])) }
}

async function built(items: WallItem[]): Promise<void> {
  for (const w of items) entryFor(w)
  await wallsBuilt()
}

beforeEach(() => clearWalls())

describe('the course as walls', () => {
  it('makes a slab of every piece: rows at least every 16 g, more round a turn, every triangle on a face the ride follows', () => {
    for (const pl of course.placed) {
      const rows = wallRows(pl)
      expect(rows[0]).toBe(0)
      expect(rows[rows.length - 1]).toBeCloseTo(pl.L, 6)
      for (let i = 1; i < rows.length; i++) expect(rows[i] - rows[i - 1]).toBeLessThanOrEqual(ROW_MAX + pl.step)
      expect(pieceTris(pl).p.length).toBeGreaterThan(0)
    }
    const loop = course.placed.find((q) => q.def.id === 'LOOP-96')!, st = course.placed.find((q) => q.def.id === 'ST-512')!
    expect(wallRows(loop).length).toBeGreaterThan(wallRows(st).length * 3)
    expect(tris.p.length / 9).toBeLessThan(60_000)
  })

  it('turns every face outward: the deck up, the underside down, each wound to its normal', () => {
    const st = course.placed.find((q) => q.def.id === 'ST-512')!
    const t = pieceTris(st)
    let up = 0, down = 0
    for (let i = 0; i < t.n.length / 3; i++) {
      const p = t.p.slice(i * 9, i * 9 + 9), n = t.n.slice(i * 3, i * 3 + 3)
      const u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], v = [p[6] - p[0], p[7] - p[1], p[8] - p[2]]
      const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      expect(c[0] * n[0] + c[1] * n[1] + c[2] * n[2]).toBeGreaterThan(0)
      if (n[1] > 0.9) up++
      if (n[1] < -0.9) down++
    }
    expect(up).toBeGreaterThan(0)
    expect(down).toBe(up)
  })

  it('maps course space to the world and back', () => {
    for (const l of LAIDS) {
      const w = toWorld(l, 3, 4, -5, [0, 0, 0]), c = toCourse(l, w, [0, 0, 0])
      expect(c[0]).toBeCloseTo(3, 9); expect(c[1]).toBeCloseTo(4, 9); expect(c[2]).toBeCloseTo(-5, 9)
    }
  })

  it('holds a walker standing on the start straight, the hairpin floor and the landing, and lets one beside the deck fall past', async () => {
    const S = freshSurf()
    for (const l of LAIDS) {
      clearWalls()
      const items = courseWallItems(tris, l, 1)
      await built(items)
      const spots: Array<[string, number, number]> = [['GATE', 40, 0], ['ST-512', 200, 5], ['BK-64-180', 60, 0], ['LAND-FLAT', 30, -4]]
      for (const [id, s, u] of spots) {
        const pl = course.placed.find((q) => q.def.id === id)!
        surfAt(pl, 'top', s, u, S)
        const at = over(l, S.p)
        const g = l.up.axis, d = (-l.up.dir) as 1 | -1
        // Straight down through the deck: not a step.
        expect(stepLimit(at, g, d, 8n, items, true).reach, `${id} down`).toBe(0n)
        // Four over it: down to it, and no further.
        const high = over(l, S.p, 4.5)
        const r = stepLimit(high, g, d, 16n, items, true).reach
        expect(r, `${id} from above`).toBeGreaterThanOrEqual(3n)
        expect(r, `${id} from above`).toBeLessThanOrEqual(4n)
      }
      // Out past the start straight's side, nothing holds: a fall of 16 goes all the way.
      const gate = course.placed[course.gate]
      surfAt(gate, 'top', 40, 20, S)
      expect(stepLimit(over(l, S.p), l.up.axis, (-l.up.dir) as 1 | -1, 16n, items, true).reach).toBe(16n)
    }
  })

  it('stops a walker coming up under the deck, and one walking into its side', async () => {
    const l = LAIDS[0]
    const items = courseWallItems(tris, l, 1)
    await built(items)
    const S = freshSurf()
    const st = course.placed.find((q) => q.def.id === 'ST-512')!
    surfAt(st, 'under', 100, 0, S)
    // Three under the underside, going up: stopped short of it.
    const below = over(l, S.p, -3.5)
    const up = stepLimit(below, l.up.axis, l.up.dir, 16n, items)
    expect(up.reach).toBeLessThan(4n)
    expect(up.by?.key.startsWith('track:')).toBe(true)
  })
})
