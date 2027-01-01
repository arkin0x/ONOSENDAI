/**
 * limit.ts - how much crafted work one chunk may ask for. Its cells are priced from the blocks round them, before any
 * shape is made. Past the limit the dearest of its 8 by 8 by 8 cubes are drawn as plain sealed blocks in the same metal,
 * and walked on as whole cells; a chunk too broken up even for that is drawn as every other block is. What is drawn
 * (build.ts) and what is walked on (lib/terrain/walls.ts) both ask here, and nothing but the blocks is asked, so every
 * device draws and walks the same.
 *
 * Pure: runs in the blocks worker, and on the page for WALK.
 */

import { CHROME, COIL, CONNECT, crafted, fieldSide, GLASS, HULL, isWellCell, isWellItemCell, LENS, MOSS, PAD, STRUT, THRUSTER, thrusterOpen, WELL_ITEM_HI, WELL_ITEM_LO, WELL_LO, type CraftField } from './cells'
import type { Kit, Mat, V } from './kit'
import { BLACK, GUN, MIRROR, PANELS, STEEL, VELVET, mul } from './kit'

/**
 * The most corners a chunk's shapes may be priced at, 48 bytes each: over twice a hall of 4,000 pieces. The price
 * is close and not exact, so the build itself stops at CORNERS_HARD.
 */
export const CORNERS_CHUNK = 200_000
export const CORNERS_HARD = 260_000
/** The most corners of crafted shapes in the whole view (terrain/craftBudget.ts), the nearest chunks first. */
export const CORNERS_VIEW = 1_200_000
/** The most boxes WALK keeps for one cube of 8 by 8 by 8 cells before it takes them as whole cells. */
export const BOXES_CUBE = 512

/** 1 for each of a chunk's 64 cubes drawn plain; null where none is; 'blocks' where even sealed blocks are past the limit, and the chunk is drawn and walked as any other blocks are. */
export type Plan = Uint8Array | null | 'blocks'
export const cubeAt = (x: number, y: number, z: number): number => (x >> 3) + 4 * (z >> 3) + 16 * (y >> 3)

/** About how many corners the cell at index `i` of a field asks for, from its own block and the six beside it. */
function price(b: Uint8Array, i: number, n: number): number {
  // A Well Core: its heart, its rings and its points (build.ts wellCore), more of each as it grows; in either look.
  if (isWellCell(b[i])) return 760 + 110 * (b[i] - WELL_LO)
  // A Well: its housing, six vents, its rings and its blades (build.ts wellItem), more of them as it grows; in either look.
  if (isWellItemCell(b[i])) return 1100 + 160 * (b[i] - WELL_ITEM_LO)
  if (!CONNECT.on) return blockPrice(b, i, n)
  const v = b[i], x0 = b[i - 1], x1 = b[i + 1], z0 = b[i - n], z1 = b[i + n], y0 = b[i - n * n], y1 = b[i + n * n]
  const sx = x0 === v || x1 === v ? 1 : 0, sy = y0 === v || y1 === v ? 1 : 0, sz = z0 === v || z1 === v ? 1 : 0, same = sx + sy + sz
  switch (v) {
    case HULL: case CHROME: {
      if (same < 2) return v === HULL ? 220 : 140
      let open = 0
      for (const q of [x0, x1, y0, y1, z0, z1]) if (q !== HULL && q !== CHROME) open++
      return 12 * open
    }
    case GLASS: return same === 3 ? 24 : 110
    case STRUT: {
      let arms = 0, feet = 0
      for (const q of [x0, x1, y0, y1, z0, z1]) if (q) { arms++; if (q !== STRUT) feet += q === 42 || q > 191 || q === 8 || q === 12 || q === 13 || q === 43 ? 136 : 24 }
      return 24 + 16 * arms + feet + 8 * same * (same - 1)
    }
    case COIL: return same > 1 ? 220 : same ? 110 : 660
    case THRUSTER: return 230
    case LENS: return same ? 110 : 370
    case MOSS: {
      // A panel for each face that shows, and at each edge of it where the sheet ends a bevel and two points.
      if (!same) return 140
      const side = [x0, x1, y0, y1, z0, z1]
      let n = 0
      for (let f = 0; f < 6; f++) {
        if (side[f] === MOSS) continue
        n += 12
        for (let e = 0; e < 6; e++) if (e >> 1 !== f >> 1 && side[e] !== MOSS) n += 28
      }
      return n
    }
  }
  return 0
}

/** Whether an id glows (build.ts GLOW): a Lens beside one is lit, and its lenses draw more. */
const glows = (q: number): boolean => q === 8 || q === 12 || q === 13 || q === 42 || q === 43 || (q >= 192 && q <= 197) || (q >= WELL_LO && q <= WELL_ITEM_HI)
/** A neighbour a block of the blocks look draws no face against: rock (any block not crafted, near enough), Hullplate, Chromeblade, Mossweave. */
const closes = (q: number): boolean => q !== 0 && (!crafted(q) || q === HULL || q === CHROME || q === MOSS)

