/**
 * FarCopies.tsx - terrain far away, as simplified copies of its chunks in
 * their own colours, all of them in one draw (owner, 2026-12-21: flying a
 * ship, "we don't lose ourselves after only 3 chunks of travel"). Which
 * chunks and how far are terrain/farTerrain.ts's rules; what a copy is, is
 * lib/terrain/farLod.ts.
 *
 * One mesh, one material, opaque. Its buffers are written only where the set
 * of chunks changed: a chunk that stays drawn keeps its place in them, one
 * that leaves is flattened where it lies, one that comes is added at the end,
 * and the whole is packed again only when half of it is dead or you have gone
 * FAR_REBASE_CHUNKS from where its numbers are counted from. The set changes when: you cross into another chunk, a copy comes or changes, a chunk's
 * real blocks come onto the screen or leave it, the reach is set. Each
 * rectangle is flat colour, the block's own, shaded by which way it faces.
 * No texture, no light map, no blending.
 *
 * Where the real blocks dissolve (terrain/terrainMaterial.ts groupDropped), a
 * held chunk's copy is drawn cell by cell: each cell is a drop group, and it
 * is drawn exactly when that group of real blocks is dropped, by the same
 * hash and the same distance, so one takes the other's place and nowhere is
 * there neither or both. A chunk past the field is drawn whole. Toward the
 * reach the copies darken, and past it each pixel is cut by its own distance,
 * so nothing arrives or leaves a chunk at a time. The scene's fog is not
 * applied: it is black at 300 blocks, which is where this begins to matter.
 *
 * The copies are only drawn. They take no tap, cast no wall, and are in no
 * TerrainWorld.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, FrontSide, Group, Mesh, ShaderMaterial, Vector2, Vector3 } from 'three'
import { headNow, offsetOf, terrainSession, type TerrainSession } from '../store/useTerrain'
import { othersVersion, sharedKeys } from '../store/terrainShare'
import { wantFar } from '../store/farBuild'
import { useCyberspace } from '../store/useCyberspace'
import { parseChunkKey } from '../lib/terrain/coords'
import { LOD_CELL, QUAD_BYTES, lodColour, lodEmpty, lodOf, lodQuads, quadCorners, quadCount } from '../lib/terrain/farLod'
import { TerrainWorld, type ChunkSlot } from '../lib/terrain/world'
import type { ViewAxes } from '../lib/space'
import { tvIsOn } from '../store/tvOn'
import { fieldEdge } from '../terrain/fieldRing'
import { edgeHash } from '../terrain/terrainMaterial'
import {
  FAR_DARK_END, FAR_EDGE_DIM, aheadRank, farDrawn, farLods, farOn, farQuadsMax, farReach, farReachBlocks, farStats, fullShownChanges, inFarReach, isFullShown, type KeptLod,
} from '../terrain/farTerrain'
import { STENCIL_MARK } from './shardFaces'
import { drawnAnchor, drawnScale, fieldMatrix, fieldVisible, lookCell } from './TerrainLayer'

/** How often at most the copies are picked again while the field's blocks keep changing (mining, chunks arriving). */
export const FAR_PICK_EVERY_MS = 250
/** The most chunks asked of the background at once: the nearest and those ahead. */
export const FAR_WANT_MAX = 256
/** How fast you must travel, blocks a second, for the way you go to count in what is picked first. */
export const FAR_HEADING_MIN = 4
/** How far, in chunks, you may go from the chunk the buffers' numbers are counted from before they are written afresh from where you are. */
export const FAR_REBASE_CHUNKS = 48
/** Dead rectangles (left by chunks gone) under which the buffers are never packed again. */
export const FAR_PACK_MIN = 2048
/** Floats a corner: its place (3), its cell's middle (3), its colour (3), its hash or -1 (1). */
const FLOATS = 10

