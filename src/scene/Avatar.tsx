/**
 * Avatar.tsx — you.
 *
 * A red wireframe icosahedron marks your position in cyberspace. Same shape as
 * Onosendai v1.
 *
 * It sits at the origin, which is its own aligned cell, so the gibson point for
 * that cell falls at the exact centre of the mesh. It previously carried a 0.1
 * lift on the out axis, which floated it above a flat plane and, once the scene
 * became a volume, simply pushed it off its own gibson.
 *
 * The one exception to sitting at the origin is a commit, where it is drawn
 * trailing behind its committed cell and catches up over a few hundred
 * milliseconds. See travel.ts for why the animation lives here rather than in
 * the coordinate.
 *
 * From CONTINUOUS_SCALE_MIN up the origin is no longer where you stand: the
 * scene places everything at its true position there, you included, so the
 * avatar stands at its own sub-cell offset inside the origin's cell
 * (anchorCentre), which is [0, 0, 0] at every finer zoom (arkinox,
 * 2026-10-01).
 *
 * BUILD mode is the other exception (arkinox, 2026-10-08). The scene there
 * stands on the build cursor, not on an avatar, and the avatar of the chain
 * on show is drawn at its true place relative to the build cursor's field,
 * so you can build near it: yours at your true head, always, and a
 * spectated one at the action the CHAIN chip last aimed at, or its head
 * (lib/buildCursor.ts avatarInBuild).
 *
 * VIEW is drawn the same way (owner, 2026-12-03: "I should be able to see my
 * avatar in VIEW mode and not a 'YOU' hud pointer"): the scene stands on the
 * view's cursor and you stand at your true head in it, and after HOP HERE you
 * glide from where you were to where you landed (scene/Travel.tsx), as a hop
 * from your head glides, while the camera stays VIEW's.
 *
 * A tap on it opens its card, as a tap on anyone else's does (arkinox,
 * 2026-10-12: "let's make the avatar tap work on the current user too! it
 * will be cool to see our own avatar spin"): PersonModal with the avatar
 * turning, COPY TO WORKSHOP without credit, and no TARGET or SPECTATE, since
 * it is you. While spectating, the avatar drawn here is theirs, and so is
 * the card. Your avatar stands where the cursor, the shard you are in, the
 * stop you board from and the planet you landed on all are, so its target
 * yields (TapTarget `yields`): any of those under the same tap keeps it, and
 * the avatar takes only the taps that would otherwise have toggled the
 * controls.
 *
 * WALK is first person (arkinox, 2026-10-13): the camera is inside the
 * avatar, so the avatar is drawn at the eye (lib/walkEye.ts), out ahead of
 * the chain with the steps you have pressed, and seen from within: a shard's
 * backs are culled, so its appendages show and its inside does not, and the
 * plain icosahedron, which is all inside, is not drawn. While the proofs are
 * behind, a faint outline stands where you really are. No tap target: the
 * camera is in it.
 *
 * VIEW behind you (owner, 2026-12-21; store/followView.ts) is WALK seen from
 * outside: once the camera is clear of you the whole avatar is drawn, the
 * icosahedron too, turned the way you look, "Hide avatar in WALK" or not.
 * A tap on it opens your card, whatever is behind it: it stands clear of the
 * eye there, so it is only what is nearer that has the tap first. A captured
 * mouse points at nothing, so its click is no tap on you.
 *
 * The outline never comes to you (arkinox, 2026-10-13). It eases from one
 * proven step to the next while the chain is behind, which keeps it behind
 * the eye, but the step that catches the chain up lands where the camera is,
 * and gliding there put it across the view, in front of you. So that last
 * landing leaves it where it stood, one step back, and it fades out there
 * (GHOST_FADE_MS). The next step pressed brings it back at your proven head
 * at once, with no glide from wherever it last was. Driven per frame from
 * the store (lib/walkGhost.ts), not from React, so a landing cannot draw
 * one frame of it at the new head before a re-render hides it.
 *
 * The outline is behind Settings > Chain settling, off by default (owner,
 * 2026-12-02; store/chainSettleSwitch.ts). Off, it is not mounted and its
 * frame work is skipped; on, it is exactly as above.
 *
 * In build mode it dims while it stands between the camera and the build
 * cursor, as shards and other avatars do, and a tap passes through it then
 * (BuildOccluders; arkinox, 2026-11-09). Only while the Builder is on: an
 * avatar is otherwise never see-through (AvatarShape, DECK-0003 §3.3).
 *
 * The avatar you spectate stands as everybody else does (owner, 2027-01-01: a
 * spectator far away saw him upright, his head in the Mossweave ceiling he
 * stood on upside down, under no Aurora). While they are live and you watch
 * their newest move, where and how they stand is live state's, drawn the one
 * way OtherAvatar draws everybody live (live/livePlace.ts drawLive: their feet,
 * their front and their up, a wall's, a ceiling's or a well's). Otherwise on
 * the surface under them, or on the Mossweave wall or ceiling their chain
 * position is against, feet on the face and turned to stand on it, as
 * Cyberspace TV reads it (spectateSurface.ts, lib/facing.ts standingTurn,
 * useRestDrop.ts AvatarRest).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { avatarDrawn } from '../lib/avatarDrawn'
import { Group, Material, Vector3, type Quaternion } from 'three'
import { facingTurn, headingPair, standingTurn } from '../lib/facing'
import { anchorCentre, GRID_RADIUS, placeCentre, renderDirection, type AxisDirection, type Position } from '../lib/space'
import { REST_FLOOR } from '../store/walkWalls'
import { upOf } from '../lib/walkDown'
import { groundWellUpRender } from '../store/groundWell'
import { walkerUpTurned } from './wellRoll'
import { walkDown } from '../store/useWalk'
import { AvatarRest, easeRest, restShift, upOfAxis, useRestDrop } from './useRestDrop'
import { useLiveOf } from '../store/liveState'
import { LivePlace, drawLive } from './live/livePlace'
import { fadeMaterial, useAvatarOccluder } from './BuildOccluders'
import { spectatedUp } from './spectateSurface'
import { nearGate } from '../lib/walkGate'
import { committedAnchor } from '../lib/renderFrame'
import { travelOffset } from '../lib/travel'
import { walkBody, walkEye } from '../lib/walkEye'
import { WalkGhost } from '../lib/walkGhost'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { avatarInBuild } from '../lib/buildCursor'
import { usePersonCard } from '../store/usePersonCard'
import { useAvatarFace } from '../store/avatarFace'
import { useLayers } from '../store/useLayers'
import { useChainSettleShown } from '../store/chainSettleSwitch'
import { AvatarShape } from './AvatarShape'
import { useAvatarLift } from './avatarLift'
import { TapTarget } from './TapTarget'
import { useDrawReach } from './buildZoom'
import { useFollowView } from '../store/followView'
import { useShip } from '../store/useShip'
import { ShipOutside } from './ships/ShipOutside'
import { ShipGlow } from './ships/ShipGlow'
import { parkedEye } from '../lib/ships/workPad'
import { useWorkPad } from '../store/workPadStore'
import { walkEyeLocal } from '../lib/avatarEye'
import { spectatorScale } from '../lib/avatar'
import { useAvatars } from '../store/useAvatars'
import { mouseLocked } from '../hooks/useMouseLock'
import { useGravityWells } from '../store/useGravityWells'
import { keepOutOfMirror, showOnlyInMirror } from './wellMirror'
import { useShipsMade } from './ships/useShipsMade'

/**
 * How far from the build cursor's field the avatar is still drawn in BUILD or VIEW, as PresenceAvatars culls; the
 * shared reach (useDrawReach) when that is farther. avatarInView.ts AVATAR_REACH is the same number, for the YOU
 * marker and the hop legs.
 */
