/**
 * trailFollower.ts - trail followers (DECK-0011 §3.12, LOCAL DETAIL): sprites that follow the routes people travel.
 *
 * They come only from public hops this device holds: its own chain and the chains it has read of people nearby
 * (lib/neighborChains.ts). A hop is signed and public, so any device holding the same hops draws the same followers in
 * the same places at the same moment; a device that heard of other hops (other relays, other people nearby) draws
 * others. That is why they are local detail, and the rest of the sprites code keeps them so:
 * - No id anyone can look up or share, no bookmark, no WATCH, no sighting and no first. Seeing one marks only the
 *   kind as seen in the CODEX (TRAIL_SEEN_ID).
 * - Nothing about them is written anywhere or sent: they are worked out from the hops each time.
 * - Only public signed events go in (each hop's event id, positions and time); no relay's word is taken for anything else.
 *
 * A leg is one hop or sidestep on a chain: from where it says it set out (its `c`) to where it put the identity, in the
 * last day (TRAIL_DAY_S), on one plane, and no longer than 2^TRAIL_LEG_BITS gibsons on any axis. Your own legs never
 * count (store/trailHops.ts holds none of them, and trailFollowersOf drops any with your key). A route is busy where
 * TRAIL_BUSY or more legs land in one chunk of 2^TRAIL_CHUNK_BITS gibsons, by TRAIL_PEOPLE or more different people. A
 * busy route stirs only on some days: SHA256(TRAIL_ROUTE_DOMAIN || its plane and chunk || the UTC day) rolls 1 in
 * 2^TRAIL_ROUTE_ODDS_SHIFT (trailRouteStirs). On a route that stirs each leg rolls once from
 * SHA256(TRAIL_DOMAIN || its event id): 1 in 2^TRAIL_ODDS_SHIFT has a follower. Of those near you the engine draws at
 * most TRAIL_NEAR_MAX, and none whose crawl comes within TRAIL_ARRIVAL_CLEAR of where you loaded in.
 *
 * Every follower is a Stirring (kinds.ts; stirring.ts): lights on the gibsons themselves that crawl along the end of
 * the leg and back by the wall clock, at its own pace and phase from its genome. Its centre, for the engine, is the
 * crawl's head; nothing anyone does moves it.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import type { Plane } from 'cyberspace-core'
import type { ActionEvent } from '../events'
import { xyzOfHex } from '../coordFast'
import { hardness as hardnessOf, kAt } from '../terrain/generate'
import type { Position } from '../space'
import { TRAIL_ARRIVAL_CLEAR, TRAIL_BUSY, TRAIL_CHUNK_BITS, TRAIL_CLASS, TRAIL_DAY_S, TRAIL_DOMAIN, TRAIL_LEG_BITS, TRAIL_ODDS_SHIFT, TRAIL_OWN_DOMAIN, TRAIL_OWN_ODDS, TRAIL_OWN_WINDOW_S, TRAIL_PEOPLE, TRAIL_ROUTE_DOMAIN, TRAIL_ROUTE_ODDS_SHIFT, TRAIL_SEEN_ID, TRAIL_SIGHT } from './constants'
import { kindOf } from './kinds'
import { lookOf, sideOf, type KReader, type SpriteBase } from './resident'
import type { Units } from './motion'
import { stirColourById, stirColourOf, stirHead, stirPlan, stirRunMs, type StirPlan } from './stirring'

/** One leg of someone's travel: a hop or a sidestep, from where the chain stood to where it put them. */
export interface TrailHop {
  /** The hop's event id, 64 hex. */
  id: string
  pubkey: string
  from: Position
  to: Position
  plane: Plane
  /** created_at, seconds. */
  at: number
}

export interface TrailFollower extends SpriteBase {
  kind: 'trail'
  /** The leg it follows; its base (bx, by, bz) is the leg's start. */
  hop: TrailHop
  /** How long it takes to crawl its run one way, ms. */
  legMs: number
  /** Where in its cycle it is at wall time 0, ms. */
  phaseMs: number
  /** How it crawls (stirring.ts). */
  stir: StirPlan
  /** It follows your own trail (trailOwnHop): its card says so. */
  own?: boolean
}

