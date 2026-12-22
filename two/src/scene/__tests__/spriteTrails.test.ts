/**
 * spriteTrails.test.ts - a watched sprite's trail in the scene (scene/SpriteTrails.tsx): which watched sprites a view
 * draws trails of, how a trail becomes a smooth, fading line in the view's cells, and where its head is as the glide runs.
 */
import { describe, expect, it } from 'vitest'
import { spriteOfId } from '../../lib/sprites/id'
import { MtpBook, positionAt } from '../../lib/sprites/motion'
import { viewBoxes, viewWidth } from '../../lib/sprites/near'
import { newMark, pathNow, trailOf, type PathNow, type Trail } from '../../lib/sprites/watch'
import { hash, MOVERS, spriteVectors as V, time } from '../../lib/sprites/__tests__/spritesFixture'
import type { SpriteTrail } from '../../store/spriteWatch'
import { RANGE_FADE_FROM, rangeFade } from '../sprites/spriteField'
import { MAX_TRAILS, TRAIL_LIGHT, TRAIL_LUMA, headUploads, inkTrail, trailFade, TRAIL_STEPS, curvePoint, headAt, spriteDrawnIn, trailColour, trailInView, trailLight, trailsFor, writeTrails, writeHead } from '../SpriteTrails'

const CLOCK = 970600
const T0 = V.sprites[0].positions[0].t_ms as number
const HOUR = 3_600_000
const LAG_MS = 21_600_000
const ctx = () => ({ clock: CLOCK, time, hash, mtp: new MtpBook(time) })
/** 0 to 3 residents (3, 3, 4, 4), 4 on travellers (10 to 15). */
const sprite = (i: number) => spriteOfId(MOVERS[i].id)!

function trailFor(i: number, later: number): SpriteTrail {
  const s = sprite(i)
  const n0 = pathNow(s, T0, ctx()) as PathNow
  const mark = newMark(T0, { block: n0.k, units: n0.P })
  const now = pathNow(s, T0 + later, ctx()) as PathNow
  return { sprite: s, trail: trailOf(s, mark, now, ctx()) as Trail | null, from: mark.from!, now }
}

describe('which watched sprites a view draws trails of', () => {
  const s = sprite(2) // class 4
  const mid = { x: s.bx + 8n, y: s.by + 8n, z: s.bz + 8n }

  it('one whose home meets the view, in its plane, at a zoom that draws its class', () => {
    expect(trailInView(s, { at: mid, plane: s.plane, width: viewWidth(0) })).toBe(true)
    expect(trailInView(s, { at: mid, plane: s.plane === 0 ? 1 : 0, width: viewWidth(0) })).toBe(false)
    // Zoom 2^3: 19 cells of 8 are 152 gibsons, more than four times its 16.
    expect(trailInView(s, { at: mid, plane: s.plane, width: viewWidth(3) })).toBe(false)
    // Half the view's width away from its home's edge, and a gibson past that.
    const r = BigInt(Math.ceil(viewWidth(0) / 2))
    expect(trailInView(s, { at: { ...mid, x: s.bx - r }, plane: s.plane, width: viewWidth(0) })).toBe(true)
    expect(trailInView(s, { at: { ...mid, x: s.bx - r - 1n }, plane: s.plane, width: viewWidth(0) })).toBe(false)
    expect(trailInView(s, { at: { ...mid, x: s.bx + 16n + r }, plane: s.plane, width: viewWidth(0) })).toBe(false)
  })

  it('with the reach the sprite field looks by, a trail is drawn exactly where its sprite is', () => {
    // The scene's own view at zoom 2^3 (scene/Sprites.tsx spriteView): class 4 is under a quarter of its width, and is
    // drawn all the same while it is within the reach; the field's boxes say where.
    const view = { at: mid, plane: s.plane, width: viewWidth(3), range: 9 * 8, near: 96 }
    const boxes = viewBoxes(view.at, view.width, view.range, view.near)
    expect(boxes.some((b) => b.n === s.n)).toBe(true)
    expect(trailInView(s, view)).toBe(true)
    expect(spriteDrawnIn(s, view)).toBe(true)
    // Far past the reach: not in the field's box, and no trail.
    const far = { ...view, at: { ...mid, x: mid.x + 4096n } }
    expect(trailInView(s, far)).toBe(false)
    // Every region the field's box holds, and none outside it, on one axis.
    const b = boxes.find((x) => x.n === s.n)!
    const side = 1n << BigInt(s.n)
    for (let i = -1; i <= b.nx; i++) expect(trailInView({ ...s, bx: b.x0 + BigInt(i) * side, by: b.y0, bz: b.z0 }, view)).toBe(i >= 0 && i < b.nx)
  })

  it(`the newest watches first, at most ${MAX_TRAILS}, and none with no view`, () => {
    const watched: Record<string, { at: number }> = {}
    for (let i = 0; i < MAX_TRAILS + 3; i++) watched[`w${i}`] = { at: i }
    const view = { at: mid, plane: s.plane, width: viewWidth(0) }
    const got = trailsFor(watched, view, () => s)
    expect(got.length).toBe(MAX_TRAILS)
    expect(got[0]).toBe(`w${MAX_TRAILS + 2}`)
    expect(trailsFor(watched, null, () => s)).toEqual([])
    expect(trailsFor(watched, view, (id) => (id === 'w1' ? s : null))).toEqual(['w1'])
  })
})

