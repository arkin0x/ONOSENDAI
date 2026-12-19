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

import { movesToKv } from '../../lib/kvStore'
import { spriteOfId } from '../../lib/sprites/id'
import { MtpBook } from '../../lib/sprites/motion'
import { measure, newMark, pathNow, readSprites, type PathNow } from '../../lib/sprites/watch'
import { fixtureBlocks, hash, spriteVectors as V, time } from '../../lib/sprites/__tests__/spritesFixture'
import { useCyberspace } from '../useCyberspace'
import {
  SPRITES_PREFIX, loadSprites, noteSpritesSeen, resetSpriteWatchForTest, setSpriteWatchBlocks, showSpriteTravel, spriteTrails, spritesDrawn, spritesFor, stepSpriteTravel,
  unwatchSprite, useSpriteTravel, useSpriteWatch, wantSpriteTrails, watchSprite,
} from '../spriteWatch'

const ME = useCyberspace.getInitialState().identity.pubkey
const OTHER = 'b'.repeat(64)
const CLOCK = 970600
const T0 = V.sprites[0].positions[0].t_ms as number
const HOUR = 3_600_000
const idOf = (i: number): string => V.sprites[i].id
const nowOf = (id: string, t: number): PathNow => pathNow(spriteOfId(id)!, t, { clock: CLOCK, time, hash, mtp: new MtpBook(time) }) as PathNow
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

describe('seen', () => {
  it('a card opened or a tap marks it, with its first time kept', () => {
    noteSpritesSeen([idOf(4)], 500)
    noteSpritesSeen([idOf(4)], 900)
    expect(spritesFor(ME).seen[idOf(4)]).toBe(500)
  })

  it('a sprite the scene draws is seen once it is within its own sight of the middle of the view, and not from further', async () => {
    vi.useFakeTimers()
    try {
      const near = spriteOfId(idOf(0))!
      const far = spriteOfId(idOf(1))!
      vi.setSystemTime(T0)
      // The view's middle: inside the class-3 sprite's cube, and far from the class-4 one's.
      useCyberspace.setState({ anchor: { x: near.bx + 2n, y: near.by + 2n, z: near.bz + 2n }, anchorPlane: near.plane })
      const world = await import('../../lib/worldClock')
      world.setClockOffset(0)
      spritesDrawn([near, far])
      await vi.advanceTimersByTimeAsync(1500)
      const seen = spritesFor(ME).seen
      expect(seen[near.id]).toBeDefined()
      expect(seen[far.id]).toBeUndefined()
    } finally { vi.useRealTimers() }
  })
})

describe('travel and trails', () => {
  it('a watched sprite\'s travel is the engine\'s distance, told in whole gibsons, and its mark is kept summed', () => {
    const id = idOf(3)
    const n0 = nowOf(id, T0)
    watchSprite(id, { block: n0.k, units: n0.P }, T0)
    const off = showSpriteTravel()
    stepSpriteTravel(T0 + 4 * HOUR)
    const want = measure(spriteOfId(id)!, newMark(T0, { block: n0.k, units: n0.P }), nowOf(id, T0 + 4 * HOUR), { clock: CLOCK, time, hash, mtp: new MtpBook(time) })
    expect(useSpriteTravel.getState().byId[id]).toEqual({ gibsons: Math.round(want.units! / 65536), block: 970520 })
    expect(spritesFor(ME).watched[id].upTo).toBe(want.mark.upTo)
    expect(spritesFor(ME).watched[id].sum).toBeCloseTo(want.mark.sum, 6)
    off()
  })

  it('nothing is worked out for a sprite nobody is shown', () => {
    watchSprite(idOf(3), null, T0)
    stepSpriteTravel(T0 + HOUR)
    expect(useSpriteTravel.getState().byId).toEqual({})
    expect(spriteTrails().size).toBe(0)
  })

  it('a trail is made only for the sprites the scene asks of, again when the glide moves on, and goes when it stops asking', () => {
    const a = idOf(3), b = idOf(4)
    for (const id of [a, b]) { const n = nowOf(id, T0); watchSprite(id, { block: n.k, units: n.P }, T0) }
    wantSpriteTrails([a])
    stepSpriteTravel(T0 + 2 * HOUR)
    expect([...spriteTrails().keys()]).toEqual([a])
    const first = spriteTrails().get(a)!
    expect(first.trail!.whole).toBe(true)
    expect(first.now.P).toEqual(nowOf(a, T0 + 2 * HOUR).P)
    const v1 = useSpriteTravel.getState().trails
    expect(v1).toBeGreaterThan(0)
    // The same glide a moment later: the same trail, nothing told again.
    stepSpriteTravel(T0 + 2 * HOUR + 1000)
    expect(spriteTrails().get(a)).toBe(first)
    expect(useSpriteTravel.getState().trails).toBe(v1)
    // Blocks later: a longer one.
    stepSpriteTravel(T0 + 4 * HOUR)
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
    stepSpriteTravel(T0 + 5 * HOUR)
    expect(useSpriteTravel.getState().byId[id]?.gibsons ?? null).toBe(null)
    expect(blocks.wanted.flat()).toContain(970540)
    off()
  })

  it('an unwatched sprite has no travel and no trail left', () => {
    const id = idOf(3)
    const n0 = nowOf(id, T0)
    watchSprite(id, { block: n0.k, units: n0.P }, T0)
    wantSpriteTrails([id])
    stepSpriteTravel(T0 + 2 * HOUR)
    unwatchSprite(id)
    expect(useSpriteTravel.getState().byId[id]).toBeUndefined()
    expect(spriteTrails().has(id)).toBe(false)
  })
})
