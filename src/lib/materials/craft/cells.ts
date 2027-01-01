/**
 * cells.ts - what form each crafted cell takes, from the cells round it: a loose piece, part of a row, a thin plate, a
 * corner where plates meet, or a thick mass. What is drawn (build.ts) and what stops a walker (solid.ts) both ask here,
 * so they never disagree.
 *
 * Every answer depends only on cells within PAD blocks, so two chunks agree about a piece on the wall between them, and
 * so does every device. Pure: runs in the blocks worker.
 */

import { materialsOn } from '../released'
import { add, AX, axisOf, DIRS, mul, sub, type V } from './kit'

export const HULL = 64, CHROME = 65, GLASS = 66, STRUT = 67, COIL = 68, THRUSTER = 69, LENS = 70, MOSS = 71
/** The Well Cores, 1 to 32 (lib/gravityWell/wellCore.ts): each a piece alone, whatever is beside it. */
export const WELL_LO = 72, WELL_HI = 77
export const isWellCell = (id: number): boolean => id >= WELL_LO && id <= WELL_HI
/** The Wells, 1 to 32 (lib/gravityWell/wellItem.ts): each a piece alone, whatever is beside it, like the Well Cores. */
export const WELL_ITEM_LO = 78, WELL_ITEM_HI = 83
export const isWellItemCell = (id: number): boolean => id >= WELL_ITEM_LO && id <= WELL_ITEM_HI
const ON = materialsOn()
/** Whether a block has a crafted shape of its own. Never, where materials are off (lib/materials/released.ts). */
export const crafted = (id: number): boolean => ON && id >= HULL && id <= WELL_ITEM_HI

/**
 * Whether placed materials take shapes from what is round them (owner, 2026-12-31: "having blocks be blocks helps with
 * spatial awareness"). Off: every material reads as a block in its own cell whatever its neighbours are (build.ts
 * blockCell), only its hidden faces, joins and the way it turns following them. On: the shapes that change with the
 * arrangement (rows, plates, panes, needles, the lone Mossweave pad), kept whole in case he wants them back.
 * A field you can set only so tests of the old shapes can turn it on; nothing in the app changes it.
 */
export const CONNECT = { on: false }
/** Whether what is behind a Thruster of the blocks look leaves its housing seen into from behind (build.ts gives it a floor, limit.ts prices it so). */
export const thrusterOpen = (behind: number): boolean => behind === 0 || behind === GLASS || behind === STRUT || behind === LENS
/** Full blocks of the blocks look that hide what is behind them: no face is drawn against one. */
export const opaqueId = (v: number): boolean => v === HULL || v === CHROME || v === MOSS

/** Cells read round the chunk (or the one cell) being built. */
export const PAD = 8
/** How far along a row its ends are looked for. A row reaching further is long enough that nothing depends on where it ends. */
export const RUN_REACH = 5

/** A chunk's blocks, or one cell's, with PAD more on every side, x fastest, then z, then y (as a chunk keeps its cells). */
export interface CraftField {
  /** Cells along each side of what is built: 32, or 1. */
  side: number
  blocks: Uint8Array
  /** Where its lowest corner is in cyberspace, each axis taken modulo 256: patterns follow the place, in small numbers. */
  at: V
  /** How it is asked for: 'far' the solid part for the middle distance (no threads, fittings or cuts), 'plain' sealed blocks alone. Its whole shapes when absent. */
  look?: 'far' | 'plain'
  /** Cells (their index in `blocks`) of Coil runs that are sounding now: the light stands along a run that holds one. Nothing sets it yet. */
  sounding?: readonly number[]
}

export const fieldSide = (side: number): number => side + 2 * PAD
export const fieldIndex = (side: number, x: number, y: number, z: number): number => { const n = fieldSide(side); return x + PAD + n * (z + PAD + n * (y + PAD)) }

/** A field read from any source of blocks: for the ghost, the held piece and tests. A chunk's is copied by rows (field.ts). */
export function fieldOf(side: number, at: V, blockAt: (x: number, y: number, z: number) => number): CraftField {
  const n = fieldSide(side), blocks = new Uint8Array(n * n * n)
  let i = 0
  for (let y = -PAD; y < side + PAD; y++) for (let z = -PAD; z < side + PAD; z++) for (let x = -PAD; x < side + PAD; x++) blocks[i++] = blockAt(x, y, z)
  return { side, blocks, at }
}

export type Kind = 'none' | 'alone' | 'row' | 'wall'
export interface Cls { kind: Kind; axis: number; attach: V }
export type Shape = { kind: 'thick' } | { kind: 'slab'; t: number } | { kind: 'joint'; r: number; arms: V[] }

const NONE: Cls = { kind: 'none', axis: -1, attach: [0, -1, 0] }
const WALL: Cls = { kind: 'wall', axis: -1, attach: [0, -1, 0] }
const THICK: Shape = { kind: 'thick' }

