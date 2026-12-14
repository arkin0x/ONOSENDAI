/**
 * walkConstrain.ts - a shard's walls in WALK (arkinox, 2026-10-23: "Constrain
 * Movement in WALK mode: OFF/ALL/OPAQUE").
 *
 * A shard may say that a walker cannot cross it: `constrain` in its payload
 * (DECK-0003 §1.12), `all` for every face, `opaque` for the faces of an
 * object that is drawn solid and fully opaque, `off` for none. sno-core does
 * not know the field, so it rides in the model's `extra`, carried through
 * every read, edit and write untouched; this module is the only place that
 * reads or writes it.
 *
 * | Setting | Which of this object's faces stop a WALK step |
 * |---|---|
 * | off | none |
 * | all | every face, whatever the mode or opacity |
 * | opaque | every face when the object is SOLID and fully opaque; none when it is see-through (opacity below 100, or LINES or POINTS) |
 *
 * Two readings of one field (arkinox, 2026-10-23: "ALL shards should publish
 * with the OPAQUE option on by default"):
 *
 * | The payload says | A walker meets (readConstrain, constrainOf) | The workshop shows and publishes (authoredConstrain) |
 * |---|---|---|
 * | `all` / `opaque` / `off` | that | that |
 * | nothing | off: every shard published before the default keeps its meaning | opaque: the author has not chosen, so the default |
 * | anything else | off | opaque: not a choice either |
 *
 * So OFF is written as `"off"`, never as no field, or the next publish would
 * turn it to OPAQUE. Every SNO payload this app publishes goes through
 * withAuthoredConstrain (lib/published.ts, lib/hidden.ts); an avatar does not,
 * since every reader ignores the field there (§3.3).
 *
 * Each object is judged by its own setting, mode and opacity, and never by
 * its parent's (§1.10): a room placed in a parts-only object holds you by
 * the room's own setting, and the water placed in a pool lets you through by
 * the water's.
 *
 * The test is geometric and exact on the lattice: a WALK step is a straight
 * move along one cyberspace axis, so it is a ray along that axis, tested
 * against every blocking triangle in the shard's own frame, measured from the
 * shard's origin with bigint arithmetic first, so nothing far from the origin
 * is ever a float. The avatar is a point, at the centre of its gibson, as the
 * scene draws it; a shard's origin is at the centre of its gibson too, so
 * the two half gibsons cancel. A shard that says "origin": "corner"
 * (DECK-0003 §1.21) is drawn from its gibson's low corner instead, so WALK
 * moves its walls half a gibson where it builds them (walkerShift), and the
 * walker's offset is whole gibsons again. Only HOP's and BUILD's paths never
 * come here.
 */

import { MAX_UNIT, posed, readOpacity, ticksOf, toRender, type ShardModel } from 'sno-core/shards'
import { partMatrix, type Placed } from 'sno-core/parts'
import type { Box } from './clip'
import { renderPose, type Pose } from './pose'
import { bounceOf, springboardOf, type Bounce } from './walkBounce'
import { animOf, hasAnim } from './anim'
import { type WallMotion } from './walkMotion'
import { unseenObject } from './pointLook'
import { isPortal } from './portal'

/** What a shard asks of a walker. */
export type Constrain = 'off' | 'all' | 'opaque'

/** What a shard whose author has not chosen publishes as (DECK-0003 §1.12). */
export const CONSTRAIN_DEFAULT: Constrain = 'opaque'

/** The three settings, in the order the controls show them. */
export const CONSTRAINS: readonly Constrain[] = ['off', 'all', 'opaque']

/** Each setting's tooltip, in the workshop and the deploy bar alike. */
export const CONSTRAIN_TIPS: Readonly<Record<Constrain, string>> = {
  off: 'WALK passes through',
  all: 'WALK cannot cross any face',
  opaque: 'WALK cannot cross it while solid and opaque',
}

/** The payload field (DECK-0003 §1.12). */
export const CONSTRAIN_FIELD = 'constrain'

/** A payload's `constrain`, read as §1.12 has a walker read it: `all` or `opaque` exactly, and anything else, `off` and absent included, is off. */
export function readConstrain(raw: unknown): Constrain {
  return raw === 'all' || raw === 'opaque' ? raw : 'off'
}

/** A payload's `constrain` as its author chose it: one of the three words exactly, and anything else, absent included, the default (§1.12). */
export function authoredConstrain(raw: unknown): Constrain {
  return raw === 'all' || raw === 'opaque' || raw === 'off' ? raw : CONSTRAIN_DEFAULT
}

/** The raw field, top level first (see constrainOf). */
function rawConstrain(s: Pick<ShardModel, 'extra'>): unknown {
  const top = (s as { constrain?: unknown }).constrain
  return top !== undefined ? top : s.extra?.[CONSTRAIN_FIELD]
}

/**
 * A model's setting, from the field sno-core carries for it. A top-level
 * `constrain` is read first, for a sno-core that has learned the field and
 * lifted it out of `extra`; walkConstrain.test.ts fails the day that happens,
 * so the writer here learns it too.
 */
export function constrainOf(s: Pick<ShardModel, 'extra'>): Constrain {
  return readConstrain(rawConstrain(s))
}

/** A model's setting as the workshop and the deploy bar show it, and as it publishes: OPAQUE when its author has not chosen. */
export function authoredConstrainOf(s: Pick<ShardModel, 'extra'>): Constrain {
  return authoredConstrain(rawConstrain(s))
}

/** The word a model's author chose, or undefined when nobody chose: absent, or a malformed value. */
export function chosenConstrainOf(s: Pick<ShardModel, 'extra'>): Constrain | undefined {
  const raw = rawConstrain(s)
  return raw === 'all' || raw === 'opaque' || raw === 'off' ? raw : undefined
}

/**
 * `s` with its setting at `c`, written as the word itself: OFF is `"off"`,
 * never no field, so a deliberate OFF survives the default (§1.12). The
 * same object when it already says exactly that, so an untouched deploy
 * stays untouched; a malformed value is replaced.
 */
export function withConstrain<T extends ShardModel>(s: T, c: Constrain): T {
  if (s.extra?.[CONSTRAIN_FIELD] === c) return s
  const { extra, ...rest } = s
  const kept: Array<[string, unknown]> = extra ? Object.entries(extra).filter(([k]) => k !== CONSTRAIN_FIELD) : []
  kept.push([CONSTRAIN_FIELD, c])
  return { ...rest, extra: Object.fromEntries(kept) } as T
}

/**
 * `s` as it publishes: its author's word kept, and OPAQUE written for a shard
 * whose author never chose (a new one, one published before the default, a
 * kit piece or an import without the field). The same object when it already
 * carries a word. Never for an avatar (§3.3).
 */
export function withAuthoredConstrain<T extends ShardModel>(s: T): T {
  return withConstrain(s, authoredConstrainOf(s))
}

/** Whether an object can be seen through: below full opacity, or drawn as points or lines (DECK-0003 §6). */
export function seeThrough(s: Pick<ShardModel, 'mode' | 'opacity'>): boolean {
  return readOpacity(s.opacity) !== undefined || s.mode !== 'solid'
}

/**
 * Whether an object at opacity 0 still stops a walker by its `constrain`.
 * Ruled 2026-11-15 (owner): yes, 0% plus `constrain` blocks, since invisible
 * walls and floors are a building tool. So `all` stops a walker at every
 * opacity, and `opaque` never stops at 0, which is not opaque. Kept as one
 * switch: false would make an object at 0 stop nothing, whatever its
 * `constrain`. A walker stopped by a wall it cannot see is shown a brief
 * outline of it (scene/WalkContactHint.tsx).
 */
export const ZERO_OPACITY_STOPS_WALKERS = true

/** Whether this object's own faces stop a walker. `zeroStops`: ZERO_OPACITY_STOPS_WALKERS, a parameter so a test can flip it. */
export function blocks(s: Pick<ShardModel, 'mode' | 'opacity' | 'extra'>, zeroStops: boolean = ZERO_OPACITY_STOPS_WALKERS): boolean {
  // A portal's window is never a wall, whatever its `constrain` (DECK-0003 §1.20): it could never be entered.
  if (isPortal(s)) return false
  if (!zeroStops && readOpacity(s.opacity) === 0) return false
  const c = constrainOf(s)
  return c === 'all' || (c === 'opaque' && !seeThrough(s))
}

