/**
 * sky.ts - the sky the Skiff's black metal mirrors: nebulas, the black sun's ring, bars of lattice light, one long
 * bright streak, and soft patches of glowing blocks below. Worked out here, once, into three small cube maps (a sharp
 * one, a soft one, a blur), so the metal costs three texture reads a pixel and no noise (skiff/metal.ts). Not the
 * scene's real sky: a stand-in with the same lights in the same places, which is what a dark mirror needs to read.
 */

import { CubeTexture, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat } from 'three'

// A lattice point's own number, 0 to 1, from whole-number mixing: many times quicker than a sine, and the bake asks millions.
const hash3 = (x: number, y: number, z: number): number => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const mix = (a: number, b: number, t: number): number => a + (b - a) * t
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
function vnoise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
  let fx = x - ix, fy = y - iy, fz = z - iz
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz)
  const a = hash3(ix, iy, iz), b = hash3(ix + 1, iy, iz), c = hash3(ix, iy + 1, iz), d = hash3(ix + 1, iy + 1, iz)
  const e = hash3(ix, iy, iz + 1), f = hash3(ix + 1, iy, iz + 1), g = hash3(ix, iy + 1, iz + 1), h = hash3(ix + 1, iy + 1, iz + 1)
  const lo = a + (b - a) * fx + (c + (d - c) * fx - a - (b - a) * fx) * fy
  const hi = e + (f - e) * fx + (g + (h - g) * fx - e - (f - e) * fx) * fy
  return lo + (hi - lo) * fz
}
const fbm = (x: number, y: number, z: number): number => vnoise(x, y, z) * 0.55 + vnoise(x * 2.1 + 3, y * 2.1 + 3, z * 2.1 + 3) * 0.3 + vnoise(x * 4.3 + 7, y * 4.3 + 7, z * 4.3 + 7) * 0.15
const norm = (x: number, y: number, z: number): [number, number, number] => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l] }

const NEB_A = norm(-0.62, 0.3, -0.72), NEB_B = norm(0.82, 0.12, -0.4), NEB_C = norm(0.15, 0.55, 0.82), NEB_D = norm(-0.5, -0.1, 0.86)
const SUN = norm(0.22, 0.26, -0.94), GLOW = norm(-0.5, 0.75, -0.45)
const SKY = 0.35, BARS = 1.5, CITY = 1

const lobe = (x: number, y: number, z: number, d: readonly number[], p: number): number => Math.pow(Math.max((x * d[0] + y * d[1] + z * d[2]) * 0.5 + 0.5, 0), p)

