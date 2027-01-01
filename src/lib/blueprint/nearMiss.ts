/**
 * nearMiss.ts - a game recipe built right but smashed wrong (owner's lost
 * Glowcore, 2026-11-28): the Compiler's T was correct, but its handle rested
 * on the floor, so the group was not isolated (arrangement.ts gather) and a
 * bare-handed smash deleted all five blocks with nothing compiled. The
 * preview said BREAKS 5 and nothing said why.
 *
 * Here, without the app: whether the blocks at the hit are one of the game's
 * own recipes and why it will not compile. Which recipes: every public one the
 * game names, a secret one only for a player who holds its card (both
 * knownBuilds.ts toldRecipes), and the beacon flare's guide, so a recipe added
 * there is covered here with nothing more to do (until 2026-12-21 this
 * file kept a list of three, and a Swarm Pod, an Aurora or a Missile built
 * wrong was smashed without a word). The search, and how many faults it
 * allows a small and a big recipe, are recipeSearch.ts's. The faults:
 *
 * - touching: another block touches one of the recipe's blocks on a face,
 *   edge or corner (the owner's isolation rule, as arrangement.ts gather). "The ground" only when that block is natural ground
 *   (TERRAIN's generated block, unchanged: TerrainWorld naturalCs); a placed
 *   block, even a platform under the build, is "a block" (review of #969).
 * - turned: the right blocks in the right shape, but rotated or mirrored
 *   into another arrangement (every turn and mirror of the box is tried; one
 *   that gives the same arrangement, as the Quarry Charge's mirror across Y
 *   or Z does, is the right way round). An isolated turned recipe
 *   still compiles, in either hand, as the arrangement it is, but it
 *   is not the recipe and makes nothing unless someone made a blueprint of
 *   that shape: it is a near miss all the same (review of #969).
 * - wrong: the recipe's shape, every cell filled, but a few blocks of the
 *   wrong kind (owner's third smash, 2026-11-28: a Rustband where the
 *   Quarry Charge's top Umberslate goes). It compiles, in either hand, as the
 *   arrangement it is, and makes nothing.
 *
 * And for any build, not only the game's: too big for a bare hand, an
 * isolated construction longer than a bare hand's reach of 3 on some axis
 * (tooBigBare). A bare hand compiles anything that fits its reach (owner,
 * 2026-11-28: "You should be able to compile anything without the compiler
 * as long as it's small enough to fit within the range."), so that is the
 * only hand a build can be wrong for.
 *
 * - missing: the recipe's shape with a cell or a few empty, the rest right.
 *   A gap that splits a small build leaves separate builds, each judged on its
 *   own, so every piece is judged as its own build (coordinator's ruling on #982).
 *
 * - several: exactly several recipes, each built right, touching each other, the
 *   same one (two missile columns side by side) or different ones (a missile
 *   column against a Quarry Charge), so the smash takes them all as one build
 *   that makes nothing.
 *
 * A recipe of one kind of block and nothing else (a Strut: three Ferrovein in a column) is in every wall and pillar of
 * that block, and nothing tells a wall from Struts side by side. So more of its own block touching it is never a build
 * of it gone wrong; beside a recipe with a pattern of its own it still counts, once.
 *
 * A build the player made a blueprint of, or holds one of, is never a near
 * miss, however close to a recipe it is.
 *
 * The verdict is the build's, the same from every one of its blocks (owner,
 * 2026-11-28). A natural formation alone never warns, and
 * striking natural ground warns only when that block is one of the recipe's.
 * It is worked out only when the aim rests on a new block (smashPreview.ts),
 * never per frame.
 *
 * The words (the preview's tail and the line after the smash) live here too,
 * so the preview and the smash never say different things. The owner's
 * wording rule: "not touching any other block", "isolated" or "with a gap all
 * round"; never the words for upright posture.
 */

import { FLARE_RECIPE, flareOf } from '../flare/flareRecipe'
import { fitsIsolated, type Cell, type Gathered } from './arrangement'
import { cellAt, cellIndex, type Arrangement } from './format'
import { CINDERROCK, GLOWCORE, sameArrangement } from './recipes'
import { CARD_BUILDS, WELL_BUILD_ID, gameBuilds, isKnownBuild, toldRecipes, wellItemBuilds, type GameBuild, type KnownBuild } from './knownBuilds'
import { isWellCore } from '../gravityWell/wellCore'
import { findRecipe, findSeveral, recipeSet, type RecipeSet } from './recipeSearch'
import { KINDS, blockName, isMade } from '../terrain/blocks'
import { PRIZED } from '../terrain/assay'

export { posesOf } from './recipeSearch'

