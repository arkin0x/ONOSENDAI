/**
 * stirringRoute.test.ts - ROUTE on a Stirring's card (owner, 2026-12-25: ROUTE on every sprite card): the one tapped,
 * found again among those drawn from the hops this page holds (lib/sprites/trailFollower.ts trailFollowerById), so not
 * once the day turns and its route no longer stirs; its route the run it
 * crawls along and back, fitted on one screen and followed (store/spriteFollow.ts), its mark where it is by the wall
 * clock (scene/SpriteRoute.tsx glideNow).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publish: vi.fn(async () => ({ ok: true })), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []) }))
vi.mock('../../scene/ViewFly', () => ({ panGesture: { panning: false }, viewRig: { flying: false }, viewOffset: { flown: false } }))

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

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { TRAIL_CLASS, TRAIL_DAY_S, TRAIL_SEEN_ID } from '../../lib/sprites/constants'
import { gibsonOf } from '../../lib/sprites/detail'
import { routeFrame, routeScale } from '../../lib/sprites/route'
import { setTrailSource, trailDay, trailFollowerById, trailFollowerOf, trailPointAt, trailRouteKey, trailRouteStirs, trailRoutePoints, type HeldHops, type TrailHop } from '../../lib/sprites/trailFollower'
import { LAG } from '../../lib/sprites/constants'
import { glideNow, routeColour } from '../../scene/SpriteRoute'
import { stirColourOf } from '../../lib/sprites/stirring'
import { FOLLOW_LEAD_MS, followStep, resetSpriteFollowForTest, showSpriteRoute, spriteFollowDeps, useSpriteFollow } from '../spriteFollow'
import { useCyberspace } from '../useCyberspace'
import { worldNow } from '../../lib/worldClock'

const O = 1n << 40n

/** A leg that rolls a follower (1 in 2^TRAIL_ODDS_SHIFT do), 40 gibsons long. */
function rolledHop(from = 0): TrailHop {
  for (let i = from; i < from + 100_000; i++) {
    const h: TrailHop = { id: bytesToHex(sha256(new TextEncoder().encode(`leg ${i}`))), pubkey: 'q'.repeat(64), from: { x: O, y: O, z: O }, to: { x: O + 40n, y: O + 3n, z: O }, plane: 0, at: 1_800_000_000 }
    if (trailFollowerOf(h, () => 8)) return h
  }
  throw new Error('none rolled')
}

let version = 0
/**
 * What the page holds when `h`'s Stirring is drawn: `h` and two more legs by two other people into its chunk (a busy
 * route), on a day its route stirs; or, with `stirs` false, on a later day it does not (the day turned).
 */
function busy(h: TrailHop, stirs = true): HeldHops {
  const more = (tag: string, who: string): TrailHop => ({ ...h, id: bytesToHex(sha256(new TextEncoder().encode(`${h.id} ${tag}`))), pubkey: who.repeat(64) })
  let day = trailDay(h.at)
  while (!trailRouteStirs(trailRouteKey(h), day)) day++
  if (!stirs) while (trailRouteStirs(trailRouteKey(h), day)) day++
  return { version: ++version, hops: [h, more('b', 'r'), more('c', 's')], nowS: day * TRAIL_DAY_S + 3600 }
}
const realDeps = { ...spriteFollowDeps }

afterEach(() => {
  Object.assign(spriteFollowDeps, realDeps)
  setTrailSource(null)
  resetSpriteFollowForTest()
  useCyberspace.getState().clearFocus()
})

describe('the Stirring a card is for', () => {
  it('is worked out again from the legs this page holds, by the id it was drawn with; your own trail\'s too', () => {
    const h = rolledHop()
    const mine = { ...rolledHop(200_000), pubkey: 'm'.repeat(64) }
    const held = { ...busy(h), own: mine }
    setTrailSource(() => held)
    const f = trailFollowerById(`${TRAIL_SEEN_ID}:${h.id}`, undefined, () => 8)!
    expect(f.hop.id).toBe(h.id)
    expect(f.own).toBeUndefined()
    expect(trailFollowerById(`${TRAIL_SEEN_ID}:${mine.id}`, undefined, () => 8)!.own).toBe(true)
  })

  it('is no one once the page no longer holds its leg, and the kind\'s own id names no one', () => {
    const h = rolledHop()
    setTrailSource(() => ({ version: 1, hops: [] }))
    expect(trailFollowerById(`${TRAIL_SEEN_ID}:${h.id}`)).toBeNull()
    const held = busy(h)
    setTrailSource(() => held)
    expect(trailFollowerById(TRAIL_SEEN_ID)).toBeNull()
    expect(trailFollowerById(h.id)).toBeNull()
  })

  it('is no one once the day turns and its route no longer stirs, though its leg is still held', () => {
    const h = rolledHop()
    const id = `${TRAIL_SEEN_ID}:${h.id}`
    expect(trailFollowerById(id, busy(h), () => 8)).not.toBeNull()
    expect(trailFollowerById(id, busy(h, false), () => 8)).toBeNull()
    // Held with no time of its own: the wall clock's day decides, asked again as it turns.
    const { nowS, ...timeless } = busy(h)
    const quietS = busy(h, false).nowS!
    const k = () => 8
    expect(trailFollowerById(id, timeless, k, nowS! * 1000)).not.toBeNull()
    expect(trailFollowerById(id, timeless, k, quietS * 1000)).toBeNull()
    // Nor on a quiet route: one leg, one person.
    expect(trailFollowerById(id, { version: ++version, hops: [h], nowS: busy(h).nowS }, () => 8)).toBeNull()
  })

  it('its route is the run it crawls along and back (the end of a long leg, not all of it), and where it is lies on it', () => {
    const h = { ...rolledHop(), to: { x: O + 1000n, y: O + 3n, z: O } }
    const f = trailFollowerOf(h, () => 8)!
    const p = trailRoutePoints(f)
    // A 1,000 gibson leg: its run is its last STIR_RUN_MAX gibsons, so the route starts well past the leg's start.
    expect(p[0]).toBeGreaterThan(700 * 65536)
    expect(Array.from(p)).toEqual([...f.stir.a, ...f.stir.b].map((v) => Math.floor(v * 65536)))
    for (let ms = 0; ms < f.stir.tickMs * f.stir.cycle; ms += f.stir.tickMs * 3) {
      const at = trailPointAt(f, ms)
      for (let a = 0; a < 3; a++) {
        expect(at[a]).toBeGreaterThanOrEqual(Math.min(p[a], p[3 + a]) - 1)
        expect(at[a]).toBeLessThanOrEqual(Math.max(p[a], p[3 + a]) + 1)
      }
    }
  })
})