/** What is seen in the unit direction (x, y, z), written to out[at..at+2]; `r` is how blurred, 0 a mirror to 1 a soft glow. */
export function skyAt(x: number, y: number, z: number, r: number, out: Float32Array | number[], at = 0): void {
  const up = y * 0.5 + 0.5
  let cr = mix(0.003, 0.008, up), cg = mix(0.004, 0.013, up), cb = mix(0.009, 0.028, up)
  const n = mix(smooth(0.3, 0.78, fbm(x * 2.6, y * 2.6, z * 2.6)), 0.4, r)
  const n2 = mix(smooth(0.25, 0.8, fbm(x * 5 + 11, y * 5 + 11, z * 5 + 11)), 0.5, Math.min(1, r * 2))
  const k = mix(1, 0.36, r)
  let a = SKY * lobe(x, y, z, NEB_A, 22 * k) * (0.08 + 1.5 * n * n2); cr += 0.5 * a; cg += 0.13 * a; cb += 0.78 * a
  a = SKY * lobe(x, y, z, NEB_B, 30 * k) * (0.08 + 1.3 * n); cr += 0.05 * a; cg += 0.42 * a; cb += 0.5 * a
  a = SKY * lobe(x, y, z, NEB_C, 30 * k) * (0.08 + 1.3 * n * n2); cr += 0.75 * a; cg += 0.22 * a; cb += 0.3 * a
  a = SKY * lobe(x, y, z, NEB_D, 24 * k) * (0.06 + 1.0 * n); cr += 0.12 * a; cg += 0.2 * a; cb += 0.7 * a
  // The black sun: a dark disc in a bright ring.
  const ang = Math.acos(Math.min(1, Math.max(-1, x * SUN[0] + y * SUN[1] + z * SUN[2]))), w = mix(0.006, 0.1, r)
  const disc = mix(smooth(0.075, 0.1, ang), 1, Math.min(1, r * 3))
  cr *= disc; cg *= disc; cb *= disc
  a = Math.exp(-Math.pow((ang - 0.112) / w, 2)) * mix(2.2, 0.5, r) + 0.04 * Math.exp(-ang * ang / 0.03)
  cr += 0.78 * a; cg += 0.5 * a; cb += a
  // Bars of lattice light: one high and cool, one low and far.
  const bw = mix(0.03, 0.22, r)
  a = BARS * Math.exp(-Math.pow((y - 0.5 - 0.3 * x) / bw, 2)) * smooth(0.75, -0.2, z) * mix(1.3, 0.4, r); cr += 0.5 * a; cg += 0.72 * a; cb += a
  a = BARS * Math.exp(-Math.pow((y - 0.1 + 0.35 * z) / bw, 2)) * smooth(-0.2, 0.7, x) * mix(0.6, 0.2, r); cr += 0.55 * a; cg += 0.6 * a; cb += 0.9 * a
  // A broad soft glow high on the near side: the light of the lattice at large, what a dark hull is read by.
  a = BARS * lobe(x, y, z, GLOW, mix(10, 3, r)) * mix(0.55, 0.4, r); cr += 0.42 * a; cg += 0.5 * a; cb += 0.62 * a
  // One long bright streak low on the far side: what runs along the hull as the ship turns.
  a = BARS * Math.exp(-Math.pow((y - 0.3 - 0.2 * (x - 0.6)) / mix(0.045, 0.22, r), 2)) * smooth(0, 0.5, z) * smooth(-0.4, 0.3, x) * mix(2.6, 0.5, r); cr += 0.85 * a; cg += 0.92 * a; cb += a
  // Glowing blocks below: soft patches of colour, not single blocks (a block is smaller than a pixel in a curved mirror).
  if (y < -0.02) {
    const px = (x / -y) * 1.1, pz = (z / -y) * 1.1
    const fade = Math.exp(-Math.hypot(px, pz) * 0.16) * smooth(-0.02, -0.2, y)
    const which = vnoise(px * 0.45, pz * 0.45, 3)
    const pal = which > 0.62 ? [1, 0.2, 0.9] : which > 0.42 ? [0.1, 0.85, 1] : [1, 0.58, 0.12]
    const lit = smooth(mix(0.58, 0.3, r), mix(0.8, 0.9, r), vnoise(px * 1.1 + 9, pz * 1.1 + 9, 1)) * mix(0.9, 0.3, r)
    cr += CITY * (pal[0] * lit + 0.01) * fade; cg += CITY * (pal[1] * lit + 0.014) * fade; cb += CITY * (pal[2] * lit + 0.02) * fade
  }
  out[at] = cr; out[at + 1] = cg; out[at + 2] = cb
}

/** The direction through a cube map's face at (s, t), each -1 to 1, as WebGL lays its faces out (+X, -X, +Y, -Y, +Z, -Z). */
export function cubeDirection(face: number, s: number, t: number): [number, number, number] {
  switch (face) {
    case 0: return norm(1, -t, -s)
    case 1: return norm(-1, -t, s)
    case 2: return norm(s, 1, t)
    case 3: return norm(s, -1, -t)
    case 4: return norm(s, -t, 1)
    default: return norm(-s, -t, -1)
  }
}

/** One blur of the sky as six square faces of half floats, `size` a side, stopping after each row of a face. */
function* bakeRows(size: number, blur: number): Generator<void, Uint16Array<ArrayBuffer>[]> {
  const faces: Uint16Array<ArrayBuffer>[] = [], c = [0, 0, 0]
  const one = DataUtils.toHalfFloat(1)
  for (let f = 0; f < 6; f++) {
    const data = new Uint16Array(size * size * 4)
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const d = cubeDirection(f, ((i + 0.5) / size) * 2 - 1, ((j + 0.5) / size) * 2 - 1)
        skyAt(d[0], d[1], d[2], blur, c)
        const o = (j * size + i) * 4
        data[o] = DataUtils.toHalfFloat(c[0]); data[o + 1] = DataUtils.toHalfFloat(c[1]); data[o + 2] = DataUtils.toHalfFloat(c[2]); data[o + 3] = one
      }
      yield
    }
    faces.push(data)
  }
  return faces
}