/** A 4x4, column-major, as three.js and sno-core partMatrix write it. */
type M4 = number[]

const IDENTITY: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function mul(a: M4, b: M4): M4 {
  const out = new Array<number>(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  }
  return out
}

/**
 * One object's walls in its own render frame, model units: every corner once
 * (`corners`, three numbers each) and every triangle as three corner indices
 * (`tris`; a longer face as a fan). Made once per model and shared by every
 * placement of it (2026-10-23): a room of a Maze Kit placed many times over
 * holds its walls once, not once a placement.
 */
export interface ModelWalls {
  corners: Float64Array
  tris: Uint32Array
  /** The corners some triangle uses, each once: what a placement's bounds are taken over. */
  used: Uint32Array
}

const modelWalls = new WeakMap<ShardModel, ModelWalls>()

/** The walls of `m` in its own frame, built once per model object. */
export function wallsOf(m: ShardModel): ModelWalls {
  const held = modelWalls.get(m)
  if (held) return held
  const n = m.vertices.length
  const corners = new Float64Array(n * 3)
  m.vertices.forEach((v, q) => {
    const r = toRender(ticksOf(v))
    corners[q * 3] = r[0]; corners[q * 3 + 1] = r[1]; corners[q * 3 + 2] = r[2]
  })
  let count = 0
  for (const f of m.faces) for (let k = 1; k + 1 < f.length; k++) if (f[0] < n && f[k] < n && f[k + 1] < n) count++
  const tris = new Uint32Array(count * 3)
  const seen = new Uint8Array(n)
  let t = 0
  // A face is a triangle (§1.4); a longer one, should a reader meet it, as a fan.
  // A corner that names no vertex leaves that triangle out, as it always has.
  for (const f of m.faces) for (let k = 1; k + 1 < f.length; k++) {
    const a = f[0], b = f[k], c = f[k + 1]
    if (!(a < n && b < n && c < n)) continue
    tris[t++] = a; tris[t++] = b; tris[t++] = c
    seen[a] = 1; seen[b] = 1; seen[c] = 1
  }
  let u = 0
  for (let q = 0; q < n; q++) u += seen[q]
  const used = new Uint32Array(u)
  u = 0
  for (let q = 0; q < n; q++) if (seen[q]) used[u++] = q
  const walls = { corners, tris, used }
  modelWalls.set(m, walls)
  return walls
}

/**
 * The closed solids among a model's wall triangles: for each triangle (in
 * `tris` order) the solid it belongs to, or -1 when it belongs to none, and
 * how many solids there are. Faces are two-sided here and their winding is
 * not to be trusted (an older shard is wound any way, and the disco floor's
 * own tiles and base are wound opposite ways), so a face cannot say which of
 * its sides is inside. A closed surface can: a point is inside it when a ray
 * from the point crosses it an odd number of times, whichever way the ray
 * goes. Triangles that share an edge, corners matched by where they are
 * rather than by index, are one surface; it is closed when every edge on it
 * is shared by an even number of its triangles (a box; two blocks that touch
 * along an edge). Anything else (a plate, a room of single-plane walls, an
 * open shell, a seam with a T-junction) is no solid: it encloses nothing, as
 * sno-core orient.ts found of the bench's inside test on open shards.
 */
export interface ModelSolids {
  of: Int32Array
  count: number
}

const modelSolids = new WeakMap<ModelWalls, ModelSolids>()

/** The closed solids of `walls`, worked out once per model, and only when a walker first asks (enclosed). */
export function solidsOf(walls: ModelWalls): ModelSolids {
  const held = modelSolids.get(walls)
  if (held) return held
  const { corners, tris } = walls
  const n = tris.length / 3
  // Corners by place: two vertices at one place are one corner.
  const ids = new Map<string, number>()
  const at = (q: number): number => {
    const k = `${corners[q * 3]},${corners[q * 3 + 1]},${corners[q * 3 + 2]}`
    let id = ids.get(k)
    if (id === undefined) { id = ids.size; ids.set(k, id) }
    return id
  }
  const parent = Int32Array.from({ length: n }, (_, t) => t)
  const find = (t: number): number => { while (parent[t] !== t) { parent[t] = parent[parent[t]]; t = parent[t] } return t }
  const edges = new Map<string, number[]>()
  const flat = new Uint8Array(n)
  for (let t = 0; t < n; t++) {
    const c = [at(tris[t * 3]), at(tris[t * 3 + 1]), at(tris[t * 3 + 2])]
    // A triangle with a corner twice has no area: it bounds nothing.
    if (c[0] === c[1] || c[1] === c[2] || c[2] === c[0]) { flat[t] = 1; continue }
    for (let e = 0; e < 3; e++) {
      const a = c[e], b = c[(e + 1) % 3]
      const k = a < b ? `${a}>${b}` : `${b}>${a}`
      const on = edges.get(k)
      if (on) { parent[find(t)] = find(on[0]); on.push(t) } else edges.set(k, [t])
    }
  }
  // A surface with an edge on an odd number of its triangles is open.
  const open = new Uint8Array(n)
  for (const on of edges.values()) if (on.length % 2 === 1) open[find(on[0])] = 1
  const of = new Int32Array(n).fill(-1)
  const label = new Map<number, number>()
  for (let t = 0; t < n; t++) {
    if (flat[t]) continue
    const r = find(t)
    if (open[r]) continue
    let id = label.get(r)
    if (id === undefined) { id = label.size; label.set(r, id) }
    of[t] = id
  }
  const solids = { of, count: label.size }
  modelSolids.set(walls, solids)
  return solids
}

/** A placed object's walls where it stands: its model's, through `f`, inside `min`..`max`. */
export interface WallPlacement {
  walls: ModelWalls
  /** Column-major, from the model's render frame to the shard's. */
  f: Float64Array
  min: [number, number, number]
  max: [number, number, number]
  /** The placed object's own `bounce` (lib/walkBounce.ts), 0 for none: its faces bounce by it. */
  bounce?: Bounce
  /** The placed object's own `springboard` (lib/walkBounce.ts). */
  springboard?: boolean
  /** No one can see the placed object (lib/pointLook.ts unseenObject): a walker it stops is shown its outline. */
  unseen?: boolean
  /**
   * The moving part it moves with (WallMesh `movers`, by index): itself, or
   * the nearest moving part that places it. Absent for one that stays where
   * it is placed. WALK moves it there each frame (store/walkWalls.ts), by
   * writing where it is into `f`, `min` and `max`.
   */
  mover?: number
  /**
   * The shard's own faces, held as a placement because the shard itself
   * moves (WallMesh `movers`, SELF_MOVER): cut at the region's walls, as
   * the shard's own triangles are, wherever the motion takes them.
   */
  own?: boolean
}

/**
 * A part that moves (lib/anim.ts, any motion: turning ones too), placed
 * inside a shard (DECK-0003 §1.9), or the shard itself when it moves
 * (SELF_MOVER): its walls and those of everything it places are placements
 * of the shard's mesh, built where they are at rest, and put where they are
 * drawn by WALK each frame (store/walkWalls.ts), through the same motion
 * matrix the scene draws them with.
 */
export interface WallMover {
  /**
   * Where it is in the shard's tree of parts, and what it is: the index of
   * each part on the way down, the shard's own first ("3", or "3.0" for the
   * first part of its fourth), then the object it places ("@" and its
   * reference). An edit that moves the parts about names it again only if
   * the same object is still in that place.
   */
  key: string
  /** The part's own model: what it is called, and what it looks like. */
  model: ShardModel
  /** Its motion, at the shard's unit, through its rest frame, with the moving parts that place it (lib/walkMotion.ts WallMotion). */
  motion: WallMotion
  /** The placements of the mesh that move with it, by index: its own and those of the still objects it places. */
  placements: number[]
  /** The moving part that places it (an index into `movers`, always an earlier one), or -1 for none. */
  parent: number
}

/** The key of a shard's own motion among its moving parts (WallMover `key`): the shard itself, moving. */
export const SELF_MOVER = '~'

