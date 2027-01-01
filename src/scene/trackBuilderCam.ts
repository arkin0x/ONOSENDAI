/**
 * trackBuilderCam.ts - the track builder's camera and its touch on the scene (store/trackBuilder.ts), while building:
 * the camera over the open socket, where the next piece goes, or over the whole track; a drag turns it round, a pinch
 * or the wheel brings it nearer or farther, a tap on a placed piece picks it (PLACE then replaces it) and a tap on
 * nothing goes back to the open end. While building, a press on the scene is the builder's alone (no block is mined or
 * placed under it). LOCAL ONLY, behind a preview's `?trackbuilder=1`. It draws nothing and sends nothing.
 *
 * | View | Where the camera is |
 * |---|---|
 * | follow | behind and over the open socket, looking down the way the next piece runs, its up the socket's |
 * | overview | high over the middle of the whole track, north up, the whole of it in sight |
 *
 * The camera is put in scene/trackRide.ts trackFrame, at the end of the rig's frame, and put back before the next one
 * (trackRestore), as the ride's is: the walker stays where it stood, on the start line.
 */

import { Matrix4, Quaternion, Vector3, type Camera, type PerspectiveCamera } from 'three'
import { trackBuilderOn } from '../lib/track/builder/flag'
import { builderKit } from '../lib/track/builder/kits'
import { stepMove } from '../lib/track/builder/build'
import { ghostSteps, openSocket, trackBuilder, useTrackBuilder } from '../store/trackBuilder'
import { isSceneCanvas } from './sceneCanvas'

/** The camera's own turn and reach, set by a drag, a pinch or the wheel. */
export const builderOrbit = { yaw: 0, pitch: 0.8, zoom: 1 }
/** Where the builder's camera stood last frame, course space (for the course's detail levels), and whether it is up. */
export const builderCamAt = { p: new Vector3(), valid: false }

/** Whether the builder's camera is the camera now: the builder up, with a track. */
export function builderCamOn(): boolean {
  if (!trackBuilderOn()) return false
  const s = useTrackBuilder.getState()
  return s.open && !!s.laid
}

const eye = new Vector3(), look = new Vector3(), up = new Vector3()
const curEye = new Vector3(), curLook = new Vector3(), curUp = new Vector3(0, 1, 0)
let fresh = true
const p = new Vector3(), T = new Vector3(), U = new Vector3(), R = new Vector3(), tmp = new Vector3()
const gEnd = new Matrix4(), gP = new Vector3()
const basis = new Matrix4(), q = new Quaternion(), courseQ = new Quaternion(), mPos = new Vector3(), mScale = new Vector3()
/** Course space to the camera's clip space, as last drawn (picking a piece by a tap). */
const pickVP = new Matrix4()
let pickValid = false
/** How quickly the camera follows a new socket, seconds. */
const TAU = 0.18
let lastView: string = ''

/** The whole track's middle and size (course space), once per change. */
let boxFor = -1
const boxC = new Vector3()
let boxR = 0
function trackBox(): void {
  const s = useTrackBuilder.getState()
  if (boxFor === s.version || !s.laid) return
  boxFor = s.version
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const pl of s.laid.course.placed) for (let i = 0; i < pl.n; i += 8) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pl.p[i * 3 + k]); hi[k] = Math.max(hi[k], pl.p[i * 3 + k]) }
  boxC.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)
  boxR = Math.max(64, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2)
}

