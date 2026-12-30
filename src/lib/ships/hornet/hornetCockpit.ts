/**
 * hornetCockpit.ts - the Cyber Hornet from the saddle: the tank and bars before you, the front hoop ahead, the fans
 * opening either side as the speed comes. The bike is drawn in the eye's own space after the world (as every cockpit
 * is: look/cockpit.ts), kept level on the ground you ride whatever way you look (shipFlight.pitch), and leaned into a
 * turn by the share of the lean the camera does not take (lib/ships/ground/ride.ts camRoll). Its glass hoops are not
 * drawn from the saddle. Its display is the Chevron (hud.ts), on the screen.
 *
 * The model must have come (data.ts loadHornet): until then it is empty.
 */

import { BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type Camera, type MeshStandardMaterial, type WebGLRenderer } from 'three'
import { COCKPIT_ORDER, type Cockpit } from '../look/cockpit'
import type { ShipFlightState } from '../look/shipFlightState'
import { shipFlight } from '../flight'
import { HORNET } from '../shipDef'
import { hornetColourNow } from './colour'
import { hornetLogo, hornetModule } from './data'
import { HORNET_EYE, HORNET_FRONT, HORNET_SCALE } from './look'
import { saddleDrop } from '../ground/ride'
import { ignitionPose, ignitionS } from '../ignition'

/** The saddle's share of the bike's reflections. */
export const SADDLE_ENV = 0.35

const ease = (now: number, to: number, dt: number, tau: number): number => now + (to - now) * (1 - Math.exp(-dt / tau))

