/**
 * nebulaChunkMask.ts - the nebula thins inside the chunks that hold blocks
 * (owner, 2026-12-18: "the nebulas inside of a surveyed/developed chunk
 * should be 10% opacity of what they currently are ... the nebulas are
 * blocking my sight, sometimes in small awkward places. if they were reduced
 * smoothly to 10% inside surveyed/developed chunks that would make it not a
 * nuisance but still provide nice ambiance").
 *
 * A small 3D texture, one texel a chunk, MASK_REACH chunks each way round
 * the chunk the cloud's middle is in (its volume's centre): 1 where
 * the field draws a chunk's blocks (surveyed or developed: its slot has
 * blocks), 0 elsewhere. Where it is 1 the cloud shows CHUNK_DIM of what it
 * did. A half-float buffer's composites read it after their shoulder, at the
 * cloud's own depth along each texel's sight line (the place the fog is laid
 * at, FOG_GLSL), so a thick cloud shows a tenth as surely as a thin one: a
 * tenth of each puff's light would show a thick cloud at about two fifths,
 * the shoulder keeping the rest. An 8-bit buffer has no depth to read, so
 * there each puff (PUFF_VERTEX) reads it at its own place and keeps
 * CHUNK_DIM of its light. Read across a chunk's wall through a soft band
 * CHUNK_EDGE wide, so the cloud thins over a few gibsons, never at a hard
 * edge; a chunk that comes or goes eases over CHUNK_DIM_S, so a survey never
 * pops the cloud. Outside every such chunk, and wherever the field's blocks
 * are not drawn, nothing changes, and with no such chunk near nothing is
 * read at all.
 *
 * The page's sky inside a strong nebula (the underlay under the canvas and
 * the 8-bit composite's floor) thins the same way, by the mask's reading at
 * the camera (chunkMaskAt): from inside such a chunk the veil is a tenth too.
 *
 * What it costs: the texture is MASK_SIDE cubed bytes (91 KB), the field's
 * chunks looked over every MASK_SCAN_MS (the chunks it holds, a few dozen),
 * and bytes written (and the texture sent) only while a chunk eases in or out.
 * A frame allocates nothing.
 *
 * Nothing here reads or changes K, a proof, a move or the chain: it is drawing.
 */

import { ClampToEdgeWrapping, Data3DTexture, LinearFilter, Matrix4, RedFormat, UnsignedByteType } from 'three'
import type { TerrainWorld } from '../lib/terrain/world'

/** A puff inside a chunk that holds blocks keeps this much of its light. */
export const CHUNK_DIM = 0.1
/** A chunk surveyed or developed (or let go) thins the cloud in it over this many seconds. */
export const CHUNK_DIM_S = 0.5
/** Half the soft band across a chunk's wall, in chunks: the cloud thins over 2 x this x 32 gibsons, centred on the wall. */
export const CHUNK_EDGE = 0.125
/**
 * Chunks each way the mask reaches round the cloud's middle: the near cloud's whole reach at every zoom the blocks are
 * drawn at (its ball, VOLUME_RADIUS cells and a little for a merged puff, 1.15, at 2^6, TerrainLayer MAX_SCALE: 20.7
 * chunks), and every far level's at 2^0 to 2^2, where the blocks are walked among. Symmetric: as far each way.
 */
export const MASK_REACH = 21
/** Texels a side: MASK_REACH each way of the middle one, and a ring outside that stays 0, so past it nothing thins. */
export const MASK_SIDE = 2 * MASK_REACH + 3
/** The field's chunks looked over at most this often for ones that came or went. */
export const MASK_SCAN_MS = 200

const SIDE = MASK_SIDE
const CELLS = SIDE * SIDE * SIDE

export interface ChunkMask {
  /** What the texture holds, 0 to 255 a chunk. */
  data: Uint8Array
  /** How thinned each chunk is now (0 to 1), easing toward `target`. */
  level: Float32Array
  /** 1 where a chunk holds blocks, as last looked over. */
  target: Uint8Array
  /** Scratch for moving `level` when the mask's corner moves. */
  spare: Float32Array
  /** The chunk offset (from the field's origin) of texel 0; null until placed. */
  base: [number, number, number] | null
  /** The field it reads (null: none). */
  world: TerrainWorld | null
  /** How much the mask counts (0 to 1): eases with the blocks being drawn or not. */
  on: number
  /** When the chunks were last looked over, and the last frame, in performance.now() ms (-Infinity: never). */
  scanned: number
  last: number
  /** Some chunk is still easing. */
  easing: boolean
  /** How many chunks with blocks the mask holds, as last looked over. */
  held: number
  uniforms: ChunkMaskUniforms
}