/** The builder's camera this frame: eased toward where it should be, then into render space by `M` (course to render). */
export function builderCamFrame(camera: Camera, dt: number, M: Matrix4): void {
  const s = useTrackBuilder.getState()
  const at = openSocket(s) ?? s.sockets[s.sockets.length - 1]
  if (!s.build || !at) return
  const k = builderKit(s.build.kit)
  const scale = k.half / 12
  if (s.view !== lastView) { lastView = s.view }
  if (s.view === 'overview') {
    trackBox()
    const d = Math.min(4800, (boxR * 1.35 + 120) * builderOrbit.zoom)
    // High over the middle, tipped a little south so the track reads in depth; turned round by the drag.
    const tilt = 0.35
    tmp.set(Math.sin(builderOrbit.yaw) * tilt, 1, Math.cos(builderOrbit.yaw) * tilt).normalize()
    eye.copy(boxC).addScaledVector(tmp, d)
    look.copy(boxC)
    up.set(-Math.sin(builderOrbit.yaw), 0, -Math.cos(builderOrbit.yaw))
  } else {
    const e = at.elements
    p.set(e[12], e[13], e[14]); U.set(e[4], e[5], e[6]).normalize(); T.set(-e[8], -e[9], -e[10]).normalize(); R.crossVectors(T, U).normalize()
    // The ghost's far end: the camera frames the socket and the piece about to be laid, a long one from further back.
    gEnd.copy(at)
    for (const st of ghostSteps(s)) gEnd.multiply(stepMove(s.build.kit, st))
    gP.setFromMatrixPosition(gEnd)
    const reach = gP.distanceTo(p)
    const d = Math.max(220 * scale, reach * 0.85) * builderOrbit.zoom
    const cp = Math.cos(builderOrbit.pitch), sp = Math.sin(builderOrbit.pitch)
    // Behind the socket and over it, turned round its up by the drag.
    tmp.copy(T).multiplyScalar(-cp * Math.cos(builderOrbit.yaw)).addScaledVector(R, cp * Math.sin(builderOrbit.yaw)).addScaledVector(U, sp)
    look.copy(p).lerp(gP, 0.5).addScaledVector(T, reach < 1 ? 60 * scale : 0)
    eye.copy(look).addScaledVector(tmp, d)
    up.copy(U)
  }
  const kk = fresh ? 1 : 1 - Math.exp(-Math.max(0, dt) / TAU)
  fresh = false
  curEye.lerp(eye, kk); curLook.lerp(look, kk); curUp.lerp(up, kk).normalize()
  // The camera's frame in course space, then into render space.
  const f = tmp.copy(curLook).sub(curEye)
  if (f.lengthSq() < 1e-9) return
  f.normalize()
  const r = R.crossVectors(f, curUp)
  if (r.lengthSq() < 1e-9) r.set(1, 0, 0)
  r.normalize()
  const u = U.crossVectors(r, f).normalize()
  basis.makeBasis(r, u, f.clone().negate())
  q.setFromRotationMatrix(basis)
  M.decompose(mPos, courseQ, mScale)
  camera.position.copy(curEye).applyMatrix4(M)
  camera.quaternion.copy(courseQ).multiply(q)
  camera.updateMatrixWorld()
  builderCamAt.p.copy(curEye)
  builderCamAt.valid = true
  const pc = camera as PerspectiveCamera
  pickVP.copy(pc.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(M)
  pickValid = true
}

/** The camera eases from where it is next time (a new track, the view switched by hand stays eased). */
export function builderCamFresh(): void {
  fresh = true
}

// ---------------------------------------------------------------- touch on the scene

const clip = new Vector3()
/** The placed piece nearest a tap (CSS pixels), within reach, as its build step; -1 the start piece; null none. */
export function pickAt(x: number, y: number, w: number, h: number, reach = 36): number | null {
  const s = useTrackBuilder.getState()
  if (!pickValid || !s.laid) return null
  let best = reach, got: number | null = null
  const placed = s.laid.course.placed
  for (let i = 0; i < placed.length; i++) {
    const pl = placed[i]
    const every = Math.max(1, Math.floor(pl.n / 24))
    for (let j = 0; j < pl.n; j += every) {
      clip.set(pl.p[j * 3], pl.p[j * 3 + 1], pl.p[j * 3 + 2]).applyMatrix4(pickVP)
      if (clip.z < -1 || clip.z > 1) continue
      const sx = (clip.x * 0.5 + 0.5) * w, sy = (0.5 - clip.y * 0.5) * h
      const d = Math.hypot(sx - x, sy - y)
      if (d < best) { best = d; got = s.laid.stepOf[i] }
    }
  }
  return got
}

/** Where placed piece `i`, `frac` of the way along, is on the screen (CSS pixels), as last drawn; null off screen. For the pictures. */
export function builderScreenPoint(i: number, frac: number, w: number, h: number): [number, number] | null {
  const pl = useTrackBuilder.getState().laid?.course.placed[i]
  if (!pickValid || !pl) return null
  const j = Math.min(pl.n - 1, Math.max(0, Math.round((pl.n - 1) * frac)))
  clip.set(pl.p[j * 3], pl.p[j * 3 + 1], pl.p[j * 3 + 2]).applyMatrix4(pickVP)
  if (clip.z < -1 || clip.z > 1) return null
  return [(clip.x * 0.5 + 0.5) * w, (0.5 - clip.y * 0.5) * h]
}

const pointers = new Map<number, { x: number; y: number; x0: number; y0: number }>()
let dragged = false
let pinch0 = 0
let zoom0 = 1

function onScene(ev: Event): boolean {
  return builderCamOn() && useTrackBuilder.getState().sheet === null && isSceneCanvas(ev.target as HTMLCanvasElement | null)
}

function down(ev: PointerEvent): void {
  if (!onScene(ev)) return
  ev.stopPropagation()
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, x0: ev.clientX, y0: ev.clientY })
  if (pointers.size === 1) dragged = false
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); zoom0 = builderOrbit.zoom; dragged = true }
}

