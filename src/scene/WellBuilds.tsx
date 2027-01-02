/**
 * WellBuilds.tsx - the `?wellbuild=1` sandbox in the scene (store/wellBuilds.ts; WELL-BUILDING-SHEET.md): its wells and
 * what is built on their curved surfaces. Off, nothing here is mounted.
 *
 * | Part | Look |
 * |---|---|
 * | the wells | the placed one drawn as every placed well is (GravityWells.tsx WellLook), the wild copy as every wild one (WildWells.tsx WildLook) |
 * | the blocks | terrain blocks, as the ground's own tiles: each chunk of a face meshed by the terrain mesher in the grid's own cells, one quad a cell face (no merges: a merged face bent as one chord cracks against its neighbours), the walls between blocks meeting over a seam left out, and bent onto the sphere in the vertex shader (sheet rule 6) |
 * | a shard | standing in its cell on the well's local up there, turned to its spin about that up (lib/wellGrid/shardPose.ts; DECK-0003 §1.7 with the well for the Earth): rigid and at the world's own size (never bent, never fitted to the cell), never mirrored, moving and turning with the well's frame |
 * | the shard lined up | see-through, standing where PLACE would put it, from any source (the hand, the bag, the workshop, the shard feed), facing the player in quarter steps and the TURN card's Y on top |
 * | the aim | the cell the cross points at, outlined; where PLACE would go, a see-through ghost of that cell, bent to the curve |
 *
 * All of it in the well frame: one matrix a frame, the core's centre now (for a wild copy, where its orbit has it).
 * Nothing glows (NO_BLOOM_BLEND) and no text.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, DataTexture, DoubleSide, Group, InterleavedBuffer, InterleavedBufferAttribute, LineBasicMaterial, LineSegments, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, RGBAFormat, ShaderMaterial, Vector3 } from 'three'
import type { ShardModel } from 'sno-core/shards'
import type { ViewAxes } from '../lib/space'
import { CHUNK, FACE_BASIS, SHELL, neighbour, pointAt, type Cell, type WellGrid } from '../lib/wellGrid/wellGrid'
import { wellBuildOn } from '../lib/wellGrid/switch'
import { FLOATS_PER_VERTEX, SHADE, borderSlab, meshChunk, slabIndex, type Borders } from '../lib/terrain/mesh'
import { clearTable, seeThroughTable, tileTable } from '../lib/terrain/blocks'
import { idx } from '../lib/terrain/coords'
import { ATLAS, CELL, PER_ROW, buildAtlas } from '../lib/terrain/tiles'
import { stateAt } from '../lib/wildWells/wildWells'
import { aimSpin, blockForWell, buildsOf, inBody, placeableOnWell, settledShardCell, shardInHand, wellModel, wellPending, wellShardAim, startWellBuild, useWellBuilds, wellAirRefusal, type SandboxWell } from '../store/wellBuilds'
import { useCyberspace } from '../store/useCyberspace'
import { useWorkshop } from '../store/useWorkshop'
import { wildClock } from '../store/wildClock'
import { drawnScale, originMatrix, paintAirGhost } from './TerrainLayer'
import { WellLook } from './GravityWells'
import { WildLook } from './WildWells'
import { ShardMesh } from './ShardMesh'
import { heldShardBox } from '../terrain/HeldShard'
import { wellShardMatrix, seatCell } from '../lib/wellGrid/shardPose'
import { useShards } from '../store/useShards'
import { wellQuarters } from '../store/wellShardTurn'
import { NO_BLOOM_BLEND } from './shardFaces'
import { keepOutOfMirror } from './wellMirror'

/** Each mesh vertex: the chunk's local cell coordinates (x across, y outward, z down) bent onto the sphere. */
const VERTEX = /* glsl */ `
attribute float tile;
attribute float face;
uniform vec3 uN;
uniform vec3 uS;
uniform vec3 uT;
/** The chunk's first cell: across, outward, down. */
uniform vec3 uOff;
uniform float uR;
uniform float uH;
uniform float uDelta;
varying vec3 vLocal;
varying float vTile;
varying float vShade;
varying float vDist;
void main() {
  float packed = floor(tile + 0.5);
  vTile = packed - 256.0 * floor(packed / 256.0);
  int f = int(face + 0.5);
  float shades[6] = float[6](${SHADE.map((v) => v.toFixed(3)).join(', ')});
  vShade = shades[f < 6 ? f : f - 6];
  vLocal = position;
  vec3 q = position + uOff;
  // Equiangular: the angle across and down, then the radius out.
  float a = tan(q.x * uDelta - 0.78539816);
  float b = tan(q.z * uDelta - 0.78539816);
  vec3 d = uN + a * uS + b * uT;
  vec3 w = d * ((uR + q.y * uH) / max(length(d), 1e-6));
  vec4 mv = modelViewMatrix * vec4(w, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`

