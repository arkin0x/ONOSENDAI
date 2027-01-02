/**
 * trackRide.ts - riding the test course (lib/track/; owner, 2026-12-30: "I can't really test the hornet without a
 * road"), behind a preview's `?track=1` (lib/track/switch.ts). LOCAL ONLY: the course is drawn on this device and
 * nothing of it, or of riding it, is published or stored, but the best lap (lib/track/lap.ts).
 *
 * | Part | What |
 * |---|---|
 * | where the course is | laid once, the first time you walk with the switch on: you stand on its start line, between the gate's bays, the straight running the way you face (owner, 2026-12-30, on the preview: "I can't stand or ride on them") |
 * | solid | WALK's walls, as blocks and shards are (lib/track/walls.ts, given as extra solids): walk, stand and land on it, ships bump it, the Hornet's own grip rides it |
 * | getting on | in a vehicle that rides surfaces (the Cyber Hornet), standing on a piece's deck: sitting down on it, riding onto it, or coming down on it from a jump or a fall. The course takes you from there, where you are, the way you face, at the speed you have |
 * | riding | the course's own surface follow (lib/track/follow.ts), at the throttle's speed, steered by the bike's own steering and held by LANE at speed; JUMP is the walk's own jump |
 * | your published place | where the bike is: the walk asks for nothing of its own while you ride (lib/track/hold.ts), and the walker is set down on the deck under the bike every tenth of a second (followWalker), so your hops follow you round the course as a walk's do, and VIEW, a reload or getting off finds you where you were |
 * | what you see | the bike drawn on the course (scene/ships/ShipOutside.tsx asks placeTrackBike), and the camera behind it or in its seat, its up easing round loops and walls in time, never in frames |
 * | getting off | out of the seat, or a fall with nothing to catch you (the standard failsafe: out of the bike); you are where the walker was last set down |
 * | laps | crossing the start gate's line starts and ends a lap; the checkpoints must be passed in order (terrain/TrackLapHud.tsx shows them) |
 *
 * The camera is put back as the rig left it at the start of the rig's next frame (trackRestore), as followCam's view
 * behind you is: this is a picture of the frame, never a change to where the rig thinks you are.
 */

import { Matrix4, Quaternion, Vector3, type Camera, type Object3D } from 'three'
import { MERIDIAN } from '../lib/track/course'
import { courseOf, stackChecks, trackStack, type Stack } from '../lib/track/stack'
import { CourseIndex, freshNear } from '../lib/track/surface'
import { freshRider, hoverHit, placeRider, stepRider } from '../lib/track/follow'
import { BOOST, boostStep } from '../lib/track/boost'
import { freshLift, liftPads, liftStep, type LiftPad } from '../lib/track/lift'
import { floatFrame, hoverFrame, hoverReset } from '../lib/ships/undertow/hover'
import { padBrake } from '../lib/ships/undertow/pad'
import { undertowLive } from '../lib/ships/undertow/state'
import { UNDERTOW_TUNE } from '../lib/ships/undertow/tune'
import { UNDERTOW_SCALE, UNDERTOW_SPAN } from '../lib/ships/undertow/look'
import { edgeL, edgeR } from '../lib/track/pieces'
import { surfAt, freshSurf } from '../lib/track/surface'
import { courseTris, courseWallItems, toCourse, toWorld, type LaidAxes } from '../lib/track/walls'
import { frameAt, freshFrame, type Over } from '../lib/track/surface'
import { crossCheck, crossStart, dropLap, freshLaps, loadBest, saveBest, type LapState } from '../lib/track/lap'
import { trackHold } from '../lib/track/hold'
import { trackBraidInside, trackOn, trackStartCourse } from '../lib/track/switch'
import { itemCentre, renderDirection, type AxisName, type Position } from '../lib/space'
import { upOf } from '../lib/walkDown'
import { walkFacing, walkFall } from '../lib/walkEye'
import { shipDrive } from '../lib/ships/drive'
import { airCarrier, shipFlight } from '../lib/ships/flight'
import { rideLookAbout } from '../lib/ships/rideLook'
import { steerRate, chaseRise } from '../lib/ships/ground/ride'
import { MARKER_EYE } from '../lib/avatarEye'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { exitShip, useShip } from '../store/useShip'
import { fallState, placeWalker, walkDown } from '../store/useWalk'
import { walkInputOpen } from '../store/walkInput'
import { extraWallsChanged, setExtraWalls, type WallItem } from '../store/walkWalls'
import { fluidMotion } from '../store/walkFluid'
import { JUMP_SPEED } from '../store/walkGravity'
import { jumpAsk } from '../lib/ships/ground/jumpAsk'
import { followCam } from './followCam'
import { keepCamInTube } from '../lib/track/tubeCam'
import { trackBuilderOn } from '../lib/track/builder/flag'
import { useTrackBuilder } from '../store/trackBuilder'
import { builderCamFrame, builderCamOn } from './trackBuilderCam'
import { pieceTris, type Tris } from '../lib/track/walls'

/**
 * Where the deck's top sits against the gibson you stand in when it is laid, along up: half a gibson under its middle,
 * where the top of a block you stand on is (lib/terrain/walls.ts), so you stand on the start line at once.
 */
export const COURSE_RISE = -0.5

/** The course as laid in the world: its start's gibson, course +X, +Y and +Z as cyberspace axes, the way it runs at the start, and the deck's rise. */
interface Laid extends LaidAxes { fwd: { axis: AxisName; dir: 1 | -1 }; plane: number }

const AXES: readonly AxisName[] = ['x', 'y', 'z']

/** The rider's eye over the surface, gibsons: the vehicle's own (UNDERTOW's cab is high), else a walker's (the Hornet's). */
const eyeG = (): number => useShip.getState().seated?.ground?.eye ?? MARKER_EYE

