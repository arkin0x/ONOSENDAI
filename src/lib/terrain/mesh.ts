/**
 * mesh.ts - one chunk's blocks as one mesh: only the faces between a block
 * and open space, merged greedily into rectangles of one block kind (the
 * method of Lysenko, 2012, which sno-core's MagicaVoxel import also uses).
 *
 * The output is in the chunk's own frame, cyberspace axes, a cell (x, y, z)
 * spanning [x, x + 1] on each axis; the scene places and turns it. A face on
 * the chunk's border is drawn unless the neighbour's cell across it is solid,
 * read from the neighbour's border slab; a neighbour not yet surveyed is open
 * space, so its faces are drawn.
 *
 * Vertex layout, 5 floats: position (3), tile (1: the kind's tile row times
 * 3 plus the face, 0 top, 1 side, 2 bottom, tiles.ts; plus 256 times the
 * block's drop group, below), face (1: which way it
 * faces, 0 to 5, -x, +x, -y, +y, -z, +z; the material shades by it, SHADE,
 * and reads Block shading's light half a block out from it). The material
 * repeats the tile once a block across a merged rectangle, from the
 * position, so it still reads as blocks.

 * Drop groups. No rectangle crosses a line every DROP_GROUP blocks, so every
 * rectangle's blocks lie in one DROP_GROUP cube of the chunk (8 by 8 by 8 of
 * them), whose index (x + 8 y + 64 z, in groups) rides in the tile float. The
 * material drops a whole group at once at the edge of the blocks held round
 * you, in the vertex shader (terrain/terrainMaterial.ts groupDropped): all
 * four corners of a rectangle agree, so it vanishes whole, never torn. On
 * generated ground this costs about 9% more rectangles than merging freely.
 * Faces that look up from a block onto another across a group line are drawn
 * too (Seams), so a dropped group leaves a pit with a floor. Only between two
 * blocks drawn opaque: water and other clear kinds get no sheet inside them.
 * A seam face carries SEAM_FACE more in its face float, so the material
 * gives it a light of its own (the cell in front of it is solid).
 *
 * No skin is drawn over a chunk's edge (owner, 2026-11-24: blocks are part
 * of cyberspace like shards, and nothing changes on its own): what is drawn
 * is what is stored.
 */

import { idx } from './coords'

/** Each neighbour's border layer, the 32 by 32 cells touching this chunk, or null when it is open space. Order: -x, +x, -y, +y, -z, +z. */
export type Borders = [Uint8Array | null, Uint8Array | null, Uint8Array | null, Uint8Array | null, Uint8Array | null, Uint8Array | null]

/** One chunk's mesh, ready for a BufferGeometry. */
export interface ChunkMesh {
  /** 5 floats a vertex (see above): the solid blocks. */
  vertices: Float32Array
  indices: Uint32Array
  /** How many of `indices` belong to each face, in its order (-x, +x, -y, +y, -z, +z): they lie one face after another (scene/chunkFaces.ts). */
  faces: number[]
  /** Rectangles drawn, both passes: two triangles each. */
  quads: number
  /** The see-through blocks (Rimeglass, Tidewater, Canopy glass), drawn in a pass of their own. */
  clearVertices: Float32Array
  clearIndices: Uint32Array
  /** Made in the worker for the field (blocksJob.ts): `indices` laid out as scene/chunkFaces.ts layFaces says, where each run starts, and a ball round the vertices of each pass. */
  laid?: { starts: number[]; all: number }
  ball?: Ball
  clearBall?: Ball
}
/** A ball round a mesh: its middle and its radius, blocks from the chunk's corner. */
export interface Ball { x: number; y: number; z: number; r: number }

export const FLOATS_PER_VERTEX = 5

/** The side of a drop group, in blocks: no rectangle crosses a multiple of it (see above). Divides 32. */
export const DROP_GROUP = 4
/** Groups along a chunk's side. */
export const GROUPS_PER_SIDE = 32 / DROP_GROUP


/** Added to a seam face's face float (see above): 6 to 11 for a seam, the way it looks plus this. */
export const SEAM_FACE = 6
/** Set in the face mask on a seam, so a seam never merges with a face onto open space. */
const SEAM_MARK = 1 << 20

/** Light by face: -x, +x, -y, +y, -z, +z. Up (+y here) brightest. The material applies it (terrainMaterial.ts). */
export const SHADE = [0.72, 0.8, 0.5, 1, 0.64, 0.88]

/** Where a border slab keeps the cell at (u, v) of the face it touches: u, v the two axes other than the face's, in x, y, z order. */
export const slabIndex = (u: number, v: number): number => u + 32 * v

