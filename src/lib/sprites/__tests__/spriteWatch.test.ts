/**
 * spriteWatch.test.ts - WATCH's rules (lib/sprites/watch.ts): the record one identity keeps on a device, and a watched
 * sprite's path from its mark to now, measured against the engine's own positions for the DECK-0011 vectors' sprites
 * and blocks (970,400 to 970,619).
 */
import { describe, expect, it, vi } from 'vitest'

// Living sprites are rarer than a test can look for by the hundred: these made-up ids are taken as such.
const made = vi.hoisted(() => new Set<string>())
vi.mock('../id', async (orig) => { const real = await orig() as typeof import('../id'); return { ...real, knownSprite: (id: string) => (made.has(id) ? ({ id } as never) : real.knownSprite(id)) } })

import { spriteOfId } from '../id'
import { MtpBook, positionAt, targetAt } from '../motion'
import {
  MAX_WATCHED, NO_SPRITES, TRAIL_TURNS, gibsonsOf, roomToWatch, watchedLiving, isMissing, measure, mergeRecords, newMark, pathNow, readSprites, trailOf, turnFrom, withMark, withSeen, withWatch,
  withoutWatch, writeSprites, type PathCtx, type PathNow, type WatchMark,
} from '../watch'
import { hash, MOVERS, spriteVectors as V, time } from './spritesFixture'

const CLOCK = 970600
/** The vectors' first wall time (its sprites follow block 970,520 then), and a while later. */
const T0 = V.sprites[0].positions[0].t_ms as number
const HOUR = 3_600_000
const ctx = (over: Partial<PathCtx> = {}): PathCtx => ({ clock: CLOCK, time, hash, mtp: new MtpBook(over.time ?? time), ...over })
const idOf = (i: number): string => MOVERS[i].id
const nowOf = (id: string, t: number, c = ctx()): PathNow => pathNow(spriteOfId(id)!, t, c) as PathNow
const markAt = (id: string, t: number): WatchMark => { const n = nowOf(id, t); return newMark(t, { block: n.k, units: n.P }) }

/** The path's length by walking it: the engine's own centre every few seconds, summed. */
function walked(id: string, from: number, to: number, stepMs = 5000): number {
  const s = spriteOfId(id)!
  const mtp = new MtpBook(time)
  let sum = 0
  let last = positionAt(s, from, CLOCK, time, hash, undefined, mtp)!.P
  for (let t = from; t < to; ) {
    t = Math.min(to, t + stepMs)
    const p = positionAt(s, t, CLOCK, time, hash, undefined, mtp)!.P
    sum += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2])
    last = p
  }
  return sum
}

