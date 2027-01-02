/**
 * wellGrid.ts - the cube-sphere grid on a gravity well's curved surface (WELL-BUILDING-SHEET.md rules 1, 2 and 7; the
 * owner's ruling of 2026-12-29: "let's go for the curved surface design only"). Pure maths, nothing drawn, nothing sent.
 *
 * | Part | Rule |
 * |---|---|
 * | the well frame | the core's centre is the origin; the axes are the world's own (cyberspace x, y, z), never turning with an orbit; units are gibsons |
 * | faces | six, fixed to the world's axes: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z. Each has its outward normal n, its across axis s and its down axis t, the GL cube map's (FACE_BASIS): (s, n, t) is right handed |
 * | which face | the axis of the largest of abs(x), abs(y), abs(z), ties to x before y before z; its sign picks + or - (0 counts as +) |
 * | cells per face edge | N = 2r for a core radius r below 16 (SMALL_RADIUS), else 32 x max(1, round(3r / 64)), halves rounded up; r a power of two from 1 to 256 (DECK-0014 §3.2) |
 * | equiangular | across: alpha = atan(p.s / p.n), cell i = floor((alpha / (pi / 2) + 1/2) N), held to 0..N-1; down likewise with t, cell j |
 * | height | a cell's height h is the ground cell's width, r x (pi / 2) / N; layer k spans radius r + k h to r + (k + 1) h; k < 0 is the core, never dug |
 * | cap | max(8, floor(r / 4)) layers; a shell is 32 layers; v1 builds one shell (layers = min(cap, 2r, 32)) |
 * | chunks | a face is (N / 32) by (N / 32) columns of 32 by 32 cells, or one chunk when N < 32 (its columns at or past N always empty); inside a chunk x is across (i mod 32), z is down (j mod 32), y is outward (k mod 32) |
 *
 * Every cell is bounded by 4 planes through the core's centre and 2 spheres, so a ray is walked exactly from one to the
 * next (rayWalk), and a seam between faces is crossed by the neighbour table (neighbour): along every cube edge both
 * faces cut the edge into the same N equal angles, so a cell meets exactly one cell across it.
 */

export type Vec3 = readonly [number, number, number]

/** A cell: face, across, down, layer (k = -1 is the core under it). */
export interface Cell { f: number; i: number; j: number; k: number }

/** The least core radius a grid is laid on, gibsons: below it a chunk column per face makes cells under 0.4 gibsons. */
/** Below this core radius N = 2r: every well size has a grid (DECK-0014 §3.2). */
export const SMALL_RADIUS = 16
/** Layers in a shell, and cells along a chunk's side. */
export const SHELL = 32
export const CHUNK = 32
/** The least cap, layers. */
export const MIN_CAP = 8

/** Each face's outward normal n, across axis s and down axis t (the GL cube map's), in the order +x, -x, +y, -y, +z, -z. */
export const FACE_BASIS: ReadonlyArray<{ n: Vec3; s: Vec3; t: Vec3 }> = [
  { n: [1, 0, 0], s: [0, 0, -1], t: [0, -1, 0] },
  { n: [-1, 0, 0], s: [0, 0, 1], t: [0, -1, 0] },
  { n: [0, 1, 0], s: [1, 0, 0], t: [0, 0, 1] },
  { n: [0, -1, 0], s: [1, 0, 0], t: [0, 0, -1] },
  { n: [0, 0, 1], s: [1, 0, 0], t: [0, -1, 0] },
  { n: [0, 0, -1], s: [-1, 0, 0], t: [0, -1, 0] },
]
export const FACE_NAMES = ['+x', '-x', '+y', '-y', '+z', '-z'] as const

const QUARTER = Math.PI / 2
const dot = (a: Vec3, x: number, y: number, z: number): number => a[0] * x + a[1] * y + a[2] * z

/** Cells per face edge for a core radius r (gibsons): 2r below SMALL_RADIUS, 0 when r is not a core radius. */
export function cellsPerFace(r: number): number {
  if (!(Number.isInteger(r) && r >= 1 && r <= 256 && (r & (r - 1)) === 0)) return 0
  if (r < SMALL_RADIUS) return 2 * r
  // round(3r / 64) with halves up, as floor((3r + 32) / 64).
  return CHUNK * Math.max(1, Math.floor((3 * r + 32) / 64))
}

