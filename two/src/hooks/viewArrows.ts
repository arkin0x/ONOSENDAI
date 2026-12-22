/** viewArrows.ts - the arrow keys of VIEW, for hooks/useKeyboard.ts and, from behind you, terrain/TerrainView.tsx. */

import type { MoveName } from '../lib/moves'

/** The arrow keys in VIEW past the tour: the cursor one cell on screen, as the pad's four arrows, NUDGE open or shut. */
export const VIEW_ARROW_KEYS: Readonly<Record<string, MoveName>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}
