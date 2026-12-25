/**
 * sailfinCockpit.ts - the Sailfin from the seat: the bow running out to its point, a small dash, a sill each side, the
 * blade's root overhead, its lights that answer the flight (sailfin/lights.ts) and its own display, the Wake
 * (sailfin/hud.ts). The same thing to the scene as
 * skiff/skiffCockpit.ts, which this follows line for line below the build: drawn in the eye's own space after the world,
 * it leans into a turn and a slide, lags a climb, is pressed back by speed gained, shakes a little on the afterburner.
 */

import { Group, Matrix3, Matrix4, Mesh, type Camera, type Material, type WebGLRenderer } from 'three'
import { COCKPIT_ORDER, type Cockpit } from '../look/cockpit'
import { shipPieces } from '../cut'
import { SAILFIN } from '../shipDef'
import { hullOnce } from '../look/hullOnce'
import { clampTo, speedShare, type ShipFlightState } from '../look/shipFlightState'
import { targetScreens, type TargetScreen } from '../../targets'
import { headingOf, type HudValues } from '../skiff/hud'
import { buildSailfinHud, wakeQuietBand, type WakeLayout } from './hud'
import { targetWay } from '../skiff/skiffCockpit'
import { skiffQuality, skiffStruggles, type SkiffQuality } from '../skiff/quality'
import { noteTrouble, shaderTrouble, skiffCheck, skiffState } from '../skiff/check'
import { buildSailfinLights } from './lights'
import { sailfinMetal } from './metal'
import { SAILFIN_EYE, sailfinParts } from './model'

/** How far the eye looks down from level, radians. */
const DIP = 0.03

const ease = (now: number, to: number, dt: number, rate: number): number => now + (to - now) * (1 - Math.exp(-dt * rate))

export interface SailfinCockpitOptions { quality?: SkiffQuality; /** For pictures of the cockpit alone: no display. */ noHud?: boolean; /** For pictures of the display's arrangements; the shipped one when left out. */ layout?: WakeLayout }

