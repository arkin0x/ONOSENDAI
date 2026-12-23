/**
 * shipMesh.ts - a ship's blocks as faces to draw: its cockpit (scene/ships), its item model and its hotbar picture
 * are all cut from the same blocks (firstShip.ts), wearing the same tiles the terrain wears (lib/terrain/tiles.ts).
 *
 * Faces are given in render axes (three.js: the ship's x, its y, and its z negated, so the nose points down -Z), a
 * turn of the frame and never a mirror: the order of each face's corners is set by its own normal. A face between
 * two solid blocks is left out, as is one between two blocks of the same see-through kind.
 */

import { DECK_TO_KIND, UNKNOWN_KIND, clear as isClear } from '../../terrain/blocks'
import { ATLAS, CELL, PER_ROW, TILE, makeTile } from '../../terrain/tiles'
import type { ShipBlock } from './firstShip'

/** The faces of some blocks, four corners each, two triangles each. */
export interface ShipFaces {
  /** Render axes, about the origin given. */
  positions: number[]
  normals: number[]
  /** Into the terrain atlas (buildAtlas). */
  uvs: number[]
  /** Across the face, 0 to 1 each way: where a pane's frame is. */
  cell: number[]
  /** How lit the face is by its side alone: the top brightest, the bottom darkest. */
  shade: number[]
  /** The block's DECK id, on every corner. */
  kind: number[]
  index: number[]
}

/** Which blocks' faces: the solid ones, the see-through ones, or all. */
export type FacePass = 'solid' | 'clear' | 'all'

interface FaceDef { n: readonly [number, number, number]; u: readonly [number, number, number]; v: readonly [number, number, number]; tile: 0 | 1 | 2; shade: number }

// u runs across the tile, v down it; the corner (0, 0) is the tile's top left.
const FACES: readonly FaceDef[] = [
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], tile: 0, shade: 1 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], tile: 2, shade: 0.42 },
  { n: [1, 0, 0], u: [0, 0, 1], v: [0, -1, 0], tile: 1, shade: 0.7 },
  { n: [-1, 0, 0], u: [0, 0, -1], v: [0, -1, 0], tile: 1, shade: 0.7 },
  { n: [0, 0, 1], u: [-1, 0, 0], v: [0, -1, 0], tile: 1, shade: 0.84 },
  { n: [0, 0, -1], u: [1, 0, 0], v: [0, -1, 0], tile: 1, shade: 0.84 },
]

const key = (x: number, y: number, z: number): string => `${x},${y},${z}`

/** Where a kind's tile sits in the atlas: its top left corner and its side, as shares of the atlas. */
export function tileRect(id: number, face: 0 | 1 | 2): { u: number; v: number; side: number } {
  const ti = (DECK_TO_KIND[id] ?? UNKNOWN_KIND).index * 3 + face
  const pad = (CELL - TILE) / 2
  return { u: ((ti % PER_ROW) * CELL + pad) / ATLAS, v: (Math.floor(ti / PER_ROW) * CELL + pad) / ATLAS, side: TILE / ATLAS }
}

/**
 * The faces of `blocks` that can be seen, about `origin` (a point in the ship's own axes, cells). `move` shifts a
 * block for the picture alone, in cells (the cockpit brings the wings into the edge of sight with it).
 */
export function meshShip(
  blocks: readonly ShipBlock[],
  origin: readonly [number, number, number],
  pass: FacePass = 'all',
  move?: (b: ShipBlock) => readonly [number, number, number] | null,
): ShipFaces {
  const at = new Map<string, number>()
  for (const [x, y, z, id] of blocks) at.set(key(x, y, z), id)
  const out: ShipFaces = { positions: [], normals: [], uvs: [], cell: [], shade: [], kind: [], index: [] }
  for (const b of blocks) {
    const [x, y, z, id] = b
    const see = isClear(id)
    if (pass === 'solid' && see) continue
    if (pass === 'clear' && !see) continue
    const shift = move?.(b) ?? null
    for (const f of FACES) {
      const next = at.get(key(x + f.n[0], y + f.n[1], z + f.n[2]))
      // Hidden behind a solid neighbour, or inside a run of the same glass. A moved block keeps every face.
      if (!shift && next !== undefined && (!isClear(next) || next === id)) continue
      const rect = tileRect(id, f.tile)
      const base = out.positions.length / 3
      for (const [a, c] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
        // The block's centre, out to the face, then across it.
        const p = [0, 1, 2].map((k) => [x, y, z][k] + 0.5 + f.n[k] * 0.5 + f.u[k] * (a - 0.5) + f.v[k] * (c - 0.5) + (shift ? shift[k] : 0) - origin[k])
        out.positions.push(p[0], p[1], -p[2])
        out.normals.push(f.n[0], f.n[1], -f.n[2])
        out.uvs.push(rect.u + a * rect.side, rect.v + c * rect.side)
        out.cell.push(a, c)
        out.shade.push(f.shade)
        out.kind.push(id)
      }
      // Counter-clockwise seen from outside, in render axes: u cross v against the normal says which way round.
      const ux = f.u[0], uy = f.u[1], uz = -f.u[2], vx = f.v[0], vy = f.v[1], vz = -f.v[2]
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
      const facing = cx * f.n[0] + cy * f.n[1] + cz * -f.n[2]
      if (facing > 0) out.index.push(base, base + 1, base + 2, base, base + 2, base + 3)
      else out.index.push(base, base + 2, base + 1, base, base + 3, base + 2)
    }
  }
  return out
}

