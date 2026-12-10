/**
 * plotOutline.ts - which chunks keep the blue outline of a developed plot
 * (owner, 2026-11-28: "Once complete, the chunk flashes bright and now has a
 * blue outline, and you can start building").
 *
 * A plot is a chunk whose base in your view is open ground (DECK-0009
 * §3.10a): yours after DEVELOP, or one you see developed by someone you rank
 * first. Its outline stays as long as it is drawn, so its edges are always
 * plain to build to. Distinct from TERRAIN's mint (the survey glow, the
 * reach box): a plot's blue (holdProgress.ts DEVELOP_BLUE).
 *
 * Nothing here draws: scene/PlotOutline.tsx asks this a few times a second
 * and makes its one merged outline again only when the answer's shape changes.
 */

import { OPEN_GROUND, type BaseGround } from '../lib/terrain/groundRevision'

/** The most plots outlined at once: the nearest, so a field full of plots never draws more than its 3 by 3 by 3. */
export const PLOT_OUTLINES_MAX = 27

/** A loaded chunk, as the outline needs it: its key, where it is in the field (chunk offsets), and whether its blocks are in. */
export interface PlotSlot {
  key: string
  off: readonly [number, number, number]
  blocks: unknown
}

/** Every loaded chunk whose base in your view is open ground (`base`: store/terrainShare.ts shownRevision). A chunk not drawn yet is left out until it is. */
export function developedPlots(slots: Iterable<PlotSlot>, base: (key: string) => BaseGround | null): PlotSlot[] {
  const out: PlotSlot[] = []
  for (const sl of slots) if (sl.blocks && base(sl.key) === OPEN_GROUND) out.push(sl)
  return out
}

/** The plots nearest `centre` (chunk offsets, by the largest axis), at most PLOT_OUTLINES_MAX. */
export function nearestPlots(plots: readonly PlotSlot[], centre: readonly [number, number, number]): PlotSlot[] {
  const d = (o: readonly number[]): number => Math.max(Math.abs(o[0] - centre[0]), Math.abs(o[1] - centre[1]), Math.abs(o[2] - centre[2]))
  return [...plots].sort((a, b) => d(a.off) - d(b.off) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).slice(0, PLOT_OUTLINES_MAX)
}

/**
 * The chunks to outline: every developed plot loaded (developedPlots), the
 * nearest to `centre` first, at most PLOT_OUTLINES_MAX.
 */
export function plotsToOutline(slots: Iterable<PlotSlot>, base: (key: string) => BaseGround | null, centre: readonly [number, number, number]): PlotSlot[] {
  return nearestPlots(developedPlots(slots, base), centre)
}

/*
 * One outline round plots that touch (owner, 2026-12-10: "only outer edges
 * of outer developed chunks are shown; shared edges between developed
 * chunks are hidden"). Every developed plot looks the same (one blue, mine
 * or another's), so all of them merge.
 *
 * A lattice edge of the chunk grid has four chunks round it. It is drawn
 * when one or three of them are plots, or two diagonally across from each
 * other (a ridge, a valley, an inner corner); it is hidden when none or all
 * four are, or two side by side (the middle of a flat face). So a group
 * keeps its silhouette and creases, and an L keeps its inner corner.
 */

/** A chunk offset, a lattice point of the chunk grid, a direction: three whole numbers. */
export type Cell = readonly [number, number, number]

/** Whether there is a plot at a chunk offset. */
export type HasPlot = (x: number, y: number, z: number) => boolean

/** The two other axes of an axis, in order. */
const OTHERS: readonly (readonly [number, number])[] = [[1, 2], [0, 2], [0, 1]]

/**
 * Which of the four chunks round an edge are plots, as four bits: the edge
 * runs along `axis` from lattice point `p`, and bit `db + 2 * dc` is the
 * chunk whose other two coordinates are `p[b] - 1 + db` and `p[c] - 1 + dc`.
 */
export function edgeMask(has: HasPlot, axis: number, p: Cell): number {
  const [b, c] = OTHERS[axis]
  let m = 0
  for (let dc = 0; dc < 2; dc++) for (let db = 0; db < 2; db++) {
    const q = [p[0], p[1], p[2]]
    q[b] = p[b] - 1 + db
    q[c] = p[c] - 1 + dc
    if (has(q[0], q[1], q[2])) m |= 1 << (db + 2 * dc)
  }
  return m
}

/** Whether an edge with these chunks round it (edgeMask) is drawn: one or three, or two diagonally across. */
export function edgeShown(mask: number): boolean {
  const n = (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1)
  return n === 1 || n === 3 || mask === 0b1001 || mask === 0b0110
}

/**
 * Which way a drawn edge leans out of the plots, along its two other axes
 * (each -1 or 1): away from a lone plot, or into an empty chunk, so the line
 * sits a hair outside the plots and never fights the blocks on their border.
 */
function edgeOut(mask: number): [number, number] {
  const n = (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1)
  for (let q = 0; q < 4; q++) {
    const set = (mask >> q) & 1
    const db = q & 1, dc = q >> 1
    if (n === 1 && set) return [db ? -1 : 1, dc ? -1 : 1]
    if (n !== 1 && !set) return [db ? 1 : -1, dc ? 1 : -1]
  }
  return [1, 1]
}

