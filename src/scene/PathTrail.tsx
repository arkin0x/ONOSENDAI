/**
 * PathTrail.tsx - renders the chain as a line through cyberspace.
 *
 * Each segment connects consecutive committed positions. When the scene is
 * anchored on an earlier action, the trail up to that action is drawn in full
 * and what came after it is drawn faint: the chain is the same object, you are
 * just standing somewhere along it, and the faint part is where it goes next.
 *
 * A segment that ends on a move this device has not published yet (LOCAL, or
 * waiting for a relay) is drawn dashed and a little muted: the chain past
 * the last published action exists only here until it goes out (arkinox,
 * 2026-10-01). Publishing is in order, so that is always the chain's tail.
 * A spectated chain came from the relays and is drawn solid throughout.
 *
 * A game played on the chain is drawn apart (spec §8.11.7). Inside a virtual
 * bracket the identity does not move through cyberspace: the red trail holds
 * still at the place it entered (P, the entry's c), and the moves inside the
 * game are a pink line of their own (palette GAME), from each of the game's
 * actions that carries a coordinate to the next one that does. A bracket is
 * opaque to the base protocol (arkinox, 2026-10-07), so a game action may
 * carry no coordinate at all; it is skipped, not a gap or an error. The
 * entry does not move you and names no place in the game, so the pink line
 * starts at the first game action with a coordinate. It never joins the red
 * one, because nothing travelled between the two: the exit puts the
 * identity back at P, without a line.
 *
 * A broken chain stands at its last valid position (arkinox, 2026-10-07):
 * from the first broken action on, every position is that one, so the red
 * trail ends there and does not follow the actions no verifier accepts.
 *
 * The trail respects the plane on show (arkinox, 2026-10-15). Dataspace and
 * ideaspace share x, y and z, so a move in the other plane would draw right
 * over the moves in this one, and the trail could not say where you were.
 * Every vertex keeps the plane its action was in, and a vertex in the other
 * plane is drawn in that plane's dark color (palette TRAIL_IDEASPACE_DIM,
 * TRAIL_DATASPACE_DIM; GAME_DIM for a game's moves). A segment between the
 * planes, a plane flip, a ride landing in the other one, a spawn there,
 * blends from one end's color to the other's along its length. Everything
 * else about a line, solid or dashed, full or faint, is unchanged. A plane
 * switch only rewrites the color of each vertex where it stands
 * (paintTrail): the lines are not rebuilt, and nothing is measured again.
 *
 * A walk grows the trail where it stands (growTrail; owner's frame drops
 * while walking, 2026-12-03). Each line's buffers have room for the segments
 * to come and draw only those written (a draw range); a step writes its new
 * segment, a move the relays took moves from the dashed line to the solid one,
 * and only those segments are painted, measured and sent to the GPU (update
 * ranges). The trail is built whole only for what is not a walk at the head:
 * a new frame, history or BUILD's scrub, a chain replaced or reorganized,
 * another chain on show, or a move no longer published. What is drawn is the
 * same either way.
 *
 * How much of the chain is drawn is Settings' choice (store/trailSwitch.ts;
 * owner, 2026-12-14): the whole chain, its last 1,000 movements (the default),
 * or none. None mounts nothing below PathTrail itself: no line is built, no
 * action read off the chain and no frame callback runs. The last 1,000 read
 * and build only those, so the work is bounded by 1,000 whatever the chain's
 * length (scene/__tests__/trailMode.test.tsx counts it).
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, type InterleavedBufferAttribute } from 'three'
import type { Plane } from 'cyberspace-core'
import { useCyberspace } from '../store/useCyberspace'
import { useV1HopList } from '../hooks/useChainStop'
import { useBuilder } from '../store/useBuilder'
import { trailStart, useTrailMode, type TrailMode } from '../store/trailSwitch'
import { CONTINUOUS_SCALE_MIN, anchorCentre, originShift, placeCentre, type Position, type ViewAxes } from '../lib/space'
import { travelOffset } from '../lib/travel'
import { alignedOrigin } from '../store/useCyberspace'
import { statusReader } from '../lib/publishMap'
import { unsentOf } from '../lib/unsent'
import { knownPrefix } from '../lib/appendLineage'
import type { ActionEvent } from '../lib/events'
import { GAME, GAME_DIM, TRAIL_DATASPACE_DIM, TRAIL_IDEASPACE_DIM } from '../lib/palette'

/** The trail's red. */
const TRAIL_RED = '#ff0000'
/** The unpublished tail's red: the trail's own, a step toward grey. */
const LOCAL_RED = '#d94848'
/** Dash and gap along an unpublished segment, in render cells. */
const DASH = 0.32
const GAP = 0.22

/**
 * What one kind of line is drawn in: its own color in the plane on show, and
 * the color a move fades to while the other plane is, by the plane it was
 * made in. The colors are shared: read them, never change them.
 */
export interface TrailInk {
  own: Color
  other: readonly [Color, Color]
}
const ink = (own: string, dataspace: string, ideaspace: string): TrailInk =>
  ({ own: new Color(own), other: [new Color(dataspace), new Color(ideaspace)] })
export const TRAIL_INK = ink(TRAIL_RED, TRAIL_DATASPACE_DIM, TRAIL_IDEASPACE_DIM)
export const LOCAL_INK = ink(LOCAL_RED, TRAIL_DATASPACE_DIM, TRAIL_IDEASPACE_DIM)
export const GAME_INK = ink(GAME, GAME_DIM, GAME_DIM)

/** The color a vertex in `plane` is drawn in while `view` is the plane on show. */
export function trailColor(ink: TrailInk, plane: Plane, view: Plane): Color {
  return plane === view ? ink.own : ink.other[plane]
}

