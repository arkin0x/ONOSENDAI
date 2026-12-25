/**
 * Trail followers (DECK-0011 §3.12, local detail): sprites of busy routes, from the public hops a device holds.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import type { ActionEvent } from '../../events'
import { fastCoordBytes } from '../../terrain/coords'
import { spriteTileName } from '../../codexSprites'
import { TRAIL_BUSY, TRAIL_CLASS, TRAIL_DAY_S, TRAIL_DOMAIN, TRAIL_LEG_BITS, TRAIL_ODDS_SHIFT, TRAIL_SEEN_ID } from '../constants'
import { spriteDetail } from '../detail'
import { SpriteEngine } from '../engine'
import { goneSprite, isSpriteIdEver } from '../gone'
import { spriteOfId } from '../id'
import { viewWidth } from '../near'
import { setTrailSource, trailDay, trailDigest, trailFollowerOf, trailFollowersOf, trailHopsOf, trailNear, trailPointAt, trailRouteKey, trailRouteStirs, trailSpecimen, trailSpecimenOf, type TrailHop } from '../trailFollower'
import { fixtureBlocks, hash, time } from './spritesFixture'
import { STIR_COLOURS, STIR_RUN_MAX, stirColourOf } from '../stirring'

const NOW = 1_800_000_000
const O = 1n << 40n
const flat = (): number => 8

/** An event id for the i-th made-up hop. */
const idOf = (i: number): string => bytesToHex(sha256(new TextEncoder().encode(`hop ${i}`)))

const hexAt = (x: bigint, plane = 0): string => bytesToHex(fastCoordBytes(x, O, O, plane))
/** An action at x, set out from `fromX` (its `c`), or from nowhere (a spawn). */
const act = (i: number, type: string, x: bigint, at: number, fromX: bigint | null, extra: Partial<ActionEvent> = {}): ActionEvent =>
  ({ id: idOf(i), pubkey: 'p'.repeat(64), createdAt: at, type, name: type, role: 'base', coordHex: '', position: { x, y: O, z: O }, plane: 0, prevCoordHex: fromX === null ? null : hexAt(fromX), ...extra }) as unknown as ActionEvent

/** `n` hops landing in the chunk at O, from 300 gibsons off, taken in turn by `people` different people. */
function busyHops(n: number, from = 0, people = 2): TrailHop[] {
  return Array.from({ length: n }, (_, i) => ({ id: idOf(from + i), pubkey: String.fromCharCode(113 + (i % people)).repeat(64), from: { x: O - 300n, y: O + BigInt(i), z: O }, to: { x: O + BigInt(i), y: O, z: O }, plane: 0 as const, at: NOW - 60 }))
}

/** The chunk busyHops land in, and a day it stirs on (one route in 2^TRAIL_ROUTE_ODDS_SHIFT does, any day). */
const ROUTE = trailRouteKey(busyHops(1)[0])
const dayStirring = (stirs: boolean): number => { let d = trailDay(NOW); while (trailRouteStirs(ROUTE, d) !== stirs) d++; return d }
const ASK = { nowS: dayStirring(true) * TRAIL_DAY_S + 3600 }

/** Busy hops until at least one rolls a follower. */
function someFollower(): { hops: TrailHop[]; id: string } {
  for (let n = TRAIL_BUSY; n < 400; n++) {
    const hops = busyHops(n)
    const f = trailFollowersOf(hops, ASK, flat)
    if (f.length > 0) return { hops, id: f[0].id }
  }
  throw new Error('none rolled')
}

afterEach(() => setTrailSource(null))