/**
 * The faces that stop a walker, in the shard's render frame in its own model
 * units: what ShardMesh draws, before the scene's scale and place. The
 * shard's own triangles are held here (they are the only ones cut at the
 * region's walls); each object it places is held as its model's shared walls
 * and a placement, and its triangles are worked out only when a step comes
 * near it (firstHit). Built that way, a world of rooms placed by reference
 * costs a few numbers a placement, where it once cost every corner of every
 * placement as an array of its own: entering WALK among Maze Kit rooms froze
 * the tab and grew it by gigabytes (arkinox, 2026-10-23: "I was at 1.9GB and
 * then I went into walk mode, it froze, and then I was suddenly at 6.9GB").
 */
export interface WallMesh {
  /** The shard's own triangles: nine numbers a triangle, three corners. */
  tris: Float64Array
  /** How many triangles the shard's own are. */
  own: number
  /** The shard's own walls in its model frame, whose triangles `tris` holds posed, in order; null when it blocks nothing. */
  ownWalls: ModelWalls | null
  /** The shard's own `bounce` (lib/walkBounce.ts), 0 for none: its own faces bounce by it. */
  ownBounce?: Bounce
  /** The shard's own `springboard` (lib/walkBounce.ts). */
  ownSpringboard?: boolean
  /** No one can see the shard itself (lib/pointLook.ts unseenObject). */
  ownUnseen?: boolean
  /** The objects it places, and theirs, each where it stands. */
  placements: WallPlacement[]
  /** The bounds of every corner of every triangle, own and placed, or null for no triangles. */
  min: [number, number, number] | null
  max: [number, number, number] | null
  /** The parts that move (built only for WALK, `moving`), the shard itself first when it moves (SELF_MOVER), each with the placements that move with it. */
  movers?: WallMover[]
  /** The bounds of the triangles that never move with a part (its own, and still placements), or null for none: with `movers`, what WALK widens by where they are now. */
  stillMin?: [number, number, number] | null
  stillMax?: [number, number, number] | null
}

/**
 * Every blocking triangle of `shard` and the objects it places (`placed`, as
 * sno-core resolveParts gives them), standing at `pose` as the world draws it
 * (WorldShards placeShard). A placeholder, or a part scaled out of range,
 * stops nothing: it is a cube the scene draws for something it does not have.
 *
 * `shift`, in the render frame and the shard's model units, moves every
 * triangle after the pose: WALK measures walls from the centre of the
 * shard's gibson, where a walker's offset is whole gibsons, while a
 * "corner" shard is drawn from the gibson's low corner (walkerShift). Absent
 * for a shard drawn from its centre.
 */
export function wallMesh(shard: ShardModel, placed: readonly Placed[], pose?: Pose, shift?: readonly [number, number, number], opts?: { moving?: boolean }): WallMesh {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  // The shard's own corners take the pose through their ticks, as flatten does.
  let tris = new Float64Array(0)
  // An object with `anim` (lib/anim.ts) is drawn moving, and these walls
  // stand at its rest pose. WALK (`moving`) builds them for every motion,
  // shard or part, and puts them where the object is drawn each frame
  // (store/walkWalls.ts, as WallMover); outside WALK an object that moves,
  // and everything it places, stops no walker.
  const selfMoves = hasAnim(shard)
  if (selfMoves && !opts?.moving) return { tris, own: 0, ownWalls: null, ownBounce: 0, ownSpringboard: false, placements: [], min: null, max: null }
  const ownWalls = blocks(shard) ? wallsOf(shard) : null
  // A shard that moves holds its own faces as a placement of itself (SELF_MOVER), moved with it below.
  if (ownWalls && !selfMoves) {
    const pts = shard.vertices.map((v) => toRender(posed(ticksOf(v), pose)))
    if (shift) for (const p of pts) { p[0] += shift[0]; p[1] += shift[1]; p[2] += shift[2] }
    const own = ownWalls.tris
    tris = new Float64Array(own.length * 3)
    for (let q = 0; q < own.length; q++) {
      const p = pts[own[q]]
      for (let k = 0; k < 3; k++) {
        tris[q * 3 + k] = p[k]
        if (p[k] < min[k]) min[k] = p[k]
        if (p[k] > max[k]) max[k] = p[k]
      }
    }
  }
  // The bounds of what never moves with a part: the shard's own triangles so far.
  const stillMin: [number, number, number] = [min[0], min[1], min[2]]
  const stillMax: [number, number, number] = [max[0], max[1], max[2]]
  const placements: WallPlacement[] = []
  const movers: WallMover[] = []
  /** Where the part being placed is in the tree (WallMover `key`), as indices. */
  const path: number[] = []
  // Its parts, through the pose as a turn in the render frame (Placements' `turn`).
  const root = pose ? Array.from(renderPose(pose).elements) : [...IDENTITY]
  // The shift after the turn: a translation on the left of every placement's matrix.
  if (shift) { root[12] += shift[0]; root[13] += shift[1]; root[14] += shift[2] }
  /** Where a placement's walls reach, `f` applied to its used corners, into `at`, and the mesh's bounds widened. */
  const bound = (at: WallPlacement): void => {
    const { corners: c, used } = at.walls
    const f = at.f
    for (let u = 0; u < used.length; u++) {
      const q = used[u] * 3
      const r0 = c[q], r1 = c[q + 1], r2 = c[q + 2]
      // The same arithmetic, in the same order, as the triangles firstHit makes from it.
      const x = f[0] * r0 + f[4] * r1 + f[8] * r2 + f[12]
      const y = f[1] * r0 + f[5] * r1 + f[9] * r2 + f[13]
      const z = f[2] * r0 + f[6] * r1 + f[10] * r2 + f[14]
      if (x < at.min[0]) at.min[0] = x
      if (x > at.max[0]) at.max[0] = x
      if (y < at.min[1]) at.min[1] = y
      if (y > at.max[1]) at.max[1] = y
      if (z < at.min[2]) at.min[2] = z
      if (z > at.max[2]) at.max[2] = z
    }
    for (let k = 0; k < 3; k++) { if (at.min[k] < min[k]) min[k] = at.min[k]; if (at.max[k] > max[k]) max[k] = at.max[k] }
  }
  // The shard itself moves: it is its own first moving part, its own faces
  // a placement of it (cut at the region as its own triangles are), and
  // everything it places moves with it.
  let top = -1
  if (selfMoves) {
    top = 0
    movers.push({ key: SELF_MOVER, model: shard, motion: { motions: animOf(shard), unit: shard.unit, pose: null, frame: Float64Array.from(root) }, placements: [], parent: -1 })
    if (ownWalls && ownWalls.tris.length) {
      const at: WallPlacement = { walls: ownWalls, f: Float64Array.from(root), min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], bounce: bounceOf(shard), springboard: springboardOf(shard), unseen: unseenObject(shard), own: true, mover: 0 }
      bound(at)
      movers[0].placements.push(placements.length)
      placements.push(at)
    }
  }
  const place = (parent: ShardModel, list: readonly Placed[], frame: M4, mover: number): void => {
    for (let n = 0; n < list.length; n++) {
      const p = list[n]
      const m = p.model
      if (!m || m.unit + p.part.step < 0 || m.unit + p.part.step > MAX_UNIT) continue
      const f = mul(frame, partMatrix(p.part, parent.unit, m.unit))
      // A placed object that moves carries what it places. WALK (`moving`)
      // moves its walls, and those of all it places, with it (WallMover);
      // outside WALK it stops no walker (see above).
      let moves = mover
      if (hasAnim(m)) {
        if (!opts?.moving) continue
        const motions = animOf(m)
        moves = movers.length
        movers.push({ key: `${[...path, n].join('.')}@${p.ref[1]}`, model: m, motion: { motions, unit: shard.unit, pose: null, frame: Float64Array.from(f), ...(mover >= 0 ? { outer: movers[mover].motion } : {}) }, placements: [], parent: mover })
      }
      if (blocks(m)) {
        const walls = wallsOf(m)
        if (walls.tris.length) {
          const at: WallPlacement = { walls, f: Float64Array.from(f), min: [Infinity, Infinity, Infinity] as [number, number, number], max: [-Infinity, -Infinity, -Infinity] as [number, number, number], bounce: bounceOf(m), springboard: springboardOf(m), unseen: unseenObject(m) }
          bound(at)
          if (moves >= 0) { at.mover = moves; movers[moves].placements.push(placements.length) }
          else for (let k = 0; k < 3; k++) { if (at.min[k] < stillMin[k]) stillMin[k] = at.min[k]; if (at.max[k] > stillMax[k]) stillMax[k] = at.max[k] }
          placements.push(at)
        }
      }
      if (p.children.length) { path.push(n); place(m, p.children, f, moves); path.pop() }
    }
  }
  place(shard, placed, root, top)
  const any = tris.length > 0 || placements.length > 0
  const mesh: WallMesh = { tris, own: tris.length / 9, ownWalls, ownBounce: bounceOf(shard), ownSpringboard: springboardOf(shard), ownUnseen: unseenObject(shard), placements, min: any ? min : null, max: any ? max : null }
  if (movers.length) {
    const still = stillMin[0] <= stillMax[0]
    mesh.movers = movers
    mesh.stillMin = still ? stillMin : null
    mesh.stillMax = still ? stillMax : null
  }
  return mesh
}

