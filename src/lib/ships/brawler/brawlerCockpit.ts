/**
 * brawlerCockpit.ts - the Brawler from the seat: you sit in its open canopy over the wide armoured chest, the sill and
 * its stones in front of you, and a launcher of seven hex tubes stands high on each side (placed for the screen:
 * model.ts SEAT_UPRIGHT, SEAT_WIDE), its Salvage rings turning round it. Its lights answer the flight (lights.ts) and
 * its own display hangs over the clear window, the Brow (hud.ts). The same thing to the scene as the Sailfin's
 * (sailfin/sailfinCockpit.ts), which this follows: drawn in the eye's own space after the world, it leans into a turn
 * and a slide, lags a climb, is pressed back by speed gained. All of it slower and smaller than the Sailfin's: a heavy
 * ship's cockpit does not snap about.
 */

import { Group, Matrix3, Matrix4, Mesh, ShaderMaterial, type BufferGeometry, type Camera, type Material, type WebGLRenderer } from 'three'
import { COCKPIT_ORDER, type Cockpit } from '../look/cockpit'
import { hullOnce } from '../look/hullOnce'
import { cockpitSway, fillHudValues, type SwayFeel } from '../look/cockpitSway'
import { speedShare, type ShipFlightState } from '../look/shipFlightState'
import { targetScreens, type TargetScreen } from '../../targets'
import { headingOf, type HudValues } from '../skiff/hud'
import { targetWay } from '../skiff/skiffCockpit'
import { skiffQuality, skiffStruggles, type SkiffQuality } from '../skiff/quality'
import { noteTrouble, shaderTrouble, skiffCheck, skiffState } from '../skiff/check'
import { skiffMetal } from '../skiff/metal'
import { buildBrawlerHud } from './hud'
import { buildBrawlerLights } from './lights'
import { buildBrawlerRings } from './rings'
import { buildMuzzleFlash } from './muzzleFlash'
import { buildTubeMissiles } from './tubeMissiles'
import { stepRack } from './tubeRack'
import { brawlerDrawn, brawlerSeat } from './launch'
import { splayAt } from './splay'
import { gunFlash, gunFx, seatGun, seatPod, turnGun } from '../seatWeapon'
import { shipFlight } from '../flight'
import type { BrowGun } from './hud'
import { BRAWLER_CORE_LIGHT, BRAWLER_EYE, BRAWLER_VENT, SEAT_UPRIGHT, SEAT_WIDE, brawlerLaunchers, brawlerParts, brawlerPieces, launcherMatrix, splayTurn, type LauncherPlace } from './model'

/**
 * How far the seat's eye looks down from level, radians (negative: up), by layout (round 5, owner: "not enough viewing
 * angle between the focal point and the bottom of the canopy"): it looks up a little, so the dash and the canopy's lower
 * edge sit lower on the screen and more of the view opens between the flight point (the screen's middle) and the dash,
 * most on an upright phone. The launchers' places (model.ts SEAT_UPRIGHT, SEAT_WIDE) are lifted to keep them high.
 */
export const BRAWLER_DIP_UPRIGHT = SEAT_UPRIGHT.dip ?? -0.17
export const BRAWLER_DIP_WIDE = SEAT_WIDE.dip ?? -0.04

/**
 * Its feel in the seat (look/cockpitSway.ts): heavier than the Sailfin's, it leans less and later and comes back slowly;
 * the afterburner rumbles the frame, slow and heavy, and at rest it sits on its lift with a slow sway.
 */
export const BRAWLER_SWAY: SwayFeel = {
  roll: [0.1, 0.045, 0.04, 4], swing: [0.05, 0.02, 3.5], tilt: [0.05, 0.025, 3.5], slide: [0.025, 5], rise: [0.022, 5],
  press: [-0.04, 0.07, 0.12, 0.035, 3], shake: 0.006, shakeHz: [41.3, 67.7, 53.1, 79.9], float: 0.0035, floatHz: 0.8,
}