type Read = (x: number, y: number, z: number) => number

/** Which game recipe: its id in the game's list, or its name there where it has none. */
export type RecipeId = string

/** A game recipe built but not compiling, and why. */
export interface NearMiss {
  recipe: RecipeId
  /** What the recipe is called in a sentence: "the Compiler". */
  name: string
  /** Rotated or mirrored into another arrangement. */
  turned: boolean
  /** What touches it: natural ground, another block, or nothing. */
  touching: 'ground' | 'block' | null
  /** Blocks of the wrong kind in the recipe's shape: what is there, and what goes there. Empty when every block is right. */
  wrong: Array<{ is: number; should: number }>
  /** Cells of the recipe's shape left empty. */
  missing: number
  /** Several recipes, each whole, touching each other: which, and how many of each. `recipe` and `name` are the first's. */
  several?: Array<{ recipe: RecipeId; one: string; copies: number }>
}

/** "The Aurora" as it reads inside a sentence, "the Aurora"; "Missile Battery", "a Missile Battery". */
const inSentence = (name: string): string => (name.startsWith('The ') ? `the ${name.slice(4)}` : article(name))

/** The beacon flare's guide: its centre (the unknown block) takes any block here, in this hint only (fitsGuide). */
const FLARE: GameBuild = { id: 'flare', name: 'The Beacon Flare', makes: 'a Beacon Flare', one: 'Beacon Flare', arrangement: FLARE_RECIPE }

let searched: { builds: ReadonlyArray<GameBuild>; set: RecipeSet } | null = null
/** The recipes this player may be told about (knownBuilds.ts toldRecipes), ready to search: made again only when they change. */
function searchFor(known: ReadonlyArray<KnownBuild>): { builds: ReadonlyArray<GameBuild>; set: RecipeSet } {
  const builds = [...toldRecipes(known), FLARE]
  if (searched?.builds.length !== builds.length || builds.some((b, i) => b.arrangement !== searched!.builds[i].arrangement)) {
    searched = { builds, set: recipeSet(builds.map((b) => b.arrangement)) }
  }
  return searched!
}

/** What a recipe makes, in a sentence: "Won't make Quarry Charges". One with no id goes by its name. */
function makes(id: RecipeId): string {
  const b = [...gameBuilds(), ...CARD_BUILDS, ...wellItemBuilds(), FLARE].find((r) => (r.id ?? r.name) === id)
  return b?.makes ?? inSentence(b?.name ?? id)
}
/** What a near miss would have made: "Missiles", or for several different recipes "Missiles or Quarry Charges". */
const wouldMake = (m: NearMiss, one: (id: RecipeId) => string = makes): string => list((m.several ?? [m]).map((p) => one(p.recipe)), 'or')
/** The label a near miss's line starts with after the smash: "No Compiler: touching the ground." */
const noPrize = (m: NearMiss): string => `No ${wouldMake(m, (id) => makes(id).replace(/^(the|an?) /, ''))}`

/** The game recipe an arrangement is, exactly (its own blocks, the right way round), or null. */
export function recipeOf(a: Arrangement | null): RecipeId | null {
  if (!a) return null
  for (const b of gameBuilds()) if (sameArrangement(a, b.arrangement)) return b.id ?? b.name
  return flareOf(a) !== null ? 'flare' : null
}

/**
 * Whether a game recipe is built at `hit` but will not make what it makes; null when no recipe is there, or when it is
 * there and makes it. The same answer from every block of the build (owner, 2026-11-28: "it shouldn't matter which
 * block you're pointing at"). Blocks are compared, never a key made.
 *
 * Natural ground counts as a block of the build like any other: a natural Umberslate where the recipe wants one is
 * that Umberslate (the owner's Quarry Charge, 2026-11-28, kept a natural Umberslate as its base).
 *
 * `known` are the builds the player's own and held blueprints show (store/knownBuildsNow.ts): one of them is never a
 * recipe built wrong, whichever hand strikes it and whatever it rests on. They decide too which secret recipes are
 * looked for (toldRecipes).
 */