/**
 * The shift (wallMesh) that measures a shard's walls from the centre of its
 * gibson, in the render frame (cyberspace Z flipped, store/walkWalls.ts
 * WALL_AXES) and the shard's model units of 2^unit gibsons.
 *
 * Only for a shard that says "origin": "corner" (DECK-0003 §1.21). A walker
 * is a point at the centre of its gibson (DECK-0003 §1.12), and such a shard
 * is drawn with its origin at its gibson's low corner in Cyberspace's axes,
 * (x, y, z) (space.ts shardOriginPoint), so a walker's offset from its
 * origin is a whole number of gibsons plus a half on every axis. Every test
 * WALK makes is written in whole gibsons from the shard's coordinate: the
 * bigint boxes a step is set aside by, the reach, the rooms. Moving the walls
 * half a gibson, once, where they are built, keeps all of that whole, and the
 * walls are still exactly where the shard is drawn: down Cyberspace's X, Y
 * and Z, and so up the render frame's Z, which is Cyberspace's Z flipped.
 * Half a gibson is a power of two of a model unit, so the move is exact in a
 * double.
 */
export function walkerShift(unit: number): [number, number, number] {
  const h = 0.5 / 2 ** unit
  return [-h, -h, h]
}

/** Two faces this close along a step, as a share of its distance (at least one model unit), are flush: float rounding only. */
const TIE = 1e-9

/** Barycentric slack: a ray through an edge or a corner hits, so two triangles that share an edge leave no seam. */
const EDGE_SLACK = 1e-9
/** The box reject's slack, in model units: it only ever lets a borderline triangle on to the exact test, never decides a hit. */
const NEAR = 1e-9
/**
 * Below this share of its own size squared, a triangle is seen edge-on along
 * the ray: parallel to the step, never crossed. Relative, so a part placed far
 * finer than its parent (a tick-sized tile at a unit 20 below) is still a wall.
 */
const FLAT = 1e-12

/** One placement's corners where it stands, written here a step at a time and reused: no step allocates. */
let scratch = new Float64Array(0)

/**
 * A shard's own triangles, bucketed by a coarse grid over their bounds, so a
 * question about a small box (a step, the ground under a walker, the eye's
 * line) reads the few triangles near it instead of every one: a landscape
 * tile is some 2,200 (arkinox, 2026-11-23; the WALK ground asks several times
 * a frame). Built once per mesh, on first use, for meshes of TRI_GRID_MIN
 * triangles or more; it only ever narrows which triangles are tested, in
 * their own order, so every answer is the one the full loop gives.
 */
interface TriGrid {
  lo: [number, number, number]
  /** The largest of the bounds' distances from the model's origin, for the slack (gridNear). */
  ext: number
  /** Cells per axis, and each cell's size per axis in model units. */
  n: [number, number, number]
  size: [number, number, number]
  /** For each cell, where its triangles start in `items` (one more entry than cells). */
  start: Int32Array
  /** Triangle numbers (the triangle at tris[9 n]), cell by cell, ascending within each cell. */
  items: Int32Array
  /** Which question last took each triangle, so one taken through two cells is taken once. */
  seen: Uint32Array
  stamp: number
}

/** Meshes this small are read whole: a grid would cost more than it saves. */
const TRI_GRID_MIN = 128

/** The most cells along an axis. */
const TRI_GRID_CELLS = 24

const triGrids = new WeakMap<Float64Array, TriGrid | null>()

/** For tests: off, every question reads every triangle, as before the grid, to hold the two answers side by side. */
export const triGridUse = { on: true }

function triGrid(t: Float64Array): TriGrid | null {
  const held = triGrids.get(t)
  if (held !== undefined) return held
  const count = t.length / 9
  if (count < TRI_GRID_MIN) { triGrids.set(t, null); return null }
  const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let q = 0; q < t.length; q += 3) for (let k = 0; k < 3; k++) { if (t[q + k] < lo[k]) lo[k] = t[q + k]; if (t[q + k] > hi[k]) hi[k] = t[q + k] }
  const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  if (!(ext > 0) || !Number.isFinite(ext)) { triGrids.set(t, null); return null }
  const cell = ext / TRI_GRID_CELLS
  const n = [0, 1, 2].map((k) => Math.max(1, Math.min(TRI_GRID_CELLS, Math.ceil((hi[k] - lo[k]) / cell)))) as [number, number, number]
  const size = [0, 1, 2].map((k) => Math.max((hi[k] - lo[k]) / n[k], 1e-12)) as [number, number, number]
  const at = (v: number, k: number): number => Math.max(0, Math.min(n[k] - 1, Math.floor((v - lo[k]) / size[k])))
  const cells = n[0] * n[1] * n[2]
  const counts = new Int32Array(cells + 1)
  const range = (q: number, out: number[]): void => {
    for (let k = 0; k < 3; k++) {
      const a = Math.min(t[q + k], t[q + 3 + k], t[q + 6 + k]), b = Math.max(t[q + k], t[q + 3 + k], t[q + 6 + k])
      out[k * 2] = at(a - NEAR, k)
      out[k * 2 + 1] = at(b + NEAR, k)
    }
  }
  const r = [0, 0, 0, 0, 0, 0]
  for (let m = 0; m < count; m++) {
    range(m * 9, r)
    for (let x = r[0]; x <= r[1]; x++) for (let y = r[2]; y <= r[3]; y++) for (let z = r[4]; z <= r[5]; z++) counts[(x * n[1] + y) * n[2] + z + 1]++
  }
  for (let c = 0; c < cells; c++) counts[c + 1] += counts[c]
  const items = new Int32Array(counts[cells])
  const fill = counts.slice(0, cells)
  for (let m = 0; m < count; m++) {
    range(m * 9, r)
    for (let x = r[0]; x <= r[1]; x++) for (let y = r[2]; y <= r[3]; y++) for (let z = r[4]; z <= r[5]; z++) items[fill[(x * n[1] + y) * n[2] + z]++] = m
  }
  const g: TriGrid = { lo, ext: Math.max(...lo.map(Math.abs), ...hi.map(Math.abs)), n, size, start: counts, items, seen: new Uint32Array(count), stamp: 0 }
  triGrids.set(t, g)
  return g
}

/** Reused by gridNear: the triangle numbers a question takes. */
let gridPick = new Int32Array(64)

/** Reused by gridNear: the cell ranges a question covers. */
const gridRange = [0, 0, 0, 0, 0, 0]

/** Reused by firstHit: the box its step's line spans. */
const hitLo = [0, 0, 0], hitHi = [0, 0, 0]

/**
 * The triangle numbers of `t` whose grid cells meet the box `lo`..`hi`
 * (model units), ascending, in gridPick: how many. -1 when there is no grid
 * or the box takes in most of it, and the caller reads every triangle.
 */
