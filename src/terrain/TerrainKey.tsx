/**
 * TerrainKey.tsx - the key printed on a TERRAIN button (PLACE E, SURVEY G,
 * TAKE ALL K; SMASH's F is down now, owner, 2026-12-11), so a walker whose mouse is captured can read what
 * to press (owner's taste: printed key hints). Shared by the tools
 * (TerrainView.tsx) and the prize strip (PrizePanel.tsx).
 */

import type { ReactNode } from 'react'

/** `desktop`: a key only a keyboard has a use for, hidden on a touch screen (styles.css .terrain-key--desktop). */
export function Key({ children, desktop = false }: { children: ReactNode; desktop?: boolean }): JSX.Element {
  return <kbd className={`terrain-key${desktop ? ' terrain-key--desktop' : ''}`}>{children}</kbd>
}
