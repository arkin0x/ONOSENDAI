/**
 * spriteTrails.test.ts - a watched sprite's trail in the scene (scene/SpriteTrails.tsx): which watched sprites a view
 * draws trails of, how a trail becomes line segments in the view's cells, and where its head is as the glide runs.
 */
import { describe, expect, it } from 'vitest'
import { spriteOfId } from '../../lib/sprites/id'
import { MtpBook, positionAt } from '../../lib/sprites/motion'
import { viewWidth } from '../../lib/sprites/near'
import { newMark, pathNow, trailOf, type PathNow, type Trail } from '../../lib/sprites/watch'
import { hash, spriteVectors as V, time } from '../../lib/sprites/__tests__/spritesFixture'
import type { SpriteTrail } from '../../store/spriteWatch'
import { MAX_TRAILS, TRAIL_FAINT, TRAIL_LIGHT, headAt, trailColour, trailInView, trailLight, trailsFor, writeTrails } from '../SpriteTrails'

const CLOCK = 970600
const T0 = V.sprites[0].positions[0].t_ms as number
const HOUR = 3_600_000
const LAG_MS = 21_600_000
const ctx = () => ({ clock: CLOCK, time, hash, mtp: new MtpBook(time) })
const sprite = (i: number) => spriteOfId(V.sprites[i].id)!

function trailFor(i: number, later: number): SpriteTrail {
  const s = sprite(i)
  const n0 = pathNow(s, T0, ctx()) as PathNow
  const mark = newMark(T0, { block: n0.k, units: n0.P })
  const now = pathNow(s, T0 + later, ctx()) as PathNow
  return { sprite: s, trail: trailOf(s, mark, now, ctx()) as Trail | null, from: mark.from!, now }
}

describe('which watched sprites a view draws trails of', () => {
  const s = sprite(2) // class 5
  const mid = { x: s.bx + 16n, y: s.by + 16n, z: s.bz + 16n }

  it('one whose home meets the view, in its plane, at a zoom that draws its class', () => {
    expect(trailInView(s, { at: mid, plane: s.plane, width: viewWidth(0) })).toBe(true)
    expect(trailInView(s, { at: mid, plane: s.plane === 0 ? 1 : 0, width: viewWidth(0) })).toBe(false)
    // Zoom 2^3: 19 cells of 8 are 152 gibsons, more than four times its 32.
    expect(trailInView(s, { at: mid, plane: s.plane, width: viewWidth(3) })).toBe(false)
    // Half the view's width away from its home's edge, and a gibson past that.
    const r = BigInt(Math.ceil(viewWidth(0) / 2))
    expect(trailInView(s, { at: { ...mid, x: s.bx - r }, plane: s.plane, width: viewWidth(0) })).toBe(true)
    expect(trailInView(s, { at: { ...mid, x: s.bx - r - 1n }, plane: s.plane, width: viewWidth(0) })).toBe(false)
    expect(trailInView(s, { at: { ...mid, x: s.bx + 32n + r }, plane: s.plane, width: viewWidth(0) })).toBe(false)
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

describe('a trail as line segments', () => {
  const frame = (s: { bx: bigint; by: bigint; bz: bigint }) => ({ cell: 1, axis: [0, 1, 2] as const, dir: [1, 1, 1] as const, at: { x: s.bx, y: s.by, z: s.bz } })

  it('each point joined to the next, then the last turn to the sprite itself; the head is the last vertex', () => {
    const t = trailFor(3, 3 * HOUR)
    const n = t.trail!.points.length / 3
    const position = new Float32Array(4096), colour = new Float32Array(4096)
    const w = writeTrails([t], frame(t.sprite), position, colour)
    expect(w.count).toBe(n * 2)
    expect(w.heads.length).toBe(1)
    expect(w.heads[0].vertex).toBe(w.count - 1)
    // Cells at zoom 2^0 from the view's gibson: sprite units over 65,536, less the half cell the scene's cells are centred by.
    const cell = (u: number): number => Math.fround(u / 65536 - 0.5)
    expect([position[0], position[1], position[2]]).toEqual([...t.trail!.points.subarray(0, 3)].map(cell))
    expect([position[3], position[4], position[5]]).toEqual([...t.trail!.points.subarray(3, 6)].map(cell))
    const h = w.heads[0].vertex * 3
    expect([position[h], position[h + 1], position[h + 2]]).toEqual(t.now.P.map(cell))
    // Segments share their ends: the line is unbroken.
    for (let v = 1; v + 1 < w.count; v += 2) expect([position[v * 3], position[v * 3 + 1], position[v * 3 + 2]]).toEqual([position[v * 3 + 3], position[v * 3 + 4], position[v * 3 + 5]])
  })

  it('it is lightest at the sprite and faint, never dark, where the watch began', () => {
    const t = trailFor(3, 3 * HOUR)
    const position = new Float32Array(4096), colour = new Float32Array(4096)
    const w = writeTrails([t], frame(t.sprite), position, colour)
    const [r, g, b] = trailColour(t.sprite)
    const top = Math.max(r, g, b)
    const light = (v: number): number => Math.max(colour[v * 3], colour[v * 3 + 1], colour[v * 3 + 2]) / top
    expect(light(w.count - 1)).toBeCloseTo(TRAIL_LIGHT, 5)
    expect(light(0)).toBeCloseTo(TRAIL_LIGHT * TRAIL_FAINT, 5)
    for (let v = 2; v < w.count; v += 2) expect(light(v)).toBeGreaterThanOrEqual(light(v - 2))
    expect(trailLight(0, 10, false)).toBe(0)
    expect(trailLight(10, 10, false)).toBe(TRAIL_LIGHT)
  })

  it('a sprite still in the glide it was marked in is one line, from the mark to itself', () => {
    const t = trailFor(2, 60_000)
    expect(t.trail).toBe(null)
    const position = new Float32Array(64), colour = new Float32Array(64)
    const w = writeTrails([t], frame(t.sprite), position, colour)
    expect(w.count).toBe(2)
    expect(position[0]).toBe(Math.fround(t.from[0] / 65536 - 0.5))
    expect(position[3]).toBe(Math.fround(t.now.P[0] / 65536 - 0.5))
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
    const s = sprite(4)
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