function gridNear(t: Float64Array, lo: readonly number[], hi: readonly number[]): number {
  if (!triGridUse.on) return -1
  const g = triGrid(t)
  if (!g) return -1
  const r = gridRange
  let cells = 1
  for (let k = 0; k < 3; k++) {
    // A hit's place is a mix of corners with weights a hair below zero (EDGE_SLACK), so a little past a triangle's own bounds: widened as firstHit widens a placement's.
    const pad = NEAR + 1e-8 * (Math.abs(lo[k]) + Math.abs(hi[k]) + g.ext + 1)
    const a = Math.floor((lo[k] - pad - g.lo[k]) / g.size[k]), b = Math.floor((hi[k] + pad - g.lo[k]) / g.size[k])
    if (b < 0 || a > g.n[k] - 1 || !(a <= b)) return 0
    r[k * 2] = Math.max(0, a)
    r[k * 2 + 1] = Math.min(g.n[k] - 1, b)
    cells *= r[k * 2 + 1] - r[k * 2] + 1
  }
  if (cells * 2 > g.n[0] * g.n[1] * g.n[2]) return -1
  g.stamp = (g.stamp + 1) >>> 0
  if (g.stamp === 0) { g.seen.fill(0); g.stamp = 1 }
  let m = 0
  for (let x = r[0]; x <= r[1]; x++) for (let y = r[2]; y <= r[3]; y++) for (let z = r[4]; z <= r[5]; z++) {
    const c = (x * g.n[1] + y) * g.n[2] + z
    for (let e = g.start[c]; e < g.start[c + 1]; e++) {
      const tri = g.items[e]
      if (g.seen[tri] === g.stamp) continue
      g.seen[tri] = g.stamp
      if (m === gridPick.length) { const grown = new Int32Array(m * 2); grown.set(gridPick); gridPick = grown }
      gridPick[m++] = tri
    }
  }
  gridPick.subarray(0, m).sort()
  return m
}

/**
 * How far along a straight step the first blocking face is, in model units,
 * or null when nothing is in the way. The step starts at `o` (the shard's
 * render frame, model units) and goes `s` (+1 or -1) along render axis `i`,
 * at most `maxT`. A face nearer than `minT` is the one the walker stands on,
 * and does not hold it: it can always step off. A face at exactly `maxT`
 * does: a step never lands on a wall. A negative `minT` counts a face up to
 * that far behind the start too, at its own (negative) distance: a walker
 * standing exactly on a floor (store/walkWalls.ts stepLimit, `stand`). With
 * `clip`, a hit on the shard's own faces counts only inside the region box,
 * where those faces are drawn.
 *
 * A placed object is passed by when the step's line misses its bounds, and
 * otherwise its corners are put where it stands with exactly the arithmetic
 * that once made its triangles ahead of time, so every hit is the same
 * number to the last bit (walkConstrain.test.ts holds the old way beside the
 * new one).
 *
 * With `who`, the `bounce` of the payload that owns the face it returns is
 * written there (lib/walkBounce.ts): the shard's own for its own faces, a
 * placed object's for that object's, 0 when nothing is hit, and its
 * `springboard` beside it. Of two faces at the same distance, within float
 * rounding, one with a bounce is the one returned. With a `mover` field
 * there, the moving part the face moves with is written too (WallPlacement
 * `mover`), -1 for a face that stays put. `skip` leaves out every moving
 * part (SKIP_MOVERS) or one by its index: a ride asks the walls around its
 * car without the car (store/useWalk.ts).
 */
export function firstHit(mesh: WallMesh, o: readonly [number, number, number], i: 0 | 1 | 2, s: 1 | -1, maxT: number, minT: number, clip?: Box, who?: { bounce: Bounce; springboard?: boolean; unseen?: boolean; mover?: number }, skip: number = SKIP_NONE): number | null {
  const j = (i + 1) % 3, k = (i + 2) % 3
  const pj = o[j], pk = o[k], pi = o[i]
  let best: number | null = null
  let bestBounce: Bounce = 0
  let bestSpring = false
  /** The owner of the triangles being tested now: what a hit among them bounces by. */
  let owner: Bounce = mesh.ownBounce ?? 0
  let ownerSpring = mesh.ownSpringboard ?? false
  let ownerUnseen = mesh.ownUnseen ?? false
  let bestUnseen = false
  let ownerMover = -1
  let bestMover = -1
  // One triangle: the cheap rejects, then the exact test.
  const test = (t: Float64Array, a: number, b: number, c: number, own: boolean): void => {
    const aj = t[a + j], ak = t[a + k], bj = t[b + j], bk = t[b + k], cj = t[c + j], ck = t[c + k]
    // Cheap rejects first: the ray's line passes beside the triangle.
    if (pj < Math.min(aj, bj, cj) - NEAR || pj > Math.max(aj, bj, cj) + NEAR) return
    if (pk < Math.min(ak, bk, ck) - NEAR || pk > Math.max(ak, bk, ck) + NEAR) return
    const d = (bj - aj) * (ck - ak) - (bk - ak) * (cj - aj)
    const span = Math.max(Math.max(aj, bj, cj) - Math.min(aj, bj, cj), Math.max(ak, bk, ck) - Math.min(ak, bk, ck))
    if (Math.abs(d) <= FLAT * span * span) return
    const wa = ((bj - pj) * (ck - pk) - (bk - pk) * (cj - pj)) / d
    const wb = ((cj - pj) * (ak - pk) - (ck - pk) * (aj - pj)) / d
    const wc = 1 - wa - wb
    if (wa < -EDGE_SLACK || wb < -EDGE_SLACK || wc < -EDGE_SLACK) return
    const h = wa * t[a + i] + wb * t[b + i] + wc * t[c + i]
    const along = (h - pi) * s
    if (!(along > minT) || along > maxT) return
    // Nearer wins, exactly as it always has; only on a tie (within float
    // rounding, TIE) between a face with a bounce and one without does the
    // bounce win: a pad flush with a floor, placed or the shard's own.
    if (best !== null) {
      const split = (owner !== 0) !== (bestBounce !== 0) && Math.abs(along - best) <= TIE * Math.max(1, Math.abs(best))
      if (split ? owner === 0 : along >= best) return
    }
    if (clip && own) {
      const hit = [0, 0, 0]
      hit[i] = h; hit[j] = pj; hit[k] = pk
      let inside = true
      for (let q = 0; q < 3; q++) if (hit[q] < clip.min[q] - EDGE_SLACK || hit[q] > clip.max[q] + EDGE_SLACK) inside = false
      if (!inside) return
    }
    best = along
    bestBounce = owner
    bestSpring = ownerSpring
    bestUnseen = ownerUnseen
    bestMover = ownerMover
  }
  const t = mesh.tris
  // Only the triangles near the step's line (TriGrid), in their own order: the same answer as all of them.
  const rlo = hitLo, rhi = hitHi
  rlo[j] = pj - NEAR; rhi[j] = pj + NEAR; rlo[k] = pk - NEAR; rhi[k] = pk + NEAR
  const a0 = pi + s * Math.min(0, minT), a1 = pi + s * maxT
  rlo[i] = Math.min(a0, a1); rhi[i] = Math.max(a0, a1)
  const picked = Number.isFinite(maxT) ? gridNear(t, rlo, rhi) : -1
  if (picked < 0) for (let n = 0; n < t.length; n += 9) test(t, n, n + 3, n + 6, true)
  else for (let q = 0; q < picked; q++) { const n = gridPick[q] * 9; test(t, n, n + 3, n + 6, true) }
  for (const p of mesh.placements) {
    // A moving part asked about without itself (SKIP_MOVERS, or its own index).
    if (skip !== SKIP_NONE && p.mover !== undefined && (skip === SKIP_MOVERS || p.mover === skip)) continue
    // The step's line beside the placement's bounds misses every one of its
    // triangles (each lies inside them); NEAR as the triangle test has it.
    if (pj < p.min[j] - NEAR || pj > p.max[j] + NEAR || pk < p.min[k] - NEAR || pk > p.max[k] + NEAR) continue
    // Along the step: a hit is a mix of a triangle's corners with weights no
    // further below zero than EDGE_SLACK, so it lies within the bounds widened
    // by far less than `wide`.
    const wide = NEAR + 1e-8 * (Math.abs(p.min[i]) + Math.abs(p.max[i]) + 1)
    const near = s > 0 ? p.min[i] - wide - pi : pi - (p.max[i] + wide)
    const far = s > 0 ? p.max[i] + wide - pi : pi - (p.min[i] - wide)
    if (far <= minT || near > maxT || (best !== null && near >= best)) continue
    const { corners, tris } = p.walls
    const f = p.f
    if (scratch.length < corners.length) scratch = new Float64Array(Math.max(corners.length, scratch.length * 2))
    for (let q = 0; q < corners.length; q += 3) {
      const r0 = corners[q], r1 = corners[q + 1], r2 = corners[q + 2]
      scratch[q] = f[0] * r0 + f[4] * r1 + f[8] * r2 + f[12]
      scratch[q + 1] = f[1] * r0 + f[5] * r1 + f[9] * r2 + f[13]
      scratch[q + 2] = f[2] * r0 + f[6] * r1 + f[10] * r2 + f[14]
    }
    owner = p.bounce ?? 0
    ownerSpring = p.springboard ?? false
    ownerUnseen = p.unseen ?? false
    ownerMover = p.mover ?? -1
    const own = p.own === true
    for (let n = 0; n < tris.length; n += 3) test(scratch, tris[n] * 3, tris[n + 1] * 3, tris[n + 2] * 3, own)
  }
  if (who) {
    who.bounce = best === null ? 0 : bestBounce; who.springboard = best !== null && bestSpring
    if ('unseen' in who) who.unseen = best !== null && bestUnseen
    if ('mover' in who) who.mover = best === null ? -1 : bestMover
  }
  return best
}

