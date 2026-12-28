/**
 * brawlerCockpit.ts - the Brawler from the seat: you sit in its open canopy over the wide armoured chest, the sill and
 * its stones in front of you, and a launcher of seven hex tubes stands high on each side (placed for the screen:
 * model.ts SEAT_UPRIGHT, SEAT_WIDE), its Salvage rings turning round it. Its lights answer the flight (lights.ts) and
 * its own display hangs over the clear window, the Brow (hud.ts). The same thing to the scene as the Sailfin's
 * (sailfin/sailfinCockpit.ts), which this follows: drawn in the eye's own space after the world, it leans into a turn
 * and a slide, lags a climb, is pressed back by speed gained. All of it slower and smaller than the Sailfin's: a heavy
 * ship's cockpit does not snap about.
 */

import { Group, Matrix3, Matrix4, Mesh, type BufferGeometry, type Camera, type Material, type WebGLRenderer } from 'three'
import { COCKPIT_ORDER, type Cockpit } from '../look/cockpit'
import { hullOnce } from '../look/hullOnce'
import { clampTo, speedShare, type ShipFlightState } from '../look/shipFlightState'
import { targetScreens, type TargetScreen } from '../../targets'
import { headingOf, type HudValues } from '../skiff/hud'
import { targetWay } from '../skiff/skiffCockpit'
import { skiffQuality, skiffStruggles, type SkiffQuality } from '../skiff/quality'
import { noteTrouble, shaderTrouble, skiffCheck, skiffState } from '../skiff/check'
import { skiffMetal } from '../skiff/metal'
import { buildBrawlerHud } from './hud'
import { buildBrawlerLights } from './lights'
import { buildBrawlerRings } from './rings'
import { brawlerPod, brawlerSeat } from './launch'
import { BRAWLER_CORE_LIGHT, BRAWLER_EYE, BRAWLER_VENT, SEAT_UPRIGHT, SEAT_WIDE, brawlerLaunchers, brawlerParts, brawlerPieces, launcherMatrix, type LauncherPlace } from './model'

/** How far the eye looks down from level, radians. */
export const BRAWLER_DIP = 0.03