/**
 * One line of the trail: its segments, the plane of each vertex, and what it
 * is drawn in. The buffers may hold room for more segments than are drawn
 * (`count` vertices, the geometry's draw range), so a walk adds its new
 * segments where they go instead of building every line again
 * (growTrail).
 */
export interface TrailLine {
  geometry: BufferGeometry
  planes: Uint8Array
  ink: TrailInk
  /** Vertices drawn: two a segment. */
  count: number
  /** Dashed (the unpublished lines): its dashes are measured as segments are written (measureLine). */
  dashed: boolean
  /** Each vertex's distance along the line, as three's computeLineDistances adds it up (in doubles), for a dashed line. */
  dist: Float64Array | null
  /** The plane this line's colors were last painted for, and up to which vertex (paintTrail). */
  paintedFor: Plane | null
  paintedTo: number
}

/** The trail's lines, by how each is drawn, and whether the newest segment is unpublished. */
export interface Trail {
  walked: TrailLine | null
  ahead: TrailLine | null
  walkedLocal: TrailLine | null
  aheadLocal: TrailLine | null
  gameWalked: TrailLine | null
  gameAhead: TrailLine | null
  lastLocal: boolean
}

/** Where a game's move is, and in which plane. */
export interface GamePlace {
  position: Position
  plane: Plane
}

/** A game's move, by the action it ends on. */
export interface GameSegment { end: number; from: GamePlace; to: GamePlace }

export interface TrailInput {
  /** Every position of the chain, spawn first. */
  positions: Position[]
  /** The plane of each position, in the same order. */
  planes: Plane[]
  /** Which positions are only on this device. */
  local: boolean[]
  /**
   * Instead of `local`, when the positions only on this device are exactly
   * those from this index on (publishing is in order, so all but always):
   * read without a flag per position.
   */
  localFrom?: number
  /** With localFrom: the positions past the chain read (none, but for a moment) are not counted as only here. */
  localTo?: number
  /** The action the trail is drawn in full up to. */
  split: number
  /** A game's moves, by the action each ends on. */
  games: GameSegment[]
  /** Where a position is drawn. */
  centre: (p: Position) => [number, number, number]
}

/** Attributes three has sent to the GPU once: before that, the first upload sends all of it, and a range would only send part of it again later. */
const uploaded = new WeakSet<object>()
/** Attributes with too many ranges kept (nothing drawn for a while): sent whole at the next upload, and no range added until then. */
const sendWhole = new WeakSet<object>()

/** A line with room for `segments` segments, none drawn yet. */
function newLine(ink: TrailInk, dashed: boolean, segments: number): TrailLine {
  const geometry = new BufferGeometry()
  // The arrays themselves, not copies of them (Float32BufferAttribute copies).
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(segments * 6), 3))
  // Filled by paintTrail, before the first frame draws it.
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(segments * 6), 3))
  if (dashed) geometry.setAttribute('lineDistance', new BufferAttribute(new Float32Array(segments * 2), 1))
  for (const attr of Object.values(geometry.attributes)) (attr as BufferAttribute).onUpload(() => { uploaded.add(attr); sendWhole.delete(attr) })
  geometry.setDrawRange(0, 0)
  return { geometry, planes: new Uint8Array(segments * 2), ink, count: 0, dashed, dist: dashed ? new Float64Array(segments * 2) : null, paintedFor: null, paintedTo: 0 }
}

/** How many segments `line` has room for. */
const roomOf = (line: TrailLine): number => line.planes.length / 2

/**
 * `line`, or a bigger one holding the same segments (and colors) when it has
 * no room for `segments`: twice the room, so a long walk makes a new one
 * rarely. The old geometry is let go by the component (its GPU buffers with it).
 */
function roomFor(line: TrailLine, segments: number): TrailLine {
  if (segments <= roomOf(line)) return line
  const bigger = newLine(line.ink, line.dashed, Math.max(segments, roomOf(line) * 2, 16))
  const n = line.count
  ;(bigger.geometry.attributes.position.array as Float32Array).set((line.geometry.attributes.position.array as Float32Array).subarray(0, n * 3))
  ;(bigger.geometry.attributes.color.array as Float32Array).set((line.geometry.attributes.color.array as Float32Array).subarray(0, n * 3))
  bigger.planes.set(line.planes.subarray(0, n))
  if (line.dist && bigger.dist) {
    bigger.dist.set(line.dist.subarray(0, n))
    ;(bigger.geometry.attributes.lineDistance.array as Float32Array).set((line.geometry.attributes.lineDistance.array as Float32Array).subarray(0, n))
  }
  bigger.count = n
  bigger.paintedFor = line.paintedFor
  bigger.paintedTo = Math.min(line.paintedTo, n)
  bigger.geometry.setDrawRange(0, n)
  return bigger
}

/**
 * Mark part of an attribute for upload: only that part goes to the GPU, not
 * the whole line. Ranges kept while nothing is drawn (the trail hidden) are
 * folded into one whole upload rather than piling up.
 */
function changed(attr: BufferAttribute | InterleavedBufferAttribute, start: number, count: number): void {
  const a = attr as BufferAttribute
  if (count <= 0) return
  // Not sent yet: the first upload sends all of it (flagged anyway, which costs nothing then).
  // Already going whole: a range added now would make the upload send only that.
  if (!uploaded.has(a) || sendWhole.has(a)) { a.needsUpdate = true; return }
  if (a.updateRanges.length >= 32) { a.clearUpdateRanges(); sendWhole.add(a) } else a.addUpdateRange(start, count)
  a.needsUpdate = true
}

