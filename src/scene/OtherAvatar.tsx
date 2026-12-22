/**
 * OtherAvatar.tsx: someone else's avatar in the field, a target's or a
 * passer-by's, drawn the one way both lists draw it.
 *
 * Two things were added here (arkinox, 2026-10-11, looking at his agent's new
 * avatar next to him). A tap on the avatar opens their profile card
 * (PersonModal) with a spinning preview of the shard and COPY TO WORKSHOP:
 * the tap lands on a TapTarget measured from what is drawn, the same target
 * world shards use, so it takes its turn among the scene's other taps by
 * distance and stops the tap from also toggling the controls. And the group
 * that holds the shape is registered by pubkey (lib/targets drawnAvatars) so
 * the projector can put the HUD's name and picture under the avatar's real
 * bounds instead of its cell's corner.
 *
 * And it glides when they move (arkinox, 2026-10-12: "if I'm not spectating
 * XOR, there is no LERP when he moves, which makes his movement actions hard
 * to follow"). It used to be drawn wherever the feed last put it, so a move
 * was a teleport. Now a change of their true position starts the same glide
 * your own avatar takes (lib/avatarLerp.ts AvatarLerp, AVATAR_LERP_MS): the
 * group is drawn at its new place plus an offset that starts at the old place
 * and decays to zero. Only their own move glides; your hop moves everybody's
 * render coordinates, and since the offset is relative, that shift is applied
 * whole as the rest of the world's is.
 *
 * And it faces the way it went (arkinox, 2026-11-26: "can you fix where
 * other people's avatars always face the black sun regardless of their
 * movements?"). Each move of theirs seen here, from where they stood to
 * where they stand, is their heading, as your own chain's last move is
 * yours: PATH along it, UPRIGHT about your view's up and kept on a move
 * straight up or down (lib/facing.ts seeMove, seenTurn). Standing still
 * keeps the last heading; before any move they stand at rest, as before. A
 * new heading turns in over TURN_MS along the shorter way round
 * (lib/turnEase.ts); a view turn snaps with the world. Cyberspace TV hands
 * its own turn from the tape (TvLayer), which eases the same way.
 *
 * And its name sits over the top of what it wears (owner, 2026-11-30, of
 * Cyberspace TV: "it's overlapping people with custom avatars taller than 1
 * gibson"): the shard's box, measured once per model, projected through the
 * drawn group each frame, the name a few pixels over its highest corner on
 * screen (lib/avatarNameLabel.ts). The marker's name keeps its place; until
 * a shard arrives the marker is what is drawn, so the name moves once.
 *
 * In build mode it dims while it stands between the camera and the build
 * cursor, as a shard does, and a tap passes through it then (BuildOccluders;
 * arkinox, 2026-11-09). It registers only while the Builder is on: anywhere
 * else an avatar is never see-through (AvatarShape, DECK-0003 §3.3).
 *
 * With `live` (live state, step 1, 2026-12-21; lib/live/viewer.ts) the place,
 * the turn and the size come from it instead, stepped once a frame by whoever
 * made it, and none of the glide above is drawn; the moves are still noted
 * (seeMove), for when it goes. Left out, nothing here is any different; taken
 * away, they stand as they were last drawn and turn with their next move.
 */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Quaternion, type Group, type Material, type Object3D, type Vector3 } from 'three'
import { AVATAR_LERP_MS, AvatarLerp, glideMsFor, stepOf, walkStepsBetween, type Vec3 } from '../lib/avatarLerp'
import { renderDirection, type Position } from '../lib/space'
import { useCyberspace } from '../store/useCyberspace'
import { REST_FLOOR } from '../store/walkWalls'
import { easeRest, restShift, useRestDrop } from './useRestDrop'
import { drawnAvatars } from '../lib/targets'
import { yawOnly } from '../lib/avatarEye'
import { NO_MOVES, keepSeen, seeMove, seenOf, seenTurn, type SeenMoves } from '../lib/facing'
import { TurnEase } from '../lib/turnEase'
import { useAvatarFace } from '../store/avatarFace'
import { usePersonCard } from '../store/usePersonCard'
import { AvatarShape } from './AvatarShape'
import { liftOf, useAvatarDrawn } from './avatarLift'
import { NAME_OVER_MARKER, avatarNamePoints } from '../lib/avatarNameLabel'
import { fadeMaterial, useAvatarOccluder } from './BuildOccluders'
import { LivePlace, liveTurn } from './live/livePlace'
import type { Drawn } from '../lib/live/viewer'
import { TapTarget } from './TapTarget'
import { WorldLabel, type LabelClear } from './WorldLabel'

