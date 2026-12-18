/**
 * cursorMoves.tsx - the six arrows that move the cursor: the pad's (hud/TouchControls.tsx, behind NUDGE in VIEW) and
 * the placing cards' MOVE card's (hud/DeployBar.tsx), one list, so the two show the same arrow for the same move with
 * the same key printed under it, and a press of either steps the same way (store/cursorStep.ts stepCursor).
 *
 * The physics convention for a vector through the page: a tail seen from behind going in, an arrow tip seen head-on
 * coming out. It is the right symbol and it is not enough on its own, because the two differ only by a small mark
 * inside the circle and that mark is the first thing to go at this size. FAR and NEAR wear the forward and reverse
 * arrows VIEW's fly buttons and WALK's forward wear (hud/ui/FlyArrows.tsx; arkinox, 2026-11-11), full size and with no
 * word on the face: the arrow says it, and FAR / NEAR stay in the title for a reader (arkinox, review, 2026-11-11).
 *
 * Laid out as the pad lays them out, three across: FAR, up, NEAR over left, down, right. NUDGE's pad in VIEW past the
 * tour swaps them (owner, 2026-12-11: "R and F should probably change to up and down icons, while the up and down icons
 * should change to the icons R and F are currently using. A little swap"): up, FAR, down over left, NEAR, right, the
 * icon going with its move and the key with the key (styles.css .touchpad--swap).
 */

import type { ReactNode } from 'react'
import type { MoveName } from '../lib/moves'
import { ForwardArrow3D, ReverseArrow3D } from './ui/FlyArrows'

/** One of the six: its grid cell, the move it makes, what it shows, its title and the key printed under it. */
export interface CursorMoveKey {
  cell: MoveName
  glyph: ReactNode
  title: string
  keyHint: string
}

/**
 * The six, in the pad's order (row by row). `hint` picks the key printed for a screen arrow: the letter (W A S D), or
 * the arrow key where W A S D fly the view instead (VIEW past the tour: hooks/useKeyboard.ts VIEW_ARROW_KEYS). FAR and
 * NEAR print R and F, which step them on the teaching list. `keys` puts another key on any of the six, '' none: NUDGE's
 * pad in VIEW past the tour prints R and F on up and down and W and S on FAR and NEAR (owner, 2026-12-11), and the
 * placing cards' MOVE card prints nothing on FAR and NEAR, which no key steps there.
 */
export function cursorMoveKeys(hint: (letter: string, arrow: string) => string, keys: Partial<Record<MoveName, string>> = {}): CursorMoveKey[] {
  const key = (cell: MoveName, fallback: string): string => keys[cell] ?? fallback
  const titled = (words: string, k: string): string => (k ? `${words} (${k})` : words)
  const one = (cell: MoveName, glyph: ReactNode, words: string, fallback: string): CursorMoveKey =>
    ({ cell, glyph, title: titled(words, key(cell, fallback)), keyHint: key(cell, fallback) })
  return [
    one('away', <ForwardArrow3D size={24} />, 'FAR: away from camera', 'R'),
    one('up', '▲', 'Up', hint('W', '↑')),
    one('toward', <ReverseArrow3D size={24} />, 'NEAR: toward camera', 'F'),
    one('left', '◀', 'Left', hint('A', '←')),
    one('down', '▼', 'Down', hint('S', '↓')),
    one('right', '▶', 'Right', hint('D', '→')),
  ]
}

/**
 * The keys NUDGE's pad prints in VIEW past the tour, where W A S D, R, F and C fly with it shut and step with it open
 * (hooks/useKeyboard.ts): up and down are R and F (owner, 2026-12-11; 2026-12-15: "R/F already do up/down"; C steps
 * down too), FAR and NEAR W and S. Space holds HOP HERE there. VIEW's NUDGE (hud/TouchControls.tsx) and the placing
 * cards' (hud/PlaceNudge.tsx) print the same.
 */
export const VIEW_PAD_KEYS: Partial<Record<MoveName, string>> = { up: 'R', down: 'F', away: 'W', toward: 'S' }

/** The six in NUDGE's places in VIEW past the tour (owner, 2026-12-11, the swap): up, FAR, down over left, NEAR, right. */
const SWAPPED: readonly MoveName[] = ['up', 'away', 'down', 'left', 'toward', 'right']

/** `keys` laid out as NUDGE's pad lays them out in VIEW past the tour (styles.css .touchpad--swap), for the MOVE card. */
export function swappedMoveKeys(keys: readonly CursorMoveKey[]): CursorMoveKey[] {
  return SWAPPED.map((cell) => keys.find((k) => k.cell === cell)).filter((k): k is CursorMoveKey => !!k)
}