const FRAGMENT = /* glsl */ `
uniform sampler2D atlas;
uniform float unit;
varying vec3 vLocal;
varying float vTile;
varying float vShade;
varying float vDist;
void main() {
  vec3 n = abs(normalize(cross(dFdx(vLocal), dFdy(vLocal)) + vec3(1e-9)));
  float t = floor(vTile + 0.5);
  vec2 c;
  if (n.y > 0.5) c = vec2(vLocal.x, vLocal.z);
  else if (n.x > 0.5) c = vec2(vLocal.z, -vLocal.y);
  else c = vec2(vLocal.x, -vLocal.y);
  vec2 cell = vec2(mod(t, ${PER_ROW.toFixed(1)}), floor(t / ${PER_ROW.toFixed(1)})) * ${CELL.toFixed(1)};
  vec2 uv = (cell + 8.0 + fract(c) * 16.0) / ${ATLAS.toFixed(1)};
  vec2 g = vec2(16.0 / ${ATLAS.toFixed(1)});
  vec4 tex = textureGrad(atlas, uv, dFdx(c) * g, dFdy(c) * g);
  float em = 1.0 - tex.a;
  float gib = vDist / max(unit, 1e-6);
  float lamp = 0.55 + 0.45 * clamp(1.0 - gib / 40.0, 0.0, 1.0);
  vec3 col = tex.rgb * vShade * lamp * (1.0 - em) + tex.rgb * em * 1.15;
  gl_FragColor = vec4(clamp(col, 0.0, 64.0), 0.0);
}`

let atlasTex: DataTexture | null = null
function atlas(): DataTexture {
  if (atlasTex) return atlasTex
  atlasTex = new DataTexture(buildAtlas(), ATLAS, ATLAS, RGBAFormat)
  atlasTex.magFilter = NearestFilter
  atlasTex.minFilter = LinearMipmapLinearFilter
  atlasTex.generateMipmaps = true
  atlasTex.needsUpdate = true
  return atlasTex
}

let tables: { tiles: Uint8Array; clear: Uint8Array; see: Uint8Array } | null = null
const tablesNow = (): { tiles: Uint8Array; clear: Uint8Array; see: Uint8Array } => (tables ??= { tiles: tileTable(), clear: clearTable(), see: seeThroughTable() })

/** One chunk's blocks: its face, columns, shell, and its 32 by 32 by 32 cells (x across, y outward, z down). */
interface ChunkCells { f: number; ci: number; cj: number; shell: number; blocks: Uint8Array }

/** A well's builds by chunk. */
export function chunksOf(blocks: ReadonlyMap<string, number>): Map<string, ChunkCells> {
  const out = new Map<string, ChunkCells>()
  for (const [key, id] of blocks) {
    const [f, i, j, k] = key.split(':').map(Number)
    const ci = Math.floor(i / CHUNK), cj = Math.floor(j / CHUNK), shell = Math.floor(k / SHELL)
    const ck = `${f}:${ci}:${cj}:${shell}`
    let c = out.get(ck)
    if (!c) { c = { f, ci, cj, shell, blocks: new Uint8Array(CHUNK * CHUNK * SHELL) }; out.set(ck, c) }
    c.blocks[idx(i - ci * CHUNK, k - shell * SHELL, j - cj * CHUNK)] = id
  }
  return out
}

/**
 * The border layer of chunk `c` over a face's edge (one step dci across or dcj down off its face), as borderSlab lays
 * one out: each edge cell's neighbour on the next face, by the seam table.
 */
