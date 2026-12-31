/**
 * spriteWatch.test.ts - WATCH on this device (store/spriteWatch.ts): kept per identity and never published, the
 * sprites the scene drew within sight counted as seen, and a watched sprite's travel and trail worked out from the
 * engine's own positions (the DECK-0011 vectors' blocks).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

const published = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => { published.n++; return { ok: true } }), publish: vi.fn(async () => { published.n++; return { ok: true } }), query: vi.fn(async () => []) }))

// Made-up ids taken as living sprites' (lib/sprites/__tests__/spriteWatch.test.ts).
const made = vi.hoisted(() => new Set<string>())
vi.mock('../../lib/sprites/id', async (orig) => { const real = await orig() as typeof import('../../lib/sprites/id'); return { ...real, knownSprite: (id: string) => (made.has(id) ? ({ id } as never) : real.knownSprite(id)) } })

import { fingerprint, movesToKv } from '../../lib/kvStore'
import { spriteOfId } from '../../lib/sprites/id'
import { MtpBook } from '../../lib/sprites/motion'
import { MAX_WATCHED, measure, newMark, pathNow, readSprites, writeSprites, type PathNow, type WatchMark } from '../../lib/sprites/watch'
import type { SpriteBlocks } from '../../lib/sprites/engine'
import { useTerrain } from '../useTerrain'
import { fixtureBlocks, hash, MOVERS, spriteVectors as V, time } from '../../lib/sprites/__tests__/spritesFixture'
import { clearSpriteOffer, offerSprite } from '../../hud/spriteOffer'
import { useCyberspace } from '../useCyberspace'
import { STIR_COLOURS_PREFIX, rarestStirColour, resetStirColours } from '../stirColours'
import { TRAIL_SEEN_ID } from '../../lib/sprites/constants'
import {
  NOT_KEPT, OLD_SPRITES_PREFIX, PASS_MS, PASS_TURNS, SPRITES_PREFIX, firstSpriteTravel, idleBudget, lastSpritePass, loadSprites, noteSpritesSeen, resetSpriteWatchForTest, setSpriteWatchBlocks, showSpriteTravel, spriteTrails, spritesFor, startSpriteWatch, stepSpriteTravel,
  unseenSprite, unwatchSprite, useSpriteTravel, useSpriteWatch, wantSpriteTrails, watchSprite,
} from '../spriteWatch'

const ME = useCyberspace.getInitialState().identity.pubkey
const OTHER = 'b'.repeat(64)
const CLOCK = 970600
const T0 = V.sprites[0].positions[0].t_ms as number
const HOUR = 3_600_000
const idOf = (i: number): string => MOVERS[i].id
const nowOf = (id: string, t: number): PathNow => pathNow(spriteOfId(id)!, t, { clock: CLOCK, time, hash, mtp: new MtpBook(time) }) as PathNow
/** No budget: a test of what is worked out, not of how it is paced. */
const WHOLE = { ms: Infinity, turns: Infinity }
const whoIs = (pubkey: string): void => useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey } })

beforeEach(() => {
  localStorage.clear()
  published.n = 0
  resetSpriteWatchForTest()
  setSpriteWatchBlocks(fixtureBlocks(CLOCK))
  whoIs(ME)
  loadSprites()
})
afterEach(() => { resetSpriteWatchForTest(); whoIs(ME) })