const REACH = GRID_RADIUS * 8
/** The proven-head outline's opacity at full strength, as AvatarShape's outline draws it. */
const GHOST_OPACITY = 0.3

/**
 * Your whole avatar in WALK, for a gravity well's reflection alone (scene/wellMirror.ts; owner, 2026-12-20: "why doesnt my
 * avatar show up in the gravity well reflection?"): from outside you are whole, whatever is drawn of you for the eye
 * inside you. `own` is that body, left out of the reflection. In a ship's seat it is the ship. Mounted only while a well
 * stands in the room.
 */
function MirrorBody({ own, children }: { own: { readonly current: Group | null }; children: JSX.Element }): JSX.Element {
  const whole = useRef<Group>(null)
  useEffect(() => {
    const offWhole = whole.current ? showOnlyInMirror(whole.current) : null
    const offOwn = own.current ? keepOutOfMirror(own.current) : null
    return () => { offWhole?.(); offOwn?.() }
  }, [own])
  return <group ref={whole} visible={false}>{children}</group>
}

/** Scratch for the lift's direction, so a frame allocates nothing. */
const upVec = new Vector3()

/** How often the surface the avatar you spectate stands on is read again off the blocks round it, ms. */
const SURFACE_MS = 300

/** The Mossweave wall or ceiling the avatar you spectate stands on (spectateSurface.ts), or null; read again now and then, as its blocks load. */
function useSpectatedUp(on: boolean, placed: boolean, scrub: number | null): AxisDirection | null {
  const [up, setUp] = useState<AxisDirection | null>(null)
  useEffect(() => {
    if (!on) { setUp(null); return }
    const look = (): void => {
      const s = useCyberspace.getState()
      const chain = s.focusChain()
      // The link on show: in VIEW or BUILD the aimed one or the head (avatarInBuild); else the explored one or the head.
      const i = placed ? (scrub === null ? chain.length - 1 : Math.min(scrub, chain.length - 1)) : (s.exploreIndex ?? chain.length - 1)
      const to = placed ? avatarInBuild(s, scrub) : s.focusStand(i)
      const from = i > 0 ? s.focusStand(i - 1) : null
      const next = to ? spectatedUp([from && from.plane === to.plane ? from.position : to.position, to.position], to.plane) : null
      setUp((was) => (was?.axis === next?.axis && was?.dir === next?.dir ? was : next))
    }
    look()
    const t = setInterval(look, SURFACE_MS)
    return () => clearInterval(t)
  }, [on, placed, scrub])
  return up
}