describe('a chain\'s legs', () => {
  it('are hops and sidesteps of the last day, on one plane, short enough, each from where it says it set out', () => {
    const far = O + (1n << BigInt(TRAIL_LEG_BITS)) + 10n
    const long = far + (1n << BigInt(TRAIL_LEG_BITS + 1))
    const chain = [
      act(0, 'spawn', O, NOW - 2 * TRAIL_DAY_S, null),
      act(1, 'hop', O + 10n, NOW - TRAIL_DAY_S - 5, O), // older than a day
      act(2, 'hop', O + 20n, NOW - 100, O + 10n),
      act(3, 'sidestep', O + 25n, NOW - 90, O + 20n),
      act(4, 'hyperjump', far, NOW - 80, O + 25n), // not a hop
      act(5, 'hop', far + 5n, NOW - 70, far),
      act(6, 'hop', long, NOW - 60, far + 5n), // too long
      act(7, 'hop', long + 3n, NOW - 50, long, { plane: 1 }), // set out from the other plane
      act(8, 'hop', far + 9n, NOW - 40, far + 5n, { role: 'virtual' } as Partial<ActionEvent>), // inside a game
      act(9, 'hop', far + 12n, NOW - 30, null), // no c: nowhere to start from
    ]
    const legs = trailHopsOf(chain, NOW)
    expect(legs.map((l) => l.id)).toEqual([idOf(2), idOf(3), idOf(5)])
    expect(legs[0].from.x).toBe(O + 10n)
    expect(legs[0].to.x).toBe(O + 20n)
    expect(legs[2].from.x).toBe(far)
    // Each leg is its own event's: any order, any gaps, the same legs.
    expect(trailHopsOf([chain[5], chain[2], chain[3]], NOW).map((l) => l.id).sort()).toEqual([idOf(2), idOf(3), idOf(5)].sort())
  })
})

describe('a trail follower', () => {
  it('rolls once a leg from its event id, only on a busy route', () => {
    const h = busyHops(1)[0]
    expect(bytesToHex(trailDigest(h.id))).toBe(bytesToHex(sha256(new Uint8Array([...TRAIL_DOMAIN, ...hexToBytes(h.id)]))))
    // Fewer than TRAIL_BUSY legs into a chunk: never one, whatever they roll.
    expect(trailFollowersOf(busyHops(TRAIL_BUSY - 1), ASK, flat)).toEqual([])
    const { hops, id } = someFollower()
    const f = trailFollowersOf(hops, ASK, flat).find((x) => x.id === id)!
    expect(f.roll).toBeLessThan(2 ** (32 - TRAIL_ODDS_SHIFT))
    expect([f.kind, f.family, f.kindId, f.n]).toEqual(['trail', 'trail', 'lifeship', TRAIL_CLASS])
    // The same leg held twice (two chains read) is one follower.
    expect(trailFollowersOf([...hops, ...hops], ASK, flat).filter((x) => x.id === id)).toHaveLength(1)
    // Every device holding the same hops rolls the same followers.
    expect(trailFollowersOf([...hops].reverse(), ASK, flat).map((x) => x.id)).toEqual(trailFollowersOf(hops, ASK, flat).map((x) => x.id))
  })

  it('about one leg in 2^TRAIL_ODDS_SHIFT on a busy route has one', () => {
    const n = trailFollowersOf(busyHops(800), ASK, flat).length
    expect(n).toBeGreaterThan(800 / 2 ** TRAIL_ODDS_SHIFT / 2)
    expect(n).toBeLessThan((800 / 2 ** TRAIL_ODDS_SHIFT) * 2)
  })

  it('crawls the end of its leg and back by the wall clock, resting at each end: its centre is the crawl\'s head', () => {
    const { hops, id } = someFollower()
    const f = trailFollowersOf(hops, ASK, flat).find((x) => x.id === id)!
    const p = f.stir
    const d = [f.hop.to.x - f.hop.from.x, f.hop.to.y - f.hop.from.y, f.hop.to.z - f.hop.from.z].map((v) => Number(v) * 65536)
    const at0 = -f.phaseMs
    const close = (a: number[], b: number[]): void => { for (let i = 0; i < 3; i++) expect(Math.abs(a[i] - b[i])).toBeLessThanOrEqual(2) }
    // From the start of its run (the last STIR_RUN_MAX gibsons of this long leg) to the leg's end, then rest there.
    const a = p.a.map((v) => v * 65536)
    expect(Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / 65536).toBeCloseTo(STIR_RUN_MAX, 6)
    close(trailPointAt(f, at0), a)
    close(trailPointAt(f, at0 + f.legMs), d)
    close(trailPointAt(f, at0 + f.legMs + 5 * p.tickMs), d)
    const mid = trailPointAt(f, at0 + (p.ticks - 1) * p.tickMs / 2)
    for (let i = 0; i < 3; i++) expect(Math.abs(mid[i] - (a[i] + d[i]) / 2)).toBeLessThanOrEqual(65536)
    expect(trailPointAt(f, at0 + p.cycle * p.tickMs + (p.ticks - 1) * p.tickMs / 2)).toEqual(mid)
    expect(f.legMs).toBe(p.ticks * p.tickMs)
  })

  it('has no id anyone can look up: no card of its own, never gone, only the kind in the CODEX', () => {
    const { id } = someFollower()
    expect(spriteOfId(id)).toBeNull()
    expect(isSpriteIdEver(id)).toBe(false)
    // The kind is what a record keeps as seen (the CODEX's tile), and never a gone sprite.
    expect(isSpriteIdEver(TRAIL_SEEN_ID)).toBe(true)
    expect(goneSprite(TRAIL_SEEN_ID)).toBeNull()
    const kind = spriteOfId(TRAIL_SEEN_ID)!
    expect(kind.kind).toBe('trail')
    expect(spriteTileName(kind)).toBe('Stirring')
    expect(spriteDetail(TRAIL_SEEN_ID, null, { wallMs: 0, clock: null, time, hash })).toBeNull()
  })

  it('is near the view from anywhere along its leg, and only on its plane', () => {
    const { hops, id } = someFollower()
    const f = trailFollowersOf(hops, ASK, flat).find((x) => x.id === id)!
    expect(trailNear(f, { x: O - 150n, y: O, z: O }, 0)).toBe(true)
    expect(trailNear(f, { x: O - 150n, y: O, z: O }, 1)).toBe(false)
    expect(trailNear(f, { x: O + 2000n, y: O, z: O }, 0)).toBe(false)
  })
})

