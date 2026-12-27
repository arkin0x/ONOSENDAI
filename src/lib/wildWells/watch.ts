/**
 * watch.ts - the wild wells you WATCH (owner, 2026-12-26: "wild wells should show the gravity chip. inside, the wild
 * well should have a watch button to put it in the codex"), and which of them are here.
 *
 * DEVICE-LOCAL, as a watched sprite (store/spriteWatch.ts): nothing is published, no event of any kind. A mark is the
 * well's id, when WATCH was pressed and the block then. The id names the well for ever (its size and its region:
 * wildWells.ts wellOf), and where it is at any moment comes from the id and the world clock alone, so a watched well is
 * followed as it drifts, and how far it has drifted since is worked out, never kept: no place is stored.
 *
 * Nobody owns a wild well and nothing changes one: no strength, no pick up, no mute. Its row in the room chip is what
 * it is, read only, and WATCH (owner, 2026-12-26: "obviously you can't change the options nor pick up wild wells").
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { formatDistance } from 'sno-core/scale'
import { T0_MS, TIERS, stateAt, wellOf, wildKey, type WildWell } from './wildWells'

/** The record's prefix; the pubkey follows (lib/kvStore.ts MOVED_PREFIXES). */
export const WILD_WATCH_PREFIX = 'onosendai:wildwatch:'

/** A watch: when WATCH was pressed (Unix ms, the world clock), and the block then (-1 while not known). */
export interface WildMark {
  at: number
  block: number
}

export interface WildWatchRecord {
  v: 1
  /** Each watched well's mark, by its id. */
  watched: Readonly<Record<string, WildMark>>
}

export const NO_WILD_WATCH: WildWatchRecord = { v: 1, watched: {} }

const ID = /^(\d+):(-?\d+),(-?\d+),(-?\d+):([01])$/

/** Whether `id` is a wild well's id as wellOf writes it. */
export function isWildId(id: string): boolean {
  const m = ID.exec(id)
  return m !== null && TIERS.some((t) => t.n === Number(m[1]))
}

/** The record from its text: anything that is not one is an empty record, and an entry that is not a well is left out. */
export function readWildWatch(text: string | null): WildWatchRecord {
  if (!text) return NO_WILD_WATCH
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return NO_WILD_WATCH }
  const w = (raw as { watched?: unknown } | null)?.watched
  if (!w || typeof w !== 'object') return NO_WILD_WATCH
  const watched: Record<string, WildMark> = {}
  for (const [id, m] of Object.entries(w as Record<string, unknown>)) {
    const at = (m as { at?: unknown } | null)?.at
    const block = (m as { block?: unknown } | null)?.block
    if (!isWildId(id) || typeof at !== 'number' || !Number.isFinite(at)) continue
    watched[id] = { at, block: typeof block === 'number' && Number.isInteger(block) && block >= 0 ? block : -1 }
  }
  return { v: 1, watched }
}

export const writeWildWatch = (r: WildWatchRecord): string => JSON.stringify(r)

/** Watched from `mark`; one already watched keeps its first mark. */
export function withWildWatch(r: WildWatchRecord, id: string, mark: WildMark): WildWatchRecord {
  if (!isWildId(id) || r.watched[id] !== undefined) return r
  return { v: 1, watched: { ...r.watched, [id]: mark } }
}

export function withoutWildWatch(r: WildWatchRecord, id: string): WildWatchRecord {
  if (r.watched[id] === undefined) return r
  const watched = { ...r.watched }
  delete watched[id]
  return { v: 1, watched }
}

/** The well an id names, worked out again from its region (null for an id that names none). */
export function wildWellOfId(id: string): WildWell | null {
  const m = ID.exec(id)
  if (!m) return null
  const tier = TIERS.findIndex((t) => t.n === Number(m[1]))
  if (tier < 0) return null
  const w = wellOf(tier, BigInt(m[2]), BigInt(m[3]), BigInt(m[4]), Number(m[5]) as Plane)
  return w && w.id === id ? w : null
}

/** How far each member's core centre is from the gibson `at` at time `t` (Unix ms), gibsons: one entry, or two for a pair. */
export function memberDistances(w: WildWell, at: Position, t: number): number[] {
  const p = new Float64Array(6), v = new Float64Array(6)
  stateAt(w, t, p, v)
  const ox = Number(w.bx - at.x), oy = Number(w.by - at.y), oz = Number(w.bz - at.z)
  const d0 = Math.hypot(ox + p[0], oy + p[1], oz + p[2])
  return w.pair ? [d0, Math.hypot(ox + p[3], oy + p[4], oz + p[5])] : [d0]
}

/** Where member 0's core centre is at time `t` (Unix ms), gibsons from its region's base corner. */
function centreAt(w: WildWell, t: number): [number, number, number] {
  const p = new Float64Array(6), v = new Float64Array(6)
  stateAt(w, t, p, v)
  return [p[0], p[1], p[2]]
}