describe('the record', () => {
  const A = idOf(0), B = idOf(2)
  const mark: WatchMark = { at: T0, block: 970520, from: [1, 2, 3], upTo: -1, sum: 0 }

  it('reads back what it wrote, and nothing from anything else', () => {
    const r = withSeen(withWatch(NO_SPRITES, A, mark), [B], 1_800_000_000)
    expect(readSprites(writeSprites(r))).toEqual(r)
    expect(readSprites(null)).toBe(NO_SPRITES)
    expect(readSprites('not json')).toBe(NO_SPRITES)
    expect(readSprites('[]')).toEqual(NO_SPRITES)
    expect(readSprites(JSON.stringify({ watched: { nope: mark, [A]: { at: 'x' } }, seen: { [B]: -4, bad: 5 } }))).toEqual(NO_SPRITES)
  })

  it('a mark stored without its place is read as one still to settle, its sum dropped', () => {
    const raw = JSON.stringify({ watched: { [A]: { at: T0, block: 970520, from: null, upTo: 970530, sum: 99 } } })
    expect(readSprites(raw).watched[A]).toEqual({ at: T0, block: -1, from: null, upTo: -1, sum: 0 })
  })

  it('WATCH adds a mark and marks the sprite seen; a second WATCH keeps the first mark', () => {
    const r = withWatch(NO_SPRITES, A, mark)
    expect(r.watched[A]).toEqual(mark)
    expect(r.seen[A]).toBe(Math.floor(T0 / 1000))
    expect(withWatch(r, A, { ...mark, at: T0 + 5 })).toBe(r)
  })

  it('taking a watch off leaves the sprite seen, and leaves the others', () => {
    const r = withWatch(withWatch(NO_SPRITES, A, mark), B, mark)
    const off = withoutWatch(r, A)
    expect(Object.keys(off.watched)).toEqual([B])
    expect(off.seen[A]).toBeDefined()
    expect(withoutWatch(off, A)).toBe(off)
  })

  it(`no more than ${MAX_WATCHED} are watched at once`, () => {
    let r = NO_SPRITES
    const ids = Array.from({ length: MAX_WATCHED + 1 }, (_, i) => `${(i * 8).toString(16).padStart(64, '0')}:3`)
    for (const id of ids) made.add(id)
    for (const id of ids) r = withWatch(r, id, mark)
    expect(Object.keys(r.watched).length).toBe(MAX_WATCHED)
  })

  it('seen keeps the first time, and nothing seen is ever dropped: a hundred hours of flying is some 220 KB', () => {
    const r = withSeen(NO_SPRITES, [A], 1_766_361_600)
    expect(withSeen(r, [A], 1_766_361_700)).toBe(r)
    // One on a phone's screen every 2.3 minutes at ship speed 40 (measured, #1380).
    const n = Math.round((100 * 60) / 2.3)
    const ids = Array.from({ length: n }, (_, i) => `${((i + 1) * 128).toString(16).padStart(64, '0')}:15.5`)
    const full = withSeen(r, ids, 1_766_361_601)
    const text = writeSprites(full)
    expect(Object.keys(readSprites(text).seen).length).toBe(n + 1)
    expect(readSprites(text).seen[A]).toBe(1_766_361_600)
    expect(text.length).toBeGreaterThan(200_000)
    expect(text.length).toBeLessThan(230_000)
  })

  it('two copies of a record are one: seen in either at the earlier time, watched in either by the earlier mark', () => {
    const C = idOf(3)
    const a = withSeen(withWatch(NO_SPRITES, A, mark), [B], 500)
    const b = withWatch(withSeen(withSeen(NO_SPRITES, [B], 400), [C], 600), C, { ...mark, at: 700_000 })
    const m = mergeRecords(a, b)
    expect(m.seen).toMatchObject({ [B]: 400, [C]: 600, [A]: a.seen[A] })
    expect(Object.keys(m.watched).sort()).toEqual([A, C].sort())
    expect(mergeRecords(m, b)).toBe(m)
    expect(mergeRecords(a, NO_SPRITES)).toBe(a)
    // The same mark summed further is the one kept, whichever copy has it.
    const further = withMark(a, A, { ...mark, upTo: 970540, sum: 5 })
    expect(mergeRecords(a, further).watched[A].upTo).toBe(970540)
    expect(mergeRecords(further, a)).toBe(further)
    expect(mergeRecords(withWatch(NO_SPRITES, A, { ...mark, at: T0 + 9 }), a).watched[A].at).toBe(T0)
    // More than can be watched at once: all are kept.
    const many = (from: number) => ({ seen: {}, watched: Object.fromEntries(Array.from({ length: MAX_WATCHED }, (_, i) => [`${((from + i) * 8).toString(16).padStart(64, '0')}:3`, mark])) })
    expect(Object.keys(mergeRecords(many(1), many(500)).watched).length).toBe(2 * MAX_WATCHED)
  })

  it('a watch taken off is not brought back by another copy, unless it was watched again there', () => {
    const off = withoutWatch(withWatch(NO_SPRITES, A, mark), A)
    expect(readSprites(writeSprites(off))).toEqual(off)
    expect(mergeRecords(off, withWatch(NO_SPRITES, A, mark)).watched[A]).toBeUndefined()
    expect(mergeRecords(off, withWatch(NO_SPRITES, A, { ...mark, at: T0 + 1 })).watched[A]).toBeDefined()
    // The same whichever copy comes first: taken off in the other one, it goes here too.
    const there = mergeRecords(withWatch(NO_SPRITES, A, mark), off)
    expect(there.watched[A]).toBeUndefined()
    expect(there.off).toEqual(off.off)
    expect(mergeRecords(there, off)).toBe(there)
    // Watched again with the clock set back meanwhile: a new watch all the same.
    const again = withWatch(off, A, { ...mark, at: T0 - 60_000 })
    expect(mergeRecords(off, again).watched[A]).toEqual(again.watched[A])
    expect(mergeRecords(again, off).watched[A]).toEqual(again.watched[A])
  })

  it('those that are gone are kept whatever the limits, and count toward neither (DECK-0011 §4.3)', () => {
    // An old record: 24 watched of the first draft's classes, all gone.
    const old = Array.from({ length: MAX_WATCHED }, (_, i) => `${(i + 1).toString(16).padStart(24, '0')}${'0'.repeat(40)}:${5 + (i % 11)}`)
    const watched = Object.fromEntries(old.map((id, i) => [id, { ...mark, at: 1000 + i, upTo: 970530, sum: 65536 * i }]))
    let r = readSprites(JSON.stringify({ v: 1, watched, seen: Object.fromEntries(old.map((id) => [id, 5])) }))
    expect(Object.keys(r.watched).length).toBe(MAX_WATCHED)
    expect(watchedLiving(r.watched)).toBe(0)
    const more = Array.from({ length: MAX_WATCHED + 1 }, (_, i) => `${((i + 9000) * 8).toString(16).padStart(64, '0')}:3`)
    for (const id of more) made.add(id)
    for (const id of more) { expect(roomToWatch(r)).toBe(id !== more[MAX_WATCHED]); r = withWatch(r, id, { ...mark, at: 9000 }) }
    expect(Object.keys(r.watched).length).toBe(2 * MAX_WATCHED)
    // Read back, more living ones than the limit: none goes, and no more can be watched.
    const over = { ...r.watched, [more[MAX_WATCHED]]: { ...mark, at: 9999 } }
    const back = readSprites(JSON.stringify({ watched: over, seen: r.seen }))
    for (const id of old) expect(back.watched[id]).toEqual(watched[id])
    expect(watchedLiving(back.watched)).toBe(MAX_WATCHED + 1)
    expect(roomToWatch(back)).toBe(false)
    for (const id of old) expect(back.seen[id]).toBe(5)
    // Taken off by the player, it goes.
    expect(withoutWatch(back, old[0]).watched[old[0]]).toBeUndefined()
  })

  it('a traveller\'s id survives a write and a read; a lane or a class there never was does not', () => {
    const t = V.travellers[3].id as string
    const r = withWatch(NO_SPRITES, t, mark)
    expect(readSprites(writeSprites(readSprites(writeSprites(r))))).toEqual(r)
    const base = t.slice(0, 64)
    expect(readSprites(JSON.stringify({ watched: { [`${base}:13.8`]: mark, [`${base}:9.1`]: mark, [`${base}:16`]: mark }, seen: {} }))).toEqual(NO_SPRITES)
  })

  it('a mark is replaced only for a sprite still watched', () => {
    const r = withWatch(NO_SPRITES, A, mark)
    expect(withMark(r, A, { ...mark, upTo: 970525, sum: 7 }).watched[A].sum).toBe(7)
    expect(withMark(r, B, mark)).toBe(r)
  })
})