/** The height cap, layers: max(8, floor(r / 4)). */
export function heightCap(r: number): number {
  return Math.max(MIN_CAP, Math.floor(r / 4))
}

/** One well's grid. */
export interface WellGrid {
  /** The core's radius, gibsons. */
  r: number
  /** Cells per face edge. */
  N: number
  /** A cell's angle, radians: (pi / 2) / N. */
  delta: number
  /** A cell's height, gibsons, the ground cell's width: r x delta. */
  h: number
  /** The cap, layers, and the layers built (one shell in v1). */
  cap: number
  layers: number
  /** The top of the layers built, gibsons from the centre. */
  top: number
  /** Chunk columns along a face edge. */
  columns: number
}

/**
 * The grid for a core of radius r with `shells` shells built (v1: 1), or null when r is not a core radius. layers =
 * min(cap, 2r, 32 x shells): the 2r keeps a small well's top cells at most about 2.57 times as wide as its ground cells.
 */
export function gridOf(r: number, shells = 1): WellGrid | null {
  const N = cellsPerFace(r)
  if (N === 0) return null
  const delta = QUARTER / N
  const h = r * delta
  const cap = heightCap(r)
  const layers = Math.min(cap, 2 * r, SHELL * shells)
  return { r, N, delta, h, cap, layers, top: r + layers * h, columns: Math.ceil(N / CHUNK) }
}

/** The face a direction lies in: the axis of the largest component, ties x before y before z, + for 0. */
export function faceOf(x: number, y: number, z: number): number {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
  if (ax >= ay && ax >= az) return x >= 0 ? 0 : 1
  if (ay >= az) return y >= 0 ? 2 : 3
  return z >= 0 ? 4 : 5
}

/** The cell index (0..N-1) of an angle (radians, -pi/4..pi/4). */
export function indexOfAngle(g: Pick<WellGrid, 'N'>, angle: number): number {
  const i = Math.floor((angle / QUARTER + 0.5) * g.N)
  return i < 0 ? 0 : i >= g.N ? g.N - 1 : i
}

/** The angle (radians) of a continuous cell coordinate u (0..N: u = i + 0.5 is the middle of cell i). */
export const angleOf = (g: Pick<WellGrid, 'N'>, u: number): number => (u / g.N - 0.5) * QUARTER

/** The cell holding the point (x, y, z) in the well frame, into `out`; k may be negative (the core) or past the layers. */
export function cellOf(g: WellGrid, x: number, y: number, z: number, out: Cell = { f: 0, i: 0, j: 0, k: 0 }): Cell {
  const f = faceOf(x, y, z)
  const B = FACE_BASIS[f]
  const m = dot(B.n, x, y, z)
  const rho = Math.sqrt(x * x + y * y + z * z)
  out.f = f
  if (m > 0) {
    out.i = indexOfAngle(g, Math.atan(dot(B.s, x, y, z) / m))
    out.j = indexOfAngle(g, Math.atan(dot(B.t, x, y, z) / m))
  } else { out.i = g.N >> 1; out.j = g.N >> 1 }
  out.k = Math.floor((rho - g.r) / g.h)
  return out
}

/** The unit direction of face f at continuous cell coordinates (u across, v down), into `out`. */
export function directionAt(g: Pick<WellGrid, 'N'>, f: number, u: number, v: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const B = FACE_BASIS[f]
  const a = Math.tan(angleOf(g, u))
  const b = Math.tan(angleOf(g, v))
  const x = B.n[0] + a * B.s[0] + b * B.t[0]
  const y = B.n[1] + a * B.s[1] + b * B.t[1]
  const z = B.n[2] + a * B.s[2] + b * B.t[2]
  const l = Math.sqrt(x * x + y * y + z * z)
  out[0] = x / l; out[1] = y / l; out[2] = z / l
  return out
}

/**
 * The point of face f at continuous cell coordinates (u across, v down, w outward: w = k + 0.5 is the middle of layer
 * k), into `out`, gibsons in the well frame. A cell's 8 corners are the whole numbers round it.
 */
export function pointAt(g: WellGrid, f: number, u: number, v: number, w: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  directionAt(g, f, u, v, out)
  const rho = g.r + w * g.h
  out[0] *= rho; out[1] *= rho; out[2] *= rho
  return out
}