export interface ChunkMaskUniforms {
  uChunkMask: { value: Data3DTexture }
  /** Render space to the mask's texels: a chunk a texel, texel i spanning i to i + 1. */
  uChunkMaskMatrix: { value: Matrix4 }
  /** The camera's view space to the mask's texels, this frame (viewChunkMask): the composites' sight lines. */
  uChunkMaskView: { value: Matrix4 }
  uChunkMaskOn: { value: number }
}

export function newChunkMask(): ChunkMask {
  const data = new Uint8Array(CELLS)
  const tex = new Data3DTexture(data, SIDE, SIDE, SIDE)
  tex.format = RedFormat
  tex.type = UnsignedByteType
  tex.minFilter = tex.magFilter = LinearFilter
  tex.wrapS = tex.wrapT = tex.wrapR = ClampToEdgeWrapping
  tex.unpackAlignment = 1
  tex.needsUpdate = true
  return {
    data, level: new Float32Array(CELLS), target: new Uint8Array(CELLS), spare: new Float32Array(CELLS),
    base: null, world: null, on: 0, scanned: -Infinity, last: -Infinity, easing: false, held: 0,
    uniforms: { uChunkMask: { value: tex }, uChunkMaskMatrix: { value: new Matrix4() }, uChunkMaskView: { value: new Matrix4() }, uChunkMaskOn: { value: 0 } },
  }
}

/** The page's one mask: every nebula material reads these uniforms (one nebula is drawn at a time). */
let shared: ChunkMask | null = null
export function sharedChunkMask(): ChunkMask {
  return (shared ??= newChunkMask())
}

const at = (i: number, j: number, k: number): number => (k * SIDE + j) * SIDE + i

/**
 * Places the mask round `chunk` (the chunk offset the cloud's middle is in, from `world`'s origin) and points its matrix from
 * render space: `frame` is the field's frame (TerrainLayer fieldMatrix: cs offsets in gibsons to render space). A new
 * field starts as it stands, eased from nothing only where it changes after; the same field keeps each chunk's
 * easing where the mask's corner moved. Called when the anchor, zoom, axes or field change, not every frame.
 */
export function placeChunkMask(m: ChunkMask, world: TerrainWorld | null, chunk: readonly [number, number, number] | null, frame: Matrix4 | null, now: number = m.last): void {
  const fresh = world !== m.world
  m.world = world
  if (!world || !chunk || !frame) { m.base = null; m.uniforms.uChunkMaskMatrix.value.identity(); return }
  const half = SIDE >> 1
  const base: [number, number, number] = [chunk[0] - half, chunk[1] - half, chunk[2] - half]
  const was = m.base
  const shifted = !!was && (was[0] !== base[0] || was[1] !== base[1] || was[2] !== base[2])
  if (!fresh && was && shifted) {
    // The same chunks, now at other texels.
    m.spare.fill(0)
    const d0 = base[0] - was[0], d1 = base[1] - was[1], d2 = base[2] - was[2]
    for (let k = 0; k < SIDE; k++) for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
      const pi = i + d0, pj = j + d1, pk = k + d2
      if (pi < 0 || pj < 0 || pk < 0 || pi >= SIDE || pj >= SIDE || pk >= SIDE) continue
      m.spare[at(i, j, k)] = m.level[at(pi, pj, pk)]
    }
    m.level.set(m.spare)
  }
  m.base = base
  // Render space to cs offsets, to chunks (32 gibsons), to texels from the mask's corner.
  const to = m.uniforms.uChunkMaskMatrix.value
  to.copy(frame).invert()
  to.premultiply(SCALE).premultiply(MOVE.makeTranslation(-base[0], -base[1], -base[2]))
  // Looked over again only when the chunk the middle sits in changed (or the field did); a new matrix alone leaves the
  // targets as they are. `now` is on the frames' clock, so the next frame does not look again.
  const moved = fresh || shifted || !was
  let changed = false
  if (moved) {
    changed = scan(m, true)
    m.scanned = now
  }
  if (fresh) {
    for (let c = 0; c < CELLS; c++) m.level[c] = m.target[c]
  }
  // The texture again only when what it holds moved or started over; a new matrix alone sends nothing.
  if (moved) write(m)
  if (moved || changed) m.easing = true
}
const SCALE = new Matrix4().makeScale(1 / 32, 1 / 32, 1 / 32)
const MOVE = new Matrix4()