const LEG_MAX = 1n << BigInt(TRAIL_LEG_BITS)
const ODDS = 2 ** (32 - TRAIL_ODDS_SHIFT)

const absB = (v: bigint): bigint => (v < 0n ? -v : v)
const span = (a: Position, b: Position): bigint => {
  const dx = absB(a.x - b.x), dy = absB(a.y - b.y), dz = absB(a.z - b.z)
  return dx > dy ? (dx > dz ? dx : dz) : dy > dz ? dy : dz
}

/**
 * The legs among `actions` that make trails at `nowS`: hops and sidesteps of the last day, short enough. Each leg is
 * read from its own event alone, from its `c` (where it says it set out from) to its `C`, so no order, no event before
 * it and no whole chain is needed, and two devices holding the same hops read the same legs.
 */
export function trailHopsOf(actions: readonly ActionEvent[], nowS: number): TrailHop[] {
  const out: TrailHop[] = []
  for (const a of actions) {
    if (a.role !== 'base' || (a.type !== 'hop' && a.type !== 'sidestep') || !a.prevCoordHex) continue
    if (a.createdAt < nowS - TRAIL_DAY_S || a.createdAt > nowS + 300) continue
    const from = xyzOfHex(a.prevCoordHex)
    if (!from || from.plane !== a.plane) continue
    const start = { x: from.x, y: from.y, z: from.z }
    const d = span(start, a.position)
    if (d > 0n && d <= LEG_MAX) out.push({ id: a.id, pubkey: a.pubkey, from: start, to: a.position, plane: a.plane, at: a.createdAt })
  }
  return out
}

const chunkKey = (h: TrailHop): string => {
  const c = BigInt(TRAIL_CHUNK_BITS)
  return `${h.plane}|${h.to.x >> c},${h.to.y >> c},${h.to.z >> c}`
}

const ROUTE_ODDS = 2 ** (32 - TRAIL_ROUTE_ODDS_SHIFT)
const routeRolls = new Map<string, boolean>()

/**
 * Whether the busy route into the chunk `key` (plane|x,y,z of the chunk) stirs on UTC day `day` (Unix seconds over
 * TRAIL_DAY_S): SHA256(TRAIL_ROUTE_DOMAIN || key || "|" || day) rolls 1 in 2^TRAIL_ROUTE_ODDS_SHIFT. The same on
 * every device.
 */
