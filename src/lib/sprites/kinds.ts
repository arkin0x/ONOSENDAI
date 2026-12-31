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
 * A kind may live in more than one family, with a weight in each (the Lights and the Lamp grid do): it is still one
 * kind, one CODEX entry. Travellers (classes 10 to 15) take their kinds from the kinds of the currents, 'traveller',
 * by class, whatever ground they cross; their family (drifter, nebula flock, core sprite) is unchanged. Every family's
 * kinds cover every sprite of it, so every sprite has a kind.
 *
 * The kinds are the designed cast (ideation/sprite-designs/DESIGNS.md, coordinator 12-25: "Build all 17 per Fable's
 * DESIGNS.md, but keep each kind a separate table entry so dropping one is a one-line change"), with the shares that
 * document proposes; the shares are the owner's to set. Until DECK-0011 is ratified the table may change, and with it
 * the kind of a sprite (never where it is); from ratification it is fixed, and a new kind is a new revision.
 */

import { T_CLASS_MIN, type SpriteFamily, type SpriteSide } from './constants'

/** What kinds are dealt out among: a sprite's family, or the currents' for a traveller. */
export type KindFamily = SpriteFamily | 'traveller'

/** The kinds a sprite of `family` and class `n` is dealt from: a traveller's are the currents'. */
export const kindFamilyOf = (family: SpriteFamily, n: number): KindFamily => (n >= T_CLASS_MIN && (family === 'drifter' || family === 'nebula' || family === 'core') ? 'traveller' : family)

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
  /** Its name, as the CODEX and a card say it. */
  name: string
  /** The families it is in, each with its share there against the others that fit: a whole number, 1 or more. */
  in: Readonly<Partial<Record<KindFamily, number>>>
  where?: KindHabitat
  /** The body the scene draws it with (scene/sprites/bodies.ts). */
  body: string
}

/**
 * Every kind there is, each its own line, in the CODEX's order. Shares (DESIGNS.md): ordinary ground jelly 45, Lights
 * 20, moth 20, Lamp grid 10, Fold 5; nebulas school 50, eel 20, Lights 15, Lamp grid 10, Branch 5; cores Lattice 75,
 * Gyre 20, Lamp grid 5; on the currents the Dart for classes 10 to 12, the Ray for 13 and 14, the Seraph for the
 * legend; a season's visitors cranes three seasons in four, Knots the fourth; the landfall's Corona, the walls'
 * Tessel, the busy routes' Stirring (its id is still 'lifeship', the name it had first: ids are never reused).
 */
export const KINDS: readonly SpriteKind[] = [
  { id: 'wire-jelly', name: 'Wire jelly', in: { drifter: 45 }, body: 'jelly' },
  { id: 'glyph-moth', name: 'Glyph moth', in: { drifter: 20 }, body: 'moth' },
  { id: 'fold', name: 'Fold', in: { drifter: 5 }, body: 'fold' },
  { id: 'shard-school', name: 'Shard school', in: { nebula: 50 }, body: 'school' },
  { id: 'eel-of-light', name: 'Eel of light', in: { nebula: 20 }, body: 'eel' },
  { id: 'branch', name: 'Branch', in: { nebula: 5 }, body: 'fern' },
  { id: 'lights', name: 'Lights', in: { drifter: 20, nebula: 15 }, body: 'ember' },
  { id: 'lattice', name: 'Lattice', in: { core: 75 }, body: 'lattice' },
  { id: 'gyre', name: 'Gyre', in: { core: 20 }, body: 'gyre' },
  { id: 'lamp-grid', name: 'Lamp grid', in: { drifter: 10, nebula: 10, core: 5 }, body: 'grid' },
  { id: 'dart', name: 'Dart', in: { traveller: 1 }, where: { classes: [10, 12] }, body: 'glider' },
  { id: 'ray', name: 'Ray', in: { traveller: 1 }, where: { classes: [13, 14] }, body: 'ray' },
  { id: 'seraph', name: 'Seraph', in: { traveller: 1 }, where: { classes: [15, 15] }, body: 'seraph' },
  { id: 'paper-crane', name: 'Paper crane', in: { visitor: 3 }, body: 'crane' },
  { id: 'knot', name: 'Knot', in: { visitor: 1 }, body: 'knot' },
  { id: 'corona', name: 'Corona', in: { swarm: 1 }, body: 'corona' },
  { id: 'tessel', name: 'Tessel', in: { wall: 1 }, body: 'tessel' },
  { id: 'lifeship', name: 'Stirring', in: { trail: 1 }, body: 'stir' },
]

/** A kind's share in a family: 0 for a family it is not in. */
export const weightIn = (k: SpriteKind, family: KindFamily): number => k.in[family] ?? 0

/** The families a kind is in. */
export const familiesOf = (k: SpriteKind): KindFamily[] => Object.keys(k.in) as KindFamily[]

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
export function kindsThere(family: KindFamily, h: Habitat, table: readonly SpriteKind[] = KINDS): SpriteKind[] {
  return table.filter((k) => weightIn(k, family) > 0 && fits(k, h))
}

/**
 * The kind of a sprite of `family` (kindFamilyOf) in habitat `h` whose pick byte is `pick` (0 to 255): the fitting kinds' weights laid
 * end to end in the table's order, and the one that `floor(pick x total / 256)` falls in. Integers only, so every
 * reader picks the same.
 */
export function kindOf(family: KindFamily, pick: number, h: Habitat, table: readonly SpriteKind[] = KINDS): SpriteKind {
  const there = kindsThere(family, h, table)
  if (there.length === 0) throw new Error(`no kind of ${family} fits`)
  let total = 0
  for (const k of there) total += weightIn(k, family)
  const at = Math.floor(((pick & 255) * total) / 256)
  let sum = 0
  for (const k of there) {
    sum += weightIn(k, family)
    if (at < sum) return k
  }
  return there[there.length - 1]
}

/** The kinds of a family, every habitat, in the table's order: a CODEX heading's entries. */
export const kindsOf = (family: KindFamily, table: readonly SpriteKind[] = KINDS): SpriteKind[] => table.filter((k) => weightIn(k, family) > 0)
