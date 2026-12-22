/**
 * fire.ts - the Skiff's fire: a low wide sheet from each thruster's slot, as a tail light is wide. It lives: it grows
 * with the throttle, never holds still (its length shivers, lanes of brighter fire run along it), and on the afterburner
 * it goes long and white with a violet tail, bright beads standing in it, and a flash as the burner lights.
 *
 * One mesh, one draw, built once at its longest; the shader shortens it. Added light that the world's bloom takes.
 */

import { AddEquation, CustomBlending, DoubleSide, Mesh, OneFactor, ShaderMaterial, type BufferGeometry, type IUniform } from 'three'
import { Kit, sweep, type V3 } from './kit'
import { SLOT_A, SLOT_B } from './model'
import { SOUND, probeDefines, type SoundProbe } from './sound'

/** What the fire is told each frame. */
export interface FireState {
  /** Someone is at the controls: a pilot flame even stopped. Nobody: the slots only smoulder. */
  on: boolean
  /** The thrust asked for, 0 to 1 (the throttle's step as a share of the top speed). */
  power: number
  /** The afterburner, 0 to 1. */
  burn: number
}

/** The longest the fire gets (the afterburner's), in the ship's units, and where it starts. */
export const FIRE_LENGTH = 3.4
/** The fire's clock starts again after this long, in seconds: one flicker's skip. */
const CLOCK_ROUND = 600
const Z0 = (SLOT_A[2] + SLOT_B[2]) / 2 + 0.02

/**
 * How long the sheet is, as a share of its longest: a pilot flame at rest, a third on the top throttle step, all of it
 * on the afterburner. Never past 1, never below 0.
 */
export function fireLength(s: FireState): number {
  const power = Math.min(1, Math.max(0, s.power)), burn = Math.min(1, Math.max(0, s.burn))
  if (!s.on) return 0
  return Math.min(1, 0.05 + 0.32 * power + 0.63 * burn)
}

const VERT = /* glsl */ `
attribute vec3 aCol; attribute vec4 aFx; attribute vec3 aUv;
uniform float uLen; uniform float uBurn; uniform float uTime; uniform float uFlash;
varying vec3 vC; varying float vT; varying float vKind; varying float vRound; varying vec3 vN; varying vec3 vP; varying float vSide;
void main() {
  // (A mirrored part's seed is 31 on.) Kinds: 0 the sheet, 1 its heart, 2 the afterburner's jet, 3 the slot's own glow.
  float seed = floor(aFx.w + 0.5);
  vSide = step(30.5, seed); vKind = mod(seed, 31.0);
  vT = clamp(aUv.y / max(aFx.y, 0.001), 0.0, 1.0);
  vec3 p = position;
  if (vKind < 2.5) {
    float len = vKind > 1.5 ? uBurn : uLen;
    // The length shivers, each side on its own.
    len *= 1.0 + 0.07 * sin(uTime * 31.0 + vSide * 1.7) + 0.05 * sin(uTime * 47.3 + vSide * 4.1 + vKind);
    len *= 1.0 + 0.35 * uFlash;
    p.z = ${Z0.toFixed(4)} + (p.z - ${Z0.toFixed(4)}) * len;
    // Swells as the burner lights, and breathes a little always.
    p.y = 0.02 + (p.y - 0.02) * (1.0 + 0.9 * uFlash + 0.25 * uBurn + 0.08 * sin(uTime * 23.0 + vT * 9.0));
  }
  vec4 w = modelMatrix * vec4(p, 1.0);
  vN = mat3(modelMatrix) * normal; vP = w.xyz - cameraPosition; vC = aCol; vRound = aUv.x;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const FRAG = /* glsl */ `