export function buildHornetCockpit(): Cockpit {
  const group = new Group()
  const mod = hornetModule()
  if (!mod) return { group, layout() { /* empty */ }, update() { /* empty */ }, stats: () => ({ draws: 0, triangles: 0 }), dispose() { /* empty */ } }
  // From the saddle: the visor in the canopy's place (visor.ts), no outside glass, rails or dash.
  const body = mod.buildHornetBody(hornetColourNow(), { logo: hornetLogo(), seat: true })
  for (const g of body.glass) g.visible = false
  // Seen from the saddle its tank fills the lower screen under the studio's overhead light: its reflections taken down
  // further than outside, so it reads black with a sheen, as the study's view from the seat did.
  for (const m of body.materials) { const lit = m as MeshStandardMaterial; if (lit.isMeshStandardMaterial) lit.envMapIntensity *= SADDLE_ENV }
  // The bike's pose from the eye: level, leaned, the eye at the origin; each part's own place in the bike after it.
  const root = body.group
  root.matrixAutoUpdate = false
  const pose = new Matrix4(), turn = new Matrix4(), at = new Matrix4().makeTranslation(-HORNET_EYE[0], -(HORNET_EYE[1] - (HORNET.ground?.seat?.down ?? 0)), -(HORNET_EYE[2] + (HORNET.ground?.seat?.back ?? 0)))
  const size = new Matrix4().makeScale(HORNET_SCALE, HORNET_SCALE, HORNET_SCALE)
  const eyeOf = new Map<Mesh, Matrix4>()
  let order = 0
  const wire = (m: Mesh): void => {
    if (eyeOf.has(m)) return
    eyeOf.set(m, new Matrix4())
    m.frustumCulled = false
    m.renderOrder = COCKPIT_ORDER + (m.material && (m.material as { transparent?: boolean }).transparent ? 50 : 0) + order++
    m.onBeforeRender = (_r: WebGLRenderer, _s, camera: Camera) => {
      m.matrixWorld.multiplyMatrices(camera.matrixWorld, eyeOf.get(m)!)
    }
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
  // Drawn over the world whatever is near the eye: the depth so far is forgotten before the first part (a point that
  // draws nothing, first in the cockpit's order). The mask is opened first, as look/cockpit.ts does.
  const clearG = new BufferGeometry()
  clearG.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3))
  const clearM = new MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false })
  const clear = new Mesh(clearG, clearM)
  clear.frustumCulled = false
  clear.renderOrder = COCKPIT_ORDER - 1
  clear.onBeforeRender = (renderer: WebGLRenderer) => { renderer.state.buffers.depth.setMask(true); renderer.clearDepth() }
  group.add(clear)
  group.add(root)
  // Kept out of the scene's own update: the parts' places are worked out here, from the eye.
  group.matrixAutoUpdate = false
  group.updateMatrixWorld = () => undefined
  let lean = 0, pitch = 0, drop = 0, tanWas = -1, seenAt = Number.NEGATIVE_INFINITY
  // The ignition (visor.ts; owner, 2026-12-31): the key, the button, and the tag swinging on its ring.
  const ign = body.ignition
  const capZ = ign ? ign.cap.position.z : 0
  const tag = { side: 0, sideV: 0, fore: 0, foreV: 0, leanSlow: 0, speedWas: 0 }
  const qa = new Quaternion(), XA = new Vector3(1, 0, 0), ZA = new Vector3(0, 0, 1)
  const ignite = (dt: number): void => {
    if (!ign) return
    const d = HORNET.ignition
    const p = d ? ignitionPose(ignitionS(), d) : { key: 1, press: 0, lit: 1 }
    ign.key.rotation.z = (-Math.PI / 2) * p.key
    ign.cap.position.z = capZ - 0.008 * p.press
    ign.capMat.emissiveIntensity = 1.5 * p.lit
    ign.haloMat.opacity = 0.28 * p.lit
    // The tag: a damped pendulum (about 1.6 a second) under the ring, hanging along the bike's own down in a steady
    // turn, swung by the lean changing, by the speed changing and by landings.
    if (dt > 0) {
      const l = shipFlight.lean ?? 0
      tag.leanSlow += (l - tag.leanSlow) * (1 - Math.exp(-dt / 0.35))
      const dv = ((shipFlight.speed ?? 0) - tag.speedWas) / dt
      tag.speedWas = shipFlight.speed ?? 0
      const w2 = (2 * Math.PI * 1.6) ** 2, c = 2 * 0.16 * 2 * Math.PI * 1.6
      const sideTo = Math.max(-0.9, Math.min(0.9, -1.2 * (l - tag.leanSlow)))
      const foreTo = Math.max(-0.7, Math.min(0.7, -0.012 * dv)) + (shipFlight.air ? -0.25 : 0)
      tag.sideV += (w2 * (sideTo - tag.side) - c * tag.sideV) * dt; tag.side += tag.sideV * dt
      tag.foreV += (w2 * (foreTo - tag.fore) - c * tag.foreV) * dt; tag.fore += tag.foreV * dt
    }
    // Hanging along the bike's down whatever the key's turn and the dash's tip: undone in that order, then swung.
    ign.swing.quaternion.setFromAxisAngle(ZA, -ign.key.rotation.z).multiply(qa.setFromAxisAngle(XA, (ign.swing.userData.tip ?? 0) + tag.fore)).multiply(qa.setFromAxisAngle(ZA, tag.side))
  }
  const ride = HORNET.ground!
  // The front as seen from the saddle's own eye (ride.seat): farther ahead and less under it.
  const seatFront = { ...HORNET_FRONT, ahead: HORNET_FRONT.ahead + (ride.seat?.back ?? 0), under: HORNET_FRONT.under - (ride.seat?.down ?? 0) }
  const set = (): void => {
    pose.identity()
    // Level: the look's pitch taken back out; lowered under the eye so the cowl clears the road ahead and the horizon
    // (owner, 2026-12-30: "the horizon is obscured by the bike's front"); leaned by the share the camera does not take.
    pose.multiply(turn.makeRotationX(-pitch))
    if (drop > 0) pose.multiply(turn.makeTranslation(0, -drop * HORNET_SCALE, 0))
    pose.multiply(turn.makeRotationZ(-lean * (1 - (ride.seat?.roll ?? 0))))
    pose.multiply(size)
    pose.multiply(at)
    place()
  }
  set()
  return {
    group,
    // The Chevron lays itself out on the screen (hud.ts); here only how far the bike sits under the eye, by the screen's angle.
    layout(_aspect, view) {
      const tan = view?.tanHalfFov ?? 0
      if (!(tan > 0) || Math.abs(tan - tanWas) < 1e-4 || !ride.view) return
      tanWas = tan
      // With the saddle's own eye (ride.seat, the visor's: over the tank) the cowl's crown sits under the horizon as it is:
      // never lowered (the study: the old drop of about 0.7 left the view empty).
      drop = ride.seat ? 0 : saddleDrop(tan, ride.view, seatFront)
      set()
    },
    update(_state: ShipFlightState, dt: number, still: boolean) {
      const step = Math.min(0.1, Math.max(0, dt))
      body.fans(shipFlight.fans ?? 0)
      // Back in the saddle after a while unseen (VIEW from behind, owner 2026-12-31: "the bike moving up or down when I
      // go from 3rd to first person"): it starts where the bike is now, never easing in from where it was left.
      const now = typeof performance !== 'undefined' ? performance.now() : 0
      const fresh = now - seenAt > 150
      seenAt = now
      pitch = fresh ? shipFlight.pitch ?? 0 : ease(pitch, shipFlight.pitch ?? 0, step, 0.04)
      lean = still ? 0 : fresh ? shipFlight.lean ?? 0 : ease(lean, shipFlight.lean ?? 0, step, 0.06)
      ignite(fresh ? 0 : step)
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