export const track = {
  /** Every course at once, stacked (lib/track/stack.ts): The Glassworks above, The Meridian, The Gauntlet below. */
  course: null as Stack | null,
  index: null as CourseIndex | null,
  laid: null as Laid | null,
  /** Course space to render space, this frame, and back. */
  M: new Matrix4(),
  inv: new Matrix4(),
  valid: false,
  /** On the course now. */
  riding: false,
  /** The course as WALK's walls (lib/track/walls.ts), once laid. */
  walls: [] as WallItem[],
  rider: freshRider(),
  /** The laps of the course you are on (each course its own gate, its own timer, its own best: lapsBy). */
  laps: freshLaps(),
  lapsBy: {} as Record<string, LapState>,
  /** The course you are on (its id). */
  on: MERIDIAN.id,
  /** The ride's own clock, seconds: what laps are timed by. */
  clock: 0,
  /**
   * For the pictures only (scripts/track-course-shots.mjs): a camera of its own in course space, where it stands and
   * what it looks at, instead of the one behind you; and every piece held at one level. Null in play.
   */
  shot: null as { at: [number, number, number]; look: [number, number, number]; up?: [number, number, number]; level?: 'near' | 'mid' | 'far' } | null,
  /** For the pictures only: the ride paused where it is (the camera still follows it). */
  paused: false,
  /** Bumped when the course is another (the track builder's, changed): its drawing follows (scene/TrackCourse.tsx). */
  version: 0,
}

/** Whether there is a course to lay: always, but with the track builder (`?trackbuilder=1`) only once a track is begun. */
export function hasCourse(): boolean {
  return !trackBuilderOn() || !!useTrackBuilder.getState().laid
}

/** An empty course, for the moments the track builder has none (every caller checks hasCourse first). */
const NO_STACK: Stack = { courses: [], placed: [], offset: {}, minY: 0, maxY: 0 }

function course(): Stack {
  if (trackBuilderOn()) { builtCourse(); return track.course ?? NO_STACK }
  if (!track.course) {
    track.course = trackStack(trackBraidInside())
    track.index = new CourseIndex(track.course.placed)
    for (const c of track.course.courses) track.lapsBy[c.def.id] = freshLaps(loadBest(c.def.id))
    track.on = (track.course.courses.find((c) => c.def.id === trackStartCourse()) ?? track.course.courses.find((c) => c.def.id === MERIDIAN.id) ?? track.course.courses[0]).def.id
    track.laps = track.lapsBy[track.on]
  }
  return track.course
}

/** The laps of the course a piece is on, made the ones running (each course keeps its own); a lap on the one you left is thrown away. */
function lapsFor(piece: number): void {
  const c = courseOf(course(), piece)
  if (c.def.id === track.on) return
  dropLap(track.laps)
  track.on = c.def.id
  track.laps = track.lapsBy[track.on] ?? (track.lapsBy[track.on] = freshLaps(loadBest(track.on)))
}

/** Lay the course where you stand, once: you on its start line, the way you face (snapped to an axis across your up). */
function lay(): boolean {
  if (track.laid) return true
  if (!hasCourse()) return false
  const cs = useCyberspace.getState()
  if (!cs.walking || !cs.anchor) return false
  const up = upOf(walkDown())
  const f = walkFacing.valid ? walkFacing.forward : { x: 0, y: 0, z: -1 }
  let best: AxisName = up.axis === 'z' ? 'x' : 'z', bestV = -1
  for (const a of AXES) { if (a === up.axis) continue; const v = Math.abs(f[a]); if (v > bestV) { bestV = v; best = a } }
  const fwd = { axis: best, dir: (f[best] < 0 ? -1 : 1) as 1 | -1 }
  // Course +X is the way you face crossed with your up, as the scene draws it (render space), read back as a cyberspace axis.
  const axes = cs.axes()
  const ru = renderDirection(axes, up.axis).map((v) => v * up.dir), rf = renderDirection(axes, fwd.axis).map((v) => v * fwd.dir)
  const rr = [rf[1] * ru[2] - rf[2] * ru[1], rf[2] * ru[0] - rf[0] * ru[2], rf[0] * ru[1] - rf[1] * ru[0]]
  let right: Laid['right'] = { axis: 'x', dir: 1 }
  for (const a of AXES) { const d = renderDirection(axes, a); const v = d[0] * rr[0] + d[1] * rr[1] + d[2] * rr[2]; if (Math.abs(v) > 0.5) right = { axis: a, dir: v > 0 ? 1 : -1 } }
  const c = course()
  // The start's bays under you: the course's start is the start's distance behind you, and the level asked for
  // (`&course=`, lib/track/switch.ts) at your feet, the others above and below it.
  // (The Glassworks with the inside Braid swapped in is its own course, glassworks-in: its own laps and best.)
  const want = trackStartCourse()
  const on = c.courses.find((k) => k.def.id === want || k.def.id.startsWith(`${want}-`)) ?? c.courses.find((k) => k.def.id === MERIDIAN.id) ?? c.courses[0]
  const origin: Position = { ...cs.anchor }
  origin[fwd.axis] -= BigInt(Math.round(on.def.startS) * fwd.dir)
  origin[up.axis] -= BigInt(Math.round(on.placed[on.gate].p[1]) * up.dir)
  track.laid = { origin, up, fwd, right, back: { axis: fwd.axis, dir: (-fwd.dir) as 1 | -1 }, rise: COURSE_RISE, plane: cs.plane }
  // Solid from now on, as blocks and shards are (lib/track/walls.ts).
  track.walls = courseWallItems(trackBuilderOn() ? builtTris(c) : courseTris(c), track.laid, cs.plane)
  extraWallsChanged()
  return true
}

// ---------------------------------------------------------------- the track builder's course

/** Each built piece's slab as triangles, by what it is and where it lies: a change lays only the pieces it moved again. */
const trisKept = new Map<string, Tris>()
/** A laid piece's key: what it is, how it is laid, where, and whether an end is open (an open end has its end face). */
export function placedKey(pl: Stack['placed'][number]): string {
  return `${pl.def.id}|${pl.rev ? 1 : 0}${pl.mirror ? 1 : 0}|${pl.part}|${pl.prev === null ? 1 : 0}${pl.next === null ? 1 : 0}|${pl.M.elements.map((v) => Math.round(v * 1e6)).join(',')}`
}
function builtTris(c: { placed: readonly Stack['placed'][number][] }): Tris {
  const out: Tris = { p: [], n: [] }
  const used = new Set<string>()
  for (const pl of c.placed) {
    const k = placedKey(pl)
    used.add(k)
    let t = trisKept.get(k)
    if (!t) trisKept.set(k, (t = pieceTris(pl)))
    for (let i = 0; i < t.p.length; i++) out.p.push(t.p[i])
    for (let i = 0; i < t.n.length; i++) out.n.push(t.n[i])
  }
  for (const k of [...trisKept.keys()]) if (!used.has(k)) trisKept.delete(k)
  return out
}

