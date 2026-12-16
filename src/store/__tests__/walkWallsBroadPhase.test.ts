/**
 * walkWallsBroadPhase.test.ts - WALK's broad phase (store/walkWalls.ts
 * wallsNear, owner 2026-12-16: "optimize the collision detection logic so
 * it's very light ... in the cyber city where there's a lot of shards")
 * changes no answer. Every question the walls answer is asked twice on
 * randomized synthetic scenes, looking at every shard (the old way) and
 * looking only at those the grid picks, and the two must agree exactly: the
 * reach, the face, whose it is, every wait, every tie.
 *
 * The scenes mix what WALK meets: solid boxes and slabs at units 0 to 2,
 * shards whose region cuts them (a low height), built-in looks drawn whole
 * (`uncut`), door slabs holding the walker (`inside`), shards that stop
 * nobody (constrain off), animated decoration (constrain off, its own
 * motion), and lifts that carry walls (moving colliders, never filed).
 *
 * And it is proportional: in a city of many shards a step looks at the few
 * near it, not at all of them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

// WALK reads your follows; here nobody, never a relay.
vi.mock('../../lib/contacts', () => ({ GENERAL_RELAYS: [], followsOf: async () => [], fetchContacts: async () => [] }))

import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { withAnim } from '../../lib/anim'
import type { AxisDirection, AxisName, Position } from '../../lib/space'
import {
  INDEX_MIN, bodyItems, bodySweep, clearWalls, entryFor, eyePlace, eyeReach, faceDistance, footGround, groundUnder, motionKeyAt, movingEncloses,
  movingNear, pushesAt, setWallIndex, setWallTime, stepLimit, takeWallWait, underSolid, wallsLookedAt, type WallItem, type WallSkip,
} from '../walkWalls'

type V3 = [number, number, number]
const AXES: AxisName[] = ['x', 'y', 'z']
const AT: Position = { x: 1n << 60n, y: 3n << 58n, z: 5n << 57n }
const T0 = 1_800_000_000

/** A small seeded generator, so a failure is the same every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** Closed boxes from `lo` to `hi`, in model units from the object's origin. */
function boxes(name: string, c: Constrain, list: Array<[V3, V3]>, unit = 0): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const [lo, hi] of list) {
    const base = vertices.length
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
      const t = [x, y, z].map((v) => Math.round(v * 120))
      const p = t.map((v) => Math.floor(v / 120)) as V3
      const r = t.map((v, n) => v - p[n] * 120) as V3
      vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
    }
    for (const [a, b, cc, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) {
      faces.push([base + a, base + b, base + cc], [base + a, base + cc, base + d])
    }
  }
  return withConstrain({ ...newShard(name), unit, mode: 'solid', vertices, faces }, c)
}

/** A random box inside +-`r` model units, at least a tick thick. */
function randomBox(r: () => number, reach: number): [V3, V3] {
  const lo = [0, 1, 2].map(() => Math.round((r() - 0.5) * 2 * reach * 8) / 8) as V3
  const hi = lo.map((v) => v + Math.max(1 / 8, Math.round(r() * reach * 8) / 8)) as V3
  return [lo, hi]
}

/** The elevator motion: 16 up, 15 s a cycle, 20 % rest at each stop. */
const LIFT = [['lift', 'y', 1920, 20, 1, 15, 0]]
const SPIN = [['turn', 'y', 1, 20, 0]]

/** A scene of `n` shards round AT, `spread` gibsons each way, every kind WALK meets. */
function scene(r: () => number, n: number, spread: number): WallItem[] {
  const items: WallItem[] = []
  for (let k = 0; k < n; k++) {
    const unit = r() < 0.7 ? 0 : r() < 0.5 ? 1 : 2
    const kind = r()
    let shard: ShardModel
    if (kind < 0.06) shard = withAnim(boxes(`lift${k}`, 'all', [randomBox(r, 2)], unit), LIFT).shard
    else if (kind < 0.12) shard = withAnim(boxes(`decor${k}`, 'off', [randomBox(r, 2)], unit), SPIN).shard
    else if (kind < 0.16) shard = boxes(`ghost${k}`, 'off', [randomBox(r, 2)], unit)
    else shard = boxes(`solid${k}`, 'all', Array.from({ length: 1 + Math.floor(r() * 3) }, () => randomBox(r, r() < 0.1 ? 12 : 3)), unit)
    const o = [0, 1, 2].map(() => BigInt(Math.round((r() - 0.5) * 2 * spread)))
    const extra: Partial<WallItem> = {}
    if (r() < 0.1) extra.height = 2 + Math.floor(r() * 4)
    if (r() < 0.04) extra.uncut = true
    if (r() < 0.03) extra.inside = true
    items.push({ key: `s${k}`, at: { x: AT.x + o[0], y: AT.y + o[1], z: AT.z + o[2] }, height: 84, plane: 1, shard, ...extra })
  }
  return items
}

