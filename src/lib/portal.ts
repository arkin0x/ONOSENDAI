/**
 * portal.ts - PORTALS (owner, 2026-11-30, ruling B of the teleport proposal:
 * "a teleporter pad or portal starts an ordinary paid HOP to its
 * destination"). Pure: nothing here reads a store or the window.
 *
 * Two halves, as DECK-0003 §1.20 and §3.6 write them:
 *
 * | What | Where | Says |
 * |---|---|---|
 * | `portal: true` | the shard's payload (the workshop's PORTAL switch) | its own faces are a window: drawn as a shimmer, or a live view of the far end, and never a wall |
 * | `["portal", <coord hex>, <label>]` | the hidden item that places it (kind 3330), sealed in its bag | where every window in that build leads |
 *
 * The surface is usually placed inside a frame (a part of a composite), so a
 * build's windows are found at any depth of its parts. A placement with no
 * tag is a window that leads nowhere. A portal is one way; two that name
 * each other's coordinate are a pair. Entering one offers a normal HOP (or a
 * route) to its destination: the work is paid as any move's.
 *
 * The box a walker enters (§1.20): the window's own vertices where it is
 * drawn, as a box along the cyberspace axes in whole gibsons, grown by one
 * gibson each way along its thinnest axis. A walker one gibson above a flat
 * pad is in it; one walking past the pad's edge is not; a step that jumps
 * clean across a thin ring's opening still passes through it.
 */

import { coordToXyz, estimateHopCost, type Plane } from 'cyberspace-core'
import { posed, ticksOf, toRender, type Ref, type ShardModel } from 'sno-core/shards'
import type { Pose } from 'sno-core/pose'
import { carriedTable, carriedModel, partMatrix, refKey, type Placed } from 'sno-core/parts'
import { projectCantorMs } from './calibration'
import type { Position } from './space'
import { parseCyberspaceLink } from './coordRoute'
import { originIsCorner } from './shardOrigin'

/** The payload field (DECK-0003 §1.20). */
export const PORTAL_FIELD = 'portal'

/** The placement tag (DECK-0003 §3.6). */
export const PORTAL_TAG = 'portal'

/** The longest label kept (§3.6). */
export const PORTAL_LABEL_MAX = 32

/** Whether a model is a portal surface: `portal` exactly `true` (§1.20 rule 23). */
export function isPortal(s: Pick<ShardModel, 'extra'> | null | undefined): boolean {
  if (!s) return false
  const top = (s as { portal?: unknown }).portal
  return (top !== undefined ? top : s.extra?.[PORTAL_FIELD]) === true
}

/** `s` marked as a portal surface, or unmarked: the field is written only as `true`, never `false`. */
export function withPortalFlag<T extends ShardModel>(s: T, on: boolean): T {
  if (isPortal(s) === on && (on ? s.extra?.[PORTAL_FIELD] === true : s.extra?.[PORTAL_FIELD] === undefined)) return s
  const { extra, ...rest } = s
  const kept = extra ? Object.entries(extra).filter(([k]) => k !== PORTAL_FIELD) : []
  if (on) kept.push([PORTAL_FIELD, true])
  return (kept.length ? { ...rest, extra: Object.fromEntries(kept) } : { ...rest }) as T
}

/** Where a placement's portals lead. */
export interface PortalTo {
  /** The coordinate, 64 lowercase hex: the plane is its lowest bit. */
  hex: string
  position: Position
  plane: Plane
  /** What the destination is called; empty for none. */
  label: string
}

/** A coordinate as the tag writes it, or null: exactly 64 hex, any case, read lowercase; nothing around it (§3.6, sno-reference.py read_portal_tag). */
export function readCoordHex(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const hex = raw.toLowerCase()
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null
}

/** A destination from its coordinate. */
export function portalTo(hex: string, label = ''): PortalTo {
  const { x, y, z, plane } = coordToXyz(BigInt('0x' + hex))
  return { hex, position: { x, y, z }, plane, label: cleanLabel(label) }
}

/** A label as kept: spaces folded, trimmed, at most PORTAL_LABEL_MAX Unicode code points (§3.6), so an emoji or a CJK name is never cut in half. */
export function cleanLabel(raw: string): string {
  return cutLabel(raw.replace(/\s+/g, ' ').trim()).trim()
}

/** `raw` cut to PORTAL_LABEL_MAX code points, as typed (the NAME field), nothing else changed. */
export function cutLabel(raw: string): string {
  const points = [...raw]
  return points.length <= PORTAL_LABEL_MAX ? raw : points.slice(0, PORTAL_LABEL_MAX).join('')
}

