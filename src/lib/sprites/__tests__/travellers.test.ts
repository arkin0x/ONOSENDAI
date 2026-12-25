/**
 * travellers.test.ts - DECK-0011's travellers: every vector of theirs (decks/sprites-vectors.json: constants, currents,
 * beats, travellers, outside, search, hold), and what the vectors do not hold: that the engine lists exactly those a
 * search of every home cell finds, that nobody steps when a block turns, and that the worker is asked ahead and seldom.
 */

import { bytesToHex } from '@noble/hashes/utils.js'
import { describe, expect, it, vi } from 'vitest'
import * as C from '../constants'
import { currentIndex, offsetOf, seasonOf } from '../currents'
import { SpriteEngine, type SpriteView } from '../engine'
import { ease } from '../fixed'
import { goneSprite, isGone } from '../gone'
import { parseSpriteId, spriteOfId } from '../id'
import { handleSprites, handleTravellers, SpritesCache, type TravellersRequest } from '../job'
import { clockOf, findGlide, MtpBook, positionAt, spriteTimeMs } from '../motion'
import { cellCount, homeCells, travellersNear } from '../near'
import { offsetsAt, sightCheck, spritesInSight } from '../sight'
import { LEAVE_MS, LOOK_AHEAD_MS, LOOK_ROOM } from '../travellerEngine'
import { travellerOf, type Traveller } from '../traveller'
import { fixtureBlocks, hash, MTP_FLOOR, spriteVectors as V, time } from './spritesFixture'

