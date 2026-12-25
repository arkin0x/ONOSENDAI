/**
 * bodies.ts - how each KIND of sprite is drawn: the last link of family -> kind -> body (lib/sprites/kinds.ts).
 *
 * A kind names a body by its id; this is the table of bodies. A body says what the scene's field (spriteField.ts) and
 * the CODEX's picture (hud/SpriteArt.tsx) need to draw a sprite of that kind: its colour from the sprite's own genome
 * and habitat, how far its lights spread for its body radius, and how they are laid out. Everything here is look
 * (DECK-0011 §6): no rule reads it, so a body can change without moving a sprite.
 *
 * EMBER is the lights every sprite has had since v1, a flock of 1 to 21 glowing points in its side's colour; it stays
 * as a kind of its own (the Lights) and is what every body falls back to far off (spriteField BODY_MIN_PX). The
 * designed bodies (ideation/sprite-designs; bodyDesigns.ts) are each a row here naming its design: a mesh of lines,
 * facets and glows drawn by bodyMeshes.ts. A kind that names a body this table lacks is drawn as EMBER, never not at
 * all.
 */

import type { FieldSprite } from './spriteField'
import { nebulaColour } from '../nebulaPuffs'
import { PALE_A, PALE_B, spriteColour, spriteTier } from './spriteLights'

/** How the lights of a body are laid out round its centre. */
export type BodyLayout = 'flock'

export interface SpriteBody {
  id: string
  /** Its colour, linear RGB, from the sprite's side, habitat and hue. */
  colour: (s: Pick<FieldSprite, 'side' | 'hardness' | 'hue'>) => [number, number, number]
  /** How far its lights reach from the centre, in body radii (EMBER: 1). */
  spread: number
  layout: BodyLayout
  /** Its design (bodyDesigns.ts BODY_DESIGNS), drawn as a mesh near to; none for EMBER, lights only. */
  design?: string
  /** Its design's colour and light, linear RGB and a brightness: line-work needs its tier's light, not a halo's. */
  tone?: (s: Pick<FieldSprite, 'side' | 'hardness' | 'hue'>) => [number, number, number, number]
}

const SIDE: Record<FieldSprite['side'], -1 | 0 | 1> = { pale: 0, blue: -1, red: 1 }

/** The ember lights (DECK-0011 §6; arkinox, 2026-12-19: "I like the ember look"). */
export const EMBER: SpriteBody = {
  id: 'ember',
  colour: (s) => spriteColour(SIDE[s.side], s.hardness, s.hue),
  spread: 1,
  layout: 'flock',
}

/** The landfall's gold (DESIGNS.md: "gold at the landfall"). */
export const GOLD: readonly [number, number, number] = [1.0, 0.56, 0.1]

/**
 * A designed body's colour (the design lab's): pale ground a cool white leaned by hue, at nearly full light; blue and
 * red the nebula's own colour at the habitat's tier, shaded by hue, brought up so its brightest channel is one.
 */
export function bodyTone(s: Pick<FieldSprite, 'side' | 'hardness' | 'hue'>): [number, number, number, number] {
  if (s.side === 'pale') {
    const h = s.hue / 255
    return [PALE_A[0] + (PALE_B[0] - PALE_A[0]) * h, PALE_A[1] + (PALE_B[1] - PALE_A[1]) * h, PALE_A[2] + (PALE_B[2] - PALE_A[2]) * h, 0.95]
  }
  const c = nebulaColour(spriteTier(s.hardness, s.hue), SIDE[s.side] as -1 | 1)
  const top = Math.max(c[0], c[1], c[2], 1e-6)
  return [c[0] / top, c[1] / top, c[2] / top, 1.25]
}
const goldTone = (): [number, number, number, number] => [GOLD[0], GOLD[1], GOLD[2], 1.25]

/** A designed body: its id is its design's; far off it is drawn as EMBER's lights are, in EMBER's colour. */
const designed = (design: string, tone: SpriteBody['tone'] = bodyTone): SpriteBody => ({ ...EMBER, id: design, design, tone })

/** Every body, each its own line (a kind names one by id, lib/sprites/kinds.ts). */
export const BODIES: Readonly<Record<string, SpriteBody>> = {
  ember: EMBER,
  jelly: designed('jelly'),
  moth: designed('moth'),
  school: designed('school'),
  eel: designed('eel'),
  ray: designed('ray'),
  crane: designed('crane'),
  seraph: designed('seraph'),
  corona: designed('corona', goldTone),
  fold: designed('fold'),
  lattice: designed('lattice'),
  gyre: designed('gyre'),
  glider: designed('glider'),
  tessel: designed('tessel'),
  knot: designed('knot'),
  fern: designed('fern'),
  grid: designed('grid'),
  // A Stirring: lights on the gibsons themselves, drawn by the field from its crawl (spriteField.ts, lib/sprites/stirring.ts).
  stir: { ...EMBER, id: 'stir' },
}

/** The body a body id names: EMBER for one this table lacks. */
export const bodyById = (id: string | undefined): SpriteBody => (id !== undefined ? BODIES[id] : undefined) ?? EMBER