/** Write segment `s` of `line`: from `a` to `b`, in planes `pa` and `pb`. Not drawn or uploaded until settle. */
function putSegment(line: TrailLine, s: number, a: readonly number[], b: readonly number[], pa: Plane, pb: Plane): void {
  const v = line.geometry.attributes.position.array as Float32Array
  const o = s * 6
  v[o] = a[0]; v[o + 1] = a[1]; v[o + 2] = a[2]
  v[o + 3] = b[0]; v[o + 4] = b[1]; v[o + 5] = b[2]
  line.planes[s * 2] = pa
  line.planes[s * 2 + 1] = pb
}

/**
 * The dashes of `line` from segment `from` on: each vertex's distance along
 * the line, exactly as three's LineSegments.computeLineDistances adds them up
 * (doubles, from the float32 vertices), so the dashes fall where they always
 * did; only the segments that changed are measured and uploaded.
 */
export function measureLine(line: TrailLine, from: number): void {
  if (!line.dist) return
  const v = line.geometry.attributes.position.array as Float32Array
  const attr = line.geometry.attributes.lineDistance as BufferAttribute
  const out = attr.array as Float32Array
  const d = line.dist
  const start = Math.max(0, from) * 2
  for (let i = start; i < line.count; i += 2) {
    const o = i * 3
    const dx = v[o] - v[o + 3], dy = v[o + 1] - v[o + 4], dz = v[o + 2] - v[o + 5]
    d[i] = i === 0 ? 0 : d[i - 1]
    d[i + 1] = d[i] + Math.sqrt(dx * dx + dy * dy + dz * dz)
    out[i] = d[i]
    out[i + 1] = d[i + 1]
  }
  changed(attr, start, line.count - start)
}

/**
 * The line now holds `segments` segments, of which those from `from` on were
 * written: drawn up to there, uploaded from there, measured and painted again
 * from there.
 */
function settle(line: TrailLine, from: number, segments: number): void {
  line.count = segments * 2
  line.geometry.setDrawRange(0, line.count)
  const start = Math.max(0, Math.min(from, segments))
  changed(line.geometry.attributes.position, start * 6, (segments - start) * 6)
  if (line.dashed) measureLine(line, start)
  line.paintedTo = Math.min(line.paintedTo, start * 2)
}

const INKS = {
  walked: [TRAIL_INK, false], ahead: [TRAIL_INK, false], walkedLocal: [LOCAL_INK, true], aheadLocal: [LOCAL_INK, true],
  gameWalked: [GAME_INK, false], gameAhead: [GAME_INK, false],
} as const
type LineName = keyof typeof INKS
const LINE_NAMES = Object.keys(INKS) as LineName[]

/** Every line of a trail, drawn or not (growTrail keeps the empty ones for later). */
type Lines = Record<LineName, TrailLine>

/** Whether the position at `i` is only on this device. */
const localOf = (input: Pick<TrailInput, 'local' | 'localFrom' | 'localTo'>) =>
  input.localFrom !== undefined
    ? (i: number): boolean => i >= input.localFrom! && i < (input.localTo ?? Infinity)
    : (i: number): boolean => input.local[i] === true

/** The trail as drawn: each line, or null when it has nothing in it. */
function trailOf(lines: Lines, lastLocal: boolean): Trail {
  const shown = (l: TrailLine): TrailLine | null => (l.count > 0 ? l : null)
  return {
    walked: shown(lines.walked), ahead: shown(lines.ahead), walkedLocal: shown(lines.walkedLocal), aheadLocal: shown(lines.aheadLocal),
    gameWalked: shown(lines.gameWalked), gameAhead: shown(lines.gameAhead), lastLocal,
  }
}

/** Every line, built whole. `slack`: room for a walk to grow into without a new buffer at every step. */
function buildLines({ positions, planes, local, localFrom, localTo, split, games, centre }: TrailInput, slack: boolean): Lines {
  const isLocal = localOf({ local, localFrom, localTo })
  // The plane of a position the parsed chain has not caught up with yet is
  // the newest one it has: the store updates both together, so this is a
  // guard, not a case.
  const planeAt = (i: number): Plane => planes[i] ?? planes[planes.length - 1] ?? 0
  // A segment belongs to the action it ends on, i + 1.
  const segSet = (i: number): LineName => {
    const l = isLocal(i + 1)
    return i < split ? (l ? 'walkedLocal' : 'walked') : (l ? 'aheadLocal' : 'ahead')
  }
  const gameSet = (g: { end: number }): LineName => (g.end <= split ? 'gameWalked' : 'gameAhead')
  const counts: Record<LineName, number> = { walked: 0, ahead: 0, walkedLocal: 0, aheadLocal: 0, gameWalked: 0, gameAhead: 0 }
  for (let i = 0; i < positions.length - 1; i++) counts[segSet(i)]++
  for (const g of games) counts[gameSet(g)]++
  const room = (n: number): number => (slack ? Math.max(16, Math.ceil(n * 1.25)) : n)
  const lines = Object.fromEntries(LINE_NAMES.map((k) => [k, newLine(INKS[k][0], INKS[k][1], room(counts[k]))])) as Lines
  const at: Record<LineName, number> = { walked: 0, ahead: 0, walkedLocal: 0, aheadLocal: 0, gameWalked: 0, gameAhead: 0 }
  let here = positions.length > 0 ? centre(positions[0]) : null
  for (let i = 0; i < positions.length - 1; i++) {
    const next = centre(positions[i + 1])
    const k = segSet(i)
    putSegment(lines[k], at[k]++, here!, next, planeAt(i), planeAt(i + 1))
    here = next
  }
  for (const g of games) { const k = gameSet(g); putSegment(lines[k], at[k]++, centre(g.from.position), centre(g.to.position), g.from.plane, g.to.plane) }
  for (const k of LINE_NAMES) settle(lines[k], 0, at[k])
  return lines
}