/** firstHit's `skip`: every placement counts. */
export const SKIP_NONE = -1
/** firstHit's `skip`: no placement that moves with a part counts (WallPlacement `mover`); a mover's own index skips that one alone. */
export const SKIP_MOVERS = -2

/**
 * A ray mostly up, slanted so that on the lattice's axis-aligned shapes it
 * crosses faces, not edges or corners (as sno-core orient.ts slants its own).
 */
const UPWARD: readonly [number, number, number] = [0.0173, 1, 0.0237]

/**
 * Whether `p` (the shard's render frame, model units) is inside one of the
 * closed solids of `mesh` (solidsOf): its ray crosses that solid an odd
 * number of times. Open surfaces never enclose. With `clip`, the shard's own
 * solids enclose only inside the region box, where they are drawn. With
 * `only`, moving part `only`'s solids alone are asked (WallPlacement
 * `mover`), where they stand now.
 */
export function enclosed(mesh: WallMesh, p: readonly [number, number, number], clip?: Box, only = -1): boolean {
  const d = UPWARD
  // Moller and Trumbore, counting crossings strictly ahead of `p`.
  const crosses = (t: Float64Array, a: number, b: number, c: number): boolean => {
    // Cheap rejects first. The ray rises 1 a unit along it, so over the
    // triangle's heights it drifts only a little in X and Z: a triangle
    // wholly below `p`, or beside that drift, is not crossed.
    const yHi = Math.max(t[a + 1], t[b + 1], t[c + 1]) - p[1]
    if (yHi < -NEAR) return false
    const s0 = Math.max(0, Math.min(t[a + 1], t[b + 1], t[c + 1]) - p[1]), s1 = Math.max(0, yHi)
    // The drift is upward-signed in X and Z (UPWARD's are positive), so the ray spans p + d*s0 .. p + d*s1 there.
    if (Math.max(t[a], t[b], t[c]) < p[0] + d[0] * s0 - NEAR || Math.min(t[a], t[b], t[c]) > p[0] + d[0] * s1 + NEAR) return false
    if (Math.max(t[a + 2], t[b + 2], t[c + 2]) < p[2] + d[2] * s0 - NEAR || Math.min(t[a + 2], t[b + 2], t[c + 2]) > p[2] + d[2] * s1 + NEAR) return false
    const e1x = t[b] - t[a], e1y = t[b + 1] - t[a + 1], e1z = t[b + 2] - t[a + 2]
    const e2x = t[c] - t[a], e2y = t[c + 1] - t[a + 1], e2z = t[c + 2] - t[a + 2]
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x
    const det = e1x * px + e1y * py + e1z * pz
    const size = Math.hypot(e1x, e1y, e1z) * Math.hypot(e2x, e2y, e2z)
    if (!(Math.abs(det) > FLAT * size)) return false
    const tx = p[0] - t[a], ty = p[1] - t[a + 1], tz = p[2] - t[a + 2]
    const u = (tx * px + ty * py + tz * pz) / det
    if (u < 0 || u > 1) return false
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
    if (v < 0 || u + v > 1) return false
    return (e2x * qx + e2y * qy + e2z * qz) / det > 0
  }
  const odd = (walls: ModelWalls, t: Float64Array, stride: 9 | 3, idx: Uint32Array | null): boolean => {
    const { of, count } = solidsOf(walls)
    if (count === 0) return false
    const parity = new Uint8Array(count)
    const n = of.length
    for (let q = 0; q < n; q++) {
      const s = of[q]
      if (s < 0) continue
      const hit = idx ? crosses(t, idx[q * 3] * 3, idx[q * 3 + 1] * 3, idx[q * 3 + 2] * 3) : crosses(t, q * stride, q * stride + 3, q * stride + 6)
      if (hit) parity[s] ^= 1
    }
    return parity.some((x) => x === 1)
  }
  const inClip = !clip || p.every((v, q) => v >= clip.min[q] - EDGE_SLACK && v <= clip.max[q] + EDGE_SLACK)
  if (only < 0 && mesh.ownWalls && mesh.own > 0 && inClip && odd(mesh.ownWalls, mesh.tris, 9, null)) return true
  for (const pl of mesh.placements) {
    if (only >= 0 && pl.mover !== only) continue
    // A point outside a placement's bounds is inside none of its solids.
    if (p.some((v, q) => v < pl.min[q] - NEAR || v > pl.max[q] + NEAR)) continue
    const { corners, tris } = pl.walls
    const f = pl.f
    if (scratch.length < corners.length) scratch = new Float64Array(Math.max(corners.length, scratch.length * 2))
    for (let q = 0; q < corners.length; q += 3) {
      const r0 = corners[q], r1 = corners[q + 1], r2 = corners[q + 2]
      scratch[q] = f[0] * r0 + f[4] * r1 + f[8] * r2 + f[12]
      scratch[q + 1] = f[1] * r0 + f[5] * r1 + f[9] * r2 + f[13]
      scratch[q + 2] = f[2] * r0 + f[6] * r1 + f[10] * r2 + f[14]
    }
    // A moving shard's own faces (WallPlacement `own`) enclose only inside the region box, as its own triangles do.
    if (pl.own && !inClip) continue
    if (odd(pl.walls, scratch, 3, tris)) return true
  }
  return false
}

/** One placement's corners where it stands, for the eye's triangles (trianglesNear): their own, so they never share firstHit's. */
let eyeScratch = new Float64Array(0)

/** Whether triangle a, b, c (in `t`) has corners on both sides of, or inside, the box lo..hi on every axis. */
function triMeetsBox(t: Float64Array, a: number, b: number, c: number, lo: readonly number[], hi: readonly number[]): boolean {
  for (let q = 0; q < 3; q++) {
    if (Math.max(t[a + q], t[b + q], t[c + q]) < lo[q]) return false
    if (Math.min(t[a + q], t[b + q], t[c + q]) > hi[q]) return false
  }
  return true
}

/**
 * The blocking triangles of `mesh` that come into the box `lo`..`hi` (the
 * shard's render frame, model units), nine numbers each, for the WALK eye's
 * tests (store/walkWalls.ts eyeReach): gathered once a question, so the
 * questions it asks again and again as it steps the eye back look only at
 * what is near. A placement wholly outside the box is passed by. With
 * `clip`, the shard's own triangles wholly outside the region box are left
 * out, where they are not drawn; one that crosses the region's wall is kept
 * whole, which can only hold the eye further back, never let it through.
 * With `still`, every moving part's placements (WallPlacement `mover`) are
 * left out: the still walls alone.
 */
