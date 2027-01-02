/**
 * vehicleLayout.ts - where the bottom of a vehicle's HUD stands round the bike (owner, 2027-01-02, after riding the
 * vehicle HUD on his phone: "without the normal menu and hotbar there is no way to switch between first and third
 * person"): EXIT a chip at the bottom's middle, the speed from behind at the bike's bottom left, VIEW (GO in the seat)
 * at its bottom right (hud/VehicleHud.tsx).
 *
 * Read off the page each time: the pads (STEER, the lever, JUMP, LOOK) stand where styles.css puts them on each screen,
 * and these go where they are clear of them and of each other, as low and as near their own side as the room allows:
 *
 * | Part | Where |
 * |---|---|
 * | EXIT | its feet on the bottom line (styles.css), in the middle, or as near it as the pads either side leave room for |
 * | VIEW | right of EXIT on the same line; with no room there (an upright phone), just over it, as far right as fits |
 * | the speed from behind | left of EXIT on the same line; with no room there, over STEER at the left |
 *
 * Pure measuring and writing of `left` and `top`: the rules (pure) are `placeBeside` and `clearSpot`, asserted in tests.
 */

import type { Box } from '../lib/coverBand'

/** The room kept between two parts, px. */
export const ROW_GAP = 8
/** How far from its first place a part may be looked for across, as a share of the screen's width. */
const REACH = 0.34
/** The step the search moves in, px. */
const STEP = 4

const hits = (a: Box, b: Box, g: number): boolean => a.left < b.right + g && a.right > b.left - g && a.top < b.bottom + g && a.bottom > b.top - g

/**
 * The first spot for a `w` by `h` part clear of `taken` (a gap `g` round each) and inside `screen`: its feet on `bottom`
 * first, then higher a step at a time; on each line the nearest across to `x` (its left), up to `reach` px either way.
 * Null where none is.
 */
export function clearSpot(w: number, h: number, x: number, bottom: number, taken: readonly Box[], screen: Box, g = ROW_GAP, reach = Infinity): { left: number; top: number } | null {
  const inside = (l: number, t: number): boolean => l >= screen.left && l + w <= screen.right && t >= screen.top && t + h <= screen.bottom
  // Never wider than the screen, nor from a line no number reaches: the search always ends.
  const far = Math.min(reach, screen.right - screen.left)
  if (!Number.isFinite(bottom) || !Number.isFinite(x) || !(far >= 0)) return null
  for (let t = bottom - h; t >= screen.top; t -= STEP) {
    for (let d = 0; d <= far; d += STEP) {
      for (const l of d === 0 ? [x] : [x + d, x - d]) {
        if (!inside(l, t)) continue
        const b = { left: l, top: t, right: l + w, bottom: t + h }
        if (!taken.some((o) => hits(b, o, g))) return { left: l, top: t }
      }
    }
  }
  return null
}

/**
 * EXIT's left on the bottom line, and whether VIEW stands beside it there: EXIT in the middle of the screen (`mid`) if
 * VIEW fits on its right inside [`from`, `to`] (the room the pads leave on that line); else the two as near the middle
 * as fits; else EXIT alone in the middle of the room, and VIEW elsewhere.
 */
export function placeBeside(exitW: number, viewW: number, mid: number, from: number, to: number, g = ROW_GAP): { exit: number; beside: boolean } {
  const centred = mid - exitW / 2
  const pair = exitW + g + viewW
  if (pair <= to - from) return { exit: Math.min(Math.max(centred, from), to - pair), beside: true }
  return { exit: Math.min(Math.max(centred, from), Math.max(from, to - exitW)), beside: false }
}

const boxOf = (r: DOMRect): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })

const setAt = (el: HTMLElement, left: number, top: number): void => {
  const l = `${Math.round(left)}px`, t = `${Math.round(top)}px`
  if (el.style.left !== l) el.style.left = l
  if (el.style.top !== t) el.style.top = t
  el.classList.add('is-placed')
}

/** The pads a vehicle's bottom keeps clear of, as drawn now. */
function padBoxes(): Box[] {
  return [...document.querySelectorAll('.racerpad, .racer-speed .ship-throttle, .walkside--racer .touchpad__key, .racer-middle')]
    .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map(boxOf)
}

/** EXIT, VIEW and the speed from behind, placed round the bike (this module's table). */
export function placeVehicleBottom(): void {
  if (typeof document === 'undefined') return
  const exit = document.querySelector<HTMLElement>('.vehicle-exit')
  if (!exit) return
  const W = window.innerWidth, H = window.innerHeight
  const view = document.querySelector<HTMLElement>('.vehicle-view')
  const speed = document.querySelector<HTMLElement>('.ship-speed--edge')
  const pads = padBoxes()
  const g = ROW_GAP
  const er = exit.getBoundingClientRect()
  if (er.width === 0) return
  // The bottom line: EXIT's feet, where styles.css stands it (the safe area's bottom, or 12px); only its left is written.
  const base = er.bottom
  const ew = er.width, eh = er.height
  const vw = view?.offsetWidth ?? 0, vh = view?.offsetHeight ?? 0
  const rowTop = base - Math.max(eh, vh)
  // The room the pads leave on the bottom line, either side of the middle.
  let from = g, to = W - g
  for (const p of pads) {
    if (p.bottom <= rowTop - g || p.top >= base + g) continue
    if ((p.left + p.right) / 2 < W / 2) from = Math.max(from, p.right + g)
    else to = Math.min(to, p.left - g)
  }
  const { exit: el, beside } = placeBeside(ew, view ? vw : 0, W / 2, from, to, g)
  const left = `${Math.round(el)}px`
  if (exit.style.left !== left) exit.style.left = left
  exit.classList.add('is-placed')
  const exitBox = { left: el, top: base - eh, right: el + ew, bottom: base }
  const taken: Box[] = [...pads, exitBox]
  const screen = { left: g, top: g, right: W - g, bottom: H }
  const reach = W * REACH
  if (view) {
    let at: { left: number; top: number } | null = beside ? { left: el + ew + g, top: base - vh } : null
    // Over EXIT, as far right of its middle as the room allows: the bike's bottom right.
    if (!at) at = clearSpot(vw, vh, el + ew / 2, base - eh - g, taken, screen, g, reach)
    if (at) { setAt(view, at.left, at.top); taken.push({ left: at.left, top: at.top, right: at.left + vw, bottom: at.top + vh }) }
  }
  if (speed) {
    const sw = speed.offsetWidth, sh = speed.offsetHeight
    const at = clearSpot(sw, sh, el - g - sw, base, taken, screen, g, reach)
    if (at) setAt(speed, at.left, at.top)
  }
}
