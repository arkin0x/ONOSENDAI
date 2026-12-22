/**
 * FarCopies.tsx - terrain far away, as simplified copies of its chunks in
 * their own colours, all of them in one draw (owner, 2026-12-21: flying a
 * ship, "we don't lose ourselves after only 3 chunks of travel"). Which
 * chunks and how far are terrain/farTerrain.ts's rules; what a copy is, is
 * lib/terrain/farLod.ts.
 *
 * One set of buffers, written only where the set
 * of chunks changed: a chunk that stays drawn keeps its place in them, one
 * that leaves is flattened where it lies, one that comes is added at the end,
 * and the whole is packed again only when half of it is dead or you have gone
 * FAR_REBASE_CHUNKS from where its numbers are counted from. The set changes when: you cross into another chunk, a copy comes or changes, a chunk's
 * real blocks come onto the screen or leave it, the reach is set. Each
 * rectangle is flat colour, the block's own, shaded by which way it faces.
 * No texture, no light map.
 *
 * Where the real blocks dissolve (terrain/terrainMaterial.ts groupDropped), a
 * held chunk's copy is drawn cell by cell: each cell is a drop group, and it
 * is drawn exactly when that group of real blocks is dropped, by the same
 * hash and the same distance, so one takes the other's place and nowhere is
 * there neither or both. A chunk past the field is drawn whole. The scene's
 * fog is not applied: it is black at 300 blocks, which is where this begins to
 * matter.
 *
 * NOTHING IS EVER CUT, AND NOTHING POPS (owner, 2026-12-22; the numbers are
 * terrain/farTerrain.ts FAR_FADE_SHARE's). Toward the reach the copies darken
 * a little and go clear, each pixel by its own distance, over whatever is
 * behind them. So there are two kinds of chunk, told apart as you go:
 *   solid   all of it nearer than the fade, and long since come: opaque, drawn
 *           after the real blocks (FAR_SOLID_ORDER), nearest first, so what the
 *           blocks hide is not shaded for nothing
 *   fading  reaching into the fade, or coming, or leaving: blended, after the
 *           sky (the Black Sun, the nebulas), in two draws. Its depth first,
 *           then its colour at that depth, so a pixel is blended once and no
 *           hill shows through the one in front. Past the fade nothing.
 * A chunk's finer copy (lib/terrain/fineLod.ts) comes over the plain one, which then leaves over it: neither lays its
 * depth meanwhile, so what is behind them never shows through.
 * What is drawn later (the dots, lines, marks) tests against both as before.
 *
 * The copies are only drawn. They take no tap, cast no wall, and are in no
 * TerrainWorld.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, FrontSide, Group, Mesh, OneMinusSrcAlphaFactor, ShaderMaterial, Sphere, SrcAlphaFactor, Vector2, Vector3, ZeroFactor } from 'three'
import { headNow, offsetOf, terrainSession, type TerrainSession } from '../store/useTerrain'
import { othersVersion, sharedKeys } from '../store/terrainShare'
import { wantFar } from '../store/farBuild'
import { useCyberspace } from '../store/useCyberspace'
import { parseChunkKey } from '../lib/terrain/coords'
import { FACE_AXES, LOD_CELL, QUAD_BYTES, blocksSum, lodColour, lodEmpty, lodOf, lodQuads, quadCorners, quadCount } from '../lib/terrain/farLod'
import { TerrainWorld, type ChunkSlot } from '../lib/terrain/world'
import type { ViewAxes } from '../lib/space'
import { tvIsOn } from '../store/tvOn'
import { fieldEdge, ringEdge } from '../terrain/fieldRing'
import { ahead, chunkMode, chunkRank, fineWanted } from '../terrain/ahead'
import { FINE_BYTES, FINE_CELL, FINE_CORNER } from '../lib/terrain/fineLod'
import { Room, type Gap } from '../terrain/room'
import { fineAsync } from '../lib/terrain/blocksClient'
import { touchScreen } from './renderBudget'
import { edgeHash } from '../terrain/terrainMaterial'
import {
  FAR_COME_MS, FAR_DARK_END, FAR_EDGE_DIM, FINE_MAX_MOUSE, FINE_MAX_TOUCH, aheadRank, farBand, farCome, farDrawn, farFadeStart, farLeaving, farLods, farOn, farQuadsMax, farReach, farReachBlocks, farStats, farTurn, fullShownChanges, inFarReach, isFullShown, type KeptLod,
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
/** The same while copies come a few at a time (terrain/ahead.ts chunkMode): written afresh is all of them sent in one frame, and a place is still true to a two-thousandth of a block this far out. */
const REBASE_SELDOM = 256
/** Dead rectangles (left by chunks gone) under which the buffers are never packed again. */
export const FAR_PACK_MIN = 2048
/** Room taken when they grow: this much more than is needed, in steps of so many rectangles. */
const GROW_SPARE = 1.25
const GROW_STEP = 4096
/** A touch screen takes the room of a full load, and of what is leaving, at the start (16 MB, what it grew to): growing in flight would be a frame lost. */
const TOUCH_ROOM = 18 * GROW_STEP
/** Copies filling less of the room than this wait for a place in it; more, and it grows. */
const WAIT_FILL = 0.85
/** Floats a corner: its place (3), its cell's middle (3), its colour (3), its hash or -1 (1), its time (1; farTerrain.ts farCome). */
const FLOATS = 11
/** Where the copies begin to darken while the real blocks reach further ahead (terrain/ahead.ts): the blocks' own fog has them as dark there. */
const FINE_DARK = 96
/** The solid copies' order among the opaque things: after the real blocks (0). */
export const FAR_SOLID_ORDER = 0.1
/** The fading ones', their depth then their colour: after the sky and the solid shards (0), before the far boxes (0.5) and all that is drawn over terrain. */
export const FAR_DEPTH_ORDER = 0.2
export const FAR_FADING_ORDER = 0.25
/** How far you go, in blocks, before the chunks are told apart again, solid or fading: the solid ones are that much nearer than the fade. */
export const FAR_SPLIT_EVERY = 6

