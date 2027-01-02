/**
 * cockpit.ts - a hovercraft after UNDERTOW from the seat (APSIS, NOCTURNE), the way UNDERTOW's is drawn
 * (undertow/undertowCockpit.ts, whose every rule it keeps): the craft's own model from its own eye, its hood ahead, its
 * dash and its lights live (undertow/state.ts), the middle of the view clear. LOOK turns the head, never the craft.
 *
 * Drawn in the eye's own space after the world (look/cockpit.ts), kept level on the surface you ride, banked by the
 * share of the bank the camera does not take. The model must have come (its data.ts): until then it is empty.
 */

import { BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, NoBlending, Vector3, type Camera, type Material, type MeshStandardMaterial, type WebGLRenderer } from 'three'
import { COCKPIT_ORDER, type Cockpit } from '../look/cockpit'
import type { ShipFlightState } from '../look/shipFlightState'
import { shipFlight } from '../flight'
import { rideLook, rideLookAbout } from '../rideLook'
import { ridePitch } from '../ground/ride'
import { undertowLive as hoverLive } from '../undertow/state'
import type { HoverCraft } from './craft'

/** The seat's share of the craft's reflections: the hood fills the lower view under the studio's overhead light. */
export const SEAT_ENV = 0.35

const ease = (now: number, to: number, dt: number, tau: number): number => now + (to - now) * (1 - Math.exp(-dt / tau))
const num = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export function buildHoverCockpit(craft: HoverCraft): Cockpit {
  const group = new Group()
  const mod = craft.module()
  const EYE = craft.look.eye, FRONT = craft.look.front, SCALE = craft.look.scale
  if (!mod) return { group, layout() { /* empty */ }, update() { /* empty */ }, stats: () => ({ draws: 0, triangles: 0 }), dispose() { /* empty */ } }
  const body = mod.buildBody({ seat: true })
  for (const m of body.materials) { const lit = m as MeshStandardMaterial; if (lit.isMeshStandardMaterial) lit.envMapIntensity *= SEAT_ENV }
  const ride = craft.kind().ground!
  // The craft's pose from the eye: level, banked, the eye at the origin; each part's own place in the craft after it.
  const root = body.group
  root.matrixAutoUpdate = false
  const pose = new Matrix4(), turn = new Matrix4(), at = new Matrix4().makeTranslation(-EYE[0], -(EYE[1] - (ride.seat?.down ?? 0)), -(EYE[2] + (ride.seat?.back ?? 0)))
  const size = new Matrix4().makeScale(SCALE, SCALE, SCALE)
  const eyeOf = new Map<Mesh, Matrix4>()
  const camFwd = new Vector3()
  let drawnFrame = -1, pitchStep = 0, pitchFresh = true
  let order = 0
  // A solid material moved into the see-through list: no blending, so it paints exactly as a solid one, in one pass
  // (as undertow/undertowCockpit.ts: the world's see-through things, the black sun, never show through the craft).
  const moved = new Set<Material>()
  const seeList = (mat: Material): void => {
    if (moved.has(mat)) return
    moved.add(mat)
    mat.transparent = true
    mat.blending = NoBlending
    mat.forceSinglePass = true
    mat.needsUpdate = true
  }
  let lean = 0, pitch = 0, drop = 0, tanWas = -1, seenAt = Number.NEGATIVE_INFINITY
  const wire = (m: Mesh): void => {
    if (eyeOf.has(m)) return
    eyeOf.set(m, new Matrix4())
    m.frustumCulled = false
    // Every part in the see-through list, after the world's see-through things, the depth cleared just before the first.
    const mat = m.material as Material | Material[] | undefined
    const solid = !!mat && !Array.isArray(mat) && !mat.transparent
    if (solid) seeList(mat as Material)
    m.renderOrder = COCKPIT_ORDER + (solid ? 0 : 10000) + order++
    m.onBeforeRender = (r: WebGLRenderer, _s, camera: Camera) => {
      if (r.info.render.frame !== drawnFrame) { drawnFrame = r.info.render.frame; ownPitch(camera) }
      m.matrixWorld.multiplyMatrices(camera.matrixWorld, eyeOf.get(m)!)
    }
  }
  // On a course the look's pitch is read off the camera as it is drawn, against the craft's own up: once a frame, at the first part drawn.
  const ownPitch = (camera: Camera): void => {
    if (!(rideLookAbout.valid && rideLookAbout.own)) return
    camFwd.setFromMatrixColumn(camera.matrixWorld, 2).negate().normalize()
    const want = Math.asin(Math.max(-1, Math.min(1, camFwd.dot(rideLookAbout.up))))
    if (!Number.isFinite(want)) return
    const next = pitchFresh ? want : ease(pitch, want, pitchStep, 0.04)
    pitchFresh = false
    if (Math.abs(next - pitch) < 1e-5) return
    pitch = next
    set()
  }
  const place = (): void => {
    root.matrix.copy(pose)
    root.matrixWorldNeedsUpdate = true
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      wire(m)
      eyeOf.get(m)!.copy(m.matrixWorld)
    })
  }
  // Drawn over the world whatever is near the eye: the depth so far is forgotten before the first part.
  const clearG = new BufferGeometry()
  clearG.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3))
  const clearM = new MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, transparent: true })
  const clear = new Mesh(clearG, clearM)
  clear.frustumCulled = false
  clear.renderOrder = COCKPIT_ORDER - 1
  clear.onBeforeRender = (renderer: WebGLRenderer) => { renderer.state.buffers.depth.setMask(true); renderer.clearDepth() }
  group.add(clear)
  group.add(root)
  // Kept out of the scene's own update: the parts' places are worked out here, from the eye.
  group.matrixAutoUpdate = false
  group.updateMatrixWorld = () => undefined
  // The front as seen from the seat's own eye (ride.seat): farther ahead and less under it.
  const seatFront = { ...FRONT, ahead: FRONT.ahead + (ride.seat?.back ?? 0), under: FRONT.under - (ride.seat?.down ?? 0) }
  const set = (): void => {
    pose.identity()
    pose.multiply(turn.makeRotationX(-pitch))
    // LOOK's turn undone on the craft (owner, 2026-12-31: "when you're in first person and you use the look sphere, it
    // actually turns the whole craft instead of just turning where you're looking"): the head turns, the craft stays.
    if (Number.isFinite(rideLook.yaw) && rideLook.yaw !== 0) pose.multiply(turn.makeRotationY(rideLook.yaw))
    if (drop !== 0) pose.multiply(turn.makeTranslation(0, -drop * SCALE, 0))
    pose.multiply(turn.makeRotationZ(-lean * (1 - (ride.seat?.roll ?? 0))))
    pose.multiply(size)
    pose.multiply(at)
    place()
  }
  set()
  return {
    group,
    // Where the craft sits under the eye, by the screen's angle: its dash's brow on the crown line (hoverSeatDrop).
    layout(_aspect, view) {
      const tan = view?.tanHalfFov ?? 0
      if (!(tan > 0) || Math.abs(tan - tanWas) < 1e-4 || !ride.view) return
      tanWas = tan
      drop = hoverSeatDrop(tan, ride.view, seatFront)
      set()
    },
    update(state: ShipFlightState, dt: number, still: boolean) {
      const step = Math.min(0.1, Math.max(0, num(dt)))
      const now = typeof performance !== 'undefined' ? performance.now() : 0
      // Back in the seat after a while unseen: it starts where the craft is now, never easing in from where it was left.
      const fresh = now - seenAt > 150
      seenAt = now
      const u = hoverLive
      const top = num(u.top) > 0 ? u.top : num(state.topSpeed) > 0 ? state.topSpeed : 256
      body.live({ brakeL: u.brakeL, brakeR: u.brakeR, squeeze: u.squeeze, accel: u.accel, speed: Math.max(Math.abs(num(u.speed)), Math.abs(num(state.speed))), top, lip: u.lip, lipSide: u.lipSide, clock: now / 1000, float: u.float, turn: u.turn, air: u.air, impact: u.impact, landedAt: u.landedAt, rideClock: u.clock, scrape: u.scrape, scrapeSide: u.scrapeSide })
      pitchStep = step; pitchFresh = fresh
      if (!(rideLookAbout.valid && rideLookAbout.own)) pitch = fresh ? num(shipFlight.pitch) : ease(pitch, num(shipFlight.pitch), step, 0.04)
      lean = still ? 0 : fresh ? num(shipFlight.lean) : ease(lean, num(shipFlight.lean), step, 0.06)
      set()
    },
    stats() {
      let triangles = 0
      for (const m of eyeOf.keys()) if (m.visible) { const g = m.geometry; triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3 }
      return { draws: [...eyeOf.keys()].filter((m) => m.visible).length, triangles }
    },
    dispose() { body.dispose(); clearG.dispose(); clearM.dispose(); group.clear() },
  }
}

