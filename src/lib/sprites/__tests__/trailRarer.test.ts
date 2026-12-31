/**
 * Stirrings are rare (owner, 2026-12-25): only routes several other people travel stir, only on some days, at most one
 * near you, never by where you loaded in or spawned; now and then one follows your own trail.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { TRAIL_ARRIVAL_CLEAR, TRAIL_DAY_S, TRAIL_NEAR_MAX, TRAIL_OWN_ODDS, TRAIL_OWN_WINDOW_S, TRAIL_ROUTE_ODDS_SHIFT } from '../constants'
import { SpriteEngine } from '../engine'
import { viewWidth } from '../near'
import {
  setTrailSource, trailByArrival, trailDay, trailFollowersOf, trailOwnFollowerOf, trailOwnHop, trailOwnWindowRolls, trailRouteKey, trailRouteStirs,
  type HeldHops, type TrailHop,
} from '../trailFollower'
import { fixtureBlocks } from './spritesFixture'

const NOW = 1_800_000_000
const O = 1n << 40n
const flat = (): number => 8
const idOf = (s: string): string => bytesToHex(sha256(new TextEncoder().encode(s)))
const person = (c: string): string => c.repeat(64)
const ME = person('m'), ANN = person('a'), BOB = person('b')

/** `n` legs into the chunk at (cx, 0, 0) chunks from O, from 300 gibsons off, by these people in turn. */
function legs(n: number, who: readonly string[], cx = 0n, tag = ''): TrailHop[] {
  const x0 = O + (cx << 10n)
  return Array.from({ length: n }, (_, i) => ({ id: idOf(`${tag}${cx}:${i}`), pubkey: who[i % who.length], from: { x: x0 - 300n, y: O + BigInt(i), z: O }, to: { x: x0 + BigInt(i % 900), y: O, z: O }, plane: 0 as const, at: NOW - 60 }))
}
/** A day the chunk of these legs stirs on (or does not). */
const dayFor = (h: TrailHop, stirs: boolean): number => { let d = trailDay(NOW); while (trailRouteStirs(trailRouteKey(h), d) !== stirs) d++; return d }
const askOn = (d: number, me?: string) => ({ nowS: d * TRAIL_DAY_S + 3600, ...(me ? { me } : {}) })

afterEach(() => setTrailSource(null))

describe('a route stirs', () => {
  it('only from other people\'s hops: yours never count, toward being busy or toward the people', () => {
    const two = legs(200, [ME, ANN])
    const d = dayFor(two[0], true)
    // You and one other: only one other person, so it never stirs for you.
    expect(trailFollowersOf(two, askOn(d, ME), flat)).toEqual([])
    // Seen by someone else (not you, not Ann), the same hops are two people.
    expect(trailFollowersOf(two, askOn(d, BOB), flat).length).toBeGreaterThan(0)
    // Two others: it stirs, and none of the followers is of a leg of yours.
    const mixed = [...legs(200, [ANN, BOB]), ...legs(100, [ME], 0n, 'mine')]
    const f = trailFollowersOf(mixed, askOn(d, ME), flat)
    expect(f.length).toBeGreaterThan(0)
    expect(f.every((x) => x.hop.pubkey !== ME)).toBe(true)
  })

  it('only where two or more different people hopped: one person, however often, is never enough', () => {
    const solo = legs(800, [ANN])
    for (let d = trailDay(NOW); d < trailDay(NOW) + 40; d++) expect(trailFollowersOf(solo, askOn(d), flat)).toEqual([])
    const pair = legs(800, [ANN, BOB])
    expect(trailFollowersOf(pair, askOn(dayFor(pair[0], true)), flat).length).toBeGreaterThan(0)
  })

  it('only on some days: one busy route in 2^TRAIL_ROUTE_ODDS_SHIFT a day, the same on every device', () => {
    let stirring = 0
    const routes = 600
    const d = trailDay(NOW)
    for (let c = 0; c < routes; c++) {
      const hops = legs(40, [ANN, BOB], BigInt(c) * 3n)
      const f = trailFollowersOf(hops, askOn(d), flat)
      if (f.length > 0) stirring++
      // Any order, held twice: the same.
      expect(trailFollowersOf([...hops, ...hops].reverse(), askOn(d), flat).map((x) => x.id)).toEqual(f.map((x) => x.id))
    }
    const share = stirring / routes
    expect(share).toBeGreaterThan(1 / 2 ** TRAIL_ROUTE_ODDS_SHIFT - 0.07)
    expect(share).toBeLessThan(1 / 2 ** TRAIL_ROUTE_ODDS_SHIFT + 0.07)
    // A busy route on a day it rests: none at all.
    const hops = legs(800, [ANN, BOB])
    expect(trailFollowersOf(hops, askOn(dayFor(hops[0], false)), flat)).toEqual([])
    // The roll is the route's and the day's: the same for the same, another day another.
    const key = trailRouteKey(hops[0])
    const days = Array.from({ length: 64 }, (_, i) => trailRouteStirs(key, d + i))
    expect(days).toEqual(Array.from({ length: 64 }, (_, i) => trailRouteStirs(key, d + i)))
    expect(new Set(days).size).toBe(2)
  })
})

