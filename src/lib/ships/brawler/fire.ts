/**
 * fire.ts - the Brawler's fire: a short, thick, rough jet from each of its two engines and the vent between them, all
 * three the Singularity core's violet (owner, 2026-12-28: every rear exhaust core violet, as the other ships' core lights). Built as the Sailfin's (sailfin/fire.ts) and told the same three
 * things: nobody aboard, the throats only smoulder; a pilot flame at rest; it grows with each throttle step; on the
 * afterburner it goes long and pale with a deep violet tail, coughs as the burner lights, and the vent's breath swells.
 * Heavier than the Sailfin's: shorter, wider, and it shivers more slowly.
 *
 * One mesh, one draw, built once at its longest; the shader shortens it. Added light that the world's bloom takes.
 * Every colour leaves through sound() (skiff/sound.ts): no bare power, normalize or division.
 */

import { AddEquation, CustomBlending, DoubleSide, Mesh, OneFactor, ShaderMaterial, type IUniform } from 'three'
import { Kit, sweep, type V3 } from '../skiff/kit'
import { fireLength, type FireState } from '../skiff/fire'
import { SOUND, probeDefines, type SoundProbe } from '../skiff/sound'
import { BRAWLER_ENGINE, BRAWLER_ENGINE_R, BRAWLER_VENT, BRAWLER_VENT_R } from './model'

/** The longest the fire gets (the afterburner's), in the ship's units. */
export const BRAWLER_FIRE_LENGTH = 3.2
const [EX, EY, EZ] = BRAWLER_ENGINE
const Z0 = EZ - 0.15
const [, VY, VZ] = BRAWLER_VENT
/** The core's violet (linear), the same as the other ships' Singularity core lights: every exhaust's. */
const VIOLET: V3 = [0.62, 0.3, 1.0]
const FIRE: V3 = VIOLET

const VERT = /* glsl */ `
attribute vec3 aCol; attribute vec4 aFx; attribute vec3 aUv;
uniform float uLen; uniform float uBurn; uniform float uTime; uniform float uFlash;
varying vec3 vC; varying float vT; varying float vKind; varying vec3 vN; varying vec3 vP; varying float vSide;
void main() {
  // (A mirrored part's seed is 31 on.) Kinds: 0 the jet, 1 its heart, 2 the afterburner's spike, 3 the throat's own glow, 4 the vent's violet.
  float seed = floor(aFx.w + 0.5);
  vSide = step(30.5, seed); vKind = mod(seed, 31.0);
  vT = clamp(aUv.y / max(aFx.y, 0.001), 0.0, 1.0);
  vec3 p = position;
  if (vKind > 3.5) {
    // The vent: a short violet breath that swells with the burn.
    float vz = ${VZ.toFixed(4)};
    p.z = vz + (p.z - vz) * (0.25 + 0.75 * uBurn + 0.15 * uLen) * (1.0 + 0.05 * sin(uTime * 7.0));
  } else if (vKind < 2.5) {
    float len = vKind > 1.5 ? uBurn : uLen;
    // The length shivers, each engine on its own, slow and rough: a heavy engine's.
    len *= 1.0 + 0.09 * sin(uTime * 19.0 + vSide * 1.7) + 0.06 * sin(uTime * 27.3 + vSide * 4.1 + vKind);
    len *= 1.0 + 0.45 * uFlash;
    p.z = ${Z0.toFixed(4)} + (p.z - ${Z0.toFixed(4)}) * len;
    // Swells about its own engine as the burner lights, and breathes a little always.
    vec2 c = vec2(p.x < 0.0 ? ${(-EX).toFixed(4)} : ${EX.toFixed(4)}, ${EY.toFixed(4)});
    p.xy = c + (p.xy - c) * (1.0 + 0.7 * uFlash + 0.25 * uBurn + 0.08 * sin(uTime * 15.0 + vT * 7.0));
  }
  vec4 w = modelMatrix * vec4(p, 1.0);
  vN = mat3(modelMatrix) * normal; vP = w.xyz - cameraPosition; vC = aCol;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const FRAG = /* glsl */ `
