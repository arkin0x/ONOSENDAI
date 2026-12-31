/**
 * spriteLook.ts - a sprite's colour for the HUD: the dot on its chip and its
 * card. The scene's own (scene/sprites/spriteLights.ts spriteColour, DECK-0011
 * §6: a blue or red sprite takes its nebula's colour at its habitat's tier,
 * a pale one a cool white), brought up to a full light and out of linear, so
 * the dot is the sprite's hue at a glance whatever its light in the scene.
 */

import type { SpriteSide } from '../lib/sprites/constants'
import { spriteColour } from '../scene/sprites/spriteLights'
import { STIR_COLOURS, stirColourById, stirColourOf } from '../lib/sprites/stirring'

const SIDE: Record<SpriteSide, -1 | 0 | 1> = { pale: 0, blue: -1, red: 1 }

const srgb = (v: number): number => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)))

/** The CSS colour of a sprite's dot. */
export function spriteCss(side: SpriteSide, hardness: number, hue: number): string {
  const [r, g, b] = spriteColour(SIDE[side], hardness, hue)
  const top = Math.max(r, g, b, 1e-6)
  return `rgb(${srgb(r / top)}, ${srgb(g / top)}, ${srgb(b / top)})`
}

/** The CSS colour of a Stirring's lights, from its genome byte 30 (lib/sprites/stirring.ts STIR_COLOURS). */
export function stirCss(byte: number): string {
  const [r, g, b] = stirColourOf(byte).rgb
  return `rgb(${srgb(r)}, ${srgb(g)}, ${srgb(b)})`
}

const RAREST = Math.min(...STIR_COLOURS.map((c) => c.share))

/**
 * A Stirring's colour and how common it is, as its card says it, from the real odds (STIR_COLOURS's shares of 256):
 * "White · the most common", "Blue · uncommon, about 1 in 4".
 */
export function stirColourWords(id: string): string {
  const c = stirColourById(id)
  if (c.share >= 128) return `${c.name} · the most common`
  const n = Math.round(256 / c.share)
  const word = c.share === RAREST ? 'the rarest' : c.share >= 64 ? 'uncommon' : c.share >= 16 ? 'rare' : 'very rare'
  return `${c.name} · ${word}, about 1 in ${n}`
}

/** A sprite's CSS colour: a Stirring's its own, any other its side's. */
export const spriteCssOf = (s: { side: SpriteSide; hardness: number; hue: number; kind?: string; digest?: Uint8Array }): string =>
  s.kind === 'trail' && s.digest ? stirCss(s.digest[30]) : spriteCss(s.side, s.hardness, s.hue)

/** The side in a word (§3.4). */
export const spriteSideName = (side: SpriteSide): string => (side === 'blue' ? 'Blue' : side === 'red' ? 'Red' : 'Pale')

/** A count of gibsons, as a card says it. */
export const gibsonsWords = (n: bigint | number): string => `${n.toLocaleString('en-US')} ${n === 1 || n === 1n ? 'gibson' : 'gibsons'}`

/** From this many gibsons a distance travelled is said in chunks: a traveller covers more than 100,000 gibsons in two hours, which the card's narrow box has no room for. */
const CHUNKS_FROM = 100_000

/** A distance travelled, as a card and the CODEX say it. */
export const distanceWords = (gibsons: number): string => (gibsons < CHUNKS_FROM ? gibsonsWords(gibsons) : `${Math.floor(gibsons / 32).toLocaleString('en-US')} chunks`)

/** How far a watched sprite has travelled since its mark, in words; while that is still being worked out, the card's own "Not known yet". */
export const travelWords = (t: { gibsons: number | null } | undefined): string => (t && t.gibsons !== null ? distanceWords(t.gibsons) : 'Not known yet')

/** The block a watched sprite was following at its mark, in words. */
export const sinceWords = (t: { block: number } | undefined): string => (t && t.block >= 0 ? `block ${t.block.toLocaleString('en-US')}` : 'Not known yet')