let builtVersion = -1, builtRelay = -1
/**
 * The builder's track made the course (store/trackBuilder.ts): one course alone, its own laps and best. A new track, or
 * one loaded, is laid again where you stand; a change keeps where it is, its walls made again a moment after the last
 * change (at once when the builder closes, so you stand and ride on it).
 */
function builtCourse(): void {
  const s = useTrackBuilder.getState()
  if (s.version === builtVersion && s.relay === builtRelay) return
  const relay = s.relay !== builtRelay
  builtVersion = s.version; builtRelay = s.relay
  if (track.riding) endRide()
  if (!s.laid) { track.course = null; track.index = null; track.version++; return }
  const c = s.laid.course
  track.course = { courses: [c], placed: c.placed, offset: { [c.def.id]: 0 }, minY: c.minY, maxY: c.maxY }
  track.index = null
  track.lapsBy[c.def.id] ??= freshLaps(loadBest(c.def.id))
  track.on = c.def.id
  track.laps = track.lapsBy[c.def.id]
  track.version++
  if (relay) {
    track.laid = null
    track.walls = []
    extraWallsChanged()
  } else wallsSoon()
}

let wallsTimer: ReturnType<typeof setTimeout> | null = null
const WALLS_AFTER_MS = 600
/** The built track's walls made again (now, or a moment after the last change). */
function wallsSoon(now = false): void {
  if (wallsTimer) { clearTimeout(wallsTimer); wallsTimer = null }
  const make = (): void => {
    wallsTimer = null
    const l = track.laid, c = track.course
    if (!l || !c) return
    track.walls = courseWallItems(builtTris(c), l, l.plane)
    extraWallsChanged()
  }
  if (now) make()
  else wallsTimer = setTimeout(make, WALLS_AFTER_MS)
}

/** The near-track lookup, made when first needed after a change (riding, getting on). */
function indexNow(): CourseIndex | null {
  if (!track.index && track.course) track.index = new CourseIndex(track.course.placed)
  return track.index
}

if (typeof window !== 'undefined' && trackBuilderOn()) {
  useTrackBuilder.subscribe((s, prev) => {
    if (s.version !== prev.version || s.relay !== prev.relay) builtCourse()
    // Closed: its walls and lookup at once, so you stand on it and ride it.
    if (prev.open && !s.open && track.course) { wallsSoon(true); indexNow() }
  })
}

if (typeof window !== 'undefined') {
  setExtraWalls('track', (plane) => (trackOn() && track.laid && track.laid.plane === plane ? track.walls : NO_WALLS))
}
const NO_WALLS: readonly WallItem[] = []

const vUp = new Vector3(), vRight = new Vector3(), vBack = new Vector3(), vAt = new Vector3()

/** The course's place in render space this frame (track.M), or false while it is not laid. */
export function placeCourse(): boolean {
  track.valid = false
  if (trackBuilderOn()) course()
  if (!trackOn() || !hasCourse() || !lay() || !track.laid) return false
  const cs = useCyberspace.getState()
  const axes = cs.axes()
  const l = track.laid
  const u = renderDirection(axes, l.up.axis), r = renderDirection(axes, l.right.axis), b = renderDirection(axes, l.back.axis)
  vUp.set(u[0], u[1], u[2]).multiplyScalar(l.up.dir)
  vRight.set(r[0], r[1], r[2]).multiplyScalar(l.right.dir)
  vBack.set(b[0], b[1], b[2]).multiplyScalar(l.back.dir)
  const at = itemCentre(l.origin, alignedOrigin(cs.anchor, cs.scaleExp), cs.scaleExp, axes)
  const k = 1 / 2 ** cs.scaleExp
  track.M.makeBasis(vRight, vUp, vBack).scale(vAt.set(k, k, k)).setPosition(at[0] + vUp.x * l.rise * k, at[1] + vUp.y * l.rise * k, at[2] + vUp.z * l.rise * k)
  track.inv.copy(track.M).invert()
  track.valid = true
  return true
}

// ---------------------------------------------------------------- getting on and off

/** The course takes you where `o` says you stand on it, the way you face, at the speed you have. */
function startRide(o: Over): void {
  const c = course()
  const r = track.rider
  placeRider(c, r, o.piece, Math.max(0, Math.min(c.placed[o.piece].L, o.s)))
  const f = frameAt(c.placed[o.piece], r.s, fr)
  r.w = Math.max(-f.sec.aL, Math.min(f.sec.aR, o.u))
  // Your heading off the road's way, from the way you face laid on the deck.
  const l = track.laid!
  const look = walkFacing.valid ? walkFacing.forward : null
  if (look) {
    const lc = toCourse({ ...l, rise: 0 }, [look.x, look.y, look.z], [0, 0, 0])
    const along = lc[0] * f.T[0] + lc[1] * f.T[1] + lc[2] * f.T[2], across = lc[0] * f.R[0] + lc[1] * f.R[1] + lc[2] * f.R[2]
    if (Math.hypot(along, across) > 1e-3) r.psi = Math.atan2(across, along)
  }
  // A hovercraft is a racer: taken on facing the wrong way, it is turned to the road's own way (UNDERTOW's first frames,
  // 2026-12-31: it sat in facing back along the start straight and drove the lap backwards).
  if (useShip.getState().seated?.ground?.hover && Math.abs(r.psi) > Math.PI / 2) r.psi = 0
  r.v = Math.max(0, shipFlight.speed)
  track.rider.lane = 0
  lapsFor(o.piece)
  dropLap(track.laps)
  track.riding = true
  trackHold.on = true
  trackHold.speed = r.v
  cam.fresh = true
  // A JUMP pressed before the ride began is never a leap in it.
  jumpSeen = jumpAsk.n
  fallSince = null
}

