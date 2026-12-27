/**
 * cursorTag.ts - where VIEW's cursor readout stands beside the cursor (hud/CursorReadout.tsx draws it,
 * scene/CursorTagAnchor.tsx follows the cursor each frame; owner, 2026-12-27: "this info used to be in the scene next
 * to the cursor. that's where i wanted it").
 *
 * The readout is words over the scene, laid in the page (so it holds its pixel size at any zoom and is never in a
 * well's reflection), moved each frame to stand beside the cursor's cube as it is drawn on screen. It takes the first
 * side of the cube (and the cursor's mark round it) that is wholly on screen and clear of the HUD: right, then left, then below, then above, slid along
 * that side as far as the screen's edge needs. The side it
 * stands on is kept for as long as it stays good, so it never hops about as the cursor moves; it changes side only at
 * an edge or a control. Nowhere good (a cursor in a corner between controls): the side it overlaps least, kept on
 * screen.
 */

import type { Box } from '../lib/coverBand'
import { meetsHud, type HudGuard } from '../lib/labelClear'
import { readGuards } from '../hooks/useCover'

export type TagSide = 'e' | 'w' | 's' | 'n'

/**
 * The readout's element and its unscaled size, shared between the HUD that draws it and the scene that moves it, and
 * the side it stood on last (kept while it stays good, so it never hops about).
 */
export const cursorTag: { el: HTMLElement | null; w: number; h: number; shown: boolean; side: TagSide | null } = {
  el: null, w: 0, h: 0, shown: false, side: null,
}

/** The gap from the cursor's cube to the readout, CSS pixels. */
export const TAG_GAP = 12
/** How far from the screen's edges it stays, CSS pixels. */
export const TAG_MARGIN = 8
/** The most of a big cube (zoomed far in) it stands clear of, CSS pixels from the cursor's middle. */
export const TAG_REACH = 72
/**
 * How long the side it stands on may be crowded before it changes side, ms: a step's glide carries the cursor off the
 * view's middle for a moment, and the readout waits that out on its side, kept on screen, rather than hop across.
 */
export const TAG_SIDE_GRACE_MS = 400
/** Room kept round HUD controls, CSS pixels. */
export const TAG_HUD_AIR = 6

const ORDER: readonly TagSide[] = ['e', 'w', 's', 'n']

/**
 * Its size against the orbit (owner, 2026-12-27: smaller as the camera pulls back, the same at every 2^x zoom): the
 * orbit's length in render cells, which a 2^x step keeps (lib/zoomOrbit.ts), so a zoom never changes it. As a label
 * fixed in the scene would, it shrinks with the pull-back, at its full size (TAG_SCALE_MAX) from TAG_SCALE_REF /
 * TAG_SCALE_MAX cells in; past the pull-back where it would be smaller than TAG_SCALE_MIN it is not drawn (null).
 */
export const TAG_SCALE_REF = 26
export const TAG_SCALE_MAX = 1.15
export const TAG_SCALE_MIN = 0.5

/** The readout's scale at an orbit `orbit` render cells long; null where it is too small to be drawn. */
export function tagScale(orbit: number): number | null {
  if (!(orbit > 0)) return TAG_SCALE_MAX
  const s = TAG_SCALE_REF / orbit
  if (s < TAG_SCALE_MIN) return null
  // Hundredths: a held orbit never shimmers the words with a scale off by a hair.
  return Math.round(Math.min(TAG_SCALE_MAX, s) * 100) / 100
}

/** Half the cursor's own mark round its middle (the glowing ring drawn the same size at every zoom), CSS pixels. */
export const MARK_HALF = 32

/**
 * The box the readout stands clear of: the cube as drawn and the cursor's mark round its middle (`cx`, `cy`), and the
 * black sun's ring (`sun`, its box on screen) with them where it reaches them, as it does in the canonical view, the
 * sun straight behind the cursor: the readout then stands outside the ring, not over its glow.
 */
export function standOff(cube: Box, cx: number, cy: number, sun: Box | null = null): Box {
  const b = {
    left: Math.min(cube.left, cx - MARK_HALF), top: Math.min(cube.top, cy - MARK_HALF),
    right: Math.max(cube.right, cx + MARK_HALF), bottom: Math.max(cube.bottom, cy + MARK_HALF),
  }
  if (!sun || !(sun.left < b.right && b.left < sun.right && sun.top < b.bottom && b.top < sun.bottom)) return b
  return { left: Math.min(b.left, sun.left), top: Math.min(b.top, sun.top), right: Math.max(b.right, sun.right), bottom: Math.max(b.bottom, sun.bottom) }
}

