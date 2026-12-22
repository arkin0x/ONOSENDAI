/**
 * trailGrow.test.ts - a walk adds its segments to the trail's lines where
 * they stand (scene/PathTrail.tsx growTrail), and what is drawn is exactly
 * what building the whole trail draws: the same segments in the same order,
 * the same planes and colors, the same dashes (owner's frame drops while
 * walking, 2026-12-03: every landing rebuilt and uploaded a 39,000-action
 * trail).
 */
import { describe, expect, it } from 'vitest'
import { BufferAttribute as Attr, BufferGeometry, LineSegments, type BufferAttribute } from 'three'
import type { Plane } from 'cyberspace-core'
import {
  GAME_INK, LOCAL_INK, TRAIL_INK, buildTrail, growTrail, paintTrail, readChain, readLocal, rideVertex, trailColor, trailLines,
  type GameSegment, type TrailInk, type GrownTrail, type Trail, type TrailInput, type TrailLine,
} from '../PathTrail'
import type { ActionEvent } from '../../lib/events'
import type { Position } from '../../lib/space'

const at = (x: number, y = 0, z = 0): Position => ({ x: BigInt(x), y: BigInt(y), z: BigInt(z) })
const centre = (p: Position): [number, number, number] => [Number(p.x) * 1.5, Number(p.y) - 0.25, Number(p.z) * 0.75]
const NAMES = ['walked', 'ahead', 'walkedLocal', 'aheadLocal', 'gameWalked', 'gameAhead'] as const

/** What a line draws: its vertices, planes, colors for `view`, and dashes, up to its draw range. */
function drawn(line: TrailLine | null, view: Plane): unknown {
  if (!line) return null
  paintTrail(line, view)
  const n = line.count
  const g = line.geometry
  expect(g.drawRange.count).toBe(n)
  return {
    n,
    v: Array.from((g.attributes.position.array as Float32Array).subarray(0, n * 3)),
    p: Array.from(line.planes.subarray(0, n)),
    c: Array.from((g.attributes.color.array as Float32Array).subarray(0, n * 3)),
    d: line.dashed ? Array.from((g.attributes.lineDistance.array as Float32Array).subarray(0, n)) : null,
  }
}
function same(a: Trail, b: Trail, view: Plane): void {
  for (const k of NAMES) expect(drawn(a[k], view), k).toEqual(drawn(b[k], view))
  expect(a.lastLocal).toBe(b.lastLocal)
}

/** A walk: hops and sidesteps, a plane flip now and then, a game bracket in the middle. */
function walk(n: number, seed: number): { positions: Position[]; planes: Plane[]; games: GameSegment[] } {
  let s = seed
  const rnd = (): number => { s = (s * 1103515245 + 12345) % 2 ** 31; return s / 2 ** 31 }
  const positions: Position[] = [at(0)]
  const planes: Plane[] = [0]
  const games: GameSegment[] = []
  for (let i = 1; i < n; i++) {
    const p = positions[i - 1]
    positions.push(rnd() < 0.1 ? p : at(Number(p.x) + Math.floor(rnd() * 3) - 1, Number(p.y) + Math.floor(rnd() * 3) - 1, Number(p.z) + Math.floor(rnd() * 3) - 1))
    planes.push((rnd() < 0.05 ? 1 - planes[i - 1] : planes[i - 1]) as Plane)
    if (i > 10 && i % 37 === 0) games.push({ end: i, from: { position: at(i, 9, 9), plane: 0 }, to: { position: at(i + 1, 9, 9), plane: 1 } })
  }
  return { positions, planes, games }
}

