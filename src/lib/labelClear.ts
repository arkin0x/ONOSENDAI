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

/**
 * The air a label that has given way needs before it comes back, CSS pixels: more than it took to give way, so a label
 * bobbing on the edge of a control does not pulse in and out (review of #1140).
 */
export const LABEL_HUD_BACK_AIR = 16

/** How quickly a label fades out or back, seconds (the time constant of an ease toward the target). */
export const LABEL_HUD_FADE_S = 0.12

/** A HUD box as hooks/useCover.ts readGuards gives it: one that folds counts only as it stands now (`live`). */
export interface HudGuard { box: Box; folds?: boolean; live?: Box }

/** The box a label gives way to: a folding guard (the walk pad, the deploy bar) only as it stands, none while folded away. */
function standing(g: HudGuard): Box | undefined {
  return g.folds ? g.live : g.box
}

/**
 * Whether `label` (screen pixels) meets any of `hud`, `air` pixels of space kept round it. A guard folded away (the walk
 * pad's last unfolded box, which the markers behind you keep clear of) is not there, and is not met.
 */
export function meetsHud(label: Box, hud: ReadonlyArray<HudGuard>, air = LABEL_HUD_AIR): boolean {
  for (const g of hud) {
    const box = standing(g)
    if (box && label.left - air < box.right && box.left < label.right + air && label.top - air < box.bottom && box.top < label.bottom + air) return true
  }
  return false
}

/**
 * Whether the point (`x`, `y`) is farther than `reach` from every HUD box that stands: a label whose anchor is that far
 * from all of them cannot meet one, and is not measured.
 */
export function farFromHud(x: number, y: number, reach: number, hud: ReadonlyArray<HudGuard>): boolean {
  for (const g of hud) {
    const box = standing(g)
    if (box && x > box.left - reach && x < box.right + reach && y > box.top - reach && y < box.bottom + reach) return false
  }
  return true
}

/** `share` eased toward `target` over `dt` seconds (an exponential ease with LABEL_HUD_FADE_S); settles exactly at the end. */
export function easeShare(share: number, target: number, dt: number, tau = LABEL_HUD_FADE_S): number {
  const next = share + (target - share) * (1 - Math.exp(-Math.max(0, dt) / tau))
  return Math.abs(next - target) < 0.01 ? target : next
}