function seamSlab(grid: WellGrid, blocks: ReadonlyMap<string, number>, c: ChunkCells, dci: number, dcj: number): Uint8Array | null {
  const out = new Uint8Array(1024)
  const cell: Cell = { f: c.f, i: 0, j: 0, k: 0 }
  const n: Cell = { f: 0, i: 0, j: 0, k: 0 }
  let any = false
  // A well under 32 cells a face has only N of a chunk's 32 along each edge.
  const along = Math.min(CHUNK, grid.N)
  for (let a = 0; a < along; a++) for (let y = 0; y < 32; y++) {
    cell.k = c.shell * SHELL + y
    if (dci !== 0) { cell.i = dci > 0 ? grid.N - 1 : 0; cell.j = c.cj * CHUNK + a }
    else { cell.j = dcj > 0 ? grid.N - 1 : 0; cell.i = c.ci * CHUNK + a }
    neighbour(grid, cell, dci, dcj, n)
    const id = blocks.get(`${n.f}:${n.i}:${n.j}:${n.k}`)
    if (id === undefined) continue
    any = true
    // An x face's slab is indexed (y, z), a z face's (x, y): a runs along z (j) or x (i).
    out[dci !== 0 ? slabIndex(y, a) : slabIndex(a, y)] = id
  }
  return any ? out : null
}

/**
 * On a well under 32 cells a face (N < 32, DECK-0014 §3.5) a face is one chunk and its +i and +j edges lie inside it,
 * at x = N and z = N: the cells over those seams are copied there, so a face beside them is hidden as at any seam, and
 * their own faces are left out after (ownQuads).
 */
export function seamGhosts(grid: WellGrid, blocks: ReadonlyMap<string, number>, c: ChunkCells): Uint8Array {
  const out = c.blocks.slice()
  const N = grid.N
  const cell: Cell = { f: c.f, i: 0, j: 0, k: 0 }
  const n: Cell = { f: 0, i: 0, j: 0, k: 0 }
  for (let a = 0; a < N; a++) for (let y = 0; y < 32; y++) {
    cell.k = c.shell * SHELL + y
    cell.i = N - 1; cell.j = a
    const across = blocks.get(`${neighbour(grid, cell, 1, 0, n).f}:${n.i}:${n.j}:${n.k}`)
    if (across !== undefined) out[idx(N, y, a)] = across
    cell.i = a; cell.j = N - 1
    const down = blocks.get(`${neighbour(grid, cell, 0, 1, n).f}:${n.i}:${n.j}:${n.k}`)
    if (down !== undefined) out[idx(a, y, N)] = down
  }
  return out
}

/** The indices of the quads whose cell is on the face (x and z below N): the seam copies' own faces left out. */
export function ownQuads(verts: Float32Array, inds: Uint32Array, N: number): Uint32Array {
  const out = new Uint32Array(inds.length)
  let n = 0
  // One quad a cell face (no merging): six indices, the first its corner nearest the chunk's origin.
  for (let q = 0; q < inds.length; q += 6) {
    const o = inds[q] * FLOATS_PER_VERTEX
    const face = verts[o + 4] % 6
    const p = [verts[o], verts[o + 1], verts[o + 2]]
    if (face & 1) p[face >> 1] -= 1
    if (p[0] >= N || p[2] >= N) continue
    out.set(inds.subarray(q, q + 6), n)
    n += 6
  }
  return out.slice(0, n)
}