describe('a walk at the head grows the trail', () => {
  it('draws, step after step, exactly what building the whole trail draws, and builds nothing whole after the first', () => {
    const full = walk(400, 3)
    const frame = {}
    let g: GrownTrail | null = null
    // The planes and game moves as the component keeps them: arrays grown in place.
    const planes: Plane[] = []
    const games: GameSegment[] = []
    let published = 1
    let rebuilt = 0
    for (let n = 2; n <= 400; n++) {
      while (planes.length < n) planes.push(full.planes[planes.length])
      for (const gm of full.games) if (gm.end < n && !games.includes(gm)) games.push(gm)
      const positions = full.positions.slice(0, n)
      // The relays take the backlog in order, a few at a time and not every step; it never goes back.
      if (n % 3 === 0) published = Math.min(n, published + 2)
      if (n % 50 === 0) published = n
      const input: TrailInput = { positions, planes, local: [], localFrom: published, localTo: n, split: n - 1, games, centre }
      g = growTrail(g, { ...input, frame })
      if (g.rebuilt) rebuilt++
      same(g.trail, buildTrail({ ...input, planes: planes.slice(), games: games.slice() }), (n % 2) as Plane)
      // A status change that moves nothing: the same trail.
      expect(growTrail(g, { ...input, frame })).toBe(g)
    }
    expect(rebuilt).toBe(1)
  })

  it('the riding vertex is put back where it belongs when the next segment comes, and the dashes stay right', () => {
    const full = walk(60, 5)
    const frame = {}
    const planes = full.planes.slice(0, 30)
    const games: GameSegment[] = []
    const input = (n: number, published: number): TrailInput => ({ positions: full.positions.slice(0, n), planes, local: [], localFrom: published, localTo: n, split: n - 1, games, centre })
    let g = growTrail(null, { ...input(30, 20), frame })
    rideVertex(g.trail.walkedLocal!, 99, 98, 97)
    rideVertex(g.trail.walked!, 77, 76, 75)
    planes.push(full.planes[30])
    g = growTrail(g, { ...input(31, 20), frame })
    expect(g.rebuilt).toBe(false)
    same(g.trail, buildTrail(input(31, 20)), 0)
    rideVertex(g.trail.walkedLocal!, 1, 2, 3)
    planes.push(full.planes[31])
    g = growTrail(g, { ...input(32, 25), frame })
    expect(g.rebuilt).toBe(false)
    same(g.trail, buildTrail(input(32, 25)), 0)
  })

  it('only the new part is uploaded: ranges, not the whole buffer, once the line has been sent', () => {
    const full = walk(100, 7)
    const frame = {}
    const planes = full.planes.slice(0, 50)
    const games: GameSegment[] = []
    const input = (n: number): TrailInput => ({ positions: full.positions.slice(0, n), planes, local: [], localFrom: n, localTo: n, split: n - 1, games, centre })
    let g = growTrail(null, { ...input(50), frame })
    const walked = g.trail.walked!
    paintTrail(walked, 0)
    // As three does on the first draw: the whole buffer goes up once.
    for (const a of Object.values(walked.geometry.attributes)) (a as BufferAttribute).onUploadCallback()
    const pos = walked.geometry.attributes.position as BufferAttribute
    const color = walked.geometry.attributes.color as BufferAttribute
    pos.clearUpdateRanges(); color.clearUpdateRanges()
    planes.push(full.planes[50])
    g = growTrail(g, { ...input(51), frame })
    expect(g.trail.walked).toBe(walked)
    paintTrail(walked, 0)
    // The segment rewritten (the one that rode the avatar) and the new one: two segments, 12 floats.
    expect(pos.updateRanges.reduce((n, r) => n + r.count, 0)).toBe(12)
    expect(color.updateRanges.reduce((n, r) => n + r.count, 0)).toBe(12)
    // While nothing is drawn (the trail hidden), the ranges pile up to a limit; past it the next upload sends the
    // whole buffer, and a range added after that must not turn it back into a partial one.
    for (let k = 0; k < 40; k++) rideVertex(walked, k, k, k)
    expect(pos.updateRanges.length).toBe(0)
    const v = pos.version
    rideVertex(walked, 1, 2, 3)
    expect(pos.updateRanges.length).toBe(0)
    expect(pos.version).toBeGreaterThan(v)
    // Sent (whole): ranges again from there.
    pos.onUploadCallback()
    rideVertex(walked, 4, 5, 6)
    expect(pos.updateRanges).toEqual([{ start: walked.count * 3 - 3, count: 3 }])
  })

  it('builds the whole trail again for history, a new frame, a chain replaced, a move no longer published, or positions out of step', () => {
    const full = walk(80, 9)
    const frame = {}
    const planes = full.planes.slice(0, 40)
    const games: GameSegment[] = []
    const base = (n: number, extra: Partial<TrailInput> = {}): TrailInput => ({ positions: full.positions.slice(0, n), planes, local: [], localFrom: n - 5, localTo: n, split: n - 1, games, centre, ...extra })
    const g0 = growTrail(null, { ...base(40), frame })
    planes.push(full.planes[40])
    // History: split back from the head.
    expect(growTrail(g0, { ...base(41, { split: 20 }), frame }).rebuilt).toBe(true)
    // A new frame.
    expect(growTrail(g0, { ...base(41), frame: {} }).rebuilt).toBe(true)
    // A chain replaced: a position before the head is another object.
    const replaced = full.positions.slice(0, 41)
    replaced[39] = at(500)
    const r = growTrail(g0, { ...base(41, { positions: replaced }), frame })
    expect(r.rebuilt).toBe(true)
    same(r.trail, buildTrail(base(41, { positions: replaced, planes: planes.slice() })), 0)
    // A move no longer published (a fold took another tab's save in).
    expect(growTrail(g0, { ...base(41, { localFrom: 30 }), frame }).rebuilt).toBe(true)
    // Planes or the chain read not in step with the positions.
    expect(growTrail(g0, { ...base(41, { localTo: 40 }), frame }).rebuilt).toBe(true)
    // A backlog that is not the tail: one flag each, built whole, as before.
    const flags = Array.from({ length: 41 }, (_, i) => i === 10 || i >= 38)
    const f = growTrail(g0, { ...base(41, { localFrom: undefined, localTo: undefined, local: flags }), frame })
    expect(f.rebuilt).toBe(true)
    same(f.trail, buildTrail(base(41, { localFrom: undefined, localTo: undefined, local: flags, planes: planes.slice() })), 1)
    // And each of those differs from a walk's step in that one way only: the step itself grows (last: it writes g0's lines).
    expect(growTrail(g0, { ...base(41), frame }).rebuilt).toBe(false)
  })
})

