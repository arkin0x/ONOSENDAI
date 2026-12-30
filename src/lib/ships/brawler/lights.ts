/**
 * lights.ts - the Brawler's lights that answer what you do: one small mesh and one small shader, driven by a few numbers,
 * no light added to the scene. The packed model says what each light answers (model.ts LIGHT):
 *   GILL1-3  the louvres on the shoulders' gill vents, one for each throttle step: the step you are on and the ones under it lit
 *   BURN     the waist strips: an ember, white-hot on the afterburner
 *   SIDE     the shoulder stones outside the hull, red: always lit and blooming (owner, 2026-12-29, round 10: "the red
 *            lights should always be illuminated - right now they are dull"); the side you slide toward brighter still
 *   DASH     the sill's two in the cockpit, ahead of the pilot: an ember, lit only while you slide their way (round 11:
 *            "they used to indicate strafing and turned on when you went that direction ... I prefer when they were
 *            functional"), as they were before round 10
 *   BRAKE    the skid strips, the deck's front strip and the cheek lamps: braking washes them pale and bright
 *   ENGINE   the throats of the two side exhausts, core violet: brighter with the speed, pale on the burn
 *   CORE     the middle exhaust, the same violet: one slow, even breath, never dark
 *   LAMP     the launchers' gold lamps: flare as a missile leaves that side
 *   RING     the launch tubes' painted rings: lit with a swarm pod docked, brighter with its Salvage
 *   WALL     the tubes' inner glow: with a pod, a slow travelling shimmer down the tubes
 *   FLASH    the gatling's muzzle: a dim ember but for its flash
 *   GATHER   the green lights under the hull (the gather mouth's): always lit and blooming (round 10: "below: green
 *            lights under hull should cast a green glow and be illuminated")
 *   HUB, STEADY  the deck's light (the swarm pod's yellow), the tubes' cyan hub, the dock's gold: steady
 * Getting in wakes them from the core outwards; getting out lets them sleep to an ember, all but SIDE and GATHER, which
 * never sleep: their glow on the blocks (lib/ships/shipGlow.ts) is always there too. Everything is eased here, quick
 * to answer and never a flash but the launch's; with less motion asked for, nothing beats or travels.
 * Every colour leaves through sound() (skiff/sound.ts); the bloom comes and goes smoothly (look/hudGlow.ts BLOOM_PART).
 */

import { Matrix4, Mesh, NoBlending, ShaderMaterial, Vector3, type IUniform } from 'three'
import type { Piece } from '../cut'
import { SOUND, probeDefines, type SoundProbe } from '../skiff/sound'
import { BLOOM_PART, holdsBloomPart } from '../look/hudGlow'
import { BRAWLER_REACH, BRAWLER_VENT, LIGHT } from './model'

/** What the lights read. Every one may be left out. */
export interface BrawlerLightState {
  /** Somebody aboard. */
  on: boolean
  /** The step chosen, 0 to 3. */
  step?: number
  /** The speed now, as a share of the top speed: 0 to 1. */
  speed?: number
  burn?: number
  /** -1 sliding left to 1 right. */
  strafe?: number
  /** 0 to 1, how hard the speed is coming down. */
  brake?: number
  /** A swarm pod docked in the launchers (yours), and its Salvage's tier, 0 to 3. */
  pod?: boolean
  salvage?: number
  /** A missile just left the left (-1) or the right (1) launcher: the count of launches so far on that side. */
  firedLeft?: number
  firedRight?: number
  /** The gatling's muzzle flash, 0 to 1: a round just left (seatWeapon.ts gunFx). */
  gun?: number
}

/** The glow at which a light that answers something starts to bloom; from 1 up it blooms whole. */
export const GLOW_FROM = 0.8
/**
 * How bright the red side lights are, at rest and added at a full slide their way: the shoulder stones (SIDE) always lit
 * (round 10), the cockpit's two on the sill (DASH) an ember until you slide (round 11, as before round 10).
 */
export const SIDE_LEVEL = { rest: 1.2, slide: 1.0 } as const
export const DASH_LEVEL = { rest: 0.3, slide: 1.8 } as const
/** The core's breath: how long one takes, and its light at the breath's softest. */
export const CORE_BREATH_S = 5, CORE_SOFT = 0.35

const VERT = /* glsl */ `
attribute vec3 aCol; attribute vec4 aFx;
uniform vec3 uCoreAt; uniform float uReach;
#ifdef RIG
uniform mat4 uRig;
#endif
varying vec3 vC; varying float vEmit; varying float vKind; varying float vSide; varying float vFar; varying vec3 vN; varying float vZ;
void main() {
  vN = normal;
  vKind = floor(aFx.w + 0.5);
  vEmit = aFx.x; vC = aCol;
  vSide = position.x > 0.0 ? 1.0 : -1.0;
  vZ = position.z;
  vFar = clamp(distance(position, uCoreAt) / max(uReach, 0.001), 0.0, 1.0);
#ifdef RIG
  gl_Position = projectionMatrix * (uRig * vec4(position, 1.0));
#else
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#endif
}`