/** About how many corners a cell of the blocks look asks for (build.ts blockCell), never less than it makes: from its open faces. */
function blockPrice(b: Uint8Array, i: number, n: number): number {
  const v = b[i], side = [b[i + 1], b[i - 1], b[i + n * n], b[i - n * n], b[i + n], b[i - n]]
  let air = 0, lit = false, ends = 0
  for (const q of side) { if (q === 0) air++; if (glows(q)) lit = true; if (q === COIL || closes(q)) ends++ }
  switch (v) {
    case HULL: case CHROME: {
      // Each face that shows: its panel, a chamfer at each edge where the next cell does not close it, and at a corner
      // where two meet, a cut point (and on Hullplate a boss).
      let c = 0
      for (let f = 0; f < 6; f++) {
        if (closes(side[f])) continue
        const free = [0, 1, 2, 3, 4, 5].filter((e) => e >> 1 !== f >> 1).map((e) => !closes(side[e]))
        c += 4 + 4 * free.filter(Boolean).length
        // The four corners of the face, each two edges across from each other's axis.
        for (const [p0, q0] of [[0, 2], [0, 3], [1, 2], [1, 3]]) if (free[p0] && free[q0]) c += v === HULL ? 18 : 6
      }
      return c
    }
    // The cube's faces, its bevels between free faces and its cut corner, and the faces it shows where a joined block does not cover it.
    case GLASS: return 24 + 14 * side.filter((q) => !closes(q) && q !== GLASS).length
    // Its hub and beads; along each axis the beam, drawn by the first Strut of a line in its 4-cell group (the field's
    // padding is 8, so a cell's place in its group is its index's); at each end against a block a flared foot, in the open a steel face.
    case STRUT: {
      const at = [i % n, Math.floor(i / n) % n, Math.floor(i / (n * n))]
      let c = 48
      for (let a = 0; a < 3; a++) if (side[2 * a + 1] !== STRUT || at[a === 0 ? 0 : a === 1 ? 2 : 1] % 4 === 0) c += 16
      for (const q of side) if (q !== STRUT) c += q ? 16 : 4
      return c
    }
    // Its plates, drum and rails; a side or end against a block draws less (an end 24 corners, a side 16), and so may one
    // against the next Coil, which way it lies being its row's.
    case COIL: return 304 - 16 * side.filter((q) => closes(q)).length
    // Open at the back (cells.ts thrusterOpen), its housing has a floor: then its back and the way it fires are both open.
    case THRUSTER: return 268 + (side.filter(thrusterOpen).length >= 2 ? 4 : 0)
    // The cut stone (144 corners whole), lit its heart, and a lens in each face open to the air: bezel, floor and dome; lit, the floor is rings of light.
    case LENS: return 144 + (lit ? 24 : 0) + air * (lit ? 72 : 48)
    // A panel for each face that shows, and a narrow lit bevel at each of its edges where the sheet ends.
    case MOSS: {
      let c = 0
      for (let f = 0; f < 6; f++) {
        if (closes(side[f])) continue
        c += 4
        for (let e = 0; e < 6; e++) if (e >> 1 !== f >> 1 && side[e] !== MOSS) c += 4
      }
      return c
    }
  }
  return 0
}

/** What each cube asks for, in corners: its own shapes, and as sealed blocks (four for a face that shows, before any are joined). */
function pricesOf(field: CraftField, see: Uint8Array): { shapes: Float64Array; plain: Float64Array } {
  const n = fieldSide(32), b = field.blocks, shapes = new Float64Array(64), plain = new Float64Array(64), step = [1, -1, n, -n, n * n, -n * n]
  for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let i = PAD + n * (z + PAD + n * (y + PAD)), x = 0; x < 32; x++, i++) {
    if (!crafted(b[i])) continue
    const c = cubeAt(x, y, z)
    shapes[c] += price(b, i, n)
    for (const d of step) { const q = b[i + d]; if (q === 0 || (!crafted(q) && see[q] !== 0)) plain[c] += 4 }
  }
  return { shapes, plain }
}

const total = (a: Float64Array): number => a.reduce((s, v) => s + v, 0)

/** What a chunk's crafted cells ask for within its limit, in corners: as they are drawn from near, and all of them sealed (Infinity where they can only be drawn as other blocks are). */
export function askOf(field: CraftField, see: Uint8Array): { near: number; plain: number } {
  const { shapes, plain } = pricesOf(field, see), sealed = total(plain)
  return { near: Math.min(CORNERS_CHUNK, total(shapes)), plain: sealed > CORNERS_CHUNK ? Infinity : sealed }
}