const CLOCK = 970600
const dec = new TextDecoder()
const big = (v: string[]): { x: bigint; y: bigint; z: bigint } => ({ x: BigInt(v[0]), y: BigInt(v[1]), z: BigInt(v[2]) })
const book = new MtpBook(time)
const posOf = (t: Traveller, tMs: number, clock = CLOCK) => positionAt(t, tMs, clock, time, hash, undefined, book, MTP_FLOOR)!
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('DECK-0011 vectors: travellers', () => {
  it('constants', () => {
    const c = V.constants
    expect(dec.decode(C.TRAVELLER_DOMAIN)).toBe(c.TRAVELLER_DOMAIN)
    expect(dec.decode(C.CURRENT_DOMAIN)).toBe(c.CURRENT_DOMAIN)
    expect([C.T_CLASS_MIN, C.T_CLASS_MAX, C.LANES, C.HOME_BITS, C.BEAT, C.T_ODDS_SHIFT, C.T_SIGHT]).toEqual([c.T_CLASS_MIN, c.T_CLASS_MAX, c.LANES, c.HOME_BITS, c.BEAT, c.T_ODDS_SHIFT, c.T_SIGHT])
    expect(C.T_HABITAT).toEqual(c.T_HABITAT)
  })

  it('all 48 currents: digest, season, and O at two blocks, to the unit', () => {
    expect(V.currents.length).toBe(48)
    V.currents.forEach((c: { class: number; lane: number; digest: string; amp: number[]; phase: number[]; freq: number[]; O: Record<string, number[]> }, i: number) => {
      expect(currentIndex(c.class, c.lane)).toBe(i)
      const s = seasonOf(c.class, c.lane)
      expect([bytesToHex(s.digest), s.amp, s.phase, s.freq]).toEqual([c.digest, c.amp, c.phase, c.freq])
      for (const [h, O] of Object.entries(c.O)) expect(offsetOf(c.class, c.lane, Number(h), hash(Number(h))!)).toEqual(O)
    })
  })

  it('the steady clock, to the millisecond, with no ties in the vectors\' blocks', () => {
    for (const [h, b] of Object.entries(V.beats)) expect(book.beats.ms(Number(h))).toBe(b)
    const ties: number[] = []
    for (let h = MTP_FLOOR + 13; h <= 970619; h++) if (book.beats.ms(h) === book.beats.ms(h - 1)) ties.push(h)
    expect(ties).toEqual(V.beat_ties)
  })

  for (const v of V.travellers) {
    it(`${v.class}.${v.lane}: digest, roll, ground, home, and its place at four wall times`, () => {
      const b = big(v.base)
      const t = travellerOf(v.class, v.lane, b.x, b.y, b.z, v.plane)!
      expect([t.id, bytesToHex(t.digest), t.roll, t.threshold, t.habitatK, t.hardness, t.side]).toEqual([v.id, v.digest, v.roll, v.threshold, v.habitat_K, v.hardness, v.side])
      expect([t.lights, t.reachQ, t.size, t.hue, t.lineage, t.home]).toEqual([v.lights, v.reach_q, v.size, v.hue, v.lineage, v.home])
      expect(spriteOfId(v.id)).toEqual(t)
      for (const p of v.positions) {
        const got = posOf(t, p.t_ms)
        expect([got.k, got.kLo, got.hold, got.f16, got.e16, got.P]).toEqual([p.k, p.k_lo, p.hold, p.f16, p.e16, p.P])
        const O = offsetsAt(p.t_ms, CLOCK, hash, book, MTP_FLOOR)!
        const i = currentIndex(v.class, v.lane) * 3
        expect([O[i], O[i + 1], O[i + 2]]).toEqual(p.O)
      }
      for (const c of v.sightings) {
        const got = sightCheck(t, v.positions[1].P, big(c.action_C), c.plane)
        expect(got.inSight).toBe(c.in_sight)
        if (c.delta_units) expect(got.delta).toEqual(c.delta_units)
      }
    })
  }

  it('one carried below 0 on an axis: placed, outside, and shown to nobody', async () => {
    const o = V.outside
    const t = spriteOfId(o.id) as Traveller
    expect(posOf(t, o.t_ms).P).toEqual(o.P)
    expect(Number(t.bz) + o.P[2] / 65536).toBeLessThan(0)
    // The engine, asked for a view out there, where no view ever is: listed, and never shown.
    const engine = new SpriteEngine(fixtureBlocks(CLOCK))
    const at = { x: t.bx + BigInt(Math.floor(o.P[0] / 65536)), y: t.by + BigInt(Math.floor(o.P[1] / 65536)), z: t.bz + BigInt(Math.floor(o.P[2] / 65536)) }
    engine.setView({ at, plane: 0, width: 19, travellers: 193 })
    engine.frame(o.t_ms)
    await tick()
    const f = engine.frame(o.t_ms)
    const i = f.sprites.findIndex((s) => s.id === o.id)
    expect(i).toBeGreaterThanOrEqual(0)
    expect(f.show[i]).toBe(0)
  })

  it('the search: exactly the cells the reference checks, and exactly the one within sight', () => {
    const s = V.search
    const at = big(s.at)
    const offsets = offsetsAt(s.t_ms, CLOCK, hash, book, MTP_FLOOR)!
    let cells = 0
    for (let i = 0; i < 48; i++) cells += cellCount(homeCells(at, C.T_SIGHT, offsets, offsets, i * 3))
    expect(cells).toBe(s.cells_checked)
    const seen = travellersNear(at, s.plane, C.T_SIGHT, offsets).filter((t) => sightCheck(t, posOf(t, s.t_ms).P, at, s.plane).inSight)
    expect(seen.map((t) => t.id)).toEqual(s.found)
    // And a visitor of that season (visitor.ts, §3.9), which the vectors, of travellers only, do not hold.
    const inSight = spritesInSight(at, s.plane, s.t_ms, CLOCK, time, hash, undefined, MTP_FLOOR)!.map((x) => x.sprite)
    expect(inSight.filter((x) => x.kind !== 'traveller' || x.visit === undefined).map((x) => x.id)).toEqual(s.found)
    expect(inSight.filter((x) => x.kind === 'traveller' && x.visit !== undefined).map((x) => x.id)).toEqual(['000000000000000002a09249249249249249249249249249249249e6f4c00000:v481.1'])
    // The worker's own way to the same cells, for one moment.
    const answer = handleTravellers({ type: 'travellers', id: 1, plane: s.plane, at, reach: C.T_SIGHT, points: 1, offsets }, new SpritesCache()).answer
    expect([answer.cells, answer.rolled]).toEqual([s.cells_checked, s.cells_checked])
    expect(answer.travellers.map((t) => t.id)).toEqual(expect.arrayContaining(s.found))
  })

  it('the hold: a reader whose clock is too low rests it at the last glide\'s end', () => {
    const h = V.traveller_hold_example
    const got = posOf(spriteOfId(h.sprite) as Traveller, h.t_ms, h.clock)
    expect([got.k, got.kLo, got.hold, got.f16, got.e16, got.P]).toEqual([h.k, h.k_lo, true, 0, 0, h.P])
  })

  it('two ids of the first draft name nobody now, and are gone, not nothing', () => {
    for (const g of V.gone) {
      expect(spriteOfId(g.id)).toBeNull()
      expect(isGone(g.id)).toBe(true)
      expect(goneSprite(g.id)!.kind).toBe('gone')
    }
    expect(parseSpriteId(V.gone[1].id)).toBeNull()
    expect(isGone(V.sprites[0].id)).toBe(false)
    expect(isGone('nonsense')).toBe(false)
  })
})