uniform float uPower; uniform float uBurn; uniform float uTime; uniform float uFlash; uniform float uOn;
varying vec3 vC; varying float vT; varying float vKind; varying vec3 vN; varying vec3 vP; varying float vSide;
${SOUND}
void main() {
  vec3 v = unit(-vP), n = unit(vN);
  // How far along the flame, held inside it: between two corners a chip may carry it a hair past the end.
  float t = clamp(vT, 0.0, 1.0), left = 1.0 - t;
  if (vKind > 3.5) {
    // The vent's violet: soft at the mouth, gone at its end.
    float g = mix(0.15, 0.55, uOn) + 0.9 * uBurn;
    gl_FragColor = vec4(sound(vC * pw(left, 1.5) * smoothstep(0.0, 0.08, t) * pw(abs(dot(n, v)), 1.2) * g), 1.0);
    return;
  }
  if (vKind > 2.5) {
    // The throat: an ember with nobody aboard, bright with the throttle, white on the afterburner.
    float lit = min(1.35, mix(0.1, 0.4 + 0.65 * uPower, uOn) + 0.4 * uBurn) + 0.5 * uFlash;
    lit *= 1.0 + 0.06 * sin(uTime * 37.0 + vSide * 2.0);
    gl_FragColor = vec4(sound(mix(vC, vec3(0.9, 0.85, 1.0), clamp(0.2 + uBurn * 0.6, 0.0, 1.0)) * lit * 1.3), 1.0);
    return;
  }
  // Along the jet: white at the throat, the core's colour, then gone. Thickest seen through its middle.
  float body = pw(abs(dot(n, v)), 1.4);
  float fade = pw(left, 1.7) * smoothstep(0.0, 0.04, t);
  vec3 hot = mix(vec3(0.92, 0.86, 1.0), vC, smoothstep(0.0, 0.3 + 0.15 * uBurn, t));
  hot = mix(hot, vec3(0.32, 0.06, 0.9), uBurn * smoothstep(0.2, 0.85, t) * 0.7);
  float flick = 0.82 + 0.18 * sin(uTime * 29.0 + vSide * 1.9) * sin(uTime * 11.3);
  // On the afterburner, bright beads stand in the jet.
  float bead = clamp(0.5 + 0.5 * sin(t * 18.0 - uTime * 7.0), 0.0, 1.0); bead *= bead; bead *= bead;
  float beads = 1.0 + uBurn * 1.1 * bead * left;
  float gain = vKind > 1.5 ? uBurn * 1.1 : mix(0.0, 0.5 + 0.6 * uPower, uOn) + uBurn * (vKind > 0.5 ? 0.5 : 0.35);
  gain *= flick * beads * (1.0 + 1.2 * uFlash);
  gl_FragColor = vec4(sound(hot * fade * body * gain), 1.0);
}`

export interface BrawlerFire {
  mesh: Mesh
  uniforms: Record<string, IUniform>
  triangles: number
  /** A frame: what the ship is doing, the seconds since the last, `still` for a person who asked for less motion. */
  update(state: FireState, dt: number, still: boolean): void
  dispose(): void
}

/** The fire for one Brawler, in the ship's own axes. */
export function buildBrawlerFire(lite = false, probe?: SoundProbe): BrawlerFire {
  const k = new Kit()
  const L = BRAWLER_FIRE_LENGTH, R = BRAWLER_ENGINE_R
  const cone = (len: number, r: number, c: V3, seed: number, n: number, seg: number): void => {
    k.add(sweep([[EX, EY, Z0], [EX, EY, Z0 + len]], (u) => r * 2 * (1 - 0.88 * u), (u) => r * 2 * (1 - 0.88 * u), 2, lite ? Math.max(2, Math.round(n / 3)) : n, lite ? 6 : seg), { c, rough: len, seed }, { mirror: true })
  }
  cone(L, R * 0.95, FIRE, 0, 10, 10)
  if (!lite) cone(L * 0.5, R * 0.5, [0.85, 0.7, 1.0], 1, 8, 8)
  cone(L * 1.2, R * 0.6, [0.5, 0.25, 1.0], 2, 10, 8)
  // The throat's own glow: a disc of light deep in each bell, which is what you see of the fire from straight behind.
  k.add(sweep([[EX, EY, EZ - 0.12], [EX, EY, EZ - 0.112]], R * 1.6, R * 1.4, 2, 1, 8), { c: FIRE, rough: 1, seed: 3 }, { mirror: true })
  // The core's vent between them: a short violet breath.
  k.add(sweep([[0, VY, VZ - 0.05], [0, VY, VZ + 1.2]], (u) => BRAWLER_VENT_R * 1.7 * (1 - 0.8 * u), (u) => BRAWLER_VENT_R * 1.3 * (1 - 0.8 * u), 2, lite ? 3 : 8, lite ? 6 : 10), { c: VIOLET, rough: 1.25, seed: 4 })
  const uniforms: Record<string, IUniform> = { uLen: { value: 0 }, uPower: { value: 0 }, uBurn: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uOn: { value: 0 } }
  const material = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms, defines: probeDefines(probe, {}), side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
  })
  const geometry = k.geometry()
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  let power = 0, burn = 0, on = 0, flash = 0, clock = 0, lastBurn = 0
  return {
    mesh, uniforms, triangles: k.triangles,
    update(state, dt, still) {
      const step = Math.min(0.1, Math.max(0, dt))
      const ease = (now: number, to: number, rate: number): number => now + (to - now) * (1 - Math.exp(-step * rate))
      const wantBurn = Math.min(1, Math.max(0, state.burn))
      power = ease(power, Math.min(1, Math.max(0, state.power)), 6)
      burn = ease(burn, wantBurn, 9)
      on = ease(on, state.on ? 1 : 0, 5)
      // The burner lighting: a flash that is gone in a third of a second.
      if (wantBurn > lastBurn + 0.02 && lastBurn < 0.5 && !still) flash = 1
      lastBurn = wantBurn
      flash = Math.max(0, flash - step * 3.2)
      if (!still) clock += step
      uniforms.uLen.value = fireLength({ on: true, power, burn }) * on
      uniforms.uPower.value = power; uniforms.uBurn.value = burn; uniforms.uOn.value = on
      uniforms.uTime.value = still ? 0 : clock
      uniforms.uFlash.value = flash * flash
    },
    dispose() { geometry.dispose(); material.dispose() },
  }
}