interface Props {
  pubkey: string
  color: string
  center: [number, number, number]
  /** Their true position: a change of it is a move, and glides. */
  position: Position
  /**
   * When the action that put them at `position` was signed, unix seconds,
   * when the caller knows it. A move that follows the one before it closely
   * (a walk, which now publishes every 10 s while it keeps moving) glides over
   * the time between the two, at an even pace (lib/avatarLerp.ts glideMsFor);
   * left out, every move glides in AVATAR_LERP_MS, as before.
   */
  movedAt?: number | null
  /** The type of the action that put them at `position` (lib/events.ts ActionType), when known: only a walk's glides at its pace. */
  movedKind?: string | null
  /** The longest that glide may take, ms: Cyberspace TV's screen time between two moves (lib/tv/director.ts MAX_STEP_S). */
  glideCapMs?: number
  /** Where a position is drawn in the current render frame (lib/space placeCentre). */
  place: (p: Position) => Vec3
  /**
   * The turn to face, when the caller knows it: Cyberspace TV, from the tape.
   * Left out, as everywhere else, the avatar faces the way its own moves
   * seen here went (seeMove).
   */
  turn?: Quaternion
  /** Their newest action is a spawn: the move to it is a respawn, which faces nothing, not a heading. */
  spawned?: boolean
  label: string
  labelOpacity: number
  /** Whether a tap opens their card; false on Cyberspace TV, where nothing on screen takes a tap. */
  tappable?: boolean
  /** The shape's size, read each frame, 0 to 1: Cyberspace TV grows a spawning avatar from a point. */
  size?: () => number
  /** Its own shape at any zoom, never the marker (Cyberspace TV). */
  keepShape?: boolean
  /** The name label's size, CSS px before labelShrink: larger on Cyberspace TV, read from across a room. */
  labelPx?: number
  /**
   * The zoom `place` draws at, when a change of it mid-glide should rescale
   * the glide rather than leave it in the old zoom's cells: Cyberspace TV,
   * which zooms while its avatars move (lib/tv/zoom.ts). Left out, as
   * everywhere else, a glide is never touched by a zoom.
   */
  scaleExp?: number
  /**
   * Cyberspace TV's TERRAIN walker (lib/tv/terrainGlide.ts GroundGlide):
   * moves the drawn point, glide included, up or down onto the ground under
   * it each frame. Left out everywhere else.
   */
  rise?: { apply: (p: Vector3) => void }
  /** What live state draws of them now: the same object every frame, filled in place (lib/live/viewer.ts). */
  live?: Drawn
}

/** A worn shape's name is measured from its origin, its feet (lib/avatarNameLabel.ts). */
const ORIGIN: [number, number, number] = [0, 0, 0]

