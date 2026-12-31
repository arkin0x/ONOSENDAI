/**
 * blockBurst.ts - a block the gatling breaks loose bursts (owner, 2026-12-28: "we need a vfx for the blocks when getting
 * destroyed by the chain gun. they kinda just disappear and it doesnt feel right at all. can we blast it into smaller
 * random sized blocks at random angles and have them fly away and fade out? cleanup for memory issues is important").
 *
 * BURST_PIECES small cubes of mid grey (owner, 2026-12-29: "The chunks that spin out of the blocks ... are really
 * dark... make them more an average gray color so that it looks like it's plausibly part of any block that we hit";
 * BURST_GREY, each a little apart), each BURST_MIN to BURST_MAX of a block, thrown out from its middle
 * at random angles, spinning, slowing as they fly, shrinking and fading out over BURST_LIFE_S. Drawn by
 * scene/BlockBurstFx.tsx as ONE instanced mesh (buildBurstMesh): one shared cube and one material, made once.
 *
 * Memory: a fixed pool of BURST_CAP pieces in typed arrays, made once; a burst takes the oldest slots (a ring), so the
 * pool never grows and nothing is made per hit; dispose() frees the mesh's GPU side on unmount. Every number written is
 * checked finite, every fade held 0 to 1 (onosendai/BUILDER-RULES.md, black squares).
 */

import { BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, ShaderMaterial, Vector3 } from 'three'

/** Pieces a broken block bursts into, and the most alive at once (the oldest go first). */
export const BURST_PIECES = 12
export const BURST_CAP = 192
/** A piece's size, a share of a block. */
export const BURST_MIN = 0.1, BURST_MAX = 0.35
/** How long a piece lives, s: each between these. */
export const BURST_LIFE_S: readonly [number, number] = [0.8, 1.2]
/** How fast a piece leaves, cells a second, and how fast it slows (drag, a second). */
const SPEED: readonly [number, number] = [2.5, 6.5]
const DRAG = 2.2
/** How fast a piece turns, radians a second. */
const SPIN: readonly [number, number] = [3, 14]
/** The pieces' grey, sRGB 0 to 1: each drawn between these, a hair of tint apart per channel. */
export const BURST_GREY: readonly [number, number] = [0.5, 0.6]
/** sRGB to linear (the scene's colours are linear: burstColour). */
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))

/** The pieces: where each started, its velocity, spin axis and rate, size, birth (ms), life (s) and colour. */
export interface BurstPool {
  readonly cap: number
  readonly at: Float32Array
  readonly vel: Float32Array
  readonly axis: Float32Array
  readonly spin: Float32Array
  readonly size: Float32Array
  readonly born: Float64Array
  readonly life: Float32Array
  readonly rgb: Float32Array
  /** The slot the next piece takes: the oldest. */
  next: number
}

export function makeBurstPool(cap: number = BURST_CAP): BurstPool {
  const born = new Float64Array(cap).fill(-Infinity)
  return {
    cap, at: new Float32Array(cap * 3), vel: new Float32Array(cap * 3), axis: new Float32Array(cap * 3), spin: new Float32Array(cap),
    size: new Float32Array(cap), born, life: new Float32Array(cap).fill(1), rgb: new Float32Array(cap * 3), next: 0,
  }
}

/** The gatling's bursts (store/seatGun.ts writes, scene/BlockBurstFx.tsx draws). */
export const gunBursts = makeBurstPool()

const between = (r: readonly [number, number], u: number): number => r[0] + (r[1] - r[0]) * u

/**
 * A block whose middle is `centre` (the TERRAIN field's frame, cells) breaks at `now` (ms), its colour `rgb` (0 to 1,
 * linear): BURST_PIECES pieces into the oldest slots.
 */
export function burstBlock(pool: BurstPool, centre: readonly number[], rgb: readonly number[], now: number, random: () => number = Math.random): void {
  if (!centre.every(Number.isFinite) || !Number.isFinite(now)) return
  for (let n = 0; n < BURST_PIECES; n++) {
    const i = pool.next
    pool.next = (pool.next + 1) % pool.cap
    // A random way out (a point in the ball, pushed to its shell), a little up so they fan out of the hole.
    let x = 0, y = 0, z = 0, l = 0
    for (let k = 0; k < 8 && l < 1e-3; k++) { x = random() * 2 - 1; y = random() * 2 - 1 + 0.15; z = random() * 2 - 1; l = Math.hypot(x, y, z) }
    if (!(l > 1e-3)) { x = 0; y = 1; z = 0; l = 1 }
    const speed = between(SPEED, random())
    const size = between([BURST_MIN, BURST_MAX], random())
    // Mid grey whatever the block (it reads as part of any), each piece its own shade, a hair of tint apart.
    const grey = between(BURST_GREY, random())
    for (let a = 0; a < 3; a++) {
      // Start inside the block, a little toward the way it flies.
      pool.at[i * 3 + a] = centre[a] + ([x, y, z][a] / l) * (0.5 - size / 2) * random()
      pool.vel[i * 3 + a] = ([x, y, z][a] / l) * speed
      pool.rgb[i * 3 + a] = linear(Math.min(1, Math.max(0, grey + (random() - 0.5) * 0.03)))
    }
    void rgb
    let ax = random() * 2 - 1, ay = random() * 2 - 1, az = random() * 2 - 1
    const al = Math.hypot(ax, ay, az)
    if (al > 1e-3) { ax /= al; ay /= al; az /= al } else { ax = 0; ay = 1; az = 0 }
    pool.axis[i * 3] = ax; pool.axis[i * 3 + 1] = ay; pool.axis[i * 3 + 2] = az
    pool.spin[i] = between(SPIN, random())
    pool.size[i] = size
    pool.born[i] = now
    pool.life[i] = between(BURST_LIFE_S, random())
  }
}