const K = LIGHT
const FRAG = /* glsl */ `
uniform float uStep; uniform float uBurn; uniform float uStrafe; uniform float uBrake; uniform float uBeat; uniform float uSpeed;
uniform float uPod; uniform float uSalvage; uniform float uFlareL; uniform float uFlareR; uniform float uWake; uniform float uSmooth; uniform float uTime; uniform float uGun;
varying vec3 vC; varying float vEmit; varying float vKind; varying float vSide; varying float vFar; varying vec3 vN; varying float vZ;
${SOUND}${BLOOM_PART}
bool is(float k) { return abs(vKind - k) < 0.5; }
void main() {
  float level = 1.0; vec3 c = vC;
  if (vKind > ${K.GILL1 - 0.5} && vKind < ${K.GILL3 + 0.5}) {
    // One louvre for each step: lit from the step chosen down, the rest an ember; the burn makes them all hot.
    float n = vKind - ${K.GILL1.toFixed(1)} + 1.0;
    float lit = smoothstep(n - 0.6, n - 0.4, uStep);
    level = mix(0.1, 1.05, lit) + 0.9 * uBurn;
    c = mix(c, vec3(1.0, 0.82, 0.55), uBurn * 0.5);
  }
  else if (is(${K.BURN.toFixed(1)})) { level = 0.22 + 0.25 * uSpeed + 1.8 * uBurn; c = mix(c, vec3(1.0, 0.9, 0.72), uBurn * 0.65); }
  else if (is(${K.SIDE.toFixed(1)})) { level = ${SIDE_LEVEL.rest.toFixed(2)} + ${SIDE_LEVEL.slide.toFixed(2)} * clamp(uStrafe * vSide, 0.0, 1.0); }
  else if (is(${K.DASH.toFixed(1)})) { level = ${DASH_LEVEL.rest.toFixed(2)} + ${DASH_LEVEL.slide.toFixed(2)} * clamp(uStrafe * vSide, 0.0, 1.0); }
  else if (is(${K.BRAKE.toFixed(1)})) { level = 0.45 + 1.7 * uBrake; c = mix(c, vec3(1.0, 0.86, 0.62), uBrake * 0.7); }
  else if (is(${K.ENGINE.toFixed(1)})) { level = 0.35 + 0.75 * uSpeed + 0.9 * uBurn; c = mix(c, vec3(0.9, 0.85, 1.0), uBurn * 0.55); }
  else if (is(${K.CORE.toFixed(1)})) {
    level = ${CORE_SOFT.toFixed(2)} + ${(1.15 - CORE_SOFT).toFixed(2)} * uBeat + 0.5 * uBurn;
    vec3 n = unit(vN); float up = clamp(dot(n, vec3(0.0, 0.5, 0.87)), -1.0, 1.0);
    level *= 0.7 + 0.3 * up * up;
  }
  else if (is(${K.LAMP.toFixed(1)})) { float f = vSide > 0.0 ? uFlareR : uFlareL; level = mix(0.25, 0.8, uPod) + 2.2 * f; c = mix(c, vec3(1.0, 0.95, 0.8), f * 0.6); }
  else if (is(${K.RING.toFixed(1)})) { level = mix(0.12, 0.85 + 0.15 * uSalvage, uPod); }
  else if (is(${K.WALL.toFixed(1)})) {
    // With a pod docked, a slow shimmer runs down the tubes toward their mouths.
    float run = clamp(0.5 + 0.5 * sin(vZ * 9.0 + uTime * 2.4), 0.0, 1.0);
    level = mix(0.1, 0.55 + 0.35 * run, uPod) + 1.2 * max(uFlareL, uFlareR);
  }
  else if (is(${K.FLASH.toFixed(1)})) { level = 0.14 + 2.6 * uGun; c = mix(c, vec3(1.0, 0.95, 0.7), uGun * 0.5); }
  else if (is(${K.GATHER.toFixed(1)})) { level = 1.2; }
  // Woken from the core outwards; asleep, an ember.
  float woke = smoothstep(vFar - 0.12, vFar + 0.02, uWake * 1.14);
  // The red sides and the green underside never sleep.
  bool always = is(${K.SIDE.toFixed(1)}) || is(${K.GATHER.toFixed(1)});
  float glow = vEmit * level * (always ? 1.0 : mix(0.16, 1.0, woke)) * 0.6;
  vec3 col = c * glow * 1.5;
  float alpha = step(1.0, glow);
  // A light that answers something: its bloom eased in, not switched. The steady ones bloom whole or not at all.
  bool answers = !(is(${K.STEADY.toFixed(1)}) || is(${K.HUB.toFixed(1)}));
  if (uSmooth > 0.5 && answers) { float part = smoothstep(${GLOW_FROM.toFixed(2)}, 1.0, glow); if (part < 0.999) alpha = bloomPart(part); }
  // The core: always marked, its bloom its light's.
  if (is(${K.CORE.toFixed(1)})) alpha = 1.0;
#ifdef DIRECT
  col = pow(clamp(c * glow * 2.6, 0.0, 1.0), vec3(1.0 / 2.2)); alpha = 1.0;
#endif
  gl_FragColor = vec4(sound(col), alpha);
}`