/** A cell's middle, gibsons in the well frame. */
export function cellCentre(g: WellGrid, c: Cell, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  return pointAt(g, c.f, c.i + 0.5, c.j + 0.5, c.k + 0.5, out)
}

/** The face whose normal is the unit axis vector (ax, ay, az). */
function faceOfAxis(ax: number, ay: number, az: number): number {
  return ax > 0.5 ? 0 : ax < -0.5 ? 1 : ay > 0.5 ? 2 : ay < -0.5 ? 3 : az > 0.5 ? 4 : 5
}

/**
 * The cell beside (f, i, j) one step across (di) or down (dj), one of them 0, into `out` (k is kept). Across a face's
 * edge it is the cell of the next face that meets the same stretch of the edge: the edge's point level with the cell's
 * middle, taken in the next face's own coordinates, where it lies on that face's border.
 */
export function neighbour(g: WellGrid, c: Cell, di: number, dj: number, out: Cell = { f: 0, i: 0, j: 0, k: 0 }): Cell {
  const N = g.N
  const ni = c.i + di, nj = c.j + dj
  out.k = c.k
  if (ni >= 0 && ni < N && nj >= 0 && nj < N) { out.f = c.f; out.i = ni; out.j = nj; return out }
  if (di !== 0 && dj !== 0) throw new Error('neighbour: one step across or down, not both')
  const B = FACE_BASIS[c.f]
  // The edge's point: a = +-1 (or b = +-1), the other at the cell's middle.
  let a = Math.tan(angleOf(g, c.i + 0.5)), b = Math.tan(angleOf(g, c.j + 0.5))
  let ax: number, ay: number, az: number
  if (ni >= N) { a = 1; ax = B.s[0]; ay = B.s[1]; az = B.s[2] }
  else if (ni < 0) { a = -1; ax = -B.s[0]; ay = -B.s[1]; az = -B.s[2] }
  else if (nj >= N) { b = 1; ax = B.t[0]; ay = B.t[1]; az = B.t[2] }
  else { b = -1; ax = -B.t[0]; ay = -B.t[1]; az = -B.t[2] }
  const x = B.n[0] + a * B.s[0] + b * B.t[0]
  const y = B.n[1] + a * B.s[1] + b * B.t[1]
  const z = B.n[2] + a * B.s[2] + b * B.t[2]
  const f2 = faceOfAxis(ax, ay, az)
  const C = FACE_BASIS[f2]
  const m = dot(C.n, x, y, z)
  out.f = f2
  out.i = indexOfAngle(g, Math.atan(dot(C.s, x, y, z) / m))
  out.j = indexOfAngle(g, Math.atan(dot(C.t, x, y, z) / m))
  return out
}

/** The 4 cells beside a cell on its layer, in the order +i, -i, +j, -j. */
export function neighbours(g: WellGrid, c: Cell): Cell[] {
  return [neighbour(g, c, 1, 0), neighbour(g, c, -1, 0), neighbour(g, c, 0, 1), neighbour(g, c, 0, -1)]
}

/** Whether two cells are the same. */
export const sameCell = (a: Cell, b: Cell): boolean => a.f === b.f && a.i === b.i && a.j === b.j && a.k === b.k

/**
 * A cell as one number, for keys: ((f N + i) N + j) x layers + k. Only for cells of the layers built (0 <= k < layers).
 */
export const packCell = (g: WellGrid, c: Cell): number => ((c.f * g.N + c.i) * g.N + c.j) * g.layers + c.k
export function unpackCell(g: WellGrid, n: number, out: Cell = { f: 0, i: 0, j: 0, k: 0 }): Cell {
  out.k = n % g.layers; n = (n - out.k) / g.layers
  out.j = n % g.N; n = (n - out.j) / g.N
  out.i = n % g.N; out.f = (n - out.i) / g.N
  return out
}
/** Whether a cell is one the layers built hold. */
export const inLayers = (g: WellGrid, c: Cell): boolean => c.k >= 0 && c.k < g.layers