/** Which of a chunk's cubes are drawn plain: none within the limit, else the dearest, as many as it takes. All of them for a field asked for 'plain'. */
export function planOf(field: CraftField, see: Uint8Array): Plan {
  if (field.side !== 32) return null
  const { shapes, plain } = pricesOf(field, see), all = field.look === 'plain'
  let sum = total(shapes)
  if (!all && sum <= CORNERS_CHUNK) return null
  if (all) return total(plain) > CORNERS_CHUNK ? 'blocks' : new Uint8Array(64).fill(1)
  const plan = new Uint8Array(64), saves = shapes.map((v, c) => v - plain[c])
  for (const c of [...saves.keys()].sort((p, q) => saves[q] - saves[p] || p - q)) {
    if (sum <= CORNERS_CHUNK || saves[c] <= 0) break
    plan[c] = 1
    sum -= saves[c]
  }
  return sum > CORNERS_CHUNK ? 'blocks' : plan
}

/** A plain sealed block's metal: the material's own colour, with its pattern where the pattern needs no shape. */
const SEALED: Readonly<Record<number, Mat>> = {
  [HULL]: { ...BLACK, mode: PANELS }, [CHROME]: MIRROR, [GLASS]: { c: [0.05, 0.08, 0.15], rough: 0.06, sat: 0.6 },
  [STRUT]: { ...BLACK, c: mul(BLACK.c, 0.75), rough: 0.2 }, [COIL]: { ...STEEL, c: mul(STEEL.c, 0.55) }, [THRUSTER]: GUN, [LENS]: { c: [0.05, 0.08, 0.15], rough: 0.06, sat: 0.6 },
  [MOSS]: { c: [0.02, 0.3, 0.17], rough: 0.92, mode: VELVET, sat: 1 },
  ...Object.fromEntries([72, 73, 74, 75, 76, 77].map((id) => [id, { c: [0.04, 0.03, 0.07], rough: 0.06, sat: 0.6 }])),
  // The Wells: their steel housing.
  ...Object.fromEntries([78, 79, 80, 81, 82, 83].map((id) => [id, { c: [0.86, 0.88, 0.92], rough: 0.24 }])),
}

/**
 * The plain cubes' cells as sealed blocks: the faces that show, joined into larger ones within 4 by 4 cells (the shader drops a
 * piece at the field's edge by its 4-cube). `hides` tells an id that hides what is behind it.
 */
export function sealed(field: CraftField, plan: Uint8Array, hides: (id: number) => boolean, k: Kit, uv: (p: V, na: number, plane: number) => [number, number]): void {
  const n = fieldSide(32), b = field.blocks, step = [1, n * n, n], face = new Uint8Array(16)
  const id = (x: number, y: number, z: number): number => b[x + PAD + n * (z + PAD + n * (y + PAD))]
  const plain = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && z >= 0 && x < 32 && y < 32 && z < 32 && plan[cubeAt(x, y, z)] === 1 && crafted(id(x, y, z))
  for (let gy = 0; gy < 32; gy += 4) for (let gz = 0; gz < 32; gz += 4) for (let gx = 0; gx < 32; gx += 4) {
    if (!plan[cubeAt(gx, gy, gz)]) continue
    let any = false
    const g = [gx, gy, gz]
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
      const [t1, t2] = a === 0 ? [2, 1] : a === 1 ? [0, 2] : [0, 1]
      for (let d = 0; d < 4; d++) {
        const p: V = [gx, gy, gz]
        p[a] += d
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
          const q: V = [...p]; q[t1] += i; q[t2] += j
          const at = q[0] + PAD + n * (q[2] + PAD + n * (q[1] + PAD)), v = b[at], r: V = [...q]
          r[a] += s
          face[i + 4 * j] = crafted(v) && !plain(...r) && !hides(b[at + s * step[a]]) ? v : 0
        }
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
          const v = face[i + 4 * j]
          if (!v) continue
          let w = 1, h = 1
          while (i + w < 4 && face[i + w + 4 * j] === v) w++
          while (j + h < 4 && [0, 1, 2, 3].slice(0, w).every((e) => face[i + e + 4 * (j + h)] === v)) h++
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) face[i + x + 4 * (j + y)] = 0
          if (!any) { k.cell(g as V, false); any = true }
          const at = (u: number, t: number): V => { const q: V = [0, 0, 0]; q[a] = p[a] + (s > 0 ? 1 : 0); q[t1] = p[t1] + u; q[t2] = p[t2] + t; return q }
          const c = [at(i, j), at(i + w, j), at(i + w, j + h), at(i, j + h)]
          // Its corners run the way that gives it an outward normal (a, t1, t2 are not all right-handed).
          if ((a === 2) !== (s > 0)) c.reverse()
          k.fan(c, SEALED[v], c.map((q) => uv(q, a, at(0, 0)[a])))
        }
      }
    }
  }
}
