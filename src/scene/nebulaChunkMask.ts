/**
 * nebulaChunkMask.ts - the nebula thins inside the chunks that hold blocks
 * (owner, 2026-12-18: "the nebulas inside of a surveyed/developed chunk
 * should be 10% opacity of what they currently are ... the nebulas are
 * blocking my sight, sometimes in small awkward places. if they were reduced
 * smoothly to 10% inside surveyed/developed chunks that would make it not a
 * nuisance but still provide nice ambiance").
 *
 * A small 3D texture, one texel a chunk, round the chunk you are in: 1 where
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
 * What it costs: the texture is MASK_SIDE cubed bytes, the field's chunks
 * looked over every MASK_SCAN_MS, and bytes written (and the texture sent)
 * only while a chunk eases in or out. A frame allocates nothing.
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
/** Texels a side, one a chunk, round the chunk you are in; the outermost ring stays 0, so past it nothing thins. */
export const MASK_SIDE = 10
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
 * Places the mask round `chunk` (the chunk offset you are in, from `world`'s origin) and points its matrix from
 * render space: `frame` is the field's frame (TerrainLayer fieldMatrix: cs offsets in gibsons to render space). A new
 * field starts as it stands, eased from nothing only where it changes after; the same field keeps each chunk's
 * easing where the mask's corner moved. Called when the anchor, zoom, axes or field change, not every frame.
 */
export function placeChunkMask(m: ChunkMask, world: TerrainWorld | null, chunk: readonly [number, number, number] | null, frame: Matrix4 | null): void {
  const fresh = world !== m.world
  m.world = world
  if (!world || !chunk || !frame) { m.base = null; m.uniforms.uChunkMaskMatrix.value.identity(); return }
  const half = SIDE >> 1
  const base: [number, number, number] = [chunk[0] - half, chunk[1] - half, chunk[2] - half]
  const was = m.base
  if (!fresh && was && (was[0] !== base[0] || was[1] !== base[1] || was[2] !== base[2])) {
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
  scan(m)
  m.scanned = -Infinity
  if (fresh) {
    for (let c = 0; c < CELLS; c++) m.level[c] = m.target[c]
  }
  write(m)
  m.easing = true
}
const SCALE = new Matrix4().makeScale(1 / 32, 1 / 32, 1 / 32)
const MOVE = new Matrix4()

/** Which texels hold a chunk with blocks; the outermost ring never does. How many do. */
function scan(m: ChunkMask): number {
  const t = m.target
  t.fill(0)
  const b = m.base
  if (!m.world || !b) return 0
  let n = 0
  for (const slot of m.world.chunks.values()) {
    if (!slot.blocks) continue
    const i = slot.off[0] - b[0], j = slot.off[1] - b[1], k = slot.off[2] - b[2]
    if (i < 1 || j < 1 || k < 1 || i > SIDE - 2 || j > SIDE - 2 || k > SIDE - 2) continue
    t[at(i, j, k)] = 1
    n++
  }
  m.held = n
  return n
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
    scan(m)
    m.easing = true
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
  const q = [p[0] / 32 - m.base[0], p[1] / 32 - m.base[1], p[2] / 32 - m.base[2]]
  const i0: number[] = [], f: number[] = []
  for (let a = 0; a < 3; a++) {
    const x = q[a] - 0.5
    const i = Math.floor(x)
    i0.push(i)
    f.push(smooth(0.5 - CHUNK_EDGE, 0.5 + CHUNK_EDGE, x - i))
  }
  const texel = (i: number, j: number, k: number): number => {
    const c = (v: number): number => Math.max(0, Math.min(SIDE - 1, v))
    return m.data[at(c(i), c(j), c(k))] / 255
  }
  let v = 0
  for (let dk = 0; dk < 2; dk++) for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
    const w = (di ? f[0] : 1 - f[0]) * (dj ? f[1] : 1 - f[1]) * (dk ? f[2] : 1 - f[2])
    v += w * texel(i0[0] + di, i0[1] + dj, i0[2] + dk)
  }
  const inside = v * m.on
  return 1 + (CHUNK_DIM - 1) * inside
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