export function nearMiss(read: Read, hit: Cell, natural?: (x: number, y: number, z: number) => boolean, known: ReadonlyArray<KnownBuild> = []): NearMiss | null {
  const { builds, set } = searchFor(known)
  // Exactly several come first: nothing in them is wrong but the touch.
  const several = findSeveral(read, hit, natural, set)
  const fit = several ? { recipe: several.parts[0].recipe, build: several.build, turned: false, touching: several.ground ? 'ground' as const : 'block' as const, wrong: [], missing: 0 } : findRecipe(read, hit, natural, set)
  if (!fit || fit === 'right') return null
  const b = builds[fit.recipe]
  // Theirs, whole, or the placed blocks alone when some of it is natural ground. A card of the recipe itself is no other build.
  const theirs = known.filter((k) => !sameArrangement(k.arrangement, b.arrangement))
  if (theirs.length && (isKnownBuild(fit.build, theirs) || (fit.build.some((c) => c.natural) && isKnownBuild(fit.build.filter((c) => !c.natural), theirs)))) return null
  const idOf = (g: GameBuild): RecipeId => g.id ?? g.name
  return { recipe: idOf(b), name: inSentence(b.name), turned: fit.turned, touching: fit.touching, wrong: fit.wrong, missing: fit.missing, ...(several ? { several: several.parts.map((p) => ({ recipe: idOf(builds[p.recipe]), one: builds[p.recipe].one, copies: p.copies })) } : {}) }
}

/** An arrangement alone in the open against every game recipe: null when it is one exactly, or near none. */
export function arrangementMiss(a: Arrangement): NearMiss | null {
  const [sx, sy, sz] = a.size
  const read: Read = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz ? 0 : a.cells[cellIndex(a.size, x, y, z)])
  const first = a.cells.findIndex((id) => id !== 0)
  return first < 0 ? null : nearMiss(read, cellAt(a.size, first))
}

/** A world's natural-ground test for nearMiss, when it has one (TerrainWorld naturalCs); a stand-in world without it gives none. */
export function naturalOf(world: { naturalCs?: (x: number, y: number, z: number) => boolean }): ((x: number, y: number, z: number) => boolean) | undefined {
  const f = world.naturalCs
  return f ? (x, y, z) => f.call(world, x, y, z) : undefined
}

/**
 * Whether a bare-handed smash at `hit` meets an isolated construction too big for a bare hand, from the bare gather
 * `g`: isolated with no arrangement is too big already (it fits the bare window of 5, so the Compiler's 16 too); not
 * isolated, it may be a longer build the bare window cut off, so the Compiler's reach is asked (arrangement.ts
 * fitsIsolated), stopping as soon as the group passes 16 on an axis or touches past the window. Never asked with the
 * Compiler in hand, nor when the bare gather made an arrangement.
 */
export function tooBigBare(read: Read, hit: Cell, bare: boolean, g: Pick<Gathered, 'isolated' | 'arrangement'>, reads?: { count: number }): boolean {
  if (!bare || g.arrangement) return false
  if (g.isolated) return true
  return fitsIsolated(read, hit, undefined, reads)
}

/** The one cause the preview names, most important first. */
export type MissCause = 'missing' | 'wrong' | 'turned' | 'ground' | 'block' | 'big'

export function missCause(m: NearMiss): MissCause {
  return m.missing ? 'missing' : m.wrong.length ? 'wrong' : m.turned ? 'turned' : m.touching === 'ground' ? 'ground' : 'block'
}

/** The words of each cause (missLabel says a near miss's label; 'big' follows BREAKS and the count). */
export const CAUSE_WORDS: Readonly<Record<MissCause, string>> = {
  missing: 'MISSING A BLOCK',
  wrong: 'WRONG BLOCK',
  turned: 'TURNED',
  ground: 'NOT AIR GAPPED',
  block: 'NOT AIR GAPPED',
  big: 'TOO BIG FOR THE HAMMER',
}

/** A near miss's label by the cross, in the warning red: "WRONG BLOCK", "2 WRONG BLOCKS", "MISSING A BLOCK". */
export function missLabel(m: NearMiss): string {
  const c = missCause(m)
  if (c === 'missing' && m.missing > 1) return `MISSING ${m.missing} BLOCKS`
  if (c === 'wrong' && m.wrong.length > 1) return `${m.wrong.length} WRONG BLOCKS`
  return CAUSE_WORDS[c]
}


/** The line after a Hammer smash of a build too big for it (the Hammer reaches what a bare hand did: lib/blueprint/smash.ts). */
export const TOO_BIG_LINE = 'Too big for the Hammer: 3x3x3 at most. The Compiler takes 16x16x16.'

/** The most sorts of wrong block named one by one. */
const WRONG_LISTED = 3