/** The lifts between the stacked courses (lib/track/lift.ts), for the stack they were found in. */
const lift = freshLift()
let liftFor: { c: Stack | null; pads: LiftPad[] } = { c: null, pads: [] }
const STILL = { target: 0, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 }
/** A lift's step: true while one carries you (lib/track/lift.ts), the ride itself held still meanwhile. */
function liftRide(c: Stack, dt: number): boolean {
  if (trackBuilderOn()) return false
  if (liftFor.c !== c) liftFor = { c, pads: liftPads(c) }
  if (!liftFor.pads.length) return false
  const r = track.rider
  return liftStep(lift, liftFor.pads, r, dt, (p) => c.placed[p.toPiece].p[1] - c.placed[p.piece].p[1], (p) => {
    // Set down on the other gate at the same place along and across, facing as you came, its own laps running.
    r.piece = p.toPiece
    stepRider(c, track.index!, r, 0, STILL, track.clock)
    lapsFor(p.toPiece)
  })
}

function endRide(): void {
  if (!track.riding) return
  Object.assign(lift, freshLift())
  walkerAt.at = null
  walkerAt.t = -Infinity
  track.riding = false
  airCarrier.on = false
  trackHold.on = false
  trackHold.speed = 0
  dropLap(track.laps)
  hoverReset()
  lastLine.piece = -1
}

const fr = freshFrame()
const overAt: Over = { piece: 0, s: 0, u: 0, h: 0 }
const nearAt = freshNear()
const cWalk = [0, 0, 0], cAt = [0, 0, 0]
/** How high over a deck's top a walker's middle may be and still be standing on it, gibsons (its middle is half a gibson over what it stands on). */
const ON_DECK_LO = -0.25
const ON_DECK_HI = 1.5

/**
 * Where the walker stands on the course, or null when it is not on a deck: on the flat of a piece's top, its middle
 * between ON_DECK_LO and ON_DECK_HI over it, the deck's up within about 45 degrees of the walker's own.
 */
export function walkerOnDeck(): Over | null {
  const l = track.laid
  if (!l || !indexNow()) return null
  const cs = useCyberspace.getState()
  const m = fluidMotion()
  const anchor = m.anchor ?? cs.anchor
  if (!anchor) return null
  cWalk[0] = Number(anchor.x - l.origin.x) + m.offset.x * m.stepGibsons
  cWalk[1] = Number(anchor.y - l.origin.y) + m.offset.y * m.stepGibsons
  cWalk[2] = Number(anchor.z - l.origin.z) + m.offset.z * m.stepGibsons
  toCourse(l, cWalk, cAt)
  // The nearest deck top to the walker (lib/track/surface.ts near: any course, a flat or a curl).
  const n = track.index!.near([cAt[0], cAt[1], cAt[2]], nearAt)
  if (!n) return null
  const pl = course().placed[n.piece]
  if (n.s < -0.5 || n.s > pl.L + 0.5) return null
  const f = frameAt(pl, Math.max(0, Math.min(pl.L, n.s)), fr)
  if (n.u < -f.sec.aL - 0.5 || n.u > f.sec.aR + 0.5 || n.h < ON_DECK_LO || n.h > ON_DECK_HI || n.d - Math.abs(n.h) > 0.5) return null
  // The deck's up against the walker's, in course space (+Y is the walker's up as laid).
  if (n.n[1] < 0.7) return null
  overAt.piece = n.piece; overAt.s = n.s; overAt.u = n.u; overAt.h = n.h
  return overAt
}

/**
 * The walker set down on the start line of the course (its first: the track builder's own), half a gibson over the deck,
 * where it is not standing on that gate already: the track builder's RIDE (store/trackBuilderRide.ts) seats you at the gate. True
 * when it stands on a deck.
 */
export function walkerToGate(): boolean {
  if (!lay() || !track.laid) return false
  const c = course(), k = c.courses[0]
  if (!k) return false
  const gate = k.gate + (c.offset[k.def.id] ?? 0)
  if (walkerOnDeck()?.piece === gate) return true
  const f = frameAt(c.placed[gate], k.def.startS, fr)
  const l = track.laid
  toWorld(l, f.p[0] + f.U[0] * 0.5, f.p[1] + f.U[1] * 0.5, f.p[2] + f.U[2] * 0.5, wOff)
  placeWalker({ x: l.origin.x + BigInt(Math.round(wOff[0])), y: l.origin.y + BigInt(Math.round(wOff[1])), z: l.origin.z + BigInt(Math.round(wOff[2])) })
  return !!walkerOnDeck()
}

/** In a ground vehicle's seat, standing on a deck, not yet on the course: the course takes you. */
function tryGetOn(): void {
  if (track.riding || !useShip.getState().seated?.ground || !useCyberspace.getState().walking || walkFall.active) return
  if (!hasCourse() || builderCamOn()) return
  if (!lay()) return
  const o = walkerOnDeck()
  if (o) startRide(o)
}

if (typeof window !== 'undefined') {
  useShip.subscribe((s, prev) => {
    if (!trackOn() || s.seated === prev.seated) return
    if (s.seated?.ground) tryGetOn()
    else endRide()
  })
}

/** What a lap shows now: the running lap, the last and the best (seconds or null), whether the lane holds you. */
export function trackLapNow(): { riding: boolean; now: number | null; last: number | null; best: number | null; lane: number } {
  const l = track.laps
  return { riding: track.riding, now: l.startedAt === null ? null : Math.max(0, track.clock - l.startedAt), last: l.last, best: l.best, lane: track.rider.lane }
}

// ---------------------------------------------------------------- each frame

let fellBefore = false
/** The bike's leaps off the deck for JUMP so far, for a picture run's log. */
export const rideLeaps = { n: 0 }
/** The JUMP presses the ride has answered (lib/ships/ground/jumpAsk.ts). */
let jumpSeen = 0
/** When the walker's present fall began, on the ride's clock; null on its feet. */
let fallSince: number | null = null
/** Whether the bike's time in the air began with JUMP (not off a lip). */
let leaptOff = false