export function trianglesNear(mesh: WallMesh, lo: readonly number[], hi: readonly number[], clip?: Box, still = false): Float64Array {
  const out: number[] = []
  const take = (t: Float64Array, a: number, b: number, c: number): void => {
    out.push(t[a], t[a + 1], t[a + 2], t[b], t[b + 1], t[b + 2], t[c], t[c + 1], t[c + 2])
  }
  const t = mesh.tris
  const near = (n: number): void => {
    if (!triMeetsBox(t, n, n + 3, n + 6, lo, hi)) return
    if (clip && !triMeetsBox(t, n, n + 3, n + 6, clip.min, clip.max)) return
    take(t, n, n + 3, n + 6)
  }
  // Only the triangles near the box (TriGrid), in their own order.
  const picked = gridNear(t, lo, hi)
  if (picked < 0) for (let n = 0; n < t.length; n += 9) near(n)
  else for (let q = 0; q < picked; q++) near(gridPick[q] * 9)
  for (const p of mesh.placements) {
    if (still && p.mover !== undefined) continue
    let apart = false
    for (let q = 0; q < 3; q++) if (hi[q] < p.min[q] - NEAR || lo[q] > p.max[q] + NEAR) apart = true
    if (apart) continue
    const { corners, tris } = p.walls
    const f = p.f
    if (eyeScratch.length < corners.length) eyeScratch = new Float64Array(Math.max(corners.length, eyeScratch.length * 2))
    for (let q = 0; q < corners.length; q += 3) {
      const r0 = corners[q], r1 = corners[q + 1], r2 = corners[q + 2]
      eyeScratch[q] = f[0] * r0 + f[4] * r1 + f[8] * r2 + f[12]
      eyeScratch[q + 1] = f[1] * r0 + f[5] * r1 + f[9] * r2 + f[13]
      eyeScratch[q + 2] = f[2] * r0 + f[6] * r1 + f[10] * r2 + f[14]
    }
    for (let n = 0; n < tris.length; n += 3) {
      const a = tris[n] * 3, b = tris[n + 1] * 3, c = tris[n + 2] * 3
      if (!triMeetsBox(eyeScratch, a, b, c, lo, hi)) continue
      // A moving shard's own faces (WallPlacement `own`) are cut at the region box, as its own triangles are.
      if (clip && p.own && !triMeetsBox(eyeScratch, a, b, c, clip.min, clip.max)) continue
      take(eyeScratch, a, b, c)
    }
  }
  return Float64Array.from(out)
}

/** Triangle `n` of `tris` (trianglesNear)'s normal, unit length, into `out`; false for a sliver with none. */
export function triangleNormal(tris: Float64Array, n: number, out: number[]): boolean {
  const e1x = tris[n + 3] - tris[n], e1y = tris[n + 4] - tris[n + 1], e1z = tris[n + 5] - tris[n + 2]
  const e2x = tris[n + 6] - tris[n], e2y = tris[n + 7] - tris[n + 1], e2z = tris[n + 8] - tris[n + 2]
  const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x
  const len = Math.hypot(nx, ny, nz)
  if (!(len > FLAT * Math.hypot(e1x, e1y, e1z) * Math.hypot(e2x, e2y, e2z)) || !(len > 0)) return false
  out[0] = nx / len; out[1] = ny / len; out[2] = nz / len
  return true
}

/**
 * The first triangle of `tris` (trianglesNear) a straight segment crosses, in
 * any direction: the WALK eye's line from the walker's point out to the eye,
 * which unlike a step need not run along an axis. The segment is `o + s * d`
 * for `s` in (`minS`, 1]. Returns the share `s` of the nearest hit and how
 * squarely the segment meets that face (the cosine between them, 0 edge-on to
 * 1 head-on), or null when it crosses nothing.
 */
export function segmentHit(tris: Float64Array, o: readonly [number, number, number], d: readonly [number, number, number], minS: number): { s: number; square: number } | null {
  const len = Math.hypot(d[0], d[1], d[2])
  if (!(len > 0)) return null
  let best: { s: number; square: number } | null = null
  for (let a = 0; a < tris.length; a += 9) {
    const b = a + 3, c = a + 6
    // Moller and Trumbore, as `enclosed` crosses.
    const e1x = tris[b] - tris[a], e1y = tris[b + 1] - tris[a + 1], e1z = tris[b + 2] - tris[a + 2]
    const e2x = tris[c] - tris[a], e2y = tris[c + 1] - tris[a + 1], e2z = tris[c + 2] - tris[a + 2]
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x
    const det = e1x * px + e1y * py + e1z * pz
    const size = Math.hypot(e1x, e1y, e1z) * Math.hypot(e2x, e2y, e2z)
    if (!(Math.abs(det) > FLAT * size * len)) continue
    const tx = o[0] - tris[a], ty = o[1] - tris[a + 1], tz = o[2] - tris[a + 2]
    const u = (tx * px + ty * py + tz * pz) / det
    if (u < -EDGE_SLACK || u > 1 + EDGE_SLACK) continue
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
    if (v < -EDGE_SLACK || u + v > 1 + EDGE_SLACK) continue
    const s = (e2x * qx + e2y * qy + e2z * qz) / det
    if (!(s > minS) || s > 1) continue
    if (best !== null && s >= best.s) continue
    // |n . d| / (|n| |d|), with n = e1 x e2.
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x
    best = { s, square: Math.abs(nx * d[0] + ny * d[1] + nz * d[2]) / (Math.hypot(nx, ny, nz) * len) }
  }
  return best
}

/** A face a straight segment meets (sweepHit): how far along it, the face's unit normal (render frame), and the moving part it moves with (-1 for none). */
export interface SweepHit { s: number; n: [number, number, number]; mover: number }

/** One placement's corners where it stands, for sweepHit: its own, so they never share firstHit's or the eye's. */
let sweepScratch = new Float64Array(0)

/**
 * The first face of `mesh` a straight segment `o + s * d` (the shard's render
 * frame, model units) meets for `s` in (`minS`, 1], in any direction: the
 * WALK body's own question while a moving object carries or pushes it
 * (store/walkBody.ts), which unlike a step need not run along an axis. The
 * shard's own faces count only inside `clip` (where they are drawn), its own
 * triangles and a moving shard's own placement alike. `skip` leaves out
 * every moving part (SKIP_MOVERS) or one by its index, as firstHit's does;
 * `only` (a moving part's index) asks that part's placements alone. Null
 * when it meets nothing.
 */
export function sweepHit(mesh: WallMesh, o: readonly [number, number, number], d: readonly [number, number, number], minS: number, clip?: Box, skip: number = SKIP_NONE, only = -1): SweepHit | null {
  const len = Math.hypot(d[0], d[1], d[2])
  if (!(len > 0)) return null
  let best: SweepHit | null = null
  let ownerMover = -1
  const lo = [0, 1, 2].map((k) => Math.min(o[k], o[k] + d[k]) - NEAR)
  const hi = [0, 1, 2].map((k) => Math.max(o[k], o[k] + d[k]) + NEAR)
  const test = (t: Float64Array, a: number, b: number, c: number, own: boolean): void => {
    // The segment's box beside the triangle's: it cannot meet it.
    for (let q = 0; q < 3; q++) {
      if (Math.max(t[a + q], t[b + q], t[c + q]) < lo[q] || Math.min(t[a + q], t[b + q], t[c + q]) > hi[q]) return
    }
    const e1x = t[b] - t[a], e1y = t[b + 1] - t[a + 1], e1z = t[b + 2] - t[a + 2]
    const e2x = t[c] - t[a], e2y = t[c + 1] - t[a + 1], e2z = t[c + 2] - t[a + 2]
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x
    const det = e1x * px + e1y * py + e1z * pz
    const size = Math.hypot(e1x, e1y, e1z) * Math.hypot(e2x, e2y, e2z)
    if (!(Math.abs(det) > FLAT * size * len)) return
    const tx = o[0] - t[a], ty = o[1] - t[a + 1], tz = o[2] - t[a + 2]
    const u = (tx * px + ty * py + tz * pz) / det
    if (u < -EDGE_SLACK || u > 1 + EDGE_SLACK) return
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
    if (v < -EDGE_SLACK || u + v > 1 + EDGE_SLACK) return
    const sh = (e2x * qx + e2y * qy + e2z * qz) / det
    if (!(sh > minS) || sh > 1) return
    if (best !== null && sh >= best.s) return
    if (clip && own) {
      for (let q = 0; q < 3; q++) {
        const h = o[q] + d[q] * sh
        if (h < clip.min[q] - EDGE_SLACK || h > clip.max[q] + EDGE_SLACK) return
      }
    }
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x
    const nl = Math.hypot(nx, ny, nz)
    best = { s: sh, n: [nx / nl, ny / nl, nz / nl], mover: ownerMover }
  }
  if (only < 0) {
    const t = mesh.tris
    const picked = gridNear(t, lo, hi)
    if (picked < 0) for (let n = 0; n < t.length; n += 9) test(t, n, n + 3, n + 6, true)
    else for (let q = 0; q < picked; q++) { const n = gridPick[q] * 9; test(t, n, n + 3, n + 6, true) }
  }
  for (const p of mesh.placements) {
    if (only >= 0 ? p.mover !== only : skip !== SKIP_NONE && p.mover !== undefined && (skip === SKIP_MOVERS || p.mover === skip)) continue
    let apart = false
    for (let q = 0; q < 3; q++) if (hi[q] < p.min[q] - NEAR || lo[q] > p.max[q] + NEAR) apart = true
    if (apart) continue
    const { corners, tris } = p.walls
    const f = p.f
    if (sweepScratch.length < corners.length) sweepScratch = new Float64Array(Math.max(corners.length, sweepScratch.length * 2))
    for (let q = 0; q < corners.length; q += 3) {
      const r0 = corners[q], r1 = corners[q + 1], r2 = corners[q + 2]
      sweepScratch[q] = f[0] * r0 + f[4] * r1 + f[8] * r2 + f[12]
      sweepScratch[q + 1] = f[1] * r0 + f[5] * r1 + f[9] * r2 + f[13]
      sweepScratch[q + 2] = f[2] * r0 + f[6] * r1 + f[10] * r2 + f[14]
    }
    ownerMover = p.mover ?? -1
    const own = p.own === true
    for (let n = 0; n < tris.length; n += 3) test(sweepScratch, tris[n] * 3, tris[n + 1] * 3, tris[n + 2] * 3, own)
  }
  return best
}