export function trailRouteStirs(key: string, day: number): boolean {
  const k = `${key}|${day}`
  let r = routeRolls.get(k)
  if (r === undefined) {
    const text = new TextEncoder().encode(k)
    const pre = new Uint8Array(TRAIL_ROUTE_DOMAIN.length + text.length)
    pre.set(TRAIL_ROUTE_DOMAIN, 0)
    pre.set(text, TRAIL_ROUTE_DOMAIN.length)
    const d = sha256(pre)
    r = (((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0) < ROUTE_ODDS
    if (routeRolls.size > 4096) routeRolls.clear()
    routeRolls.set(k, r)
  }
  return r
}

/** The UTC day of Unix time `nowS`, as trailRouteStirs counts it. */
export const trailDay = (nowS: number): number => Math.floor(nowS / TRAIL_DAY_S)

/** The chunk a leg lands in, as trailRouteStirs names it. */
export const trailRouteKey = chunkKey

const hexBytes = (hex: string): Uint8Array => {
  const out = new Uint8Array(hex.length >> 1)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16)
  return out
}

/** SHA256(TRAIL_DOMAIN || the hop's event id as 32 bytes): a follower's genome. */
export function trailDigest(eventId: string): Uint8Array {
  const id = hexBytes(eventId)
  const pre = new Uint8Array(TRAIL_DOMAIN.length + id.length)
  pre.set(TRAIL_DOMAIN, 0)
  pre.set(id, TRAIL_DOMAIN.length)
  return sha256(pre)
}

/** The follower of one leg, rolled; null when it rolled none. Busy or not is the caller's (trailFollowersOf). */
export function trailFollowerOf(h: TrailHop, k: KReader = kAt): TrailFollower | null {
  return build(h, k, false)
}

function build(h: TrailHop, k: KReader, always: boolean): TrailFollower | null {
  if (!/^[0-9a-f]{64}$/.test(h.id)) return null
  const d = trailDigest(h.id)
  const roll = ((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0
  if (roll >= ODDS && !always) return null
  const habitatK = k(h.to.x, h.to.y, h.to.z, h.plane)
  const hard = hardnessOf(habitatK)
  const side = sideOf(habitatK, hard)
  const stir = stirPlan(h.from, h.to, d)
  return {
    kind: 'trail',
    id: `${TRAIL_SEEN_ID}:${h.id}`,
    n: TRAIL_CLASS, bx: h.from.x, by: h.from.y, bz: h.from.z, plane: h.plane, idBytes: hexBytes(h.id), digest: d, roll, threshold: ODDS, habitatK, hardness: hard,
    ...lookOf(d, habitatK, hard, TRAIL_CLASS),
    family: 'trail',
    kindId: kindOf('trail', d[24], { hardness: hard, side, n: TRAIL_CLASS }).id,
    hop: h, legMs: stirRunMs(stir), phaseMs: stir.phaseMs, stir,
  }
}

/** Who is asking and when: your key (your own legs never count) and the time, Unix seconds (the day a route stirs on). */
export interface TrailAsk { nowS: number; me?: string }

/**
 * Every follower of the routes that stir among `hops` (each leg once, by event id): busy (TRAIL_BUSY legs or more, by
 * TRAIL_PEOPLE people or more, none of them `ask.me`) and rolled to stir on the day of `ask.nowS`.
 */
export function trailFollowersOf(hops: readonly TrailHop[], ask: TrailAsk, k: KReader = kAt): TrailFollower[] {
  const byId = new Map<string, TrailHop>()
  for (const h of hops) if (!ask.me || h.pubkey !== ask.me) byId.set(h.id, h)
  const routes = new Map<string, { legs: number; people: Set<string> }>()
  for (const h of byId.values()) {
    const key = chunkKey(h)
    let r = routes.get(key)
    if (!r) { r = { legs: 0, people: new Set() }; routes.set(key, r) }
    r.legs++
    r.people.add(h.pubkey)
  }
  const day = trailDay(ask.nowS)
  const stirs = new Set<string>()
  for (const [key, r] of routes) if (r.legs >= TRAIL_BUSY && r.people.size >= TRAIL_PEOPLE && trailRouteStirs(key, day)) stirs.add(key)
  const out: TrailFollower[] = []
  for (const h of byId.values()) {
    if (!stirs.has(chunkKey(h))) continue
    const f = trailFollowerOf(h, k)
    if (f) out.push(f)
  }
  return out.sort((a, b) => (a.hop.id < b.hop.id ? -1 : 1))
}

/** Whether the window `w` (Unix seconds over TRAIL_OWN_WINDOW_S) rolls a follower of `pubkey`'s own trail: 1 in TRAIL_OWN_ODDS. */
export function trailOwnWindowRolls(pubkey: string, w: number): boolean {
  const text = new TextEncoder().encode(`${pubkey}|${w}`)
  const pre = new Uint8Array(TRAIL_OWN_DOMAIN.length + text.length)
  pre.set(TRAIL_OWN_DOMAIN, 0)
  pre.set(text, TRAIL_OWN_DOMAIN.length)
  const d = sha256(pre)
  return (((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0) % TRAIL_OWN_ODDS === 0
}

/**
 * The one leg of your own trail a Stirring follows now, or null (the usual): of `mine`, your legs, only those made since
 * `sinceS` (this session) count, and never your latest (the one you stand at the end of: a follower is behind you).
 * The latest window of TRAIL_OWN_WINDOW_S with such a leg that rolls (trailOwnWindowRolls) names it: its last leg.
 * Seeded from your key and the time alone, so your devices agree, and at most one at a time.
 */
export function trailOwnHop(mine: readonly TrailHop[], pubkey: string, sinceS: number): TrailHop | null {
  if (!pubkey) return null
  const legs = mine.filter((h) => h.at >= sinceS && h.pubkey === pubkey).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
  // Behind you: not the leg you are at the end of.
  legs.pop()
  for (let i = legs.length - 1; i >= 0;) {
    const w = Math.floor(legs[i].at / TRAIL_OWN_WINDOW_S)
    if (trailOwnWindowRolls(pubkey, w)) return legs[i]
    while (i >= 0 && Math.floor(legs[i].at / TRAIL_OWN_WINDOW_S) === w) i--
  }
  return null
}

/** The follower of your own trail's leg `h` (trailOwnHop): any Stirring, its own roll set aside, marked as yours. */
export function trailOwnFollowerOf(h: TrailHop, k: KReader = kAt): TrailFollower | null {
  const f = build(h, k, true)
  return f ? { ...f, own: true } : null
}

/**
 * Whether a follower's crawl (the last stretch of its leg, stirring.ts) comes within TRAIL_ARRIVAL_CLEAR gibsons of
 * `at` on `plane` on any axis: one that would be by you the moment you load in.
 */
export function trailByArrival(f: TrailFollower, at: Position, plane: Plane): boolean {
  if (f.plane !== plane) return false
  const r = BigInt(TRAIL_ARRIVAL_CLEAR)
  const { a, b } = f.stir
  const ends: Array<[bigint, bigint]> = [0, 1, 2].map((q) => {
    const base = q === 0 ? f.bx : q === 1 ? f.by : f.bz
    const p = base + BigInt(Math.floor(a[q])), e = base + BigInt(Math.floor(b[q]))
    return p < e ? [p - 1n, e + 1n] : [e - 1n, p + 1n]
  })
  const v = [at.x, at.y, at.z]
  return ends.every(([lo, hi], q) => v[q] >= lo - r && v[q] <= hi + r)
}

/** Whether a follower's leg comes within TRAIL_SIGHT (plus `margin`) of `at` on `plane`. */
export function trailNear(f: TrailFollower, at: Position, plane: Plane, margin = 0): boolean {
  if (f.plane !== plane) return false
  const r = BigInt(TRAIL_SIGHT + Math.ceil(margin))
  const { from, to } = f.hop
  const inside = (v: bigint, a: bigint, b: bigint): boolean => v >= (a < b ? a : b) - r && v <= (a < b ? b : a) + r
  return inside(at.x, from.x, to.x) && inside(at.y, from.y, to.y) && inside(at.z, from.z, to.z)
}

/** Where a follower is at wall time `wallMs`, in sprite units (2^-16 gibson) from the start of its leg: its crawl's head. */
const head: [number, number, number] = [0, 0, 0]
export function trailPointAt(f: Pick<TrailFollower, 'stir'>, wallMs: number): Units {
  stirHead(f.stir, wallMs, head)
  // `+ 0`: never a negative zero, for whoever compares units.
  return [Math.floor(head[0] * 65536) + 0, Math.floor(head[1] * 65536) + 0, Math.floor(head[2] * 65536) + 0]
}

/**
 * The stand-in the CODEX and the card draw for the kind, lit in colour `colour` (stirring.ts STIR_COLOURS's id; white
 * when absent): trail followers have no ids, so the picture is the kind's, not one of them. The first made-up id whose
 * genome picks that colour, the same every time.
 */
const specimens = new Map<string, TrailFollower>()
export function trailSpecimenOf(colour: string): TrailFollower {
  const want = stirColourById(colour).id
  const had = specimens.get(want)
  if (had) return had
  const o = 1n << 40n
  for (let i = 0x30b; ; i++) {
    const id = i.toString(16).padStart(64, '0')
    if (stirColourOf(trailDigest(id)[30]).id !== want) continue
    // Whatever it rolls, the specimen stands: the roll is only for real legs.
    const f = build({ id, pubkey: '', from: { x: o, y: o, z: o }, to: { x: o + 64n, y: o, z: o }, plane: 0, at: 0 }, () => 8, true) as TrailFollower
    const s = { ...f, id: TRAIL_SEEN_ID }
    specimens.set(want, s)
    return s
  }
}

/** The kind's stand-in in white, the commonest colour. */
export const trailSpecimen = (): TrailFollower => trailSpecimenOf('white')

/**
 * What the page holds of hops, and a number that changes whenever that does; when they were gathered (Unix seconds),
 * whose they must not be (yours), and where you loaded in.
 */
export interface HeldHops {
  version: number
  /** Other people's legs (never yours). */
  hops: readonly TrailHop[]
  nowS?: number
  me?: string
  /** Where none is drawn: where you loaded in, and your spawn (trailByArrival). */
  clear?: ReadonlyArray<{ at: Position; plane: Plane }>
  /** The leg of your own trail a Stirring follows now (trailOwnHop), or none. */
  own?: TrailHop | null
}
const NO_HOPS: HeldHops = { version: 0, hops: [] }
let source: () => HeldHops = () => NO_HOPS

/** Where the page's held hops come from (store/trailHops.ts); a test's own, or null for none. */
export function setTrailSource(fn: (() => HeldHops) | null): void { source = fn ?? (() => NO_HOPS) }
/** The page's held hops now. */
export const trailHopsNow = (): HeldHops => source()

export const isTrailId = (id: string): boolean => id === TRAIL_SEEN_ID || id.startsWith(`${TRAIL_SEEN_ID}:`)

const NO_TRAILS: readonly TrailFollower[] = []
/** The last list worked out per held set, with the day and reader it was for: a card and the following ask often. */
const drawnMemo = new WeakMap<HeldHops, { day: number; k: KReader; list: readonly TrailFollower[] }>()

/**
 * The Stirrings drawn from what the page holds (`held`) at wall time `wallMs`: your own trail's first, if one follows
 * it now, then those of other people's routes that stir that day; none whose crawl comes by where you loaded in or
 * spawned. The scene draws these (lib/sprites/engine.ts), and a card's ROUTE asks the same (trailFollowerById).
 */
export function trailsDrawn(held: HeldHops, wallMs: number, k: KReader = kAt): readonly TrailFollower[] {
  const nowS = held.nowS ?? Math.floor(wallMs / 1000)
  const day = trailDay(nowS)
  const memo = drawnMemo.get(held)
  if (memo && memo.day === day && memo.k === k) return memo.list
  const all: TrailFollower[] = []
  const own = held.own ? trailOwnFollowerOf(held.own, k) : null
  if (own) all.push(own)
  if (held.hops.length > 0) {
    for (const f of trailFollowersOf(held.hops, { nowS, me: held.me }, k)) if (f.id !== own?.id) all.push(f)
  }
  const clear = held.clear ?? []
  const kept = clear.length === 0 ? all : all.filter((f) => !clear.some((c) => trailByArrival(f, c.at, c.plane)))
  const list = kept.length === 0 ? NO_TRAILS : kept
  drawnMemo.set(held, { day, k, list })
  return list
}

/**
 * The Stirring one drawn here names (`${TRAIL_SEEN_ID}:<its leg's event id>`), found again among those drawn from the
 * hops this page holds now (`held`, trailsDrawn): for ROUTE on the card of the one tapped (hud/SpriteModal.tsx). Never
 * kept, shared or looked up anywhere else; null when it is no longer drawn (its leg dropped, or its route no longer
 * stirs since the day turned), or the id names none.
 */
export function trailFollowerById(id: string, held: HeldHops = trailHopsNow(), k: KReader = kAt, wallMs: number = Date.now()): TrailFollower | null {
  if (!id.startsWith(`${TRAIL_SEEN_ID}:`)) return null
  return trailsDrawn(held, wallMs, k).find((f) => f.id === id) ?? null
}

/** A follower's route for ROUTE: its run (the end of its leg it crawls along and back), as two points in sprite units from its leg's start. */
export function trailRoutePoints(f: Pick<TrailFollower, 'stir'>): Float64Array {
  const { a, b } = f.stir
  return Float64Array.from([a[0], a[1], a[2], b[0], b[1], b[2]], (v) => Math.floor(v * 65536) + 0)
}