function stepRide(dt: number): void {
  const c = course()
  const k = useShip.getState().seated
  const g = k?.ground
  if (!g || !indexNow()) return
  const open = walkInputOpen()
  const speed = track.rider.v
  // JUMP is the walk's own press: the walker leaps in place as it can, and the bike leaps off the course for every press
  // (lib/ships/ground/jumpAsk.ts), whatever the walker did with it (owner, 2027-01-01: "JUMP stops working after a
  // while": the bike leapt only when the walker's own jump began, so a walker still in the air from the last one, or
  // left behind the bike, made every press nothing). A walker that merely fell is never taken for JUMP.
  const jumped = jumpAsk.n !== jumpSeen
  jumpSeen = jumpAsk.n
  if (walkFall.active && !fellBefore) fallSince = track.clock
  if (!walkFall.active) fallSince = null
  fellBefore = walkFall.active
  const roadBefore = track.rider.mode === 'road'
  // A lift between the stacked courses carrying you (lib/track/lift.ts): nothing else moves you meanwhile.
  if (liftRide(c, dt)) {
    track.clock += Math.max(0, Math.min(0.25, dt))
    trackHold.speed = 0
    airCarrier.air = false
    followWalker()
    return
  }
  // A hovercraft (UNDERTOW, lib/ships/undertow/hover.ts): its airbrakes and the path lagging the nose; the full brake.
  const steerYaw = steerRate(shipFlight.strafe, speed, g)
  const hv = g.hover ? hoverFrame(dt, shipFlight.strafe, steerYaw, open, padBrake()) : null
  const fullBrake = hv ? hv.full * UNDERTOW_TUNE.fullBrake : 0
  // A BOOST strip (lib/track/boost.ts): ACCEL held for you a moment, a little past your top, whatever you ride.
  const boosting = boostStep(c, track.rider.piece, roadBefore, dt) > 0
  const asked = boosting ? shipDrive.cap + BOOST.over : open ? Math.max(0, Math.min(shipDrive.cruise, shipDrive.cap)) : 0
  const events = stepRider(c, track.index!, track.rider, dt, {
    target: hv && hv.full > 0.5 ? 0 : asked,
    accel: Math.max(1, shipDrive.accel),
    decel: Math.max(1, shipDrive.decel, fullBrake),
    yawRate: hv ? hv.yaw : steerYaw,
    hover: g.hover ? { wallGravity: UNDERTOW_TUNE.wallRide.gravity, lipBand: UNDERTOW_TUNE.wallRide.lipBand, lipCost: UNDERTOW_TUNE.wallRide.lipCost, air: UNDERTOW_TUNE.air, land: UNDERTOW_TUNE.land, scrape: UNDERTOW_TUNE.scrape } : undefined,
    push: shipFlight.strafe,
    laneOn: !!g.lane,
    laneStrength: g.lane?.strength ?? 1,
    top: k?.burn,
    rail: g.lane?.rail,
    // A hovercraft has no JUMP (UNDERTOW_TUNE.jump; 2027-01-01): its air comes only from kickers, ramps and crests.
    jump: jumped && open && (!g.hover || UNDERTOW_TUNE.jump) ? JUMP_SPEED : 0,
    airRight: g.airRight,
  }, track.clock)
  track.clock += Math.max(0, Math.min(0.25, dt))
  if (hv && hv.scrub > 0) track.rider.v *= 1 - hv.scrub
  // The bike's own air carries its sounds (lib/ships/flight.ts airCarrier; owner, 2026-12-31): one takeoff, one jump
  // sound and one landing, whatever the walker under it does while it flies (a held JUMP hops it again).
  const inAir = track.rider.mode !== 'road'
  if (inAir && roadBefore) { leaptOff = jumped && open; if (leaptOff) rideLeaps.n++ }
  if (!inAir) leaptOff = false
  airCarrier.on = true
  airCarrier.air = inAir
  airCarrier.leapt = inAir && leaptOff
  for (const e of events) {
    if (e.kind === 'line') {
      // The course whose line it is: its own timer and its own best.
      lapsFor(e.piece)
      const own = courseOf(c, e.piece)
      if (e.line === 'start') {
        const done = crossStart(track.laps, e.at, own.checks.length, e.forward)
        if (done !== null && track.laps.best === done) saveBest(own.def.id, done)
      } else crossCheck(track.laps, stackChecks(c, own).indexOf(e.piece), e.forward)
      if (e.forward) lastLine.piece = e.piece
    }
    if (e.kind === 'land') { lapsFor(e.piece); undertowLive.landedAt = track.clock; undertowLive.impact = landImpact(e.impact) }
    if (e.kind === 'lost' && g.hover) {
      // A hovercraft that flew off and fell too far (owner, 2026-12-31): back on the last line it crossed, still.
      respawn()
      break
    }
    if (e.kind === 'lost') {
      // Nothing caught you: the standard failsafe takes you out of the bike, where you sat down.
      endRide()
      queueMicrotask(() => { if (useShip.getState().seated) exitShip() })
      return
    }
  }
  trackHold.speed = track.rider.v
  if (g.hover) { undertowLive.scrape = track.rider.mode === 'road' ? hoverHit.scrape : 0; undertowLive.scrapeSide = hoverHit.scrapeSide }
  if (g.hover) hoverLook()
  followWalker()
}

/** How hard a landing hit, 0 to 1, from the share of the speed it cost (UNDERTOW_TUNE.land.hardAt is a full hit). */
export function landImpact(cost: number | undefined): number {
  return cost === undefined || !Number.isFinite(cost) ? 0 : Math.max(0, Math.min(1, cost / UNDERTOW_TUNE.land.hardAt))
}

/**
 * The camera's jolt as a hovercraft hits the course, gibsons down its up (never a roll): a quick drop and a damped
 * rebound over about a fifth of a second, by how hard it hit (UNDERTOW_TUNE.land.joltG at a full hit).
 */
