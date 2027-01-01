/**
 * surveyCam.ts - the camera of the Region Marker's size survey (store/markerSurvey.ts; regions/
 * HANDOFF-TIER-PICKER-2026-12-31.md §3): out of your eye to behind you, up, and out through the 2^x zoom until the
 * chosen region fits what the place card leaves of the screen; on to another tier from wherever it is; home again.
 *
 * A PICTURE OVER THE RIG, NOTHING MORE. The rig (scene/Scene.tsx Rig) goes on exactly as it was, in WALK, your eye
 * where it was, facing the way you faced: this takes the camera last in the frame (after followCam.ts, the wells' roll,
 * the test course and LOOK on a bike) and gives it back first in the next, as followCam.ts does. So putting the view
 * back needs nothing remembered but the scale: the last beat eases from the survey's picture onto the rig's own,
 * which is where you were.
 *
 * THE MOVE. An orbit about a point (`a`, gibsons from the middle of your gibson), at a soft-log zoom `z`
 * (lib/marker/surveyZoom.ts), looking along -`d`. It starts as the camera stands: the point is the camera itself, the
 * zoom 0, the direction the way it looks, so pulling out is pulling back along your line of sight, into third person.
 * A move eases z with a cubic that starts at the speed the zoom already has (a tier picked mid-move turns it round
 * smoothly) and arrives at rest; the point goes from where it was to the region's middle by the distance (so on
 * screen it moves evenly), the direction turns level with where you faced, to one side and up, over the same beat.
 *
 * THE 2^X ZOOM. The distance in gibsons picks the scene's scale (surveyZoom splitZoom: the camera RENDER_LOW to twice
 * that in render cells out), set in the store as Q and E set it, and the picture is drawn at the scale the scene was
 * last committed at (lib/renderFrame.ts committedScale), so the frame a step lands on shows the same picture at half
 * the render distance: no jump. Never under the scale the survey began at; back to exactly that one at the end.
 *
 * WALK UNDERNEATH. While this holds the camera the walk's own frame is held too (the rig skips its ticks): the walk
 * steps in render cells, and at 2^26 a well's pull or a fall's next step would have been 2^26 gibsons.
 */

import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { committedAnchor, committedScale } from '../lib/renderFrame'
import { itemCentre, type ViewAxes } from '../lib/space'
import type { Box } from '../lib/coverBand'
import {
  aimShare, bandTangents, distanceOf, fitDistance, moveSeconds, regionCentreOffset, slerpDir, smooth01, splitZoom, surveyDirection,
  surveyBand, zoomAt, zoomOf, type V3, type ZoomMove,
} from '../lib/marker/surveyZoom'
import { surveyCam } from './surveyCamState'
import { finishSurvey, markSurveySettled, setSurveyDrop, setSurveyEngaged, surveyCardBox, useMarkerSurvey } from '../store/markerSurvey'

export { surveyCam }

/** The rig's pose this frame, put back first thing in the next (surveyCamRestore). */
const rigPos = new Vector3()
const rigQuat = new Quaternion()

/** How long the picture takes to leave the rig's, and to give it back, seconds. */
const BLEND_IN_S = 0.4
const BLEND_OUT_S = 0.3

interface Held {
  /** The scale the survey began at: never under it, and back to it at the end. */
  e0: number
  /** The scale the survey last set: only that one is put back should WALK end under it (TERRAIN's close gives its own back). */
  set: number
  /** The world's up and the way you looked (back out from the eye), cyberspace. */
  up: V3
  /** Where it began: the point (the camera itself) and the direction, for the way home. */
  a0: V3
  d0: V3
  /** Now: zoom and its speed, the point, the direction. */
  z: number
  v: number
  a: V3
  d: V3
  move: ZoomMove
  aFrom: V3
  aTo: V3
  dFrom: V3
  dTo: V3
  /** The ask and the leaving the move is for. */
  ask: number
  leaving: boolean
  /** The framing the move was fitted to (the card's box and the lens), so a change re-fits it. */
  fit: string
  tIn: number
  tOut: number | null
}

let held: Held | null = null

/**
 * The survey's own clock, seconds: real time divided by surveyCam.slow (1, or more on a picture script's ask, so a strip
 * of frames can catch a move that takes a second and a half). Only ever goes forward.
 */
let clock = 0
let clockAt: number | null = null
function tick(): number {
  const real = performance.now()
  if (clockAt !== null) clock += Math.max(0, real - clockAt) / 1000 / Math.max(1, surveyCam.slow)
  clockAt = real
  return clock
}