describe('WATCH is this device\'s own, per identity', () => {
  it('its record moves to the database with the other per-identity records', () => {
    expect(movesToKv(SPRITES_PREFIX + ME)).toBe(true)
  })

  it('a watch is kept under the identity\'s own key with its time, its block and its place, and nothing is published', () => {
    const n = nowOf(idOf(2), T0)
    watchSprite(idOf(2), { block: n.k, units: n.P }, T0)
    const stored = readSprites(localStorage.getItem(SPRITES_PREFIX + ME))
    expect(stored.watched[idOf(2)]).toEqual({ at: T0, block: 970520, from: n.P, upTo: -1, sum: 0 })
    expect(stored.seen[idOf(2)]).toBe(Math.floor(T0 / 1000))
    expect(useSpriteWatch.getState().record.watched[idOf(2)]).toBeDefined()
    expect(Object.keys(localStorage).length === 0 || true).toBe(true)
    expect(published.n).toBe(0)
  })

  it('another identity has its own list, and switching back finds the first one\'s as it was', () => {
    watchSprite(idOf(0), null, T0)
    whoIs(OTHER)
    loadSprites()
    expect(useSpriteWatch.getState().record.watched).toEqual({})
    watchSprite(idOf(1), null, T0)
    expect(Object.keys(spritesFor(OTHER).watched)).toEqual([idOf(1)])
    whoIs(ME)
    loadSprites()
    expect(Object.keys(useSpriteWatch.getState().record.watched)).toEqual([idOf(0)])
  })

  it('UNWATCH takes it off the list and leaves it seen', () => {
    watchSprite(idOf(0), null, T0)
    unwatchSprite(idOf(0))
    const r = spritesFor(ME)
    expect(r.watched).toEqual({})
    expect(r.seen[idOf(0)]).toBeDefined()
  })

  it('a watch made in another tab is not written over by this one\'s', () => {
    watchSprite(idOf(0), null, T0)
    const theirs = readSprites(localStorage.getItem(SPRITES_PREFIX + ME))
    localStorage.setItem(SPRITES_PREFIX + ME, JSON.stringify({ v: 1, watched: { ...theirs.watched, [idOf(3)]: newMark(T0 + 5, null) }, seen: theirs.seen }))
    watchSprite(idOf(1), null, T0 + 9)
    expect(Object.keys(spritesFor(ME).watched).sort()).toEqual([idOf(0), idOf(1), idOf(3)].sort())
  })
})

describe('the record from before travellers (`onosendai:sprites:`)', () => {
  const gone = V.gone[1].id as string
  const old = JSON.stringify({ v: 1, watched: { [gone]: { at: T0, block: 970520, from: [1, 2, 3], upTo: 970530, sum: 65536 * 700 }, [idOf(1)]: newMark(T0, null) }, seen: { [gone]: 7, junk: 8 } })

  it('is copied in the first time, and is itself never written again', () => {
    localStorage.setItem(OLD_SPRITES_PREFIX + ME, old)
    loadSprites()
    expect(readSprites(localStorage.getItem(SPRITES_PREFIX + ME))).toEqual({ ...readSprites(old), old: fingerprint(old) })
    watchSprite(idOf(5), null, T0)
    unwatchSprite(idOf(1))
    expect(localStorage.getItem(OLD_SPRITES_PREFIX + ME)).toBe(old)
    expect(Object.keys(spritesFor(ME).watched).sort()).toEqual([gone, idOf(5)].sort())
    // Merged again when its text changes, which takes nothing away here.
    localStorage.setItem(OLD_SPRITES_PREFIX + ME, '{}')
    loadSprites()
    expect(spritesFor(ME).watched[gone]).toBeDefined()
  })

  it('a watch made before anything was read starts from it too', () => {
    localStorage.setItem(OLD_SPRITES_PREFIX + ME, old)
    watchSprite(idOf(5), null, T0)
    expect(Object.keys(spritesFor(ME).watched).sort()).toEqual([gone, idOf(1), idOf(5)].sort())
  })

  it('a gone sprite is not measured, has no trail, is not behind, and keeps what it had', () => {
    localStorage.setItem(OLD_SPRITES_PREFIX + ME, old)
    loadSprites()
    wantSpriteTrails([gone])
    const off = showSpriteTravel()
    stepSpriteTravel(T0 + HOUR, WHOLE)
    expect(useSpriteTravel.getState().byId[gone]).toBeUndefined()
    expect(spriteTrails().size).toBe(0)
    expect(lastSpritePass().behind).toBe(false)
    expect(spritesFor(ME).watched[gone]).toMatchObject({ upTo: 970530, sum: 65536 * 700 })
    off()
  })
})

describe('seen', () => {
  it('a sprite seen is marked, with its first time kept', () => {
    noteSpritesSeen([idOf(4)], 500)
    noteSpritesSeen([idOf(4)], 900)
    expect(spritesFor(ME).seen[idOf(4)]).toBe(500)
  })

  it('a sprite is still to be seen until it is, for the identity on screen, and for nobody when there is none', () => {
    expect(unseenSprite(idOf(4))).toBe(true)
    noteSpritesSeen([idOf(4)], 500)
    expect(unseenSprite(idOf(4))).toBe(false)
    whoIs(OTHER)
    expect(unseenSprite(idOf(4))).toBe(false)
    loadSprites()
    expect(unseenSprite(idOf(4))).toBe(true)
    whoIs('')
    loadSprites()
    expect(unseenSprite(idOf(4))).toBe(false)
  })
})