/**
 * Build the trail's lines. Nothing here depends on the plane on show, so
 * switching it can never rebuild them: paintTrail colors them for it.
 */
export function buildTrail(input: TrailInput): Trail {
  // The newest segment, which rides the avatar below, is in whichever walked
  // set its action falls in.
  return trailOf(buildLines(input, false), localOf(input)(input.positions.length - 1))
}

/** A trail as growTrail keeps it: every line, and what it was made from, to tell what a change added. */
export interface GrownTrail {
  trail: Trail
  lines: Lines
  /** True when the trail was built whole this time (for tests and the bench). */
  rebuilt: boolean
  frame: unknown
  positions: Position[]
  planes: Plane[]
  /** How many planes there were when it was made: the component grows the array in place. */
  planesSeen: number
  games: GameSegment[]
  localFrom: number | undefined
  split: number
  gamesDrawn: number
}

/** Whether `next` begins with every element of `prev`, the same ones in the same order. */
function grownFrom<T>(prev: readonly T[], next: readonly T[]): boolean {
  if (next.length < prev.length) return false
  // Made by appending to `prev` (the store's positions and the chain's parse, lib/appendLineage.ts): no pass over the trail at every step.
  if (knownPrefix(prev, next)) return true
  for (let i = 0; i < prev.length; i++) if (next[i] !== prev[i]) return false
  return true
}

/**
 * The trail for `input`, made from `prev` where it can be: a walk at the
 * head adds its new segments to the lines where they stand (and a move the
 * relays took moves from the dashed line to the solid one), writing, uploading
 * and painting only those. Built whole, as buildTrail builds it, for
 * anything else: a new frame (a zoom, a turn of the axes, a long way from
 * where it was laid out), history or BUILD's scrub, a chain replaced or
 * reorganized, another identity's or a spectated chain, a game bracket
 * redrawn, or a move no longer published. The lines drawn are the same either
 * way, segment for segment in the same order, so the dashes fall where they
 * did (owner's frame drops while walking, 2026-12-03: every landing rebuilt
 * and uploaded every segment of a 39,000-action trail).
 */
export function growTrail(prev: GrownTrail | null, input: TrailInput & { frame: unknown }): GrownTrail {
  const { positions, planes, games, localFrom, split, centre, frame } = input
  const n = positions.length
  const whole = (): GrownTrail => {
    const lines = buildLines(input, true)
    return { trail: trailOf(lines, localOf(input)(n - 1)), lines, rebuilt: true, frame, positions, planes, planesSeen: input.localTo === n ? planes.length : -1, games, localFrom, split, gamesDrawn: games.length }
  }
  if (!prev || prev.frame !== frame || localFrom === undefined || prev.localFrom === undefined) return whole()
  const n0 = prev.positions.length
  // At the head before and after: nothing drawn ahead.
  if (split !== n - 1 || prev.split !== n0 - 1 || n < 2 || n0 < 2) return whole()
  // The chain read and the positions in step (the store sets them together): a moment out of step is built whole.
  if (input.localTo !== n || planes.length !== n || prev.planesSeen !== n0) return whole()
  // The same planes and game moves, only grown (the component keeps them so), and the same positions, only grown.
  if (planes !== prev.planes || games !== prev.games || games.length < prev.gamesDrawn || localFrom < prev.localFrom) return whole()
  if (!grownFrom(prev.positions, positions)) return whole()
  if (n === n0 && localFrom === prev.localFrom && games.length === prev.gamesDrawn) return prev
  const planeAt = (i: number): Plane => planes[i] ?? planes[planes.length - 1] ?? 0
  const seg = (line: TrailLine, s: number, i: number): void => putSegment(line, s, centre(positions[i]), centre(positions[i + 1]), planeAt(i), planeAt(i + 1))
  // Segment i ends on position i + 1: solid while that is published, dashed after.
  const solidTo = (from: number, len: number): number => Math.max(0, Math.min(from - 1, len - 1))
  const w0 = solidTo(prev.localFrom, n0), w = solidTo(localFrom, n)
  const lines = { ...prev.lines }
  // Solid: segments [0, w). The last one drawn before is written again, since
  // its end rode the avatar (the frame loop below); then the new ones.
  lines.walked = roomFor(lines.walked, w)
  const wFrom = Math.max(0, w0 - 1)
  for (let i = wFrom; i < w; i++) seg(lines.walked, i, i)
  settle(lines.walked, wFrom, w)
  // Dashed: segments [w, n - 1). The same start: its last one again and the new
  // ones; a new start (the relays took some): all of it, which is the backlog.
  const local = n - 1 - w
  lines.walkedLocal = roomFor(lines.walkedLocal, local)
  const lFrom = w === w0 ? Math.max(0, n0 - 2 - w0) : 0
  for (let s = lFrom; s < local; s++) seg(lines.walkedLocal, s, w + s)
  settle(lines.walkedLocal, lFrom, local)
  // A game's new moves.
  const g0 = prev.gamesDrawn
  lines.gameWalked = roomFor(lines.gameWalked, games.length)
  for (let k = g0; k < games.length; k++) { const g = games[k]; putSegment(lines.gameWalked, k, centre(g.from.position), centre(g.to.position), g.from.plane, g.to.plane) }
  settle(lines.gameWalked, g0, games.length)
  return { trail: trailOf(lines, localFrom <= n - 1), lines, rebuilt: false, frame, positions, planes, planesSeen: planes.length, games, localFrom, split, gamesDrawn: games.length }
}