const AX = { x: 0, y: 1, z: 2 } as const
/** A cyberspace vector in the render frame of `axes`. */
function toRender(axes: ViewAxes, v: V3, out: Vector3): Vector3 {
  return out.set(v[AX[axes.right.axis]] * axes.right.dir, v[AX[axes.up.axis]] * axes.up.dir, v[AX[axes.out.axis]] * axes.out.dir)
}
/** A render vector in cyberspace, through `axes`. */
function toCs(axes: ViewAxes, r: Vector3): [number, number, number] {
  const c: [number, number, number] = [0, 0, 0]
  c[AX[axes.right.axis]] = r.x * axes.right.dir
  c[AX[axes.up.axis]] = r.y * axes.up.dir
  c[AX[axes.out.axis]] = r.z * axes.out.dir
  return c
}
const unit = (v: V3): [number, number, number] => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

/** The scale back to where the survey found it, if the survey moved it and nothing has moved it since. */
function scaleBack(): void {
  const h = held
  if (!h) return
  const cs = useCyberspace.getState()
  if (cs.scaleExp !== h.e0 && cs.scaleExp === h.set) cs.adjustScale(h.e0 - cs.scaleExp)
}

/** Let go: the scale back, nothing held. */
function release(): void {
  scaleBack()
  clockAt = null
  held = null
  surveyCam.engaged = false
  surveyCam.band = null
  surveyCam.gibsons = 0
  setSurveyEngaged(false)
  setSurveyDrop(null)
}

/** The last framing worked out, kept while nothing it came from changes (the card is measured four times a second). */
let framed: { card: unknown; width: number; height: number; left: number; top: number; fov: number; out: { key: string; band: Box | null } } | null = null

/** The framing key and the band for the card as last measured. */
function framing(width: number, height: number, left: number, top: number, fov: number): { key: string; band: Box | null } {
  const card = surveyCardBox()
  const f = framed
  if (f && f.card === card && f.width === width && f.height === height && f.left === left && f.top === top && f.fov === fov) return f.out
  const out = frame(card, width, height, left, top, fov)
  framed = { card, width, height, left, top, fov, out }
  return out
}

function frame(card: ReturnType<typeof surveyCardBox>, width: number, height: number, left: number, top: number, fov: number): { key: string; band: Box | null } {
  const box = card ? { left: card.left - left, top: card.top - top, right: card.right - left, bottom: card.bottom - top } : null
  const band = surveyBand(width, height, box)
  return { key: `${width}x${height}|${fov.toFixed(2)}|${band ? `${Math.round(band.top)},${Math.round(band.bottom)}` : '-'}`, band }
}

/** Where the move goes for what is asked now. */
function targetFor(h: Held, fov: number, width: number, height: number, band: Box | null): { z: number; a: V3; d: V3 } {
  const s = useMarkerSurvey.getState()
  if (s.leaving || s.tier === null || !s.at) return { z: 0, a: h.a0, d: h.d0 }
  const d = surveyDirection(h.d0, h.up)
  const { tx, ty } = bandTangents(fov, width, height, band)
  return { z: zoomOf(fitDistance(2 ** s.tier, d, h.up, tx, ty)), a: regionCentreOffset(s.at, s.tier), d }
}

/** A new move from wherever the survey is now. */
function retarget(h: Held, now: number, to: { z: number; a: V3; d: V3 }): void {
  h.move = { z0: h.z, z1: to.z, v0: h.v, t0: now, seconds: moveSeconds(to.z - h.z) }
  h.aFrom = h.a
  h.aTo = to.a
  h.dFrom = h.d
  h.dTo = to.d
  h.tOut = null
}

/** Put the rig's camera back, first thing in the rig's frame: the rig goes on from where it left off. */
export function surveyCamRestore(camera: { position: Vector3; quaternion: Quaternion }): void {
  if (!surveyCam.applied) return
  camera.position.copy(rigPos)
  camera.quaternion.copy(rigQuat)
  surveyCam.applied = false
}

const scratch = new Vector3()
const aimV = new Vector3()
const camV = new Vector3()
const fwdV = new Vector3()
const upV = new Vector3()
const look = new Matrix4()
const shotQuat = new Quaternion()

/**
 * The survey's picture, last thing in the rig's frame: `eye` is your eye as the rig and followCam left it this frame.
 * `size` is the canvas, as three has it.
 */
