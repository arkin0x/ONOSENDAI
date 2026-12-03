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
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, type LineSegments } from 'three'
import type { Plane } from 'cyberspace-core'
import { useCyberspace } from '../store/useCyberspace'
import { useV1HopList } from '../hooks/useChainStop'
import { useBuilder } from '../store/useBuilder'
import { CONTINUOUS_SCALE_MIN, anchorCentre, originShift, placeCentre, type Position, type ViewAxes } from '../lib/space'
import { travelOffset } from '../lib/travel'
import { alignedOrigin } from '../store/useCyberspace'
import { statusReader } from '../lib/publishMap'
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

/** One line of the trail: its segments, the plane of each vertex, and what it is drawn in. */
export interface TrailLine {
  geometry: BufferGeometry
  planes: Uint8Array
  ink: TrailInk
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

export interface TrailInput {
  /** Every position of the chain, spawn first. */
  positions: Position[]
  /** The plane of each position, in the same order. */
  planes: Plane[]
  /** Which positions are only on this device. */
  local: boolean[]
  /** The action the trail is drawn in full up to. */
  split: number
  /** A game's moves, by the action each ends on. */
  games: Array<{ end: number; from: GamePlace; to: GamePlace }>
  /** Where a position is drawn. */
  centre: (p: Position) => [number, number, number]
}

/**
 * Build the trail's lines. Nothing here depends on the plane on show, so
 * switching it can never rebuild them: paintTrail colors them for it.
 */
export function buildTrail({ positions, planes, local, split, games, centre }: TrailInput): Trail {
  // Filled straight into typed arrays sized first, each position placed once:
  // the trail is rebuilt at every landing of a walk, and pushing every
  // segment's numbers into growing arrays, then copying them, made a few
  // megabytes of garbage a landing on a long chain (owner's phone diag,
  // 2026-11-22).
  type Lines = { n: number; v: Float32Array; p: Uint8Array; at: number; ink: TrailInk }
  const set = (ink: TrailInk): Lines => ({ n: 0, v: new Float32Array(0), p: new Uint8Array(0), at: 0, ink })
  const sets = {
    walked: set(TRAIL_INK), ahead: set(TRAIL_INK), walkedLocal: set(LOCAL_INK), aheadLocal: set(LOCAL_INK),
    gameWalked: set(GAME_INK), gameAhead: set(GAME_INK),
  }
  // The plane of a position the parsed chain has not caught up with yet is
  // the newest one it has: the store updates both together, so this is a
  // guard, not a case.
  const planeAt = (i: number): Plane => planes[i] ?? planes[planes.length - 1] ?? 0
  // A segment belongs to the action it ends on, i + 1.
  const segSet = (i: number): Lines => {
    const isLocal = local[i + 1] === true
    return i < split ? (isLocal ? sets.walkedLocal : sets.walked) : (isLocal ? sets.aheadLocal : sets.ahead)
  }
  const gameSet = (g: { end: number }): Lines => (g.end <= split ? sets.gameWalked : sets.gameAhead)

  for (let i = 0; i < positions.length - 1; i++) segSet(i).n++
  for (const g of games) gameSet(g).n++
  for (const s of Object.values(sets)) { s.v = new Float32Array(s.n * 6); s.p = new Uint8Array(s.n * 2) }

  const put = (s: Lines, a: readonly number[], b: readonly number[], pa: Plane, pb: Plane): void => {
    const o = s.at * 6
    s.v[o] = a[0]; s.v[o + 1] = a[1]; s.v[o + 2] = a[2]
    s.v[o + 3] = b[0]; s.v[o + 4] = b[1]; s.v[o + 5] = b[2]
    s.p[s.at * 2] = pa
    s.p[s.at * 2 + 1] = pb
    s.at++
  }
  let here = positions.length > 0 ? centre(positions[0]) : null
  for (let i = 0; i < positions.length - 1; i++) {
    const next = centre(positions[i + 1])
    put(segSet(i), here!, next, planeAt(i), planeAt(i + 1))
    here = next
  }
  for (const g of games) put(gameSet(g), centre(g.from.position), centre(g.to.position), g.from.plane, g.to.plane)

  const make = (s: Lines): TrailLine | null => {
    if (s.n === 0) return null
    const geometry = new BufferGeometry()
    // The arrays themselves, not copies of them (Float32BufferAttribute copies).
    geometry.setAttribute('position', new BufferAttribute(s.v, 3))
    // Filled by paintTrail, before the first frame draws it.
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(s.v.length), 3))
    return { geometry, planes: s.p, ink: s.ink }
  }
  return {
    walked: make(sets.walked), ahead: make(sets.ahead), walkedLocal: make(sets.walkedLocal), aheadLocal: make(sets.aheadLocal),
    gameWalked: make(sets.gameWalked), gameAhead: make(sets.gameAhead),
    // The newest segment, which rides the avatar below, is in whichever walked
    // set its action falls in.
    lastLocal: local[positions.length - 1] === true,
  }
}