/** Every geometry a grown trail holds, drawn or not: what the component lets go of once none of it is in use. */
export function grownGeometries(g: GrownTrail | null): BufferGeometry[] {
  return g ? LINE_NAMES.map((k) => g.lines[k].geometry) : []
}

/**
 * Move the newest vertex of `line` (the end of the segment that rides the
 * avatar) to x, y, z: that vertex alone is uploaded, and for a dashed line
 * only its last segment measured again.
 */
export function rideVertex(line: TrailLine, x: number, y: number, z: number): void {
  const n = line.count * 3
  if (n < 3) return
  const attr = line.geometry.attributes.position
  const arr = attr.array as Float32Array
  arr[n - 3] = x
  arr[n - 2] = y
  arr[n - 1] = z
  changed(attr, n - 3, 3)
  if (line.dashed) measureLine(line, line.count / 2 - 1)
}

/** A game's moves, within one bracket, from each game action that carries a coordinate to the next one that does. */
type GameScan = { bracketId: string; at: GamePlace } | null
function scanGames(chain: readonly ActionEvent[], from: number, last: GameScan, out: GameSegment[]): GameScan {
  for (let i = Math.max(1, from); i < chain.length; i++) {
    const b = chain[i]
    if (b.role === 'enter' || b.role === 'exit') { last = null; continue }
    if (b.role !== 'virtual' || !b.bracketId || !b.declared) continue
    if (last && last.bracketId === b.bracketId) out.push({ end: i, from: last.at, to: b.declared })
    last = { bracketId: b.bracketId, at: b.declared }
  }
  return last
}

/** What the trail reads off the chain: each action's plane and the game moves, kept so a chain that only grew adds to them. */
export interface ChainReads {
  chain: readonly ActionEvent[]
  planes: Plane[]
  games: GameSegment[]
  scan: GameScan
}

const sameGame = (a: GameSegment, b: GameSegment): boolean =>
  a.end === b.end && a.from.position === b.from.position && a.to.position === b.to.position && a.from.plane === b.from.plane && a.to.plane === b.to.plane

/**
 * The planes and game moves of `chain`. A chain that only grew (a walk's
 * step) adds its new actions to the arrays in hand, in place. Any other
 * chain is read whole, and when what it reads begins with what was in hand
 * (a chain whose actions were slimmed, lib/slimEvent.ts) the arrays in hand
 * are kept and grown, so the trail is not built again for it (growTrail
 * tells a grown array by its identity).
 */
export function readChain(prev: ChainReads | null, chain: readonly ActionEvent[]): ChainReads {
  if (prev && grownFrom(prev.chain, chain)) {
    for (let i = prev.chain.length; i < chain.length; i++) prev.planes.push(chain[i].plane)
    const scan = scanGames(chain, prev.chain.length, prev.scan, prev.games)
    return { chain, planes: prev.planes, games: prev.games, scan }
  }
  const planes = chain.map((a) => a.plane)
  const games: GameSegment[] = []
  const scan = scanGames(chain, 1, null, games)
  if (!prev) return { chain, planes, games, scan }
  let keepPlanes = prev.planes.length <= planes.length
  for (let i = 0; keepPlanes && i < prev.planes.length; i++) if (prev.planes[i] !== planes[i]) keepPlanes = false
  let keepGames = prev.games.length <= games.length
  for (let i = 0; keepGames && i < prev.games.length; i++) if (!sameGame(prev.games[i], games[i])) keepGames = false
  if (keepPlanes) for (let i = prev.planes.length; i < planes.length; i++) prev.planes.push(planes[i])
  if (keepGames) for (let i = prev.games.length; i < games.length; i++) prev.games.push(games[i])
  return { chain, planes: keepPlanes ? prev.planes : planes, games: keepGames ? prev.games : games, scan }
}

/** Which positions of your own chain are only on this device: from an index on, or one flag each. */
export interface LocalRead { flags: boolean[]; from?: number; to?: number }

/**
 * Read off the kept backlog of what no relay has (lib/unsent.ts), not a
 * status per action: publishing is in order, so the backlog is the chain's
 * last actions, and the trail needs only where they start. A backlog that is
 * not the chain's tail (it does not happen, but nothing here may assume it)
 * is read one flag per action, as before.
 */
export function readLocal(prev: LocalRead | null, chain: readonly ActionEvent[], unsent: readonly { id: string }[], status: (id: string) => string | undefined): LocalRead {
  const from = chain.length - unsent.length
  let tail = from >= 0
  for (let j = 0; tail && j < unsent.length; j++) if (chain[from + j].id !== unsent[j].id) tail = false
  if (tail) return prev && prev.from === from && prev.to === chain.length ? prev : { flags: [], from, to: chain.length }
  const flags = sameFlags(prev && prev.from === undefined ? prev.flags : null, chain.map((a) => status(a.id) !== 'ok'))
  return prev && prev.from === undefined && prev.flags === flags ? prev : { flags }
}

/** Every line a trail has. */
export function trailLines(t: Trail): TrailLine[] {
  return [t.walked, t.ahead, t.walkedLocal, t.aheadLocal, t.gameWalked, t.gameAhead].filter((l): l is TrailLine => l !== null)
}

/**
 * Color a line for the plane on show. The color attribute is rewritten where
 * it stands, never replaced, and nothing is allocated. A plane switch
 * paints every vertex; otherwise only those written since the last paint
 * (a walk's new segments), and only they are uploaded.
 */