export function surveyCamApply(camera: PerspectiveCamera, size: { width: number; height: number; left: number; top: number }, eye: Vector3): void {
  surveyCam.applied = false
  const sv = useMarkerSurvey.getState()
  if (!sv.active || !sv.at || sv.tier === null) { if (held) release(); return }
  const cs = useCyberspace.getState()
  // WALK ended under it (TERRAIN closed, a spectation): the scale back at once, and nothing to ease home to.
  if (!cs.walking) { release(); finishSurvey(); return }
  const now = tick()
  rigPos.copy(camera.position)
  rigQuat.copy(camera.quaternion)
  surveyCam.eye.copy(eye)
  const axes = cs.axes()
  const e = committedScale() ?? cs.scaleExp
  const k = 2 ** e
  const c = itemCentre(sv.at, alignedOrigin(committedAnchor() ?? cs.anchor, e), e, axes)
  const fov = camera.fov
  const fit = framing(size.width, size.height, size.left, size.top, fov)

  let h = held
  if (!h) {
    // Taking hold: the camera as it stands is where the orbit starts, and where it comes home to.
    const at = toCs(axes, scratch.set(rigPos.x - c[0], rigPos.y - c[1], rigPos.z - c[2]).multiplyScalar(k))
    const back = unit(toCs(axes, fwdV.set(0, 0, 1).applyQuaternion(rigQuat)))
    const up = unit(toCs(axes, upV.set(0, 1, 0)))
    h = held = {
      e0: cs.scaleExp, set: cs.scaleExp, up, a0: at, d0: back, z: 0, v: 0, a: at, d: back,
      move: { z0: 0, z1: 0, v0: 0, t0: now, seconds: 1 }, aFrom: at, aTo: at, dFrom: back, dTo: back,
      ask: -1, leaving: false, fit: '', tIn: now, tOut: null,
    }
    surveyCam.engaged = true
    setSurveyEngaged(true)
    setSurveyDrop(scaleBack)
  }
  if (h.ask !== sv.ask || h.leaving !== sv.leaving) {
    h.ask = sv.ask
    h.leaving = sv.leaving
    h.fit = fit.key
    retarget(h, now, targetFor(h, fov, size.width, size.height, fit.band))
    markSurveySettled(false)
  } else if (h.fit !== fit.key && !h.leaving) {
    // The card changed size, the screen turned: fitted again from where the camera is.
    h.fit = fit.key
    const to = targetFor(h, fov, size.width, size.height, fit.band)
    if (Math.abs(to.z - h.move.z1) > 0.02) retarget(h, now, to)
  }
  surveyCam.band = h.leaving ? null : fit.band

  const m = zoomAt(h.move, now)
  h.z = m.z
  h.v = m.v
  const w = aimShare(m.z, h.move.z0, h.move.z1, m.u)
  h.a = [h.aFrom[0] + (h.aTo[0] - h.aFrom[0]) * w, h.aFrom[1] + (h.aTo[1] - h.aFrom[1]) * w, h.aFrom[2] + (h.aTo[2] - h.aFrom[2]) * w]
  h.d = slerpDir(h.dFrom, h.dTo, smooth01(m.u))
  if (m.u >= 1 && !h.leaving) markSurveySettled(true)

  // The 2^x zoom: the scale this distance is drawn at, set as Q and E set it. Drawn at the committed one (above).
  const dist = distanceOf(m.z)
  const want = splitZoom(dist, h.e0).scaleExp
  if (want !== cs.scaleExp) { cs.adjustScale(want - cs.scaleExp); h.set = want }

  // The picture, in the frame the scene is drawn in.
  toRender(axes, h.a, aimV).multiplyScalar(1 / k).add(scratch.set(c[0], c[1], c[2]))
  toRender(axes, h.d, fwdV)
  camV.copy(aimV).addScaledVector(fwdV, dist / k)
  fwdV.negate()
  toRender(axes, h.up, upV)
  look.lookAt(camV, scratch.copy(camV).add(fwdV), upV)
  shotQuat.setFromRotationMatrix(look)

  // Into the picture from the rig's, and, home, back out of it onto the rig's, once the scale is back.
  let b = smooth01((now - h.tIn) / BLEND_IN_S)
  if (h.leaving && m.u >= 1 && cs.scaleExp === h.e0 && e === h.e0) {
    if (h.tOut === null) h.tOut = now
    const out = 1 - smooth01((now - h.tOut) / BLEND_OUT_S)
    if (out <= 0) { release(); finishSurvey(); return }
    b = Math.min(b, out)
  }
  camera.position.lerpVectors(rigPos, camV, b)
  camera.quaternion.slerpQuaternions(rigQuat, shotQuat, b)
  camera.updateMatrixWorld()
  surveyCam.gibsons = dist
  surveyCam.applied = true
  // A picture script's trace (surveyCamState trace): where your gibson is on screen each frame, and the scale drawn.
  const trace = surveyCam.trace
  if (trace) {
    const p = scratch.set(c[0], c[1], c[2]).project(camera)
    trace.push([Math.round(now * 1000), e, (p.x + 1) * size.width / 2, (1 - p.y) * size.height / 2])
    if (trace.length > 4000) trace.splice(0, trace.length - 4000)
  }
}

/** Whether the survey has the scene drawn at `scaleExp` above the scale it began at (the K field rests there: scene/Scene.tsx World). */
export function surveyZoomedAt(scaleExp: number): boolean {
  return held !== null && scaleExp > held.e0
}

/** For tests: forget any survey the camera holds. */
export function resetSurveyCamForTest(): void {
  held = null
  surveyCam.engaged = false
  surveyCam.applied = false
  surveyCam.band = null
  surveyCam.gibsons = 0
}