/** Pieces alive at `now` (ms). */
export function liveBursts(pool: BurstPool, now: number): number {
  let n = 0
  for (let i = 0; i < pool.cap; i++) { const t = (now - pool.born[i]) / 1000; if (t >= 0 && t < pool.life[i]) n++ }
  return n
}

const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), sc = new Vector3(), ax = new Vector3()

/**
 * The pieces alive at `now` (ms), packed from the start: each one's matrix into `matrices` (16 a piece), its fade into
 * `fades` and colour into `colours`. Returns how many. Nothing is made.
 */
export function writeBursts(pool: BurstPool, now: number, matrices: Float32Array, fades: Float32Array, colours: Float32Array): number {
  let n = 0
  for (let i = 0; i < pool.cap; i++) {
    const t = (now - pool.born[i]) / 1000, life = pool.life[i]
    if (!(t >= 0 && t < life)) continue
    const k = t / life
    // Out along its way, slowing: (1 - e^-drag t) / drag.
    const out = (1 - Math.exp(-DRAG * t)) / DRAG
    p.set(pool.at[i * 3] + pool.vel[i * 3] * out, pool.at[i * 3 + 1] + pool.vel[i * 3 + 1] * out, pool.at[i * 3 + 2] + pool.vel[i * 3 + 2] * out)
    ax.set(pool.axis[i * 3], pool.axis[i * 3 + 1], pool.axis[i * 3 + 2])
    q.setFromAxisAngle(ax, pool.spin[i] * t)
    // Shrinking over its last two thirds, fading over its last half.
    const s = pool.size[i] * Math.min(1, Math.max(0, 1.5 * (1 - k)))
    sc.set(s, s, s)
    m.compose(p, q, sc)
    const e = m.elements
    let ok = true
    for (let j = 0; j < 16; j++) if (!Number.isFinite(e[j])) { ok = false; break }
    if (!ok) continue
    matrices.set(e, n * 16)
    fades[n] = Math.min(1, Math.max(0, 2 * (1 - k)))
    colours[n * 3] = pool.rgb[i * 3]; colours[n * 3 + 1] = pool.rgb[i * 3 + 1]; colours[n * 3 + 2] = pool.rgb[i * 3 + 2]
    n++
  }
  return n
}

const VERT = /* glsl */ `
attribute float aFade;
varying vec3 vColor; varying float vFade; varying vec3 vN;
void main() {
#ifdef USE_INSTANCING_COLOR
  vColor = instanceColor;
#else
  vColor = vec3(0.6);
#endif
  vFade = clamp(aFade, 0.0, 1.0);
  vec4 w = instanceMatrix * vec4(position, 1.0);
  vN = mat3(modelViewMatrix) * mat3(instanceMatrix) * normal;
  gl_Position = projectionMatrix * modelViewMatrix * w;
}`
const FRAG = /* glsl */ `
varying vec3 vColor; varying float vFade; varying vec3 vN;
void main() {
  float l = dot(vN, vN);
  vec3 n = l > 1e-12 ? vN * inversesqrt(l) : vec3(0.0, 0.0, 1.0);
  // A light from over the eye's shoulder, so each face reads apart, never down to black: grey, not dark.
  float lit = 0.75 + 0.35 * max(dot(n, vec3(0.35, 0.8, 0.5)), 0.0);
  float a = clamp(vFade, 0.0, 1.0);
  gl_FragColor = vec4(clamp(vColor * lit, vec3(0.0), vec3(1.0)), a);
}`

/** A block's colour (`#rrggbb`) as linear RGB, 0 to 1, into `out`. */
export function burstColour(hex: string, out: number[] = [0, 0, 0]): number[] {
  const c = new Color()
  try { c.set(hex).convertSRGBToLinear() } catch { c.setRGB(0.4, 0.4, 0.45) }
  out[0] = c.r; out[1] = c.g; out[2] = c.b
  return out
}

export interface BurstMesh {
  mesh: InstancedMesh
  /** A frame at `now` (ms): the pieces alive written in; false when none (the mesh hidden). */
  update(now: number): boolean
  dispose(): void
}

/** The one instanced mesh that draws `pool`: one cube, one material, BURST_CAP instances at most, made once. */
export function buildBurstMesh(pool: BurstPool = gunBursts, blend: Record<string, unknown> = {}): BurstMesh {
  const geo = new BoxGeometry(1, 1, 1)
  const fades = new Float32Array(pool.cap)
  const fadeAttr = new InstancedBufferAttribute(fades, 1)
  geo.setAttribute('aFade', fadeAttr)
  const mat = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, ...blend })
  const mesh = new InstancedMesh(geo, mat, pool.cap)
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(pool.cap * 3), 3)
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.visible = false
  mesh.name = 'gatling-block-burst'
  return {
    mesh,
    update(now) {
      const n = writeBursts(pool, now, mesh.instanceMatrix.array as Float32Array, fades, mesh.instanceColor!.array as Float32Array)
      mesh.count = n
      mesh.visible = n > 0
      if (n > 0) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; fadeAttr.needsUpdate = true }
      return n > 0
    },
    dispose() { geo.dispose(); mat.dispose(); mesh.dispose() },
  }
}

/** For tests: every piece gone. */
export function resetBurstsForTest(pool: BurstPool = gunBursts): void {
  pool.born.fill(-Infinity); pool.next = 0
}
