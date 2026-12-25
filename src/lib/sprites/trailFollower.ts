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
 * last day (TRAIL_DAY_S), on one plane, and no longer than 2^TRAIL_LEG_BITS gibsons on any axis. A route is busy where
 * TRAIL_BUSY or more legs land in one chunk of 2^TRAIL_CHUNK_BITS gibsons. On a busy route each leg rolls once from
 * SHA256(TRAIL_DOMAIN || its event id): 1 in 2^TRAIL_ODDS_SHIFT has a follower, which runs the leg end to end and back
 * by the wall clock, at its own pace and phase from its genome.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import type { Plane } from 'cyberspace-core'
import type { ActionEvent } from '../events'
import { xyzOfHex } from '../coordFast'
import { hardness as hardnessOf, kAt } from '../terrain/generate'
import type { Position } from '../space'
import { TRAIL_BUSY, TRAIL_CHUNK_BITS, TRAIL_CLASS, TRAIL_DAY_S, TRAIL_DOMAIN, TRAIL_LEG_BITS, TRAIL_ODDS_SHIFT, TRAIL_SEEN_ID, TRAIL_SIGHT } from './constants'
import { kindOf } from './kinds'
import { lookOf, sideOf, type KReader, type SpriteBase } from './resident'
import type { Units } from './motion'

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
  /** How long it takes to run the leg one way, ms. */
  legMs: number
  /** Where in its run it is at wall time 0, ms. */
  phaseMs: number
}

const LEG_MAX = 1n << BigInt(TRAIL_LEG_BITS)
const ODDS = 2 ** (32 - TRAIL_ODDS_SHIFT)
/** How long it rests at each end of its leg, as a share of a one-way run. */
const REST = 0.25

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
  // A one-way run: about 40 ms a gibson, 4 to 60 seconds, three quarters to one and a quarter as long by its genome.
  const gib = Number(span(h.from, h.to))
  const legMs = Math.round(Math.min(60_000, Math.max(4_000, gib * 40)) * (0.75 + d[8] / 512))
  const phaseMs = ((d[9] << 8) | d[10]) * 2 * legMs * (1 + REST) / 65536
  return {
    kind: 'trail',
    id: `${TRAIL_SEEN_ID}:${h.id}`,
    n: TRAIL_CLASS, bx: h.from.x, by: h.from.y, bz: h.from.z, plane: h.plane, idBytes: hexBytes(h.id), digest: d, roll, threshold: ODDS, habitatK, hardness: hard,
    ...lookOf(d, habitatK, hard, TRAIL_CLASS),
    family: 'trail',
    kindId: kindOf('trail', d[24], { hardness: hard, side, n: TRAIL_CLASS }).id,
    hop: h, legMs, phaseMs,
  }
}

/** Every follower of the busy routes among `hops` (each leg once, by event id). */
export function trailFollowersOf(hops: readonly TrailHop[], k: KReader = kAt): TrailFollower[] {
  const byId = new Map<string, TrailHop>()
  for (const h of hops) byId.set(h.id, h)
  const busy = new Map<string, number>()
  for (const h of byId.values()) busy.set(chunkKey(h), (busy.get(chunkKey(h)) ?? 0) + 1)
  const out: TrailFollower[] = []
  for (const h of byId.values()) {
    if ((busy.get(chunkKey(h)) ?? 0) < TRAIL_BUSY) continue
    const f = trailFollowerOf(h, k)
    if (f) out.push(f)
  }
  return out.sort((a, b) => (a.hop.id < b.hop.id ? -1 : 1))
}

/** Whether a follower's leg comes within TRAIL_SIGHT (plus `margin`) of `at` on `plane`. */
export function trailNear(f: TrailFollower, at: Position, plane: Plane, margin = 0): boolean {
  if (f.plane !== plane) return false
  const r = BigInt(TRAIL_SIGHT + Math.ceil(margin))
  const { from, to } = f.hop
  const inside = (v: bigint, a: bigint, b: bigint): boolean => v >= (a < b ? a : b) - r && v <= (a < b ? b : a) + r
  return inside(at.x, from.x, to.x) && inside(at.y, from.y, to.y) && inside(at.z, from.z, to.z)
}

/** Where a follower is at wall time `wallMs`, in sprite units (2^-16 gibson) from the start of its leg. */
export function trailPointAt(f: Pick<TrailFollower, 'hop' | 'legMs' | 'phaseMs'>, wallMs: number): Units {
  const rest = f.legMs * REST
  const cycle = 2 * (f.legMs + rest)
  const t = (((wallMs + f.phaseMs) % cycle) + cycle) % cycle
  // Out, rest, back, rest.
  let u: number
  if (t < f.legMs) u = t / f.legMs
  else if (t < f.legMs + rest) u = 1
  else if (t < 2 * f.legMs + rest) u = 1 - (t - f.legMs - rest) / f.legMs
  else u = 0
  const e = u * u * (3 - 2 * u)
  const { from, to } = f.hop
  // `+ 0`: never a negative zero, for whoever compares units.
  return [Math.floor(Number(to.x - from.x) * 65536 * e) + 0, Math.floor(Number(to.y - from.y) * 65536 * e) + 0, Math.floor(Number(to.z - from.z) * 65536 * e) + 0]
}

/** The stand-in the CODEX draws for the kind: trail followers have no ids, so the tile is the kind's, not one of them. */
let specimen: TrailFollower | null = null
export function trailSpecimen(): TrailFollower {
  if (specimen) return specimen
  const o = 1n << 40n
  // An id whose genome is a full one (21 lights, its largest size), so the tile shows what a follower can be.
  const id = '0'.repeat(61) + '30b'
  // Whatever it rolls, the specimen stands: the roll is only for real legs.
  const f = build({ id, pubkey: '', from: { x: o, y: o, z: o }, to: { x: o + 64n, y: o, z: o }, plane: 0, at: 0 }, () => 8, true) as TrailFollower
  specimen = { ...f, id: TRAIL_SEEN_ID }
  return specimen
}

/** What the page holds of hops, and a number that changes whenever that does. */
export interface HeldHops { version: number; hops: readonly TrailHop[] }
const NO_HOPS: HeldHops = { version: 0, hops: [] }
let source: () => HeldHops = () => NO_HOPS

/** Where the page's held hops come from (store/trailHops.ts); a test's own, or null for none. */
export function setTrailSource(fn: (() => HeldHops) | null): void { source = fn ?? (() => NO_HOPS) }
/** The page's held hops now. */
export const trailHopsNow = (): HeldHops => source()

export const isTrailId = (id: string): boolean => id === TRAIL_SEEN_ID || id.startsWith(`${TRAIL_SEEN_ID}:`)
