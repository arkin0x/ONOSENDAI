/**
 * spriteLook.ts - a sprite's colour for the HUD: the dot on its chip and its
 * card. The scene's own (scene/sprites/spriteLights.ts spriteColour, DECK-0011
 * §6: a blue or red sprite takes its nebula's colour at its habitat's tier,
 * a pale one a cool white), brought up to a full light and out of linear, so
 * the dot is the sprite's hue at a glance whatever its light in the scene.
 */

import type { SpriteSide } from '../lib/sprites/constants'
import { spriteColour } from '../scene/sprites/spriteLights'

const SIDE: Record<SpriteSide, -1 | 0 | 1> = { pale: 0, blue: -1, red: 1 }

const srgb = (v: number): number => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)))

/** The CSS colour of a sprite's dot. */
export function spriteCss(side: SpriteSide, hardness: number, hue: number): string {
  const [r, g, b] = spriteColour(SIDE[side], hardness, hue)
  const top = Math.max(r, g, b, 1e-6)
  return `rgb(${srgb(r / top)}, ${srgb(g / top)}, ${srgb(b / top)})`
}

/** The side in a word (§3.4). */
export const spriteSideName = (side: SpriteSide): string => (side === 'blue' ? 'Blue' : side === 'red' ? 'Red' : 'Pale')

/** A count of gibsons, as a card says it. */
export const gibsonsWords = (n: bigint | number): string => `${n.toLocaleString('en-US')} ${n === 1 || n === 1n ? 'gibson' : 'gibsons'}`

/** How far a watched sprite has travelled since its mark, in words; while that is still being worked out, the card's own "Not known yet". */
export const travelWords = (t: { gibsons: number | null } | undefined): string => (t && t.gibsons !== null ? gibsonsWords(t.gibsons) : 'Not known yet')

/** The block a watched sprite was following at its mark, in words. */
export const sinceWords = (t: { block: number } | undefined): string => (t && t.block >= 0 ? `block ${t.block.toLocaleString('en-US')}` : 'Not known yet')