// ---- the engine --------------------------------------------------------------------------

const t0 = V.travellers[0] as { id: string; base: string[]; positions: { t_ms: number; P: number[] }[] }
/** A place in the first traveller's way, about 100 gibsons off it. */
const PLACE = big(V.search.at)
const view = (over: Partial<SpriteView> = {}): SpriteView => ({ at: PLACE, plane: 0, width: 19, travellers: 193, ...over })
const T = t0.positions[1].t_ms
/** The wall times at which the currents' glide toward block k begins and ends. */
const startOf = (k: number): number => book.beats.ms(k)! + 1000 * C.LAG

/** An engine with the worker's job inline and counted, and no residents asked. */
function counted(clock = CLOCK, look?: (req: Omit<TravellersRequest, 'id' | 'type'>) => void) {
  const cache = new SpritesCache()
  const blocks = fixtureBlocks(clock)
  const computeT = vi.fn((req: Omit<TravellersRequest, 'id' | 'type'>) => { look?.(req); return Promise.resolve(handleTravellers({ ...req, type: 'travellers', id: 1 }, cache).answer) })
  const compute = vi.fn((req) => Promise.resolve(handleSprites({ ...req, type: 'sprites', id: 1 }, cache).answer))
  return { engine: new SpriteEngine(blocks, compute, () => 0, computeT), blocks, computeT, cache }
}

/** Every traveller within r of `at` at a moment, by rolling every home cell the search names and placing each. */
function plain(at: { x: bigint; y: bigint; z: bigint }, r: number, tMs: number): string[] {
  const near = travellersNear(at, 0, r, offsetsAt(tMs, CLOCK, hash, book, MTP_FLOOR)!)
  return near.filter((t) => {
    const P = posOf(t, tMs).P
    return [at.x - t.bx, at.y - t.by, at.z - t.bz].every((d, a) => Math.abs(Number(d) - P[a] / 65536) <= r)
  }).map((t) => t.id).sort()
}