/** Every line a trail has. */
export function trailLines(t: Trail): TrailLine[] {
  return [t.walked, t.ahead, t.walkedLocal, t.aheadLocal, t.gameWalked, t.gameAhead].filter((l): l is TrailLine => l !== null)
}

/**
 * Color a line for the plane on show. The color attribute is rewritten where
 * it stands, never replaced, and nothing is allocated, so a plane switch
 * costs one pass over the vertices and an upload.
 */
export function paintTrail(line: TrailLine, view: Plane): void {
  const attr = line.geometry.attributes.color
  const arr = attr.array as Float32Array
  for (let i = 0; i < line.planes.length; i++) {
    const c = trailColor(line.ink, line.planes[i] as Plane, view)
    arr[i * 3] = c.r
    arr[i * 3 + 1] = c.g
    arr[i * 3 + 2] = c.b
  }
  attr.needsUpdate = true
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

export function PathTrail({ axes, scaleExp }: Props): JSX.Element | null {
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
  // Off from the Chain panel's switch (arkinox, 2026-10-01); read with the
  // other hooks so the early return below stays after every one of them.
  const showTrail = useCyberspace((s) => s.showTrail)
  const events = useCyberspace((s) => s.events)
  const published = useCyberspace((s) => s.published)

  // Whose trail: the spectated avatar's chain, else your own. A spectated
  // chain a proof the relay's rules reject stops is drawn up to where they
  // stand, every position from the stop on there, as your own positionHistory
  // is (store focusStand; owner, 2026-11-13). The 5.13 list's arrival can
  // settle that, so it reads the trail again.
  const v1List = useV1HopList()
  const positionHistory = useMemo(
    () => {
      if (!spectate) return ownHistory
      const s = useCyberspace.getState()
      return spectate.actions.map((a, i) => s.focusStand(i)?.position ?? a.position)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spectate, ownHistory, v1List],
  )
  const split = (placed ? scrub : exploreIndex) ?? positionHistory.length - 1
  // Which positions are only on this device: your own chain's actions whose
  // events have not been published. The chain is parsed once per change by
  // the store; positionHistory is its positions in the same order.
  // A status change that publishes nothing new ('queued' to 'sending') keeps the same flags, and the same trail.
  const lastLocal = useRef<boolean[] | null>(null)
  const local = useMemo(() => {
    if (spectate) return [] as boolean[]
    const status = statusReader(published)
    lastLocal.current = sameFlags(lastLocal.current, useCyberspace.getState().focusChain().map((a) => status(a.id) !== 'ok'))
    return lastLocal.current
  }, [spectate, events, published])
  // The plane each position is in, from the same chain in the same order.
  const planes = useMemo(() => useCyberspace.getState().focusChain().map((a) => a.plane), [spectate, events])
  // The game segments: within one bracket, from each game action that
  // carries a coordinate to the next one that does, skipping those without.
  // Indexed by the action a segment ends on, like the trail's.
  const gameSegments = useMemo(() => {
    const chain = useCyberspace.getState().focusChain()
    const out: Array<{ end: number; from: GamePlace; to: GamePlace }> = []
    let last: { bracketId: string; at: GamePlace } | null = null
    for (let i = 1; i < chain.length; i++) {
      const b = chain[i]
      if (b.role === 'enter' || b.role === 'exit') { last = null; continue }
      if (b.role !== 'virtual' || !b.bracketId || !b.declared) continue
      if (last && last.bracketId === b.bracketId) out.push({ end: i, from: last.at, to: b.declared })
      last = { bracketId: b.bracketId, at: b.declared }
    }
    return out
  }, [spectate, events])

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

  const trail = useMemo(() => {
    if (positionHistory.length < 2) return null
    // All three axes. The trail used to map right and up only and pin depth to a
    // constant, so it drew a flat shadow of a 3D path: every out-axis hop
    // collapsed to nothing, and rotating the view changed which axis was being
    // flattened, so the shape changed with the view. placeCentre, matching
    // the cursor and the avatar, so a segment ends where its gibson is drawn:
    // cell centres below the continuous range, true positions in it, where a
    // trail across the whole cube would otherwise fold onto eight corners.
    // In the trail's frame, each position worked out once (frameCentre).
    return buildTrail({ positions: positionHistory, planes, local, split, games: gameSegments, centre: (p) => frameCentre(frame, p) })
  }, [positionHistory, planes, frame, split, local, gameSegments])
  // Where the avatar stands, for the head-riding vertex below, in the trail's frame.
  const head = useMemo(() => {
    const at = anchorCentre(anchor, scaleExp, axes)
    return [at[0] - shift[0], at[1] - shift[1], at[2] - shift[2]] as [number, number, number]
  }, [anchor, scaleExp, axes, shift])
  // Rebuilt on every hop and re-anchor; the old buffers go with it.
  useEffect(() => () => {
    if (trail) for (const line of trailLines(trail)) line.geometry.dispose()
  }, [trail])
  // Colored for the plane on show when built, and again in place when the
  // plane changes. Before paint, so a switch never shows a frame of the old
  // colors and a new trail never shows one of black.
  useLayoutEffect(() => {
    if (trail) for (const line of trailLines(trail)) paintTrail(line, viewPlane)
  }, [trail, viewPlane])
  // Dashes are laid along each line's length, which three measures per
  // vertex; measured when a dashed line mounts or is rebuilt, and again when
  // its riding vertex moves. Keyed on the trail, so the ref is called again
  // for a rebuild and for nothing else: an inline callback is a new one every
  // render, and re-measured both lines on any re-render at all, a plane
  // switch included.
  const walkedLocalLine = useRef<LineSegments | null>(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const measureWalkedLocal = useCallback((line: LineSegments | null): void => { walkedLocalLine.current = line; line?.computeLineDistances() }, [trail])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const measureDashes = useCallback((line: LineSegments | null): void => { line?.computeLineDistances() }, [trail])

  // The newest segment ends on the avatar, which is drawn trailing behind its
  // committed cell for a moment after a commit. Left alone, the trail would
  // reach the destination while you were still visibly travelling to it, so the
  // line would lead you there. Its final vertex rides the same offset, from
  // the same place the avatar stands. Only at the head: in history nothing is
  // travelling.
  const lastVertex = useRef<Float32Array | null>(null)
  useFrame(() => {
    if (exploreIndex !== null || spectate || focus !== null) return
    const riding = trail?.lastLocal ? trail.walkedLocal : trail?.walked
    const attr = riding?.geometry.attributes.position
    if (!attr) return
    const arr = attr.array as Float32Array
    const n = arr.length
    if (n < 3) return
    // As float32, as the array stores them, so an unmoved vertex compares equal.
    const x = Math.fround(head[0] + travelOffset.x), y = Math.fround(head[1] + travelOffset.y), z = Math.fround(head[2] + travelOffset.z)
    // Only when the riding vertex moved. Rewritten every frame, the dashed
    // trail was re-measured every frame too, and three's
    // computeLineDistances allocates a new array the length of the line each
    // time: 30 MB a minute of garbage on a 2,000-action LOCAL trail with the
    // avatar standing still (measured 2026-10-13).
    if (lastVertex.current === arr && arr[n - 3] === x && arr[n - 2] === y && arr[n - 1] === z) return
    lastVertex.current = arr
    arr[n - 3] = x
    arr[n - 2] = y
    arr[n - 1] = z
    attr.needsUpdate = true
    if (trail?.lastLocal) walkedLocalLine.current?.computeLineDistances()
  })

  // A focus view (a hyperspace stop, EARTH, a shard) anchors the scene far
  // from the chain, and the head-riding vertex above would pin the trail's
  // last point to the render origin: a red line from your history straight
  // into whatever is being viewed. The avatar hides under a focus; its trail
  // does too.
  // BUILD mode's view is the exception: it frames the chain at its true
  // place, and the riding vertex above stands down under any focus.
  if (!trail) return showTrail && focus === null ? <TrailWarmup /> : null
  if ((focus !== null && !placed) || !showTrail) return null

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
        <lineSegments geometry={trail.walkedLocal.geometry} frustumCulled={false} ref={measureWalkedLocal}>
          <lineDashedMaterial vertexColors dashSize={DASH} gapSize={GAP} transparent opacity={0.7} toneMapped={false} />
        </lineSegments>
      )}
      {trail.aheadLocal && (
        <lineSegments geometry={trail.aheadLocal.geometry} frustumCulled={false} ref={measureDashes}>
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
