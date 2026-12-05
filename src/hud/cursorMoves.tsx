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
 * Laid out as the pad lays them out, three across: FAR, up, NEAR over left, down, right.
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
 * NEAR keep R and F.
 */
export function cursorMoveKeys(hint: (letter: string, arrow: string) => string): CursorMoveKey[] {
  return [
    { cell: 'away', glyph: <ForwardArrow3D size={24} />, title: 'FAR: away from camera (R)', keyHint: 'R' },
    { cell: 'up', glyph: '▲', title: `Up (${hint('W', '↑')})`, keyHint: hint('W', '↑') },
    { cell: 'toward', glyph: <ReverseArrow3D size={24} />, title: 'NEAR: toward camera (F)', keyHint: 'F' },
    { cell: 'left', glyph: '◀', title: `Left (${hint('A', '←')})`, keyHint: hint('A', '←') },
    { cell: 'down', glyph: '▼', title: `Down (${hint('S', '↓')})`, keyHint: hint('S', '↓') },
    { cell: 'right', glyph: '▶', title: `Right (${hint('D', '→')})`, keyHint: hint('D', '→') },
  ]
}
