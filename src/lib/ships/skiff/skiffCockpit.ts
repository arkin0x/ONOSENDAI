/**
 * skiffCockpit.ts - the Skiff from the seat: the open canopy's two horns, the rails and the nose running out ahead, the
 * split dash and the pedestal's screen below, and the head-up display hung in the open (skiff/hud.ts). The same thing
 * the block cockpit was to the scene (look/cockpit.ts Cockpit), so the scene mounts it the same way and nothing of the
 * flight, the sound or the controls knows it changed.
 *
 * Drawn in the eye's own space, after the world, over a cleared depth, as the block cockpit was. It moves as that one
 * did, to the same numbers: it leans into a turn and a slide, lags a climb, is pressed back by speed gained, shakes a
 * little on the afterburner. The metal still mirrors the world's fixed sky, so light runs along the nose as you turn.
 */

import { Group, Matrix3, Matrix4, Mesh, type Camera, type Material, type WebGLRenderer } from 'three'
import { COCKPIT_ORDER, type Cockpit } from '../look/cockpit'
import { clampTo, speedShare, type ShipFlightState } from '../look/shipFlightState'
import { targetScreens, type TargetScreen } from '../../targets'
import { buildHud, headingOf, type HudLook, type HudValues } from './hud'
import { skiffMetal } from './metal'
import { SKIFF_EYE, skiffParts } from './model'
import { skiffQuality, skiffStruggles, type SkiffQuality } from './quality'
import { noteTrouble, shaderTrouble, skiffCheck, skiffState } from './check'

/** How far the eye looks down from level, radians. */
const DIP = 0.03

const ease = (now: number, to: number, dt: number, rate: number): number => now + (to - now) * (1 - Math.exp(-dt * rate))

/**
 * The way to the nearest marked thing from the nose, degrees, above zero to the right; null with nothing marked. Read
 * from what the scene's projector wrote this frame (lib/targets.ts targetScreens); a record it did not write again since
 * the last look is one whose target is gone.
 */
export function nearestTarget(screens: Record<string, TargetScreen>, last: Map<string, TargetScreen>): number | null {
  let best: TargetScreen | null = null
  for (const id in screens) {
    const s = screens[id]
    const fresh = last.get(id) !== s
    last.set(id, s)
    if (!fresh || s.distance <= 1n) continue
    if (!Number.isFinite(s.vx) || !Number.isFinite(s.vz) || (s.vx === 0 && s.vz === 0)) continue
    if (!best || s.distance < best.distance) best = s
  }
  return best ? (Math.atan2(best.vx, -best.vz) * 180) / Math.PI : null
}

export interface SkiffCockpitOptions { quality?: SkiffQuality; /** The display's look, for pictures of the choices; the shipped one when left out. */ hud?: HudLook }

/** Build the Skiff's cockpit. */
export function buildSkiffCockpit(opts: SkiffCockpitOptions = {}): Cockpit {
  let quality = opts.quality ?? skiffQuality()
  const parts = skiffParts('seat')
  let metal = skiffMetal({ rig: true, inside: true, simple: quality === 'simple' })
  const rig = metal.uniforms.uRig.value as Matrix4, cam = metal.uniforms.uCam.value as Matrix3
  const geometry = parts.solid.geometry()
  const hull = new Mesh(geometry, metal.material)
  const hud = buildHud(opts.hud)
  const group = new Group()
  const meshes = [hull, ...(hud ? hud.meshes : [])]
  meshes.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = COCKPIT_ORDER + i; m.matrixAutoUpdate = false; group.add(m) })

  // What the camera says, kept for the display: which way the nose points, and the way to the nearest marked thing.
  let heading = 0, target: number | null = null
  const lastScreens = new Map<string, TargetScreen>()
  // Drawn over the world whatever is near the eye: the depth so far is forgotten before the first of them. The mask is
  // opened first: whatever drew last may have left depth writes off, and a clear with them off clears nothing.
  let frames = 0
  const toSimple = (): void => {
    quality = 'simple'
    const old = metal
    metal = skiffMetal({ rig: true, inside: true, simple: true })
    metal.uniforms.uRig.value = rig; metal.uniforms.uCam.value = cam
    hull.material = metal.material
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
        if (quality !== 'simple') toSimple(); else hull.visible = false
      }
      if (hud) for (const m of hud.meshes) if (m.visible) { const b = shaderTrouble(renderer, m.material as Material); if (b) { noteTrouble('cockpit display', b); m.visible = false } }
    }
    skiffState.cockpit = quality
    skiffCheck(renderer)
    renderer.state.buffers.depth.setMask(true); renderer.clearDepth()
    cam.setFromMatrix4(camera.matrixWorld)
    const e = camera.matrixWorld.elements
    heading = headingOf(-e[8], -e[10])
    target = nearestTarget(targetScreens, lastScreens)
  }

  const values: HudValues = { seated: false, speed: 0, top: 1, steps: [], step: 0, burn: 0, heading: 0, target: null }
  let steps: readonly number[] = [], stepsFrom: readonly number[] | undefined
  let roll = 0, tilt = 0, swing = 0, slide = 0, rise = 0, press = 0, lastShare = 0, clock = 0, seen = false, laid = false
  const mRoll = new Matrix4(), mTilt = new Matrix4(), mSwing = new Matrix4(), mMove = new Matrix4(), mEye = new Matrix4(), mDip = new Matrix4(), motion = new Matrix4()

  return {
    group,
    layout(aspect, view) {
      laid = true
      hud?.layout(aspect, view && view.tanHalfFov > 0 ? view.tanHalfFov : 0)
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
      mEye.makeTranslation(-SKIFF_EYE[0], -SKIFF_EYE[1], -SKIFF_EYE[2])
      mDip.makeRotationX(DIP)
      mSwing.makeRotationY(swing)
      mTilt.makeRotationX(tilt)
      mRoll.makeRotationZ(roll)
      mMove.makeTranslation(slide + sx, rise + sy - press * 0.25, -press)
      motion.copy(mMove).multiply(mRoll).multiply(mTilt).multiply(mSwing)
      rig.copy(motion).multiply(mDip).multiply(mEye)

      metal.uniforms.uLit.value = state.seated ? 1 : 0.25
      metal.uniforms.uBurn.value = still ? burn * 0.8 : burn * (0.85 + 0.15 * Math.sin(clock * 37))

      if (hud) {
        hud.move.copy(motion)
        // The rungs: the ship's steps above stopped, kept until the ship hands over a different list.
        if (state.steps !== stepsFrom) { stepsFrom = state.steps; steps = (state.steps ?? []).filter((s) => s > 0) }
        values.seated = state.seated; values.speed = state.speed; values.top = state.topSpeed; values.steps = steps
        values.step = state.step; values.burn = burn; values.heading = heading; values.target = target
        hud.update(values, still ? 1 : step)
      }
    },
    stats() {
      return { draws: meshes.length, triangles: parts.solid.triangles + (hud ? 8 : 0) }
    },
    dispose() {
      geometry.dispose(); metal.dispose(); hud?.dispose()
      group.clear()
    },
  }
}