describe('a watched traveller', () => {
  const s = sprite(9) // class 15
  const now = pathNow(s, T0 + HOUR, ctx()) as PathNow
  const here = { x: s.bx + BigInt(Math.floor(now.P[0] / 65536)), y: s.by + BigInt(Math.floor(now.P[1] / 65536)), z: s.bz + BigInt(Math.floor(now.P[2] / 65536)) }
  const view = (x: bigint, e = 0) => ({ at: { ...here, x: here.x + x }, plane: s.plane, width: viewWidth(e), range: 96 * 2 ** e, near: 96, travellers: 193 })

  it('is drawn by where it is now, never by its home, to its reach and a little before it shows', () => {
    expect(spriteDrawnIn(s, view(0n), now.P)).toBe(true)
    expect(spriteDrawnIn(s, view(192n + 60n), now.P)).toBe(true)
    expect(spriteDrawnIn(s, view(192n + 70n), now.P)).toBe(false)
    expect(spriteDrawnIn(s, { ...view(0n), at: { x: s.bx, y: s.by, z: s.bz } }, now.P)).toBe(false)
    expect(spriteDrawnIn(s, view(0n), null)).toBe(false)
    expect(spriteDrawnIn(s, { ...view(0n), plane: 1 }, now.P)).toBe(false)
    // Past the zoom that draws travellers.
    expect(spriteDrawnIn(s, view(0n, 6), now.P)).toBe(true)
    expect(spriteDrawnIn(s, view(0n, 7), now.P)).toBe(false)
    expect(trailsFor({ a: { at: 1 } }, view(0n), () => s, () => now.P)).toEqual(['a'])
    expect(trailsFor({ a: { at: 1 } }, view(4096n), () => s, () => now.P)).toEqual([])
  })

  it('its trail is straight lines through its real path, and the head is drawn with the glide not rounded', () => {
    const t = trailFor(9, 3 * HOUR)
    const n = t.trail!.points.length / 3
    const position = new Float32Array(8192), colour = new Float32Array(8192)
    const w = writeTrails([t], { cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], at: { x: s.bx, y: s.by, z: s.bz } }, position, colour)
    expect(w.heads[0]).toMatchObject({ straight: true, first: 0, n, cls: 15 })
    const p = t.trail!.points
    for (let i = 0; i + 1 < n; i++) {
      // The middle of a glide lies on the line between its ends.
      const v = (i * TRAIL_STEPS * 2 + TRAIL_STEPS) * 3
      for (let a = 0; a < 3; a++) expect(position[v + a]).toBeCloseTo((p[i * 3 + a] + p[i * 3 + 3 + a]) / 2 / 65536 - 0.5, 1)
    }
    const mid = t.now.m0 + (t.now.m1 - t.now.m0) / 2
    const a = [...headAt(w.heads[0], mid, [0, 0, 0])], b = [...headAt(w.heads[0], mid + 0.25, [0, 0, 0])]
    expect(a[0]).toBeCloseTo((t.now.A[0] + t.now.B![0]) / 2, 3)
    expect(b).not.toEqual(a)
  })

  it('its light follows it out of reach and back, all of the trail together', () => {
    const t = trailFor(9, 3 * HOUR)
    const f = { cell: 1, axis: [0, 1, 2] as const, dir: [1, 1, 1] as const, at: { x: s.bx, y: s.by, z: s.bz } }
    const position = new Float32Array(8192), colour = new Float32Array(8192)
    const w = writeTrails([t], f, position, colour)
    const whole = colour.slice()
    inkTrail(colour, w.heads[0], 0.5)
    for (let i = 0; i < w.count * 3; i++) expect(colour[i]).toBeCloseTo(whole[i] / 2, 6)
    inkTrail(colour, w.heads[0], 0)
    expect(colour.every((c) => c === 0)).toBe(true)
  })
})