describe('the engine: who is about', () => {
  it('lists everyone a plain search finds, at every moment of a glide and over a block\'s turn, asked for before they are near', async () => {
    const { engine } = counted()
    // Wide, so that there are some: about six of them in 500 gibsons each way.
    const R = 500
    engine.setView(view({ travellers: R }))
    const from = startOf(970521) - 40_000
    let met = 0
    const all = new Set<string>()
    for (let t = from; t < from + 80_000; t += 500) {
      const f = engine.frame(t)
      if (t > from && (t - from) % 8000 === 0) {
        const listed = new Set(f.sprites.map((s) => s.id))
        for (const id of plain(PLACE, R, t)) { expect(listed.has(id)).toBe(true); met++; all.add(id) }
        // Each exactly where the one-step computation has it.
        for (let i = 0; i < f.count; i++) if (f.sprites[i].kind === 'traveller') expect([...f.units.subarray(i * 3, i * 3 + 3)]).toEqual(posOf(f.sprites[i] as Traveller, t).P)
      }
      await tick()
    }
    expect(met).toBeGreaterThan(20)
    expect(all.size).toBeGreaterThan(3)
  }, 120_000)

  it('and for a ship at 40 gibsons a second, the answers a tenth of a second late', async () => {
    const cache = new SpritesCache()
    const due: Array<{ at: number; go: () => void }> = []
    let now = 0
    const computeT = (req: Omit<TravellersRequest, 'id' | 'type'>) => new Promise<ReturnType<typeof handleTravellers>['answer']>((resolve) => {
      const answer = handleTravellers({ ...req, type: 'travellers', id: 1 }, cache).answer
      due.push({ at: now + 100, go: () => resolve(answer) })
    })
    const engine = new SpriteEngine(fixtureBlocks(CLOCK), (req) => Promise.resolve(handleSprites({ ...req, type: 'sprites', id: 1 }, cache).answer), () => 0, computeT)
    const R = 500
    const from = startOf(970520) + 200_000
    let met = 0
    for (let ms = 0; ms < 40_000; ms += 100) {
      now = ms
      const at = { ...PLACE, x: PLACE.x + BigInt(Math.floor(ms * 0.04)) }
      engine.setView(view({ at, travellers: R }))
      const f = engine.frame(from + ms)
      if (ms > 1000 && ms % 2000 === 0) {
        const listed = new Set(f.sprites.map((s) => s.id))
        for (const id of plain(at, R, from + ms)) { expect(listed.has(id)).toBe(true); met++ }
      }
      while (due.length > 0 && due[0].at <= ms) due.shift()!.go()
      await tick()
    }
    expect(met).toBeGreaterThan(10)
  }, 120_000)

  it('standing still the worker is asked once in half the look ahead, and between rolls only what the currents bring', async () => {
    const { engine, computeT } = counted()
    engine.setView(view())
    const t = startOf(970520) + 200_000
    engine.frame(t)
    await tick()
    expect(computeT).toHaveBeenCalledTimes(1)
    for (let ms = 0; ms < LOOK_AHEAD_MS / 2; ms += 16) engine.frame(t + ms)
    expect(computeT).toHaveBeenCalledTimes(1)
    engine.frame(t + LOOK_AHEAD_MS / 2)
    await tick()
    expect(computeT).toHaveBeenCalledTimes(2)
    // A step about, within the room: nothing.
    engine.setView(view({ at: { ...PLACE, x: PLACE.x + BigInt(LOOK_ROOM / 2) } }))
    engine.frame(t + LOOK_AHEAD_MS / 2 + 16)
    expect(computeT).toHaveBeenCalledTimes(2)
    engine.setView(view({ at: { ...PLACE, x: PLACE.x + BigInt(LOOK_ROOM / 2 + 1) } }))
    engine.frame(t + LOOK_AHEAD_MS / 2 + 32)
    await tick()
    expect(computeT).toHaveBeenCalledTimes(3)
    // A long rest is asked for once: nothing moves.
    const h = V.traveller_hold_example
    const rest = counted(h.clock)
    rest.engine.setView(view())
    for (let ms = 0; ms < 60_000; ms += 1000) { rest.engine.frame(h.t_ms + ms); await tick() }
    expect(rest.computeT).toHaveBeenCalledTimes(1)
  })

  it('none is looked for without a reach, and none of the old plane\'s is left on another', async () => {
    const { engine, computeT } = counted()
    engine.setView(view({ travellers: undefined }))
    engine.frame(T)
    await tick()
    expect(computeT).not.toHaveBeenCalled()
    engine.setView(view())
    engine.frame(T)
    await tick()
    expect(engine.frame(T).sprites.map((s) => s.id)).toContain(t0.id)
    engine.setView(view({ plane: 1 }))
    expect(engine.frame(T).sprites.some((s) => s.plane === 0)).toBe(false)
  })

  it('a worker that fails, or throws, is asked again by a later frame', async () => {
    let mode = 0
    const cache = new SpritesCache()
    const computeT = vi.fn((req: Omit<TravellersRequest, 'id' | 'type'>) => {
      if (mode === 0) return Promise.resolve(null)
      if (mode === 1) throw new Error('no worker')
      return Promise.resolve(handleTravellers({ ...req, type: 'travellers', id: 1 }, cache).answer)
    })
    const engine = new SpriteEngine(fixtureBlocks(CLOCK), () => Promise.resolve(null), () => 0, computeT)
    engine.setView(view())
    for (mode = 0; mode < 3; mode++) { expect(() => engine.frame(T)).not.toThrow(); await tick() }
    expect(computeT).toHaveBeenCalledTimes(3)
    expect(engine.frame(T).sprites.map((s) => s.id)).toContain(t0.id)
  })
})