export function paintTrail(line: TrailLine, view: Plane): void {
  const attr = line.geometry.attributes.color as BufferAttribute
  const arr = attr.array as Float32Array
  const from = line.paintedFor === view ? line.paintedTo : 0
  for (let i = from; i < line.count; i++) {
    const c = trailColor(line.ink, line.planes[i] as Plane, view)
    arr[i * 3] = c.r
    arr[i * 3 + 1] = c.g
    arr[i * 3 + 2] = c.b
  }
  line.paintedFor = view
  line.paintedTo = line.count
  // The drawn part only, even for a whole repaint: the buffer's room past it holds nothing.
  changed(attr, from * 3, (line.count - from) * 3)
}

interface Props {
  axes: ViewAxes
  scaleExp: number
}

/**
 * The frame the trail's vertices are laid out in: the render origin of the
 * landing it was made at (`ref`), with every position's place in it kept
 * (`centres`), and the trail drawn shifted by how far the render origin has
 * moved since (trailShift). A landing re-anchors render space by whole
 * cells, so every vertex would move by the same whole number of cells: each
 * position's place was worked out again from its BigInt coordinates on every
 * landing and every change of what is published, the whole chain each time,
 * and on a 2,600-action chain that was a long task per step of a WALK
 * (owner's phone, 2026-11-21). Now only a new position is worked out, and a
 * landing moves one group. Below CONTINUOUS_SCALE_MIN every place is a whole
 * number of cells, so a vertex plus its shift is exactly the number the old
 * layout drew, and on screen the same place to within float32 rounding of the
 * group's move (TRAIL_FRAME_MAX_CELLS); above it, where places are not whole
 * cells, there is no reuse and every layout is made afresh, as before. A
 * chain loaded or merged anew, a spectated chain and history hand over new
 * position objects, which are worked out once each, as they always were.
 */
export interface TrailFrame {
  ref: Position
  scaleExp: number
  axes: ViewAxes
  centres: WeakMap<Position, [number, number, number]>
}

/**
 * The farthest, in cells, the origin may move from a frame's before a new one
 * is made. The group's move and the camera's both reach the GPU as float32,
 * and near the avatar they cancel to small numbers carrying rounding of about
 * the move times 2^-24: at 2^12 cells that is under a thousandth of a cell,
 * and it covers any WALK (review).
 */
export const TRAIL_FRAME_MAX_CELLS = 1 << 12

/** How far the trail is drawn shifted: from its frame's origin to the render origin now, in cells, per screen axis. */
export function trailShift(frame: TrailFrame, origin: Position): [number, number, number] {
  return originShift(frame.ref, origin, frame.scaleExp, frame.axes).map((v) => v + 0) as [number, number, number]
}

/** `prev` while it still fits (same zoom and axes, whole cells, near enough); else a new frame at `origin`. */
export function trailFrame(prev: TrailFrame | null, origin: Position, scaleExp: number, axes: ViewAxes): TrailFrame {
  if (prev && scaleExp < CONTINUOUS_SCALE_MIN && prev.scaleExp === scaleExp && prev.axes === axes) {
    const d = trailShift(prev, origin)
    if (d.every((v) => Number.isInteger(v) && Math.abs(v) <= TRAIL_FRAME_MAX_CELLS)) return prev
  }
  return { ref: origin, scaleExp, axes, centres: new WeakMap() }
}

/** A position's place in `frame`, worked out once per position object. */
export function frameCentre(frame: TrailFrame, p: Position): [number, number, number] {
  let c = frame.centres.get(p)
  if (!c) { c = placeCentre(p, frame.ref, frame.scaleExp, frame.axes); frame.centres.set(p, c) }
  return c
}

/** `next`, or `prev` when every entry is the same: a change of status that flips no position rebuilds nothing. */
function sameFlags(prev: boolean[] | null, next: boolean[]): boolean[] {
  if (!prev || prev.length !== next.length) return next
  for (let i = 0; i < next.length; i++) if (prev[i] !== next[i]) return next
  return prev
}

/**
 * Nothing to draw, in the trail's own geometry layout (positions and a color
 * per vertex): what TrailWarmup draws its materials on.
 */
const WARM_GEOMETRY = (() => {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3))
  g.setAttribute('color', new Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3))
  g.setDrawRange(0, 0)
  return g
})()

/**
 * The trail's kinds of line, drawn with nothing in them while there is no
 * trail yet, or none of it unpublished. A new player has no trail until their
 * first hop lands, and then
 * the unpublished dashed line's program was compiled inside the landing
 * frame, which it held for 200 to 430 ms (headless, 2026-11-12,
 * scripts/hop-probe.mjs): the frame the glide was meant to start in. Drawn
 * in the scene's own pass (its render target, its fog), with the trail's own
 * options, so three compiles exactly the programs the trail will use, early;
 * lib/keepPrograms keeps them. An empty draw range draws no pixel.
 */
function TrailWarmup(): JSX.Element {
  return (
    <>
      <lineSegments geometry={WARM_GEOMETRY} frustumCulled={false}>
        <lineBasicMaterial vertexColors linewidth={2} toneMapped={false} />
      </lineSegments>
      <lineSegments geometry={WARM_GEOMETRY} frustumCulled={false}>
        <lineBasicMaterial vertexColors transparent opacity={0.22} toneMapped={false} />
      </lineSegments>
      <lineSegments geometry={WARM_GEOMETRY} frustumCulled={false}>
        <lineDashedMaterial vertexColors dashSize={DASH} gapSize={GAP} transparent opacity={0.7} toneMapped={false} />
      </lineSegments>
    </>
  )
}

/**
 * The trail as Settings has it (store/trailSwitch.ts). Off, nothing else is
 * mounted, so nothing of the trail runs. A change of mode mounts the trail
 * afresh (its lines let go), so no line or read is carried from one mode's
 * slice of the chain to the other's.
 */
