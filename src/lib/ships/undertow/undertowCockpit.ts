/**
 * undertowCockpit.ts - UNDERTOW from the seat, cockpit A1 EDGE LIGHTS (the owner's pick, 2026-12-31): the long hood
 * ahead with the speed as one smooth bar of light along each of its edges (filling from the cab toward the nose,
 * white-hot at the top), the low dash with its one screen (the core, the speed, the airbrakes), the engine pods' knife
 * edges and the nose pads either side, and the airbrake flaps standing up at the view's edges when they are out
 * (state.ts undertowLive). The middle of the view is clear: the road is seen over the hood.
 *
 * You sit inside the cab (model.ts cab; owner, 2027-01-01: the Cyber Hornet's seat as the model): its front hoop's
 * pointed arch in the view's top corners, dark faceted glass overhead and behind that clears toward the front, the
 * headrest and the two hoops behind you, a coaming low along each side. Looking round with LOOK turns the head inside
 * it: the pods and the engine deck are seen through its framed glass. Looking forward nothing of it is over the road:
 * no glass ahead of the eye (it comes in as the head turns), only the front hoop's thin lines in the top corners. The
 * cab is lifted with the eye by what the craft is lowered under it and drawn taller on an upright screen (body.ts
 * fitCab), so the hoop keeps to the top corners on every screen.
 *
 * Drawn in the eye's own space after the world (as every cockpit is: look/cockpit.ts), kept level on the surface you
 * ride whatever way you look (shipFlight.pitch, or the camera against the craft's own up on a course), and banked by
 * the share of the bank the camera does not take, as the Cyber Hornet's is (hornet/hornetCockpit.ts).
 *
 * The model must have come (data.ts loadUndertow): until then it is empty.
 */

import { BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, NoBlending, Vector3, type Camera, type Material, type MeshStandardMaterial, type WebGLRenderer } from 'three'
import { COCKPIT_ORDER, type Cockpit } from '../look/cockpit'
import type { ShipFlightState } from '../look/shipFlightState'
import { shipFlight } from '../flight'
import { rideLook, rideLookAbout } from '../rideLook'
import { saddleDrop } from '../ground/ride'
import { UNDERTOW } from '../shipDef'
import { undertowModule } from './data'
import { UNDERTOW_EYE, UNDERTOW_FRONT, UNDERTOW_SCALE } from './look'
import { undertowLive } from './state'

/** The seat's share of the craft's reflections: the hood fills the lower view under the studio's overhead light. */
export const SEAT_ENV = 0.35
/** The seat's share of the hull's own lit lines (the glow along the hood, the pods and the pads): close to the eye, they are fine lines on black, never a wash. */
export const SEAT_GLOW = 0.6
/** LOOK's turn, radians, over which the cab's glass ahead of the eye comes in: none looking forward, all of it from the second on. */
export const LOOK_GLASS = [0.12, 0.5] as const