describe('a watched sprite\'s path', () => {
  it('a turn is a block whose median time past is below the next one\'s; none at the clock', () => {
    const c = ctx()
    const s = { kind: 'resident' } as const
    const v = turnFrom(s, 970520, c) as number
    expect(v).toBeGreaterThanOrEqual(970520)
    expect(c.mtp.get(v + 1)).not.toBe(c.mtp.get(v))
    for (let h = 970520; h < v; h++) expect(c.mtp.get(h)).toBe(c.mtp.get(v))
    expect(turnFrom(s, CLOCK, c)).toBe(null)
    // A traveller's are told by the steady clock.
    const t = turnFrom({ kind: 'traveller' }, 970520, c) as number
    expect(c.mtp.beats.ms(t + 1)).toBeGreaterThan(c.mtp.beats.ms(t)!)
  })

  it('where it is now is the engine\'s own centre', () => {
    for (const v of MOVERS as typeof V.sprites) {
      for (const p of v.positions) {
        const n = nowOf(v.id, p.t_ms)
        expect(n.P).toEqual(p.P)
        expect([n.k, n.hold]).toEqual([p.k, p.hold])
      }
    }
  })

  for (const i of [0, 2, 3, 4, 7, 9]) {
    it(`class ${MOVERS[i].class}: the distance is the length of the path the engine walks it along`, () => {
      const id = idOf(i)
      const s = spriteOfId(id)!
      const mark = markAt(id, T0)
      for (const later of [90_000, HOUR, 5 * HOUR]) {
        const m = measure(s, mark, nowOf(id, T0 + later), ctx())
        expect(m.missing).toBe(-1)
        const walk = walked(id, T0, T0 + later)
        // The walk cuts each corner a little (a sample every 5 s) and steps in whole sprite units, so it differs by a hair.
        expect(Math.abs(m.units! - walk)).toBeLessThan(Math.max(64, m.units! * 0.002))
        expect(m.units!).toBeGreaterThan(0)
      }
    })
  }

  it('in the glide it was marked in, it is the straight line from the mark, and nothing is summed', () => {
    const id = idOf(2)
    const s = spriteOfId(id)!
    const mark = markAt(id, T0)
    const now = nowOf(id, T0 + 60_000)
    expect(now.k).toBe(mark.block)
    const m = measure(s, mark, now, ctx())
    expect(m.mark).toBe(mark)
    expect(m.units).toBe(Math.hypot(now.P[0] - mark.from![0], now.P[1] - mark.from![1], now.P[2] - mark.from![2]))
    expect(measure(s, mark, nowOf(id, T0), ctx()).units).toBe(0)
  })

  it('a mark keeps how far it was summed: a few turns at a time ends at the same length, and then adds only what is new', () => {
    const id = idOf(3)
    const s = spriteOfId(id)!
    const now = nowOf(id, T0 + 5 * HOUR)
    const whole = measure(s, markAt(id, T0), now, ctx())
    expect(whole.mark.upTo).toBe(now.kLo - 1)
    let mark = markAt(id, T0)
    let got: number | null = null
    let calls = 0
    while (got === null && calls < 100) {
      const m = measure(s, mark, now, ctx(), 2)
      expect(m.mark.upTo).toBeGreaterThanOrEqual(mark.upTo)
      mark = m.mark
      got = m.units
      calls++
    }
    expect(calls).toBeGreaterThan(2)
    expect(got).toBeCloseTo(whole.units!, 6)
    expect(mark).toEqual(whole.mark)
    // Summed: the same answer again reads no target but the last turn's.
    let read = 0
    const counting = ctx({ target: (sp, h, x) => { read++; return targetAt(sp, h, x) } })
    expect(measure(s, mark, now, counting).units).toBeCloseTo(whole.units!, 6)
    expect(read).toBe(1)
  })

  it('a mark made before its headers were here is settled to where the sprite was then', () => {
    const id = idOf(4)
    const s = spriteOfId(id)!
    const m = measure(s, newMark(T0, null), nowOf(id, T0 + HOUR), ctx())
    const known = measure(s, markAt(id, T0), nowOf(id, T0 + HOUR), ctx())
    expect(m.mark.from).toEqual(markAt(id, T0).from)
    expect(m.mark.block).toBe(markAt(id, T0).block)
    expect(m.units).toBe(known.units)
  })

  it('a header or hash it lacks is named and nothing is said; what was summed before it is kept', () => {
    const id = idOf(1)
    const s = spriteOfId(id)!
    const now = nowOf(id, T0 + 5 * HOUR)
    const gap = 970535
    const m = measure(s, markAt(id, T0), now, ctx({ hash: (h) => (h === gap ? undefined : hash(h)) }))
    expect(m.units).toBe(null)
    expect(m.missing).toBe(gap)
    expect(m.mark.upTo).toBeLessThan(gap)
    expect(m.mark.upTo).toBeGreaterThan(970520)
    const lateTime = (h: number): number | undefined => (h === 970400 ? undefined : time(h))
    const unsettled = measure(s, newMark(T0, null), now, ctx({ time: lateTime, clock: CLOCK }))
    expect(unsettled.units === null || unsettled.missing === -1).toBe(true)
  })

  it('a clock below what a mark was summed to says nothing', () => {
    const id = idOf(2)
    const s = spriteOfId(id)!
    const far = measure(s, markAt(id, T0), nowOf(id, T0 + 5 * HOUR), ctx()).mark
    const m = measure(s, far, nowOf(id, T0 + HOUR), ctx())
    expect(m.units).toBe(null)
    expect(m.mark).toBe(far)
  })

  it('the trail is its path\'s points: the mark, then each turn\'s target, to the start of the glide it is in', () => {
    const id = idOf(3)
    const s = spriteOfId(id)!
    const mark = markAt(id, T0)
    const now = nowOf(id, T0 + 3 * HOUR)
    const t = trailOf(s, mark, now, ctx())
    if (!t || isMissing(t)) throw new Error('no trail')
    expect(t.whole).toBe(true)
    expect(t.last).toBe(now.kLo - 1)
    expect([...t.points.subarray(0, 3)]).toEqual(mark.from)
    expect([...t.points.subarray(t.points.length - 3)]).toEqual(now.A)
    // Its length, with the glide in progress, is the distance measured.
    let sum = 0
    for (let i = 3; i < t.points.length; i += 3) sum += Math.hypot(t.points[i] - t.points[i - 3], t.points[i + 1] - t.points[i - 2], t.points[i + 2] - t.points[i - 1])
    sum += Math.hypot(now.P[0] - now.A[0], now.P[1] - now.A[1], now.P[2] - now.A[2])
    expect(sum).toBeCloseTo(measure(s, mark, now, ctx()).units!, 6)
    // Every point is inside the sprite's own region: it never leaves it.
    for (const u of t.points) { expect(u).toBeGreaterThanOrEqual(0); expect(u).toBeLessThan(2 ** (s.n + 16)) }
  })

  it('a long trail is its newest turns only, and says it does not reach the mark', () => {
    const id = idOf(3)
    const s = spriteOfId(id)!
    const mark = markAt(id, T0)
    const now = nowOf(id, T0 + 5 * HOUR)
    const whole = trailOf(s, mark, now, ctx()) as { points: Float64Array; whole: boolean }
    const cut = trailOf(s, mark, now, ctx(), 4) as { points: Float64Array; whole: boolean; last: number }
    expect(cut.whole).toBe(false)
    expect(cut.points.length).toBe(4 * 3)
    expect([...cut.points]).toEqual([...whole.points.subarray(whole.points.length - 12)])
    expect(whole.points.length / 3).toBeLessThanOrEqual(TRAIL_TURNS + 1)
  })

  it('no turn passed since the mark: no trail, the line from the mark is all there is', () => {
    const id = idOf(0)
    expect(trailOf(spriteOfId(id)!, markAt(id, T0), nowOf(id, T0 + 60_000), ctx())).toBe(null)
  })

  it('gibsons are sprite units over 65,536, to the whole gibson', () => {
    expect(gibsonsOf(0)).toBe(0)
    expect(gibsonsOf(65536 * 12.4)).toBe(12)
    expect(gibsonsOf(65536 * 12.5)).toBe(13)
  })
})