export class Cells {
  private readonly n: number
  private readonly cls = new Map<number, Cls>()
  private readonly slabs = new Map<number, Shape>()
  private readonly shapes = new Map<number, Shape>()
  private readonly ways = new Map<number, V>()

  /** `see` marks the ids that are seen or walked through (blocks.ts clearTable): glass and water are not rock to lean on. */
  constructor(readonly field: CraftField, private readonly see: Uint8Array) { this.n = fieldSide(field.side) }

  index(p: V): number {
    const n = this.n, x = p[0] + PAD, y = p[1] + PAD, z = p[2] + PAD
    return x < 0 || y < 0 || z < 0 || x >= n || y >= n || z >= n ? -1 : x + n * (z + n * y)
  }

  /** Every cell within `pad` of what is built whose id `want` holds a 1 for. */
  each(pad: number, want: Uint8Array, fn: (p: V, id: number) => void): void {
    const n = this.n, b = this.field.blocks, lo = PAD - pad, hi = n - PAD + pad
    for (let y = lo; y < hi; y++) for (let z = lo; z < hi; z++) for (let i = lo + n * (z + n * y), x = lo; x < hi; x++, i++) if (want[b[i]]) fn([x - PAD, y - PAD, z - PAD], b[i])
  }

  id(p: V): number { const i = this.index(p); return i < 0 ? 0 : this.field.blocks[i] }
  solid(p: V): boolean { return this.id(p) !== 0 }
  /** Terrain that fills its cell and hides what is behind it. */
  rock(p: V): boolean { const v = this.id(p); return v !== 0 && !crafted(v) && this.see[v] === 0 }
  /** Where a cell is in cyberspace, modulo 256: what patterns and chance are worked out from. */
  place(p: V): V { const a = this.field.at; return [(((p[0] + a[0]) % 256) + 256) % 256, (((p[1] + a[1]) % 256) + 256) % 256, (((p[2] + a[2]) % 256) + 256) % 256] }

  /** The axes along which a cell has a neighbour of its own id. */
  sameAxes(p: V, v: number): number[] { return [0, 1, 2].filter((a) => this.id(add(p, AX[a])) === v || this.id(sub(p, AX[a])) === v) }

  private broad(p: V): boolean { const v = this.id(p); return (v === HULL || v === CHROME) && this.sameAxes(p, v).length >= 2 }
  private leans(p: V): boolean { return this.rock(p) || this.broad(p) }

  /** Whether a Hullplate or Chromeblade is loose, in a row or part of a wall. */
  clsOf(p: V): Cls {
    const v = this.id(p)
    if (v !== HULL && v !== CHROME) return NONE
    const i = this.index(p), had = this.cls.get(i)
    if (had) return had
    let c: Cls
    const ax = this.sameAxes(p, v)
    if (ax.length >= 2) c = WALL
    else if (ax.length === 1) {
      const a = ax[0]
      c = DIRS.some((d) => d[a] === 0 && this.leans(add(p, d)) && !(a !== 1 && d[1] === -1)) ? WALL : { kind: 'row', axis: a, attach: [0, -1, 0] }
    } else {
      const hit = [DIRS[3], DIRS[0], DIRS[1], DIRS[4], DIRS[5], DIRS[2]].filter((d) => this.leans(add(p, d)))
      c = hit.length >= 2 ? WALL : { kind: 'alone', axis: -1, attach: hit[0] ?? [0, -1, 0] }
    }
    this.cls.set(i, c)
    return c
  }

  wall(p: V): boolean { return this.clsOf(p).kind === 'wall' }

  /** A wall one cell thick is a thin plate; anything else in a wall is thick, before corners are looked at. */
  private slabOf(p: V): Shape {
    const i = this.index(p), had = this.slabs.get(i)
    if (had) return had
    let s = THICK
    for (const t of [0, 2, 1]) {
      const a = add(p, AX[t]), b = sub(p, AX[t])
      if (this.wall(a) || this.wall(b) || this.rock(a) || this.rock(b)) continue
      if (!DIRS.some((d) => d[t] === 0 && this.wall(add(p, d)))) continue
      s = { kind: 'slab', t }
      break
    }
    this.slabs.set(i, s)
    return s
  }

  /** The shape of a wall's cell: a thin plate, a joint where plates meet (half a plate toward each), or thick. */
  shapeOf(p: V): Shape {
    const i = this.index(p), had = this.shapes.get(i)
    if (had) return had
    let s = this.slabOf(p)
    if (s.kind === 'thick') for (const r of [1, 0, 2]) {
      const arms = DIRS.filter((d) => d[r] === 0 && this.wall(add(p, d)))
      if (!arms.length || !arms.every((d) => { const q = this.slabOf(add(p, d)); return q.kind === 'slab' && q.t !== r })) continue
      s = { kind: 'joint', r, arms }
      break
    }
    this.shapes.set(i, s)
    return s
  }

  /** A cell that fills its whole block: rock, or the inside of a thick mass. */
  full(p: V): boolean { return this.rock(p) || (this.wall(p) && this.shapeOf(p).kind === 'thick') }

