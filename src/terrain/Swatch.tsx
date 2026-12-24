/**
 * Swatch.tsx - a block's picture: its 16 by 16 tile (lib/terrain/tiles.ts)
 * over its face colour, glowing for a kind that glows. The hotbar, the bag and
 * the survey card all draw blocks with it.
 */

import type { CSSProperties } from 'react'
import { blockKind } from '../lib/terrain/blocks'
import { tileUrl } from '../lib/terrain/tiles'
import { SLOT_ON_TINT, materialTint } from '../lib/materials/materialTints'

export function Swatch({ id, size = 22 }: { id: number; size?: number }): JSX.Element {
  const k = blockKind(id)
  const url = k ? tileUrl(k) : ''
  // A crafted material: the real piece's picture, clear behind, on its tint (lib/materials/materialTints.ts) or plain.
  const tint = k ? materialTint(k.id) : null
  const style = { '--sw-face': tint ? (SLOT_ON_TINT ? tint.face : 'transparent') : k?.color ?? 'transparent', '--sw-edge': tint?.edge ?? k?.edge ?? 'transparent', width: size, height: size, ...(url ? { backgroundImage: `url(${url})` } : {}) } as CSSProperties
  return <span className={`terrain-swatch${k?.glow ? ' terrain-swatch--glow' : ''}${tint ? ` terrain-swatch--piece${SLOT_ON_TINT ? ' is-tinted' : ''}` : ''}`} style={style} aria-hidden />
}