const vertex = /* glsl */ `
attribute vec3 aCentre;
attribute vec3 aColour;
attribute float aHash;
attribute float aTime;
uniform float uNow;
uniform vec3 uYou;
uniform vec3 uLook;
uniform vec2 uEdge;
varying vec3 vField;
varying vec3 vColour;
varying float vCome;
// The depth and the colour of a fading copy are two draws of one place: the same to the last bit.
invariant gl_Position;
float cheb(vec3 v) { vec3 a = abs(v); return max(a.x, max(a.y, a.z)); }
void main() {
  // A held chunk's cell: drawn exactly when its group of real blocks is dropped (terrain/terrainMaterial.ts groupDropped).
  if (aHash >= 0.0) {
    float d = min(cheb(aCentre - uYou), cheb(aCentre - uLook));
    if (!(d > uEdge.x + (uEdge.y - uEdge.x) * aHash)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  }
  vField = position;
  vColour = aColour;
  // How far it has come, or how much of it has left (terrain/farTerrain.ts farCome).
  vCome = aTime == 0.0 ? 1.0 : aTime > 0.0 ? smoothstep(0.0, 1.0, (uNow - aTime) * COME) : 1.0 - smoothstep(0.0, 1.0, (uNow + aTime) * COME);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragment = /* glsl */ `