export function PathTrail(props: Props): JSX.Element | null {
  const mode = useTrailMode()
  if (mode === 'off') return null
  return <ChainTrail key={mode} {...props} mode={mode} />
}

function ChainTrail({ axes, scaleExp, mode }: Props & { mode: Exclude<TrailMode, 'off'> }): JSX.Element | null {
  const ownHistory = useCyberspace((s) => s.positionHistory)
  const spectate = useCyberspace((s) => s.spectate)
  const anchor = useCyberspace((s) => s.anchor)
  // The plane on show, which the scene's terrain and avatars follow too: the
  // head's at the head, the explored action's in history, the view's in a view.
  const viewPlane = useCyberspace((s) => s.anchorPlane)
  const exploreIndex = useCyberspace((s) => s.exploreIndex)
  const focus = useCyberspace((s) => s.focus)
  // BUILD mode stands the scene on the build cursor, and the chain on show
  // is drawn there in place, split at the action the CHAIN chip aimed at
  // (arkinox, 2026-10-08), the way history splits it at the explored one.
  const building = useBuilder((s) => s.active)
  const scrub = useBuilder((s) => s.scrub)
  const placed = building && focus?.drive === true
  const events = useCyberspace((s) => s.events)
  const published = useCyberspace((s) => s.published)

  // Whose trail: the spectated avatar's chain, else your own. A spectated
  // chain a proof the relay's rules reject stops is drawn up to where they
  // stand, every position from the stop on there, as your own positionHistory
  // is (store focusStand; owner, 2026-11-13). The 5.13 list's arrival can
  // settle that, so it reads the trail again.
  const v1List = useV1HopList()
  // The last 1,000 movements (store/trailSwitch.ts): from `start` on, and
  // every index below counted from there. 0 for the whole chain, and for a
  // chain no longer than that, which is then drawn exactly as the whole one.
  const start = trailStart(spectate ? spectate.actions.length : ownHistory.length, mode)
  const positionHistory = useMemo(
    () => {
      if (!spectate) return start > 0 ? ownHistory.slice(start) : ownHistory
      const s = useCyberspace.getState()
      return spectate.actions.slice(start).map((a, i) => s.focusStand(start + i)?.position ?? a.position)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spectate, ownHistory, v1List, start],
  )
  const split = ((placed ? scrub : exploreIndex) ?? start + positionHistory.length - 1) - start
  // Which positions are only on this device: your own chain's actions whose
  // events have not been published. The chain is parsed once per change by
  // the store; positionHistory is its positions in the same order.
  // A status change that publishes nothing new ('queued' to 'sending') keeps the same flags, and the same trail.
  // Where that starts, off the kept backlog (readLocal), not a status per action.
  const lastLocal = useRef<LocalRead | null>(null)
  const local = useMemo(() => {
    if (spectate) return { flags: [] } as LocalRead
    const s = useCyberspace.getState()
    if (start > 0) {
      // Only the last 1,000: what of them is unpublished, read off them alone.
      const status = statusReader(published)
      const recent = s.focusChain().slice(start)
      lastLocal.current = readLocal(lastLocal.current, recent, recent.filter((a) => status(a.id) !== 'ok'), status)
    } else {
      lastLocal.current = readLocal(lastLocal.current, s.focusChain(), unsentOf(events, published), statusReader(published))
    }
    return lastLocal.current
  }, [spectate, events, published, start])
  // The plane each position is in, from the same chain in the same order,
  // and the game segments: within one bracket, from each game action that
  // carries a coordinate to the next one that does, skipping those without,
  // indexed by the action a segment ends on, like the trail's. A walk's step
  // adds to them (readChain).
  const lastReads = useRef<ChainReads | null>(null)
  const reads = useMemo(() => {
    const chain = useCyberspace.getState().focusChain()
    lastReads.current = readChain(lastReads.current, start > 0 ? chain.slice(start) : chain)
    return lastReads.current
  }, [spectate, events, start])

  // The render origin, and the frame the trail is laid out in (TrailFrame):
  // a landing moves the origin by whole cells and keeps the frame.
  const origin = alignedOrigin(anchor, scaleExp)
  const frameRef = useRef<TrailFrame | null>(null)
  const frame = useMemo(() => {
    frameRef.current = trailFrame(frameRef.current, origin, scaleExp, axes)
    return frameRef.current
    // origin.x/y/z stand in for origin, whose identity changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin.x, origin.y, origin.z, scaleExp, axes])
  const shift = useMemo(() => trailShift(frame, origin),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [frame, origin.x, origin.y, origin.z])

  const grown = useRef<GrownTrail | null>(null)
  const trail = useMemo(() => {
    if (positionHistory.length < 2) { grown.current = null; return null }
    // All three axes. The trail used to map right and up only and pin depth to a
    // constant, so it drew a flat shadow of a 3D path: every out-axis hop
    // collapsed to nothing, and rotating the view changed which axis was being
    // flattened, so the shape changed with the view. placeCentre, matching
    // the cursor and the avatar, so a segment ends where its gibson is drawn:
    // cell centres below the continuous range, true positions in it, where a
    // trail across the whole cube would otherwise fold onto eight corners.
    // In the trail's frame, each position worked out once (frameCentre).
    // A walk at the head adds its segments to the lines where they stand;
    // anything else builds them whole (growTrail).
    grown.current = growTrail(grown.current, {
      positions: positionHistory, planes: reads.planes, local: local.flags, localFrom: local.from, localTo: local.to,
      split, games: reads.games, centre: (p) => frameCentre(frame, p), frame,
    })
    return grown.current.trail
  }, [positionHistory, reads, frame, split, local])
  // Where the avatar stands, for the head-riding vertex below, in the trail's frame.
  const head = useMemo(() => {
    const at = anchorCentre(anchor, scaleExp, axes)
    return [at[0] - shift[0], at[1] - shift[1], at[2] - shift[2]] as [number, number, number]
  }, [anchor, scaleExp, axes, shift])
  // A geometry no line holds any more (built whole again, or grown into a
  // bigger one) lets its GPU buffers go; all of them when the trail goes.
  const inUse = useRef<BufferGeometry[]>([])
  useEffect(() => {
    const now = grownGeometries(grown.current)
    for (const g of inUse.current) if (!now.includes(g)) g.dispose()
    inUse.current = now
  }, [trail])
  useEffect(() => () => { for (const g of inUse.current) g.dispose() }, [])
  // Colored for the plane on show when built, and again in place when the
  // plane changes. Before paint, so a switch never shows a frame of the old
  // colors and a new trail never shows one of black.
  useLayoutEffect(() => {
    if (trail) for (const line of trailLines(trail)) paintTrail(line, viewPlane)
  }, [trail, viewPlane])
  // Dashes are laid along each dashed line's length: measured as its
  // segments are written (measureLine), and again for the last one when its
  // riding vertex moves. Three's computeLineDistances measured the whole line
  // into a new array each time.

  // The newest segment ends on the avatar, which is drawn trailing behind its
  // committed cell for a moment after a commit. Left alone, the trail would
  // reach the destination while you were still visibly travelling to it, so the
  // line would lead you there. Its final vertex rides the same offset, from
  // the same place the avatar stands. Only at the head: in history nothing is
  // travelling.
  const lastVertex = useRef<{ line: TrailLine; count: number } | null>(null)
  useFrame(() => {
    if (exploreIndex !== null || spectate || focus !== null) return
    const riding = trail?.lastLocal ? trail.walkedLocal : trail?.walked
    if (!riding) return
    const arr = riding.geometry.attributes.position.array as Float32Array
    // The drawn part: the buffer has room past it for the segments to come.
    const n = riding.count * 3
    if (n < 3) return
    // As float32, as the array stores them, so an unmoved vertex compares equal.
    const x = Math.fround(head[0] + travelOffset.x), y = Math.fround(head[1] + travelOffset.y), z = Math.fround(head[2] + travelOffset.z)
    // Only when the riding vertex moved. Rewritten every frame, the dashed
    // trail was re-measured every frame too, and three's
    // computeLineDistances allocates a new array the length of the line each
    // time: 30 MB a minute of garbage on a 2,000-action LOCAL trail with the
    // avatar standing still (measured 2026-10-13).
    const last = lastVertex.current
    if (last && last.line === riding && last.count === riding.count && arr[n - 3] === x && arr[n - 2] === y && arr[n - 1] === z) return
    lastVertex.current = { line: riding, count: riding.count }
    // That vertex alone is uploaded, not the whole line every frame of a glide.
    rideVertex(riding, x, y, z)
  })

  // A focus view (a hyperspace stop, EARTH, a shard) anchors the scene far
  // from the chain, and the head-riding vertex above would pin the trail's
  // last point to the render origin: a red line from your history straight
  // into whatever is being viewed. The avatar hides under a focus; its trail
  // does too.
  // BUILD mode's view is the exception: it frames the chain at its true
  // place, and the riding vertex above stands down under any focus.
  if (!trail) return focus === null ? <TrailWarmup /> : null
  if (focus !== null && !placed) return null

  // Each line's color is per vertex (paintTrail), so the materials are white.
  // Laid out in the trail's frame, drawn shifted to the render origin now.
  return (
    <group position={shift}>
      {/* A trail with nothing unpublished yet (a returning player's) has
          not drawn the dashed line this session: its first move would
          compile it in the landing frame. */}
      {!trail.walkedLocal && <TrailWarmup />}
      {trail.walked && (
        <lineSegments geometry={trail.walked.geometry} frustumCulled={false}>
          <lineBasicMaterial vertexColors linewidth={2} toneMapped={false} />
        </lineSegments>
      )}
      {trail.ahead && (
        <lineSegments geometry={trail.ahead.geometry} frustumCulled={false}>
          <lineBasicMaterial vertexColors transparent opacity={0.22} toneMapped={false} />
        </lineSegments>
      )}
      {/* Not published yet: dashed and a little muted. */}
      {trail.walkedLocal && (
        <lineSegments geometry={trail.walkedLocal.geometry} frustumCulled={false}>
          <lineDashedMaterial vertexColors dashSize={DASH} gapSize={GAP} transparent opacity={0.7} toneMapped={false} />
        </lineSegments>
      )}
      {trail.aheadLocal && (
        <lineSegments geometry={trail.aheadLocal.geometry} frustumCulled={false}>
          <lineDashedMaterial vertexColors dashSize={DASH} gapSize={GAP} transparent opacity={0.18} toneMapped={false} />
        </lineSegments>
      )}
      {/* Moves inside a game: never travel, so never red. */}
      {trail.gameWalked && (
        <lineSegments geometry={trail.gameWalked.geometry} frustumCulled={false}>
          <lineBasicMaterial vertexColors transparent opacity={0.85} toneMapped={false} />
        </lineSegments>
      )}
      {trail.gameAhead && (
        <lineSegments geometry={trail.gameAhead.geometry} frustumCulled={false}>
          <lineBasicMaterial vertexColors transparent opacity={0.2} toneMapped={false} />
        </lineSegments>
      )}
    </group>
  )
}
