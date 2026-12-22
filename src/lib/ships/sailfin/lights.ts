/**
 * lights.ts - the Sailfin's lights that answer what you do: one small mesh and one small shader, driven by a few numbers,
 * no light added to the scene. Each has a reason (model.ts names the kinds):
 *   SPINE  the blade's line, and its twin up the console: fills along its length with the throttle, flares on the burn
 *   SIDE   the wing tips and the sills: the side you slide toward lights
 *   BOW    the lines along the bow: braking washes them pale and bright
 *   HEART  the Glowcore and its window: beats slowly at rest, quicker with speed
 *   GLINT  a line under the hull: ground passing near throws a glint along it
 *   AHEAD  the lamp on the nose: brightens as the target comes dead ahead
 * Getting in wakes them from the core outwards; getting out lets them sleep to an ember. Everything is eased here, quick
 * (under a tenth of a second to answer) and never a flash; with less motion asked for, nothing beats or travels.
 * Every colour leaves through sound() (skiff/sound.ts).
 */

import { Matrix4, Mesh, NoBlending, ShaderMaterial, Vector3, type IUniform } from 'three'
import type { Kit } from '../skiff/kit'
import { SOUND, probeDefines, type SoundProbe } from '../skiff/sound'
import { SAILFIN_CORE, SAILFIN_REACH } from './model'

/** What the lights read. Every one may be left out. */
export interface SailfinLightState {
  /** Somebody aboard. */
  on: boolean
  /** The speed asked for, as a share of the fastest step: 0 to 1. */
  throttle?: number
  /** The speed now, as a share of the top speed: 0 to 1. */
  speed?: number
  burn?: number
  /** -1 sliding left to 1 right. */
  strafe?: number
  /** 0 to 1, how hard the speed is coming down. */
  brake?: number
  /** Degrees from the nose to the target, above zero to the right; null with none. */
  target?: number | null
  /** Gibsons to the ground under the hull; null when none is near. */
  ground?: number | null
  /** 0 to 1, what is left in the core: it dims as it runs out. Full when left out. */
  fuel?: number
}

const VERT = /* glsl */ `
attribute vec3 aCol; attribute vec4 aFx; attribute vec3 aUv;
uniform vec3 uCoreAt; uniform float uReach;
#ifdef RIG
uniform mat4 uRig;
#endif
varying vec3 vC; varying float vEmit; varying float vKind; varying float vT; varying float vSide; varying float vFar; varying vec3 vN;
void main() {
  vN = normal;
  // (A mirrored part's seed is 31 on.)
  vKind = mod(floor(aFx.w + 0.5), 31.0);
  vEmit = aFx.x; vC = aCol;
  vT = clamp(aUv.y / max(aFx.y, 0.001), 0.0, 1.0);
  vSide = position.x > 0.0 ? 1.0 : -1.0;
  vFar = clamp(distance(position, uCoreAt) / max(uReach, 0.001), 0.0, 1.0);
#ifdef RIG
  gl_Position = projectionMatrix * (uRig * vec4(position, 1.0));
#else
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#endif
}`

const FRAG = /* glsl */ `
uniform float uThrottle; uniform float uBurn; uniform float uStrafe; uniform float uBrake; uniform float uBeat;
uniform float uTarget; uniform float uGlint; uniform float uWake; uniform float uFuel;
varying vec3 vC; varying float vEmit; varying float vKind; varying float vT; varying float vSide; varying float vFar; varying vec3 vN;
${SOUND}
void main() {
  float level = 1.0; vec3 c = vC;
  if (vKind > 6.5) { level = 0.55 + 1.7 * uTarget; }
  else if (vKind > 4.5) { level = 0.06 + 2.2 * uGlint * (0.5 + 0.5 * vT); c = mix(c, vec3(0.8, 1.0, 1.0), uGlint * 0.6); }
  else if (vKind > 3.5) { level = (0.72 + 0.38 * uBeat + 0.7 * uBurn) * mix(0.12, 1.0, smoothstep(0.0, 0.5, uFuel)); c = mix(c, vec3(0.75, 1.0, 1.0), uBurn * 0.5);
    // A cut stone, not a flat shape: each facet its own depth of light, the ones turned up and forward palest.
    vec3 n = unit(vN); float up = clamp(dot(n, vec3(0.35, 0.8, -0.48)), -1.0, 1.0);
    level *= 0.62 + 0.5 * up * up + 0.28 * max(up, 0.0); c = mix(c * vec3(0.55, 0.8, 1.0), mix(c, vec3(0.8, 1.0, 1.0), 0.45), clamp(0.5 + 0.5 * up, 0.0, 1.0)); }
  else if (vKind > 2.5) { level = 0.7 + 1.6 * uBrake; c = mix(c, vec3(1.0, 0.86, 0.62), uBrake * 0.7); }
  else if (vKind > 1.5) { level = 0.3 + 1.9 * clamp(uStrafe * vSide, 0.0, 1.0); }
  else if (vKind > 0.5) {
    // Filled to the throttle's share of its length, a soft edge; the rest an ember. The burn lights all of it, hot.
    float fill = 1.0 - smoothstep(uThrottle - 0.04, uThrottle + 0.04, vT);
    level = mix(0.12, 1.0, fill) + 1.5 * uBurn;
    c = mix(c, vec3(1.0, 0.9, 0.72), uBurn * 0.6);
  }
  // Woken from the core outwards; asleep, an ember.
  float woke = smoothstep(vFar - 0.12, vFar + 0.02, uWake * 1.14);
  float glow = vEmit * level * mix(0.16, 1.0, woke);
  vec3 col = c * glow * 1.5;
  float alpha = step(1.0, glow);
#ifdef DIRECT
  col = pow(clamp(c * glow * 2.6, 0.0, 1.0), vec3(1.0 / 2.2)); alpha = 1.0;
#endif
  gl_FragColor = vec4(sound(col), alpha);
}`