export function landJolt(since: number, impact: number): number {
  if (!(since >= 0) || since > 0.4 || !(impact > 0)) return 0
  // Down to its deepest in 40 ms, a smaller rebound over its eighth of a second after, settled by 0.4 s.
  return UNDERTOW_TUNE.land.joltG * Math.min(1, impact) * Math.exp(-since / 0.1) * Math.sin((2 * Math.PI * since) / 0.16)
}

/** The last lap line a hovercraft crossed going forward (its respawn point), or -1: the course's start gate. */
const lastLine = { piece: -1 }
const hs = freshSurf()

/** A hovercraft that fell: on the last line crossed (else the start gate), on the middle of the deck, still. */
function respawn(): void {
  const c = course()
  const own = courseOf(c, track.rider.piece)
  const piece = lastLine.piece >= 0 ? lastLine.piece : own.gate + c.offset[own.def.id]
  const pl = c.placed[piece]
  placeRider(c, track.rider, piece, Math.min(pl.L, (pl.line?.s ?? 0) + 4))
  dropLap(track.laps)
  airCarrier.air = false
  hoverReset()
  cam.fresh = true
  walkerAt.at = null
  walkerAt.t = -Infinity
}

/** UNDERTOW's float and cushion this frame, for its look and voice (lib/ships/undertow/hover.ts floatFrame). */
function hoverLook(): void {
  const r = track.rider
  let wall = 0
  if (r.mode === 'road' && r.face === 'top') {
    const pl = course().placed[r.piece]
    surfAt(pl, 'top', Math.max(0, Math.min(pl.L, r.s)), 0, hs)
    const sec = hs.sec
    if (r.w > sec.aR && sec.lR > 0) wall = (r.w - sec.aR) / Math.max(1, edgeR(sec) - sec.aR)
    else if (r.w < -sec.aL && sec.lL > 0) wall = (-sec.aL - r.w) / Math.max(1, -sec.aL - edgeL(sec))
  }
  const since = track.clock - hoverHit.lipAt
  const lip = since >= 0 && since < 0.25 ? 1 - since / 0.25 : 0
  undertowLive.lipSide = hoverHit.side
  undertowLive.accel = shipFlight.accel ?? 0
  floatFrame(track.clock, r.v, useShip.getState().seated?.burn ?? 256, wall, lip, r.mode !== 'road', track.clock - undertowLive.landedAt)
}

/** How often the walker is set down where the bike is, seconds at the most. */
export const WALKER_EVERY_S = 0.1
/** The longest a walker's jump may stay in the air, seconds, the bike on the deck, before it is set down under the bike. */
export const WALKER_FALL_MAX_S = 1.5
/** The least the deck's up may share with the course's up for the walker to be set down on it (cos 45 degrees). */
export const WALKER_UP_MIN = Math.SQRT1_2
/** The walker's settings down on the course, for a picture run's log: taken and refused. */
export const walkerSet = { ok: 0, no: 0 }
const walkerAt = { t: -Infinity, at: null as Position | null }
const wOff = [0, 0, 0]

/**
 * The walker, and so your published place, kept where the bike is on the course (owner, 2026-12-30: "when I drive a
 * ways and then go into 3rd person and then rotate to go into cursor mode, the bike is back at the beginning of the
 * track???"): every WALKER_EVERY_S on the road, the gibson over the deck under the bike is where the walker stands
 * (store/useWalk.ts placeWalker), so the chain catches up through the walk's own open segment (movement anchoring),
 * hops like any walk's. (Stepped a gibson at a time instead, the chain fell much farther behind: more segments.) A hop
 * WALK would not make (past this machine's budget, across a line the planner refuses) is cut to as far toward the bike
 * as it will go; the rest is asked again a moment later. Not in the air: the walk's own jump carries the bike off the lip.
 */
function followWalker(): void {
  const r = track.rider, l = track.laid
  if (!l || r.mode !== 'road') return
  // A walker's jump still in the air WALKER_FALL_MAX_S after it began, the bike long back on the deck: set down under
  // the bike again (placeWalker ends the fall), never left ever farther behind (the JUMP probe, 2027-01-01: a walker
  // 40 gibsons back, still falling nine seconds on). Any other fall waits for its landing, as ever.
  if (walkFall.active && !(fallState()?.rose && fallSince !== null && track.clock - fallSince > WALKER_FALL_MAX_S)) return
  // Only on a deck the walker can stand on under its own down (within about 45 degrees of the course's up): set down
  // on a loop's side or its top, the walker fell, and the fall was taken for JUMP (owner, 2026-12-31: "the bike does
  // an odd spin while I'm going around the loop"). Round a loop it waits for the far side.
  if (r.up[1] < WALKER_UP_MIN) return
  if (track.clock - walkerAt.t < WALKER_EVERY_S) return
  const h = 0.5
  toWorld(l, r.at[0] + r.up[0] * h, r.at[1] + r.up[1] * h, r.at[2] + r.up[2] * h, wOff)
  const to: Position = { x: l.origin.x + BigInt(Math.round(wOff[0])), y: l.origin.y + BigInt(Math.round(wOff[1])), z: l.origin.z + BigInt(Math.round(wOff[2])) }
  if (walkerAt.at && walkerAt.at.x === to.x && walkerAt.at.y === to.y && walkerAt.at.z === to.z) return
  walkerAt.t = track.clock
  if (placeWalker(to)) { walkerAt.at = to; walkerSet.ok++; return }
  walkerSet.no++
  // Too far a hop for this machine's budget: as far toward the bike as it will go (halving the way, a few times), so
  // the walker never falls ever farther behind.
  const from = walkerAt.at
  if (!from) return
  const d = [Number(to.x - from.x), Number(to.y - from.y), Number(to.z - from.z)]
  for (let k = 0.5; k > 0.03; k /= 2) {
    const at: Position = { x: from.x + BigInt(Math.round(d[0] * k)), y: from.y + BigInt(Math.round(d[1] * k)), z: from.z + BigInt(Math.round(d[2] * k)) }
    if (at.x === from.x && at.y === from.y && at.z === from.z) return
    if (placeWalker(at)) { walkerAt.at = at; walkerSet.ok++; return }
  }
}

