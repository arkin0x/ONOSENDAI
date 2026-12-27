/**
 * wellMarkRegistry.ts - where each wild well is on screen this frame, for the HUD's marks over the wells you watch
 * (hud/WatchedWellMarks.tsx).
 *
 * Written by the scene (scene/WildWells.tsx, a well's first core, from the projection its lens already works out), read by
 * the HUD on its own animation frame: no React render either side. Keyed by the well's id (a nearer copy's original, so a
 * copy and its well are one mark). The mark is drawn on the page, over the 3D view, so no mirror ever reflects it.
 */

export interface WellMark {
  /** Its core's centre on screen, 0 to 1 across and up. */
  x: number
  y: number
  /** Its core's radius on screen, as a share of the screen's height. */
  r: number
  /** How much of it is seen, 0 (out of sight, or behind you) to 1. */
  seen: number
}

const marks = new Map<string, WellMark>()

/** The mark the scene writes for this well, made the first time. */
export function wellMarkOf(id: string): WellMark {
  let m = marks.get(id)
  if (!m) { m = { x: 0, y: 0, r: 0, seen: 0 }; marks.set(id, m) }
  return m
}

/** The well's mark if the scene draws it now, for the HUD to read. */
export function readWellMark(id: string): WellMark | undefined {
  return marks.get(id)
}

/** The scene no longer draws it. */
export function dropWellMark(id: string): void {
  marks.delete(id)
}