/** How far a well has drifted between two moments (Unix ms), gibsons, as the crow flies. */
export function driftBetween(w: WildWell, from: number, to: number): number {
  const a = centreAt(w, from), b = centreAt(w, to)
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
}

/** The gibson member 0's core centre is in at time `t` (Unix ms): where a ROUTE to it looks. */
export function wildCentreAt(w: WildWell, t: number): Position {
  const c = centreAt(w, t)
  return { x: w.bx + BigInt(Math.floor(c[0])), y: w.by + BigInt(Math.floor(c[1])), z: w.bz + BigInt(Math.floor(c[2])) }
}

/** The wild wells whose pull reaches the gibson `at` in `plane` at time `t`: those the room chip shows. */
export function wildWellsHere(wells: readonly WildWell[], at: Position, plane: Plane, t: number): WildWell[] {
  return wells.filter((w) => w.plane === plane && memberDistances(w, at, t).some((d) => d <= w.reach))
}

/** The field's keys of a well's members (wildWells.ts wildKey): how the pull says which wild well pulls you. */
export const wildKeysOf = (w: WildWell): string[] => (w.pair ? [wildKey(w, 0), wildKey(w, 1)] : [wildKey(w, 0)])

/** A well's size in words, as the room chip and the CODEX say it: "Small", "Large pair". */
export function wildSizeWords(w: Pick<WildWell, 'tier' | 'pair'>): string {
  const name = TIERS[w.tier].name
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}${w.pair ? ' pair' : ''}`
}

/** Under the draft's rules a turn of the ellipse is a whole number of laps (Pp = P (6 + n)), so every well comes back to where it began after |Pp| seconds: its HOME, where it was at time zero, again and again. */
export function wildCycleS(w: Pick<WildWell, 'P' | 'Pp'>): number {
  return Math.abs(w.Pp)
}

/** Whether a well's drift closes on itself: a turn of its ellipse a whole number of laps. */
export function wildCyclical(w: Pick<WildWell, 'P' | 'Pp'>): boolean {
  const laps = Math.abs(w.Pp) / w.P
  return Number.isFinite(laps) && Math.abs(laps - Math.round(laps)) < 1e-9
}

/** Where the well's HOME is, gibsons from its region's base: member 0 at time zero (wildWells.ts T0_MS), where each cycle begins. */
export function wildHomeOffset(w: WildWell): [number, number, number] {
  return centreAt(w, T0_MS)
}

/** How far the well's HOME is from the gibson `at`, gibsons. */
export function homeDistance(w: WildWell, at: Position): number {
  const h = wildHomeOffset(w)
  return Math.hypot(Number(w.bx - at.x) + h[0], Number(w.by - at.y) + h[1], Number(w.bz - at.z) + h[2])
}

/** Points a lap of the ORBIT line is drawn with. */
export const ORBIT_POINTS_A_LAP = 96

/**
 * The whole ORBIT, gibsons from the region's base, x y z in turn: HOME round to HOME when the drift closes on itself
 * (always, under the draft's rules), else HOME to where it is at `now`.
 */
export function orbitPoints(w: WildWell, now: number): Float64Array {
  const cycleMs = wildCycleS(w) * 1000
  const span = wildCyclical(w) ? cycleMs : Math.max(0, (now - T0_MS) % cycleMs)
  const laps = span / (w.P * 1000)
  const n = Math.max(2, Math.ceil(laps * ORBIT_POINTS_A_LAP) + 1)
  const out = new Float64Array(n * 3)
  for (let i = 0; i < n; i++) {
    const c = centreAt(w, T0_MS + (span * i) / (n - 1))
    out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]
  }
  return out
}

/** From this many gibsons a drift is said as the markers say a distance, as a sprite's travel turns to chunks: the row's narrow box. */
export const DRIFT_GIBSONS_UNDER = 100_000

/** What the row says for a distance it cannot work out, as it says for a drift it cannot (BagCodexWells.tsx). */
export const DISTANCE_NOT_KNOWN = 'Not known'

/** How far, as every marker says it ("EARTH 23100 AU"; sno-core formatDistance): short at any distance; never a throw for a distance that is not a number. */
export function farWords(gibsons: number): string {
  if (!Number.isFinite(gibsons)) return DISTANCE_NOT_KNOWN
  return formatDistance(BigInt(Math.max(0, Math.round(gibsons))))
}

/** How far a well has drifted: gibsons while it is near, then as the markers say a distance. */
export function driftWords(gibsons: number): string {
  if (!Number.isFinite(gibsons)) return DISTANCE_NOT_KNOWN
  const n = Math.max(0, Math.round(gibsons))
  return n < DRIFT_GIBSONS_UNDER ? `${n.toLocaleString('en-US')} ${n === 1 ? 'gibson' : 'gibsons'}` : farWords(n)
}