/** A cell's chunk: face, column across, column down, shell; and its place inside the chunk, x across, y outward, z down. */
export interface ChunkPlace { f: number; ci: number; cj: number; shell: number; x: number; y: number; z: number }
export function chunkOf(c: Cell, out: ChunkPlace = { f: 0, ci: 0, cj: 0, shell: 0, x: 0, y: 0, z: 0 }): ChunkPlace {
  out.f = c.f
  out.ci = Math.floor(c.i / CHUNK); out.cj = Math.floor(c.j / CHUNK); out.shell = Math.floor(c.k / SHELL)
  out.x = c.i - out.ci * CHUNK; out.z = c.j - out.cj * CHUNK; out.y = c.k - out.shell * SHELL
  return out
}

// ---------------------------------------------------------------------------
// THE RAY WALK (rule 7): every cell is bounded by 4 planes through the centre and 2 spheres, so the next crossing is
// the nearest of 6.

/** The unit normal of the plane at angle `angle` on face f, across (s) or down (t): p . m > 0 past the angle. */
function planeNormal(f: number, along: 's' | 't', angle: number, out: [number, number, number]): [number, number, number] {
  const B = FACE_BASIS[f]
  const a = along === 's' ? B.s : B.t
  const c = Math.cos(angle), s = Math.sin(angle)
  out[0] = a[0] * c - B.n[0] * s
  out[1] = a[1] * c - B.n[1] * s
  out[2] = a[2] * c - B.n[2] * s
  return out
}

/** What the walk met: the cell, the cell it came from (null: it started there, or came in from outside the layers), how far, and the face crossed. */
export interface RayHit {
  cell: Cell
  /** The cell the ray was in before (the cell a block placed on this face fills), or null. */
  prev: Cell | null
  /** Gibsons along the (unit) ray. */
  t: number
  /** The hit cell's face the ray came in through, its outward unit normal (toward the ray's origin side). */
  normal: [number, number, number]
  /** Which kind of face: a side plane, the cell's top (its outer sphere), its bottom, or none (it started inside). */
  through: 'side' | 'top' | 'bottom' | 'start'
  /** The core under the layers: never dug, but a block goes on it. */
  core: boolean
}

/** Solid cells (layers 0 and up only: the core is asked of nobody). */
export type Solid = (f: number, i: number, j: number, k: number) => boolean

const P = [0, 0, 0] as [number, number, number]
const M = [0, 0, 0] as [number, number, number]

/** Where a ray from (o + s d) meets the sphere of radius R: the near root (`near`) or the far one, gibsons from s, or NaN. */
function sphereAt(px: number, py: number, pz: number, d: Vec3, R: number, near: boolean): number {
  const b = px * d[0] + py * d[1] + pz * d[2]
  const c = px * px + py * py + pz * pz - R * R
  const disc = b * b - c
  if (disc < 0) return NaN
  const q = Math.sqrt(disc)
  return near ? -b - q : -b + q
}

/**
 * The first solid cell (or the core) along the ray from `o` along the unit direction `d`, within `maxT` gibsons, or null:
 * walked exactly, crossing by crossing. With `core` false, the core stops nothing (the walker's sweep: the core holds
 * the walker on its own). A ray starting inside a solid cell meets it at once (`through` 'start').
 */
