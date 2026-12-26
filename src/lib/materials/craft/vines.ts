/**
 * vines.ts - where Mossweave's vines grow and what shape each has. Pure: the same numbers make the
 * world's vines (terrain/mossVines.ts, drawn by its shader) and the loose piece's (build.ts, real shapes, so the icon,
 * the piece in your hand and the prize all have them).
 *
 * Every vine has its own height and its own loop radius, from a sequence that never lands two neighbours near each
 * other (the owner: "all different heights and radii but roughly the same thickness"). The thickness is one number.
 */

/** A vine's thickness in blocks, the same for all. */
export const VINE_THICK = 0.021
/** How far each loop of a coil rises, in loop radii: under a loop's own height, so loops cross and read as loops. */
export const VINE_PITCH = 1.25

interface Growth { most: number; chance: number; loops: readonly [number, number]; tall: number }
/** A face of a sheet: how many (most, and the chance of each), how many loops a vine may make, and how tall. A thicket of short ones, thinned with distance by the shader (the owner's pick of the study's five). */
const SHEET: Growth = { most: 60, chance: 0.8, loops: [1.0, 3.0], tall: 0.6 }
/** One piece alone, the low six-sided pad (the owner: "the new model should have loopies on it"): its own tuft, the same on the icon and on the placed piece. */
const PAD: Growth = { most: 9, chance: 1, loops: [1.0, 2.6], tall: 1.05 }
/** Added to a face's direction where it is a lone pad's (build.ts vineFace). */
export const VINE_PAD = 8