describe('the engine: nobody jumps', () => {
  const slotOf = (f: { sprites: { id: string }[] }, id: string): number => f.sprites.findIndex((s) => s.id === id)

  it('a new block moves nobody: the drawn place runs on through the turn, and stays within a step of the exact one', async () => {
    const { engine, blocks } = counted()
    engine.setView(view({ travellers: 500 }))
    const turn = startOf(970521)
    engine.frame(turn - 2000)
    await tick()
    let last: { id: string; p: number[] }[] = []
    let checked = 0
    for (let ms = -2000; ms <= 2000; ms += 16) {
      // The reader's own clock rises in the middle of it.
      if (ms === 0) blocks.setClock(CLOCK + 1)
      const f = engine.frame(turn + ms + 0.4)
      const now = f.sprites.map((s, i) => ({ id: s.id, p: [...f.drawn.subarray(i * 3, i * 3 + 3)] })).filter((_, i) => f.cls[i] >= 10)
      for (const n of now) {
        const w = last.find((x) => x.id === n.id)
        if (!w) continue
        checked++
        // A glide begins and ends at rest: under a twentieth of a gibson in a frame here.
        for (let a = 0; a < 3; a++) expect(Math.abs(n.p[a] - w.p[a])).toBeLessThan(65536 / 20)
      }
      for (let i = 0; i < f.count; i++) if (f.cls[i] >= 10) for (let a = 0; a < 3; a++) expect(Math.abs(f.drawn[i * 3 + a] - f.units[i * 3 + a])).toBeLessThan(65536)
      last = now
      await tick()
    }
    expect(checked).toBeGreaterThan(200)
  }, 60_000)

  it('it is drawn with the fraction whole: its speed is even where the exact steps are not', async () => {
    const fast = V.travellers[5]
    const { engine } = counted()
    const mid = (startOf(970520) + startOf(970521)) / 2
    const P = posOf(spriteOfId(fast.id) as Traveller, Math.floor(mid)).P
    const b = big(fast.base)
    engine.setView(view({ at: { x: b.x + BigInt(Math.floor(P[0] / 65536)), y: b.y + BigInt(Math.floor(P[1] / 65536)), z: b.z + BigInt(Math.floor(P[2] / 65536)) } }))
    engine.frame(mid)
    await tick()
    const steps: number[] = [], exact: number[] = []
    let was: number[] | null = null
    for (let i = 0; i < 60; i++) {
      const f = engine.frame(mid + i * 4)
      const s = slotOf(f, fast.id) * 3 + 1
      if (was) { steps.push(f.drawn[s] - was[0]); exact.push(f.units[s] - was[1]) }
      was = [f.drawn[s], f.units[s]]
    }
    const spread = (v: number[]): number => Math.max(...v) - Math.min(...v)
    expect(spread(steps)).toBeLessThan(Math.abs(steps[0]) * 0.02)
    expect(spread(exact)).toBeGreaterThan(Math.abs(steps[0]) * 0.5)
  })

  it('after a rest it goes out where it was and comes in where it is, and is never slid or shown jumping', async () => {
    const h = V.traveller_hold_example
    const { engine, blocks, computeT } = counted(h.clock)
    const P = h.P as number[]
    const b = big(t0.base)
    const at = { x: b.x + BigInt(Math.floor(P[0] / 65536)), y: b.y + BigInt(Math.floor(P[1] / 65536)), z: b.z + BigInt(Math.floor(P[2] / 65536)) }
    engine.setView(view({ at }))
    // Late in the glide the reader cannot see the end of.
    const t = startOf(h.k) + Math.floor((startOf(h.k + 1) - startOf(h.k)) * 0.7)
    engine.frame(t)
    await tick()
    let f = engine.frame(t)
    let i = slotOf(f, h.sprite)
    expect([...f.units.subarray(i * 3, i * 3 + 3)]).toEqual(P)
    expect(f.show[i]).toBe(1)
    blocks.setClock(h.clock + 5)
    for (let ms = 16; ms < LEAVE_MS; ms += 100) {
      f = engine.frame(t + ms)
      i = slotOf(f, h.sprite)
      // Where it was, going out.
      expect([...f.units.subarray(i * 3, i * 3 + 3)]).toEqual(P)
      expect(f.show[i]).toBe(0)
    }
    const asked = computeT.mock.calls.length
    f = engine.frame(t + LEAVE_MS + 20)
    i = slotOf(f, h.sprite)
    expect([...f.units.subarray(i * 3, i * 3 + 3)]).toEqual(posOf(spriteOfId(h.sprite) as Traveller, t + LEAVE_MS + 20, h.clock + 5).P)
    expect(f.show[i]).toBe(1)
    // And who is about is looked for along the new way.
    expect(computeT.mock.calls.length).toBe(asked + 1)
  })

  it('a header still on its way does not take away those already moving', async () => {
    const drop = new Set<number>()
    const base = fixtureBlocks(CLOCK)
    const blocks = { ...base, time: (n: number) => (drop.has(n) ? undefined : time(n)) }
    const cache = new SpritesCache()
    const engine = new SpriteEngine(blocks, (req) => Promise.resolve(handleSprites({ ...req, type: 'sprites', id: 1 }, cache).answer), () => 0, (req) => Promise.resolve(handleTravellers({ ...req, type: 'travellers', id: 1 }, cache).answer))
    engine.setView(view())
    engine.frame(T)
    await tick()
    expect(slotOf(engine.frame(T), t0.id)).toBeGreaterThanOrEqual(0)
    drop.add(CLOCK + 1)
    base.setClock(CLOCK + 1)
    const f = engine.frame(T + 1000)
    const i = slotOf(f, t0.id)
    expect([...f.units.subarray(i * 3, i * 3 + 3)]).toEqual(posOf(spriteOfId(t0.id) as Traveller, T + 1000).P)
    expect(blocks.wanted.flat()).toContain(CLOCK + 1)
  })
})

describe('the glide a resident and a traveller are in', () => {
  it('each on its own clock, over the same headers', () => {
    const s = spriteTimeMs(T)
    const r = findGlide(s, CLOCK, clockOf({ kind: 'resident' }, book), MTP_FLOOR)
    const t = findGlide(s, CLOCK, clockOf({ kind: 'traveller' }, book), MTP_FLOOR + C.BEAT - 1)
    expect(r.state === 'glide' && t.state === 'glide' && r.k < t.k).toBe(true)
    expect(ease(65535)).toBe(65535)
  })
})