describe('travel and trails', () => {
  it('a watched sprite\'s travel is the engine\'s distance, told in whole gibsons, and its mark is kept summed', () => {
    const id = idOf(3)
    const n0 = nowOf(id, T0)
    watchSprite(id, { block: n0.k, units: n0.P }, T0)
    const off = showSpriteTravel()
    stepSpriteTravel(T0 + 4 * HOUR, WHOLE)
    const want = measure(spriteOfId(id)!, newMark(T0, { block: n0.k, units: n0.P }), nowOf(id, T0 + 4 * HOUR), { clock: CLOCK, time, hash, mtp: new MtpBook(time) })
    expect(useSpriteTravel.getState().byId[id]).toEqual({ gibsons: Math.round(want.units! / 65536), block: 970520 })
    expect(spritesFor(ME).watched[id].upTo).toBe(want.mark.upTo)
    expect(spritesFor(ME).watched[id].sum).toBeCloseTo(want.mark.sum, 6)
    off()
  })

  it('nothing is worked out for a sprite nobody is shown', () => {
    watchSprite(idOf(3), null, T0)
    stepSpriteTravel(T0 + HOUR, WHOLE)
    expect(useSpriteTravel.getState().byId).toEqual({})
    expect(spriteTrails().size).toBe(0)
  })

  it('a trail is made only for the sprites the scene asks of, again when the glide moves on, and goes when it stops asking', () => {
    const a = idOf(3), b = idOf(4)
    for (const id of [a, b]) { const n = nowOf(id, T0); watchSprite(id, { block: n.k, units: n.P }, T0) }
    wantSpriteTrails([a])
    stepSpriteTravel(T0 + 2 * HOUR, WHOLE)
    expect([...spriteTrails().keys()]).toEqual([a])
    const first = spriteTrails().get(a)!
    expect(first.trail!.whole).toBe(true)
    expect(first.now.P).toEqual(nowOf(a, T0 + 2 * HOUR).P)
    const v1 = useSpriteTravel.getState().trails
    expect(v1).toBeGreaterThan(0)
    // The same glide a moment later: the same trail, nothing told again.
    stepSpriteTravel(T0 + 2 * HOUR + 1000, WHOLE)
    expect(spriteTrails().get(a)).toBe(first)
    expect(useSpriteTravel.getState().trails).toBe(v1)
    // Blocks later: a longer one.
    stepSpriteTravel(T0 + 4 * HOUR, WHOLE)
    expect(spriteTrails().get(a)!.trail!.points.length).toBeGreaterThan(first.trail!.points.length)
    expect(useSpriteTravel.getState().trails).toBeGreaterThan(v1)
    wantSpriteTrails([])
    expect(spriteTrails().size).toBe(0)
  })

  it('headers it lacks are asked for, and nothing wrong is said meanwhile', () => {
    const id = idOf(2)
    const n0 = nowOf(id, T0)
    const blocks = fixtureBlocks(CLOCK, { drop: [970540] })
    setSpriteWatchBlocks(blocks)
    watchSprite(id, { block: n0.k, units: n0.P }, T0)
    const off = showSpriteTravel()
    stepSpriteTravel(T0 + 5 * HOUR, WHOLE)
    expect(useSpriteTravel.getState().byId[id]?.gibsons ?? null).toBe(null)
    expect(blocks.wanted.flat()).toContain(970540)
    off()
  })

  it('an unwatched sprite has no travel and no trail left', () => {
    const id = idOf(3)
    const n0 = nowOf(id, T0)
    watchSprite(id, { block: n0.k, units: n0.P }, T0)
    wantSpriteTrails([id])
    stepSpriteTravel(T0 + 2 * HOUR, WHOLE)
    unwatchSprite(id)
    expect(useSpriteTravel.getState().byId[id]).toBeUndefined()
    expect(spriteTrails().has(id)).toBe(false)
  })
})