describe('ROUTE for a Stirring', () => {
  it('fits its run on one screen, draws it, and follows the one tapped', () => {
    const h = rolledHop()
    const held = busy(h)
    setTrailSource(() => held)
    const id = `${TRAIL_SEEN_ID}:${h.id}`
    expect(showSpriteRoute(id, 'STIRRING ROUTE')).toBe(true)
    const r = useSpriteFollow.getState().route!
    expect(r).toMatchObject({ id, plane: 0, label: 'STIRRING ROUTE', last: 1 })
    expect(Array.from(r.points)).toEqual(Array.from(trailRoutePoints(trailFollowerById(id)!)))
    expect(useSpriteFollow.getState().follow).toMatchObject({ id, label: 'STIRRING ROUTE' })
    expect(useCyberspace.getState().focus).toMatchObject({ label: 'STIRRING ROUTE', view: true })
    // Fitted close up, as its run needs: not from its class's far zooms, where its few gibsons are a dot.
    const f = trailFollowerById(id)!
    const axes = useCyberspace.getState().axes()
    const A = { x: 0, y: 1, z: 2 } as const
    const frame = routeFrame([f.bx, f.by, f.bz], r.points, trailPointAt(f, Date.now()), [A[axes.right.axis], A[axes.up.axis]])
    expect(useCyberspace.getState().scaleExp).toBe(routeScale(frame.radius, spriteFollowDeps.aspect(), 0, spriteFollowDeps.fov()))
    expect(useCyberspace.getState().scaleExp).toBeLessThan(TRAIL_CLASS - 3)
    // Where it is now, by the wall clock, is what the following asks.
    const ms = 1_800_000_000_000
    expect(spriteFollowDeps.place(id, ms)!.P).toEqual(trailPointAt(trailFollowerById(id)!, ms))
  })

  it('the view keeps on the one tapped as it crawls: aimed where it will be, its framing kept', () => {
    const h = rolledHop()
    const held = busy(h)
    setTrailSource(() => held)
    const id = `${TRAIL_SEEN_ID}:${h.id}`
    const f = trailFollowerById(id)!
    const at = (ms: number) => gibsonOf(f, trailPointAt(f, ms + FOLLOW_LEAD_MS))
    const t1 = 1_800_000_000_000
    spriteFollowDeps.now = () => t1
    spriteFollowDeps.steering = () => false
    expect(showSpriteRoute(id, 'STIRRING ROUTE')).toBe(true)
    const { offset } = useSpriteFollow.getState().follow!
    // A while on, it has crawled to another gibson.
    let t2 = t1 + f.stir.tickMs
    while (at(t2).x === at(t1).x && at(t2).y === at(t1).y && at(t2).z === at(t1).z) t2 += f.stir.tickMs
    spriteFollowDeps.now = () => t2
    followStep()
    const p = at(t2)
    expect(useCyberspace.getState().cursor).toEqual({ x: p.x + offset[0], y: p.y + offset[1], z: p.z + offset[2] })
  })

  it('does nothing for one whose leg the page no longer holds', () => {
    const h = rolledHop()
    setTrailSource(() => ({ version: 1, hops: [] }))
    expect(showSpriteRoute(`${TRAIL_SEEN_ID}:${h.id}`, 'STIRRING ROUTE')).toBe(false)
    expect(useSpriteFollow.getState().route).toBeNull()
  })

  it('its mark on the route is where it is by the wall clock, as the scene draws it', () => {
    const h = rolledHop()
    const held = busy(h)
    setTrailSource(() => held)
    const f = trailFollowerById(`${TRAIL_SEEN_ID}:${h.id}`)!
    const shown = { id: f.id, plane: 0 as const, label: 'STIRRING ROUTE', sprite: f, points: trailRoutePoints(f), last: 1 }
    const sMs = Math.floor(worldNow() * 1000) - 1000 * LAG
    expect(glideNow(shown, sMs, { current: null }, { current: null })).toEqual(trailPointAt(f, sMs + 1000 * LAG))
  })

  it('its route is drawn in the colour it is drawn in', () => {
    const f = trailFollowerOf(rolledHop(), () => 8)!
    expect(routeColour(f)).toEqual(stirColourOf(f.digest[30]).rgb)
  })
})