/** The trail sprites an engine draws at view `at` with these held hops. */
function drawn(held: HeldHops, at: { x: bigint; y: bigint; z: bigint }, t = 5_000_000): string[] {
  setTrailSource(() => held)
  const engine = new SpriteEngine(fixtureBlocks(null))
  engine.setView({ at, plane: 0, width: viewWidth(0) })
  const f = engine.frame(t)
  return f.sprites.slice(0, f.count).filter((x) => x.kind === 'trail').map((x) => x.id)
}

describe('near you', () => {
  // A route several people travel, on a day it stirs, with many followers.
  const hops = legs(400, [ANN, BOB])
  const nowS = askOn(dayFor(hops[0], true)).nowS
  const all = trailFollowersOf(hops, { nowS }, flat)

  it('at most TRAIL_NEAR_MAX Stirring is drawn at a time, wherever you look from', () => {
    expect(TRAIL_NEAR_MAX).toBe(1)
    expect(all.length).toBeGreaterThan(20)
    for (const dx of [-250n, -150n, -40n, 0n, 300n, 600n]) {
      const ids = drawn({ version: 1, hops, nowS }, { x: O + dx, y: O, z: O })
      expect(ids.length).toBeLessThanOrEqual(TRAIL_NEAR_MAX)
    }
    expect(drawn({ version: 1, hops, nowS }, { x: O - 150n, y: O, z: O })).toHaveLength(1)
  })

  it('none whose crawl comes by where you loaded in or spawned', () => {
    const at = { x: O - 150n, y: O, z: O }
    // Legs that all land within 40 gibsons of O, so every crawl passes by O.
    const tight = hops.map((h, i) => ({ ...h, to: { ...h.to, x: O + BigInt(i % 40) } }))
    expect(trailFollowersOf(tight, { nowS }, flat).length).toBeGreaterThan(20)
    // Loaded in right on the route: none of its Stirrings.
    expect(drawn({ version: 1, hops: tight, nowS, clear: [{ at: { x: O - 20n, y: O, z: O }, plane: 0 }] }, at)).toEqual([])
    // Loaded in far away: the route's one is drawn.
    expect(drawn({ version: 1, hops: tight, nowS, clear: [{ at: { x: O + 50_000n, y: O, z: O }, plane: 0 }] }, at)).toHaveLength(1)
    // The rule itself: within TRAIL_ARRIVAL_CLEAR of the crawl, on its plane.
    const f = all[0]
    const end = { x: f.bx + BigInt(Math.round(f.stir.b[0])), y: f.by + BigInt(Math.round(f.stir.b[1])), z: f.bz + BigInt(Math.round(f.stir.b[2])) }
    expect(trailByArrival(f, end, 0)).toBe(true)
    expect(trailByArrival(f, { ...end, z: end.z + BigInt(TRAIL_ARRIVAL_CLEAR - 2) }, 0)).toBe(true)
    expect(trailByArrival(f, { ...end, z: end.z + BigInt(TRAIL_ARRIVAL_CLEAR + 3) }, 0)).toBe(false)
    expect(trailByArrival(f, end, 1)).toBe(false)
  })
})