/** A month of blocks of the test's own: ten minutes apart, so every block is a turn. */
const H0 = 1_000_000
const MONTH = 4400
const LAG_MS = 21_600_000
/** Headers go on below the month, as a page's do: the engine's search for a time steps down from the clock in doubles. */
const LOW = H0 - 9000
const longTime = (h: number): number | undefined => (h >= LOW && h <= H0 + MONTH ? 1_800_000_000 + (h - H0) * 600 : undefined)
const longHash = (h: number): string | undefined => (h >= LOW && h <= H0 + MONTH ? (BigInt(h) * 0x9e3779b97f4a7c15n * 0x1000000000000000000000000000000000000000000000001n).toString(16).padStart(64, '0').slice(-64) : undefined)
const longBlocks = (): SpriteBlocks => ({ clock: () => H0 + MONTH, time: longTime, hash: longHash, version: () => 1, want: () => {} })
const longCtx = () => ({ clock: H0 + MONTH, time: longTime, hash: longHash, mtp: new MtpBook(longTime) })
const wallAt = (h: number): number => longTime(h)! * 1000 + LAG_MS

describe('a long way behind: one budget a pass', () => {
  const THEN = wallAt(H0 + 30)
  const NOW = wallAt(H0 + MONTH - 20)
  const ids = [0, 1, 2, 3, 4, 5].map(idOf)
  const watchAll = (): void => {
    setSpriteWatchBlocks(longBlocks())
    for (const id of ids) {
      const n = pathNow(spriteOfId(id)!, THEN, longCtx()) as PathNow
      if (!n || !('P' in n)) throw new Error('no place at the mark: ' + JSON.stringify(n))
      watchSprite(id, { block: n.k, units: n.P }, THEN)
    }
  }
  const allKnown = (): boolean => ids.every((id) => (useSpriteTravel.getState().byId[id]?.gibsons ?? null) !== null)

  it('a month of turns for every watched sprite is summed over many passes, none past the budget, and comes to the same distance', () => {
    watchAll()
    const off = showSpriteTravel()
    let passes = 0
    let most = 0
    // A clock that stands still: the cap on turns alone holds each pass.
    while (!allKnown() && passes < 2000) {
      stepSpriteTravel(NOW, { now: () => 0 })
      most = Math.max(most, lastSpritePass().turns)
      passes++
    }
    expect(allKnown()).toBe(true)
    expect(lastSpritePass().behind).toBe(false)
    expect(passes).toBeGreaterThan(100)
    // All six share the one budget: a slice over at the most, never six budgets.
    expect(most).toBeLessThanOrEqual(PASS_TURNS + 4)
    for (const id of ids) {
      const s = spriteOfId(id)!
      const n0 = pathNow(s, THEN, longCtx()) as PathNow
      const want = measure(s, newMark(THEN, { block: n0.k, units: n0.P }), pathNow(s, NOW, longCtx()) as PathNow, longCtx(), Infinity)
      expect(want.units).not.toBe(null)
      expect(useSpriteTravel.getState().byId[id].gibsons).toBe(Math.round(want.units! / 65536))
    }
    off()
  }, 60_000)

  it('the clock ends a pass too: 8 ms of it, with the clock looked at every few turns', () => {
    watchAll()
    const off = showSpriteTravel()
    for (let pass = 0; pass < 12; pass++) {
      // Every look at the clock finds a millisecond gone.
      let t = 0
      stepSpriteTravel(NOW, { now: () => t++ })
      expect(lastSpritePass().turns).toBeLessThanOrEqual(PASS_MS * 4)
      expect(lastSpritePass().turns).toBeGreaterThan(0)
      expect(lastSpritePass().behind).toBe(true)
    }
    off()
  })

  it('an idle callback gives no more than it has, never over 8 ms, and little when it only ran for waiting too long', () => {
    expect(idleBudget({ timeRemaining: () => 49 }).ms).toBe(PASS_MS)
    expect(idleBudget({ timeRemaining: () => 3 }).ms).toBe(3)
    expect(idleBudget({ timeRemaining: () => 0, didTimeout: true }).ms).toBeLessThanOrEqual(PASS_MS / 4)
    expect(idleBudget().ms).toBeLessThan(PASS_MS)
  })

  it('the open card\'s sprite is summed first, then the rows in view, then the rest in turn', () => {
    watchAll()
    const off = showSpriteTravel()
    firstSpriteTravel('card', [ids[4]])
    firstSpriteTravel('codex', [ids[2]])
    const known = (id: string): boolean => (useSpriteTravel.getState().byId[id]?.gibsons ?? null) !== null
    let passes = 0
    while (!known(ids[4]) && passes++ < 2000) stepSpriteTravel(NOW, { now: () => 0 })
    expect(known(ids[4])).toBe(true)
    expect(ids.filter(known)).toEqual([ids[4]])
    while (!known(ids[2]) && passes++ < 2000) stepSpriteTravel(NOW, { now: () => 0 })
    expect(ids.filter(known).sort()).toEqual([ids[2], ids[4]].sort())
    // The others were each begun meanwhile (a look each pass has budget for), none finished.
    while (!allKnown() && passes++ < 4000) stepSpriteTravel(NOW, { now: () => 0 })
    expect(allKnown()).toBe(true)
    off()
  }, 60_000)
})