// The camera behind you on the course, eased in time.
const cam = { fresh: true, up: new Vector3(0, 1, 0), fwd: new Vector3(0, 0, -1), q: new Quaternion(), savedPos: new Vector3(), savedQuat: new Quaternion(), saved: false }
const camWant = new Quaternion(), camM = new Matrix4(), camF = new Vector3(), camU = new Vector3(), camR = new Vector3()
const cEye = new Vector3(), cPos = new Vector3(), cLook = new Vector3(), cRight = new Vector3(), cUp = new Vector3(), basisM = new Matrix4(), rollQ = new Quaternion(), courseQ = new Quaternion(), localQ = new Quaternion()
const Z = new Vector3(0, 0, 1)
const camV: [number, number, number] = [0, 0, 0]
/** How the chase camera looks down on you, radians, and how quickly its up and its way follow yours, seconds. */
const CAM_DOWN = (11 * Math.PI) / 180
/**
 * How quickly the camera's frame follows the bike's, seconds: one turn of the whole frame (way and up together, a
 * quaternion eased toward the bike's), never its way and its up apart. Eased apart, round a loop the way caught up with
 * the lagging up, the two lay along each other and the frame squared from them flipped about the bike (owner,
 * 2026-12-30: "the bike does a weird flip around the camera when going around the loop").
 */
export const FRAME_TAU = 0.1

/** The turn whose -Z is `fwd` and whose +Y is `up` squared to it, into `out`; false where the two lie along each other. */
export function camFrame(fwd: readonly number[], up: readonly number[], out: Quaternion): boolean {
  camF.set(fwd[0], fwd[1], fwd[2]).normalize()
  camU.set(up[0], up[1], up[2])
  camR.crossVectors(camF, camU)
  if (camR.lengthSq() < 1e-8) return false
  camR.normalize()
  camU.crossVectors(camR, camF).normalize()
  out.setFromRotationMatrix(camM.makeBasis(camR, camU, camF.negate()))
  return true
}

/**
 * The ride's frame and the camera on the course: at the end of the rig's frame (scene/Scene.tsx), after followCam.
 * `dt` seconds. Does nothing off the course.
 */
export function trackFrame(camera: Camera, dt: number): void {
  if (!trackOn()) return
  if (!placeCourse()) return
  // The track builder's camera over the open socket (scene/trackBuilderCam.ts), while building.
  if (builderCamOn()) {
    if (!cam.saved) { cam.savedPos.copy(camera.position); cam.savedQuat.copy(camera.quaternion); cam.saved = true }
    builderCamFrame(camera, dt, track.M)
    return
  }
  if (!track.riding) tryGetOn()
  if (!track.riding) return
  const cs = useCyberspace.getState()
  if (!cs.walking) return
  if (!track.paused) stepRide(dt)
  if (!track.riding) return
  const r = track.rider
  const k = cam.fresh ? 1 : 1 - Math.exp(-Math.max(0, dt) / FRAME_TAU)
  cam.fresh = false
  // The ride's camera frame (lib/track/follow.ts camUp, camFwd): the bike's surface frame on the road, in the air the up
  // it took off with, so it stays above and behind the bike through a jump and eases onto the landing's up.
  if (camFrame(r.camFwd, r.camUp, camWant)) cam.q.slerp(camWant, k)
  cam.fwd.set(0, 0, -1).applyQuaternion(cam.q)
  cam.up.set(0, 1, 0).applyQuaternion(cam.q)
  const behind = followCam.applied ? followCam.distance * 2 ** cs.scaleExp : 0
  cEye.set(r.at[0], r.at[1], r.at[2]).addScaledVector(vAt.set(r.camUp[0], r.camUp[1], r.camUp[2]), eyeG())
  // Square the camera's frame: its way, then its up.
  cRight.crossVectors(cam.fwd, cam.up).normalize()
  cUp.crossVectors(cRight, cam.fwd).normalize()
  const chase = useShip.getState().seated?.ground
  // On the way between the seat and behind (scene/followCam.ts share): how far along, eased, 0 in the seat.
  const share = followCam.applied ? followCam.share : 0
  const glides = !!chase?.chase?.glide
  if ((glides ? share > 0 : behind > 0.5) && chase?.chase?.level !== undefined) {
    // The vehicle's own chase framing (lib/ships/ground/ride.ts chase, as scene/followCam.ts frames it off the course):
    // level along the road's frame, the horizon and the road's vanishing point at the screen's middle, the camera
    // `rise` over the eye (more as the fans open) and the arm's length behind (owner, 2026-12-30). On the way from the
    // seat it looks the same way, from the eye up and over the tail to there (followCam lift): the course's frame.
    const rise = (chaseRise(chase, shipFlight.fans ?? 0) ?? 0) * 2 ** cs.scaleExp * (glides ? share : 1)
    const lift = glides ? followCam.lift * 2 ** cs.scaleExp : 0
    cPos.copy(cEye).addScaledVector(cam.fwd, -behind).addScaledVector(cUp, rise + lift)
    cLook.copy(cam.fwd)
  } else if (behind > 0.5) {
    cPos.copy(cEye).addScaledVector(cam.fwd, -behind * Math.cos(CAM_DOWN)).addScaledVector(cUp, behind * Math.sin(CAM_DOWN) + 0.4)
    cLook.copy(cEye).addScaledVector(cam.fwd, 6).sub(cPos).normalize()
  } else {
    cPos.copy(cEye)
    cLook.copy(cam.fwd)
  }
  // A hard landing jolts the view down and back (landJolt), in the seat and behind, never rolled.
  if (chase?.hover) cPos.addScaledVector(cUp, -landJolt(track.clock - undertowLive.landedAt, undertowLive.impact))
  // In a closed glass ring the camera stays on your side of the glass: inside it riding the inside, outside riding the skin.
  const onPl = r.mode === 'road' ? track.course?.placed[r.piece] : undefined
  if (onPl && behind > 0.5) { camV[0] = cPos.x; camV[1] = cPos.y; camV[2] = cPos.z; if (keepCamInTube(onPl, r.s, r.face, camV)) cPos.set(camV[0], camV[1], camV[2]) }
  if (track.shot) {
    cPos.set(...track.shot.at)
    cLook.set(...track.shot.look).sub(cPos).normalize()
    cUp.set(...(track.shot.up ?? [0, 1, 0]))
  }
  cRight.crossVectors(cLook, cUp).normalize()
  cUp.crossVectors(cRight, cLook).normalize()
  basisM.makeBasis(cRight, cUp, vAt.copy(cLook).negate())
  localQ.setFromRotationMatrix(basisM)
  // The lean's share in the camera's roll (lib/ships/ground/ride.ts camRoll).
  if (shipFlight.camRoll && !track.shot) localQ.multiply(rollQ.setFromAxisAngle(Z, -shipFlight.camRoll))
  // Into render space.
  if (!cam.saved) { cam.savedPos.copy(camera.position); cam.savedQuat.copy(camera.quaternion); cam.saved = true }
  track.M.decompose(vAt, courseQ, cRight)
  camera.position.copy(cPos).applyMatrix4(track.M)
  camera.quaternion.copy(courseQ).multiply(localQ)
  camera.updateMatrixWorld()
  // What LOOK turns round (lib/ships/rideLook.ts): the bike's eye, and its up, in render space.
  rideLookAbout.valid = !track.shot
  rideLookAbout.orbit = glides ? share > 0 : behind > 0.5
  rideLookAbout.seat = 1 - share
  // Its up is the bike's own (the surface's), whatever way the course has turned it: the look's pitch is read against it.
  rideLookAbout.own = true
  rideLookAbout.pivot.copy(cEye).applyMatrix4(track.M)
  rideLookAbout.up.set(r.camUp[0], r.camUp[1], r.camUp[2]).applyQuaternion(courseQ).normalize()
}