/** What is wrong with a near miss's shape, as plain labels: "a Rustband where an Umberslate goes", "turned the wrong way". */
function reasons(m: NearMiss): string {
  const why: string[] = []
  // The same wrong block in the same kind's places, said once: "two Rustbands where Umberslates go".
  const same = new Map<string, { is: number; should: number; n: number }>()
  for (const w of m.wrong) { const k = `${w.is}>${w.should}`; const e = same.get(k); if (e) e.n++; else same.set(k, { ...w, n: 1 }) }
  // A big build can have many: past three sorts, how many says it better than a list.
  if (same.size > WRONG_LISTED) why.push(`${countWord(m.wrong.length)} wrong blocks`)
  else for (const w of same.values()) {
    // A Well's middle takes any Well Core (lib/gravityWell/wellItem.ts): "where a Well Core goes", not one size.
    const goes = m.recipe === WELL_BUILD_ID && isWellCore(w.should) ? 'Well Core' : blockName(w.should)
    why.push(w.n === 1
      ? `${article(blockName(w.is))} where ${article(goes)} goes`
      : `${countWord(w.n)} ${plural(blockName(w.is))} where ${plural(goes)} go`)
  }
  if (m.missing) why.push(m.missing === 1 ? 'a block missing' : `${countWord(m.missing)} blocks missing`)
  if (m.turned) why.push('turned the wrong way')
  return list(why)
}

/** What it touches, in the owner's words: " Not air gapped: touching the ground."; empty when it is air gapped. */
function touchOfMiss(m: NearMiss): string {
  if (m.several) {
    const builds = m.several.map((p) => (p.copies === 1 ? `${article(p.one)} build` : `${countWord(p.copies)} ${p.one} builds`))
    return ` Not air gapped: ${list(builds)} touching each other${m.touching === 'ground' ? ' and the ground' : ''}.`
  }
  return m.touching ? ` Not air gapped: touching ${m.touching === 'ground' ? 'the ground' : 'another block'}.` : ''
}

/** "Label: what is wrong.", or "Label." when only the touch is wrong, then the touch. */
function missWords(label: string, m: NearMiss): string {
  const shape = reasons(m)
  return `${label}${shape ? `: ${shape}` : ''}.${touchOfMiss(m)}`
}

/** The line after the smash: "No Compiler. Not air gapped: touching the ground." */
export function nearMissLine(m: NearMiss): string {
  return missWords(noPrize(m), m)
}

/** "two", "three", or the number. */
function countWord(n: number): string {
  return ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][n] ?? String(n)
}

/** "Rustbands", "Canopy glasses". */
function plural(name: string): string {
  return /(s|x|ch|sh)$/i.test(name) ? `${name}es` : `${name}s`
}

/** "a Rustband", "an Umberslate". */
function article(name: string): string {
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`
}

/** Recipe materials too rare to lose without asking: the rare band, Glowcore and Cinderrock, and anything crafted. */
export const RARE_MATERIALS: ReadonlySet<number> = new Set([...PRIZED, GLOWCORE, CINDERROCK, ...KINDS.map((k) => k.id).filter(isMade)])

/**
 * The rare recipe materials among the blocks a smash would delete, by name, once each: only blocks someone placed
 * (owner's ruling, 2026-11-28: digging natural ore never asks). `natural` tells natural ground; without it every block
 * counts as placed.
 */
export function rareLost(blocks: Iterable<{ at: readonly [number, number, number]; id: number }>, natural?: (x: number, y: number, z: number) => boolean): string[] {
  const out: string[] = []
  for (const b of blocks) {
    if (!RARE_MATERIALS.has(b.id) || natural?.(b.at[0], b.at[1], b.at[2])) continue
    const n = blockName(b.id)
    if (!out.includes(n)) out.push(n)
  }
  return out
}

/** "A", "A and B", "A, B and C"; with another `last` word, "A, B or C". */
function list(words: readonly string[], last = 'and'): string {
  return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words[words.length - 1]}`
}

/**
 * The confirm's question, when a smash that will not compile would destroy placed rare materials, or is a game recipe
 * built wrong: "Won't compile. Breaks 5 blocks, including placed Glowcore.", or for a near miss "Won't compile. Not
 * air gapped: touching the ground. Breaks 5 blocks, including placed Glowcore." The confirm's title asks "Smash
 * anyway?". An isolated turned recipe compiles, in either hand, as another shape, so it
 * "won't make" the recipe's prize rather than "won't compile" (`compiled`).
 */
export function confirmWords(count: number, rare: readonly string[], miss: NearMiss | null, compiled = false, tooBig = false): string {
  const blocks = `${count} block${count === 1 ? '' : 's'}`
  const incl = rare.length ? `, including placed ${list(rare)}` : ''
  if (!miss) return `Won't compile${tooBig ? ': too big for the Hammer, 3x3x3 at most' : ''}. Breaks ${blocks}${incl}.`
  const outcome = compiled ? `Won't make ${wouldMake(miss)}` : "Won't compile"
  return `${missWords(outcome, miss)} Breaks ${blocks}${incl}.`
}