/** How finely a face is cut for the item model: each face is PIXELS by PIXELS squares of its tile's colours. */
const PIXELS = 4

/**
 * The ship as a model made in code, for its prize toy and its cards' pictures, as the missile's dart is
 * (lib/swarm/missileModel.ts): triangles in render axes, each corner coloured (sRGB 0..1). Every face is cut into
 * squares that take its tile's colours, so the blocks read as the blocks they are; a glowing texel is brightened as
 * the HUD's tile pictures are (tiles.ts tileUrl). Centred on the middle of its blocks, a cell one unit.
 */
export function shipGeometry(blocks: readonly ShipBlock[]): { positions: Float32Array; colors: Float32Array; index: number[] } {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const b of blocks) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], b[k]); max[k] = Math.max(max[k], b[k] + 1) }
  const origin: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
  const faces = meshShip(blocks, origin, 'all')
  const tiles = new Map<string, number[][]>()
  const tileOf = (id: number, face: number): number[][] => {
    const k = `${id}:${face}`
    let t = tiles.get(k)
    if (!t) {
      const px = makeTile(DECK_TO_KIND[id] ?? UNKNOWN_KIND, face)
      const n = TILE / PIXELS
      t = []
      for (let cy = 0; cy < PIXELS; cy++) for (let cx = 0; cx < PIXELS; cx++) {
        const sum = [0, 0, 0]
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
          const p = px[(cy * n + y) * TILE + cx * n + x], g = 1 + p[3] * 0.6
          sum[0] += Math.min(255, p[0] * g); sum[1] += Math.min(255, p[1] * g); sum[2] += Math.min(255, p[2] * g)
        }
        t.push(sum.map((s) => s / (n * n * 255)))
      }
      tiles.set(k, t)
    }
    return t
  }
  const positions: number[] = [], colors: number[] = [], index: number[] = []
  const count = faces.positions.length / 12
  for (let f = 0; f < count; f++) {
    const c = (i: number): number[] => [faces.positions[(f * 4 + i) * 3], faces.positions[(f * 4 + i) * 3 + 1], faces.positions[(f * 4 + i) * 3 + 2]]
    const p00 = c(0), p10 = c(1), p01 = c(3)
    const ny = faces.normals[f * 12 + 1]
    const tile = tileOf(faces.kind[f * 4], ny > 0.5 ? 0 : ny < -0.5 ? 2 : 1)
    const shade = 0.55 + 0.45 * faces.shade[f * 4]
    // The first triangle of the face says which way round its corners go.
    const flip = faces.index[f * 6 + 1] !== f * 4 + 1
    for (let cy = 0; cy < PIXELS; cy++) for (let cx = 0; cx < PIXELS; cx++) {
      const col = tile[cy * PIXELS + cx]
      const corner = (a: number, b: number): number[] => [0, 1, 2].map((k) => p00[k] + (p10[k] - p00[k]) * (a / PIXELS) + (p01[k] - p00[k]) * (b / PIXELS))
      const q = [corner(cx, cy), corner(cx + 1, cy), corner(cx + 1, cy + 1), corner(cx, cy + 1)]
      const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]
      for (const i of order) {
        index.push(positions.length / 3)
        positions.push(q[i][0], q[i][1], q[i][2])
        colors.push(Math.min(1, col[0] * shade), Math.min(1, col[1] * shade), Math.min(1, col[2] * shade))
      }
    }
  }
  return { positions: new Float32Array(positions), colors: new Float32Array(colors), index }
}