/** The meshes of a well's blocks: one a chunk, each bent by its own face's numbers. */
function buildMeshes(grid: WellGrid, blocks: ReadonlyMap<string, number>): Mesh[] {
  const { tiles, clear, see } = tablesNow()
  const chunks = chunksOf(blocks)
  const meshes: Mesh[] = []
  const small = grid.N < CHUNK
  for (const c of chunks.values()) {
    // Each neighbour's border layer (-x, +x, -y, +y, -z, +z: across, outward, down). On the same face, the next chunk's;
    // over a face's edge, the cells of the next face beside each edge cell (the seam table, lib/wellGrid neighbour), so
    // no wall is drawn between two blocks that meet at a seam.
    const nb = (dci: number, dshell: number, dcj: number, face: number): Uint8Array | null => {
      const ci = c.ci + dci, cj = c.cj + dcj
      const off = ci < 0 || cj < 0 || ci >= grid.columns || cj >= grid.columns
      if (!off) {
        const o = chunks.get(`${c.f}:${ci}:${cj}:${c.shell + dshell}`)
        return o ? borderSlab(o.blocks, face) : null
      }
      // Under 32 cells a face the +i and +j seams are inside the chunk (seamGhosts), past them is nothing.
      if (small && (dci > 0 || dcj > 0)) return null
      return seamSlab(grid, blocks, c, dci, dcj)
    }
    const borders: Borders = [nb(-1, 0, 0, 1), nb(1, 0, 0, 0), nb(0, -1, 0, 3), nb(0, 1, 0, 2), nb(0, 0, -1, 5), nb(0, 0, 1, 4)]
    // No merging (a drop group of 1): a merged face is bent as one chord between its corners, which leaves a crack of
    // about L^2 / 8r against its neighbours' (0.04 gibsons over 4 cells on a 32 well). One quad a cell face meets every
    // neighbour corner to corner.
    const m = meshChunk(small ? seamGhosts(grid, blocks, c) : c.blocks, borders, tiles, clear, see, 1, 'none', false)
    const B = FACE_BASIS[c.f]
    for (const [verts, all] of [[m.vertices, m.indices], [m.clearVertices, m.clearIndices]] as const) {
      const inds = small ? ownQuads(verts, all, grid.N) : all
      if (inds.length === 0) continue
      const g = new BufferGeometry()
      const buf = new InterleavedBuffer(verts, FLOATS_PER_VERTEX)
      g.setAttribute('position', new InterleavedBufferAttribute(buf, 3, 0))
      g.setAttribute('tile', new InterleavedBufferAttribute(buf, 1, 3))
      g.setAttribute('face', new InterleavedBufferAttribute(buf, 1, 4))
      g.setIndex(new BufferAttribute(inds, 1))
      const mat = new ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: FRAGMENT,
        uniforms: {
          atlas: { value: atlas() }, unit: { value: 1 },
          uN: { value: new Vector3(...B.n) }, uS: { value: new Vector3(...B.s) }, uT: { value: new Vector3(...B.t) },
          uOff: { value: new Vector3(c.ci * CHUNK, c.shell * SHELL, c.cj * CHUNK) },
          uR: { value: grid.r }, uH: { value: grid.h }, uDelta: { value: grid.delta },
        },
        toneMapped: false, fog: false,
      })
      const mesh = new Mesh(g, mat)
      // Bent in the shader: the box three would cull by is the chunk's place on the sphere, not its cells.
      mesh.frustumCulled = false
      mesh.raycast = () => {}
      meshes.push(mesh)
    }
  }
  return meshes
}

/** A cell's corners and faces bent to the curve: SUB pieces to a side. */
const SUB = 4
function bentBox(grid: WellGrid, c: Cell, grow: number): { faces: Float32Array; edges: Float32Array } {
  const p: [number, number, number] = [0, 0, 0]
  const at = (u: number, v: number, w: number): number[] => pointAt(grid, c.f, c.i + u, c.j + v, c.k + w, p).slice()
  const g = (x: number): number => -grow + x * (1 + 2 * grow)
  const tris: number[] = []
  // The six sides, each a SUB by SUB sheet: which coordinate is fixed, and at 0 or 1.
  for (let axis = 0; axis < 3; axis++) for (const side of [0, 1]) {
    for (let a = 0; a < SUB; a++) for (let b = 0; b < SUB; b++) {
      const q = (x: number, y: number): number[] => {
        const uvw = [0, 0, 0]
        uvw[axis] = g(side)
        uvw[(axis + 1) % 3] = g(x / SUB)
        uvw[(axis + 2) % 3] = g(y / SUB)
        return at(uvw[0], uvw[1], uvw[2])
      }
      const p00 = q(a, b), p10 = q(a + 1, b), p11 = q(a + 1, b + 1), p01 = q(a, b + 1)
      tris.push(...p00, ...p10, ...p11, ...p00, ...p11, ...p01)
    }
  }
  const lines: number[] = []
  // The 12 edges, each in SUB * 2 pieces.
  const n = SUB * 2
  for (let axis = 0; axis < 3; axis++) for (const s0 of [0, 1]) for (const s1 of [0, 1]) {
    for (let e = 0; e < n; e++) {
      const q = (x: number): number[] => {
        const uvw = [0, 0, 0]
        uvw[axis] = g(x / n)
        uvw[(axis + 1) % 3] = g(s0)
        uvw[(axis + 2) % 3] = g(s1)
        return at(uvw[0], uvw[1], uvw[2])
      }
      lines.push(...q(e), ...q(e + 1))
    }
  }
  return { faces: Float32Array.from(tris), edges: Float32Array.from(lines) }
}