function move(ev: PointerEvent): void {
  const pt = pointers.get(ev.pointerId)
  if (!pt) return
  ev.stopPropagation()
  const dx = ev.clientX - pt.x, dy = ev.clientY - pt.y
  pt.x = ev.clientX; pt.y = ev.clientY
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()]
    const d = Math.hypot(a.x - b.x, a.y - b.y)
    if (pinch0 > 0 && d > 0) builderOrbit.zoom = clampZoom(zoom0 * (pinch0 / d))
    return
  }
  if (!dragged && Math.hypot(ev.clientX - pt.x0, ev.clientY - pt.y0) > 8) dragged = true
  if (dragged) {
    builderOrbit.yaw -= dx * 0.006
    builderOrbit.pitch = Math.max(0.08, Math.min(1.45, builderOrbit.pitch + dy * 0.005))
  }
}

function lift(ev: PointerEvent): void {
  const pt = pointers.get(ev.pointerId)
  if (!pt) return
  ev.stopPropagation()
  pointers.delete(ev.pointerId)
  if (pointers.size === 0 && !dragged && ev.type === 'pointerup') {
    const el = ev.target as HTMLElement | null
    const box = el?.getBoundingClientRect?.() ?? { left: 0, top: 0, width: innerWidth, height: innerHeight }
    trackBuilder.pickStep(pickAt(ev.clientX - box.left, ev.clientY - box.top, box.width, box.height))
  }
  if (pointers.size < 2) pinch0 = 0
}

const clampZoom = (z: number): number => Math.max(0.35, Math.min(6, z))

function wheel(ev: WheelEvent): void {
  if (!onScene(ev)) return
  ev.stopPropagation()
  ev.preventDefault()
  builderOrbit.zoom = clampZoom(builderOrbit.zoom * Math.exp(ev.deltaY * 0.0012))
}

/** A press the builder took is never a click, a tap or a menu on the scene either. */
function swallow(ev: Event): void {
  if (onScene(ev)) { ev.stopPropagation(); if (ev.type === 'contextmenu') ev.preventDefault() }
}

if (typeof window !== 'undefined' && trackBuilderOn()) {
  window.addEventListener('pointerdown', down, true)
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', lift, true)
  window.addEventListener('pointercancel', lift, true)
  window.addEventListener('wheel', wheel, { capture: true, passive: false })
  for (const t of ['click', 'dblclick', 'contextmenu', 'mousedown', 'mouseup', 'touchstart', 'touchend']) window.addEventListener(t, swallow, true)
  useTrackBuilder.subscribe((s, prev) => {
    if (s.relay !== prev.relay || (s.open && !prev.open)) { fresh = true; builderOrbit.yaw = 0; builderOrbit.pitch = 0.8; builderOrbit.zoom = 1 }
    if (s.view !== prev.view) { builderOrbit.yaw = 0; builderOrbit.zoom = 1 }
    if (!s.open) builderCamAt.valid = false
  })
}