export interface BrawlerLights {
  mesh: Mesh
  uniforms: Record<string, IUniform>
  triangles: number
  /** A frame: what the ship is doing, the seconds since the last, `still` for less motion. */
  update(state: BrawlerLightState, dt: number, still: boolean): void
  dispose(): void
}

const share = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v as number)) : 0)

/** The lights of one build. `rig`: drawn in the eye's space through this matrix, as the cockpit's hull is. */
export function buildBrawlerLights(kit: Piece, opts: { rig?: Matrix4; direct?: boolean; probe?: SoundProbe } = {}): BrawlerLights {
  const uniforms: Record<string, IUniform> = {
    uStep: { value: 0 }, uBurn: { value: 0 }, uStrafe: { value: 0 }, uBrake: { value: 0 }, uBeat: { value: 0 }, uSpeed: { value: 0 },
    uPod: { value: 0 }, uSalvage: { value: 0 }, uFlareL: { value: 0 }, uFlareR: { value: 0 }, uWake: { value: 0 }, uSmooth: { value: 0 }, uTime: { value: 0 }, uGun: { value: 0 },
    uCoreAt: { value: new Vector3(...BRAWLER_VENT) }, uReach: { value: BRAWLER_REACH + 4 },
  }
  const defines: Record<string, string> = {}
  if (opts.rig) { defines.RIG = ''; uniforms.uRig = { value: opts.rig } }
  if (opts.direct) defines.DIRECT = ''
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, defines: probeDefines(opts.probe, defines), blending: NoBlending, transparent: !!opts.rig })
  const geometry = kit.geometry()
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  if (!opts.direct) mesh.onBeforeRender = (renderer) => {
    const on = holdsBloomPart(renderer) ? 1 : 0
    if (uniforms.uSmooth.value !== on) { uniforms.uSmooth.value = on; material.uniformsNeedUpdate = true }
  }
  let step = 0, burn = 0, strafe = 0, brake = 0, speed = 0, pod = 0, salvage = 0, wake = 0, phase = 0, clock = 0, flareL = 0, flareR = 0, first = true
  let seenL = 0, seenR = 0
  return {
    mesh, uniforms, triangles: kit.triangles,
    update(state, dt, still) {
      const dts = Math.min(0.1, Math.max(0, dt))
      const ease = (now: number, to: number, up: number, down: number): number => (first ? to : now + (to - now) * (1 - Math.exp(-dts * (to > now ? up : down))))
      step = ease(step, state.on && Number.isFinite(state.step) ? Math.max(0, Math.min(3, state.step as number)) : 0, 16, 10)
      burn = ease(burn, share(state.burn), 20, 6)
      strafe = ease(strafe, Number.isFinite(state.strafe) ? Math.max(-1, Math.min(1, state.strafe as number)) : 0, 20, 14)
      brake = ease(brake, share(state.brake), 24, 6)
      speed = ease(speed, state.on ? share(state.speed) : 0, 6, 4)
      pod = ease(pod, state.pod ? 1 : 0, 6, 6)
      salvage = ease(salvage, Number.isFinite(state.salvage) ? Math.max(0, Math.min(3, state.salvage as number)) / 3 : 0, 4, 4)
      // A launch flares that side's lamps at once and lets them go in about a third of a second.
      const l = state.firedLeft ?? 0, r = state.firedRight ?? 0
      if (!first && l !== seenL) flareL = 1
      if (!first && r !== seenR) flareR = 1
      seenL = l; seenR = r
      flareL = Math.max(0, flareL - dts * 3); flareR = Math.max(0, flareR - dts * 3)
      wake = first ? (state.on ? 1 : 0) : Math.min(1, Math.max(0, wake + (state.on ? dts / 0.9 : -dts / 1.8)))
      if (!still) { phase = (phase + dts / CORE_BREATH_S) % 1; clock = (clock + dts) % 600 }
      const beat = still ? 0.5 : 0.5 - 0.5 * Math.cos(phase * Math.PI * 2)
      first = false
      const u = uniforms
      u.uStep.value = step; u.uBurn.value = burn; u.uStrafe.value = still ? strafe * 0.5 : strafe; u.uBrake.value = still ? brake * 0.5 : brake
      u.uSpeed.value = speed; u.uPod.value = pod; u.uSalvage.value = salvage; u.uWake.value = wake
      u.uBeat.value = state.on ? beat : 0.25 * beat; u.uTime.value = still ? 0 : clock
      u.uFlareL.value = still ? flareL * 0.5 : flareL; u.uFlareR.value = still ? flareR * 0.5 : flareR
      u.uGun.value = share(state.gun) * (still ? 0.5 : 1)
    },
    dispose() { geometry.dispose(); material.dispose() },
  }
}
