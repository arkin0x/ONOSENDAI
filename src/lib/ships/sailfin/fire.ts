/**
 * fire.ts - the Sailfin's fire: a round jet from each engine, in the Glowcore's colour. Structured as the Skiff's
 * (skiff/fire.ts) and told the same three things, so a ship is plugged in the same way: nobody aboard, the throats
 * only smoulder; a pilot flame at rest; it grows with each throttle step; on the afterburner it goes long and white
 * with a deep blue tail and bright beads standing in it, and flashes as the burner lights.
 *
 * One mesh, one draw, built once at its longest; the shader shortens it. Added light that the world's bloom takes.
 * Every colour leaves through sound() (skiff/sound.ts): no bare power, normalize or division.
 */

import { AddEquation, CustomBlending, DoubleSide, Mesh, OneFactor, ShaderMaterial, type BufferGeometry, type IUniform } from 'three'
import { Kit, sweep, type V3 } from '../skiff/kit'
import { fireLength, type FireState } from '../skiff/fire'
import { SOUND, probeDefines, type SoundProbe } from '../skiff/sound'
import { SAILFIN_ENGINE, SAILFIN_ENGINE_R, SAILFIN_GLOW } from './model'

/** The longest the fire gets (the afterburner's), in the ship's units. */
export const SAILFIN_FIRE_LENGTH = 2.6
const [EX, EY, EZ] = SAILFIN_ENGINE
const Z0 = EZ - 0.2

const VERT = /* glsl */ `
attribute vec3 aCol; attribute vec4 aFx; attribute vec3 aUv;
uniform float uLen; uniform float uBurn; uniform float uTime; uniform float uFlash;
varying vec3 vC; varying float vT; varying float vKind; varying vec3 vN; varying vec3 vP; varying float vSide;
void main() {
  // (A mirrored part's seed is 31 on.) Kinds: 0 the jet, 1 its heart, 2 the afterburner's spike, 3 the throat's own glow.
  float seed = floor(aFx.w + 0.5);
  vSide = step(30.5, seed); vKind = mod(seed, 31.0);
  vT = clamp(aUv.y / max(aFx.y, 0.001), 0.0, 1.0);
  vec3 p = position;
  if (vKind < 2.5) {
    float len = vKind > 1.5 ? uBurn : uLen;
    // The length shivers, each engine on its own.
    len *= 1.0 + 0.07 * sin(uTime * 31.0 + vSide * 1.7) + 0.05 * sin(uTime * 47.3 + vSide * 4.1 + vKind);
    len *= 1.0 + 0.35 * uFlash;
    p.z = ${Z0.toFixed(4)} + (p.z - ${Z0.toFixed(4)}) * len;
    // Swells about its own engine as the burner lights, and breathes a little always.
    vec2 c = vec2(p.x < 0.0 ? ${(-EX).toFixed(4)} : ${EX.toFixed(4)}, ${EY.toFixed(4)});
    p.xy = c + (p.xy - c) * (1.0 + 0.6 * uFlash + 0.2 * uBurn + 0.06 * sin(uTime * 23.0 + vT * 9.0));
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
  if (vKind > 2.5) {
    // The throat: an ember with nobody aboard, bright with the throttle, white on the afterburner.
    float lit = min(1.35, mix(0.1, 0.4 + 0.65 * uPower, uOn) + 0.4 * uBurn) + 0.5 * uFlash;
    lit *= 1.0 + 0.06 * sin(uTime * 37.0 + vSide * 2.0);
    gl_FragColor = vec4(sound(mix(vC, vec3(0.8, 1.0, 1.0), clamp(0.25 + uBurn * 0.6, 0.0, 1.0)) * lit * 1.3), 1.0);
    return;
  }
  // Along the jet: white at the throat, the core's colour, then gone. Thickest seen through its middle.
  float body = pw(abs(dot(n, v)), 1.4);
  float fade = pw(left, 1.7) * smoothstep(0.0, 0.04, t);
  vec3 hot = mix(vec3(0.85, 1.0, 1.0), vC, smoothstep(0.0, 0.3 + 0.15 * uBurn, t));
  hot = mix(hot, vec3(0.12, 0.3, 1.0), uBurn * smoothstep(0.2, 0.85, t) * 0.7);
  float flick = 0.86 + 0.14 * sin(uTime * 53.0 + vSide * 1.9) * sin(uTime * 17.3);
  // On the afterburner, bright beads stand in the jet.
  float bead = clamp(0.5 + 0.5 * sin(t * 26.0 - uTime * 9.0), 0.0, 1.0); bead *= bead; bead *= bead;
  float beads = 1.0 + uBurn * 1.1 * bead * left;
  float gain = vKind > 1.5 ? uBurn * 1.1 : mix(0.0, 0.5 + 0.6 * uPower, uOn) + uBurn * (vKind > 0.5 ? 0.5 : 0.35);
  gain *= flick * beads * (1.0 + 1.2 * uFlash);
  gl_FragColor = vec4(sound(hot * fade * body * gain), 1.0);
}`

export interface SailfinFire {
  mesh: Mesh
  uniforms: Record<string, IUniform>
  triangles: number
  /** A frame: what the ship is doing, the seconds since the last, `still` for a person who asked for less motion. */
  update(state: FireState, dt: number, still: boolean): void
  dispose(): void
}

/** The light fire's shape, made once for every ship that burns it. */
let liteShape: { geometry: BufferGeometry; triangles: number } | null = null

function fireShape(lite: boolean): { geometry: BufferGeometry; triangles: number } {
  if (lite && liteShape) return liteShape
  const k = new Kit()
  const L = SAILFIN_FIRE_LENGTH, R = SAILFIN_ENGINE_R
  const cone = (len: number, r: number, c: V3, seed: number, n: number, seg: number): void => {
    k.add(sweep([[EX, EY, Z0], [EX, EY, Z0 + len]], (u) => r * 2 * (1 - 0.88 * u), (u) => r * 2 * (1 - 0.88 * u), 2, lite ? Math.max(2, Math.round(n / 3)) : n, lite ? 6 : seg), { c, rough: len, seed }, { mirror: true })
  }
  cone(L, R * 0.82, SAILFIN_GLOW, 0, 10, 10)
  if (!lite) cone(L * 0.55, R * 0.42, [0.6, 1.0, 1.0], 1, 8, 8)
  cone(L * 1.3, R * 0.5, [0.45, 0.7, 1.0], 2, 10, 8)
  // The throat's own glow: a disc of light deep in each bell, which is what you see of the fire from straight behind.
  k.add(sweep([[EX, EY, EZ - 0.27], [EX, EY, EZ - 0.262]], R * 1.3, R * 1.3, 2, 1, 8), { c: SAILFIN_GLOW, rough: 1, seed: 3 }, { mirror: true })
  const made = { geometry: k.geometry(), triangles: k.triangles }
  if (lite) liteShape = made
  return made
}

/** The fire for one Sailfin, in the ship's own axes. */
export function buildSailfinFire(lite = false, probe?: SoundProbe): SailfinFire {
  const { geometry, triangles } = fireShape(lite)
  const uniforms: Record<string, IUniform> = { uLen: { value: 0 }, uPower: { value: 0 }, uBurn: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uOn: { value: 0 } }
  const material = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms, defines: probeDefines(probe, {}), side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  let power = 0, burn = 0, on = 0, flash = 0, clock = 0, lastBurn = 0
  return {
    mesh, uniforms, triangles,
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
    dispose() { if (!lite) geometry.dispose(); material.dispose() },
  }
}