/** How far a hovercraft's seat raises its dash at the most, craft units (a wide screen's narrow view: hoverSeatDrop). */
export const SEAT_RISE_MOST = 0.3

/**
 * How far the craft is lowered under the eye (negative: raised), craft units, so its dash's brow (`ahead` in front of
 * the eye, `under` below it) lands `crown` of the way down the screen under a look tipped for `horizon`: ground/ride.ts
 * saddleDrop, which only lowers, and here also raises, up to SEAT_RISE_MOST, on a wide screen whose narrow view would
 * put the dash under the hotbar. Never lowered more than `most`.
 */
export function hoverSeatDrop(tanHalfFov: number, view: { horizon: number; crown: number }, front: { ahead: number; under: number; most?: number }): number {
  const t = Number.isFinite(tanHalfFov) ? tanHalfFov : 0
  if (!(t > 0)) return 0
  const crown = Number.isFinite(view.crown) ? view.crown : 0.5
  const a = ridePitch(t, view.horizon) + Math.atan(Math.max(0, 2 * crown - 1) * t)
  const want = front.ahead * Math.tan(Math.min(a, 1.2)) - front.under
  return Math.min(front.most ?? Infinity, Math.max(-SEAT_RISE_MOST, Number.isFinite(want) ? want : 0))
}
