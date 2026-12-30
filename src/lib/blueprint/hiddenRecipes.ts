/**
 * hiddenRecipes.ts - game recipes this app can recognise but does not know.
 *
 * This repo is public, so a recipe written here is a recipe everyone has. One that must be found is held as its lookup
 * alone: the hash a smash makes anyway of what was built (DECK-0010 §3.4, 500,000 slow rounds). The lookup says whether
 * a build is right and never what it is. The recipe is on the blueprint's card, sealed in a place in cyberspace.
 *
 * So the prize comes from this list as any game recipe's does (DECK-0010 §6.1): from the app's own copy, never from a
 * record, and whether or not the builder holds the card.
 *
 * ADDING ONE. The lookup comes from the blocks alone, so it is made and released here before the blueprint is sealed.
 * Then seal it in the BLUEPRINT tool, lock STANDARD (a place's lock makes another lookup, which no smash asks this list
 * for), and hide the card. A listed recipe's record is never sent by itself, even LIVE, by anything
 * (lib/relay.ts); one sealed LIVE before it is listed has already gone, and nothing takes it back. Never write the recipe, or a test
 * that builds it, in this repo: its history is public too. Where one cell takes any of several blocks (a light's
 * colour) each choice is a lookup of its own, so `prizes` holds one line for each.
 *
 * WHAT IT DOES NOT HIDE. The name and the prize are here to read, and guesses can be tested offline against the lookup.
 * A recipe needs far more ways it could have been built than anyone can try: see ideation/MATERIALS-SPEC-DRAFT.md.
 */

import type { Prize } from './format'
import { materialsOn } from '../materials/released'
import { shipOpen } from '../ships/released'

export interface HiddenRecipe {
  /** What the smash preview and the prize call it, whatever the found card's title says. */
  title: string
  /** What each lookup yields. */
  prizes: Readonly<Record<string, Prize>>
}

/** The Skiff (lib/ships/shipDef.ts): the one ship that is found, once it is out (lib/ships/released.ts). */
const LISTED: readonly HiddenRecipe[] = [
  { title: 'The Skiff', prizes: { '06b068d717d87fb5185396abe77ea387c12c74641f1af7eb3aad045cd9f23293': { type: 'tool', tool: 'ship', ship: 'skiff' } } },
]

let recipes: readonly HiddenRecipe[] = LISTED

/** A ship that is not out yet (lib/ships/released.ts): its recipe is any unknown build. */
const closed = (p: Prize): boolean => p.type === 'tool' && p.tool === 'ship' && !shipOpen(p.ship)

/**
 * The hidden recipe a lookup is, and its prize; null for every other build, for all of them until the materials they are
 * built of are on, and for a ship's until that ship is out.
 */
export function hiddenRecipeOf(lookup: string): { title: string; prize: Prize } | null {
  if (!materialsOn()) return null
  for (const r of recipes) if (Object.hasOwn(r.prizes, lookup)) return closed(r.prizes[lookup]) ? null : { title: r.title, prize: r.prizes[lookup] }
  return null
}

/**
 * What a listed lookup yields, whatever is on or out (for sorting a found card: BLUEPRINTS' VEHICLES), or null for one
 * not listed. Never says what the recipe is: only what a holder of its card already knows it makes.
 */
export function hiddenPrizeOf(lookup: string | undefined): Prize | null {
  if (!lookup) return null
  for (const r of recipes) if (Object.hasOwn(r.prizes, lookup)) return r.prizes[lookup]
  return null
}

/** Whether a lookup is listed at all, the materials on or off: a listed recipe's record is never sent (lib/relay.ts, where every send passes). */
export const isHiddenLookup = (lookup: string): boolean => recipes.some((r) => Object.hasOwn(r.prizes, lookup))

/** For tests: other recipes in the list's place; none given, the list again. */
export function setHiddenRecipesForTest(list: readonly HiddenRecipe[] = LISTED): void { recipes = list }
