/**
 * panelPlace.ts - where the held launch panel sits on the screen (owner, 2026-12-17: "the control panel for the swarm
 * pod was hidden on desktop too"). Pure: given the screen, the hotbar's box and every control's box, the panel's box.
 *
 * Anchored to the free space over the hotbar's right end, its size taken from the screen (PANEL_SHARE of its shorter
 * side, held to PANEL_MIN to PANEL_MAX), it tries each place in turn, largest first, and takes the first that is on
 * the screen whole and clear of every control and of the cross at the screen's middle:
 *   1. its right edge at the hotbar's right end, its foot just over the hotbar, then climbing a step at a time;
 *   2. the same at the screen's right edge;
 *   3. the same over the hotbar's left end, then the screen's left edge.
 * Each place is tried at the full size and smaller, down to PANEL_MIN. With no clear place at all (a tiny window),
 * the first place at PANEL_MIN.
 *
 * That is the rule with a mouse. With a finger (placeHeld) the panel is held where the Compiler is (owner, 2026-12-17,
 * on his unfolded foldable, the panel "pretty out there" and the Compiler "fine"): the hammer's own place at rest, low
 * on the right, partly behind JUMP and DOWN and off the edge, at the hammer's own scale. Like the hammer it is under
 * every control and never takes a tap, so it is not kept clear of them.
 *
 * The box is the panel's plate; the cover, swung open, stands above it by up to COVER_RISE of its height, so that
 * much over it must be clear too.
 */

import { POSE_IDLE } from '../blueprint/hammerAnim'

export interface Box { left: number; top: number; right: number; bottom: number }

/** The panel's side: this share of the screen's shorter side, held between PANEL_MIN and PANEL_MAX, px. */
export const PANEL_SHARE = 0.2
export const PANEL_MIN = 96
export const PANEL_MAX = 200
/** How far the open cover stands over the plate, as a share of the panel's side. */
export const COVER_RISE = 0.25
/** Room kept between the panel and anything else, and the screen's edge, px. */
export const PANEL_GAP = 8
/** The cross at the middle of the screen, kept clear: this far round it, px. */
export const CROSS_CLEAR = 56
/** How far each climb moves the panel up, px. */
const STEP = 12

const meets = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** The panel's plate, `side` px square, its right edge at `right` and its foot at `bottom`. */
function plate(right: number, bottom: number, side: number): Box {
  return { left: right - side, top: bottom - side, right, bottom }
}

/** The room the panel needs: its plate, the open cover's rise over it, and PANEL_GAP all round. */
export function room(b: Box): Box {
  const side = b.bottom - b.top
  return { left: b.left - PANEL_GAP, top: b.top - side * COVER_RISE - PANEL_GAP, right: b.right + PANEL_GAP, bottom: b.bottom + PANEL_GAP }
}

/**
 * The panel's box on a `w` x `h` screen, over `hotbar` (null: over the screen's foot), clear of `controls`. Every box
 * in screen px.
 */
export function placePanel(w: number, h: number, hotbar: Box | null, controls: readonly Box[]): Box {
  const full = Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, PANEL_SHARE * Math.min(w, h))))
  const cross: Box = { left: w / 2 - CROSS_CLEAR, top: h / 2 - CROSS_CLEAR, right: w / 2 + CROSS_CLEAR, bottom: h / 2 + CROSS_CLEAR }
  const blocked = [...controls, cross]
  const foot = (hotbar ? hotbar.top : h) - PANEL_GAP
  const anchors: Array<(side: number) => number> = [
    () => (hotbar ? hotbar.right : w - PANEL_GAP),
    () => w - PANEL_GAP,
    (side) => (hotbar ? hotbar.left + side : PANEL_GAP + side),
    (side) => PANEL_GAP + side,
  ]
  const sizes: number[] = []
  for (let s = full; s > PANEL_MIN; s = Math.round(s * 0.88)) sizes.push(s)
  sizes.push(PANEL_MIN)
  const fits = (b: Box): boolean => {
    const r = room(b)
    if (r.left < 0 || r.right > w || r.top < 0 || r.bottom > h) return false
    return !blocked.some((c) => meets(r, c))
  }
  for (const side of sizes) {
    for (const at of anchors) {
      const right = Math.min(w - PANEL_GAP, Math.max(PANEL_GAP + side, at(side)))
      for (let bottom = foot; bottom - side * (1 + COVER_RISE) - PANEL_GAP >= 0; bottom -= STEP) {
        const b = plate(right, bottom, side)
        if (fits(b)) return b
      }
    }
  }
  const right = Math.min(w - PANEL_GAP, Math.max(PANEL_GAP + PANEL_MIN, anchors[0](PANEL_MIN)))
  return plate(right, Math.max(PANEL_MIN * (1 + COVER_RISE) + PANEL_GAP, foot), PANEL_MIN)
}

/** The held Compiler's canvas reaches this far past every edge of the screen (styles.css .terrain-compiler, inset). */
export const HELD_INSET = 16
/**
 * With a finger, the panel's side: this share of the held canvas's height, as the hammer's is (its field of view is
 * upright and its depth at rest fixed, so its size on the screen is a share of the canvas's height).
 */
export const HELD_SHARE = 0.19
/** With a finger, the panel's middle from the hammer's pivot: this share of the canvas's height, right and down. */
export const HELD_SHIFT: readonly [number, number] = [0.04, -0.03]

/**
 * Where the Compiler's pivot is on the screen at rest (terrain/HeldCompiler.tsx: in from the canvas's right edge by
 * POSE_IDLE.x of its half height, POSE_IDLE.y of its half height from the middle), px.
 */
export function heldSpot(w: number, h: number): [number, number] {
  const cw = w + 2 * HELD_INSET, ch = h + 2 * HELD_INSET
  const aspect = cw / ch
  const ndcX = 1 - POSE_IDLE.x / aspect
  return [-HELD_INSET + (cw * (1 + ndcX)) / 2, -HELD_INSET + (ch * (1 - POSE_IDLE.y)) / 2]
}

/** With a finger: the panel's box, held where the Compiler is, at its scale (at least PANEL_MIN). */
export function placeHeld(w: number, h: number): Box {
  const ch = h + 2 * HELD_INSET
  const side = Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, HELD_SHARE * ch)))
  const [x, y] = heldSpot(w, h)
  const cx = x + HELD_SHIFT[0] * ch, cy = y + HELD_SHIFT[1] * ch
  const left = Math.round(cx - side / 2), top = Math.round(cy - side / 2)
  return { left, top, right: left + side, bottom: top + side }
}

/** Whether two boxes overlap (the layout test's check, exported for it). */
export const boxesMeet = meets