describe('a trail as line segments', () => {
  const frame = (s: { bx: bigint; by: bigint; bz: bigint }) => ({ cell: 1, axis: [0, 1, 2] as const, dir: [1, 1, 1] as const, at: { x: s.bx, y: s.by, z: s.bz } })

  it('a smooth curve through every point in order, then on to the sprite itself; the head is the last vertex', () => {
    const t = trailFor(3, 3 * HOUR)
    const n = t.trail!.points.length / 3
    expect(n).toBeGreaterThan(2)
    const position = new Float32Array(8192), colour = new Float32Array(8192)
    const w = writeTrails([t], frame(t.sprite), position, colour)
    expect(w.count).toBe(n * TRAIL_STEPS * 2)
    expect(w.heads.length).toBe(1)
    expect(w.heads[0].vertex).toBe(w.count - TRAIL_STEPS * 2)
    // Cells at zoom 2^0 from the view's gibson: sprite units over 65,536, less the half cell the scene's cells are centred by.
    const cell = (u: number): number => Math.fround(u / 65536 - 0.5)
    const at = (v: number): number[] => [position[v * 3], position[v * 3 + 1], position[v * 3 + 2]]
    // It passes through each of the path's own points, where one glide's pieces end and the next's begin.
    for (let i = 0; i < n; i++) expect(at(i * TRAIL_STEPS * 2)).toEqual([...t.trail!.points.subarray(i * 3, i * 3 + 3)].map(cell))
    expect(at(w.count - 1)).toEqual(t.now.P.map(cell))
    // Segments share their ends: the line is unbroken.
    for (let v = 1; v + 1 < w.count; v += 2) expect(at(v)).toEqual(at(v + 1))
    // And it bends: a piece inside a glide is off the straight line between that glide's ends.
    let bent = 0
    for (let i = 0; i + 1 < n; i++) {
      const a = at(i * TRAIL_STEPS * 2), b = at((i + 1) * TRAIL_STEPS * 2), m = at(i * TRAIL_STEPS * 2 + TRAIL_STEPS)
      const ab = b.map((x, k) => x - a[k]), am = m.map((x, k) => x - a[k])
      const cross = Math.hypot(ab[1] * am[2] - ab[2] * am[1], ab[2] * am[0] - ab[0] * am[2], ab[0] * am[1] - ab[1] * am[0])
      if (cross > 1e-6) bent++
    }
    expect(bent).toBeGreaterThan(0)
  })

  it('the curve goes through its points, and stays near them: no loop or overshoot past a chord', () => {
    const p = [0, 0, 0, 10, 0, 0, 10, 10, 0, 30, 10, 0]
    const out = [0, 0, 0]
    curvePoint(out, 0, p, 0, p, 3, p, 6, p, 9, 0)
    expect(out.map((x) => Math.round(x * 1e6) / 1e6)).toEqual([10, 0, 0])
    curvePoint(out, 0, p, 0, p, 3, p, 6, p, 9, 1)
    expect(out.map((x) => Math.round(x * 1e6) / 1e6)).toEqual([10, 10, 0])
    for (const u of [0.2, 0.5, 0.8]) {
      curvePoint(out, 0, p, 0, p, 3, p, 6, p, 9, u)
      expect(out[1]).toBeGreaterThan(0)
      expect(out[1]).toBeLessThan(10)
      expect(Math.abs(out[0] - 10)).toBeLessThan(3)
    }
    // An end that repeats its neighbour (the first glide, the last) is still a finite curve between the two.
    curvePoint(out, 0, p, 0, p, 0, p, 3, p, 3, 0.5)
    expect(out[0]).toBeCloseTo(5, 6)
    expect(out.every(Number.isFinite)).toBe(true)
  })

  it('it is lightest at the sprite and falls with age to nothing where it begins', () => {
    const t = trailFor(3, 3 * HOUR)
    const position = new Float32Array(8192), colour = new Float32Array(8192)
    const w = writeTrails([t], frame(t.sprite), position, colour)
    const [r, g, b] = trailColour(t.sprite)
    const top = Math.max(r, g, b)
    const light = (v: number): number => Math.max(colour[v * 3], colour[v * 3 + 1], colour[v * 3 + 2]) / top
    expect(light(w.count - 1)).toBeCloseTo(TRAIL_LIGHT, 5)
    expect(light(0)).toBe(0)
    for (let v = 1; v < w.count; v++) expect(light(v)).toBeGreaterThanOrEqual(light(v - 1))
    // Half way back it is already under a quarter of its light.
    expect(trailLight(0.5)).toBeLessThan(TRAIL_LIGHT / 4)
    expect(trailLight(0)).toBe(0)
    expect(trailLight(1)).toBe(TRAIL_LIGHT)
    expect(TRAIL_LIGHT).toBeLessThanOrEqual(0.3)
  })

  it('a frame moves the last curve only, to wherever the sprite is', () => {
    const t = trailFor(3, 3 * HOUR)
    const position = new Float32Array(8192), colour = new Float32Array(8192)
    const f = frame(t.sprite)
    const w = writeTrails([t], f, position, colour)
    const h = w.heads[0]
    const was = position.slice()
    const P = [t.now.P[0] + 65536 * 3, t.now.P[1] - 65536 * 2, t.now.P[2] + 65536]
    writeHead(position, h, P, f)
    for (let i = 0; i < (h.vertex + 1) * 3; i++) expect(position[i]).toBe(was[i])
    const end = (w.count - 1) * 3
    expect([position[end], position[end + 1], position[end + 2]]).toEqual(P.map((u) => Math.fround(u / 65536 - 0.5)))
    for (let v = h.vertex + 1; v + 1 < w.count; v += 2) expect([position[v * 3], position[v * 3 + 1], position[v * 3 + 2]]).toEqual([position[v * 3 + 3], position[v * 3 + 4], position[v * 3 + 5]])
  })

  it('a pale trail is as quiet to the eye as a blue or a red one', () => {
    const luma = (c: number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    const of = (side: 'pale' | 'blue' | 'red', hardness: number): number => luma(trailColour({ side, hardness, hue: 128 }))
    for (const h of [1, 4, 8]) {
      expect(of('pale', h)).toBeLessThanOrEqual(TRAIL_LUMA + 1e-9)
      expect(of('blue', h)).toBeLessThanOrEqual(TRAIL_LUMA + 1e-9)
      expect(of('red', h)).toBeLessThanOrEqual(TRAIL_LUMA + 1e-9)
    }
    // White at full light would be 1: it is brought down by more than half.
    expect(Math.max(...trailColour({ side: 'pale', hardness: 0, hue: 128 }))).toBeLessThan(0.6)
    // The colour itself is kept: the channels in the same proportion.
    const c = trailColour({ side: 'blue', hardness: 8, hue: 128 })
    expect(c[2]).toBeGreaterThan(c[0])
  })

  it('it goes out as its sprite does toward the end of its reach: all of it near, less far off, nothing at the reach', () => {
    const t = trailFor(3, 3 * HOUR)
    const s = t.sprite
    const lit = (reach: number | null): number => {
      const position = new Float32Array(8192), colour = new Float32Array(8192)
      const w = writeTrails([t], { ...frame(s), ...(reach === null ? {} : { reach: () => reach }) }, position, colour)
      return Math.max(colour[(w.count - 1) * 3], colour[(w.count - 1) * 3 + 1], colour[(w.count - 1) * 3 + 2])
    }
    const full = lit(null)
    const base: [number, number, number] = [0, 0, 0]
    const d = Math.hypot(t.now.P[0] / 65536 - 0.5, t.now.P[1] / 65536 - 0.5, t.now.P[2] / 65536 - 0.5)
    expect(d).toBeGreaterThan(1)
    // Well inside the reach: all of it. At RANGE_FADE_FROM of it and before: still all. Past the reach: none.
    expect(lit(d * 10)).toBeCloseTo(full, 6)
    expect(lit(d / RANGE_FADE_FROM)).toBeCloseTo(full, 6)
    const part = lit(d / 0.8)
    expect(part).toBeGreaterThan(0)
    expect(part).toBeLessThan(full)
    expect(part / full).toBeCloseTo(rangeFade(0.8), 5)
    expect(lit(d)).toBe(0)
    expect(trailFade(s, base, t.now.P, { ...frame(s), reach: () => d / 0.8 })).toBeCloseTo(rangeFade(0.8), 9)
  })

  it('a frame uploads the moving ends alone; the frame after the buffer was written again uploads all of it', () => {
    const t = trailFor(3, 3 * HOUR)
    const position = new Float32Array(8192), colour = new Float32Array(8192)
    const f = frame(t.sprite)
    const w = writeTrails([t, t], f, position, colour)
    const fake = { ranges: [] as Array<[number, number]>, cleared: 0, needsUpdate: false, clearUpdateRanges() { this.ranges = []; this.cleared++ }, addUpdateRange(a: number, n: number) { this.ranges.push([a, n]) } }
    headUploads(fake, w.heads, false)
    expect(fake.needsUpdate).toBe(true)
    expect(fake.ranges.length).toBe(2)
    // Every number writeHead changes for a moved sprite lies inside its head's range.
    const was = position.slice()
    for (const h of w.heads) writeHead(position, h, [t.now.P[0] + 70000, t.now.P[1] - 90000, t.now.P[2] + 50000], f)
    let moved = 0
    for (let i = 0; i < position.length; i++) {
      if (position[i] === was[i]) continue
      moved++
      expect(fake.ranges.some(([a, n]) => i >= a && i < a + n)).toBe(true)
    }
    expect(moved).toBeGreaterThan(0)
    for (const [a, n] of fake.ranges) expect(a + n).toBeLessThanOrEqual(w.count * 3)
    // Written again: no ranges, so the whole buffer goes.
    headUploads(fake, w.heads, true)
    expect(fake.ranges).toEqual([])
    expect(fake.needsUpdate).toBe(true)
  })

  it('a sprite still in the glide it was marked in is one glide, from the mark to itself', () => {
    const t = trailFor(2, 60_000)
    expect(t.trail).toBe(null)
    const position = new Float32Array(64), colour = new Float32Array(64)
    const w = writeTrails([t], frame(t.sprite), position, colour)
    expect(w.count).toBe(TRAIL_STEPS * 2)
    expect(position[0]).toBe(Math.fround(t.from[0] / 65536 - 0.5))
    expect(position[(w.count - 1) * 3]).toBe(Math.fround(t.now.P[0] / 65536 - 0.5))
  })

  it('a view\'s zoom, axes and place set where it lands', () => {
    const t = trailFor(2, 60_000)
    const s = t.sprite
    const position = new Float32Array(64), colour = new Float32Array(64)
    writeTrails([t], { cell: 4, axis: [2, 1, 0], dir: [-1, 1, 1], at: { x: s.bx - 8n, y: s.by, z: s.bz } }, position, colour)
    expect(position[0]).toBe(Math.fround(-((t.from[2] / 65536) / 4 - 0.5)))
    expect(position[2]).toBe(Math.fround((8 + t.from[0] / 65536) / 4 - 0.5))
  })

  it('no more than the most trails are written', () => {
    const t = trailFor(2, 60_000)
    const position = new Float32Array(4096), colour = new Float32Array(4096)
    expect(writeTrails(Array.from({ length: MAX_TRAILS + 4 }, () => t), frame(t.sprite), position, colour).heads.length).toBe(MAX_TRAILS)
  })
})

describe('the head', () => {
  it('is the engine\'s own centre all along the glide, and rests at its end once it is over', () => {
    const s = sprite(3)
    const now = pathNow(s, T0 + HOUR, ctx()) as PathNow
    expect(now.hold).toBe(false)
    for (const f of [0, 0.25, 0.6, 0.999]) {
      const sMs = Math.floor(now.m0 + (now.m1 - now.m0) * f)
      const p = positionAt(s, sMs + LAG_MS, CLOCK, time, hash)!
      expect(p.k).toBe(now.k)
      expect([...headAt(now, sMs, [0, 0, 0])]).toEqual(p.P)
    }
    expect([...headAt(now, now.m1 + 5000, [0, 0, 0])]).toEqual(now.B)
    expect([...headAt({ A: now.A, B: null, m0: now.m0, m1: Infinity }, now.m0 + 99, [0, 0, 0])]).toEqual(now.A)
  })
})