export interface SailfinLights {
  mesh: Mesh
  uniforms: Record<string, IUniform>
  triangles: number
  /** A frame: what the ship is doing, the seconds since the last, `still` for less motion. */
  update(state: SailfinLightState, dt: number, still: boolean): void
  dispose(): void
}

const share = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v as number)) : 0)

/** The lights of one build (`parts.lights`, or the blade's). `rig`: drawn in the eye's space through this matrix, as the cockpit's hull is. */
export function buildSailfinLights(kit: Kit, opts: { rig?: Matrix4; direct?: boolean; probe?: SoundProbe } = {}): SailfinLights {
  const uniforms: Record<string, IUniform> = {
    uThrottle: { value: 0 }, uBurn: { value: 0 }, uStrafe: { value: 0 }, uBrake: { value: 0 }, uBeat: { value: 0 }, uTarget: { value: 0 }, uGlint: { value: 0 }, uWake: { value: 0 }, uFuel: { value: 1 },
    uCoreAt: { value: new Vector3(...SAILFIN_CORE) }, uReach: { value: SAILFIN_REACH + 2.5 },
  }
  const defines: Record<string, string> = {}
  if (opts.rig) { defines.RIG = ''; uniforms.uRig = { value: opts.rig } }
  if (opts.direct) defines.DIRECT = ''
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, defines: probeDefines(opts.probe, defines), blending: NoBlending,
    // In the cockpit the hull is drawn with the see-through things, after the world; so are its lights, or they would be drawn before it and covered.
    transparent: !!opts.rig })
  const geometry = kit.geometry()
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  let fuel = 1, throttle = 0, burn = 0, strafe = 0, brake = 0, target = 0, glint = 0, wake = 0, phase = 0, first = true
  return {
    mesh, uniforms, triangles: kit.triangles,
    update(state, dt, still) {
      const step = Math.min(0.1, Math.max(0, dt))
      // Each answers in well under a tenth of a second, and lets go more slowly than it came.
      const ease = (now: number, to: number, up: number, down: number): number => (first ? to : now + (to - now) * (1 - Math.exp(-step * (to > now ? up : down))))
      throttle = ease(throttle, state.on ? share(state.throttle) : 0, 22, 12)
      burn = ease(burn, share(state.burn), 28, 8)
      const slide = Number.isFinite(state.strafe) ? Math.max(-1, Math.min(1, state.strafe as number)) : 0
      strafe = ease(strafe, slide, 26, 26)
      brake = ease(brake, share(state.brake), 28, 7)
      const off = state.target === null || state.target === undefined || !Number.isFinite(state.target) ? 99 : Math.abs(state.target)
      target = ease(target, Math.max(0, 1 - off / 12), 18, 6)
      const near = state.ground === null || state.ground === undefined || !Number.isFinite(state.ground) ? 0 : Math.max(0, 1 - Math.max(0, state.ground) / 6)
      glint = ease(glint, near * near, 30, 5)
      fuel = ease(fuel, state.fuel === undefined || !Number.isFinite(state.fuel) ? 1 : share(state.fuel), 4, 4); uniforms.uFuel.value = fuel
      // Waking takes most of a second from the core to the nose; sleep comes slower.
      wake = first ? (state.on ? 1 : 0) : Math.min(1, Math.max(0, wake + (state.on ? step / 0.8 : -step / 1.6)))
      // The heart: once every three seconds at rest, about twice a second flat out.
      if (!still) phase = (phase + step * (0.33 + 1.6 * share(state.speed))) % 1
      const beat = still ? 0.5 : 0.5 - 0.5 * Math.cos(phase * Math.PI * 2)
      first = false
      uniforms.uThrottle.value = throttle; uniforms.uBurn.value = burn; uniforms.uStrafe.value = still ? strafe * 0.5 : strafe
      uniforms.uBrake.value = still ? brake * 0.5 : brake; uniforms.uBeat.value = state.on ? beat : 0.2 * beat
      uniforms.uTarget.value = target; uniforms.uGlint.value = still ? glint * 0.4 : glint; uniforms.uWake.value = wake
    },
    dispose() { geometry.dispose(); material.dispose() },
  }
}