/**
 * Where a shard's model sits in its standing frame: at the world's own size, a model unit 2^unit gibsons (the well's frame
 * is in gibsons; scene/ShardGhost.tsx draws the same model at 2^(unit - scaleExp) cells of the zoom it is drawn at, which
 * is the same size), never fitted to a cell and never bent: one bigger than a cell overhangs its neighbours, as in the
 * world. Its origin over the cell's floor middle, lifted so its lowest point stands on the floor.
 */
export function wellShardFit(model: ShardModel, unit: number): { s: number; lift: number } {
  const s = 2 ** unit
  const box = heldShardBox(model)
  const low = Number.isFinite(box.min[1]) ? box.min[1] : 0
  return { s, lift: -low * s }
}

/**
 * A shard's model in its standing frame (lib/wellGrid/shardPose.ts wellShardMatrix), at the world's size (wellShardFit).
 * ShardMesh draws a model in the render mapping (z flipped, lib/pose.ts); this frame is the well's own axes, so the flip
 * is undone here (FLIP_Z) and the model's +X, +Y and +Z land on the frame's exactly, never mirrored.
 */
function Fitted({ model, unit, ghost = false, seated = false }: { model: ShardModel; unit: number; ghost?: boolean; seated?: boolean }): JSX.Element {
  const fit = useMemo(() => wellShardFit(model, unit), [model, unit])
  // Kept by its origin's cell (store/wellBuilds.ts settledShardCell): drawn with its origin on the foot. One kept before
  // that (lifted, store/wellBuilds.ts) stands with its lowest point on its cell's floor, as it did.
  return (
    <group position={[0, seated ? 0 : fit.lift, 0]}>
      <group scale={FLIP_Z}>
        {ghost ? <ShardMesh shard={model} scale={fit.s} ghost headlamp world noBloom edges /> : <ShardMesh shard={model} scale={fit.s} world headlamp />}
      </group>
    </group>
  )
}

/** The render mapping's z flip (lib/space.ts flipHandedness), undone. */
const FLIP_Z: [number, number, number] = [1, 1, -1]

/** One shard standing on the well, at its spin. */
function WellShard({ grid, cell, spin, unit, model, seated }: { grid: WellGrid; cell: Cell; spin: number; unit: number; model: ShardModel; seated: boolean }): JSX.Element {
  const ref = useRef<Group>(null)
  useEffect(() => {
    const g = ref.current
    if (!g) return
    g.matrix.fromArray(wellShardMatrix(grid, cell, spin))
    g.matrixWorldNeedsUpdate = true
  }, [grid, cell, spin])
  return (
    <group ref={ref} matrixAutoUpdate={false}>
      <Fitted model={model} unit={unit} seated={seated} />
    </group>
  )
}

/**
 * The shard in hand, see-through, standing where PLACE would put it on this well: facing the player in quarter steps,
 * with the lined-up TURN card's Y on top (store/wellShardTurn.ts), exactly as it will stand once placed.
 */
function WellShardGhost({ well, model }: { well: SandboxWell; model: ShardModel }): JSX.Element {
  const ref = useRef<Group>(null)
  // The size the cards say (SCALE), as the world's ghost.
  const unit = useShards((s) => s.deployUnit)
  const m = useMemo(() => new Array<number>(16), [])
  const settled = useRef<{ key: string; model: ShardModel | null; cell: Cell }>({ key: '', model: null, cell: { f: 0, i: 0, j: 0, k: 0 } })
  useFrame(() => {
    const g = ref.current
    if (!g) return
    const now = wellShardAim()
    const a = now && now.well.key === well.key ? now : null
    const t = a && a.target && (a.air || !inBody(well, a.target)) ? a.target : null
    g.visible = t !== null
    if (!a || !t) return
    // Exactly as it will stand once placed: its origin in the cell it settles into (store/wellBuilds.ts settledShardCell),
    // worked out again only when the cell, the turn, the size or the shard changes.
    const spin = aimSpin(a, wellQuarters())
    const key = `${t.f}:${t.i}:${t.j}:${t.k}:${spin}:${unit}`
    if (settled.current.key !== key || settled.current.model !== model) settled.current = { key, model, cell: settledShardCell(well.grid, t, spin, model, unit) }
    g.matrix.fromArray(wellShardMatrix(well.grid, settled.current.cell, spin, m))
    g.matrixWorldNeedsUpdate = true
  })
  return (
    <group ref={ref} matrixAutoUpdate={false} visible={false} userData={{ wellGhost: true }}>
      <Fitted model={model} unit={unit} ghost seated />
    </group>
  )
}

