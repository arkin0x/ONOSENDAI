/**
 * lights.ts - the Sailfin's lights that answer what you do: one small mesh and one small shader, driven by a few numbers,
 * no light added to the scene. Each has a reason (model.ts names the kinds):
 *   SPINE  the blade's line, and its twin up the console: fills along its length with the throttle, flares on the burn
 *   SIDE   the wing tips and the sills: the side you slide toward lights
 *   BOW    the lines along the bow: braking washes them pale and bright
 *   HEART  the Glowcore: one slow, even breath, the whole stone as one (see THE CORE BREATHES below)
 *   GLINT  a line under the hull: ground passing near throws a glint along it
 *   AHEAD  the lamp on the nose: brightens as the target comes dead ahead
 * Getting in wakes them from the core outwards; getting out lets them sleep to an ember. Everything is eased here, quick
 * (under a tenth of a second to answer) and never a flash; with less motion asked for, nothing beats or travels.
 * Every colour leaves through sound() (skiff/sound.ts).
 *
 * THE CORE BREATHES (owner, 2026-12-22: "the glowcore on the back fin lights up in fits. id rather see the whole thing
 * breath steadily"). One breath every HEART_BREATH_S seconds, the same at every speed, so a change of speed can never
 * make it skip; speed makes it a little brighter, eased, and the afterburner lifts it and lets it go, eased. From soft
 * to bright and back, never dark. Every facet takes the same share of the breath: the facets keep their fixed
 * difference in tone and none switches. Its bloom is its light's: the whole stone is marked for the bloom always
 * (alpha one), and the bloom takes a texel's light in proportion, so the two rise and fall together on every frame,
 * through any anti-aliasing, and where the stone is a few pixels.
 *
 * THE BLOOM COMES AND GOES SMOOTHLY (owner, 2026-12-22: the core "glows in 3 discrete stages instead of breathing"). The
 * alpha a light writes is its mark for the world's bloom. It was all or nothing at a glow of 1, so a facet's whole bloom
 * switched on as its light rose past that, one facet after another. Any other light that answers something is, lit or
 * out, marked exactly as before (one or nothing); only on its way between it writes how much of its bloom to take
 * (look/hudGlow.ts BLOOM_PART): nothing under GLOW_FROM, all of it from 1 up, eased between. Where the frame cannot
 * hold that mark (no float colour buffer) it stays all or nothing.
 */

import { Matrix4, Mesh, NoBlending, ShaderMaterial, Vector2, Vector3, type IUniform } from 'three'
import type { Piece } from '../cut'
import { SOUND, probeDefines, type SoundProbe } from '../skiff/sound'
import { BLOOM_PART, holdsBloomPart } from '../look/hudGlow'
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

/** The glow at which a light that answers something starts to bloom; from 1 up it blooms whole, as it always did. */
export const GLOW_FROM = 0.8
/** The core's breath: how long one takes, the same at every speed, and its light at the breath's softest (1.1 at its brightest). */
export const HEART_BREATH_S = 4, HEART_SOFT = 0.3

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
uniform float uTarget; uniform float uGlint; uniform float uWake; uniform float uFuel; uniform float uSmooth; uniform float uQuick; uniform float uLift; uniform vec3 uQuiet;
varying vec3 vC; varying float vEmit; varying float vKind; varying float vT; varying float vSide; varying float vFar; varying vec3 vN;
${SOUND}${BLOOM_PART}
void main() {
  float level = 1.0; vec3 c = vC;
  if (vKind > 6.5) { level = 0.55 + 1.7 * uTarget; }
  else if (vKind > 4.5) { level = 0.06 + 2.2 * uGlint * (0.5 + 0.5 * vT); c = mix(c, vec3(0.8, 1.0, 1.0), uGlint * 0.6); }
  else if (vKind > 3.5) { level = (${HEART_SOFT.toFixed(2)} + ${(1.1 - HEART_SOFT).toFixed(2)} * uBeat + 0.12 * uQuick + 0.7 * uLift) * mix(0.3, 1.0, smoothstep(0.0, 0.5, uFuel)); c = mix(c, vec3(0.75, 1.0, 1.0), uLift * 0.5);
    // A cut stone, not a flat shape: each facet its own depth of light, the ones turned up and forward palest.
    vec3 n = unit(vN); float up = clamp(dot(n, vec3(0.35, 0.8, -0.48)), -1.0, 1.0);
    level *= 0.62 + 0.5 * up * up + 0.28 * max(up, 0.0); c = mix(c * vec3(0.55, 0.8, 1.0), mix(c, vec3(0.8, 1.0, 1.0), 0.45), clamp(0.5 + 0.5 * up, 0.0, 1.0)); }
  else if (vKind > 2.5) { level = 0.7 + 1.6 * uBrake; c = mix(c, vec3(1.0, 0.86, 0.62), uBrake * 0.7); }
  else if (vKind > 1.5) { level = 0.3 + 1.9 * clamp(uStrafe * vSide, 0.0, 1.0); }
  else if (vKind > 0.5) {
    // Filled to the throttle's share of its length, a soft edge; the rest an ember. The burn lights all of it, hot.
    float fill = 1.0 - smoothstep(uThrottle - 0.04, uThrottle + 0.04, vT);
    level = mix(0.12, 1.0, fill) + 1.5 * uBurn;
    // Behind the upright display it is put out (uQuiet: the band's top and bottom from the frame's foot, and the frame's height).
    if (uQuiet.z > 0.0) { float y = gl_FragCoord.y / uQuiet.z, edge = 3.0 / uQuiet.z; level *= 1.0 - smoothstep(uQuiet.y - edge, uQuiet.y + edge, y) * (1.0 - smoothstep(uQuiet.x - edge, uQuiet.x + edge, y)); }
    c = mix(c, vec3(1.0, 0.9, 0.72), uBurn * 0.6);
  }
  // Woken from the core outwards; asleep, an ember.
  float woke = smoothstep(vFar - 0.12, vFar + 0.02, uWake * 1.14);
  float glow = vEmit * level * mix(0.16, 1.0, woke);
  vec3 col = c * glow * 1.5;
  float alpha = step(1.0, glow);
  // A light that answers something (every kind but the steady lamps): its bloom eased in, not switched.
  if (uSmooth > 0.5 && vKind > 0.5) { float part = smoothstep(${GLOW_FROM.toFixed(2)}, 1.0, glow); if (part < 0.999) alpha = bloomPart(part); }
  // The core: the whole stone marked, always. Its bloom is its light's.
  if (vKind > 3.5 && vKind < 4.5) alpha = 1.0;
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
  /** The seat only: the band of the screen (shares of its height from the top) where the console's strip is put out behind the display; null for none. */
  quiet(band: { top: number; bottom: number } | null): void
  dispose(): void
}