  /** The run of cells through p along axis a for which `ok` holds: how many before it and after it, each looked for RUN_REACH far. */
  run(p: V, a: number, ok: (q: V) => boolean): { back: number; on: number } {
    let back = 0, on = 0
    while (back < RUN_REACH && ok(add(p, mul(AX[a], -back - 1)))) back++
    while (on < RUN_REACH && ok(add(p, mul(AX[a], on + 1)))) on++
    return { back, on }
  }

  /** The axis a Coil or a Lens runs along: its longest line of its own kind, -1 for one alone. */
  longest(p: V, v: number): number {
    let best = -1, most = 1
    for (const a of [0, 2, 1]) {
      let n = 1
      for (const s of [1, -1]) for (let i = 1; i <= 3 && this.id(add(p, mul(AX[a], i * s))) === v; i++) n++
      if (n > most) { most = n; best = a }
    }
    return best
  }

  coilAxis(p: V): number {
    const a = this.longest(p, COIL)
    if (a >= 0) return a
    for (const q of [0, 2]) if (this.solid(add(p, AX[q])) && this.solid(sub(p, AX[q]))) return q
    return 1
  }

  /** The axis a pane of Darkglass faces along, or -1 where the cell is no pane. */
  paneAxis(p: V): number {
    const ax = this.sameAxes(p, GLASS)
    for (const a of [0, 2, 1]) {
      if (ax.includes(a) || this.solid(add(p, AX[a])) || this.solid(sub(p, AX[a]))) continue
      if (ax.length >= 2 || DIRS.filter((d) => d[a] === 0 && this.solid(add(p, d)) && this.id(add(p, d)) !== GLASS).length >= 2) return a
    }
    return -1
  }

  /** The way a Thruster fires: a bank fires one way, the way most of its cells near this one can. */
  fires(p: V): V {
    const i = this.index(p)
    let d = this.ways.get(i)
    if (!d) this.ways.set(i, (d = this.vote(p)))
    return d
  }

  private vote(p: V): V {
    const order = [DIRS[2], DIRS[3], DIRS[0], DIRS[1], DIRS[4], DIRS[5]]
    const votes = order.map(() => 0)
    for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) {
      const q: V = [p[0] + x, p[1] + y, p[2] + z]
      if (this.id(q) !== THRUSTER) continue
      order.forEach((d, i) => { const b = this.id(sub(q, d)); if (!this.solid(add(q, d)) && b !== 0 && b !== THRUSTER) votes[i]++ })
    }
    let best = -1
    order.forEach((d, i) => { if (votes[i] > 0 && !this.solid(add(p, d)) && (best < 0 || votes[i] > votes[best])) best = i })
    return best < 0 ? [0, 1, 0] : order[best]
  }

  /** The faces a Lens lights, and whether it shines through a wall, or is set flush in a surface. */
  shines(p: V): { ways: V[]; thru: boolean } {
    const open = (d: V): boolean => !this.solid(add(p, d))
    const below = this.id(add(p, [0, -1, 0]))
    if (open([0, 1, 0]) && below !== 0 && below !== LENS) return { ways: [[0, 1, 0]], thru: false }
    const pair = [0, 2, 1].find((t) => open(AX[t]) && open(mul(AX[t], -1)) && DIRS.filter((e) => e[t] === 0 && this.solid(add(p, e))).length >= 2)
    if (pair !== undefined) return { ways: [AX[pair], mul(AX[pair], -1)], thru: true }
    const c = DIRS.find((d) => { const b = this.id(sub(p, d)); return open(d) && b !== 0 && b !== LENS })
    return { ways: [c ?? [0, 1, 0]], thru: false }
  }

  /** Whether a Lens lit toward n is set into a surface that closes round it. */
  flush(p: V, n: V): boolean { const a = axisOf(n); return DIRS.every((e) => e[a] !== 0 || this.solid(add(p, e))) }

  arms(p: V): V[] { return DIRS.filter((d) => this.solid(add(p, d))) }

  /** A Mossweave with none of its own beside it: a low pad on what it leans on (the way to that, down where there is nothing). The rest of it fills its cell. */
  mossAlone(p: V): V | null {
    if (!CONNECT.on) return null
    if (this.sameAxes(p, MOSS).length) return null
    return [DIRS[3], DIRS[0], DIRS[1], DIRS[4], DIRS[5], DIRS[2]].find((d) => this.solid(add(p, d))) ?? [0, -1, 0]
  }
  /** Whether a cell hides the face of a Mossweave beside it: more of it, or rock. */
  mossHid(q: V): boolean { return this.rock(q) || (CONNECT.on ? this.id(q) === MOSS && !this.mossAlone(q) : opaqueId(this.id(q))) }
  /** A block of the blocks look that fills its cell and hides what is behind it: rock, Hullplate, Chromeblade, Mossweave. */
  opaque(q: V): boolean { return this.rock(q) || opaqueId(this.id(q)) }
}
