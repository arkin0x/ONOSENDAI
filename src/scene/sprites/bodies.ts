/**
 * bodies.ts - how each KIND of sprite is drawn: the last link of family -> kind -> body (lib/sprites/kinds.ts).
 *
 * A kind names a body by its id; this is the table of bodies. A body says what the scene's field (spriteField.ts) and
 * the CODEX's picture (hud/SpriteArt.tsx) need to draw a sprite of that kind: its colour from the sprite's own genome
 * and habitat, how far its lights spread for its body radius, and how they are laid out. Everything here is look
 * (DECK-0011 §6): no rule reads it, so a body can change without moving a sprite.
 *
 * Today there is one body, EMBER: the lights every sprite has had since v1, a flock of 1 to 21 glowing points in its
 * side's colour. The designed bodies come in as rows of this table, each with the kinds that use it; a body that needs
 * more than this shape (a mesh, a shader of its own) adds its fields here and its drawing beside spriteField's, and a
 * kind that names a body this table lacks is drawn as EMBER, never not at all.
 */

import type { FieldSprite } from './spriteField'
import { spriteColour } from './spriteLights'

/** How the lights of a body are laid out round its centre. */
export type BodyLayout = 'flock'

export interface SpriteBody {
  id: string
  /** Its colour, linear RGB, from the sprite's side, habitat and hue. */
  colour: (s: Pick<FieldSprite, 'side' | 'hardness' | 'hue'>) => [number, number, number]
  /** How far its lights reach from the centre, in body radii (EMBER: 1). */
  spread: number
  layout: BodyLayout
}

const SIDE: Record<FieldSprite['side'], -1 | 0 | 1> = { pale: 0, blue: -1, red: 1 }

/** The ember lights (DECK-0011 §6; arkinox, 2026-12-19: "I like the ember look"). */
export const EMBER: SpriteBody = {
  id: 'ember',
  colour: (s) => spriteColour(SIDE[s.side], s.hardness, s.hue),
  spread: 1,
  layout: 'flock',
}

export const BODIES: Readonly<Record<string, SpriteBody>> = { ember: EMBER }

/** The body a body id names: EMBER for one this table lacks. */
export const bodyById = (id: string | undefined): SpriteBody => (id !== undefined ? BODIES[id] : undefined) ?? EMBER