/** A place near AT, whole gibsons. */
function near(r: () => number, spread: number): Position {
  const o = () => BigInt(Math.round((r() - 0.5) * 2 * (spread + 4)))
  return { x: AT.x + o(), y: AT.y + o(), z: AT.z + o() }
}

const pick = <T,>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)]
const dirOf = (r: () => number): 1 | -1 => (r() < 0.5 ? 1 : -1)
const way = (r: () => number, reach: number): V3 => [0, 1, 2].map(() => (r() - 0.5) * 2 * reach) as V3
const key = (w: WallItem | null | undefined): string | null => (w ? w.key : null)

/** Asks `q` looking at every shard, then looking only where the grid says, and returns both (and the waits each left). */
function both<T>(q: () => T): [T, T] {
  setWallIndex(false)
  takeWallWait()
  const full = q()
  const fullWait = takeWallWait()
  setWallIndex(true)
  const near = q()
  const nearWait = takeWallWait()
  expect(nearWait).toBe(fullWait)
  return [full, near]
}

beforeEach(() => {
  clearWalls()
  setWallTime(T0)
  setWallIndex(true)
})

afterEach(() => {
  setWallIndex(true)
  clearWalls()
})

describe('the broad phase changes no answer', () => {
  it('every question, on randomized scenes', () => {
    for (let seed = 1; seed <= 12; seed++) {
      clearWalls()
      const r = rng(seed)
      const spread = [12, 30, 80][seed % 3]
      const items = scene(r, 40 + Math.floor(r() * 120), spread)
      // Built first, so both ways look at the same walls; the lifts moved to a moment of their motion.
      for (const w of items) entryFor(w)
      setWallTime(T0 + seed * 1.7)
      const movers = items.filter((w) => w.shard.name.startsWith('lift'))
      const before = wallsLookedAt()
      for (let n = 0; n < 60; n++) {
        const from = near(r, spread)
        const axis = pick(r, AXES)
        const dir = dirOf(r)
        const length = pick(r, [1n, 1n, 2n, 3n, 8n, 40n, 1n << 12n])
        const down: AxisDirection = pick(r, [{ axis: 'y', dir: -1 }, { axis: 'y', dir: 1 }, { axis: 'x', dir: -1 }, { axis: 'z', dir: 1 }] as AxisDirection[])
        const up: AxisDirection = { axis: down.axis, dir: down.dir === 1 ? -1 : 1 }
        const stand = pick(r, [false, true, down] as Array<boolean | AxisDirection>)
        const skip: WallSkip = pick(r, [null, null, 'moving', movers[0] ?? null] as WallSkip[])
        const level = pick(r, [null, up] as Array<AxisDirection | null>)

        const [s0, s1] = both(() => stepLimit(from, axis, dir, length, items, stand, skip, level))
        expect({ ...s1, by: key(s1.by) }).toEqual({ ...s0, by: key(s0.by) })

        const rise = pick(r, [0, 0, 0.5, -0.25, 1])
        const [f0, f1] = both(() => faceDistance(from, axis, dir, items, length, level, pick(r, [false, down] as Array<false | AxisDirection>), level ? rise : 0))
        expect(f1).toBe(f0)

        const [u0, u1] = both(() => underSolid(from, items, down))
        expect(key(u1)).toBe(key(u0))

        const lead = way(r, r() < 0.2 ? 6 : 0.6)
        const out0 = { pending: false }, out1 = { pending: false }
        const g0 = groundUnder(from, lead, items, down, 2, 3, out0)
        setWallIndex(false)
        const g1 = groundUnder(from, lead, items, down, 2, 3, out1)
        setWallIndex(true)
        expect(g0).toBe(g1)
        expect(out0.pending).toBe(out1.pending)
        if (g0 !== null) {
          const [p0, p1] = both(() => footGround(from, lead, g0, items, down))
          expect(p1).toBe(p0)
        }

        const eye = way(r, 4)
        const margin = pick(r, [0.05, 0.2, 1])
        const st = pick(r, [false, true, 1] as Array<boolean | number>)
        const [e0, e1] = both(() => { const o = { pending: false }; return [eyeReach(from, lead, eye, margin, items, up, o, st), o.pending] })
        expect(e1).toEqual(e0)
        const [ep0, ep1] = both(() => eyePlace(from, lead, eye, margin, items, up, undefined, st))
        expect(ep1).toEqual(ep0)

        const q = way(r, 1.5)
        const pad = pick(r, [1, 3, 9])
        const [b0, b1] = both(() => bodyItems(items, from, q, pad).map((w) => w.key))
        expect(b1).toEqual(b0)
        const d = way(r, pick(r, [0.3, 2, 12]))
        const only = r() < 0.2 && movers.length ? movers[0] : null
        const [h0, h1] = both(() => bodySweep(from, q, d, items, skip, only))
        expect(h1 && { ...h1, by: h1.by.key }).toEqual(h0 && { ...h0, by: h0.by.key })
        const [m0, m1] = both(() => key(movingEncloses(items, from, q)))
        expect(m1).toBe(m0)
      }
      // The lifts moved since, so their faces swept: pushes are found the same either way.
      setWallTime(T0 + seed * 1.7 + 0.1)
      for (let n = 0; n < 30; n++) {
        const at = movers.length && r() < 0.7 ? { ...pick(r, movers).at } : near(r, spread)
        const q0 = way(r, 1.5), q1 = way(r, 1.5)
        const [p0, p1] = both(() => pushesAt(at, q0, q1, items, T0 + seed * 1.7 + 0.1).map((p) => ({ ...p, by: p.by.key })))
        expect(p1).toEqual(p0)
      }
      // The grid was asked, and it looked at fewer shards than the lists held.
      const after = wallsLookedAt()
      expect(after.asked).toBeGreaterThan(before.asked)
      expect(after.looked - before.looked).toBeLessThan(after.of - before.of)
    }
  })

  it('a moving key reads only the lifts that can come near (motionKeyAt with a margin)', () => {
    const lift = withAnim(boxes('lift', 'all', [[[-1, 0, -1], [1, 0.25, 1]]]), LIFT).shard
    const nearLift: WallItem = { key: 'near-lift', at: { ...AT, x: AT.x + 3n }, height: 84, plane: 1, shard: lift }
    const farLift: WallItem = { key: 'far-lift', at: { ...AT, x: AT.x + 500n }, height: 84, plane: 1, shard: lift }
    entryFor(nearLift)
    entryFor(farLift)
    // 4, 5 and 6 s into the cycle: travelling (it rests the first 3 s).
    setWallTime(T0 + 4)
    const all0 = motionKeyAt(AT, 1)
    const near0 = motionKeyAt(AT, 1, 20)
    // The far lift moves on its own (it is asked for, as a far question would): the walker's key with a margin stays.
    setWallTime(T0 + 5, false, { at: { ...AT, x: AT.x + 500n }, plane: 1 })
    expect(motionKeyAt(AT, 1)).not.toBe(all0)
    expect(motionKeyAt(AT, 1, 20)).toBe(near0)
    // The near one moves: the key moves.
    setWallTime(T0 + 6, false, { at: AT, plane: 1 })
    expect(motionKeyAt(AT, 1, 20)).not.toBe(near0)
    expect(movingNear(AT, 1)).toBe(true)
  })
})