/** The layer of `blocks` on one face of the chunk, as the neighbour across that face reads it. */
export function borderSlab(blocks: Uint8Array, face: number): Uint8Array {
  const out = new Uint8Array(1024)
  const d = face >> 1, at = face & 1 ? 31 : 0
  // u and v are the other two axes in x, y, z order.
  const [a, b] = d === 0 ? [1, 2] : d === 1 ? [0, 2] : [0, 1]
  const p = [0, 0, 0]
  for (let v = 0; v < 32; v++) for (let u = 0; u < 32; u++) {
    p[d] = at
    p[a] = u; p[b] = v
    out[slabIndex(u, v)] = blocks[idx(p[0], p[1], p[2])]
  }
  return out
}

/**
 * Greedy mesh of one chunk. `tiles` maps each id 0 to 255 to its kind's tile
 * row (blocks.ts tileTable); `clear` marks the ids a block behind shows
 * through (blocks.ts clearTable: the see-through and the walk-through). A
 * solid face shows where its neighbour is open or clear; a see-through face
 * shows where its neighbour is open or another clear kind, and goes to the
 * see-through pass.
 *
 * `edges`: the solid blocks' faces on the chunk's border are drawn whatever the neighbour holds, so the mesh stays right
 * when a neighbour comes, goes or is not drawn, and is never made again for it. About 5% more rectangles on the flat, all
 * of them inside rock. The see-through pass still asks: a sheet of water between two chunks would show.
 */
export function meshChunk(blocks: Uint8Array, borders: Borders, tiles: Uint8Array, clear: Uint8Array = new Uint8Array(256), seeThrough: Uint8Array = clear, group = DROP_GROUP, seams: Seams = 'up', edges = false): ChunkMesh {
  const solidPass = pass(blocks, edges ? OPEN_ALL_ROUND : borders, tiles, clear, (id) => seeThrough[id] === 0, group, seams)
  // No seams in the see-through pass: a sheet inside water, every DROP_GROUP blocks deep.
  const clearPass = pass(blocks, borders, tiles, clear, (id) => seeThrough[id] === 1, group, 'none')
  return { faces: solidPass.faces, vertices: solidPass.vertices, indices: solidPass.indices, quads: solidPass.quads + clearPass.quads, clearVertices: clearPass.vertices, clearIndices: clearPass.indices }
}

/**
 * Faces between two blocks on a drop group's wall, so a dropped group leaves a
 * pit rather than a hole to the background: none, every one, or only those
 * facing up (the default: the floor of the pit, and a top on a cut pillar).
 * Only between two blocks drawn opaque (neither one clear).
 * Measured on 12 generated chunks against groups alone: every one 46% more
 * rectangles, only up 8% more; a flat floor nothing more; a wholly solid
 * chunk 2.2 times (every one: 8 times).
 */
export type Seams = 'none' | 'all' | 'up'

const OPEN_ALL_ROUND: Borders = [null, null, null, null, null, null]