/** Room kept round the black sun's ring for its glow, CSS pixels. */
export const SUN_AIR = 10

/**
 * The HUD it keeps clear of beyond the measured guards (hooks/useCover readGuards): VIEW's controls and the corners'
 * chips, by class. Read at most every HUD_READ_MS while it shows, never per frame.
 */
export const TAG_HUD_SELECTOR = [
  '.compassdock', '.viewhop', '.touchops__recall', '.touchops__commit', '.scanvisor', '.nudgebtn', '.touchpad',
  '.routebtn', '.terrain-gravity', '.terraindock', '.hamburger-menu', '.hud-line', '.planechip', '.recentre',
  '.viewmenu', '.routeov', '.instruments__group > *', '.flyorbs', 'section.panel', '.toastchip', '.chatdock',
].join(', ')
const HUD_READ_MS = 250
let hudAt = -Infinity
let hudBoxes: HudGuard[] = []

/** The HUD boxes as last read (at most HUD_READ_MS old at `now`, ms), the measured guards with them. */
export function readTagHud(now: number): readonly HudGuard[] {
  if (now - hudAt < HUD_READ_MS && now >= hudAt) return hudBoxes
  hudAt = now
  const out: HudGuard[] = [...readGuards()]
  if (typeof document !== 'undefined') {
    for (const el of document.querySelectorAll<HTMLElement>(TAG_HUD_SELECTOR)) {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue
      out.push({ box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })
    }
  }
  hudBoxes = out
  return out
}

/** Forgets the HUD read, so the next is fresh (a new layout). */
export function forgetTagHud(): void {
  hudAt = -Infinity
}

/**
 * The cube as drawn (`cube`, round the cursor's middle `cx`, `cy`), as far as the readout stands clear of it: a cube
 * zoomed bigger than TAG_REACH round the middle only that far, so the readout stays near the cursor.
 */
export function nearCube(cube: Box, cx: number, cy: number): Box {
  return {
    left: Math.max(cube.left, cx - TAG_REACH), top: Math.max(cube.top, cy - TAG_REACH),
    right: Math.min(cube.right, cx + TAG_REACH), bottom: Math.min(cube.bottom, cy + TAG_REACH),
  }
}

/** The readout's box on `side` of `cube` (the box it stands clear of, screen pixels), whole pixels. */
export function tagBox(side: TagSide, cube: Box, w: number, h: number): Box {
  const cx = (cube.left + cube.right) / 2, cy = (cube.top + cube.bottom) / 2
  const l = cube.left, r = cube.right, t = cube.top, b = cube.bottom
  let left: number, top: number
  switch (side) {
    case 'e': left = r + TAG_GAP; top = cy - h / 2; break
    case 'w': left = l - TAG_GAP - w; top = cy - h / 2; break
    case 's': left = cx - w / 2; top = b + TAG_GAP; break
    case 'n': left = cx - w / 2; top = t - TAG_GAP - h; break
  }
  left = Math.round(left); top = Math.round(top)
  return { left, top, right: left + w, bottom: top + h }
}

function onScreen(b: Box, vw: number, vh: number): boolean {
  return b.left >= TAG_MARGIN && b.top >= TAG_MARGIN && b.right <= vw - TAG_MARGIN && b.bottom <= vh - TAG_MARGIN
}

/** `b` moved the least that puts it wholly on screen (as far as it fits). */
export function clampBox(b: Box, vw: number, vh: number): Box {
  const w = b.right - b.left, h = b.bottom - b.top
  const left = Math.round(Math.max(TAG_MARGIN, Math.min(b.left, vw - TAG_MARGIN - w)))
  const top = Math.round(Math.max(TAG_MARGIN, Math.min(b.top, vh - TAG_MARGIN - h)))
  return { left, top, right: left + w, bottom: top + h }
}

/**
 * `b` on `side`, slid along the cube's side as far as it needs to be on screen (down from the top edge for a side to
 * the right or left, in from the edge for one above or below): it stays beside the cube, never over it.
 */