describe('your own trail', () => {
  /** A session of `hours`, a hop each `everyS` seconds, from `start`, by `who`: legs along x. */
  function session(who: string, start: number, hours: number, everyS = 30): TrailHop[] {
    const n = Math.floor((hours * 3600) / everyS)
    return Array.from({ length: n }, (_, i) => ({ id: idOf(`${who}${start}:${i}`), pubkey: who, from: { x: O + BigInt(i * 7), y: O, z: O }, to: { x: O + BigInt(i * 7 + 7), y: O, z: O }, plane: 0 as const, at: start + i * everyS }))
  }

  it('about once in three hours of travel, seeded from your key and the time', () => {
    expect(TRAIL_OWN_WINDOW_S * TRAIL_OWN_ODDS).toBe(3 * 3600)
    // Windows a player hopped in, across many players: about one in TRAIL_OWN_ODDS rolls.
    let rolled = 0, windows = 0
    for (let p = 0; p < 40; p++) {
      const who = idOf(`player ${p}`)
      for (let w = 0; w < 400; w++) { windows++; if (trailOwnWindowRolls(who, Math.floor(NOW / TRAIL_OWN_WINDOW_S) + w)) rolled++ }
    }
    const perHour = (rolled / windows) * (3600 / TRAIL_OWN_WINDOW_S)
    expect(perHour).toBeGreaterThan(1 / 3 - 0.08)
    expect(perHour).toBeLessThan(1 / 3 + 0.08)
    // Over a long session, the leg followed changes about that often, never on a fixed beat.
    const who = idOf('long walker')
    const mine = session(who, NOW, 60, 60)
    let changes = 0, last: string | null = null
    const gaps: number[] = []
    let since = 0
    for (let i = 0; i < mine.length; i += 10) {
      const h = trailOwnHop(mine.slice(0, i + 1), who, NOW)
      since++
      if (h && h.id !== last) { changes++; gaps.push(since); since = 0; last = h.id }
    }
    expect(changes / 60).toBeGreaterThan(0.12)
    expect(changes / 60).toBeLessThan(0.7)
    expect(new Set(gaps).size).toBeGreaterThan(2)
  })

  it('is rare in a session: most short sessions have none (a fault making it every session is caught)', () => {
    let some = 0
    const sessions = 300
    for (let p = 0; p < sessions; p++) {
      const who = idOf(`sessions ${p}`)
      const start = NOW + p * 7919
      if (trailOwnHop(session(who, start, 0.5), who, start)) some++
    }
    // Half an hour spans three or four windows: about 1 - (17/18)^3.5, near one in five.
    expect(some / sessions).toBeGreaterThan(0.05)
    expect(some / sessions).toBeLessThan(0.35)
  })

  it('follows only this session\'s legs, behind you, one at a time; the same on your devices', () => {
    let checked = 0
    for (let p = 0; p < 200 && checked < 20; p++) {
      const who = idOf(`walker ${p}`)
      const before = session(who, NOW - 6 * 3600, 5)
      const now = session(who, NOW, 2)
      const h = trailOwnHop([...before, ...now], who, NOW)
      if (!h) continue
      checked++
      expect(h.at).toBeGreaterThanOrEqual(NOW)
      expect(h.id).not.toBe(now[now.length - 1].id)
      // Another device holding the same chain, in any order: the same leg.
      expect(trailOwnHop([...now].reverse(), who, NOW)?.id).toBe(h.id)
      // Never someone else's leg of the same hour.
      expect(trailOwnHop(now, idOf('someone else'), NOW)).toBeNull()
      const f = trailOwnFollowerOf(h, flat)!
      expect(f.own).toBe(true)
      expect(f.kind).toBe('trail')
    }
    expect(checked).toBe(20)
  })

  it('counts toward the one near you, and is never drawn by where you loaded in or spawned', () => {
    // A session whose own trail follows a leg, held with a busy route of others' right there.
    let found: { own: TrailHop; who: string } | null = null
    for (let p = 0; p < 400 && !found; p++) {
      const who = idOf(`near ${p}`)
      const own = trailOwnHop(session(who, NOW, 1), who, NOW)
      if (own) found = { own, who }
    }
    const { own, who } = found!
    const others = legs(400, [ANN, BOB]).map((h) => ({ ...h, from: { ...own.from, y: own.from.y + 1n }, to: { ...own.to, y: own.to.y + 1n } }))
    const nowS = askOn(dayFor(others[0], true)).nowS
    const at = { ...own.to }
    const ids = drawn({ version: 1, hops: others, nowS, me: who, own }, at)
    expect(ids).toHaveLength(1)
    expect(ids[0]).toBe(trailOwnFollowerOf(own, flat)!.id)
    // Loaded in where it would crawl: not drawn, nor any other there.
    expect(drawn({ version: 1, hops: [], nowS, me: who, own, clear: [{ at: { ...own.to }, plane: 0 }] }, at)).toEqual([])
  })
})