describe('what the trail reads off the chain', () => {
  const act = (id: string, plane: Plane, extra: Partial<ActionEvent> = {}): ActionEvent => ({ id, plane, ...extra }) as unknown as ActionEvent

  it('a chain that only grew adds to the planes and game moves in hand; slimmed actions keep them', () => {
    const p1 = at(1, 1, 1), p2 = at(2, 2, 2)
    const chain = [act('s', 0), act('a', 0), act('e', 0, { role: 'enter' } as Partial<ActionEvent>), act('g1', 1, { role: 'virtual', bracketId: 'b', declared: { position: p1, plane: 1 } } as Partial<ActionEvent>)]
    const r1 = readChain(null, chain)
    const grown = [...chain, act('g2', 1, { role: 'virtual', bracketId: 'b', declared: { position: p2, plane: 1 } } as Partial<ActionEvent>)]
    const r2 = readChain(r1, grown)
    expect(r2.planes).toBe(r1.planes)
    expect(r2.games).toBe(r1.games)
    expect(r2.planes).toEqual([0, 0, 0, 1, 1])
    expect(r2.games).toEqual([{ end: 4, from: { position: p1, plane: 1 }, to: { position: p2, plane: 1 } }])
    // The same actions as new objects (slimmed), one more: kept and grown.
    const slimmed = [...grown.map((a) => ({ ...a })), act('h', 1)]
    const r3 = readChain(r2, slimmed)
    expect(r3.planes).toBe(r1.planes)
    expect(r3.games).toBe(r1.games)
    expect(r3.planes).toEqual([0, 0, 0, 1, 1, 1])
    // A chain that changed where it was: read anew.
    const other = [act('s', 0), act('x', 1)]
    const r4 = readChain(r3, other)
    expect(r4.planes).not.toBe(r1.planes)
    expect(r4.planes).toEqual([0, 1])
    expect(r4.games).toEqual([])
  })

  it('what is only on this device: where the backlog starts when it is the chain\'s tail, else a flag each', () => {
    const chain = ['s', 'a', 'b', 'c', 'd'].map((id) => act(id, 0))
    const ok = new Set(['s', 'a', 'b'])
    const status = (id: string): string => (ok.has(id) ? 'ok' : 'queued')
    const l1 = readLocal(null, chain, [{ id: 'c' }, { id: 'd' }], status)
    expect(l1).toEqual({ flags: [], from: 3, to: 5 })
    expect(readLocal(l1, chain, [{ id: 'c' }, { id: 'd' }], status)).toBe(l1)
    expect(readLocal(l1, chain, [], status)).toEqual({ flags: [], from: 5, to: 5 })
    ok.delete('a')
    const l2 = readLocal(l1, chain, [{ id: 'a' }, { id: 'c' }, { id: 'd' }], status)
    expect(l2).toEqual({ flags: [false, true, false, true, true] })
    expect(readLocal(l2, chain, [{ id: 'a' }, { id: 'c' }, { id: 'd' }], status)).toBe(l2)
  })
})

