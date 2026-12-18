/**
 * wallGrid.ts - a uniform grid over boxes, for WALK's broad phase
 * (store/walkWalls.ts wallsNear): which of a list of boxes meet a query box,
 * found by looking in the cells the query covers rather than at every box.
 *
 * Boxes and queries are plain numbers (gibsons from an origin the caller
 * picks), closed on both ends: a box meets a query when they overlap or
 * touch on every axis. The answer is exact for the boxes given: every box
 * that meets the query is returned, once, and no other. A query that would
 * cover more cells than looking at every box costs is answered by looking
 * at every box, and so is a box too big for the cells (it is kept apart and
 * asked every time); either way the answer is the same.
 *
 * Built once per list of walls (walkWalls rebuilds it when the walls
 * change), asked many times a frame. Pure: no store, no bigint.
 */

/** The largest number of cells one box is filed under; a bigger box is asked every time instead. */
export const GRID_BOX_CELLS = 64
/** The largest number of cells one query looks in; a bigger query looks at every box instead. */
export const GRID_QUERY_CELLS = 128

export interface WallGrid {
  /** Each box's low and high corner, three numbers each, by id (an id is an index into these). */
  readonly lo: Float64Array
  readonly hi: Float64Array
  /** The ids filed, in the order given. */
  readonly ids: readonly number[]
  /** The side of a cell, a power of two. */
  readonly cell: number
  /** The ids filed under each cell's key (cellKey): a key may stand for more than one cell, which only adds boxes to look at. */
  readonly cells: ReadonlyMap<number, readonly number[]>
  /** The ids whose boxes span more than GRID_BOX_CELLS cells: looked at by every query. */
  readonly big: readonly number[]
  /** Working space: the query that last saw each id, so a box filed under several cells is returned once. */
  readonly seen: Uint32Array
  query: number
}

/**
 * A cell's key: ten bits of each axis's cell number, so cells 1,024 apart
 * share one. Sharing is harmless (every box found is tested against the
 * query), and the key is the same wherever it is worked out.
 */
function cellKey(cx: number, cy: number, cz: number): number {
  return ((cx & 0x3ff) << 20) | ((cy & 0x3ff) << 10) | (cz & 0x3ff)
}

/** A power of two near the typical box's longest side: about one box to a cell. At least 4. */
function cellSide(lo: Float64Array, hi: Float64Array, ids: readonly number[]): number {
  if (ids.length === 0) return 4
  const sides = ids.map((id) => Math.max(hi[id * 3] - lo[id * 3], hi[id * 3 + 1] - lo[id * 3 + 1], hi[id * 3 + 2] - lo[id * 3 + 2]))
  sides.sort((a, b) => a - b)
  const mid = sides[Math.floor(sides.length / 2)]
  let cell = 4
  while (cell < mid && cell < 2 ** 40) cell *= 2
  return cell
}

/**
 * The grid over the boxes `ids` names (`lo` and `hi` hold three numbers per
 * id, low corner and high corner). Every number must be finite. `cell`
 * overrides the cell's side (tests).
 */
export function buildWallGrid(lo: Float64Array, hi: Float64Array, ids: readonly number[], cell: number = cellSide(lo, hi, ids)): WallGrid {
  const cells = new Map<number, number[]>()
  const big: number[] = []
  for (const id of ids) {
    const x0 = Math.floor(lo[id * 3] / cell), x1 = Math.floor(hi[id * 3] / cell)
    const y0 = Math.floor(lo[id * 3 + 1] / cell), y1 = Math.floor(hi[id * 3 + 1] / cell)
    const z0 = Math.floor(lo[id * 3 + 2] / cell), z1 = Math.floor(hi[id * 3 + 2] / cell)
    if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > GRID_BOX_CELLS) { big.push(id); continue }
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (let cz = z0; cz <= z1; cz++) {
      const k = cellKey(cx, cy, cz)
      const list = cells.get(k)
      // Filed once per key: cells that share a key (1,024 apart) share the entry.
      if (!list) cells.set(k, [id])
      else if (list[list.length - 1] !== id) list.push(id)
    }
  }
  let n = 0
  for (const id of ids) if (id + 1 > n) n = id + 1
  return { lo, hi, ids, cell, cells, big, seen: new Uint32Array(n), query: 0 }
}

/** Where queryWallGrid puts what it finds: an array, or an IdBuffer (which makes nothing once it is big enough). */
export interface IdSink { push(id: number): unknown }

/**
 * A list of ids kept in one typed array, emptied by `clear` without letting
 * go of its room: for a question asked every frame, so it makes no garbage
 * (an array emptied with `length = 0` gives its room back, and grows again).
 */
export class IdBuffer implements IdSink {
  ids = new Int32Array(64)
  n = 0
  clear(): void { this.n = 0 }
  push(id: number): number {
    if (this.n === this.ids.length) {
      const more = new Int32Array(this.ids.length * 2)
      more.set(this.ids)
      this.ids = more
    }
    this.ids[this.n++] = id
    return this.n
  }
  /** Ascending, in place: an insertion sort, as the ids come nearly sorted. */
  sort(): void {
    const a = this.ids
    for (let k = 1; k < this.n; k++) {
      const v = a[k]
      let m = k - 1
      while (m >= 0 && a[m] > v) { a[m + 1] = a[m]; m-- }
      a[m + 1] = v
    }
  }
}

/** Whether box `id` meets the query box `qlo`..`qhi` (closed). */
function meets(g: WallGrid, id: number, qlo: readonly number[], qhi: readonly number[]): boolean {
  const o = id * 3
  return g.lo[o] <= qhi[0] && g.hi[o] >= qlo[0] && g.lo[o + 1] <= qhi[1] && g.hi[o + 1] >= qlo[1] && g.lo[o + 2] <= qhi[2] && g.hi[o + 2] >= qlo[2]
}

/**
 * The ids of the boxes that meet the box `qlo`..`qhi`, each once, added to
 * `out` (in no particular order), which is returned. Its numbers may be
 * infinite (a query that reaches that far looks at every box) but never NaN,
 * which meets nothing.
 */
export function queryWallGrid<T extends IdSink = number[]>(g: WallGrid, qlo: readonly number[], qhi: readonly number[], out: T = [] as unknown as T): T {
  const x0 = Math.floor(qlo[0] / g.cell), x1 = Math.floor(qhi[0] / g.cell)
  const y0 = Math.floor(qlo[1] / g.cell), y1 = Math.floor(qhi[1] / g.cell)
  const z0 = Math.floor(qlo[2] / g.cell), z1 = Math.floor(qhi[2] / g.cell)
  const span = (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1)
  // Too many cells (or an infinite side): every box, as cheap as the cells would be.
  if (!(span <= GRID_QUERY_CELLS)) {
    for (const id of g.ids) if (meets(g, id, qlo, qhi)) out.push(id)
    return out
  }
  g.query = (g.query + 1) >>> 0
  if (g.query === 0) { g.seen.fill(0); g.query = 1 }
  const q = g.query
  for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (let cz = z0; cz <= z1; cz++) {
    const list = g.cells.get(cellKey(cx, cy, cz))
    if (!list) continue
    for (let n = 0; n < list.length; n++) {
      const id = list[n]
      if (g.seen[id] === q) continue
      g.seen[id] = q
      if (meets(g, id, qlo, qhi)) out.push(id)
    }
  }
  for (const id of g.big) if (meets(g, id, qlo, qhi)) out.push(id)
  return out
}
