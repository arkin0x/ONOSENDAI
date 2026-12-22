/**
 * blueprintSheet.ts: the lines drawn on a blueprint's sheet as it floats out
 * of a chest (arkinox, 2026-12-04: "I'd like blueprints to have a blueprint
 * appearance"). Pure: line segments as flat x, y pairs in the sheet's model
 * units (lib/lootModels SHEET); scene/BlueprintSheet.tsx lifts them onto the
 * sheet's front.
 *
 * As a drafting sheet is laid out:
 *   - the grid: a fine one, and every fourth line of it stronger;
 *   - the frame: a border inset from the paper's edge, and a title block in
 *     its bottom right corner;
 *   - the drawing: what the blueprint builds, in two views side by side at
 *     one scale, its front (looking along Z) on the left and its plan (from
 *     above) on the right. Each view's outline is strong and the edges
 *     between its blocks faint. Drawn from what a finder sees of it
 *     (format.ts finderView): which cells hold a block, hidden or not, which
 *     the card's own picture shows already as smoke.
 */

import { SHEET } from './lootModels'
import { cellIndex, type FinderView } from './blueprint/format'

/** The fine grid's step, in model units. */
export const GRID_STEP = 0.05
/** Every this many fine lines, a strong one. */
export const GRID_MAJOR = 4
/** The frame's inset from the paper's edge. */
const FRAME_INSET = 0.035

/** The flat face the lines go on: the paper right of the roll. */
const AREA = { x0: SHEET.rollX + SHEET.rollR + 0.01, x1: SHEET.x1, y0: SHEET.y0, y1: SHEET.y1 }
/** The frame. */
export const FRAME = { x0: AREA.x0 + FRAME_INSET * 0.6, x1: AREA.x1 - FRAME_INSET, y0: AREA.y0 + FRAME_INSET, y1: AREA.y1 - FRAME_INSET }
/** The title block, in the frame's bottom right corner. */
const TITLE = { x0: FRAME.x1 - 0.24, x1: FRAME.x1, y0: FRAME.y0, y1: FRAME.y0 + 0.07 }
/** Where the two views are drawn: inside the frame, above the title block. */
const VIEWS = { x0: FRAME.x0 + 0.03, x1: FRAME.x1 - 0.03, y0: TITLE.y1 + 0.03, y1: FRAME.y1 - 0.03 }
/** The gap between the front and the plan. */
const VIEW_GAP = 0.06

const seg = (out: number[], x0: number, y0: number, x1: number, y1: number): void => { out.push(x0, y0, x1, y1) }
const rect = (out: number[], r: { x0: number; x1: number; y0: number; y1: number }): void => {
  seg(out, r.x0, r.y0, r.x1, r.y0); seg(out, r.x1, r.y0, r.x1, r.y1)
  seg(out, r.x1, r.y1, r.x0, r.y1); seg(out, r.x0, r.y1, r.x0, r.y0)
}

/** The grid's lines inside the frame, fine and strong apart: [fine, strong]. The same for every sheet. */
export function gridLines(): { fine: number[]; strong: number[] } {
  const fine: number[] = []
  const strong: number[] = []
  const { x0, x1, y0, y1 } = FRAME
  // From the frame's bottom left corner, so the strong lines sit square to it.
  for (let i = 1; x0 + i * GRID_STEP < x1 - 1e-6; i++) {
    const x = x0 + i * GRID_STEP
    seg(i % GRID_MAJOR === 0 ? strong : fine, x, y0, x, y1)
  }
  for (let i = 1; y0 + i * GRID_STEP < y1 - 1e-6; i++) {
    const y = y0 + i * GRID_STEP
    seg(i % GRID_MAJOR === 0 ? strong : fine, x0, y, x1, y)
  }
  return { fine, strong }
}

/** The frame and its title block, with the block's one divider. The same for every sheet. */
export function frameLines(): number[] {
  const out: number[] = []
  rect(out, FRAME)
  rect(out, TITLE)
  const mid = (TITLE.x0 + TITLE.x1) / 2
  seg(out, mid, TITLE.y0, mid, TITLE.y1)
  return out
}

/** A view: whether column `a`, row `b` holds a block, `w` by `h`. */
type Occupied = (a: number, b: number) => boolean

/** One view's edges at cell size `c` from (ox, oy): the outline between filled and empty, and the edges between filled cells. */
function viewLines(w: number, h: number, filled: Occupied, c: number, ox: number, oy: number, outline: number[], inner: number[]): void {
  const at = (a: number, b: number): boolean => a >= 0 && b >= 0 && a < w && b < h && filled(a, b)
  for (let a = 0; a < w; a++) {
    for (let b = 0; b < h; b++) {
      if (!at(a, b)) continue
      const x = ox + a * c, y = oy + b * c
      // Each edge once: left and bottom from this cell, right and top only where nothing filled is beyond.
      seg(at(a - 1, b) ? inner : outline, x, y, x, y + c)
      seg(at(a, b - 1) ? inner : outline, x, y, x + c, y)
      if (!at(a + 1, b)) seg(outline, x + c, y, x + c, y + c)
      if (!at(a, b + 1)) seg(outline, x, y + c, x + c, y + c)
    }
  }
}

/**
 * The drawing of what a blueprint builds: its front and its plan, at one
 * scale, each centred in its half of the sheet. Empty for a view with
 * nothing in it.
 */
export function drawingLines(view: FinderView): { outline: number[]; inner: number[] } {
  const outline: number[] = []
  const inner: number[] = []
  const [sx, sy, sz] = view.size
  if (!(sx > 0 && sy > 0 && sz > 0) || !view.occupied.some(Boolean)) return { outline, inner }
  const occ = (x: number, y: number, z: number): boolean => !!view.occupied[cellIndex(view.size, x, y, z)]
  // The front: X across, Y up, filled where any Z holds a block. The plan: X across, Z down the page (the front at the bottom), filled where any Y does.
  const front: Occupied = (x, y) => { for (let z = 0; z < sz; z++) if (occ(x, y, z)) return true; return false }
  const plan: Occupied = (x, row) => { const z = sz - 1 - row; for (let y = 0; y < sy; y++) if (occ(x, y, z)) return true; return false }
  const halfW = (VIEWS.x1 - VIEWS.x0 - VIEW_GAP) / 2
  const height = VIEWS.y1 - VIEWS.y0
  const c = Math.min(halfW / sx, height / sy, height / sz)
  const left = VIEWS.x0, right = VIEWS.x0 + halfW + VIEW_GAP
  // Each view centred in its half, both sitting on one ground line as drafted views do.
  const ground = VIEWS.y0 + (height - c * Math.max(sy, sz)) / 2
  viewLines(sx, sy, front, c, left + (halfW - c * sx) / 2, ground, outline, inner)
  viewLines(sx, sz, plan, c, right + (halfW - c * sx) / 2, ground, outline, inner)
  return { outline, inner }
}