/** One pass of the greedy mesh, over the cells `include` takes. */
function pass(blocks: Uint8Array, borders: Borders, tiles: Uint8Array, clear: Uint8Array, include: (id: number) => boolean, group: number, seams: Seams = 'none'): { vertices: Float32Array; indices: Uint32Array; quads: number; faces: number[] } {
  const faces: number[] = []
  let verts = new Float32Array(4096 * FLOATS_PER_VERTEX)
  let inds = new Uint32Array(6144)
  let nv = 0, ni = 0, quads = 0
  const rowAt = (o: number): number => tiles[blocks[o]]
  // Whether a face of `here` toward `across` is seen.
  const shows = (here: number, across: number): boolean => across === 0 || (clear[across] === 1 && (clear[here] === 0 || across !== here))
  const mask = new Int32Array(1024)
  const x = [0, 0, 0], q = [0, 0, 0], du = [0, 0, 0], dv = [0, 0, 0]

  const grow = (): void => {
    if ((nv + 4) * FLOATS_PER_VERTEX > verts.length) { const n = new Float32Array(verts.length * 2); n.set(verts); verts = n }
    if (ni + 6 > inds.length) { const n = new Uint32Array(inds.length * 2); n.set(inds); inds = n }
  }

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3, v = (d + 2) % 3
    // Across the border: the neighbour's slab is indexed by the two other axes in x, y, z order.
    const [a, b] = d === 0 ? [1, 2] : d === 1 ? [0, 2] : [0, 1]
    for (let side = 0; side < 2; side++) {
      const faceIndex = d * 2 + side
      const border = borders[faceIndex]
      // Which tile of the kind: the top on +y, the bottom on -y, a side elsewhere.
      const face = d === 1 ? (side ? 0 : 2) : 1
      q[0] = q[1] = q[2] = 0
      q[d] = side ? 1 : -1
      for (x[d] = 0; x[d] < 32; x[d]++) {
        // The face mask of this slice: the tile (plus one) where the block's face toward `side` is seen.
        let n = 0
        for (x[v] = 0; x[v] < 32; x[v]++) for (x[u] = 0; x[u] < 32; x[u]++, n++) {
          const o = idx(x[0], x[1], x[2])
          const here = blocks[o]
          if (here === 0 || !include(here)) { mask[n] = 0; continue }
          const nd = x[d] + q[d]
          let across: number
          if (nd < 0 || nd > 31) across = border ? border[slabIndex(x[a], x[b])] : 0
          else { const save = x[d]; x[d] = nd; across = blocks[idx(x[0], x[1], x[2])]; x[d] = save }
          if (shows(here, across)) { mask[n] = rowAt(o) * 3 + face + 1; continue }
          const seam = seams !== 'none' && across !== 0 && clear[here] === 0 && clear[across] === 0 && (seams === 'all' || faceIndex === 3) && Math.floor(nd / group) !== Math.floor(x[d] / group)
          mask[n] = seam ? SEAM_MARK + rowAt(o) * 3 + face + 1 : 0
        }
        // Merge the mask into rectangles of one tile.
        n = 0
        for (let j = 0; j < 32; j++) {
          for (let i = 0; i < 32;) {
            const c = mask[n]
            if (c === 0) { i++; n++; continue }
            let w = 1
            while (i + w < 32 && (i + w) % group !== 0 && mask[n + w] === c) w++
            let h = 1
            outer: for (; j + h < 32 && (j + h) % group !== 0; h++) {
              for (let k = 0; k < w; k++) if (mask[n + k + h * 32] !== c) break outer
            }
            x[u] = i; x[v] = j
            // The rectangle's drop group (all its blocks share it: it crosses no multiple of `group`), 256 per step in the tile float.
            const per = 32 / group
            const drop = 256 * (Math.floor(x[0] / group) + per * Math.floor(x[1] / group) + per * per * Math.floor(x[2] / group))
            const seamed = c >= SEAM_MARK
            const tile = (seamed ? c - SEAM_MARK : c) - 1
            const base = [x[0], x[1], x[2]]
            base[d] += side ? 1 : 0
            du[0] = du[1] = du[2] = 0; dv[0] = dv[1] = dv[2] = 0
            du[u] = w; dv[v] = h
            grow()
            const corners = [
              [base[0], base[1], base[2]],
              [base[0] + du[0], base[1] + du[1], base[2] + du[2]],
              [base[0] + du[0] + dv[0], base[1] + du[1] + dv[1], base[2] + du[2] + dv[2]],
              [base[0] + dv[0], base[1] + dv[1], base[2] + dv[2]],
            ]
            for (const p of corners) {
              const o = nv * FLOATS_PER_VERTEX
              verts[o] = p[0]; verts[o + 1] = p[1]; verts[o + 2] = p[2]
              verts[o + 3] = tile + drop
              verts[o + 4] = seamed ? faceIndex + SEAM_FACE : faceIndex
              nv++
            }
            // Counter-clockwise seen from outside the block (right-handed axes): u x v is +d.
            const s0 = nv - 4
            if (side) inds.set([s0, s0 + 1, s0 + 2, s0, s0 + 2, s0 + 3], ni)
            else inds.set([s0, s0 + 2, s0 + 1, s0, s0 + 3, s0 + 2], ni)
            ni += 6
            quads++
            for (let l = 0; l < h; l++) for (let k = 0; k < w; k++) mask[n + k + l * 32] = 0
            i += w; n += w
          }
        }
      }
      faces.push(ni - faces.reduce((s, f) => s + f, 0))
    }
  }
  return { vertices: verts.slice(0, nv * FLOATS_PER_VERTEX), indices: inds.slice(0, ni), quads, faces }
}

/** The ball round a mesh's vertices, as three's computeBoundingSphere makes it. */
export function ballOf(vertices: Float32Array): Ball {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let v = 0; v < vertices.length; v += FLOATS_PER_VERTEX) for (let i = 0; i < 3; i++) {
    const p = vertices[v + i]
    if (p < lo[i]) lo[i] = p
    if (p > hi[i]) hi[i] = p
  }
  if (!vertices.length) return { x: 0, y: 0, z: 0, r: 0 }
  const x = (lo[0] + hi[0]) / 2, y = (lo[1] + hi[1]) / 2, z = (lo[2] + hi[2]) / 2
  let r2 = 0
  for (let v = 0; v < vertices.length; v += FLOATS_PER_VERTEX) r2 = Math.max(r2, (vertices[v] - x) ** 2 + (vertices[v + 1] - y) ** 2 + (vertices[v + 2] - z) ** 2)
  return { x, y, z, r: Math.sqrt(r2) }
}
