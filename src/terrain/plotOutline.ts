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
 * and moves its outlines to the answer.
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

/**
 * The chunks to outline: every loaded one whose base in your view is open
 * ground (`base`: store/terrainShare.ts shownRevision), the nearest to
 * `centre` first, at most PLOT_OUTLINES_MAX. A chunk not drawn yet is left
 * out until it is.
 */
export function plotsToOutline(slots: Iterable<PlotSlot>, base: (key: string) => BaseGround | null, centre: readonly [number, number, number]): PlotSlot[] {
  const out: PlotSlot[] = []
  for (const sl of slots) if (sl.blocks && base(sl.key) === OPEN_GROUND) out.push(sl)
  const d = (o: readonly number[]): number => Math.max(Math.abs(o[0] - centre[0]), Math.abs(o[1] - centre[1]), Math.abs(o[2] - centre[2]))
  out.sort((a, b) => d(a.off) - d(b.off) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return out.slice(0, PLOT_OUTLINES_MAX)
}