export function OtherAvatar({ pubkey, color, center, position, movedAt = null, movedKind = null, glideCapMs, place, turn, spawned = false, label, labelOpacity, tappable = true, size, keepShape = false, labelPx = 11, scaleExp, rise, live }: Props): JSX.Element {
  const drawn = useRef<Group>(null)
  const placed = useRef<Group>(null)
  const lerp = useRef(new AvatarLerp())
  const out = useRef<Vec3>([0, 0, 0])
  const last = useRef<Position>(position)
  // When the move before this one was signed (movedAt), for the walk's glide.
  const lastAt = useRef<number | null>(movedAt)
  // The step the move before read as (stepOf): this one's is taken no coarser than it. Null before any: the first
  // move's own step, so a walker zoomed out glides from its first move.
  const lastStep = useRef<number | null>(null)
  const zoomWas = useRef(scaleExp)
  // The moves of theirs seen here (kept by pubkey across being drawn and
  // not, lib/facing.ts seenOf), and the turn the shape is easing into.
  const seen = useRef<SeenMoves>(seenOf(pubkey))
  const ease = useRef<TurnEase | null>(null)
  if (ease.current === null) ease.current = new TurnEase()
  const aimed = useRef<{ seen: SeenMoves; turn: Quaternion | undefined; face: string; view: Quaternion } | null>(null)
  // Whether the shape still has to be written: while a turn is under way, and once more as it lands.
  const unsettled = useRef(true)
  /** The drop a move left with, and how far its glide had to go (render cells): apply blends the drop along it. */
  const dropFrom = useRef<number | null>(null)
  const glideLen = useRef(0)
  const dropNow = useRef<number | null>(null)
  // Its key among what may block the build cursor, only while the Builder is
  // on; unique to this one drawing, since two lists may draw the same pubkey.
  const id = useId()
  const { occluder, dim } = useAvatarOccluder(`${pubkey}:${id}`, drawn)
  // Before the move's effect below, so a move landing in the same commit as
  // a zoom adds its own offset (in the new zoom's cells) to a glide already
  // put in them.
  useLayoutEffect(() => {
    const was = zoomWas.current
    zoomWas.current = scaleExp
    if (was !== undefined && scaleExp !== undefined && was !== scaleExp) lerp.current.rescale(2 ** (was - scaleExp))
  }, [scaleExp])
  const moveKey = `${position.x},${position.y},${position.z}`
  // A layout effect, so the glide is registered before a frame can draw the
  // avatar at its new place with no offset: that frame was the avatar
  // flashing at its destination before travelling there.
  useLayoutEffect(() => {
    const old = last.current
    last.current = position
    if (old.x === position.x && old.y === position.y && old.z === position.z) return
    seen.current = spawned ? NO_MOVES : seeMove(seenOf(pubkey), old, position, useCyberspace.getState().axes())
    keepSeen(pubkey, seen.current)
    const was = place(old)
    // A walk's moves come every few seconds: each glides over the time since the one before (glideMsFor), else AVATAR_LERP_MS.
    const since = movedAt !== null && lastAt.current !== null ? (movedAt - lastAt.current) * 1000 : null
    lastAt.current = movedAt
    // Only a walk-like move (a hop or sidestep, at a walk's speed or under) glides that slowly (glideMsFor), its speed
    // in the walker's own steps, the step no coarser than the move before's (walkStepsBetween): a HOP whose length
    // happens to be a large power of two never reads as a step or two of a walk.
    const dx = position.x - old.x, dy = position.y - old.y, dz = position.z - old.z
    const glide = glideMsFor(since, walkStepsBetween(dx, dy, dz, lastStep.current ?? undefined), movedKind)
    lastStep.current = stepOf(dx, dy, dz)
    const now = performance.now()
    lerp.current.move([was[0] - center[0], was[1] - center[1], was[2] - center[2]], now, now, glideCapMs !== undefined ? Math.min(glide, Math.max(AVATAR_LERP_MS, glideCapMs)) : glide)
    // The height it leaves with, blended onto the new one as the glide goes (apply).
    dropFrom.current = dropNow.current
    glideLen.current = Math.hypot(was[0] - center[0], was[1] - center[1], was[2] - center[2])
    // place and center are read at the moment of the move on purpose, as
    // Travel reads its frame: a zoom mid-glide must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveKey])
  // Their origin stands on the surface under their gibson, else on its
  // floor, as yours does, the icosahedron lifted onto it (useRestDrop,
  // useAvatarLift; arkinox, 2026-11-17). Not on Cyberspace TV (`scaleExp`
  // given), whose frame and zoom are its own: drawn there as before.
  const tv = scaleExp !== undefined
  const plane = useCyberspace((st) => st.plane)
  const zoom = useCyberspace((st) => st.scaleExp)
  const dropTo = useRestDrop(tv ? null : position, plane, zoom)
  const drawnAs = useAvatarDrawn(pubkey, keepShape)
  const lift = liftOf(drawnAs)
  // A worn shape's name sits over the shape's own top on screen, its box
  // measured once per model (lib/avatarNameLabel.ts); the marker's where it
  // always was. The same object while the shard and its scale hold.
  const namePoints = avatarNamePoints(drawnAs.shard, drawnAs.draw)
  const nameClear = useMemo<LabelClear | undefined>(() => (namePoints ? { object: drawn, points: namePoints } : undefined), [namePoints])
  const dropAt = useRef<number | null>(null)
  // PATH or UPRIGHT, from the shape they wear (DECK-0003 §1.18).
  const face = useAvatarFace(pubkey)
  const livePlace = useRef<LivePlace | null>(null)
  const [fading, setFading] = useState(false)
  const wasLive = useRef(false)
  const applyLive = (g: Group, l: Drawn): void => {
    wasLive.current = true
    const axes = useCyberspace.getState().axes()
    livePlace.current ??= new LivePlace()
    livePlace.current.put(g, l, { center, position, scaleExp: scaleExp ?? zoom, axes, lift, drop: dropTo.current })
    const d = drawn.current
    if (!d) return
    liveTurn(l.turn, axes, face, d.quaternion)
    d.scale.setScalar(Math.max(1e-4, l.size))
    d.visible = l.size > 0.001 && l.opacity > 0.001
    if (l.opacity < 1 !== fading) setFading(l.opacity < 1)
    if (fading) d.traverse((o: Object3D) => {
      const m = (o as { material?: Material | Material[] }).material
      if (m) for (const one of Array.isArray(m) ? m : [m]) fadeMaterial(one, l.opacity)
    })
  }
  const apply = (): void => {
    const g = placed.current
    if (!g) return
    if (live) { applyLive(g, live); return }
    if (wasLive.current) endLive()
    const now = performance.now()
    turnShape(now)
    const o = lerp.current.offset(now, out.current)
    g.position.set(center[0] + o[0], center[1] + o[1], center[2] + o[2])
    if (!tv) {
      // A move under way goes from the height it left with to the new one as
      // it glides, so a walker on a slope keeps its feet on it; at rest it settles.
      const left = Math.hypot(o[0], o[1], o[2])
      if (dropNow.current === null) dropNow.current = dropTo.current
      else if (left > 1e-3 && dropFrom.current !== null && glideLen.current > 1e-9) {
        const t = Math.min(1, Math.max(0, 1 - left / glideLen.current))
        dropNow.current = dropFrom.current + (dropTo.current - dropFrom.current) * t
      } else dropNow.current = easeRest(dropNow.current, dropTo.current, dropAt.current === null ? 0 : (now - dropAt.current) / 1000)
      dropAt.current = now
      const up = renderDirection(useCyberspace.getState().axes(), 'y')
      const k = restShift(lift, dropNow.current, zoom)
      g.position.x += up[0] * k
      g.position.y += up[1] * k
      g.position.z += up[2] * k
    }
    // A TV TERRAIN walker keeps its feet on the blocks it crosses (lib/tv/terrainGlide.ts).
    if (rise) rise.apply(g.position)
    if (size && drawn.current) drawn.current.scale.setScalar(Math.max(1e-4, size()))
  }
  // Live state has gone back to the chain, and is drawn where the chain has them: only the turn it left is kept.
  function endLive(): void {
    wasLive.current = false
    const d = drawn.current
    if (d) { d.visible = true; d.scale.setScalar(1); ease.current!.snap(d.quaternion.clone()) }
    aimed.current = { seen: seen.current, turn, face, view: useCyberspace.getState().view }
    unsettled.current = false
    lerp.current.clear()
    dropNow.current = dropTo.current
    if (fading) setFading(false)
  }
  // On every commit as well as every frame, so the group is never left at
  // the origin or at a stale center between a render and the next frame.
  useLayoutEffect(apply)
  useFrame(apply)
  useEffect(() => {
    const g = drawn.current
    if (!g) return
    drawnAvatars[pubkey] = g
    return () => { if (drawnAvatars[pubkey] === g) delete drawnAvatars[pubkey] }
  }, [pubkey])
  // The heading to face, worked out again only when what it comes from
  // changes: a move seen, a new turn from the caller, a new face, a view turn.
  // The first heading, a view turn or a new facing mode (their shape loading)
  // snaps; a new move or a new turn from the caller turns in.
  function turnShape(now: number): void {
    const d = drawn.current
    if (!d) return
    const s = useCyberspace.getState()
    const was = aimed.current
    const e = ease.current!
    if (!was || was.seen !== seen.current || was.turn !== turn || was.face !== face || was.view !== s.view) {
      // UPRIGHT (DECK-0003 §1.18): a caller's turn laid level about your
      // view's up, render +Y, so they stand on their feet on your screen
      // however the compass has turned the world. Idempotent on a turn
      // already level; seenTurn lays its own.
      const target = turn ? (face === 'upright' ? yawOnly(turn, new Quaternion()) : turn) : seenTurn(seen.current, s.axes(), face)
      if (!was || was.view !== s.view || was.face !== face) e.snap(target)
      else e.aim(target, now)
      aimed.current = { seen: seen.current, turn, face, view: s.view }
      unsettled.current = true
    }
    if (!unsettled.current) return
    e.at(now, d.quaternion)
    unsettled.current = e.turning(now)
  }
  return (
    <group ref={placed}>
      <group ref={drawn}>
        <AvatarShape pubkey={pubkey} color={color} keepShape={keepShape} dim={dim} fades={fading} />
      </group>
      {tappable && <TapTarget measure={drawn} occluder={occluder} onTap={() => usePersonCard.getState().open(pubkey)} />}
      {/* Keyed by which rule places it: WorldLabel lifts its text itself under `clear` and leaves it lifted when `clear` goes. */}
      <WorldLabel key={nameClear ? 'shape' : 'marker'} text={label} color={color} at={nameClear ? ORIGIN : [0, tv ? NAME_OVER_MARKER : NAME_OVER_MARKER - restShift(lift, REST_FLOOR, zoom), 0]} clear={nameClear} align="center" px={labelPx} opacity={labelOpacity} />
    </group>
  )
}