/**
 * Where moving part `only` of `mesh` crosses the band a line sweeps in a
 * frame: from `o` to `o + d` (its foot, where it was), and on to where it
 * is now (`o + w`, the foot, and `o + w + d`, the head). An edge of one of
 * the part's triangles through the band is a part that came across the
 * line between two frames, too thin to be met by the line where it was or
 * where it is (a bar at the knees faster than its own thickness a frame).
 * How far along the line it crosses (0 the foot, 1 the head), the lowest
 * crossing, or null.
 */
export function bandHit(mesh: WallMesh, o: readonly [number, number, number], d: readonly [number, number, number], w: readonly [number, number, number], only: number): number | null {
  const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  if (!(dd > 0)) return null
  // The band as two triangles: foot then, foot now, head now; foot then, head now, head then.
  const band = bandScratch, lo = bandLo, hi = bandHi
  for (let k = 0; k < 3; k++) {
    const f1 = o[k] + w[k], h1 = f1 + d[k], h0 = o[k] + d[k]
    band[k] = o[k]; band[3 + k] = f1; band[6 + k] = h1; band[9 + k] = o[k]; band[12 + k] = h1; band[15 + k] = h0
    lo[k] = Math.min(o[k], f1, h1, h0)
    hi[k] = Math.max(o[k], f1, h1, h0)
  }
  let best: number | null = null
  const from = bandFrom, e = bandEdge
  const edge = (t: Float64Array, a: number, b: number): void => {
    for (let q = 0; q < 3; q++) if (Math.max(t[a + q], t[b + q]) < lo[q] || Math.min(t[a + q], t[b + q]) > hi[q]) return
    for (let q = 0; q < 3; q++) { from[q] = t[a + q]; e[q] = t[b + q] - t[a + q] }
    const h = segmentHit(band, from, e, 0)
    if (!h || h.s > 1) return
    const px = t[a] + e[0] * h.s - o[0], py = t[a + 1] + e[1] * h.s - o[1], pz = t[a + 2] + e[2] * h.s - o[2]
    const along = Math.min(1, Math.max(0, (px * d[0] + py * d[1] + pz * d[2]) / dd))
    if (best === null || along < best) best = along
  }
  for (const p of mesh.placements) {
    if (p.mover !== only) continue
    let apart = false
    for (let q = 0; q < 3; q++) if (hi[q] < p.min[q] - NEAR || lo[q] > p.max[q] + NEAR) apart = true
    if (apart) continue
    const { corners, tris } = p.walls
    const f = p.f
    if (sweepScratch.length < corners.length) sweepScratch = new Float64Array(Math.max(corners.length, sweepScratch.length * 2))
    for (let q = 0; q < corners.length; q += 3) {
      const r0 = corners[q], r1 = corners[q + 1], r2 = corners[q + 2]
      sweepScratch[q] = f[0] * r0 + f[4] * r1 + f[8] * r2 + f[12]
      sweepScratch[q + 1] = f[1] * r0 + f[5] * r1 + f[9] * r2 + f[13]
      sweepScratch[q + 2] = f[2] * r0 + f[6] * r1 + f[10] * r2 + f[14]
    }
    for (let n = 0; n < tris.length; n += 3) {
      const a = tris[n] * 3, b = tris[n + 1] * 3, c = tris[n + 2] * 3
      edge(sweepScratch, a, b)
      edge(sweepScratch, b, c)
      edge(sweepScratch, c, a)
    }
  }
  return best
}

/** Working space for bandHit, reused (a frame of the ride asks it for every side of the body): the band's two triangles, its bounds, and an edge. */
const bandScratch = new Float64Array(18)
const bandLo = [0, 0, 0], bandHi = [0, 0, 0]
const bandFrom: [number, number, number] = [0, 0, 0], bandEdge: [number, number, number] = [0, 0, 0]

/** triangleDistance's nearest point, which it does not keep. */
const closestScratch = [0, 0, 0]

/** How far `p` is from triangle `n` of `tris` (Ericson, Real-Time Collision Detection 5.1.5). */
export function triangleDistance(tris: Float64Array, n: number, p: readonly number[]): number {
  return triangleClosest(tris, n, p, closestScratch)
}

/**
 * The point of triangle `n` of `tris` nearest `p`, into `out`, and how far
 * `p` is from it (Ericson, Real-Time Collision Detection 5.1.5): which way
 * is away from the face, for the WALK eye kept off it (store/walkWalls.ts
 * eyePlace).
 */
export function triangleClosest(tris: Float64Array, n: number, p: readonly number[], out: number[]): number {
  const ax = tris[n], ay = tris[n + 1], az = tris[n + 2]
  const abx = tris[n + 3] - ax, aby = tris[n + 4] - ay, abz = tris[n + 5] - az
  const acx = tris[n + 6] - ax, acy = tris[n + 7] - ay, acz = tris[n + 8] - az
  const at = (x: number, y: number, z: number): number => { out[0] = x; out[1] = y; out[2] = z; return Math.hypot(p[0] - x, p[1] - y, p[2] - z) }
  const apx = p[0] - ax, apy = p[1] - ay, apz = p[2] - az
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz
  if (d1 <= 0 && d2 <= 0) return at(ax, ay, az)
  const bpx = p[0] - tris[n + 3], bpy = p[1] - tris[n + 4], bpz = p[2] - tris[n + 5]
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) return at(tris[n + 3], tris[n + 4], tris[n + 5])
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return at(ax + abx * v, ay + aby * v, az + abz * v) }
  const cpx = p[0] - tris[n + 6], cpy = p[1] - tris[n + 7], cpz = p[2] - tris[n + 8]
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) return at(tris[n + 6], tris[n + 7], tris[n + 8])
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return at(ax + acx * w, ay + acy * w, az + acz * w) }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6))
    return at(tris[n + 3] + (tris[n + 6] - tris[n + 3]) * w, tris[n + 4] + (tris[n + 7] - tris[n + 4]) * w, tris[n + 5] + (tris[n + 8] - tris[n + 5]) * w)
  }
  const den = 1 / (va + vb + vc)
  const v = vb * den, w = vc * den
  return at(ax + abx * v + acx * w, ay + aby * v + acy * w, az + abz * v + acz * w)
}
