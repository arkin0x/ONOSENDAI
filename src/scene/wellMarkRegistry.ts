/**
 * wellMarkRegistry.ts - where each wild well is on screen this frame, for the HUD's marks over the wells you watch
 * (hud/WatchedWellMarks.tsx).
 *
 * Written by the scene (scene/WildWells.tsx, a well's first core, from the projection its lens already works out), read by
 * the HUD on its own animation frame: no React render either side. Keyed by the well's id (a nearer copy's original, so a
 * copy and its well are one mark). The mark is drawn on the page, over the 3D view, so no mirror ever reflects it.
 *
 * Each look that draws a well keeps a mark object of its own, and the registry holds every live one for an id: a well and
 * its nearer copy both drawn, or a look replaced by another for the same well in one commit, never takes away the mark of
 * the other. The HUD reads the newest.
 */

import { useEffect, useMemo } from 'react'

export interface WellMark {
  /** Its core's centre on screen, 0 to 1 across and up. */
  x: number
  y: number
  /** Its core's radius on screen, as a share of the screen's height. */
  r: number
  /** How much of it is seen, 0 (out of sight, or behind you) to 1. */
  seen: number
}

const marks = new Map<string, WellMark[]>()

/** The id a well's core writes its mark under: its first core only (a pair's second never), a nearer copy's original. */
export function wellMarkIdOf(wellId: string, member: 0 | 1): string | null {
  if (member !== 0) return null
  return /^near:(.*)@[^@]*$/.exec(wellId)?.[1] ?? wellId
}

/** Hold this mark for the well while the look that writes it is drawn. */
export function addWellMark(id: string, mark: WellMark): void {
  const list = marks.get(id)
  if (list) { if (!list.includes(mark)) list.push(mark) } else marks.set(id, [mark])
}

/** That look is no longer drawn: its own mark only goes, any other look's for the same well stays. */
export function dropWellMark(id: string, mark: WellMark): void {
  const list = marks.get(id)
  if (!list) return
  const i = list.indexOf(mark)
  if (i >= 0) list.splice(i, 1)
  if (list.length === 0) marks.delete(id)
}

/** The well's mark if the scene draws it now, for the HUD to read. */
export function readWellMark(id: string): WellMark | undefined {
  const list = marks.get(id)
  return list ? list[list.length - 1] : undefined
}

/** A look's own mark for the well `id` (null: it writes none), held while it is mounted. */
export function useWellMark(id: string | null): WellMark | null {
  const mark = useMemo<WellMark | null>(() => (id === null ? null : { x: 0, y: 0, r: 0, seen: 0 }), [id])
  useEffect(() => {
    if (id === null || !mark) return undefined
    addWellMark(id, mark)
    return () => dropWellMark(id, mark)
  }, [id, mark])
  return mark
}

/** This frame the well is not drawn (out of sight): no mark. */
export function hideWellMark(mark: WellMark | null): void {
  if (mark) mark.seen = 0
}

/** This frame the well is drawn, its core at `at` on screen: shown as much as it is seen, and not at all behind you. */
export function placeWellMark(mark: WellMark | null, at: { x: number; y: number; r: number }, ahead: boolean, seen: number): void {
  if (!mark) return
  mark.x = at.x; mark.y = at.y; mark.r = at.r
  mark.seen = ahead ? seen : 0
}