/** One sandbox well's builds, its shards and the aim, in its own frame. */
function WellFrame({ well, axes }: { well: SandboxWell; axes: ViewAxes }): JSX.Element {
  const frame = useRef<Group>(null)
  const version = useWellBuilds((s) => s.version)
  const shards = useWorkshop((s) => s.shards)
  const builds = buildsOf(well.id)
  // The shard lined up, from wherever it came (the hand, the bag, the workshop, a copy from the shard feed), for its
  // ghost: as off a well, the ghost comes with the cards, not with the shard in hand.
  const held = useShards((s) => (s.pending?.type === 'shard' && !s.pending.intoChest && !s.pending.edit && !s.deployLink ? s.pendingShard() : null))
  const meshes = useMemo(() => buildMeshes(well.grid, builds.blocks),
    [well, version])
  useEffect(() => () => { for (const m of meshes) { m.geometry.dispose(); (m.material as ShaderMaterial).dispose() } }, [meshes])
  const standing = useMemo(() => [...builds.shards.entries()].flatMap(([key, id]) => {
    const model = (shards.find((s) => s.id === id) as ShardModel | undefined) ?? wellModel(id) ?? undefined
    if (!model) return []
    const [f, i, j, k] = key.split(':').map(Number)
    return [{ key, cell: { f, i, j, k }, spin: builds.spins.get(key) ?? 0, unit: builds.units.get(key) ?? 0, model, seated: !builds.lifted.has(key) }]
  }), [well, version, shards])
  // The aim: the hit cell's outline and the ghost where PLACE would go.
  const aim = useMemo(() => {
    const ghostGeo = new BufferGeometry()
    const ghostLineGeo = new BufferGeometry()
    const outlineGeo = new BufferGeometry()
    const fill = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide, forceSinglePass: true, ...NO_BLOOM_BLEND })
    fill.toneMapped = false
    const ghostLine = new LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, ...NO_BLOOM_BLEND })
    const outline = new LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, ...NO_BLOOM_BLEND })
    const ghost = new Mesh(ghostGeo, fill)
    const ghostLines = new LineSegments(ghostLineGeo, ghostLine)
    const outlined = new LineSegments(outlineGeo, outline)
    for (const o of [ghost, ghostLines, outlined]) { o.frustumCulled = false; o.raycast = () => {}; o.visible = false; o.renderOrder = 5 }
    return { ghost, ghostLines, outlined, ghostGeo, ghostLineGeo, outlineGeo, fill, ghostLine, outline, last: '' }
  }, [])
  useEffect(() => () => { aim.ghostGeo.dispose(); aim.ghostLineGeo.dispose(); aim.outlineGeo.dispose(); aim.fill.dispose(); aim.ghostLine.dispose(); aim.outline.dispose() }, [aim])
  useEffect(() => {
    const offs = [aim.ghost, aim.ghostLines, aim.outlined].map((o) => keepOutOfMirror(o))
    return () => { for (const off of offs) off() }
  }, [aim])
  const m = useMemo(() => new Matrix4(), [])
  const t = useMemo(() => new Matrix4(), [])
  const sc = useMemo(() => ({ p: new Float64Array(6), v: new Float64Array(6) }), [])
  useFrame(() => {
    const f = frame.current
    if (!f) return
    const zoom = drawnScale()
    if (well.wild) {
      originMatrix({ x: well.wild.bx, y: well.wild.by, z: well.wild.bz }, axes, zoom, m)
      stateAt(well.wild, wildClock.now(), sc.p, sc.v)
      const j = 3 * well.member
      t.makeTranslation(sc.p[j], sc.p[j + 1], sc.p[j + 2])
    } else {
      originMatrix(well.at, axes, zoom, m)
      t.makeTranslation(0.5, 0.5, 0.5)
    }
    f.matrix.multiplyMatrices(m, t)
    f.matrixWorldNeedsUpdate = true
    for (const mesh of meshes) (mesh.material as ShaderMaterial).uniforms.unit.value = 1 / 2 ** zoom
    // The aim, when it is on this well.
    const now = wellShardAim()
    const a = now && now.well.key === well.key ? now : null
    const hitKey = a && !a.hit.core && !a.air ? `${a.hit.cell.f}:${a.hit.cell.i}:${a.hit.cell.j}:${a.hit.cell.k}` : ''
    // In open air (store/wellBuilds.ts wellAirAt), as world air place's ghost: the block's colour, dim red where it cannot
    // go (your own body's cell too). On a face, white, and none in your body's cell.
    const air = a?.air === true
    const target = a && a.target && placeableOnWell() && (air || !inBody(well, a.target)) ? a.target : null
    const bad = air && a ? wellAirRefusal(a) !== null : false
    // A shard to place: its own ghost stands there, the cell only faintly outlined, never a block's colours.
    const shardGhost = wellPending.shard() || shardInHand() !== null
    const id = air && !shardGhost ? blockForWell() ?? 0 : 0
    const ghostKey = target ? `${target.f}:${target.i}:${target.j}:${target.k}|${air ? `air${id}${bad ? 'x' : ''}` : ''}|${shardGhost ? 's' : ''}` : ''
    const key = `${hitKey}|${ghostKey}`
    if (key !== aim.last) {
      aim.last = key
      if (air && !shardGhost) paintAirGhost(aim.fill, aim.ghostLine, id, bad)
      else { aim.fill.color.set(bad ? '#ff5a5a' : '#ffffff'); aim.fill.opacity = shardGhost ? 0.06 : 0.3; aim.ghostLine.color.set(bad ? '#ff5a5a' : '#ffffff') }
      if (a && hitKey) {
        aim.outlineGeo.setAttribute('position', new BufferAttribute(bentBox(well.grid, a.hit.cell, 0.004).edges, 3))
        aim.outlineGeo.computeBoundingSphere()
      }
      if (target) {
        // A shard's seat nudged under the ground: the ground cell it comes out of (lib/wellGrid/shardPose.ts seatCell).
        const b = bentBox(well.grid, seatCell(target), 0.002)
        aim.ghostGeo.setAttribute('position', new BufferAttribute(b.faces, 3))
        aim.ghostGeo.computeBoundingSphere()
        aim.ghostLineGeo.setAttribute('position', new BufferAttribute(b.edges, 3))
        aim.ghostLineGeo.computeBoundingSphere()
      }
      aim.outlined.visible = hitKey !== ''
      aim.ghost.visible = target !== null
      aim.ghostLines.visible = target !== null
    }
  })
  return (
    <group ref={frame} name="well-builds" matrixAutoUpdate={false}>
      {meshes.map((mesh) => <primitive key={mesh.id} object={mesh} />)}
      {standing.map((s) => <WellShard key={s.key} grid={well.grid} cell={s.cell} spin={s.spin} unit={s.unit} model={s.model} seated={s.seated} />)}
      {held && <WellShardGhost well={well} model={held} />}
      <primitive object={aim.ghost} />
      <primitive object={aim.ghostLines} />
      <primitive object={aim.outlined} />
    </group>
  )
}

/** The sandbox's wells and builds, in this plane. */
export function WellBuilds({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const on = wellBuildOn()
  useEffect(() => { if (on) startWellBuild() }, [on])
  const wells = useWellBuilds((s) => s.wells)
  const plane = useCyberspace((s) => s.anchorPlane)
  if (!on) return null
  const shown = wells.filter((w) => w.plane === plane)
  return (
    <>
      {shown.map((w) => (
        <group key={w.key}>
          {w.wild ? <WildLook well={w.wild} member={w.member} axes={axes} /> : <WellLook at={w.at} cores={w.cores} axes={axes} rampKey={w.key} />}
          <WellFrame well={w} axes={axes} />
        </group>
      ))}
    </>
  )
}