const ease = (now: number, to: number, dt: number, rate: number): number => now + (to - now) * (1 - Math.exp(-dt * rate))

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
  const geometry = parts.solid.geometry()
  const hull = new Mesh(geometry, metal.material)
  const hud = opts.noHud ? null : buildBrawlerHud()
  const group = new Group()
  const lights = buildBrawlerLights(parts.lights, { rig })
  // The launchers: their metal (the hull's material) and lights, built again only when the seat places them anew or a pod docks or leaves.
  let launcherGeo: BufferGeometry | null = null
  const launchers = new Mesh(undefined, metal.material)
  let launcherLights = buildBrawlerLights({ triangles: 0, geometry: () => new Mesh().geometry }, { rig })
  const rings = buildBrawlerRings({ rig })
  const meshes: Mesh[] = [hull, lights.mesh, launchers, launcherLights.mesh, ...rings.meshes, ...(hud ? hud.meshes : [])]
  const order = (): void => meshes.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = COCKPIT_ORDER + i; m.matrixAutoUpdate = false; if (m.parent !== group) group.add(m) })
  order()
  const once = hullOnce(hull)
  group.add(once.depth)
  let placed: LauncherPlace | null | undefined, docked: boolean | undefined
  const placeLaunchers = (place: LauncherPlace | null, pod: boolean): void => {
    if (place === placed && pod === docked) return
    placed = place; docked = pod
    brawlerSeat.place = place
    const l = brawlerLaunchers(place, pod)
    launcherGeo?.dispose()
    launcherGeo = l.launchers.geometry()
    launchers.geometry = launcherGeo
    const was = launcherLights
    launcherLights = buildBrawlerLights(l.launcherLights, { rig })
    const i = meshes.indexOf(was.mesh)
    group.remove(was.mesh); was.dispose()
    meshes[i] = launcherLights.mesh
    order()
    rings.place(launcherMatrix(place, 1), launcherMatrix(place, -1))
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
    launchers.material = metal.material
    old.dispose()
  }
  hull.onBeforeRender = (renderer: WebGLRenderer, _scene, camera: Camera) => {
    if (frames < 240) {
      frames++
      const bad = shaderTrouble(renderer, metal.material)
      if (bad) {
        noteTrouble(`brawler cockpit ${quality} metal`, bad)
        if (quality !== 'simple') toSimple(); else { once.show(false); launchers.visible = false }
      }
      for (const m of [lights.mesh, launcherLights.mesh, ...rings.meshes.slice(0, 1), ...(hud ? hud.meshes : [])]) if (m.visible) { const b = shaderTrouble(renderer, m.material as Material); if (b) { noteTrouble('brawler cockpit lights or display', b); m.visible = false } }
    }
    skiffState.cockpit = quality
    skiffCheck(renderer)
    cam.setFromMatrix4(camera.matrixWorld)
    const e = camera.matrixWorld.elements
    heading = headingOf(-e[8], -e[10])
    const way = targetWay(targetScreens, lastScreens)
    target = way ? way.turn : null; above = way ? way.above : null
  }

  const values: HudValues = { seated: false, speed: 0, top: 1, steps: [], step: 0, burn: 0, heading: 0, target: null }
  let steps: readonly number[] = [], stepsFrom: readonly number[] | undefined
  let roll = 0, tilt = 0, swing = 0, slide = 0, rise = 0, press = 0, lastShare = 0, clock = 0, seen = false, laid = false, upright = false
  const mRoll = new Matrix4(), mTilt = new Matrix4(), mSwing = new Matrix4(), mMove = new Matrix4(), mEye = new Matrix4(), mDip = new Matrix4(), motion = new Matrix4()
  brawlerSeat.dip = BRAWLER_DIP

  return {
    group,
    layout(aspect, view) {
      laid = true
      upright = aspect < 1
      placeLaunchers(upright ? SEAT_UPRIGHT : SEAT_WIDE, brawlerPod.docked)
      hud?.layout(aspect, view && view.tanHalfFov > 0 ? view.tanHalfFov : 0, view?.width)
    },
    update(state: ShipFlightState, dt, still) {
      if (!laid) this.layout(2)
      placeLaunchers(upright ? SEAT_UPRIGHT : SEAT_WIDE, brawlerPod.docked)
      if (!opts.quality && quality !== 'simple' && skiffStruggles(dt, quality)) toSimple()
      const step = Math.min(0.1, Math.max(0, dt))
      const share = speedShare(state), burn = clampTo(state.burn, 0, 1)
      const yaw = clampTo(state.yawRate, -4, 4), pitch = clampTo(state.pitchRate, -4, 4)
      const strafe = clampTo(state.strafe, -1, 1), lift = clampTo(state.lift, -1, 1)
      clock += step
      const gain = seen && step > 0 ? (share - lastShare) / step : 0
      lastShare = share; seen = true
      if (still) {
        roll = tilt = swing = slide = rise = press = 0
      } else {
        // Heavier than the Sailfin's: it leans less and later, and comes back slowly.
        roll = ease(roll, Math.max(-0.1, Math.min(0.1, yaw * 0.045 - strafe * 0.04)), step, 4)
        swing = ease(swing, Math.max(-0.05, Math.min(0.05, yaw * 0.02)), step, 3.5)
        tilt = ease(tilt, Math.max(-0.05, Math.min(0.05, -pitch * 0.025)), step, 3.5)
        slide = ease(slide, -strafe * 0.025, step, 5)
        rise = ease(rise, -lift * 0.022, step, 5)
        press = ease(press, Math.max(-0.04, Math.min(0.07, gain * 0.12)) + burn * 0.035, step, 3)
      }
      // The afterburner rumbles the frame, slow and heavy; at rest it sits on its lift with a slow sway.
      const shake = still ? 0 : burn * 0.006
      const float = still ? 0 : 0.0035
      const sx = shake * (Math.sin(clock * 41.3) + Math.sin(clock * 67.7)) * 0.5
      const sy = shake * (Math.sin(clock * 53.1 + 1.3) + Math.sin(clock * 79.9)) * 0.5 + float * Math.sin(clock * 0.8)
      mEye.makeTranslation(-BRAWLER_EYE[0], -BRAWLER_EYE[1], -BRAWLER_EYE[2])
      mDip.makeRotationX(BRAWLER_DIP)
      mSwing.makeRotationY(swing)
      mTilt.makeRotationX(tilt)
      mRoll.makeRotationZ(roll)
      mMove.makeTranslation(slide + sx, rise + sy - press * 0.25, -press)
      motion.copy(mMove).multiply(mRoll).multiply(mTilt).multiply(mSwing)
      rig.copy(motion).multiply(mDip).multiply(mEye)

      metal.uniforms.uLit.value = state.seated ? 1 : 0.25
      metal.uniforms.uBurn.value = 0

      const more = state as unknown as { strafe?: number; brake?: number }
      const light = { on: state.seated, step: state.step, speed: speedShare(state), burn, strafe: more.strafe ?? 0, brake: more.brake ?? 0, pod: brawlerPod.docked, salvage: brawlerPod.salvage, firedLeft: brawlerPod.left, firedRight: brawlerPod.right }
      lights.update(light, step, still)
      launcherLights.update(light, step, still)
      rings.update(brawlerPod.docked ? brawlerPod.salvage : 0, brawlerPod.left + brawlerPod.right, step, still, state.seated ? 1 : 0.4)

      if (hud) {
        hud.move.copy(motion)
        if (state.steps !== stepsFrom) { stepsFrom = state.steps; steps = (state.steps ?? []).filter((s) => s > 0) }
        values.seated = state.seated; values.speed = state.speed; values.top = state.topSpeed; values.steps = steps
        values.step = state.step; values.burn = burn
        const given = state as unknown as { heading?: number; target?: number | null; targetAbove?: number | null }
        values.heading = Number.isFinite(given.heading) ? (given.heading as number) : heading; values.target = given.target !== undefined ? given.target : target
        values.above = given.targetAbove !== undefined ? given.targetAbove : above
        hud.update(values, step, still, strafe, brawlerPod)
      }
    },
    stats() {
      return { draws: meshes.length + 1, triangles: 2 * parts.solid.triangles + (launcherGeo ? launcherGeo.getAttribute('position').count / 3 : 0) + launcherLights.triangles + (hud ? 4 : 0) }
    },
    dispose() {
      geometry.dispose(); launcherGeo?.dispose(); once.dispose(); metal.dispose(); lights.dispose(); launcherLights.dispose(); rings.dispose(); hud?.dispose()
      group.clear()
    },
  }
}