export function rayWalk(g: WellGrid, o: Vec3, d: Vec3, maxT: number, solid: Solid, core = true): RayHit | null {
  let t = 0
  const rho0 = Math.hypot(o[0], o[1], o[2])
  let cur: Cell
  let prev: Cell | null = null
  let through: RayHit['through'] = 'start'
  const normal: [number, number, number] = [0, 0, 0]
  if (rho0 < g.r) {
    // Inside the core: a ray from in there meets nothing it can build on.
    return null
  }
  if (rho0 >= g.top) {
    // From outside the layers: in through the top sphere, or not at all.
    const s = sphereAt(o[0], o[1], o[2], d, g.top, true)
    if (!(s >= 0) || s > maxT) return null
    t = s
    P[0] = o[0] + d[0] * t; P[1] = o[1] + d[1] * t; P[2] = o[2] + d[2] * t
    cur = cellOf(g, P[0], P[1], P[2])
    cur.k = g.layers - 1
    through = 'top'
    const l = g.top
    normal[0] = P[0] / l; normal[1] = P[1] / l; normal[2] = P[2] / l
  } else {
    cur = cellOf(g, o[0], o[1], o[2])
    if (cur.k < 0) cur.k = 0
    if (cur.k >= g.layers) cur.k = g.layers - 1
  }
  // Enough crossings for any ray in reach: a few per cell.
  for (let n = 0; n < 4096; n++) {
    if (solid(cur.f, cur.i, cur.j, cur.k)) return { cell: cur, prev, t, normal: through === 'start' ? [0, 0, 0] : normal, through, core: false }
    const px = o[0] + d[0] * t, py = o[1] + d[1] * t, pz = o[2] + d[2] * t
    let best = Infinity
    let how = -1
    // The 4 side planes: leaving below an angle (p . m falls under 0) or past the next one.
    const planes = [
      [cur.i, 's', -1, 0], [cur.i + 1, 's', 1, 0], [cur.j, 't', 0, -1], [cur.j + 1, 't', 0, 1],
    ] as const
    for (let q = 0; q < 4; q++) {
      const [u, along, di, dj] = planes[q]
      planeNormal(cur.f, along, angleOf(g, u), M)
      const dm = d[0] * M[0] + d[1] * M[1] + d[2] * M[2]
      const pm = px * M[0] + py * M[1] + pz * M[2]
      const low = di < 0 || dj < 0
      // Toward the plane: on the low side the walk is past it (pm >= 0) and moving down (dm < 0); on the high side the other way.
      if (low ? dm >= 0 : dm <= 0) continue
      let s = -pm / dm
      if (s < 0) s = 0
      if (s < best) { best = s; how = q }
    }
    // The spheres: down through the cell's bottom, out through its top.
    const rIn = g.r + cur.k * g.h
    const rOut = rIn + g.h
    const sIn = sphereAt(px, py, pz, d, rIn, true)
    if (sIn >= 0 && sIn < best) { best = sIn; how = 4 }
    const sOut = sphereAt(px, py, pz, d, rOut, false)
    if (sOut >= 0 && sOut < best) { best = sOut; how = 5 }
    if (how < 0 || t + best > maxT) return null
    t += best
    P[0] = o[0] + d[0] * t; P[1] = o[1] + d[1] * t; P[2] = o[2] + d[2] * t
    const was: Cell = { ...cur }
    if (how === 4) {
      // Down onto the layer under, or the core.
      const l = Math.hypot(P[0], P[1], P[2])
      normal[0] = P[0] / l; normal[1] = P[1] / l; normal[2] = P[2] / l
      through = 'top'
      if (cur.k === 0) {
        if (core) return { cell: { ...cur, k: -1 }, prev: was, t, normal, through, core: true }
        // The core stops nothing here (the walker's sweep): under it and out again where the line leaves it, a chord
        // a step along the ground dips through.
        const out = sphereAt(P[0], P[1], P[2], d, g.r, false)
        if (!(out >= 0) || t + out > maxT) return null
        t += out
        P[0] = o[0] + d[0] * t; P[1] = o[1] + d[1] * t; P[2] = o[2] + d[2] * t
        cur = cellOf(g, P[0], P[1], P[2])
        cur.k = 0
        prev = null
        const l = Math.hypot(P[0], P[1], P[2])
        normal[0] = -P[0] / l; normal[1] = -P[1] / l; normal[2] = -P[2] / l
        through = 'bottom'
        continue
      }
      cur = { ...cur, k: cur.k - 1 }
    } else if (how === 5) {
      const l = Math.hypot(P[0], P[1], P[2])
      normal[0] = -P[0] / l; normal[1] = -P[1] / l; normal[2] = -P[2] / l
      through = 'bottom'
      // Out past the layers built: nothing more along this ray (a line leaves a sphere once).
      if (cur.k + 1 >= g.layers) return null
      cur = { ...cur, k: cur.k + 1 }
    } else {
      const [u, along, di, dj] = planes[how]
      planeNormal(cur.f, along, angleOf(g, u), M)
      // The next cell's face looks back the way the ray came.
      const sgn = di < 0 || dj < 0 ? 1 : -1
      normal[0] = M[0] * sgn; normal[1] = M[1] * sgn; normal[2] = M[2] * sgn
      through = 'side'
      cur = neighbour(g, cur, di, dj)
    }
    prev = was
  }
  return null
}
