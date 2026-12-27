/**
 * switch.ts - whether the block stars are drawn (scene/BlockStars.tsx):
 * preview only for now, `?blockstars=1` on a preview or local build
 * (lib/blueprint/devGrant.ts previewHost). Never on production until the
 * owner has felt it. Read once, at the first ask.
 */

import { previewHost } from '../blueprint/devGrant'

let on: boolean | null = null

/** Whether `search` (a location's query) asks for the block stars. */
export const asksForBlockStars = (search: string): boolean => new URLSearchParams(search).get('blockstars') === '1'

export function blockStarsOn(): boolean {
  if (on === null) {
    try { on = previewHost() && asksForBlockStars(window.location.search) } catch { on = false }
  }
  return on
}