/**
 * The first `portal` tag of an item, read as the spec's reference reads it
 * (§3.6, sno-reference.py read_portal_tag): only the first, even malformed;
 * a destination that is not exactly a coordinate reads as no tag; the label
 * is cut to its first 32 code points as written, nothing folded or trimmed.
 */
export function readPortalTag(tags: readonly (readonly string[])[] | undefined): PortalTo | null {
  const t = tags?.find((x) => Array.isArray(x) && x[0] === PORTAL_TAG)
  if (!t) return null
  const hex = readCoordHex(t[1])
  if (!hex) return null
  return { ...portalTo(hex), label: typeof t[2] === 'string' ? cutLabel(t[2]) : '' }
}

/** The tag a placement carries: the label only when there is one. */
export function portalTag(to: Pick<PortalTo, 'hex' | 'label'>): string[] {
  const label = cleanLabel(to.label)
  return label ? [PORTAL_TAG, to.hex, label] : [PORTAL_TAG, to.hex]
}

/** `tags` with this portal tag in place of any other, or with none when `to` is null. */
export function withPortalTag(tags: readonly string[][], to: Pick<PortalTo, 'hex' | 'label'> | null): string[][] {
  const rest = tags.filter((t) => t[0] !== PORTAL_TAG)
  if (!to) return rest
  // Before NIP-70's `-`, which the item keeps last.
  const at = rest.findIndex((t) => t[0] === '-')
  const tag = portalTag(to)
  return at < 0 ? [...rest, tag] : [...rest.slice(0, at), tag, ...rest.slice(at)]
}

/**
 * A destination typed or pasted: a coordinate's 64 hex, or a /C/ link to one
 * (onosendai.tech/C/<hex>, C/<hex>, 0x<hex>), or a cyberspace: or
 * web+cyberspace: link to one. A prefix is a region, not a
 * place, so it is not a destination.
 */
export function parseDestination(text: string): string | null {
  // Typed or pasted, so the spaces around it go; a tag is read as written (readCoordHex).
  const t = text.trim()
  // A cyberspace: or web+cyberspace: link: a portal leads to a place, so only a whole coordinate.
  const link = parseCyberspaceLink(t)
  if (link) return link.kind === 'full' ? link.hex : null
  const m = /(?:^|\/)c\/([0-9a-f]+)\/?$/i.exec(t)
  return readCoordHex(m ? m[1] : t.replace(/^0x/i, ''))
}

/** How a placed object is looked up for a portal search: carried in the build, in the workshop, or fetched already. */
export type ModelLookup = (ref: Ref) => ShardModel | null | undefined

/** The deepest a build is followed (sno-core MAX_PART_DEPTH). */
const MAX_DEPTH = 4

/**
 * Whether a build holds a portal surface, itself or at any depth of its parts,
 * as far as `lookup` and the build's own table answer. What neither answers
 * counts as no portal.
 */
export function containsPortal(model: ShardModel, lookup: ModelLookup = () => null, author: string | null = model.author ?? null): boolean {
  return portalIn(model, lookup, author) === true
}

/**
 * containsPortal, saying also when it cannot know: true for a portal surface
 * found, false when every object the build places was in hand and none is
 * one, null when none was found but some object was not in hand.
 */
export function portalIn(model: ShardModel, lookup: ModelLookup = () => null, author: string | null = model.author ?? null): boolean | null {
  const table = carriedTable(model, author)
  const seen = new Set<string>()
  let unknown = false
  const walk = (m: ShardModel, depth: number): boolean => {
    if (isPortal(m)) return true
    // Past the deepest a reader follows, nothing is drawn: no window there.
    if (depth >= MAX_DEPTH || !m.refs || !m.parts?.length) return false
    for (const ref of m.refs) {
      const key = refKey(ref)
      if (seen.has(key)) continue
      seen.add(key)
      const child = (ref[0] === 'a' ? carriedModel(table, ref[1]) : null) ?? lookup(ref) ?? null
      if (!child) unknown = true
      else if (walk(child, depth + 1)) return true
    }
    return false
  }
  return walk(model, 0) ? true : unknown ? null : false
}

/** A portal window in the world: its box in whole gibsons, along the cyberspace axes. */
export interface PortalBox {
  lo: Position
  hi: Position
  /** The axis it is thinnest along, which the box was grown along: its window faces that way. */
  thin: 'x' | 'y' | 'z'
}

type V3 = [number, number, number]
type M4 = number[]

const IDENTITY: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** a × b, column-major 4x4 as three.js keeps them. */
function mul(a: M4, b: M4): M4 {
  const o = new Array<number>(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  }
  return o
}