describe('the engine', () => {
  it('draws the followers of the held hops near the view, with or without the chain\'s clock', () => {
    const { hops, id } = someFollower()
    let version = 1
    setTrailSource(() => ({ version, hops, nowS: ASK.nowS }))
    const engine = new SpriteEngine(fixtureBlocks(null))
    engine.setView({ at: { x: O - 150n, y: O, z: O }, plane: 0, width: viewWidth(0) })
    const t = 5_000_000
    const f = engine.frame(t)
    const i = f.sprites.findIndex((s) => s.id === id)
    expect(i).toBeGreaterThanOrEqual(0)
    expect(i).toBeLessThan(f.count)
    const s = trailFollowerOf(hops.find((h) => id.endsWith(h.id))!, flat)!
    expect(Array.from(f.units.subarray(i * 3, i * 3 + 3))).toEqual(trailPointAt(s, t))
    expect(f.centre[i * 3]).toBeCloseTo(Number(s.bx - (O - 150n)) + trailPointAt(s, t)[0] / 65536, 6)
    // The hops let go: gone at the next ask.
    version = 2
    const none: TrailHop[] = []
    setTrailSource(() => ({ version, hops: none, nowS: ASK.nowS }))
    const g = engine.frame(t + 3000)
    expect(g.sprites.slice(0, g.count).some((x) => x.id === id)).toBe(false)
  })

  it('draws none far from every busy route', () => {
    const { hops } = someFollower()
    setTrailSource(() => ({ version: 1, hops, nowS: ASK.nowS }))
    const engine = new SpriteEngine(fixtureBlocks(null))
    engine.setView({ at: { x: O + 100_000n, y: O, z: O }, plane: 0, width: viewWidth(0) })
    const f = engine.frame(5_000_000)
    expect(f.sprites.slice(0, f.count).filter((x) => x.kind === 'trail')).toEqual([])
  })
  it('the stand-in for the kind\'s tile is a full follower, in white unless asked for another colour', () => {
    const f = trailSpecimen()
    expect(f.id).toBe(TRAIL_SEEN_ID)
    expect(f.kind).toBe('trail')
    expect(stirColourOf(f.digest[30]).id).toBe('white')
    for (const c of STIR_COLOURS) {
      const s = trailSpecimenOf(c.id)
      expect(stirColourOf(s.digest[30]).id).toBe(c.id)
      expect(trailSpecimenOf(c.id)).toBe(s)
    }
  })
})