/** A drawn outline edge one chunk long: along `axis` from lattice point `p`, leaning `out` along its other two axes. */
export interface UnitEdge {
  axis: number
  p: Cell
  out: readonly [number, number]
}

/** A straight stretch of outline: `len` drawn edges in a row along `axis` from `p`, all leaning the same way. */
export interface OutlineRun extends UnitEdge {
  len: number
}

/**
 * The drawn edges of a set of plots (chunk offsets), each once. `has` says
 * where every plot is, drawn or not (by default only `cells`): a plot just
 * past the drawn ones still hides the edge it shares with them, so a big
 * plate never shows a false edge where the nearest few end.
 */
export function plotEdges(cells: Iterable<Cell>, has?: HasPlot): UnitEdge[] {
  const set = new Set<string>()
  const list: Cell[] = []
  for (const c of cells) {
    const k = `${c[0]},${c[1]},${c[2]}`
    if (!set.has(k)) { set.add(k); list.push(c) }
  }
  has ??= (x, y, z) => set.has(`${x},${y},${z}`)
  const seen = new Set<string>()
  const out: UnitEdge[] = []
  for (const c of list) {
    for (let axis = 0; axis < 3; axis++) {
      const [b, cc] = OTHERS[axis]
      for (let sc = 0; sc < 2; sc++) for (let sb = 0; sb < 2; sb++) {
        const p: [number, number, number] = [c[0], c[1], c[2]]
        p[b] += sb
        p[cc] += sc
        const k = `${axis}:${p[0]},${p[1]},${p[2]}`
        if (seen.has(k)) continue
        seen.add(k)
        const m = edgeMask(has, axis, p)
        if (edgeShown(m)) out.push({ axis, p, out: edgeOut(m) })
      }
    }
  }
  return out
}

/** The drawn edges joined into straight stretches: edges in a row on one line, leaning the same way, become one. */
export function outlineRuns(edges: readonly UnitEdge[]): OutlineRun[] {
  const lines = new Map<string, UnitEdge[]>()
  for (const e of edges) {
    const [b, c] = OTHERS[e.axis]
    const k = `${e.axis}:${e.p[b]},${e.p[c]}:${e.out[0]},${e.out[1]}`
    const l = lines.get(k)
    if (l) l.push(e)
    else lines.set(k, [e])
  }
  const runs: OutlineRun[] = []
  for (const l of lines.values()) {
    l.sort((u, v) => u.p[u.axis] - v.p[v.axis])
    let run: OutlineRun | null = null
    for (const e of l) {
      if (run && run.p[run.axis] + run.len === e.p[e.axis]) run.len++
      else { run = { ...e, len: 1 }; runs.push(run) }
    }
  }
  return runs
}

/**
 * The merged outline as line segments in the field's frame (six numbers a
 * segment), for chunks `side` blocks across, offsets taken from `origin`:
 * each stretch a hair (`pad` blocks) outside the plots and past its ends,
 * as one chunk's own outline is.
 */
export function outlinePositions(runs: readonly OutlineRun[], side: number, pad: number, origin: Cell = [0, 0, 0]): Float32Array {
  const pos = new Float32Array(runs.length * 6)
  runs.forEach((r, i) => {
    const [b, c] = OTHERS[r.axis]
    const a0 = [0, 0, 0]
    const a1 = [0, 0, 0]
    a0[r.axis] = side * (r.p[r.axis] - origin[r.axis]) - pad
    a1[r.axis] = side * (r.p[r.axis] - origin[r.axis] + r.len) + pad
    a0[b] = a1[b] = side * (r.p[b] - origin[b]) + r.out[0] * pad
    a0[c] = a1[c] = side * (r.p[c] - origin[c]) + r.out[1] * pad
    pos.set([a0[0], a0[1], a0[2], a1[0], a1[1], a1[2]], i * 6)
  })
  return pos
}

/**
 * The walls of the plot you are in (`here`): a wall shared with another plot
 * glows not at all, and a wall's border glows only where the merged outline
 * is drawn. `face(axis, side)` (side 0 the low wall, 1 the high) says whether
 * a wall shows; `border(axis, sb, sc)` whether the chunk's edge along `axis`
 * at its low (0) or high (1) side on the other two axes is drawn.
 */
export function plotWalls(has: HasPlot, here: Cell): { face: (axis: number, side: number) => boolean; border: (axis: number, sb: number, sc: number) => boolean; key: number } {
  const faces: boolean[] = []
  for (let axis = 0; axis < 3; axis++) for (let side = 0; side < 2; side++) {
    const q = [here[0], here[1], here[2]]
    q[axis] += side ? 1 : -1
    faces.push(!has(q[0], q[1], q[2]))
  }
  const borders: boolean[] = []
  for (let axis = 0; axis < 3; axis++) {
    const [b, c] = OTHERS[axis]
    for (let sc = 0; sc < 2; sc++) for (let sb = 0; sb < 2; sb++) {
      const p: [number, number, number] = [here[0], here[1], here[2]]
      p[b] += sb
      p[c] += sc
      borders.push(edgeShown(edgeMask(has, axis, p)))
    }
  }
  let key = 0
  ;[...faces, ...borders].forEach((on, i) => { if (on) key |= 1 << i })
  return {
    face: (axis, side) => faces[axis * 2 + side],
    border: (axis, sb, sc) => borders[axis * 4 + sc * 2 + sb],
    key,
  }
}