function apply(m: M4, p: V3): V3 {
  return [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]) as V3
}

/** The bounds of a model's own vertices, in its render frame, in model units (sno-core toRender); null for none. */
function ownBounds(m: ShardModel): { min: V3; max: V3 } | null {
  if (m.vertices.length === 0) return null
  const min: V3 = [Infinity, Infinity, Infinity]
  const max: V3 = [-Infinity, -Infinity, -Infinity]
  for (const v of m.vertices) {
    const p = toRender(ticksOf(v))
    for (let k = 0; k < 3; k++) { if (p[k] < min[k]) min[k] = p[k]; if (p[k] > max[k]) max[k] = p[k] }
  }
  return { min, max }
}

/**
 * Every portal window of a build placed with its origin at `at` (the hidden
 * item's coordinate): the root itself when it is one, and every portal among
 * the objects it places (`placed`, as sno-core resolveParts gives them), each
 * through its placements. Its box from its own vertices only (§1.20).
 *
 * The root's render frame is cyberspace's with Z flipped (sno-core toRender),
 * in model units of 2^unit gibsons each; the box is floored and ceiled to
 * whole gibsons, then grown one gibson each way along its thinnest axis
 * (a tie goes to X, then Y, then Z). `pose`, for a shard snapped to the
 * Earth (`up`, dataspace, height 27 and up), is lib/pose.ts poseAt for its
 * place and spin, which turns the payload's frame into cyberspace axes: each
 * of the window's eight corners is turned by it before the box is taken.
 *
 * The root's own `origin` field (DECK-0003 §1.21) says where its origin is
 * drawn: from its gibson's centre, where a walker's point is too, or, for
 * "corner", from the gibson's low corner. The box holds the gibsons whose
 * walker's point is inside the window where it is drawn: from the centre,
 * gibson n's point is n gibsons from the origin, so the box runs from the
 * floor to the ceiling of the window's extent; from the corner, gibson n's
 * point is n + 1/2, so the box runs from the floor to one less than the
 * ceiling (review of #988, M1). A pad built on whole units then holds exactly
 * the gibsons it is drawn over, either way. A placed window follows its
 * root's origin, never its own, as everything a build places does.
 */
export function portalBoxes(root: ShardModel, placed: readonly Placed[], at: Position, pose?: Pose): PortalBox[] {
  const out: PortalBox[] = []
  const g = 2 ** root.unit
  // From the corner, the last gibson a window reaches into is one less than its ceiling (above).
  const top = originIsCorner(root) ? 1n : 0n
  const take = (m: ShardModel, matrix: M4): void => {
    const b = ownBounds(m)
    if (!b) return
    const min: V3 = [Infinity, Infinity, Infinity]
    const max: V3 = [-Infinity, -Infinity, -Infinity]
    for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) {
      const q = apply(matrix, [x, y, z])
      // Render frame back to the payload's (Z flips), where a pose turns a shape (sno-core flatten);
      // the pose then writes it in cyberspace axes, and without one the two frames are the same.
      const m: V3 = [q[0], q[1], -q[2]]
      const p = pose ? posed(m, pose) : m
      for (let k = 0; k < 3; k++) { if (p[k] < min[k]) min[k] = p[k]; if (p[k] > max[k]) max[k] = p[k] }
    }
    // In cyberspace axes now: model units to gibsons.
    const lo: V3 = [min[0] * g, min[1] * g, min[2] * g]
    const hi: V3 = [max[0] * g, max[1] * g, max[2] * g]
    const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]
    const k = size[0] <= size[1] && size[0] <= size[2] ? 0 : size[1] <= size[2] ? 1 : 2
    const f = (v: number, e: number): bigint => BigInt(Math.floor(v + 1e-9)) - BigInt(e)
    const c = (v: number, e: number): bigint => BigInt(Math.ceil(v - 1e-9)) - top + BigInt(e)
    out.push({
      lo: { x: at.x + f(lo[0], k === 0 ? 1 : 0), y: at.y + f(lo[1], k === 1 ? 1 : 0), z: at.z + f(lo[2], k === 2 ? 1 : 0) },
      hi: { x: at.x + c(hi[0], k === 0 ? 1 : 0), y: at.y + c(hi[1], k === 1 ? 1 : 0), z: at.z + c(hi[2], k === 2 ? 1 : 0) },
      thin: (['x', 'y', 'z'] as const)[k],
    })
  }
  const walk = (m: ShardModel, children: readonly Placed[], matrix: M4, depth: number): void => {
    if (isPortal(m)) take(m, matrix)
    if (depth >= MAX_DEPTH) return
    for (const p of children) {
      if (!p.model) continue
      walk(p.model, p.children, mul(matrix, partMatrix(p.part, m.unit, p.model.unit)), depth + 1)
    }
  }
  walk(root, placed, IDENTITY, 0)
  return out
}