/**
 * Which texels hold a chunk with blocks, MASK_REACH each way of the middle; the outermost ring never does. Whether any
 * target changed (`force`: the mask's corner moved, so the old targets are at other texels and are rebuilt anyway).
 * An unchanged scan only reads: the targets are not cleared and written again.
 */
function scan(m: ChunkMask, force = false): boolean {
  const t = m.target
  const b = m.base
  if (!m.world || !b) {
    const had = m.held > 0
    t.fill(0)
    m.held = 0
    return had
  }
  let n = 0
  let same = !force
  const side = SIDE - 2
  for (const slot of m.world.chunks.values()) {
    if (!slot.blocks) continue
    const i = slot.off[0] - b[0], j = slot.off[1] - b[1], k = slot.off[2] - b[2]
    if (i < 1 || j < 1 || k < 1 || i > side || j > side || k > side) continue
    if (same && t[at(i, j, k)] !== 1) same = false
    n++
  }
  // Each chunk holds its own texel, so every one in the targets already and as many as there were is the same set.
  if (same && n === m.held) return false
  t.fill(0)
  for (const slot of m.world.chunks.values()) {
    if (!slot.blocks) continue
    const i = slot.off[0] - b[0], j = slot.off[1] - b[1], k = slot.off[2] - b[2]
    if (i < 1 || j < 1 || k < 1 || i > side || j > side || k > side) continue
    t[at(i, j, k)] = 1
  }
  m.held = n
  return true
}

function write(m: ChunkMask): void {
  for (let c = 0; c < CELLS; c++) m.data[c] = Math.round(m.level[c] * 255)
  m.uniforms.uChunkMask.value.needsUpdate = true
}

/**
 * A frame: `on` while the field's blocks are drawn. Looks the chunks over every MASK_SCAN_MS and eases each toward
 * holding blocks or not over CHUNK_DIM_S; the texture is sent only while one eases.
 */
export function stepChunkMask(m: ChunkMask, on: boolean, now: number): void {
  const dt = m.last === -Infinity ? 0 : Math.max(0, Math.min(0.25, (now - m.last) / 1000))
  m.last = now
  const step = dt / CHUNK_DIM_S
  // Read only while some chunk near holds blocks (or one still eases out): with none, no puff or texel reads it.
  const wantOn = on && m.base && (m.held > 0 || m.easing) ? 1 : 0
  if (m.on !== wantOn) {
    m.on = wantOn > m.on ? Math.min(wantOn, m.on + step) : Math.max(wantOn, m.on - step)
    m.uniforms.uChunkMaskOn.value = m.on
  }
  if (!m.base) return
  if (now - m.scanned >= MASK_SCAN_MS) {
    m.scanned = now
    if (scan(m)) m.easing = true
  }
  if (!m.easing) return
  let moving = false
  for (let c = 0; c < CELLS; c++) {
    const v = m.level[c], t = m.target[c]
    if (v === t) continue
    m.level[c] = t > v ? Math.min(t, v + step) : Math.max(t, v - step)
    moving = true
  }
  if (moving) write(m)
  m.easing = moving
}

/**
 * Lets the field go (TerrainNebula unmounting): the mask holds no world (so none is kept alive by it), reads as nothing
 * and is off, as a new mask is.
 */
export function releaseChunkMask(m: ChunkMask): void {
  placeChunkMask(m, null, null, null)
  m.level.fill(0)
  m.target.fill(0)
  m.held = 0
  m.on = 0
  m.easing = false
  m.scanned = m.last = -Infinity
  m.uniforms.uChunkMaskOn.value = 0
  write(m)
}