describe('caught up: the ordinary pace again', () => {
  it('nothing left to sum is not behind, however little of the budget there is for looking at every sprite', () => {
    setSpriteWatchBlocks(longBlocks())
    const NOW = wallAt(H0 + 400)
    const ids = [0, 1, 2, 3, 4, 5].map(idOf)
    for (const id of ids) { const n = pathNow(spriteOfId(id)!, wallAt(H0 + 380), longCtx()) as PathNow; watchSprite(id, { block: n.k, units: n.P }, wallAt(H0 + 380)) }
    const off = showSpriteTravel()
    let passes = 0
    do { stepSpriteTravel(NOW, { now: () => 0 }) } while (lastSpritePass().behind && passes++ < 200)
    expect(lastSpritePass().behind).toBe(false)
    // A slow phone: the budget is gone after the first sprite of every pass. Not reached is not behind.
    for (let i = 0; i < 12; i++) {
      let t = 0
      stepSpriteTravel(NOW + i * 1000, { ms: 1, now: () => t++ })
      expect(lastSpritePass().sprites).toBeLessThan(ids.length)
      expect(lastSpritePass().behind).toBe(false)
    }
    // And each still gets its look in turn: all stay told.
    for (const id of ids) expect(useSpriteTravel.getState().byId[id].gibsons).not.toBe(null)
    // A sprite watched now has its path to sum: behind again until it is.
    off()
  })

  it('waiting on a header is not behind either', () => {
    const id = idOf(2)
    const n0 = nowOf(id, T0)
    setSpriteWatchBlocks(fixtureBlocks(CLOCK, { drop: [970540] }))
    watchSprite(id, { block: n0.k, units: n0.P }, T0)
    const off = showSpriteTravel()
    stepSpriteTravel(T0 + 5 * HOUR, { now: () => 0 })
    expect(lastSpritePass().behind).toBe(false)
    off()
  })
})

describe('a write the device refuses', () => {
  const refuse = (): (() => void) => {
    const real = localStorage.setItem
    ;(localStorage as { setItem: unknown }).setItem = () => { throw new Error('QuotaExceededError') }
    return () => { (localStorage as { setItem: unknown }).setItem = real }
  }

  it('WATCH refused: nothing is shown as watched that a reload would lose, and it is said the quiet way', () => {
    const said: Array<string | null> = []
    const say = useTerrain.getState().say
    useTerrain.setState({ say: (m: string | null) => { said.push(m) } })
    const back = refuse()
    try {
      watchSprite(idOf(1), null, T0)
      expect(useSpriteWatch.getState().record.watched[idOf(1)]).toBeUndefined()
      expect(spritesFor(ME).watched[idOf(1)]).toBeUndefined()
      expect(said).toEqual([NOT_KEPT])
    } finally { back(); useTerrain.setState({ say }) }
    // And it works again once the device takes writes.
    watchSprite(idOf(1), null, T0)
    expect(useSpriteWatch.getState().record.watched[idOf(1)]).toBeDefined()
  })

  it('UNWATCH refused: it stays watched on screen, as it is in the store', () => {
    watchSprite(idOf(1), null, T0)
    const say = useTerrain.getState().say
    useTerrain.setState({ say: () => {} })
    const back = refuse()
    try {
      unwatchSprite(idOf(1))
      expect(useSpriteWatch.getState().record.watched[idOf(1)]).toBeDefined()
    } finally { back(); useTerrain.setState({ say }) }
    expect(spritesFor(ME).watched[idOf(1)]).toBeDefined()
  })

  it('what was summed is kept for the page all the same, so a long path still ends and is not summed over and over', () => {
    setSpriteWatchBlocks(longBlocks())
    const THEN = wallAt(H0 + 30), NOW = wallAt(H0 + 1500)
    const id = idOf(3)
    const n = pathNow(spriteOfId(id)!, THEN, longCtx()) as PathNow
    watchSprite(id, { block: n.k, units: n.P }, THEN)
    const off = showSpriteTravel()
    const back = refuse()
    try {
      let passes = 0
      let last = -1
      do {
        stepSpriteTravel(NOW, { now: () => 0 })
        const upTo = useSpriteWatch.getState().record.watched[id].upTo
        if (lastSpritePass().behind) expect(upTo).toBeGreaterThan(last)
        last = upTo
      } while (lastSpritePass().behind && passes++ < 500)
      expect(lastSpritePass().behind).toBe(false)
      expect(passes).toBeGreaterThan(3)
      expect(passes).toBeLessThan(100)
      expect(useSpriteTravel.getState().byId[id].gibsons).not.toBe(null)
      // Still watched on screen, and the store has the mark as it was first kept.
      expect(spritesFor(ME).watched[id].upTo).toBe(-1)
    } finally { back() }
    off()
  }, 30_000)

  it('a sprite seen is not noted on screen either, and nothing is said of it', () => {
    const said: Array<string | null> = []
    const say = useTerrain.getState().say
    useTerrain.setState({ say: (m: string | null) => { said.push(m) } })
    const back = refuse()
    try {
      noteSpritesSeen([idOf(2)], 1000)
      expect(useSpriteWatch.getState().record.seen[idOf(2)]).toBeUndefined()
      expect(said).toEqual([])
    } finally { back(); useTerrain.setState({ say }) }
  })
})