const vertex = /* glsl */ `
attribute vec3 aCentre;
attribute vec3 aColour;
attribute float aHash;
uniform vec3 uYou;
uniform vec3 uLook;
uniform vec2 uEdge;
varying vec3 vField;
varying vec3 vColour;
float cheb(vec3 v) { vec3 a = abs(v); return max(a.x, max(a.y, a.z)); }
void main() {
  // A held chunk's cell: drawn exactly when its group of real blocks is dropped (terrain/terrainMaterial.ts groupDropped).
  if (aHash >= 0.0) {
    float d = min(cheb(aCentre - uYou), cheb(aCentre - uLook));
    if (!(d > uEdge.x + (uEdge.y - uEdge.x) * aHash)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  }
  vField = position;
  vColour = aColour;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragment = /* glsl */ `
uniform vec3 uYou;
uniform vec2 uEdge;
/** The reach in blocks, how bright a copy is where the real blocks end, and how bright at the reach. */
uniform vec3 uFar;
varying vec3 vField;
varying vec3 vColour;
void main() {
  float d = length(vField - uYou);
  if (d > uFar.x) discard;
  float t = smoothstep(uEdge.y, uFar.x, d);
  // Rock's untagged alpha 0: the world bloom passes it by (terrain/terrainMaterial.ts).
  gl_FragColor = vec4(vColour * mix(uFar.y, uFar.z, t), 0.0);
}
`

export function makeFarCopiesMaterial(): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uYou: { value: new Vector3() },
      uLook: { value: new Vector3() },
      uEdge: { value: new Vector2(1e9, 2e9) },
      uFar: { value: new Vector3(0, 1 - FAR_EDGE_DIM, FAR_DARK_END) },
    },
    side: FrontSide,
    // Behind the real blocks wherever the two meet for a moment (a chunk arriving): never a flicker between them.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 2,
  })
  // A face to the bloom, as rock is (scene/shardFaces.ts).
  Object.assign(m, STENCIL_MARK)
  m.name = 'terrain-far'
  return m
}

interface Buffers { mesh: Mesh; capacity: number }

function buffers(capacity: number, material: ShaderMaterial): Buffers {
  const index = new Uint32Array(capacity * 6)
  for (let q = 0; q < capacity; q++) {
    const v = q * 4, i = q * 6
    index[i] = v; index[i + 1] = v + 1; index[i + 2] = v + 2; index[i + 3] = v; index[i + 4] = v + 2; index[i + 5] = v + 3
  }
  const geo = new BufferGeometry()
  const pos = new Float32Array(capacity * 4 * 3), centre = new Float32Array(capacity * 4 * 3), colour = new Float32Array(capacity * 4 * 3), hash = new Float32Array(capacity * 4)
  geo.setAttribute('position', new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage))
  geo.setAttribute('aCentre', new BufferAttribute(centre, 3).setUsage(DynamicDrawUsage))
  geo.setAttribute('aColour', new BufferAttribute(colour, 3).setUsage(DynamicDrawUsage))
  geo.setAttribute('aHash', new BufferAttribute(hash, 1).setUsage(DynamicDrawUsage))
  geo.setIndex(new BufferAttribute(index, 1))
  geo.setDrawRange(0, 0)
  const mesh = new Mesh(geo, material)
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  mesh.name = 'terrain-far'
  mesh.raycast = () => {}
  return { mesh, capacity }
}

/** Where a drawn chunk's rectangles lie in the buffers, and what they were written from. */
interface Segment { start: number; count: number; quads: Uint8Array; cells: boolean }

interface Candidate { key: string; off: readonly [number, number, number]; kept: KeptLod; cells: boolean; rank: number; quads: Uint8Array }

/** What the copies were picked for: picked again when any of it changes. */
interface Picked { field: TerrainSession | null; ref: string; look: string; version: number; lods: number; full: number; reach: number; near: number; max: number; at: number; shared: number }

export function FarCopies({ axes }: { axes: ViewAxes }): JSX.Element {
  const holder = useRef<Group>(null)
  const material = useMemo(makeFarCopiesMaterial, [])
  const buf = useRef<Buffers | null>(null)
  buf.current ??= buffers(1024, material)
  const offsets = useRef(new Map<string, readonly [number, number, number] | null>())
  const pickedFor = useRef<Picked>({ field: null, ref: '', look: '', version: -1, lods: -1, full: -1, reach: -1, near: -1, max: -1, at: 0, shared: -1 })
  /** The chunk the buffers' numbers are counted from, the chunks written in them, how far they are written, and how much of that is dead. */
  const base = useRef<[number, number, number] | null>(null)
  const segs = useRef(new Map<string, Segment>())
  const used = useRef(0)
  const dead = useRef(0)
  const where = useRef<{ head: unknown; field: unknown; you: [number, number, number]; chunk: [number, number, number]; chunkKey: string }>({ head: null, field: null, you: [0, 0, 0], chunk: [NaN, NaN, NaN], chunkKey: '' })
  const placed = useRef<{ anchor: unknown; zoom: number; axes: unknown; chunk: unknown; field: unknown }>({ anchor: null, zoom: NaN, axes: null, chunk: null, field: null })
  /** Where you were and when, for the way you travel. */
  const moved = useRef<{ at: [number, number, number]; t: number; heading: [number, number, number] | null }>({ at: [NaN, 0, 0], t: 0, heading: null })

  useEffect(() => () => {
    const b = buf.current
    if (b) { b.mesh.removeFromParent(); b.mesh.geometry.dispose() }
    material.dispose()
    wantFar(null, [])
    farDrawn.keys = new Set(); farDrawn.version++
  }, [material])

  useFrame(() => {
    const h = holder.current
    let b = buf.current!
    if (!h) return
    if (b.mesh.parent !== h) h.add(b.mesh)
    const s = terrainSession
    const cs = useCyberspace.getState()
    const zoom = drawnScale()
    const p = pickedFor.current
    if (!s || !farOn() || !fieldVisible(s, cs.plane, zoom, tvIsOn())) {
      h.visible = false
      if (farDrawn.keys.size) { farDrawn.keys = new Set(); farDrawn.version++; p.ref = '' }
      if (!s || !farOn()) wantFar(null, [])
      return
    }
    if (p.field !== s) {
      // Another field (identity, plane, far away): none of the old one's copies stand.
      farLods.clear(); offsets.current.clear()
      p.field = s; p.version = -1; p.ref = ''; placed.current.anchor = null
      base.current = null; segs.current.clear(); used.current = 0; dead.current = 0
    }
    const now = performance.now()
    const head = headNow()
    const w = where.current
    if (head !== w.head || s !== w.field) {
      w.head = head; w.field = s
      const o = offsetOf(s, head)
      w.you[0] = o[0] + 0.5; w.you[1] = o[1] + 0.5; w.you[2] = o[2] + 0.5
      const c = TerrainWorld.chunkOf(o[0], o[1], o[2])
      if (c[0] !== w.chunk[0] || c[1] !== w.chunk[1] || c[2] !== w.chunk[2]) { w.chunk = c; w.chunkKey = c.join(',') }
    }
    const you = w.you
    // The way you travel, from where you were half a second ago.
    const mv = moved.current
    if (Number.isNaN(mv.at[0])) { mv.at = [you[0], you[1], you[2]]; mv.t = now }
    else if (now - mv.t >= 500) {
      const d: [number, number, number] = [you[0] - mv.at[0], you[1] - mv.at[1], you[2] - mv.at[2]]
      const len = Math.hypot(d[0], d[1], d[2]), speed = len / ((now - mv.t) / 1000)
      mv.heading = speed >= FAR_HEADING_MIN && len > 0 ? [d[0] / len, d[1] / len, d[2] / len] : null
      mv.at = [you[0], you[1], you[2]]; mv.t = now
    }
    const look = lookCell(s)
    const lookKey = look ? TerrainWorld.chunkOf(look[0], look[1], look[2]).join(',') : ''
    const c = w.chunk
    const [near, far] = fieldEdge()
    const reach = farReach(), max = farQuadsMax()
    const others = othersVersion()
    const moving = s.version !== p.version || farLods.changes !== p.lods || fullShownChanges() !== p.full || others !== p.shared
    const changed = w.chunkKey !== p.ref || lookKey !== p.look || reach !== p.reach || near !== p.near || max !== p.max || (moving && now - p.at >= FAR_PICK_EVERY_MS)
    if (changed) {
      const t0 = performance.now()
      p.ref = w.chunkKey; p.look = lookKey; p.reach = reach; p.near = near; p.max = max; p.version = s.version; p.full = fullShownChanges(); p.shared = others; p.at = now
      const shared = sharedKeys()
      // The chunks the field holds: each one's copy from its real blocks, made again when they change.
      const held = new Map<string, ChunkSlot>()
      for (const slot of s.world.chunks.values()) {
        if (!slot.blocks) continue
        held.set(slot.key, slot)
        if (!farLods.fresh(slot.key, slot.version)) {
          const lod = lodOf(slot.blocks)
          farLods.note(slot.key, lodEmpty(lod) ? null : lod, slot.version)
        }
      }
      const list: Candidate[] = []
      const missing: Array<{ key: string; rank: number }> = []
      const seen = new Set<string>()
      const consider = (key: string, slot: ChunkSlot | undefined, mine: boolean): void => {
        if (seen.has(key)) return
        seen.add(key)
        const off = slot ? slot.off : offsetOfKey(s, key)
        if (!off) return
        const d: [number, number, number] = [off[0] - c[0], off[1] - c[1], off[2] - c[2]]
        if (!inFarReach(d, reach)) return
        const rank = aheadRank(d, mv.heading)
        const kept = farLods.get(key)
        if (!kept) { if (mine && !slot) missing.push({ key, rank }); return }
        if (!kept.lod) return
        // A held chunk whose real blocks are all on screen: cell by cell. Otherwise whole.
        const cells = !!slot && isFullShown(slot)
        const quads = cells ? (kept.cells ??= lodQuads(kept.lod, false)) : (kept.merged ??= lodQuads(kept.lod, true))
        list.push({ key, off, kept, cells, rank, quads })
      }
      for (const slot of held.values()) consider(slot.key, slot, false)
      for (const key of s.surveyedKeys) consider(key, undefined, !s.unknown.has(key))
      for (const key of shared) consider(key, undefined, false)
      list.sort((x, y) => x.rank - y.rank)
      missing.sort((x, y) => x.rank - y.rank)
      wantFar(s, missing.slice(0, FAR_WANT_MAX).map((m) => m.key))
      // As many as the cap allows, the nearest first.
      let total = 0, n = 0
      for (; n < list.length; n++) {
        const q = quadCount(list[n].quads)
        if (total + q > max && n > 0) break
        total += q
      }
      list.length = n
      // Counted from a chunk that stays put while you fly: only what changed is written.
      let bs = base.current
      let whole = !bs || Math.max(Math.abs(c[0] - bs[0]), Math.abs(c[1] - bs[1]), Math.abs(c[2] - bs[2])) > FAR_REBASE_CHUNKS
      if (whole) bs = base.current = [c[0], c[1], c[2]]
      const sg = segs.current
      const wanted = new Map<string, Candidate>()
      for (const k of list) wanted.set(k.key, k)
      // What is written and no longer wanted as it is (gone, changed, or drawn the other way), and what is new.
      let leaving = 0, coming = 0
      for (const [key, seg] of sg) { const k = wanted.get(key); if (!k || k.quads !== seg.quads || k.cells !== seg.cells) leaving += seg.count }
      for (const k of list) { const seg = sg.get(k.key); if (!seg || seg.quads !== k.quads || seg.cells !== k.cells) coming += quadCount(k.quads) }
      if (!whole && dead.current + leaving > Math.max(FAR_PACK_MIN, used.current / 2)) whole = true
      const need = whole ? total : used.current + coming
      if (need > b.capacity) {
        let capacity = b.capacity
        while (capacity < need) capacity *= 2
        b.mesh.removeFromParent(); b.mesh.geometry.dispose()
        b = buf.current = buffers(capacity, material)
        h.add(b.mesh)
        placed.current.anchor = null
        whole = true
      }
      let lo = Infinity, hi = 0, written = 0
      if (whole) {
        sg.clear()
        let at = 0
        for (const k of list) { const n2 = writeChunk(b, k, bs!, at); sg.set(k.key, { start: at, count: n2, quads: k.quads, cells: k.cells }); at += n2 }
        used.current = at; dead.current = 0
        lo = 0; hi = at; written = at
      } else {
        for (const [key, seg] of [...sg]) {
          const k = wanted.get(key)
          if (k && k.quads === seg.quads && k.cells === seg.cells) continue
          flatten(b, seg.start, seg.count)
          lo = Math.min(lo, seg.start); hi = Math.max(hi, seg.start + seg.count)
          dead.current += seg.count
          sg.delete(key)
        }
        for (const k of list) {
          if (sg.has(k.key)) continue
          const at = used.current
          const n2 = writeChunk(b, k, bs!, at)
          sg.set(k.key, { start: at, count: n2, quads: k.quads, cells: k.cells })
          used.current = at + n2
          lo = Math.min(lo, at); hi = Math.max(hi, at + n2); written += n2
        }
      }
      if (hi > lo) upload(b, lo, hi)
      b.mesh.geometry.setDrawRange(0, used.current * 6)
      farStats.written = written; farStats.whole = whole ? farStats.whole + 1 : farStats.whole; farStats.picks++
      const keys = new Set(list.map((k) => k.key))
      farDrawn.keys = keys; farDrawn.version++
      p.lods = farLods.changes
      farStats.chunks = list.length; farStats.quads = total; farStats.triangles = total * 2; farStats.missing = missing.length; farStats.kept = farLods.size
      farStats.bytes = used.current * (4 * FLOATS * 4 + 6 * 4)
      farStats.buildMs = performance.now() - t0
    }
    h.visible = b.mesh.geometry.drawRange.count > 0
    if (!h.visible) return
    // The copies' frame: the field's, from the corner of the chunk their numbers are counted from, placed again when the anchor, zoom, axes or that chunk change.
    const r = base.current ?? c
    const a = drawnAnchor()
    const pl = placed.current
    if (a !== pl.anchor || zoom !== pl.zoom || axes !== pl.axes || r !== pl.chunk || s !== pl.field) {
      pl.anchor = a; pl.zoom = zoom; pl.axes = axes; pl.chunk = r; pl.field = s
      fieldMatrix(s, axes, zoom, b.mesh.matrix, [32 * r[0], 32 * r[1], 32 * r[2]])
      b.mesh.matrixWorldNeedsUpdate = true
    }
    const u = material.uniforms
    ;(u.uYou.value as Vector3).set(you[0] - 32 * r[0], you[1] - 32 * r[1], you[2] - 32 * r[2])
    const l = look ?? you
    ;(u.uLook.value as Vector3).set(l[0] - 32 * r[0], l[1] - 32 * r[1], l[2] - 32 * r[2])
    ;(u.uEdge.value as Vector2).set(near, far)
    ;(u.uFar.value as Vector3).set(farReachBlocks(), 1 - FAR_EDGE_DIM, FAR_DARK_END)
  })

  /** A chunk key's offset in the field (chunks), kept; null when it is another plane's or too far to hold as numbers. */
  function offsetOfKey(s: TerrainSession, key: string): readonly [number, number, number] | null {
    const had = offsets.current.get(key)
    if (had !== undefined) return had
    const base = parseChunkKey(key)
    let off: [number, number, number] | null = null
    if (base && base.plane === s.plane) {
      const o = s.world.origin
      const d = [base.x - o.x, base.y - o.y, base.z - o.z].map((v) => v / 32n)
      if (d.every((v) => v >= -(1n << 25n) && v <= 1n << 25n)) off = [Number(d[0]), Number(d[1]), Number(d[2])]
    }
    offsets.current.set(key, off)
    return off
  }

  return <group ref={holder} name="terrain-far-holder" />
}

const corner: number[] = new Array<number>(12)
const rgb: number[] = [0, 0, 0]

/** One chunk's rectangles written into the buffers from rectangle `start` on, in blocks from the corner of chunk `c`; how many. */
function writeChunk(b: Buffers, k: Candidate, c: readonly number[], start: number): number {
  const geo = b.mesh.geometry
  const P = geo.getAttribute('position').array as Float32Array, C = geo.getAttribute('aCentre').array as Float32Array, K = geo.getAttribute('aColour').array as Float32Array, H = geo.getAttribute('aHash').array as Float32Array
  const ox = 32 * (k.off[0] - c[0]), oy = 32 * (k.off[1] - c[1]), oz = 32 * (k.off[2] - c[2])
  const gx = k.off[0] * (32 / LOD_CELL), gy = k.off[1] * (32 / LOD_CELL), gz = k.off[2] * (32 / LOD_CELL)
  const q = k.quads, n = quadCount(q)
  let v = start * 4
  for (let i = 0; i < n; i++) {
    const o = i * QUAD_BYTES
    quadCorners(q, i, corner)
    lodColour(q[o + 6], q[o], rgb)
    const cx = q[o + 1], cy = q[o + 2], cz = q[o + 3]
    // A cell of a held chunk carries its group's hash; a whole chunk's rectangle is always drawn.
    const hv = k.cells ? edgeHash(gx + cx, gy + cy, gz + cz) : -1
    const mx = ox + (cx + 0.5) * LOD_CELL, my = oy + (cy + 0.5) * LOD_CELL, mz = oz + (cz + 0.5) * LOD_CELL
    for (let j = 0; j < 4; j++, v++) {
      P[v * 3] = ox + corner[j * 3]; P[v * 3 + 1] = oy + corner[j * 3 + 1]; P[v * 3 + 2] = oz + corner[j * 3 + 2]
      C[v * 3] = mx; C[v * 3 + 1] = my; C[v * 3 + 2] = mz
      K[v * 3] = rgb[0]; K[v * 3 + 1] = rgb[1]; K[v * 3 + 2] = rgb[2]
      H[v] = hv
    }
  }
  return n
}

/** A chunk gone from the set: its rectangles flattened to nothing where they lie (every corner at one point, always drawn nowhere). */
function flatten(b: Buffers, start: number, count: number): void {
  const P = b.mesh.geometry.getAttribute('position').array as Float32Array, H = b.mesh.geometry.getAttribute('aHash').array as Float32Array
  P.fill(0, start * 12, (start + count) * 12)
  H.fill(-1, start * 4, (start + count) * 4)
}

/** The rectangles from `lo` to `hi` sent to the GPU: one range an attribute. */
function upload(b: Buffers, lo: number, hi: number): void {
  const geo = b.mesh.geometry
  for (const name of ['position', 'aCentre', 'aColour', 'aHash']) {
    const a = geo.getAttribute(name) as BufferAttribute
    a.clearUpdateRanges(); a.addUpdateRange(lo * 4 * a.itemSize, (hi - lo) * 4 * a.itemSize); a.needsUpdate = true
  }
}