/** Build the Sailfin's cockpit. */
export function buildSailfinCockpit(opts: SailfinCockpitOptions = {}): Cockpit {
  let quality = opts.quality ?? skiffQuality()
  const parts = shipPieces(SAILFIN.id, 'seat', () => sailfinParts('seat'))
  let metal = sailfinMetal({ rig: true, inside: true, simple: quality === 'simple' })
  const rig = metal.uniforms.uRig.value as Matrix4, cam = metal.uniforms.uCam.value as Matrix3
  const geometry = parts.solid.geometry()
  const hull = new Mesh(geometry, metal.material)
  const hud = opts.noHud ? null : buildSailfinHud(opts.layout)
  const group = new Group()
  // The lights that answer the flight, drawn straight after the hull in the same space.
  const lights = buildSailfinLights(parts.lights, { rig })
  const meshes = [hull, lights.mesh, ...(hud ? hud.meshes : [])]
  meshes.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = COCKPIT_ORDER + i; m.matrixAutoUpdate = false; group.add(m) })
  // Its depth first, so its metal is shaded once a pixel.
  const once = hullOnce(hull)
  group.add(once.depth)

  // What the camera says, kept for the display: which way the nose points, and the way to the nearest marked thing.
  let heading = 0, target: number | null = null, above: number | null = null
  const lastScreens = new Map<string, TargetScreen>()
  // Drawn over the world whatever is near the eye: the depth so far is forgotten before the first of them (hullOnce).
  let frames = 0
  const toSimple = (): void => {
    quality = 'simple'
    const old = metal
    metal = sailfinMetal({ rig: true, inside: true, simple: true })
    metal.uniforms.uRig.value = rig; metal.uniforms.uCam.value = cam
    once.wear(metal.material)
    old.dispose()
  }
  hull.onBeforeRender = (renderer: WebGLRenderer, _scene, camera: Camera) => {
    // The safety net (skiff/check.ts), for the first frames: the full metal's shader not built, the simple one takes
    // its place; that one not built either, the hull is left out and the display stays (the world is whole behind it).
    if (frames < 240) {
      frames++
      const bad = shaderTrouble(renderer, metal.material)
      if (bad) {
        noteTrouble(`cockpit ${quality} metal`, bad)
        if (quality !== 'simple') toSimple(); else once.show(false)
      }
      if (hud) for (const m of hud.meshes) if (m.visible) { const b = shaderTrouble(renderer, m.material as Material); if (b) { noteTrouble('cockpit display', b); m.visible = false } }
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
  let roll = 0, tilt = 0, swing = 0, slide = 0, rise = 0, press = 0, lastShare = 0, clock = 0, seen = false, laid = false
  const mRoll = new Matrix4(), mTilt = new Matrix4(), mSwing = new Matrix4(), mMove = new Matrix4(), mEye = new Matrix4(), mDip = new Matrix4(), motion = new Matrix4()

  return {
    group,
    layout(aspect, view) {
      laid = true
      hud?.layout(aspect, view && view.tanHalfFov > 0 ? view.tanHalfFov : 0, (view as { width?: number } | undefined)?.width)
      // Upright, the console's strip is put out behind the display, so the numbers stand on plain dark.
      lights.quiet(hud ? wakeQuietBand(aspect, (view as { width?: number } | undefined)?.width) : null)
    },
    update(state: ShipFlightState, dt, still) {
      if (!laid) this.layout(2)
      // A device that cannot keep up is given the simple metal, once (skiff/quality.ts).
      if (!opts.quality && skiffStruggles(dt, quality)) {
        toSimple()
      }
      const step = Math.min(0.1, Math.max(0, dt))
      const share = speedShare(state), burn = clampTo(state.burn, 0, 1)
      const yaw = clampTo(state.yawRate, -4, 4), pitch = clampTo(state.pitchRate, -4, 4)
      const strafe = clampTo(state.strafe, -1, 1), lift = clampTo(state.lift, -1, 1)
      clock += step
      // How hard it is speeding up or slowing, in shares of the top speed a second.
      const gain = seen && step > 0 ? (share - lastShare) / step : 0
      lastShare = share; seen = true
      if (still) {
        roll = tilt = swing = slide = rise = press = 0
      } else {
        // Leans into a turn and a slide, lags a climb, and is pressed back by speed gained (the block cockpit's numbers).
        roll = ease(roll, Math.max(-0.16, Math.min(0.16, yaw * 0.07 - strafe * 0.06)), step, 7)
        swing = ease(swing, Math.max(-0.07, Math.min(0.07, yaw * 0.03)), step, 6)
        tilt = ease(tilt, Math.max(-0.07, Math.min(0.07, -pitch * 0.035)), step, 6)
        slide = ease(slide, -strafe * 0.035, step, 8)
        rise = ease(rise, -lift * 0.03, step, 8)
        press = ease(press, Math.max(-0.05, Math.min(0.09, gain * 0.07)) + burn * 0.03, step, 5)
      }
      // The afterburner shakes the frame a little; the idle ship barely floats.
      const shake = still ? 0 : burn * 0.007
      const float = still ? 0 : 0.003
      const sx = shake * (Math.sin(clock * 71.3) + Math.sin(clock * 113.7)) * 0.5
      const sy = shake * (Math.sin(clock * 89.1 + 1.3) + Math.sin(clock * 131.9)) * 0.5 + float * Math.sin(clock * 1.1)
      mEye.makeTranslation(-SAILFIN_EYE[0], -SAILFIN_EYE[1], -SAILFIN_EYE[2])
      mDip.makeRotationX(DIP)
      mSwing.makeRotationY(swing)
      mTilt.makeRotationX(tilt)
      mRoll.makeRotationZ(roll)
      mMove.makeTranslation(slide + sx, rise + sy - press * 0.25, -press)
      motion.copy(mMove).multiply(mRoll).multiply(mTilt).multiply(mSwing)
      rig.copy(motion).multiply(mDip).multiply(mEye)

      metal.uniforms.uLit.value = state.seated ? 1 : 0.25
      metal.uniforms.uBurn.value = still ? burn * 0.8 : burn * (0.85 + 0.15 * Math.sin(clock * 37))

      {
        const more = state as unknown as { strafe?: number; brake?: number; ground?: number | null; target?: number | null; fuel?: number }
        const cruise = Math.max(0, ...(state.steps ?? [0]))
        lights.update({ on: state.seated, throttle: cruise > 0 ? (state.steps?.[state.step] ?? 0) / cruise : 0, speed: speedShare(state), burn, strafe: more.strafe ?? 0, brake: more.brake ?? 0, ground: more.ground ?? null, target: more.target !== undefined ? more.target : target, fuel: more.fuel }, step, still)
      }

      if (hud) {
        hud.move.copy(motion)
        // The rungs: the ship's steps above stopped, kept until the ship hands over a different list.
        if (state.steps !== stepsFrom) { stepsFrom = state.steps; steps = (state.steps ?? []).filter((s) => s > 0) }
        values.seated = state.seated; values.speed = state.speed; values.top = state.topSpeed; values.steps = steps
        values.step = state.step; values.burn = burn; // The heading and the way to the target come with the flight's state when the ship system gives them; until then, from the camera.
        const given = state as unknown as { heading?: number; target?: number | null; targetAbove?: number | null }
        values.heading = Number.isFinite(given.heading) ? (given.heading as number) : heading; values.target = given.target !== undefined ? given.target : target
        values.above = given.targetAbove !== undefined ? given.targetAbove : above
        hud.update(values, step, still, (state as unknown as { fuel?: number }).fuel)
      }
    },
    stats() {
      return { draws: meshes.length + 1, triangles: 2 * parts.solid.triangles + (hud ? 8 : 0) }
    },
    dispose() {
      geometry.dispose(); once.dispose(); metal.dispose(); lights.dispose(); hud?.dispose()
      group.clear()
    },
  }
}
