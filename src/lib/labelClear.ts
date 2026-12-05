/**
 * labelClear.ts - a scene label gives way where it meets the HUD (owner, 2026-12-05: "we are refining a product...
 * always be improving the ui"; a review's shots had "EARTH 14000 AU" against the tutorial's step box and showing
 * through under CHAT and the star).
 *
 * A label is text in the scene (scene/WorldLabel.tsx), so it cannot be kept out of the HUD's places the way a HUD
 * part is: it stands wherever the thing it names is on screen. Instead, each frame, its box on screen is checked
 * against the HUD's boxes (hooks/useCover.ts readGuards: the hotbar, the chips, the rows, the chat, the tools, the
 * tutorial's step box...), and while it meets one, with a few pixels of air, it fades out; clear again, it fades back.
 * Pure: the scene measures, this decides.
 */

import type { Box } from './coverBand'

/** The air kept between a label and the HUD, CSS pixels: closer than this counts as touching. */
export const LABEL_HUD_AIR = 6

/** How quickly a label fades out or back, seconds (the time constant of an ease toward the target). */
export const LABEL_HUD_FADE_S = 0.12

/** Whether `label` (screen pixels) meets any of `hud`, `air` pixels of space kept round it. */
export function meetsHud(label: Box, hud: ReadonlyArray<{ box: Box }>, air = LABEL_HUD_AIR): boolean {
  for (const { box } of hud) {
    if (label.left - air < box.right && box.left < label.right + air && label.top - air < box.bottom && box.top < label.bottom + air) return true
  }
  return false
}

/** `share` eased toward `target` over `dt` seconds (an exponential ease with LABEL_HUD_FADE_S); settles exactly at the end. */
export function easeShare(share: number, target: number, dt: number, tau = LABEL_HUD_FADE_S): number {
  const next = share + (target - share) * (1 - Math.exp(-Math.max(0, dt) / tau))
  return Math.abs(next - target) < 0.01 ? target : next
}
