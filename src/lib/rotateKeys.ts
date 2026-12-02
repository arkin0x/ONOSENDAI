/**
 * rotateKeys.ts - the arrow keys turn the world 90 degrees, as the
 * compass's ROT arrows do (hud/ViewMenu.tsx draws its arrows from this
 * table; hooks/useKeyboard.ts answers the keys): each key is the arrow drawn
 * on the pad, and fires the same rotation. It was Shift with W A S D until
 * Shift became WALK's run (owner, 2026-12-01: "SHIFT's current function of
 * re-orienting the world doesn't need a keyboard shortcut"). Not in WALK or
 * TERRAIN, where the world's down is GRAVITY's (store/useWalk.ts
 * refreshDown) and an arrow pressed to walk must never tip it: there the
 * compass's ROT arrows turn it.
 */

import type { RotateDirection } from './space'

export const ROTATE_ARROWS: Readonly<Record<string, RotateDirection>> = {
  ArrowUp: 'down',
  ArrowLeft: 'right',
  ArrowRight: 'left',
  ArrowDown: 'up',
}

/**
 * Where an arrow key belongs to what has focus or what was last pressed (a
 * slider, a list, a menu, a modal, the deploy bar's cards), never to the
 * world's turn.
 */
export const ARROW_OWNERS = 'select, [role="slider"], [role="listbox"], [role="menu"], [role="menubar"], [role="tablist"], [role="radiogroup"], [aria-modal="true"], [role="grid"], [role="tree"], .deploybar'

/** The fewest pixels of overflow that make a box something the arrows scroll. */
const SCROLL_SLACK = 1

/**
 * Whether `el` or a box around it scrolls up and down (overflow auto or
 * scroll, with more to show than fits): a panel the arrow keys scroll after
 * a click on its text, which leaves the focus on the page itself.
 */
export function inScroller(el: Element | null, style: (e: Element) => { overflowY: string } = (e) => getComputedStyle(e)): boolean {
  const doc = typeof document === 'undefined' ? null : document
  for (let e = el; e && e !== doc?.body && e !== doc?.documentElement; e = e.parentElement) {
    const o = style(e).overflowY
    if ((o === 'auto' || o === 'scroll') && e.scrollHeight - e.clientHeight > SCROLL_SLACK) return true
  }
  return false
}