/** One blur of the sky, all at once. */
export function bakeSkyFaces(size: number, blur: number): Uint16Array<ArrayBuffer>[] {
  const rows = bakeRows(size, blur)
  for (;;) { const r = rows.next(); if (r.done) return r.value }
}

/** The three blurs: [side of a face, how blurred]. The metal mixes between them by its roughness (skiff/metal.ts). */
export const SKY_LEVELS: ReadonlyArray<readonly [size: number, blur: number]> = [[128, 0.05], [32, 0.3], [8, 1]]

/** What the three maps hold, in bytes: six faces each, eight bytes a texel. */
export const SKY_BYTES = SKY_LEVELS.reduce((sum, [size]) => sum + size * size * 6 * 8, 0)

function cubeOf(size: number, baked: Uint16Array<ArrayBuffer>[]): CubeTexture {
  const faces = baked.map((data) => new DataTexture(data, size, size, RGBAFormat, HalfFloatType))
  const cube = new CubeTexture(faces as unknown as HTMLImageElement[])
  cube.format = RGBAFormat; cube.type = HalfFloatType
  cube.minFilter = LinearFilter; cube.magFilter = LinearFilter; cube.generateMipmaps = false
  cube.needsUpdate = true
  return cube
}

/** The three blurs' faces, in SKY_LEVELS' order. */
export type SkyFaces = Uint16Array<ArrayBuffer>[][]
/** Once worked out they are kept, though the maps come and go: under a megabyte, against a third of a second on a phone. */
let known: SkyFaces | null = null
export const skyKnown = (): boolean => known !== null
/** The faces, worked out elsewhere (lib/ships/ready.ts). */
export function giveSky(faces: SkyFaces): void { known ??= faces }
export const bakeSkyLevels = (): SkyFaces => SKY_LEVELS.map(([size, blur]) => bakeSkyFaces(size, blur))

let held: { maps: CubeTexture[]; users: number } | null = null

/** All three maps, a row at a time. */
function* bakeAll(): Generator<void, CubeTexture[]> {
  const faces: SkyFaces = []
  if (!known) for (const [size, blur] of SKY_LEVELS) faces.push(yield* bakeRows(size, blur))
  known ??= faces
  return known.map((f, i) => cubeOf(SKY_LEVELS[i][0], f))
}
let baking: Generator<void, CubeTexture[]> | null = null

/** Go on with the maps for this long (ms), begun or taken up where they were left. True once they are there. */
function bakeFor(ms: number): boolean {
  if (held) return true
  baking ??= bakeAll()
  const end = performance.now() + ms
  do {
    const r = baking.next()
    if (r.done) { held = { maps: r.value, users: 0 }; baking = null; return true }
  } while (performance.now() < end)
  return false
}

/** The sky's three maps, made on first use and shared by every Skiff drawn; give them back with releaseSky. */
export function acquireSky(): CubeTexture[] {
  bakeFor(Infinity)
  held!.users++
  return held!.maps
}

/** How long the maps are worked on at a time (ms), and the rest between. */
export const BAKE_SLICE_MS = 3
const BAKE_REST_MS = 30

/** The same maps, worked out a little at a time so no frame waits for them. `ready` is told once, and holds them as acquireSky does. */
export function bakeSky(ready: (maps: CubeTexture[]) => void): void {
  if (bakeFor(BAKE_SLICE_MS)) ready(acquireSky())
  else setTimeout(() => bakeSky(ready), BAKE_REST_MS)
}

/** Done with the maps: freed when nobody holds them. */
export function releaseSky(): void {
  if (!held) return
  if (--held.users > 0) return
  for (const m of held.maps) m.dispose()
  held = null
}