/** How far inside a chunk with blocks texel-space point (x, y, z) is, 0 to 1, as chunkHeld reads it (before `on`). */
function heldAt(m: ChunkMask, x: number, y: number, z: number): number {
  const ix = Math.floor(x - 0.5), iy = Math.floor(y - 0.5), iz = Math.floor(z - 0.5)
  const fx = smooth(0.5 - CHUNK_EDGE, 0.5 + CHUNK_EDGE, x - 0.5 - ix)
  const fy = smooth(0.5 - CHUNK_EDGE, 0.5 + CHUNK_EDGE, y - 0.5 - iy)
  const fz = smooth(0.5 - CHUNK_EDGE, 0.5 + CHUNK_EDGE, z - 0.5 - iz)
  let v = 0
  for (let dk = 0; dk < 2; dk++) for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
    const w = (di ? fx : 1 - fx) * (dj ? fy : 1 - fy) * (dk ? fz : 1 - fz)
    if (w > 0) v += w * texel(m, ix + di, iy + dj, iz + dk)
  }
  return v
}

const clampTexel = (v: number): number => (v < 0 ? 0 : v > SIDE - 1 ? SIDE - 1 : v)
const texel = (m: ChunkMask, i: number, j: number, k: number): number => m.data[at(clampTexel(i), clampTexel(j), clampTexel(k))] / 255

/**
 * What the cloud keeps at render-space point (x, y, z) (the camera's place, for the sky's veil): 1 outside every chunk
 * with blocks, CHUNK_DIM inside one, between across the soft band and while a chunk eases. Allocates nothing.
 */
export function chunkMaskAt(m: ChunkMask, x: number, y: number, z: number): number {
  if (!m.base || m.on <= 0) return 1
  const e = m.uniforms.uChunkMaskMatrix.value.elements
  const tx = e[0] * x + e[4] * y + e[8] * z + e[12]
  const ty = e[1] * x + e[5] * y + e[9] * z + e[13]
  const tz = e[2] * x + e[6] * y + e[10] * z + e[14]
  return 1 + (CHUNK_DIM - 1) * heldAt(m, tx, ty, tz) * m.on
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/**
 * How much of its light a puff keeps at `p` (cs offsets in gibsons from the field's origin): PUFF_VERTEX's reading,
 * on the page, for tests. 1 outside every chunk with blocks, CHUNK_DIM inside one, and between across the soft band.
 */
export function chunkMaskLight(m: ChunkMask, p: readonly [number, number, number]): number {
  if (!m.base) return 1
  return 1 + (CHUNK_DIM - 1) * heldAt(m, p[0] / 32 - m.base[0], p[1] / 32 - m.base[1], p[2] / 32 - m.base[2]) * m.on
}

/** The camera's view space to the mask's texels, for the composites (after the puffs are drawn: the camera is this frame's). */
export function viewChunkMask(m: ChunkMask, cameraWorld: Matrix4): void {
  if (m.on <= 0) return
  m.uniforms.uChunkMaskView.value.multiplyMatrices(m.uniforms.uChunkMaskMatrix.value, cameraWorld)
}

/**
 * The mask's uniforms and its reading, for a shader: chunkHeld(p), p in the mask's texels, is how far inside a chunk
 * that holds blocks p is (0 to 1, soft across the walls, CHUNK_EDGE), times how much the mask counts now.
 */
export const CHUNK_MASK_HEAD = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uChunkMask;
  uniform mat4 uChunkMaskMatrix;
  uniform mat4 uChunkMaskView;
  uniform float uChunkMaskOn;
  float chunkHeld(vec3 p) {
    vec3 mp = p - 0.5;
    vec3 mi = floor(mp);
    vec3 mf = smoothstep(vec3(${(0.5 - CHUNK_EDGE).toFixed(4)}), vec3(${(0.5 + CHUNK_EDGE).toFixed(4)}), mp - mi);
    return texture(uChunkMask, (mi + 0.5 + mf) / ${SIDE.toFixed(1)}).r * uChunkMaskOn;
  }
`

/** What the cloud keeps at a place `chunkHeld` reads `held` (GLSL). */
export const CHUNK_KEEP_GLSL = (held: string): string => `mix(1.0, ${CHUNK_DIM.toFixed(3)}, ${held})`