/** Whether a point is in a box, edges included. */
export function inBox(p: Position, b: Pick<PortalBox, 'lo' | 'hi'>): boolean {
  return p.x >= b.lo.x && p.x <= b.hi.x && p.y >= b.lo.y && p.y <= b.hi.y && p.z >= b.lo.z && p.z <= b.hi.z
}

/**
 * Whether the straight move from `a` to `b` passes through a box (slabs, in
 * floats measured from the box's corner, so far coordinates stay exact enough:
 * a step is never longer than a hop a phone proves).
 */
export function passesThrough(a: Position, b: Position, box: Pick<PortalBox, 'lo' | 'hi'>): boolean {
  let t0 = 0
  let t1 = 1
  for (const k of ['x', 'y', 'z'] as const) {
    const lo = 0
    const hi = Number(box.hi[k] - box.lo[k])
    const p = Number(a[k] - box.lo[k])
    const d = Number(b[k] - a[k])
    if (d === 0) { if (p < lo || p > hi) return false; continue }
    let u = (lo - p) / d
    let v = (hi - p) / d
    if (u > v) [u, v] = [v, u]
    t0 = Math.max(t0, u)
    t1 = Math.min(t1, v)
    if (t0 > t1) return false
  }
  return true
}

/** Whether a walker that went from `prev` to `cur` entered the box: inside now, or passed through it (§1.20). */
export function entered(prev: Position | null, cur: Position, box: Pick<PortalBox, 'lo' | 'hi'>): boolean {
  if (inBox(cur, box)) return true
  return prev !== null && passesThrough(prev, cur, box)
}

/** The box's middle, in whole gibsons. */
export function boxCentre(b: Pick<PortalBox, 'lo' | 'hi'>): Position {
  return { x: (b.lo.x + b.hi.x) / 2n, y: (b.lo.y + b.hi.y) / 2n, z: (b.lo.z + b.hi.z) / 2n }
}

/** The straight-line distance between two places, in whole gibsons (bigint, exact past a double). */
export function gibsonsBetween(a: Position, b: Position): bigint {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z
  const sq = dx * dx + dy * dy + dz * dz
  if (sq < 2n) return sq
  // Integer square root (Newton).
  let x = BigInt(Math.floor(Math.sqrt(Number(sq))))
  if (x === 0n) x = 1n
  for (let i = 0; i < 64; i++) {
    const y = (x + sq / x) / 2n
    if (y >= x - 1n && y <= x + 1n) { x = y; break }
    x = y
  }
  while (x * x > sq) x--
  while ((x + 1n) * (x + 1n) <= sq) x++
  return x
}

/** What ENTER says the hop will take on this machine. */
export interface PortalEta {
  /** One hop reaches it within this machine's ceiling. */
  oneHop: boolean
  /** Its estimated seconds here, or null when not known (no benchmark yet, or a route). */
  seconds: number | null
}

/**
 * The hop's time on this machine: its four Cantor trees (X, Y, Z and the
 * terrain's), each at its height, from the benchmark (lib/calibration.ts).
 * Past the ceiling it is a route: steps, or HOSAKA, which the HOP's own
 * flow prices as it always does.
 */
export function portalEta(from: Position, to: Position, plane: Plane, ceiling: number, cantorMsByHeight: Record<number, number> | undefined): PortalEta {
  const e = estimateHopCost(from.x, from.y, from.z, to.x, to.y, to.z, plane, ceiling)
  if (e.exceedsLimit) return { oneHop: false, seconds: null }
  if (!cantorMsByHeight || Object.keys(cantorMsByHeight).length === 0) return { oneHop: true, seconds: null }
  const ms = [e.lcaX, e.lcaY, e.lcaZ, e.terrainK].reduce((sum, h) => sum + (h > 0 ? projectCantorMs(cantorMsByHeight, h) : 0), 0)
  return { oneHop: true, seconds: Number.isFinite(ms) ? ms / 1000 : null }
}

/** A short time for the ENTER card: "under 1 s", "4 s", "2 min". */
export function etaLabel(seconds: number | null): string | null {
  if (seconds === null) return null
  if (seconds < 1) return 'under 1 s'
  if (seconds < 90) return `${Math.round(seconds)} s`
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`
  return `${Math.round(seconds / 3600)} h`
}
