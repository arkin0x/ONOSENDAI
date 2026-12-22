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
 * Laid out as the pad lays them out, three across: FAR, up, NEAR over left, down, right, everywhere (owner, 2026-12-19:
 * "i like the nudge and movement arrow pad when it was "forward up backward / left down right" in a 3x2 pad. lets
 * change it back", undoing #1263's swap).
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
 * pad in VIEW past the tour prints W and S on up and down (VIEW_PAD_KEYS), the placing cards' pad its own
 * (PLACE_PAD_KEYS), and the placing cards' MOVE card nothing on FAR and NEAR.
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
 * The keys NUDGE's pad prints in VIEW past the tour (hud/TouchControls.tsx), SCAN's visor on it too, where W A S D, R, F
 * and C fly with it shut and step with it open (hooks/useKeyboard.ts NUDGE_STEPS, the same six): W up and S down, R into
 * the screen (FAR) and F out of it (NEAR) (owner, 2026-12-20: "W and S don't do down and up like I wanted ... R should go
 * into the screen, and F should come out of the screen"; it was the other way round from 2026-12-11). C steps down too.
 * Space holds HOP HERE there.
 */
export const VIEW_PAD_KEYS: Partial<Record<MoveName, string>> = { up: 'W', down: 'S', away: 'R', toward: 'F' }

/**
 * The keys the placing cards' NUDGE pad prints in VIEW (hud/PlaceNudge.tsx), which step what is lined up with the pad
 * open or shut (hooks/useKeyboard.ts placingInView): W and S FAR and NEAR, R and F up and down (owner, 2026-12-18).
 */
export const PLACE_PAD_KEYS: Partial<Record<MoveName, string>> = { up: 'R', down: 'F', away: 'W', toward: 'S' }