const frac = (x: number): number => x - Math.floor(x)
/** A number from 0 to 1 from a whole number and a salt. */
function rnd(seed: number, salt: number): number {
  let h = Math.imul((seed + Math.imul(salt, 0x9e3779b1)) | 0, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const
/** The highest common factor of two whole numbers. */
const hcf = (a: number, b: number): number => (b === 0 ? a : hcf(b, a % b))
/**
 * How a face's vines are spread over it (the owner, on a wall of them: "the grid seems pretty obvious"): the whole face,
 * edge to edge, is cut into small squares, one vine anywhere within each, so roots stand right up to a block's edge and
 * a wall of faces is one even growth with nothing that comes round again every block. `side` squares a side; `step` is
 * the stride that visits the squares so any first few of them are spread over the whole face (the thinning's order).
 */
function spread(most: number): { side: number; step: number } {
  const side = Math.ceil(Math.sqrt(most)), all = side * side
  let step = Math.max(1, Math.round(all * 0.618))
  while (hcf(step, all) !== 1) step++
  return { side, step }
}

/** Floats a vine: its foot, its place in the thinning, the way it grows, the way it leans and coils, its shape (stem, loop radius, loops, where the coil begins), and its own chances (phase, hand, lean, shade), and which way its face looks (DIRS). */
export const VINE_FLOATS = 19

/**
 * The most faces of a sheet one chunk grows its full thicket on: a guard on memory (a face is up to sixty vines of
 * VINE_FLOATS numbers, held once on the page and once on the card). A chunk with more keeps every face and thins each
 * one's thicket by the same share, so the whole sheet is even and no part of it is bare.
 */
export const VINE_FACES_FULL = 1024

/** The vines of a list of Mossweave faces (build.ts vineFace: five numbers a face). */
export function vinesOf(faces: ArrayLike<number>): Float32Array {
  const out: number[] = []
  let sheet = 0
  for (let f = 0; f < faces.length; f += 5) if (faces[f + 3] < VINE_PAD && faces[f + 3] !== 3) sheet++
  // The share of each face's thicket that is grown: all of it, up to VINE_FACES_FULL faces.
  const share = Math.min(1, VINE_FACES_FULL / Math.max(1, sheet))
  for (let f = 0; f < faces.length; f += 5) {
    const x = faces[f], y = faces[f + 1], z = faces[f + 2], pad = faces[f + 3] >= VINE_PAD, dir = faces[f + 3] % VINE_PAD, seed = faces[f + 4]
    // Top and side faces only: nothing hangs under a block.
    if (dir === 3) continue
    const cfg = pad ? PAD : SHEET
    const n = DIRS[dir], top = dir === 2
    const t1 = n[0] !== 0 ? [0, 0, 1] : [1, 0, 0], t2 = n[1] !== 0 ? [0, 0, 1] : [0, 1, 0]
    const { side: G, step } = spread(cfg.most), first = Math.floor(rnd(seed, 20) * G * G), flip = Math.floor(rnd(seed, 21) * 8)
    // A thinned face keeps the first of its own order, which is spread over the whole face; the odd one is the face's own chance, so a sheet's count comes out even.
    const kept = pad ? cfg.most : cfg.most * share, whole = Math.floor(kept), most = whole + (rnd(seed, 30) < kept - whole ? 1 : 0)
    for (let i = 0; i < most; i++) {
      if (rnd(seed, 10 + i) > cfg.chance) continue
      const s = seed + 7919 * (i + 1)
      let a: number, b: number
      if (pad) {
        // Round the pad's crown: a ring of them and a few within, never past its six sides.
        const ang = (i * 2.39996 + rnd(seed, 22) * 6.2832), rad = 0.24 * Math.sqrt((i + 0.6) / cfg.most)
        a = Math.cos(ang) * rad; b = Math.sin(ang) * rad
      } else {
        // Its own small square of the face, and anywhere within it: the squares reach the face's edges, and each face
        // takes them in its own order and its own way round.
        const cell = (first + i * step) % (G * G)
        let ca = cell % G, cb = Math.floor(cell / G)
        if (flip & 1) ca = G - 1 - ca
        if (flip & 2) cb = G - 1 - cb
        if (flip & 4) [ca, cb] = [cb, ca]
        a = (ca + rnd(s, 2)) / G - 0.5; b = (cb + rnd(s, 3)) / G - 0.5
      }
      // Its place in the thinning: the first three always drawn, the rest let go one by one with distance. A pad keeps all of its own.
      const rank = pad || i < 3 ? 0 : (i - 3 + rnd(s, 13)) / (cfg.most - 3)
      const base = [x + t1[0] * a + t2[0] * b, y + t1[1] * a + t2[1] * b, z + t1[2] * a + t2[2] * b]
      // Heights and radii: each from a sequence that steps far between neighbours (and between a face's own vines), so no two side by side are alike.
      const qh = frac(x * 0.8191725 + y * 0.6710436 + z * 0.5497005 + dir * 0.37 + i * 0.618034 + 0.11)
      const qr = frac(x * 0.5497005 + y * 0.8191725 + z * 0.6710436 + dir * 0.53 + i * 0.4142136 + 0.31)
      const tall = cfg.tall * (0.16 + 0.62 * Math.pow(qh, 1.2))
      const R = Math.min(0.04 + 0.13 * qr, tall * 0.42)
      const room = (tall - 1.6 * R) / (VINE_PITCH * R)
      // A narrow coil may turn more times than a wide one.
      const L = Math.max(0.75, Math.min((cfg.loops[0] + (cfg.loops[1] - cfg.loops[0]) * rnd(s, 4)) * (1.5 - 0.7 * qr), room))
      const stem = Math.max(0.02, tall - R * (VINE_PITCH * L + 1.0))
      // The ribbon's lengths are shared out by how far each part runs: the stem winds, so it is longer than it is tall.
      const s0 = Math.max(0.22, (stem * 1.7) / (stem * 1.7 + 6.2832 * 0.75 * R * L))
      // The way it grows, and the way it leans and its loops lie. On a top face: up, leaning any way. On a side face: out and
      // up along the wall, a little to either hand, its loops turned any way round that.
      let grow: number[], d: number[]
      const t = rnd(s, 5) * 6.2832
      if (top) { grow = [0, 1, 0]; d = [Math.cos(t), 0, Math.sin(t)] } else {
        const h = t1[1] !== 0 ? t2 : t1, side = (rnd(s, 11) - 0.5) * 0.9, out2 = 0.4 + 0.35 * rnd(s, 12)
        grow = [n[0] * out2 + h[0] * side, 1, n[2] * out2 + h[2] * side]
        const gl = Math.hypot(grow[0], grow[1], grow[2]); grow = grow.map((q) => q / gl)
        // Two ways square to the way it grows; the loops' way is a turn between them.
        const e1 = [grow[1] * h[2] - grow[2] * h[1], grow[2] * h[0] - grow[0] * h[2], grow[0] * h[1] - grow[1] * h[0]], l1 = Math.hypot(e1[0], e1[1], e1[2]), a1 = e1.map((q) => q / l1)
        const a2 = [grow[1] * a1[2] - grow[2] * a1[1], grow[2] * a1[0] - grow[0] * a1[2], grow[0] * a1[1] - grow[1] * a1[0]]
        d = [0, 1, 2].map((q) => a1[q] * Math.cos(t) + a2[q] * Math.sin(t))
      }
      // A pad's tuft opens outward a little, like a spray.
      const lean = pad ? 0.1 + 0.35 * rnd(s, 6) : (rnd(s, 6) - 0.4) * (top ? 0.5 : 0.3)
      if (pad && top) { const o = Math.hypot(a, b) || 1; d = [a / o, 0, b / o] }
      out.push(base[0], base[1], base[2], rank, grow[0], grow[1], grow[2], d[0], d[1], d[2], stem, R, L, s0, rnd(s, 7), rnd(s, 8) < 0.5 ? -1 : 1, lean, rnd(s, 9), dir)
    }
  }
  return Float32Array.from(out)
}

/** A point of a vine at rest, `s` from 0 at its foot to 1 at its tip: the shader's own curve (terrain/mossVines.ts), with no sway. */
export function vinePoint(v: ArrayLike<number>, o: number, s: number): [number, number, number] {
  const Hs = v[o + 10], R = v[o + 11], L = v[o + 12], s0 = v[o + 13], ph = v[o + 14] * 6.2832, hand = v[o + 15], lean = v[o + 16], tint = v[o + 17]
  const u = Math.min(s / s0, 1), w = Math.max((s - s0) / (1 - s0), 0)
  const phi = 6.2832 * L * w, A = R * (1 - 0.52 * w)
  const y = Hs * u + VINE_PITCH * R * L * w + A * Math.sin(phi)
  let x = R - A * Math.cos(phi), z = hand * 0.5 * R * L * w * w
  const Ht = Hs + R * (VINE_PITCH * L + 1), q = Math.min(Math.max(y / Ht, 0), 1.2)
  x += lean * Ht * q * q
  const wind = 0.42 * R * Math.min(1, Hs / (4 * R)) * Math.sin(Math.PI * u) ** 2, psi = 6.2832 * Math.max(1, Math.floor(Hs / (5 * R) + tint)) * u + ph
  x += wind * (Math.cos(psi) - Math.cos(ph)); z += hand * wind * (Math.sin(psi) - Math.sin(ph))
  const N = [v[o + 4], v[o + 5], v[o + 6]], D = [v[o + 7], v[o + 8], v[o + 9]]
  const B = [N[1] * D[2] - N[2] * D[1], N[2] * D[0] - N[0] * D[2], N[0] * D[1] - N[1] * D[0]]
  return [v[o] + N[0] * y + D[0] * x + B[0] * z, v[o + 1] + N[1] * y + D[1] * x + B[1] * z, v[o + 2] + N[2] * y + D[2] * x + B[2] * z]
}