const share = (v: number | undefined): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v as number)) : 0)

/** The lights of one build (`parts.lights`, or the blade's). `rig`: drawn in the eye's space through this matrix, as the cockpit's hull is. */
export function buildSailfinLights(kit: Piece, opts: { rig?: Matrix4; direct?: boolean; probe?: SoundProbe } = {}): SailfinLights {
  const uniforms: Record<string, IUniform> = {
    uThrottle: { value: 0 }, uBurn: { value: 0 }, uStrafe: { value: 0 }, uBrake: { value: 0 }, uBeat: { value: 0 }, uTarget: { value: 0 }, uGlint: { value: 0 }, uWake: { value: 0 }, uFuel: { value: 1 }, uSmooth: { value: 0 }, uQuick: { value: 0 }, uLift: { value: 0 }, uQuiet: { value: new Vector3(0, 0, 0) },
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
  // Asked of each picture it is drawn into: the world's own frame holds the mark, a portal's or a mirror's does not.
  // The band where the console's strip is put out, as shares of the height from the top; none from outside.
  let quiet: { top: number; bottom: number } | null = null
  const size = new Vector2()
  if (!opts.direct) mesh.onBeforeRender = (renderer) => {
    const on = holdsBloomPart(renderer) ? 1 : 0
    if (uniforms.uSmooth.value !== on) { uniforms.uSmooth.value = on; material.uniformsNeedUpdate = true }
    // The frame's height as it is drawn now, whatever it is drawn into.
    const q = uniforms.uQuiet.value as Vector3
    let high = 0
    if (quiet) { try { high = (renderer.getRenderTarget() as { height?: number } | null)?.height ?? renderer.getDrawingBufferSize(size).y } catch { high = 0 } }
    const x = quiet ? 1 - quiet.top : 0, y = quiet ? 1 - quiet.bottom : 0
    if (q.x !== x || q.y !== y || q.z !== high) { q.set(x, y, high); material.uniformsNeedUpdate = true }
  }
  let fuel = 1, throttle = 0, burn = 0, strafe = 0, brake = 0, target = 0, glint = 0, wake = 0, phase = 0, quick = 0, lift = 0, first = true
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
      // The heart: one even breath, whatever the speed. Speed only brightens it a little, coming and going slowly.
      if (!still) phase = (phase + step / HEART_BREATH_S) % 1
      quick = ease(quick, state.on ? share(state.speed) : 0, 1.2, 0.8); uniforms.uQuick.value = quick
      // The afterburner lifts the core in about a third of a second and lets it go in about a second: never a jump.
      lift = ease(lift, share(state.burn), 5, 1.6); uniforms.uLift.value = lift
      const beat = still ? 0.5 : 0.5 - 0.5 * Math.cos(phase * Math.PI * 2)
      first = false
      uniforms.uThrottle.value = throttle; uniforms.uBurn.value = burn; uniforms.uStrafe.value = still ? strafe * 0.5 : strafe
      uniforms.uBrake.value = still ? brake * 0.5 : brake; uniforms.uBeat.value = state.on ? beat : 0.2 * beat
      uniforms.uTarget.value = target; uniforms.uGlint.value = still ? glint * 0.4 : glint; uniforms.uWake.value = wake
    },
    quiet(band) { quiet = band },
    dispose() { geometry.dispose(); material.dispose() },
  }
}