uniform float uPower; uniform float uBurn; uniform float uTime; uniform float uFlash; uniform float uOn;
varying vec3 vC; varying float vT; varying float vKind; varying float vRound; varying vec3 vN; varying vec3 vP; varying float vSide;
${SOUND}
void main() {
  vec3 v = unit(-vP), n = unit(vN);
  // How far along the flame, held inside it: between two corners a chip may carry it a hair past the end.
  float t = clamp(vT, 0.0, 1.0), left = 1.0 - t;
  if (vKind > 2.5) {
    // The slot: an ember with nobody aboard, bright with the throttle, white on the afterburner.
    float lit = min(1.35, mix(0.12, 0.45 + 0.6 * uPower, uOn) + 0.35 * uBurn) + 0.5 * uFlash;
    lit *= 1.0 + 0.06 * sin(uTime * 37.0 + vSide * 2.0);
    gl_FragColor = vec4(sound(mix(vC, vec3(1.0, 0.85, 0.65), uBurn * 0.7) * lit * 1.3), 1.0);
    return;
  }
  // Along the flame: white at the slot, the ship's amber, then gone. Thickest seen through its middle.
  float body = pw(min(abs(dot(n, v)), 1.0), 1.4);
  // (left to the power of one and a half, by a root: a power of a number a hair under zero has no answer.)
  float fade = left * sqrt(left) * smoothstep(0.0, 0.04, t);
  vec3 hot = mix(vec3(1.0, 0.95, 0.85), vC, smoothstep(0.0, 0.35 + 0.12 * uBurn, t));
  hot = mix(hot, vec3(0.55, 0.3, 1.0), uBurn * smoothstep(0.15, 0.8, t) * 0.6);
  // Lanes of brighter fire run down it and wander, and the whole sheet flickers.
  float lanes = 0.5 + 0.5 * sin(vRound * 62.83 + sin(uTime * 3.1 + vSide) * 2.0) * sin(t * 14.0 - uTime * (16.0 + 14.0 * uBurn) + vSide * 3.0);
  float flick = 0.86 + 0.14 * sin(uTime * 53.0 + vSide * 1.9) * sin(uTime * 17.3);
  // On the afterburner, bright beads stand in the jet.
  float bead = clamp(0.5 + 0.5 * sin(t * 30.0 - uTime * 9.0), 0.0, 1.0); bead *= bead; bead *= bead;
  float beads = 1.0 + uBurn * 0.9 * bead * left;
  float gain = vKind > 1.5 ? uBurn * 1.1 : mix(0.0, 0.55 + 0.55 * uPower, uOn) + uBurn * (vKind > 0.5 ? 0.5 : 0.35);
  gain *= (0.72 + 0.28 * lanes) * flick * beads * (1.0 + 1.2 * uFlash);
  gl_FragColor = vec4(sound(hot * fade * body * gain), 1.0);
}`

export interface SkiffFire {
  mesh: Mesh
  uniforms: Record<string, IUniform>
  triangles: number
  /** A frame: what the ship is doing, the seconds since the last, `still` for a person who asked for less motion. */
  update(state: FireState, dt: number, still: boolean): void
  dispose(): void
}

/** The fire for one Skiff, in the ship's own axes. */
/** The light fire's shape, made once for every ship that burns it. */
let liteShape: { geometry: BufferGeometry; triangles: number } | null = null

export function buildFire(lite = false, probe?: SoundProbe): SkiffFire {
  const k = new Kit()
  const L = FIRE_LENGTH
  const mx = (SLOT_A[0] + SLOT_B[0]) / 2, mz = Z0
  const FIRE: V3 = [1.0, 0.36, 0.05]
  // One wide low sheet the whole width of the slot (the fins cut it into a tail light's cells), with a brighter heart,
  // and the afterburner's own tighter jet.
  const n = (full: number): number => (lite ? Math.max(3, Math.round(full / 3)) : full)
  k.add(sweep([[mx, 0.02, mz], [mx + 0.06, 0.02, mz + L]], (u) => 1.42 * (1 - 0.4 * u), (u) => 0.11 * (1 - 0.65 * u), 3.2, n(14), lite ? 6 : 14), { c: FIRE, rough: L, seed: 0 }, { mirror: true })
  if (!lite) k.add(sweep([[mx, 0.02, mz], [mx + 0.04, 0.02, mz + L * 0.6]], (u) => 1.1 * (1 - 0.5 * u), (u) => 0.05 * (1 - 0.6 * u), 3.2, 10, 12), { c: [1.0, 0.75, 0.4], rough: L * 0.6, seed: 1 }, { mirror: true })
  k.add(sweep([[mx, 0.02, mz], [mx + 0.08, 0.02, mz + L * 1.3]], (u) => 0.6 * (1 - 0.8 * u), (u) => 0.07 * (1 - 0.7 * u), 2.4, n(12), lite ? 6 : 10), { c: [0.75, 0.55, 1.0], rough: L * 1.3, seed: 2 }, { mirror: true })
  // The slot's own glow: a bar of light across the back of each housing, just proud of it, which is what you see of the
  // fire from straight behind, where the sheet is edge on.
  k.add(sweep([[SLOT_A[0] + 0.03, 0.02, SLOT_A[2] + 0.042], [SLOT_B[0] - 0.03, 0.02, SLOT_B[2] + 0.042]], 0.012, 0.1, 4, 2, 4), { c: FIRE, rough: 1, seed: 3 }, { mirror: true })
  const uniforms: Record<string, IUniform> = { uLen: { value: 0 }, uPower: { value: 0 }, uBurn: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uOn: { value: 0 } }
  const material = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms, defines: probeDefines(probe, {}), side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
  })
  const shape = lite && liteShape ? liteShape : { geometry: k.geometry(), triangles: k.triangles }
  if (lite) liteShape = shape
  const geometry = shape.geometry
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  let power = 0, burn = 0, on = 0, flash = 0, clock = 0, lastBurn = 0
  return {
    mesh, uniforms, triangles: shape.triangles,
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
      // The clock goes round, so that an hour in the seat does not wear down the sines that read it.
      if (!still) clock = (clock + step) % CLOCK_ROUND
      uniforms.uLen.value = fireLength({ on: true, power, burn }) * on
      uniforms.uPower.value = power; uniforms.uBurn.value = burn; uniforms.uOn.value = on
      uniforms.uTime.value = still ? 0 : clock
      uniforms.uFlash.value = flash * flash
    },
    dispose() { if (!lite) geometry.dispose(); material.dispose() },
  }
}