describe('a whole trail, built as before', () => {
  it('builds lines with no room to spare, so each line\'s arrays are exactly what it draws', () => {
    const full = walk(50, 11)
    const t = buildTrail({ positions: full.positions, planes: full.planes, local: [], localFrom: 45, localTo: 50, split: 49, games: full.games, centre })
    for (const l of trailLines(t)) expect(l.planes.length).toBe(l.count)
  })
})

/**
 * The trail as it was built before it grew (v2 at 25d8bce1, buildTrail and
 * paintTrail, with three's computeLineDistances for the dashed lines): every
 * line made whole at every change. What a walk draws now must be this,
 * vertex for vertex, color for color, dash for dash.
 */
function before(input: { positions: Position[]; planes: Plane[]; local: boolean[]; split: number; games: GameSegment[]; centre: (p: Position) => [number, number, number] }, view: Plane): Record<string, unknown> {
  const { positions, planes, local, split, games, centre: at } = input
  type Set = { v: number[]; p: number[]; ink: TrailInk; dashed: boolean }
  const set = (ink: TrailInk, dashed = false): Set => ({ v: [], p: [], ink, dashed })
  const sets: Record<string, Set> = {
    walked: set(TRAIL_INK), ahead: set(TRAIL_INK), walkedLocal: set(LOCAL_INK, true), aheadLocal: set(LOCAL_INK, true),
    gameWalked: set(GAME_INK), gameAhead: set(GAME_INK),
  }
  const planeAt = (i: number): Plane => planes[i] ?? planes[planes.length - 1] ?? 0
  const segSet = (i: number): Set => {
    const isLocal = local[i + 1] === true
    return i < split ? (isLocal ? sets.walkedLocal : sets.walked) : (isLocal ? sets.aheadLocal : sets.ahead)
  }
  const put = (s: Set, a: readonly number[], b: readonly number[], pa: Plane, pb: Plane): void => { s.v.push(...a, ...b); s.p.push(pa, pb) }
  for (let i = 0; i < positions.length - 1; i++) put(segSet(i), at(positions[i]), at(positions[i + 1]), planeAt(i), planeAt(i + 1))
  for (const g of games) put(g.end <= split ? sets.gameWalked : sets.gameAhead, at(g.from.position), at(g.to.position), g.from.plane, g.to.plane)
  const out: Record<string, unknown> = { lastLocal: local[positions.length - 1] === true }
  for (const [k, s] of Object.entries(sets)) {
    if (s.p.length === 0) { out[k] = null; continue }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Attr(new Float32Array(s.v), 3))
    const c = new Float32Array(s.v.length)
    s.p.forEach((pl, i) => { const col = trailColor(s.ink, pl as Plane, view); c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b })
    const d = s.dashed ? Array.from(new LineSegments(geometry).computeLineDistances().geometry.attributes.lineDistance.array as Float32Array) : null
    out[k] = { n: s.p.length, v: Array.from(geometry.attributes.position.array as Float32Array), p: s.p, c: Array.from(c), d }
  }
  return out
}
function sameAsBefore(t: Trail, input: Parameters<typeof before>[0], view: Plane): void {
  const want = before(input, view)
  for (const k of NAMES) expect(drawn(t[k], view), k).toEqual(want[k])
  expect(t.lastLocal).toBe(want.lastLocal)
}