describe('proportional to what is near', () => {
  it('a step in a city of 2,000 shards looks at a handful of them', () => {
    const r = rng(99)
    const items: WallItem[] = []
    // A city: a 2,000 gibson square of small buildings, a floor under it all.
    items.push({ key: 'floor', at: { ...AT }, height: 84, plane: 1, shard: boxes('floor', 'all', [[[-1000, -1, -1000], [1000, 0, 1000]]], 0) })
    for (let k = 0; k < 2000; k++) {
      const o = [Math.round((r() - 0.5) * 2000), 0, Math.round((r() - 0.5) * 2000)].map(BigInt)
      items.push({ key: `b${k}`, at: { x: AT.x + o[0], y: AT.y, z: AT.z + o[2] }, height: 84, plane: 1, shard: boxes(`b${k}`, 'all', [[[-2, 0, -2], [2, 6, 2]]]) })
    }
    for (const w of items) entryFor(w)
    const from = { ...AT, y: AT.y + 1n }
    stepLimit(from, 'x', 1, 1n, items)
    const before = wallsLookedAt()
    for (let n = 0; n < 50; n++) stepLimit({ ...from, x: from.x + BigInt(n) }, pick(r, AXES), dirOf(r), 1n, items, true)
    const after = wallsLookedAt()
    expect(after.asked - before.asked).toBeGreaterThanOrEqual(50)
    // The floor (one big box, asked every time) and the few buildings round the step, of 2,001.
    expect((after.looked - before.looked) / (after.asked - before.asked)).toBeLessThan(12)
    expect((after.of - before.of) / (after.asked - before.asked)).toBe(2001)
  })

  it('decoration (collision off) round the step is never looked at, but the body still lists it, as before', () => {
    const r = rng(11)
    const items: WallItem[] = []
    items.push({ key: 'floor', at: { ...AT }, height: 11, plane: 1, shard: boxes('floor', 'all', [[[-100, -1, -100], [100, 0, 100]]], 0) })
    // Three hundred pieces of decoration right round the walker, still and spinning, and a few walls.
    for (let k = 0; k < 300; k++) {
      const o = [Math.round((r() - 0.5) * 20), 0, Math.round((r() - 0.5) * 20)].map(BigInt)
      const deco = boxes(`d${k}`, 'off', [[[-0.5, 0, -0.5], [0.5, 2, 0.5]]])
      items.push({ key: `d${k}`, at: { x: AT.x + o[0], y: AT.y, z: AT.z + o[2] }, height: 11, plane: 1, shard: k % 3 === 0 ? withAnim(deco, SPIN).shard : deco })
    }
    for (let k = 0; k < 10; k++) {
      const o = [Math.round((r() - 0.5) * 30), 0, Math.round((r() - 0.5) * 30)].map(BigInt)
      items.push({ key: `w${k}`, at: { x: AT.x + o[0], y: AT.y, z: AT.z + o[2] }, height: 11, plane: 1, shard: boxes(`w${k}`, 'all', [[[-1, 0, -1], [1, 3, 1]]]) })
    }
    for (const w of items) entryFor(w)
    const from = { ...AT, y: AT.y + 1n }
    stepLimit(from, 'x', 1, 1n, items)
    for (let n = 0; n < 30; n++) {
      const at = { ...from, x: from.x + BigInt((n % 7) - 3), z: from.z + BigInt((n % 5) - 2) }
      const axis = pick(r, AXES), dir = dirOf(r)
      const before = wallsLookedAt()
      const [s0, s1] = both(() => stepLimit(at, axis, dir, 2n, items, true))
      expect({ ...s1, by: s1.by?.key ?? null }).toEqual({ ...s0, by: s0.by?.key ?? null })
      // The floor and the walls near the step: never the three hundred pieces of decoration.
      const after = wallsLookedAt()
      expect((after.looked - before.looked) / (after.asked - before.asked)).toBeLessThan(12)
      const [b0, b1] = both(() => bodyItems(items, at, [0, 0, 0], 2).map((w) => w.key))
      expect(b1).toEqual(b0)
      expect(b0.some((k) => k.startsWith('d'))).toBe(true)
    }
  })

  it('a short list is looked at whole, and so is every list with the grid off', () => {
    expect(INDEX_MIN).toBeGreaterThan(1)
    const items = scene(rng(5), INDEX_MIN - 1, 20)
    for (const w of items) entryFor(w)
    const before = wallsLookedAt()
    stepLimit(AT, 'x', 1, 1n, items)
    expect(wallsLookedAt().asked).toBe(before.asked)
    setWallIndex(false)
    const many = scene(rng(6), 100, 20)
    stepLimit(AT, 'x', 1, 1n, many)
    expect(wallsLookedAt().asked).toBe(before.asked)
  })

  it('a shard built after the grid was made is found: the grid is made again', () => {
    const r = rng(7)
    const items = scene(r, 60, 20).filter((w) => !w.inside && !w.shard.name.startsWith('lift'))
    for (const w of items) entryFor(w)
    const wall: WallItem = { key: 'late-wall', at: { ...AT, x: AT.x + 3n, y: AT.y + 200n }, height: 84, plane: 1, shard: boxes('late', 'all', [[[-0.5, -5, -5], [0, 5, 5]]]) }
    const list = [...items, wall]
    // The grid made without it (the rest are built), then a step that builds it and stops at it.
    const from = { ...AT, y: AT.y + 200n }
    stepLimit(from, 'z', 1, 1n, list)
    const a = stepLimit(from, 'x', 1, 10n, list)
    setWallIndex(false)
    const b = stepLimit(from, 'x', 1, 10n, list)
    setWallIndex(true)
    expect({ ...a, by: key(a.by) }).toEqual({ ...b, by: key(b.by) })
    expect(a.by?.key).toBe('late-wall')
  })
})