const ease = (now: number, to: number, dt: number, tau: number): number => now + (to - now) * (1 - Math.exp(-dt / tau))
const num = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export function buildUndertowCockpit(): Cockpit {
  const group = new Group()
  const mod = undertowModule()
  if (!mod) return { group, layout() { /* empty */ }, update() { /* empty */ }, stats: () => ({ draws: 0, triangles: 0 }), dispose() { /* empty */ } }
  const body = mod.buildUndertowBody({ seat: true })
  for (const m of body.materials) { const lit = m as MeshStandardMaterial; if (lit.isMeshStandardMaterial) lit.envMapIntensity *= SEAT_ENV }
  { const dimmed = new Set<Material>(); body.group.traverse((o) => { const m = o as Mesh; if (!m.isMesh || (m.name !== 'glow' && m.name !== 'glowSoft')) return; const mat = m.material as MeshBasicMaterial; if (dimmed.has(mat)) return; dimmed.add(mat); mat.color.multiplyScalar(SEAT_GLOW) }) }
  const ride = UNDERTOW.ground!
  // The craft's pose from the eye: level, banked, the eye at the origin; each part's own place in the craft after it.
  const root = body.group
  root.matrixAutoUpdate = false
  const pose = new Matrix4(), turn = new Matrix4(), at = new Matrix4().makeTranslation(-UNDERTOW_EYE[0], -(UNDERTOW_EYE[1] - (ride.seat?.down ?? 0)), -(UNDERTOW_EYE[2] + (ride.seat?.back ?? 0)))
  const size = new Matrix4().makeScale(UNDERTOW_SCALE, UNDERTOW_SCALE, UNDERTOW_SCALE)
  const eyeOf = new Map<Mesh, Matrix4>()
  const camFwd = new Vector3()
  let drawnFrame = -1, pitchStep = 0, pitchFresh = true
  let order = 0
  // A solid material moved into the see-through list: no blending, so it paints exactly as a solid one, in one pass.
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
    // Every part is drawn in the see-through list, after the world's see-through things (the black sun, labels, the
    // course's glass), and the depth is cleared just before the first of them (below). Cleared in the solid list, as it
    // was, the world's see-through things came after the clear and showed through the track (owner, 2027-01-01: "black
    // sun shines thru track in first person"). A solid part moved there draws as it did: no blending, one pass.
    const mat = m.material as Material | Material[] | undefined
    const solid = !!mat && !Array.isArray(mat) && !mat.transparent
    if (solid) seeList(mat as Material)
    // The cab's glass is the last of them: everything outside it is seen through it.
    m.renderOrder = COCKPIT_ORDER + (solid ? 0 : 10000) + (m.name === 'cabGlass' ? 5000 : 0) + order++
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
  // In the see-through list (transparent, drawing nothing), so the world's see-through things are drawn before it.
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
  const seatFront = { ...UNDERTOW_FRONT, ahead: UNDERTOW_FRONT.ahead + (ride.seat?.back ?? 0), under: UNDERTOW_FRONT.under - (ride.seat?.down ?? 0) }
  const set = (): void => {
    // The cab's glass ahead of the eye comes in as the head turns up or aside; looking forward there is none of it.
    const turned = Math.max(Math.abs(num(rideLook.yaw)), Math.max(0, num(rideLook.pitch)))
    const k = Math.min(1, Math.max(0, (turned - LOOK_GLASS[0]) / (LOOK_GLASS[1] - LOOK_GLASS[0])))
    body.lookCab(k * k * (3 - 2 * k))
    pose.identity()
    pose.multiply(turn.makeRotationX(-pitch))
    // LOOK's turn undone on the craft (owner, 2026-12-31: "when you're in first person and you use the look sphere, it
    // actually turns the whole craft instead of just turning where you're looking"): the head turns, the craft stays.
    if (Number.isFinite(rideLook.yaw) && rideLook.yaw !== 0) pose.multiply(turn.makeRotationY(rideLook.yaw))
    if (drop > 0) pose.multiply(turn.makeTranslation(0, -drop * UNDERTOW_SCALE, 0))
    pose.multiply(turn.makeRotationZ(-lean * (1 - (ride.seat?.roll ?? 0))))
    pose.multiply(size)
    pose.multiply(at)
    place()
  }
  set()
  return {
    group,
    // Only how far the craft sits under the eye, by the screen's angle: its dash's brow never over the crown line (never raised).
    layout(_aspect, view) {
      const tan = view?.tanHalfFov ?? 0
      if (!(tan > 0) || Math.abs(tan - tanWas) < 1e-4 || !ride.view) return
      tanWas = tan
      drop = saddleDrop(tan, ride.view, seatFront)
      // The cab stays round the eye: lifted by what the craft is lowered, taller on an upright screen (its legs and its glass run down into the hull).
      body.fitCab(tan, drop)
      set()
    },
    update(state: ShipFlightState, dt: number, still: boolean) {
      const step = Math.min(0.1, Math.max(0, num(dt)))
      const now = typeof performance !== 'undefined' ? performance.now() : 0
      // Back in the seat after a while unseen: it starts where the craft is now, never easing in from where it was left.
      const fresh = now - seenAt > 150
      seenAt = now
      const u = undertowLive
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