describe('the grown trail against the trail as it was built before', () => {
  it('over a random walk (hops, plane flips, game brackets, publishing, folds, reorgs, history): the same vertices, colors and dashes at every step', () => {
    let s = 17
    const rnd = (): number => { s = (s * 1103515245 + 12345) % 2 ** 31; return s / 2 ** 31 }
    const frame = {}
    let g: GrownTrail | null = null
    let reads: ReturnType<typeof readChain> | null = null
    let localRead: ReturnType<typeof readLocal> | null = null
    let chain: ActionEvent[] = []
    let positions: Position[] = []
    let published = 0
    let bracket: string | null = null
    let grows = 0, wholes = 0, reorgs = 0
    const ok = (id: string): boolean => chain.findIndex((a) => a.id === id) < published
    for (let step = 0; step < 700; step++) {
      const r = rnd()
      if (step > 20 && r < 0.03) {
        // A reorg: the chain from somewhere near the head on replaced by another.
        const keep = Math.max(1, chain.length - 1 - Math.floor(rnd() * 6))
        chain = chain.slice(0, keep)
        positions = positions.slice(0, keep)
        published = Math.min(published, keep)
        reorgs++
      }
      // A step: a hop up to a few cells, a stand still now and then, the plane flipped sometimes.
      const p = positions.at(-1)
      const next = !p ? at(0) : rnd() < 0.1 ? p : at(Number(p.x) + Math.floor(rnd() * 7) - 3, Number(p.y) + Math.floor(rnd() * 3) - 1, Number(p.z) + Math.floor(rnd() * 3) - 1)
      const plane = (chain.length && rnd() > 0.06 ? chain.at(-1)!.plane : Math.floor(rnd() * 2)) as Plane
      const id = 'e' + step
      let extra: Partial<ActionEvent> = {}
      if (chain.length > 2 && !bracket && rnd() < 0.03) { bracket = 'b' + step; extra = { role: 'enter' } as Partial<ActionEvent> }
      else if (bracket && rnd() < 0.08) { bracket = null; extra = { role: 'exit' } as Partial<ActionEvent> }
      else if (bracket) extra = rnd() < 0.3 ? { role: 'virtual', bracketId: bracket } as Partial<ActionEvent> : { role: 'virtual', bracketId: bracket, declared: { position: at(step, 40, 40), plane: (step % 2) as Plane } } as Partial<ActionEvent>
      chain = [...chain, { id, plane, ...extra } as unknown as ActionEvent]
      positions = [...positions, bracket || extra.role === 'exit' ? positions.at(-1) ?? next : next]
      // The relays take the backlog in order, a few at a time; a fold now and then marks some back.
      if (rnd() < 0.4) published = Math.min(chain.length, published + 1 + Math.floor(rnd() * 3))
      if (rnd() < 0.02) published = Math.max(0, published - 3)
      if (positions.length < 2) continue
      const n = positions.length
      const history = rnd() < 0.04
      reads = readChain(reads, chain)
      const unsent = chain.slice(published).map((a) => ({ id: a.id }))
      localRead = readLocal(localRead, chain, unsent, (x) => (ok(x) ? 'ok' : 'queued'))
      const split = history ? Math.floor(rnd() * (n - 1)) : n - 1
      const flags = chain.map((_, i) => i >= published)
      g = growTrail(g, { positions, planes: reads.planes, local: localRead.flags, localFrom: localRead.from, localTo: localRead.to, split, games: reads.games, centre, frame })
      if (g.rebuilt) wholes++; else grows++
      const view = (rnd() < 0.5 ? 0 : 1) as Plane
      sameAsBefore(g.trail, { positions, planes: chain.map((a) => a.plane), local: flags, split, games: reads.games.slice(), centre }, view)
      // The avatar glides in: the riding vertex moves (the frame loop), and the next step must put it back.
      const riding = g.trail.lastLocal ? g.trail.walkedLocal : g.trail.walked
      if (riding && split === n - 1) rideVertex(riding, rnd() * 9, rnd() * 9, rnd() * 9)
    }
    // Most steps grew; reorgs, folds, history and leaving it rebuilt.
    expect(reorgs).toBeGreaterThan(5)
    expect(grows).toBeGreaterThan(wholes * 2)
    expect(wholes).toBeGreaterThan(reorgs)
  })
})
