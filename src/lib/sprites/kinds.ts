/**
 * kinds.ts - a sprite's KIND (owner, 2026-12-25: "and having different kinds to find").
 *
 * Every sprite has a family (constants.ts SpriteFamily: where it comes from) and, within the family, a kind: what it
 * is, the thing the CODEX lists as its own entry and the scene draws with a body of its own (scene/sprites/bodies.ts).
 * So the chain is
 *
 *   family (the DECK's rules)  ->  kind (this table, picked by the genome and the habitat)  ->  body (how it is drawn)
 *
 * A family holds any number of kinds. Each has a weight, its share of the family, and may ask for a habitat: a side,
 * a range of hardness, a range of classes. The kinds of a family that fit a sprite's habitat share its genome's pick
 * byte by weight (kindOf): the byte's 256 values are dealt out in the table's order, so a kind with weight 1 among
 * fitting weights totalling 256 is one sprite in 256 of that family there. The pick byte is genome byte 24, which
 * ruling 12 reserved as `lineage` for exactly this (DECK-0011 §3.5): it is look, so no kind moves any sprite. A
 * visitor's kind is its season's (§3.9), the same for every visitor of one difficulty period.
 *
 * Every family has one kind that asks for no habitat, so every sprite has a kind. Today that is the only one, drawn
 * as the ember lights sprites have always been; the new kinds and their bodies come in here, each one row, and the
 * CODEX lists them all with nothing else to change. Until DECK-0011 is ratified the table may change, and with it the
 * kind of a sprite (never where it is); from ratification it is fixed, and a new kind is a new revision.
 */

import type { SpriteFamily, SpriteSide } from './constants'

/** Where a kind lives, if it asks: every bound is inclusive, and what is absent is anywhere. */
export interface KindHabitat {
  /** Habitat hardness, |K - 8| (§3.4), from and to. */
  hardness?: readonly [number, number]
  side?: SpriteSide
  /** The sprite's class n, from and to. */
  classes?: readonly [number, number]
}

export interface SpriteKind {
  /** Its id, never shown: the CODEX's key. Never reused for another kind. */
  id: string
  family: SpriteFamily
  /** Its name, as the CODEX and a card say it. */
  name: string
  /** Its share of the family where its habitat fits, against the others that fit there: a whole number, 1 or more. */
  weight: number
  where?: KindHabitat
  /** The body the scene draws it with (scene/sprites/bodies.ts). */
  body: string
}

/**
 * Every kind there is, family by family, in the CODEX's order. Placeholders, one per family, until the designed kinds
 * come (ideation/sprite-designs/): each is drawn as today's ember lights.
 */
export const KINDS: readonly SpriteKind[] = [
  { id: 'drifter', family: 'drifter', name: 'Drifter', weight: 1, body: 'ember' },
  { id: 'nebula-flock', family: 'nebula', name: 'Nebula flock', weight: 1, body: 'ember' },
  { id: 'core-sprite', family: 'core', name: 'Core sprite', weight: 1, body: 'ember' },
  { id: 'visitor', family: 'visitor', name: 'Visitor', weight: 1, body: 'ember' },
  { id: 'landfall-swarm', family: 'swarm', name: 'Landfall swarm', weight: 1, body: 'ember' },
  { id: 'wall-dweller', family: 'wall', name: 'Wall dweller', weight: 1, body: 'ember' },
  { id: 'trail-follower', family: 'trail', name: 'Trail follower', weight: 1, body: 'ember' },
]

const byId = new Map(KINDS.map((k) => [k.id, k]))

/** The kind of an id, or undefined for one this table does not have (a kind from a later version of the app, say). */
export const kindById = (id: string): SpriteKind | undefined => byId.get(id)

/** What kindOf reads of a sprite's habitat. */
export interface Habitat { hardness: number; side: SpriteSide; n: number }

const within = (v: number, r: readonly [number, number] | undefined): boolean => !r || (v >= r[0] && v <= r[1])

/** Whether a kind's habitat fits. */
export const fits = (k: SpriteKind, h: Habitat): boolean =>
  within(h.hardness, k.where?.hardness) && within(h.n, k.where?.classes) && (k.where?.side === undefined || k.where.side === h.side)

/** The kinds of a family that fit a habitat, in the table's order. */
export function kindsThere(family: SpriteFamily, h: Habitat, table: readonly SpriteKind[] = KINDS): SpriteKind[] {
  return table.filter((k) => k.family === family && fits(k, h))
}

/**
 * The kind of a sprite of `family` in habitat `h` whose pick byte is `pick` (0 to 255): the fitting kinds' weights laid
 * end to end in the table's order, and the one that `floor(pick x total / 256)` falls in. Integers only, so every
 * reader picks the same.
 */
export function kindOf(family: SpriteFamily, pick: number, h: Habitat, table: readonly SpriteKind[] = KINDS): SpriteKind {
  const there = kindsThere(family, h, table)
  if (there.length === 0) throw new Error(`no kind of ${family} fits`)
  let total = 0
  for (const k of there) total += k.weight
  const at = Math.floor(((pick & 255) * total) / 256)
  let sum = 0
  for (const k of there) {
    sum += k.weight
    if (at < sum) return k
  }
  return there[there.length - 1]
}

/** The kinds of a family, every habitat, in the table's order: a CODEX heading's entries. */
export const kindsOf = (family: SpriteFamily, table: readonly SpriteKind[] = KINDS): SpriteKind[] => table.filter((k) => k.family === family)