uniform vec3 uYou;
uniform vec2 uEdge;
/** The reach in blocks, how bright a copy is where the real blocks end, and how bright at the reach; and where it begins to go clear. */
uniform vec3 uFar;
uniform float uClear;
/** Where they begin to darken. */
uniform float uDark;
varying vec3 vField;
varying vec3 vColour;
varying float vCome;
void main() {
  float d = length(vField - uYou);
#ifdef FADING
  float solid = (1.0 - smoothstep(uClear, uFar.x, d)) * vCome;
  if (solid < 0.002) discard;
#endif
#ifdef DEPTH_ONLY
  gl_FragColor = vec4(0.0);
#else
  float t = smoothstep(uDark, uFar.x, d);
  vec3 c = vColour * mix(uFar.y, uFar.z, t);
#ifdef FADING
  gl_FragColor = vec4(c, solid);
#else
  // Rock's untagged alpha 0: the world bloom passes it by (terrain/terrainMaterial.ts).
  gl_FragColor = vec4(c, 0.0);
#endif
#endif
}
`

export interface FarMaterials { solid: ShaderMaterial; depth: ShaderMaterial; fading: ShaderMaterial; uniforms: ShaderMaterial['uniforms']; dispose(): void }

/** The copies' three materials, on one set of uniforms. */
export function makeFarCopiesMaterials(): FarMaterials {
  const uniforms: ShaderMaterial['uniforms'] = {
    uYou: { value: new Vector3() },
    uLook: { value: new Vector3() },
    uEdge: { value: new Vector2(1e9, 2e9) },
    uFar: { value: new Vector3(0, 1 - FAR_EDGE_DIM, FAR_DARK_END) },
    uClear: { value: 0 },
    uDark: { value: 0 },
    uNow: { value: 0 },
  }
  const make = (name: string, defines: Record<string, unknown>, more: ConstructorParameters<typeof ShaderMaterial>[0]): ShaderMaterial => {
    const m = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      defines: { COME: (1000 / FAR_COME_MS).toFixed(4), ...defines },
      side: FrontSide,
      // Behind the real blocks wherever the two meet for a moment (a chunk arriving): never a flicker between them.
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 2,
      ...more,
    })
    m.uniforms = uniforms
    m.name = name
    return m
  }
  const solid = make('terrain-far', {}, {})
  const depth = make('terrain-far-depth', { FADING: '', DEPTH_ONLY: '' }, { transparent: true, colorWrite: false })
  const fading = make('terrain-far-fading', { FADING: '' }, {
    transparent: true,
    // Its depth is there already.
    depthWrite: false,
    // Over what is behind; the alpha there (the bloom's tag) dimmed by as much as the copy hides, as the far boxes do.
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
  })
  // Faces to the bloom, as rock is (scene/shardFaces.ts).
  Object.assign(solid, STENCIL_MARK); Object.assign(fading, STENCIL_MARK)
  return { solid, depth, fading, uniforms, dispose: () => { solid.dispose(); depth.dispose(); fading.dispose() } }
}

/** The buffers all three draws share; `solid` and `fading` each draw the rectangles their own index names. */
interface Buffers { group: Group; solid: Mesh; depth: Mesh; fading: Mesh; geometry: BufferGeometry; faded: BufferGeometry; /** `faded`'s own, only as far as those that lay their depth first. */ deep: BufferGeometry; capacity: number }

/** The six corners of every rectangle in turn: what an index is copied from. */
let sixes = new Uint32Array(0)
function sixesFor(capacity: number): Uint32Array {
  if (sixes.length >= capacity * 6) return sixes
  const index = new Uint32Array(capacity * 6)
  for (let q = 0; q < capacity; q++) {
    const v = q * 4, i = q * 6
    index[i] = v; index[i + 1] = v + 1; index[i + 2] = v + 2; index[i + 3] = v; index[i + 4] = v + 2; index[i + 5] = v + 3
  }
  return (sixes = index)
}

const WRITTEN = [['position', 3], ['aCentre', 3], ['aColour', 3], ['aHash', 1], ['aTime', 1]] as const

function buffers(capacity: number, m: FarMaterials): Buffers {
  const geometry = new BufferGeometry(), faded = new BufferGeometry(), deep = new BufferGeometry()
  for (const [name, size] of WRITTEN) {
    const a = new BufferAttribute(new Float32Array(capacity * 4 * size), size).setUsage(DynamicDrawUsage)
    // Its first sending is all of it: what was asked for before that is done, and would be sent again.
    a.onUpload(() => { a.clearUpdateRanges() })
    geometry.setAttribute(name, a); faded.setAttribute(name, a); deep.setAttribute(name, a)
  }
  for (const g of [geometry, faded]) { g.setIndex(new BufferAttribute(new Uint32Array(capacity * 6), 1).setUsage(DynamicDrawUsage)); g.setDrawRange(0, 0) }
  deep.setIndex(faded.index); deep.setDrawRange(0, 0)
  // They are never culled, but three asks every mesh it sorts for its ball, and would make it from every corner there is room for.
  for (const g of [geometry, faded, deep]) g.boundingSphere = new Sphere(new Vector3(), 1e6)
  const mesh = (g: BufferGeometry, material: ShaderMaterial, order: number): Mesh => {
    const o = new Mesh(g, material)
    o.frustumCulled = false
    o.matrixAutoUpdate = false
    o.name = material.name
    o.renderOrder = order
    o.raycast = () => {}
    return o
  }
  const solid = mesh(geometry, m.solid, FAR_SOLID_ORDER), depth = mesh(deep, m.depth, FAR_DEPTH_ORDER), fading = mesh(faded, m.fading, FAR_FADING_ORDER)
  const group = new Group()
  group.matrixAutoUpdate = false
  group.add(solid, depth, fading)
  return { group, solid, depth, fading, geometry, faded, deep, capacity }
}

function dropBuffers(b: Buffers): void {
  b.group.removeFromParent(); b.geometry.dispose(); b.faded.dispose(); b.deep.dispose()
}

/** Where a drawn chunk's rectangles lie in the buffers, and what they were written from. */
interface Segment { start: number; count: number; quads: Uint8Array; cells: boolean; /** `quads` are the finer copy's (lib/terrain/fineLod.ts). */ fine: boolean; off: readonly [number, number, number]; time: number; fading: boolean; /** Coming or leaving over the chunk's other copy. */ over: boolean }

interface Candidate { key: string; off: readonly [number, number, number]; kept: KeptLod; cells: boolean; fine: boolean; rank: number; quads: Uint8Array }

/** The key a chunk's finer copy is drawn under, and the chunk's other copy's key, from either. */
const fineKey = (key: string): string => `${key}|f`
const otherKey = (key: string): string => (key.endsWith('|f') ? key.slice(0, -2) : `${key}|f`)
/** How many rectangles are drawn for a list of either kind. */
const countOf = (k: { quads: Uint8Array; fine: boolean }): number => (k.fine ? k.quads.length / FINE_BYTES : quadCount(k.quads))

/** What the copies were picked for: picked again when any of it changes. */
interface Picked { field: TerrainSession | null; ref: string; look: string; version: number; lods: number; full: number; reach: number; near: number; max: number; at: number; shared: number }

export function FarCopies({ axes }: { axes: ViewAxes }): JSX.Element {
  const holder = useRef<Group>(null)
  const material = useMemo(makeFarCopiesMaterials, [])
  const buf = useRef<Buffers | null>(null)
  const fineMax = useMemo(() => (touchScreen() ? FINE_MAX_TOUCH : FINE_MAX_MOUSE), [])
  /** The held chunks whose finer copy is being made. */
  const fining = useRef(new Set<string>())
  buf.current ??= buffers(touchScreen() && !chunkMode.old ? TOUCH_ROOM : 1024, material)
  /** The buffers the GPU was given last. */
  const warm = useRef<Buffers | null>(null)
  const offsets = useRef(new Map<string, readonly [number, number, number] | null>())
  /** The chunks drawn whole in real blocks, with no copy, as last picked. */
  const stood = useRef(new Set<string>())
  const pickedFor = useRef<Picked>({ field: null, ref: '', look: '', version: -1, lods: -1, full: -1, reach: -1, near: -1, max: -1, at: 0, shared: -1 })
  /** The chunk the buffers' numbers are counted from, the chunks written in them, how far they are written, and how much of that is dead. */
  const base = useRef<[number, number, number] | null>(null)
  const segs = useRef(new Map<string, Segment>())
  /** The chunks let go and not yet all gone, by key: written where they were until they are. */
  const going = useRef(new Map<string, Segment>())
  /** Where the chunks were last told apart (solid or fading), and whether they must be again. */
  const split = useRef<{ at: [number, number, number]; due: boolean; until: number }>({ at: [NaN, 0, 0], due: true, until: 0 })
  /** The reach drawn now, in blocks: it goes to a new one over FAR_COME_MS. And when the last frame was. */
  const drawn = useRef({ reach: 0, t: 0 })
  /** Where the chunks lie in the buffers, and the gaps between them. */
  const room = useRef(new Room())
  const where = useRef<{ head: unknown; field: unknown; you: [number, number, number]; chunk: [number, number, number]; chunkKey: string }>({ head: null, field: null, you: [0, 0, 0], chunk: [NaN, NaN, NaN], chunkKey: '' })
  const placed = useRef<{ anchor: unknown; zoom: number; axes: unknown; chunk: unknown; field: unknown }>({ anchor: null, zoom: NaN, axes: null, chunk: null, field: null })
  /** Where you were and when, for the way you travel. */
  const moved = useRef<{ at: [number, number, number]; t: number; heading: [number, number, number] | null }>({ at: [NaN, 0, 0], t: 0, heading: null })

  useEffect(() => () => {
    const b = buf.current
    if (b) dropBuffers(b)
    material.dispose()
    farBand.start = farBand.end = Infinity
    wantFar(null, [])
    farDrawn.keys = new Set(); farDrawn.version++
  }, [material])

  useFrame(() => {
    const h = holder.current
    let b = buf.current!
    if (!h) return
    if (b.group.parent !== h) h.add(b.group)
    if (warm.current !== b && !chunkMode.old) {
      // Drawn once with nothing in them, so that all their room goes to the GPU now and never in flight.
      warm.current = b
      h.visible = b.solid.visible = b.depth.visible = b.fading.visible = true
      return
    }
    const s = terrainSession
    const cs = useCyberspace.getState()
    const zoom = drawnScale()
    const p = pickedFor.current
    if (!s || !farOn() || !fieldVisible(s, cs.plane, zoom, tvIsOn())) {
      h.visible = false
      farBand.start = farBand.end = Infinity
      if (farDrawn.keys.size) { farDrawn.keys = new Set(); farDrawn.version++; p.ref = '' }
      if (!s || !farOn()) wantFar(null, [])
      return
    }
    if (p.field !== s) {
      // Another field (identity, plane, far away): none of the old one's copies stand.
      farLods.clear(); offsets.current.clear()
      p.field = s; p.version = -1; p.ref = ''; placed.current.anchor = null
      base.current = null; segs.current.clear(); going.current.clear(); room.current.reset(); split.current.due = true; drawn.current.reach = 0
    }
    const now = performance.now(), sec = now / 1000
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
    // Leaning ahead: picked again as that turns, and every half chunk, as the field is.
    const lookKey = look ? TerrainWorld.chunkOf(look[0], look[1], look[2]).join(',') : ahead.on ? `${ahead.version}|${Math.floor(you[0] / 16)},${Math.floor(you[1] / 16)},${Math.floor(you[2] / 16)}` : ''
    const c = w.chunk
    const [near, far] = fieldEdge(), ring = ringEdge()[1]
    const reach = farReach(), max = farQuadsMax()
    const others = othersVersion()
    // A reach set anew is gone to, never jumped to; the first is simply there.
    const dr = drawn.current, to = farReachBlocks()
    if (dr.reach === 0) dr.reach = to
    else if (dr.reach !== to) {
      const step = (Math.max(dr.reach, to) / FAR_COME_MS) * Math.min(100, now - dr.t)
      dr.reach = dr.reach < to ? Math.min(to, dr.reach + step) : Math.max(to, dr.reach - step)
      split.current.due = true
    }
    dr.t = now
    // Those let go a while ago are gone: what they took is room for others.
    const gs = going.current
    /** What was written this frame, to be sent. */
    const sent: Gap[] = []
    const rm = room.current
    if (gs.size) for (const [key, seg] of gs) {
      if (farCome(seg.time, sec) > 0) continue
      // In neither index from now on (splitChunks): nothing to write.
      rm.give(seg.start, seg.count)
      gs.delete(key)
      split.current.due = true
    }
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
          const sum = blocksSum(slot.blocks)
          // Made in the background from these very blocks: nothing to make, write or send again.
          if (chunkMode.old || !farLods.stands(slot.key, slot.version, sum)) {
            const lod = lodOf(slot.blocks)
            farLods.note(slot.key, lodEmpty(lod) ? null : lod, slot.version, sum)
          }
        }
      }
      const list: Candidate[] = []
      const missing: Array<{ key: string; rank: number; fine?: boolean }> = []
      const finer: Array<{ c: Candidate; slot: ChunkSlot | undefined; mine: boolean; rank: number }> = []
      const whole2 = new Set<string>()
      const seen = new Set<string>()
      const consider = (key: string, slot: ChunkSlot | undefined, mine: boolean): void => {
        if (seen.has(key)) return
        seen.add(key)
        const off = slot ? slot.off : offsetOfKey(s, key)
        if (!off) return
        const d: [number, number, number] = [off[0] - c[0], off[1] - c[1], off[2] - c[2]]
        if (!inFarReach(d, reach)) return
        const rank = ahead.on ? chunkRank(off) : aheadRank(d, mv.heading)
        const kept = farLods.get(key)
        if (!kept) { if (mine && !slot) missing.push({ key, rank }); return }
        if (!kept.lod) return
        // Leaning ahead its real blocks are drawn whole: no copy at all.
        if (ahead.on && slot && isFullShown(slot)) { whole2.add(key); return }
        // A held chunk whose real blocks are all on screen: cell by cell. Otherwise whole.
        const cells = !!slot && isFullShown(slot)
        const quads = cells ? (kept.cells ??= lodQuads(kept.lod, false)) : (kept.merged ??= lodQuads(kept.lod, true))
        const cand: Candidate = { key, off, kept, cells, fine: false, rank, quads }
        list.push(cand)
        const fr = ahead.on ? fineWanted(off, segs.current.has(fineKey(key))) : null
        if (fr !== null) finer.push({ c: cand, slot, mine, rank: fr })
      }
      for (const slot of held.values()) consider(slot.key, slot, false)
      for (const key of s.surveyedKeys) consider(key, undefined, !s.unknown.has(key))
      for (const key of shared) consider(key, undefined, false)
      // The finer copy in place of the other for the few nearest the way ahead; not made yet, it is asked for.
      finer.sort((x, y) => x.rank - y.rank)
      let fines = 0, fineQuads = 0
      for (const f of finer.slice(0, fineMax)) {
        const k = f.c.kept, was = f.c.rank
        // What it has is of the blocks as they are now, or it has none (terrain/farTerrain.ts noteFine).
        if (!k.fine) {
          if (f.slot) askFine(f.slot, k)
          else if (f.mine && !k.noFine) missing.push({ key: f.c.key, rank: was, fine: true })
        }
        if (!k.fine || k.fine.length === 0) continue
        f.c.key = fineKey(f.c.key); f.c.fine = true; f.c.quads = k.fine
        fines++; fineQuads += countOf(f.c)
      }
      farStats.fine = fines; farStats.fineQuads = fineQuads
      list.sort((x, y) => x.rank - y.rank)
      missing.sort((x, y) => x.rank - y.rank)
      wantFar(s, missing.slice(0, FAR_WANT_MAX).map((m) => (ahead.on ? m : { key: m.key })))
      // As many as the cap allows, the nearest first.
      let total = 0, n = 0, fineIn = 0
      for (; n < list.length; n++) {
        const q = countOf(list[n])
        if (!list[n].fine && total - fineIn + q > max && n > 0) break
        total += q
        if (list[n].fine) fineIn += q
      }
      list.length = n
      // Counted from a chunk that stays put while you fly: only what changed is written.
      let bs = base.current
      let whole = !bs || Math.max(Math.abs(c[0] - bs[0]), Math.abs(c[1] - bs[1]), Math.abs(c[2] - bs[2])) > (chunkMode.old ? FAR_REBASE_CHUNKS : REBASE_SELDOM)
      if (whole) bs = base.current = [c[0], c[1], c[2]]
      const sg = segs.current
      // Nothing written yet: written as all that comes is, a few at a time.
      if (whole && !chunkMode.old && sg.size === 0 && gs.size === 0) { whole = false; rm.reset() }
      const wanted = new Map<string, Candidate>()
      for (const k of list) wanted.set(k.key, k)
      // What is written and no longer wanted as it is (gone, changed, or drawn the other way), and what is new.
      const then = rm.copy()
      for (const [key, seg] of sg) { const k = wanted.get(key); if (k && (k.quads !== seg.quads || k.cells !== seg.cells)) then.give(seg.start, seg.count) }
      // A chunk back before it had all gone comes back from as solid as it was.
      const back = new Map<string, number>()
      for (const [key, seg] of gs) if (wanted.has(key)) { back.set(key, farTurn(seg.time, sec, false)); then.give(seg.start, seg.count) }
      // Leaning ended: what stood in real blocks past the ring stands no more, from one frame to the next, so its copy is there at once and never comes in over nothing.
      // So too one whose copy was still leaving behind the blocks. Any other goes on from as solid as it is, or comes in from now.
      const from = (key: string, was: Map<string, number>): number => (!ahead.on && stood.current.has(key) ? 0 : back.get(key) ?? was.get(key) ?? sec)
      let stay = 0
      for (const [key, seg] of gs) if (!back.has(key)) stay += seg.count
      for (const [key, seg] of sg) if (!wanted.has(key)) stay += seg.count
      // First those that take the place of anything drawn till now (real blocks, another copy: farDrawn has them all), which never wait; then land not drawn yet.
      const now1: Candidate[] = [], late: Candidate[] = []
      for (const k of list) {
        const seg = sg.get(k.key)
        if (!seg) (chunkMode.old || k.fine || held.has(k.key) || back.has(k.key) || farDrawn.keys.has(k.key) ? now1 : late).push(k)
        else if (seg.quads !== k.quads || seg.cells !== k.cells) now1.push(k)
      }
      for (const k of now1) then.take(countOf(k))
      const must = then.used
      for (const k of late) then.take(countOf(k))
      // A gap costs nothing but its room (it is in neither index), so while copies come a few at a time they are packed only when that runs out.
      if (!whole && chunkMode.old && then.dead > Math.max(FAR_PACK_MIN, then.used / 2)) whole = true
      // Room enough once those leaving have gone: what is new waits for theirs, and nothing is written again.
      const waits = !chunkMode.old && !whole && then.used > b.capacity && must <= b.capacity && total <= WAIT_FILL * b.capacity
      const need = whole ? total + stay : waits ? must : then.used
      if (need > b.capacity) {
        // With room to spare: growing is all of them written again, and all of the room sent in one frame.
        const capacity = Math.ceil((GROW_SPARE * need) / GROW_STEP) * GROW_STEP
        dropBuffers(b)
        b = buf.current = buffers(capacity, material)
        warm.current = b
        h.add(b.group)
        placed.current.anchor = null
        whole = true
      }
      let written = 0, more = false, full = false, i = 0
      // One no longer wanted at all leaves over FAR_COME_MS, from as solid as it is.
      for (const [key, seg] of [...sg]) {
        if (wanted.has(key)) continue
        sg.delete(key)
        // The chunk's other copy takes its place: it stays until that has come.
        seg.time = farTurn(seg.time, sec, true, wanted.has(otherKey(key)) ? FAR_COME_MS / 1000 : 0)
        gs.set(key, seg)
        if (!whole) { stamp(b, seg); sent.push(seg) }
      }
      if (whole) {
        const was = new Map([...sg].map(([key, seg]) => [key, seg.time] as const))
        sg.clear()
        for (const key of back.keys()) gs.delete(key)
        let at = 0
        for (const k of list) { const seg = segmentOf(k, at, from(k.key, was)); writeChunk(b, seg, bs!); sg.set(k.key, seg); at += seg.count }
        for (const seg of gs.values()) { seg.start = at; writeChunk(b, seg, bs!); at += seg.count }
        rm.reset(at)
        sent.length = 0; sent.push({ start: 0, count: at }); written = at
      } else {
        const clear = (seg: Segment): void => { rm.give(seg.start, seg.count) }
        // Drawn another way now (mined, or its real blocks all in): in place of what it was, at once.
        const was = new Map<string, number>()
        for (const [key, seg] of [...sg]) {
          const k = wanted.get(key)!
          if (k.quads === seg.quads && k.cells === seg.cells) continue
          was.set(key, seg.time)
          clear(seg)
          sg.delete(key)
        }
        for (const key of back.keys()) { clear(gs.get(key)!); gs.delete(key) }
        for (const k of now1.concat(late)) {
          if (sg.has(k.key)) continue
          // Of land never drawn yet, the nearest now and the rest in the next frames. What takes another's place, or a real chunk's, is never put off (now1).
          if (i++ >= now1.length) {
            if (written >= WRITE_MAX) { more = true; continue }
            if (waits && !rm.fits(countOf(k), b.capacity)) { full = true; continue }
          }
          const at = rm.take(countOf(k))
          const seg = segmentOf(k, at, from(k.key, was))
          writeChunk(b, seg, bs!)
          sg.set(k.key, seg)
          sent.push(seg); written += seg.count
        }
      }
      split.current.due = true
      farStats.written = written; farStats.whole = whole ? farStats.whole + 1 : farStats.whole; farStats.picks++
      const keys = new Set((more || full ? list.filter((k) => sg.has(k.key)) : list).map((k) => (k.fine ? otherKey(k.key) : k.key)))
      // Nor a box where the real blocks stand.
      for (const key of whole2) keys.add(key)
      stood.current = whole2
      farDrawn.keys = keys; farDrawn.version++
      p.lods = farLods.changes
      if (more || full) p.version = -1
      if (more) p.at = -Infinity
      farStats.chunks = list.length; farStats.quads = total; farStats.triangles = total * 2; farStats.missing = missing.length; farStats.kept = farLods.size
      farStats.bytes = rm.used * (4 * FLOATS * 4 + 6 * 4)
      farStats.buildMs = performance.now() - t0
    }
    if (sent.length) upload(b, sent)
    const start = farFadeStart(dr.reach, ring)
    const sp = split.current
    const rc = base.current ?? c
    if (sp.due || now >= sp.until || Number.isNaN(sp.at[0]) || Math.max(Math.abs(you[0] - sp.at[0]), Math.abs(you[1] - sp.at[1]), Math.abs(you[2] - sp.at[2])) >= FAR_SPLIT_EVERY / 2) {
      sp.at[0] = you[0]; sp.at[1] = you[1]; sp.at[2] = you[2]
      sp.until = splitChunks(b, segs.current, gs, you, start, dr.reach, now, sp.due)
      sp.due = false
    }
    h.visible = b.geometry.drawRange.count + b.faded.drawRange.count > 0
    farBand.start = start / 2 ** zoom; farBand.end = dr.reach / 2 ** zoom
    if (!h.visible) return
    // The copies' frame: the field's, from the corner of the chunk their numbers are counted from, placed again when the anchor, zoom, axes or that chunk change.
    const r = rc
    const a = drawnAnchor()
    const pl = placed.current
    if (a !== pl.anchor || zoom !== pl.zoom || axes !== pl.axes || r !== pl.chunk || s !== pl.field) {
      pl.anchor = a; pl.zoom = zoom; pl.axes = axes; pl.chunk = r; pl.field = s
      fieldMatrix(s, axes, zoom, b.group.matrix, [32 * r[0], 32 * r[1], 32 * r[2]])
      b.group.matrixWorldNeedsUpdate = true
    }
    const u = material.uniforms
    ;(u.uYou.value as Vector3).set(you[0] - 32 * r[0], you[1] - 32 * r[1], you[2] - 32 * r[2])
    const l = look ?? you
    ;(u.uLook.value as Vector3).set(l[0] - 32 * r[0], l[1] - 32 * r[1], l[2] - 32 * r[2])
    ;(u.uEdge.value as Vector2).set(near, far)
    ;(u.uFar.value as Vector3).set(dr.reach, ahead.on ? 1 : 1 - FAR_EDGE_DIM, FAR_DARK_END)
    u.uDark.value = ahead.on ? Math.max(ring, FINE_DARK) : ring
    u.uClear.value = start
    u.uNow.value = sec
  })

  /** A held chunk's finer copy, made in the blocks worker from its real blocks, one or two at a time. */
  function askFine(slot: ChunkSlot, of: KeptLod): void {
    if (!slot.blocks || slot.version !== of.version || fining.current.size >= 2 || fining.current.has(slot.key)) return
    const { key } = slot
    fining.current.add(key)
    fineAsync(slot.blocks).then((q) => { fining.current.delete(key); farLods.noteFine(key, of, q) }, () => { fining.current.delete(key) })
  }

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

function segmentOf(k: Candidate, start: number, time: number): Segment {
  return { start, count: countOf(k), quads: k.quads, cells: k.cells, fine: k.fine, off: k.off, time, fading: true, over: false }
}

/** A finer copy's rectangles written, its corners darkened (lib/terrain/fineLod.ts). */
function writeFine(b: Buffers, k: Segment, c: readonly number[]): void {
  const geo = b.geometry, q = k.quads
  const P = geo.getAttribute('position').array as Float32Array, K = geo.getAttribute('aColour').array as Float32Array
  const o3 = [32 * (k.off[0] - c[0]), 32 * (k.off[1] - c[1]), 32 * (k.off[2] - c[2])]
  let v = k.start * 4
  for (let i = 0; i < k.count; i++) {
    const o = i * FINE_BYTES, face = q[o], n = face >> 1, plus = (face & 1) === 1
    const [u, w] = FACE_AXES[n]
    const u0 = o3[u] + q[o + 1 + u] * FINE_CELL, u1 = u0 + q[o + 4] * FINE_CELL, w0 = o3[w] + q[o + 1 + w] * FINE_CELL, w1 = w0 + q[o + 5] * FINE_CELL
    const plane = o3[n] + (q[o + 1 + n] + (plus ? 1 : 0)) * FINE_CELL
    for (let j = 0; j < 4; j++, v++) {
      // farLod.ts quadCorners' order.
      P[v * 3 + n] = plane
      P[v * 3 + u] = plus ? (j === 1 || j === 2 ? u1 : u0) : (j >= 2 ? u1 : u0)
      P[v * 3 + w] = plus ? (j >= 2 ? w1 : w0) : (j === 1 || j === 2 ? w1 : w0)
      const l = FINE_CORNER[(q[o + 9] >> (2 * j)) & 3] / 255
      K[v * 3] = q[o + 6] * l; K[v * 3 + 1] = q[o + 7] * l; K[v * 3 + 2] = q[o + 8] * l
    }
  }
  ;(geo.getAttribute('aHash').array as Float32Array).fill(-1, k.start * 4, (k.start + k.count) * 4)
  stamp(b, k)
}

/** One chunk's rectangles written into the buffers where its segment says, in blocks from the corner of chunk `c`. */
function writeChunk(b: Buffers, k: Segment, c: readonly number[]): void {
  if (k.fine) { writeFine(b, k, c); return }
  const geo = b.geometry, start = k.start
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
  stamp(b, k)
}

/** A chunk's time written over its rectangles. */
function stamp(b: Buffers, k: Segment): void {
  ;(b.geometry.getAttribute('aTime').array as Float32Array).fill(k.time, k.start * 4, (k.start + k.count) * 4)
}

/**
 * Tells the chunks apart, solid or fading, and writes the two indexes, nearest first; those wholly past the reach are in
 * neither. A solid one is FAR_SPLIT_EVERY blocks clear of the fade, so it holds until you have gone half that. Nothing is
 * written when nothing changed side and `due` is false. Returns when it must be done again if you stand still (ms): when
 * the next one coming has come.
 */
function splitChunks(b: Buffers, segs: Map<string, Segment>, going: Map<string, Segment>, you: readonly number[], start: number, reach: number, now: number, due: boolean): number {
  let until = Infinity, changed = due
  const near: Array<{ seg: Segment; d: number; side: 0 | 1 | 2 }> = []
  const sec = now / 1000
  const look = (key: string, seg: Segment, gone: boolean): void => {
    const leaving = gone && farLeaving(seg.time, sec)
    if (gone && !leaving) until = Math.min(until, -seg.time * 1000)
    let lo2 = 0, hi2 = 0
    for (let i = 0; i < 3; i++) {
      const a = 32 * seg.off[i] - you[i], z = a + 32
      const n = a > 0 ? a : z < 0 ? -z : 0, f = Math.max(Math.abs(a), Math.abs(z))
      lo2 += n * n; hi2 += f * f
    }
    const lo = Math.sqrt(lo2), hi = Math.sqrt(hi2)
    const whole = seg.time * 1000 + FAR_COME_MS
    const coming = !gone && now < whole
    const over = (coming && (going.has(otherKey(key)) || segs.has(otherKey(key)))) || (leaving && segs.has(otherKey(key)))
    if (over !== seg.over) { seg.over = over; changed = true }
    if (coming) until = Math.min(until, whole)
    const fading = leaving || coming || hi > start - FAR_SPLIT_EVERY
    if (fading !== seg.fading) { seg.fading = fading; changed = true }
    near.push({ seg, d: lo, side: !fading ? 0 : lo > reach + FAR_SPLIT_EVERY ? 2 : 1 })
  }
  for (const [key, seg] of segs) look(key, seg, false)
  for (const [key, seg] of going) look(key, seg, true)
  if (!changed) return until
  near.sort((x, y) => x.d - y.d)
  const from = sixesFor(b.capacity)
  let solid = 0, faded = 0
  const S = b.geometry.index!.array as Uint32Array, F = b.faded.index!.array as Uint32Array
  // Those over the chunk's other copy last, their depth not laid: they are blended over that one, never in its place.
  let laid = 0
  for (const last of [false, true]) {
    for (const { seg, side } of near) {
      if (side === 2 || (side === 1 && seg.over) !== last) continue
      const six = from.subarray(seg.start * 6, (seg.start + seg.count) * 6)
      if (side === 0) { S.set(six, solid); solid += six.length } else { F.set(six, faded); faded += six.length }
    }
    if (!last) laid = faded
  }
  b.deep.setDrawRange(0, laid)
  for (const [g, n] of [[b.geometry, solid], [b.faded, faded]] as const) {
    const i = g.index!
    if (n > 0) { i.clearUpdateRanges(); i.addUpdateRange(0, n); i.needsUpdate = true }
    g.setDrawRange(0, n)
  }
  b.solid.visible = solid > 0; b.fading.visible = faded > 0; b.depth.visible = laid > 0
  farStats.solid = solid / 6; farStats.fading = faded / 6; farStats.splits++
  return until
}

/** About how many rectangles of land never drawn are written in a frame, 1.4 MB: a place first come to has tens of thousands. */
const WRITE_MAX = 8192
/** Rectangles between two stretches fewer than which are sent along: one more call costs more. */
const SEND_TOGETHER = 256

/** What was written sent to the GPU, each stretch by itself. */
function upload(b: Buffers, sent: readonly Gap[]): void {
  const runs: Gap[] = []
  for (const g of [...sent].sort((x, y) => x.start - y.start)) {
    const last = runs[runs.length - 1]
    if (last && g.start <= last.start + last.count + SEND_TOGETHER) last.count = Math.max(last.count, g.start + g.count - last.start)
    else runs.push({ start: g.start, count: g.count })
  }
  for (const [name] of WRITTEN) {
    const a = b.geometry.getAttribute(name) as BufferAttribute
    // Not cleared here: three does once it has sent them, and one asked for while nothing was drawn is still owed.
    for (const g of runs) a.addUpdateRange(g.start * 4 * a.itemSize, g.count * 4 * a.itemSize)
    a.needsUpdate = true
  }
}
