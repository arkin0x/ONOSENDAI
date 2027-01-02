/**
 * vehicleLayout.ts - where the bottom of a vehicle's HUD stands round the bike (owner, 2027-01-02, after riding the
 * vehicle HUD on his phone: "without the normal menu and hotbar there is no way to switch between first and third
 * person"): VIEW (GO in the seat) at the bottom right beside JUMP, the speed from behind in the middle at the bottom. EXIT is a chip in the top-left stack (hud/VehicleHud.tsx; owner: "I said to make exit a chip, top
 * left with the other chips").
 *
 * Read off the page each time: the pads (STEER, the lever, JUMP, LOOK) stand where styles.css puts them on each screen,
 * and these go where they are clear of them and of each other, as low and as near their own side of the middle as the
 * room allows:
 *
 * | Part | Where |
 * |---|---|
 * | VIEW | at the bottom right, just left of JUMP on its line (owner, 2027-01-02: "cozy up to the jump button"); higher only where that line has no room |
 * | the speed from behind | in the middle at the bottom (owner: "center the speedometer at the bottom of 3rd person"); up the middle till clear of VIEW and the pads, only then to a side |
 *
 * Pure measuring and writing of `left` and `top`; the search (pure) is `clearSpot`, asserted in tests.
 */

import type { Box } from '../lib/coverBand'

/** The room kept between two parts, px. */
export const ROW_GAP = 8
/** How far from its first place a part may be looked for across, as a share of the screen's width. */
const REACH = 0.34
/** How far the speed from behind may stand off the middle before it climbs, px. */
const CENTER_SLACK = 12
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

/** A vehicle's slots (styles.css .app--vehicle, hud/RacerPads.tsx vslot-*), whichever vehicle's pads stand in them. */
const SLOTS = '.vslot-steer, .vslot-lever, .vslot-under, .vslot-look, .vslot-middle'
/** A slot as drawn: its plate (vslot-plate) where it marks one, else its box. */
function slotRect(slot: Element | null): DOMRect | undefined {
  if (!slot) return undefined
  const r = (slot.querySelector('.vslot-plate') ?? slot).getBoundingClientRect()
  return r.width > 0 && r.height > 0 ? r : undefined
}

/** The pads a vehicle's bottom keeps clear of, as drawn now: each by its plate (what shows), not its box's clear margin. */
function padBoxes(): Box[] {
  return [...document.querySelectorAll(SLOTS)].map(slotRect).filter((r): r is DOMRect => !!r).map(boxOf)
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
  const under = slotRect(document.querySelector('.vslot-under'))
  const lever = slotRect(document.querySelector('.vslot-lever'))
  // The bottom line what stands under the lever stands on (the Hornet's JUMP), and the system's gap (styles.css
  // .app--vehicle --v-gap): its top less the lever's plate foot, as styles.css stands them.
  const base = under ? under.bottom : Math.max(...low.map((p) => p.bottom))
  const g = under && lever ? Math.max(4, Math.round(under.top - lever.bottom)) : ROW_GAP
  const mid = W / 2
  const taken: Box[] = [...pads]
  const screen = { left: g, top: g, right: W - g, bottom: H }
  const reach = W * REACH
  if (view) {
    // Beside JUMP, on its left, on its line (owner, 2027-01-02: "the view/go button needs to cozy up to the jump button on
    // the right so it doesnt fight the speedometer for space"); higher only where that line has no room.
    const vw = view.offsetWidth, vh = view.offsetHeight
    const at = under
      ? clearSpot(vw, vh, under.left - g - vw, under.bottom, taken, screen, g, reach)
      : clearSpot(vw, vh, mid + g / 2, base, taken, screen, g, reach)
    if (at) { setAt(view, at.left, at.top); taken.push({ left: at.left, top: at.top, right: at.left + vw, bottom: at.top + vh }) }
  }
  if (speed) {
    // From behind, in the middle at the bottom (owner: "center the speedometer at the bottom of 3rd person"): up the
    // middle till it is clear (over VIEW's line on an upright phone), a step or so aside at most; only then further.
    const sw = speed.offsetWidth, sh = speed.offsetHeight
    const x = (W - sw) / 2
    const at = clearSpot(sw, sh, x, base, taken, screen, g, CENTER_SLACK) ?? clearSpot(sw, sh, x, base, taken, screen, g, reach)
    if (at) setAt(speed, at.left, at.top)
  }
}