export interface BrawlerCockpitOptions { quality?: SkiffQuality; /** For pictures of the cockpit alone: no display. */ noHud?: boolean }

/** The Brawler's metal: the Skiff's black metal, lit by the Singularity core's violet from the vent, no rail lights. */
export function brawlerMetal(opts: { rig?: boolean; inside?: boolean; simple?: boolean; direct?: boolean } = {}): ReturnType<typeof skiffMetal> {
  const m = skiffMetal({ ...opts, core: BRAWLER_CORE_LIGHT, rails: false })
  ;(m.uniforms.uCoreAt.value as { set(x: number, y: number, z: number): void }).set(BRAWLER_VENT[0], BRAWLER_VENT[1], BRAWLER_VENT[2])
  return m
}

/** Build the Brawler's cockpit. The model must have come (data.ts loadBrawler): until then it is empty. */
export function buildBrawlerCockpit(opts: BrawlerCockpitOptions = {}): Cockpit {
  let quality = opts.quality ?? skiffQuality()
  const parts = brawlerPieces('seat', () => { const p = brawlerParts('seat', { launchers: false }); return { solid: p.solid, lights: p.lights } })
  let metal = brawlerMetal({ rig: true, inside: true, simple: quality === 'simple' })
  const rig = metal.uniforms.uRig.value as Matrix4, cam = metal.uniforms.uCam.value as Matrix3
  // A missile leaving a tube is drawn through the same matrix (launch.ts brawlerSeat, scene/SwarmFx.tsx).
  brawlerSeat.rig = rig
  const geometry = parts.solid.geometry()
  const hull = new Mesh(geometry, metal.material)
  const hud = opts.noHud ? null : buildBrawlerHud()
  const group = new Group()
  const lights = buildBrawlerLights(parts.lights, { rig })
  // The launchers, each on its own so it can swing out while LAUNCH is held (splay.ts): their metal (the hull's, drawn
  // through the cockpit's matrix and the launcher's swing, sideRig) and lights, built again only when the seat places
  // them anew or a pod docks or leaves. Right first, then left.
  const sideRig = [new Matrix4(), new Matrix4()], turn = new Matrix4()
  const sideMetal = (i: number): ShaderMaterial => {
    const m = metal.material.clone()
    m.uniforms = { ...metal.uniforms, uRig: { value: sideRig[i] } }
    return m
  }
  let launcherMats = [sideMetal(0), sideMetal(1)]
  const launcherGeo: Array<BufferGeometry | null> = [null, null]
  const launcherMeshes = [new Mesh(undefined, launcherMats[0]), new Mesh(undefined, launcherMats[1])]
  const noLights = { triangles: 0, geometry: () => new Mesh().geometry }
  const launcherLights = [buildBrawlerLights(noLights, { rig: sideRig[0] }), buildBrawlerLights(noLights, { rig: sideRig[1] })]
  const rings = buildBrawlerRings({ rig })
  const flash = buildMuzzleFlash({ rig })
  // The missiles in the tubes, each its own: one leaves as it is launched, and the tube loads again (tubeMissiles.ts).
  const missiles = buildTubeMissiles({ rig })
  const meshes: Mesh[] = [hull, lights.mesh, ...launcherMeshes, launcherLights[0].mesh, launcherLights[1].mesh, ...missiles.meshes, ...rings.meshes, ...flash.meshes, ...(hud ? hud.meshes : [])]
  const order = (): void => {
    meshes.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = COCKPIT_ORDER + i; m.matrixAutoUpdate = false; if (m.parent !== group) group.add(m) })
    brawlerSeat.order = missiles.meshes[1].renderOrder + 0.5
  }
  order()
  const once = hullOnce(hull)
  group.add(once.depth)
  let placed: LauncherPlace | null | undefined, docked: boolean | undefined, splayed = -1
  const right = new Matrix4(), left = new Matrix4()
  const placeLaunchers = (place: LauncherPlace | null, pod: boolean): void => {
    if (place === placed && pod === docked) return
    placed = place; docked = pod
    brawlerSeat.place = place
    for (let i = 0; i < 2; i++) {
      const l = brawlerLaunchers(place, pod, true, i === 0 ? 1 : -1)
      launcherGeo[i]?.dispose()
      launcherGeo[i] = l.launchers.geometry()
      launcherMeshes[i].geometry = launcherGeo[i]!
      const was = launcherLights[i]
      launcherLights[i] = buildBrawlerLights(l.launcherLights, { rig: sideRig[i] })
      const at = meshes.indexOf(was.mesh)
      group.remove(was.mesh); was.dispose()
      meshes[at] = launcherLights[i].mesh
    }
    order()
    splayed = -1
  }
  // The launchers swung out as far as LAUNCH has them now (splay.ts): what rides on them follows; their metal and lights
  // through sideRig, the cockpit's matrix and the swing, set every frame after the cockpit's own.
  const swing = (now: number): void => {
    const e = splayAt(now), place = placed ?? null
    if (e !== splayed) {
      splayed = e
      launcherMatrix(place, 1, right, e); launcherMatrix(place, -1, left, e)
      rings.place(right, left); flash.place(right, left); missiles.place(right, left)
    }
    for (let i = 0; i < 2; i++) sideRig[i].multiplyMatrices(rig, splayTurn(place, i === 0 ? 1 : -1, e, turn))
  }

  let heading = 0, target: number | null = null, above: number | null = null
  const lastScreens = new Map<string, TargetScreen>()
  let frames = 0
  const toSimple = (): void => {
    quality = 'simple'
    const old = metal
    metal = brawlerMetal({ rig: true, inside: true, simple: true })
    metal.uniforms.uRig.value = rig; metal.uniforms.uCam.value = cam
    once.wear(metal.material)
    const was = launcherMats
    launcherMats = [sideMetal(0), sideMetal(1)]
    launcherMeshes.forEach((m, i) => { m.material = launcherMats[i] })
    for (const m of was) m.dispose()
    old.dispose()
  }
  hull.onBeforeRender = (renderer: WebGLRenderer, _scene, camera: Camera) => {
    if (frames < 240) {
      frames++
      const bad = shaderTrouble(renderer, metal.material)
      if (bad) {
        noteTrouble(`brawler cockpit ${quality} metal`, bad)
        if (quality !== 'simple') toSimple(); else { once.show(false); for (const m of launcherMeshes) m.visible = false }
      }
      for (const m of [lights.mesh, launcherLights[0].mesh, launcherLights[1].mesh, ...rings.meshes.slice(0, 1), ...(hud ? hud.meshes : [])]) if (m.visible) { const b = shaderTrouble(renderer, m.material as Material); if (b) { noteTrouble('brawler cockpit lights or display', b); m.visible = false } }
    }
    skiffState.cockpit = quality
    skiffCheck(renderer)
    cam.setFromMatrix4(camera.matrixWorld)
    // Where it was drawn from, for a launch to start at the tube as drawn (launch.ts drawnMouth).
    brawlerDrawn.eye.copy(camera.matrixWorld)
    brawlerDrawn.eyeAt = typeof performance !== 'undefined' ? performance.now() : 0
    const e = camera.matrixWorld.elements
    heading = headingOf(-e[8], -e[10])
    const way = targetWay(targetScreens, lastScreens)
    target = way ? way.turn : null; above = way ? way.above : null
  }

  const gunShown: BrowGun = { held: false, speed: 0, aim: null, resists: false, hitAt: -Infinity, firedAt: -Infinity }
  const values: HudValues = { seated: false, speed: 0, top: 1, steps: [], step: 0, burn: 0, heading: 0, target: null }
  const rungs: { from?: readonly number[]; steps: readonly number[] } = { steps: [] }
  const seenCam = { heading: 0, target: null as number | null, above: null as number | null }
  let laid = false, upright = false
  const sway = cockpitSway(BRAWLER_SWAY, BRAWLER_EYE, () => brawlerSeat.dip)
  brawlerSeat.dip = BRAWLER_DIP_WIDE

  return {
    group,
    layout(aspect, view) {
      laid = true
      upright = aspect < 1
      brawlerSeat.dip = upright ? BRAWLER_DIP_UPRIGHT : BRAWLER_DIP_WIDE
      placeLaunchers(upright ? SEAT_UPRIGHT : SEAT_WIDE, seatPod.docked)
      hud?.layout(aspect, view && view.tanHalfFov > 0 ? view.tanHalfFov : 0, view?.width)
    },
    update(state: ShipFlightState, dt, still) {
      if (!laid) this.layout(2)
      placeLaunchers(upright ? SEAT_UPRIGHT : SEAT_WIDE, seatPod.docked)
      if (!opts.quality && quality !== 'simple' && skiffStruggles(dt, quality)) toSimple()
      // The gatling turns on while you sit, seen or not (seatWeapon.ts turnGun keeps its own time).
      turnGun(typeof performance !== 'undefined' ? performance.now() : Date.now())
      const step = Math.min(0.1, Math.max(0, dt))
      const { burn, strafe } = sway.update(state, step, still, rig)

      metal.uniforms.uLit.value = state.seated ? 1 : 0.25
      metal.uniforms.uBurn.value = 0

      const more = state as unknown as { strafe?: number; brake?: number }
      const light = { on: state.seated, step: state.step, speed: speedShare(state), burn, strafe: more.strafe ?? 0, brake: more.brake ?? 0, pod: seatPod.docked, salvage: seatPod.salvage, firedLeft: seatPod.left, firedRight: seatPod.right, gun: gunFlash(typeof performance !== 'undefined' ? performance.now() : 0) }
      lights.update(light, step, still)
      for (const l of launcherLights) l.update(light, step, still)
      rings.update(seatPod.docked ? seatPod.salvage : 0, seatPod.left + seatPod.right, step, still, state.seated ? 1 : 0.4)
      const now = typeof performance !== 'undefined' ? performance.now() : 0
      swing(now)
      flash.update(now)
      stepRack(now, seatPod.docked ? seatPod.missiles : 0)
      missiles.update(now, seatPod.docked, true)

      if (hud) {
        hud.move.copy(sway.motion)
        seenCam.heading = heading; seenCam.target = target; seenCam.above = above
        fillHudValues(values, state, burn, seenCam, rungs)
        const t = typeof performance !== 'undefined' ? performance.now() : 0
        gunShown.held = seatGun.held; gunShown.speed = seatGun.speed; gunShown.aim = gunFx.aim.distance; gunShown.resists = gunFx.aim.resists
        gunShown.hitAt = gunFx.aim.hitAt; gunShown.firedAt = gunFx.aim.firedAt
        hud.update(values, step, still, strafe, seatPod, seatPod.rounds === null ? null : gunShown, shipFlight.ease ?? 0, t)
      }
    },
    stats() {
      return { draws: meshes.length + 1, triangles: 2 * parts.solid.triangles + launcherGeo.reduce((n, g) => n + (g ? g.getAttribute('position').count / 3 : 0), 0) + launcherLights[0].triangles + launcherLights[1].triangles + missiles.triangles + (hud ? 4 : 0) }
    },
    dispose() {
      if (brawlerSeat.rig === rig) { brawlerSeat.rig = null; brawlerSeat.order = null }
      geometry.dispose(); for (const g of launcherGeo) g?.dispose(); for (const m of launcherMats) m.dispose(); once.dispose(); metal.dispose(); lights.dispose(); for (const l of launcherLights) l.dispose(); rings.dispose(); flash.dispose(); missiles.dispose(); hud?.dispose()
      group.clear()
    },
  }
}