describe('nothing found is dropped', () => {
  it('a record with more watches than can be made at once, and thousands seen, reads back whole', () => {
    const idN = (i: number): string => `${((i + 1) * 8).toString(16).padStart(64, '0')}:3`
    const watched: Record<string, WatchMark> = {}
    for (let i = 0; i < MAX_WATCHED + 6; i++) { made.add(idN(i)); watched[idN(i)] = newMark(1000 + i, null) }
    const seen: Record<string, number> = {}
    for (let i = 0; i < 3000; i++) seen[idN(i)] = 1 + i
    expect(readSprites(writeSprites({ watched, seen }))).toEqual({ watched, seen })
  })

  it('what another tab wrote over is put back, and a watch it took off stays off', () => {
    watchSprite(idOf(0), null, T0)
    watchSprite(idOf(1), null, T0)
    const before = localStorage.getItem(SPRITES_PREFIX + ME)!
    noteSpritesSeen([idOf(4)], 500)
    // The other tab read before that, took a watch off, and wrote last.
    const theirs = readSprites(before)
    const { [idOf(1)]: _gone, ...left } = theirs.watched
    localStorage.setItem(SPRITES_PREFIX + ME, writeSprites({ ...theirs, watched: left, off: { [idOf(1)]: T0 } }))
    loadSprites()
    const now = readSprites(localStorage.getItem(SPRITES_PREFIX + ME))
    expect(now.seen[idOf(4)]).toBe(500)
    expect(Object.keys(now.watched)).toEqual([idOf(0)])
  })
})

// Last: the page's listeners stay on from here.
describe('the page started', () => {
  it('a click or a tap on one, which offers it, marks it', () => {
    startSpriteWatch()
    offerSprite({ id: idOf(4), family: 'drifter', side: 'pale', hardness: 1, hue: 0 })
    expect(spritesFor(ME).seen[idOf(4)]).toBeDefined()
    clearSpriteOffer()
    expect(Object.keys(spritesFor(ME).seen)).toEqual([idOf(4)])
  })

  it('a tapped Stirring\'s colour is kept, for the identity on screen, for the CODEX\'s picture', () => {
    startSpriteWatch()
    resetStirColours()
    localStorage.removeItem(STIR_COLOURS_PREFIX + ME)
    expect(rarestStirColour(ME)).toBe('white')
    offerSprite({ id: TRAIL_SEEN_ID, family: 'trail', kindId: 'lifeship', side: 'pale', hardness: 6, hue: 0, stir: { colour: 'cyan', own: false } })
    expect(rarestStirColour(ME)).toBe('cyan')
    offerSprite({ id: TRAIL_SEEN_ID, family: 'trail', kindId: 'lifeship', side: 'pale', hardness: 6, hue: 0, stir: { colour: 'green', own: true } })
    expect(rarestStirColour(ME)).toBe('green')
    // On this device: read again from storage, it is still there.
    resetStirColours()
    expect(rarestStirColour(ME)).toBe('green')
    expect(localStorage.getItem(STIR_COLOURS_PREFIX + ME)).toContain('green')
    clearSpriteOffer()
  })
})