function slide(side: TagSide, b: Box, vw: number, vh: number): Box {
  const w = b.right - b.left, h = b.bottom - b.top
  if (side === 'e' || side === 'w') {
    const top = Math.round(Math.max(TAG_MARGIN, Math.min(b.top, vh - TAG_MARGIN - h)))
    return { left: b.left, top, right: b.right, bottom: top + h }
  }
  const left = Math.round(Math.max(TAG_MARGIN, Math.min(b.left, vw - TAG_MARGIN - w)))
  return { left, top: b.top, right: left + w, bottom: b.bottom }
}

function hudOverlap(b: Box, hud: ReadonlyArray<HudGuard>): number {
  let area = 0
  for (const g of hud) {
    const o = g.folds ? g.live : g.box
    if (!o) continue
    const w = Math.min(b.right, o.right + TAG_HUD_AIR) - Math.max(b.left, o.left - TAG_HUD_AIR)
    const h = Math.min(b.bottom, o.bottom + TAG_HUD_AIR) - Math.max(b.top, o.top - TAG_HUD_AIR)
    if (w > 0 && h > 0) area += w * h
  }
  return area
}

/** The step it slides along a side to get past a control, CSS pixels. */
const SLIDE_STEP = 2

/** `b` moved `by` pixels along `side` (across for a side above or below, up or down for one to the right or left). */
function along(side: TagSide, b: Box, by: number): Box {
  return side === 'e' || side === 'w'
    ? { left: b.left, top: b.top + by, right: b.right, bottom: b.bottom + by }
    : { left: b.left + by, top: b.top, right: b.right + by, bottom: b.bottom }
}

/** The slides along `side` tried in turn: none, then a step each way, further, up to half the readout's own length. */
function slides(side: TagSide, w: number, h: number): number[] {
  const reach = Math.floor((side === 'e' || side === 'w' ? h : w) / 2)
  const out = [0]
  for (let d = SLIDE_STEP; d <= reach; d += SLIDE_STEP) out.push(d, -d)
  return out
}

/**
 * Where the readout stands, `w` by `h`, beside `cube` (the cube and the cursor's mark, standOff) on a `vw` by `vh`
 * screen with the HUD `hud`: on the side it stood on last (`prev`) while that is still wholly on screen and clear of the
 * HUD, beside `cube` or at least beside `keep` (the cube alone), else the first such side beside `cube`; on a
 * side, slid along it the least that clears a control (so it moves smoothly past one as the cursor does, never jumps).
 * Nowhere clear: the place beside the cube that overlaps the HUD least, kept on screen.
 */
export function placeTag(cube: Box, w: number, h: number, vw: number, vh: number, hud: ReadonlyArray<HudGuard>, prev: TagSide | null, keep: Box = cube): { side: TagSide; box: Box } {
  const good = (side: TagSide, from: Box = cube): Box | null => {
    const base = tagBox(side, from, w, h)
    for (const by of slides(side, w, h)) {
      const b = slide(side, along(side, base, by), vw, vh)
      if (onScreen(b, vw, vh) && !meetsHud(b, hud, TAG_HUD_AIR)) return b
    }
    return null
  }
  if (prev) {
    // The side it stands on is kept while it is clear of the cube itself (`keep`), the mark round it allowed: a stricter
    // stand-off only for taking a new side, so a cursor gliding toward the readout never flips it across.
    const b = good(prev) ?? good(prev, keep)
    if (b) return { side: prev, box: b }
  }
  for (const side of ORDER) { if (side === prev) continue; const b = good(side); if (b) return { side, box: b } }
  let best: { side: TagSide; box: Box } | null = null
  let least = Infinity
  for (const side of [...(prev ? [prev] : []), ...ORDER]) {
    const base = tagBox(side, cube, w, h)
    for (const by of slides(side, w, h)) {
      const slid = slide(side, along(side, base, by), vw, vh)
      const b = onScreen(slid, vw, vh) ? slid : clampBox(slid, vw, vh)
      const o = hudOverlap(b, hud)
      if (o < least) { least = o; best = { side, box: b } }
    }
  }
  return best as { side: TagSide; box: Box }
}

/** The readout on `side` kept on screen however it fits: where it waits out a moment's crowding (TAG_SIDE_GRACE_MS). */
export function heldBox(side: TagSide, cube: Box, w: number, h: number, vw: number, vh: number): Box {
  return clampBox(slide(side, tagBox(side, cube, w, h), vw, vh), vw, vh)
}