/** The camera as the rig left it, before the rig's next frame (scene/Scene.tsx, first thing). */
export function trackRestore(camera: Camera): void {
  if (!cam.saved) return
  camera.position.copy(cam.savedPos)
  camera.quaternion.copy(cam.savedQuat)
  camera.updateMatrixWorld()
  cam.saved = false
}

// ---------------------------------------------------------------- the bike on the course

const bP = new Vector3(), bUp = new Vector3(), bFwd = new Vector3(), bRight = new Vector3(), bBack = new Vector3(), bQ = new Quaternion(), bLean = new Quaternion(), bYaw = new Quaternion()
const Y = new Vector3(0, 1, 0)
/** How far a hovercraft is lifted at a right-angle bank, gibsons: about its half span as drawn (lib/ships/undertow/look.ts). */
const UNDERTOW_BANK_LIFT = (UNDERTOW_SPAN / 2) * UNDERTOW_SCALE * 0.85
const pw = new Matrix4(), pwInv = new Matrix4(), want = new Matrix4(), pScale = new Vector3(), pPos = new Vector3(), pQuat = new Quaternion()
let moved = false

/**
 * The bike you ride drawn on the course (scene/ships/ShipOutside.tsx, at the end of its frame): its pivot (the rider's
 * eye) on the course and the bike turned to it, rolled about its nose by `roll` (radians, as ShipOutside leans it). Off the course it puts the
 * pivot back as ShipOutside keeps it and says false.
 *
 * The ride height is the one it has on the ground (lib/ships/outside.ts: a ground vehicle is built about its rider's
 * eye, a walker's eye over its wheels): the eye MARKER_EYE over the deck along the deck's up, so the tires' contact
 * patches are on the deck's drawn top, which is the surface the ride follows (lib/track/mesh.ts and surface.ts share
 * sectionPoint), the same height the camera's eye is at (trackFrame). Upside down, in the loop, on a wall: the same,
 * along that surface's up (owner, 2026-12-30: "the hornet is sinking into the track so I can't see the bottom of the
 * tire"; it was drawn about the walker's eye over its lifted marker, half a gibson low).
 */
export function placeTrackBike(pivot: Object3D, bike: Object3D, roll: number): boolean {
  if (!track.riding || !track.valid) {
    if (moved) { pivot.quaternion.identity(); pivot.scale.set(1, 1, 1); moved = false }
    return false
  }
  const r = track.rider
  track.M.decompose(pPos, courseQ, pScale)
  bP.set(r.at[0], r.at[1], r.at[2]).applyMatrix4(track.M)
  bUp.set(r.up[0], r.up[1], r.up[2]).applyQuaternion(courseQ).normalize()
  bFwd.set(r.fwd[0], r.fwd[1], r.fwd[2]).applyQuaternion(courseQ).normalize()
  bRight.crossVectors(bFwd, bUp).normalize()
  bFwd.crossVectors(bUp, bRight).normalize()
  bBack.copy(bFwd).negate()
  // A hovercraft's nose drawn ahead of its path (ARC LAG, lib/ships/undertow/hover.ts), turned about its up before the bank.
  const nose = useShip.getState().seated?.ground?.hover ? undertowLive.noseYaw : 0
  bQ.setFromRotationMatrix(basisM.makeBasis(bRight, bUp, bBack)).multiply(bYaw.setFromAxisAngle(Y, -nose)).multiply(bLean.setFromAxisAngle(Z, roll))
  const parent = pivot.parent
  if (!parent) return false
  parent.updateWorldMatrix(true, false)
  pw.copy(parent.matrixWorld)
  pw.decompose(pPos, pQuat, pScale)
  // A hovercraft banked about its eye would sink its low pad into the deck: lifted by the bank, so the pad stays over it.
  const bankLift = useShip.getState().seated?.ground?.hover ? Math.abs(Math.sin(roll)) * UNDERTOW_BANK_LIFT : 0
  bP.addScaledVector(bUp, (eyeG() + bankLift) * pScale.x)
  want.compose(bP, bQ, pScale)
  pwInv.copy(pw).invert()
  want.premultiply(pwInv)
  want.decompose(pivot.position, pivot.quaternion, pivot.scale)
  bike.quaternion.identity()
  moved = true
  return true
}
