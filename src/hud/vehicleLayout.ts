/**
 * vehicleLayout.ts - where the bottom of a vehicle's HUD stands round the bike (owner, 2027-01-02, after riding the
 * vehicle HUD on his phone: "without the normal menu and hotbar there is no way to switch between first and third
 * person"): VIEW (GO in the seat) at the bike's bottom right, the speed from behind at its bottom left, either side of
 * the bottom's middle. EXIT is a chip in the top-left stack (hud/VehicleHud.tsx; owner: "I said to make exit a chip, top
 * left with the other chips").
 *
 * Read off the page each time: the pads (STEER, the lever, JUMP, LOOK) stand where styles.css puts them on each screen,
 * and these go where they are clear of them and of each other, as low and as near their own side of the middle as the
 * room allows:
 *
 * | Part | Where |
 * |---|---|
 * | VIEW | its feet on the pads' bottom line, just right of the middle; slid left as far as the right thumb asks; higher only where the line has no room |
 * | the speed from behind | on the same line just left of the middle; where STEER leaves no room there (an upright phone), over STEER |
 *
 * Pure measuring and writing of `left` and `top`; the search (pure) is `clearSpot`, asserted in tests.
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

const boxOf = (r: DOMRect): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })

const setAt = (el: HTMLElement, left: number, top: number): void => {
  const l = `${Math.round(left)}px`, t = `${Math.round(top)}px`
  if (el.style.left !== l) el.style.left = l
  if (el.style.top !== t) el.style.top = t
  el.classList.add('is-placed')
}

/** The pads a vehicle's bottom keeps clear of, as drawn now (a hovercraft's STEER, DRIVE and AUTO AIRBRAKE: .hoverpad). */
function padBoxes(): Box[] {
  return [...document.querySelectorAll('.racerpad, .racer-speed .ship-throttle, .walkside--racer .touchpad__key, .racer-middle, .hoverpad')]
    .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map(boxOf)
}

/** VIEW and the speed from behind, placed round the bike (this module's table). */
export function placeVehicleBottom(): void {
  if (typeof document === 'undefined') return
  const view = document.querySelector<HTMLElement>('.vehicle-view')
  const speed = document.querySelector<HTMLElement>('.ship-speed--edge')
  if (!view && !speed) return
  const W = window.innerWidth, H = window.innerHeight
  const pads = padBoxes()
  // The bottom line: the pads' feet (STEER and JUMP stand on the safe area's bottom, or 12px up: styles.css).
  const low = pads.filter((p) => p.top > H / 2)
  if (!low.length) return
  const base = Math.max(...low.map((p) => p.bottom))
  const g = ROW_GAP, mid = W / 2
  const taken: Box[] = [...pads]
  const screen = { left: g, top: g, right: W - g, bottom: H }
  const reach = W * REACH
  if (view) {
    const vw = view.offsetWidth, vh = view.offsetHeight
    const at = clearSpot(vw, vh, mid + g / 2, base, taken, screen, g, reach)
    if (at) { setAt(view, at.left, at.top); taken.push({ left: at.left, top: at.top, right: at.left + vw, bottom: at.top + vh }) }
  }
  if (speed) {
    const sw = speed.offsetWidth, sh = speed.offsetHeight
    const at = clearSpot(sw, sh, mid - g / 2 - sw, base, taken, screen, g, reach)
    if (at) setAt(speed, at.left, at.top)
  }
}