/** How long you take to fade in on a WORK PAD just set down, ms. */
const PAD_FADE_MS = 450

/** How much of you is drawn as you fade in on a WORK PAD just set down (seen from behind only; from inside, the camera glides there). */
function usePadFadeIn(outside: boolean): number {
  const since = useWorkPad((s) => s.since)
  const [fade, setFade] = useState(1)
  useFrame(() => {
    const e = performance.now() - since
    const want = outside && since > 0 && e < PAD_FADE_MS ? Math.max(0.02, Math.min(1, e / PAD_FADE_MS)) ** 2 : 1
    if (Math.abs(want - fade) > 0.04 || (want === 1 && fade !== 1)) setFade(want)
  })
  return fade
}

export function Avatar(): JSX.Element | null {
  const group = useRef<Group>(null)
  // Where you really stand while WALK runs ahead of the chain.
  const proven = useRef<Group>(null)
  const walking = useCyberspace((s) => s.walking)
  // The View panel's "Hide avatar in WALK": the camera is inside you, and
  // with it on nothing of you is drawn around it.
  const hiddenInWalk = useLayers((s) => s.walkAvatarHidden)
  // VIEW behind you (store/followView.ts), the camera out of you: all of you is drawn, and a tap on you opens your card.
  const outside = useFollowView((s) => s.outside) && walking
  // The ship you sit in, in your avatar's place, whenever it is seen from outside (scene/ships/ShipOutside.tsx).
  const ship = useShip((s) => s.seated)
  const ghost = useRef(new WalkGhost())
  // Settings > Chain settling: the outline is drawn only while it is on.
  const settleShown = useChainSettleShown()
  // Turned off, the outline forgets where it stood, so turned on again it starts fresh at the proven head.
  useEffect(() => { if (!settleShown) ghost.current.reset() }, [settleShown])
  // What is drawn, measured for the tap (TapTarget), as OtherAvatar does.
  const drawn = useRef<Group>(null)
  // The body as WALK draws it, for the eye inside it, and whether a gravity well is here to show the whole of it (MirrorBody).
  const forEye = useRef<Group>(null)
  const wellHere = useGravityWells((s) => s.owners.some((o) => o.wells.length > 0))
  // Looking at a shard means the origin is that shard, not you: drawing your
  // marker there would say you are standing on it. Spectating keeps the marker,
  // where it stands in for the avatar being watched.
  const focus = useCyberspace((s) => s.focus)
  // BUILD mode: the scene rides the build cursor, and the avatar stands at
  // the aimed action of the chain on show, or its head.
  const building = useBuilder((s) => s.active)
  const scrub = useBuilder((s) => s.scrub)
  // VIEW is a driven view too (owner, 2026-12-03: "I should be able to see my avatar in VIEW mode"): drawn as BUILD
  // draws it, at your true head, and gliding there after HOP HERE (scene/Travel.tsx, the position's own glide).
  const viewing = useCyberspace((s) => s.viewing())
  const placed = (building || viewing) && focus?.drive === true
  // Your own avatar at your true head; a spectated one at the aimed action
  // (lib/buildCursor.ts avatarInBuild).
  const shownPosition = useCyberspace((s): Position | null => (placed ? avatarInBuild(s, scrub)?.position ?? null : null))
  const shownPlane = useCyberspace((s): number | null => (placed ? avatarInBuild(s, scrub)?.plane ?? null : null))
  const spectating = useCyberspace((s) => s.spectate !== null)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  // The facing pair's index: the explored action, or in BUILD mode the aimed
  // one of a spectated chain. Your own avatar stands at your head there.
  const facingIndex = placed && spectating ? scrub : null
  // Whose shape: yours, or the spectated avatar's, whose marker this is then.
  const pubkey = useCyberspace((s) => s.focusPubkey())
  // PATH or UPRIGHT, from the shape it wears (DECK-0003 §1.18).
  const face = useAvatarFace(pubkey)
  const exploreIndex = useCyberspace((s) => s.exploreIndex)
  // The avatar you spectate, as they move now while they are live and you watch their newest move (store/liveState.ts).
  const live = useLiveOf(spectating ? pubkey : '')
  const liveNow = spectating && !walking && (placed ? scrub === null : exploreIndex === null) ? live : undefined
  // Off live state, the Mossweave wall or ceiling they stand on, if any (spectateSurface.ts).
  const surfaceUp = useSpectatedUp(spectating && !walking, placed, scrub)
  // The last move on the chain drawn, as a key so a re-render costs nothing
  // until the chain grows; the avatar turns to face the way it went.
  const view = useCyberspace((s) => s.view)
  // Time decides the angle: the move that brought the avatar to the link on
  // show, which while scrubbing the chain is the link before the explored one
  // and this one, not the head's last move (lib/facing.ts facingPair).
  // UPRIGHT keeps its heading on a move straight up or down your view, so
  // its pair is the latest move that went across your up (headingPair).
  const moveKey = useCyberspace((s) => {
    const pair = headingPair(s.focusChain(), placed ? facingIndex : s.exploreIndex, face, s.axes())
    if (!pair) return null
    const a = pair[0].position, b = pair[1].position
    return `${a.x},${a.y},${a.z}>${b.x},${b.y},${b.z}`
  })
  // The turn its group carries: the facing in world terms with the view frame
  // composed on, so a compass turn turns the avatar with the world, upside
  // down included (lib/facing.ts avatarTurn). With no move yet it still turns
  // with the view, lying on cyberspace axes as built. UPRIGHT is the same
  // turn laid level about your view's up (render +Y), so it stands on its
  // feet on your screen however the compass has turned the world
  // (lib/facing.ts uprightTurn; arkinox, 2026-11-16).
  // On a Mossweave wall or ceiling, the one you spectate stands on it, whatever it wears (as Cyberspace TV draws it).
  const facing = useMemo(() => {
    const s = useCyberspace.getState()
    const pair = moveKey ? headingPair(s.focusChain(), placed ? facingIndex : s.exploreIndex, face, s.axes()) : null
    const move: [Position, Position] | null = pair ? [pair[0].position, pair[1].position] : null
    return surfaceUp && spectating ? standingTurn(s.view, surfaceUp, move) : facingTurn(s.axes(), move, face)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveKey, view, face, surfaceUp, spectating])
  // The view the group was last snapped to. A view turn snaps, as the rest of
  // the world does; only a new heading within one view eases in.
  const turnedFor = useRef<Quaternion | null>(null)
  // Where you stand in the render frame: the origin below the continuous
  // range, your true position inside its cell in it.
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  // As far as the fog's end needs (buildZoom.ts).
  const reach = useDrawReach((s) => Math.max(REACH, s.reach))
  const at = useMemo(() => {
    const axes = useCyberspace.getState().axes()
    return shownPosition === null
      ? anchorCentre(anchor, scaleExp, axes)
      : placeCentre(shownPosition, alignedOrigin(anchor, scaleExp), scaleExp, axes)
  }, [anchor, scaleExp, view, shownPosition])
  // Whether it is drawn at all: not while looking at a shard, and in BUILD
  // mode or VIEW not in another plane than the one you build in, nor beyond the
  // field, where it would be a speck a universe away.
  const shown = !(focus && !placed) && !(placed && (shownPosition === null || shownPlane !== anchorPlane || Math.hypot(...at) > reach))
  // Among what may block the build cursor while drawn with the Builder on;
  // named only while drawn, so it registers once its group is there.
  const { occluder, dim } = useAvatarOccluder(shown ? 'you' : undefined, drawn)

  // Out of WALK, your avatar's origin stands on the surface under its
  // gibson's centre, within a gibson of it, else on its gibson's floor
  // (store/walkWalls.ts restDrop; arkinox, 2026-11-17: an avatar's origin is
  // the point that touches the ground). Display only, eased so a hop or a
  // wall arriving never pops it. In WALK, fluid WALK stands it
  // (store/walkFluid.ts groundFluid).
  const restAt = shownPosition ?? anchor
  const restPlane = shownPlane ?? anchorPlane
  const dropTo = useRestDrop(walking ? null : restAt, restPlane, scaleExp)
  const dropNow = useRef(REST_FLOOR)
  const wasWalking = useRef(false)
  // The avatar you spectate: stood as everybody else is (AvatarRest), and placed by live state while it is live (drawLive).
  const spectRest = useRef(new AvatarRest())
  const livePlace = useRef<LivePlace | null>(null)
  const wasLive = useRef(false)
  const [liveFading, setLiveFading] = useState(false)
  const lift = useAvatarLift(pubkey)
  const worn = useAvatars((s) => s.shards[pubkey] ?? null)
  const seated = ship !== null && !spectating
  const aboard = seated && (!walking || outside)
  // A ground vehicle that glides between the seat and behind (lib/ships/ground/ride.ts chase.glide) is kept from the seat
  // too, only its body hidden: its trail goes on being laid, so the way to the seat and back never cuts it.
  const keptSeated = seated && walking && !outside && !!ship.ground?.chase?.glide
  // From inside, a gravity well's reflection shows you as others see you (MirrorBody).
  const mirrored = walking && !outside && wellHere
  // Made while you sit, not in the middle of a flight as a well comes up or you first look at your ship.
  useShipsMade(seated ? ship.id : null)
  // Stood on a ship's WORK PAD as it is set down (store/workPadStore.ts): seen from behind, you fade in there.
  const padFade = usePadFadeIn(outside)
  // Where the pilot's eye is over your feet: the ship is drawn round it.
  const pilotEye = (): number => walkEyeLocal(worn, scaleExp, spectatorScale(scaleExp))[1] - lift
  // And for the ship left on its WORK PAD (scene/ships/ParkedShip.tsx): drawn round the same eye.
  if (seated) parkedEye.eye = pilotEye()

  useFrame(({ camera }, dt) => {
    const g = group.current
    const d = drawn.current
    if (!g || !d) return
    const up = renderDirection(useCyberspace.getState().axes(), 'y')
    if (walking) {
      // Where WALK stands you (store/walkFluid.ts groundFluid), the icosahedron lifted onto it along your gravity.
      // A ground vehicle on a gravity well (store/groundWell.ts): along the well's up where it rides. Along the walk's
      // six-way down it was the world's up there, and the bike sank into the core as it rode round to the underside.
      if (groundWellUpRender(useCyberspace.getState().axes(), upVec)) g.position.copy(walkEye).addScaledVector(upVec, lift)
      // On foot on a gravity well: along the up the picture is turned to (scene/wellRoll.ts), as the eye is lifted.
      else if (walkerUpTurned(upVec)) g.position.copy(walkEye).addScaledVector(upVec, lift)
      else {
        const wu = upOf(walkDown())
        const r = renderDirection(useCyberspace.getState().axes(), wu.axis)
        g.position.copy(walkEye).addScaledVector(upVec.set(r[0] * wu.dir, r[1] * wu.dir, r[2] * wu.dir), lift)
      }
      wasWalking.current = true
      const p = proven.current
      if (p) {
        const s = useCyberspace.getState()
        // Placed in the frame the scene on screen is drawn in (lib/renderFrame.ts).
        const shown = ghost.current.frame({ ...s, axes: s.axes, anchor: committedAnchor() ?? s.anchor }, performance.now(), dt)
        // Never at the eye: the step pressed glides the eye out of the cell
        // the outline stands in, and catching up glides it back past it
        // (lib/walkGate.ts).
        const gate = shown ? nearGate(Math.hypot(shown.at[0] - camera.position.x, shown.at[1] - camera.position.y, shown.at[2] - camera.position.z)) : 0
        p.visible = shown !== null && gate > 0
        if (shown && gate > 0) {
          p.position.set(shown.at[0], shown.at[1], shown.at[2])
          p.traverse((o) => {
            const m = (o as { material?: Material }).material
            if (m) { m.transparent = true; m.opacity = GHOST_OPACITY * shown.fade * gate }
          })
        }
      }
    } else if (liveNow) {
      // The one you spectate, live: where live state has them, turned by their front and their up, as OtherAvatar draws
      // everybody live; faded as it fades them.
      ghost.current.reset()
      wasWalking.current = false
      wasLive.current = true
      livePlace.current ??= new LivePlace()
      drawLive(livePlace.current, g, d, liveNow, { center: at, position: shownPosition ?? anchor, scaleExp, axes: useCyberspace.getState().axes(), lift, drop: dropTo.current }, face)
      if (liveNow.opacity < 1 !== liveFading) setLiveFading(liveNow.opacity < 1)
      if (liveFading) d.traverse((o) => {
        const m = (o as { material?: Material | Material[] }).material
        if (m) for (const one of Array.isArray(m) ? m : [m]) fadeMaterial(one, liveNow.opacity)
      })
    } else {
      // Live state has handed them back to their chain: drawn whole, where the chain has them, turned as it turns them.
      if (wasLive.current) {
        wasLive.current = false
        d.visible = true
        d.scale.setScalar(1)
        turnedFor.current = null
        spectRest.current = new AvatarRest()
        if (liveFading) setLiveFading(false)
      }
      ghost.current.reset()
      g.position.set(at[0] + travelOffset.x, at[1] + travelOffset.y, at[2] + travelOffset.z)
      // Out of WALK, already standing where WALK stood you: no settle.
      if (wasWalking.current) { wasWalking.current = false; dropNow.current = dropTo.current }
      // A hop under way keeps the height it left with; it settles once it lands.
      const travelling = Math.abs(travelOffset.x) + Math.abs(travelOffset.y) + Math.abs(travelOffset.z) > 1e-3
      if (spectating) {
        // The one you spectate stands as everybody else does (OtherAvatar): on the surface under them, or with their
        // feet on the Mossweave wall or ceiling they are against, lifted out from it.
        const left = Math.hypot(travelOffset.x, travelOffset.y, travelOffset.z)
        spectRest.current.shift(g.position, left, performance.now(), surfaceUp ? REST_FLOOR : dropTo.current, lift, scaleExp, upOfAxis(surfaceUp), useCyberspace.getState().axes())
      } else {
        if (!travelling) dropNow.current = easeRest(dropNow.current, dropTo.current, dt)
        // Down cyberspace -Y onto the ground, in this view's render frame; the icosahedron lifted onto it. From 2^80 up,
        // at its true point (restShift).
        const k = restShift(lift, dropNow.current, scaleExp)
        g.position.x += up[0] * k
        g.position.y += up[1] * k
        g.position.z += up[2] * k
      }
    }
    // Where you are drawn, for what reacts to you (the sprites, lib/sprites/reactions.ts).
    g.getWorldPosition(avatarDrawn.at)
    avatarDrawn.stamp = performance.now()
    // In WALK you face where you look, live as you turn (arkinox,
    // 2026-10-13), not the way your last move went. The model's nose (+Z)
    // draws as render -Z and its top as render +Y (pose.ts renderPose), which
    // are the camera's forward and up in its own frame, so the turn is the
    // camera's heading, about up only (lib/walkEye.ts walkBody): the camera
    // tilts about the avatar's eye, and looking down no longer tips the
    // avatar or swings its eye about the origin (arkinox, 2026-11-16). Local
    // only: everyone else sees the heading your chain gives. Leaving WALK
    // eases back to that heading below.
    if (walking) {
      d.quaternion.copy(walkBody)
      turnedFor.current = view
      return
    }
    // Live state turned them (drawLive); back on the chain they snap to its heading.
    if (liveNow) { turnedFor.current = null; return }
    // The turn is on the drawn shape alone, so the tap target, which is
    // measured in world space and sized in its parent's, stays unturned.
    if (turnedFor.current !== view) {
      d.quaternion.copy(facing)
      turnedFor.current = view
      return
    }
    // Eases into the new heading over the same beat the travel animation takes.
    d.quaternion.slerp(facing, 1 - Math.exp(-dt / 0.15))
  })

  if (!shown) return null

  return (
    <>
    {walking && settleShown && (
      <group ref={proven} visible={false}>
        <AvatarShape pubkey={pubkey} color="#ff2323" renderOrder={10} depthTest={false} outline />
      </group>
    )}
    <group ref={group} position={[0, 0, 0]}>
      {/* No depth test, drawn after every shard face: you must always be
          able to find yourself. The selected block's solid cube is exactly
          one cell, the icosahedron inscribes it exactly, and standing on
          your own destination erased you; now the red edges composite on
          top of whatever shares your gibson. Last because the marker is in
          three's transparent list with the shard faces, after them by render
          order (AvatarShape markerMaterialProps): opaque, it was drawn before
          them, and a floor behind it painted over it. 9.5, under the cursor's
          ghost and the deploy box's walls at 10, so they lie over it on every
          frame rather than by distance (review of #494). */}
      <group ref={drawn} name="focus-avatar">
        <group ref={forEye}>
          {!aboard && !(walking && hiddenInWalk && !outside) && <AvatarShape pubkey={pubkey} color="#ff2323" renderOrder={9.5} depthTest={false} firstPerson={walking && !outside} dim={dim} fade={padFade} fades={liveFading && spectating} />}
        </group>
        {/* Seen from behind in VIEW you are whole already, and a well shows that: no second body (store/followView.ts). */}
        {mirrored && !seated && <MirrorBody own={forEye}><AvatarShape pubkey={pubkey} color="#ff2323" /></MirrorBody>}
      </group>
      {(aboard || keptSeated) && <ShipOutside id={ship.id} eye={pilotEye()} shown={aboard} />}
      {/* Its lights on the blocks round it, from inside it or out (scene/ships/ShipGlow.tsx). */}
      {seated && <ShipGlow id={ship.id} eye={pilotEye()} />}
      {mirrored && seated && <MirrorBody own={forEye}><ShipOutside id={ship.id} eye={pilotEye()} fromSeat /></MirrorBody>}
      {(!walking || outside) && <TapTarget measure={drawn} yields={!outside} occluder={occluder} onTap={() => { if (!(outside && mouseLocked())) usePersonCard.getState().open(pubkey) }} />}
    </group>
    </>
  )
}
