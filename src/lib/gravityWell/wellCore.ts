/**
 * wellCore.ts - the Well Cores (owner's design, 2026-12-31, step 1 of the gravity well blueprint:
 * onosendai/well-blueprint-2026-12-31/DESIGN.md): "combine a power-of-two number of singularity cores to create a well
 * core <x>, where <x> is the size of the well. 1 core, 2 cores stacked vertically, 4 cores in a flat quad pattern, 8
 * cores in a cube pattern, etc etc. keep them rotationally invariant. all of these yield a single-block-sized item that
 * is a "Well Core <x>". So each well core size is a different item stack."
 *
 * Each Well Core is a made block (DECK-0009's made range, ids 72 to 77), so it stacks, syncs and is placed as every
 * material is, and a recipe can ask for one in a cell (the Cyber Hornet's heart is a Well Core 2: owner, 2026-12-31).
 * In the world and in the hand it is a sculpted piece, a black heart in a ring and a crown of violet points that grows
 * with x (lib/materials/craft/build.ts wellCore), never a cube.
 *
 * Its recipe is a box of Singularity cores and nothing else, so turned any way it is still a box of the same three
 * sides in another order: any box whose sides are the pattern's, in any order, is that Well Core's recipe (wellCoreOf).
 * 16 is two cubes end to end and 32 a slab of four (the coordinator's proposal for the owner's "etc").
 *
 * Off until WELL_CORE_RELEASED: until then only a preview's `?ship=1` (lib/ships/shipGrant.ts) smashes them or shows
 * their blueprints. The block kinds themselves are always known, so one made on a preview is never an unknown block.
 */

import { arrangementFrom } from '../blueprint/arrangement'
import type { Arrangement } from '../blueprint/format'
import { shipGranted } from '../ships/shipGrant'
import { CORE_BLOCK, radiusOf } from './wellRules'

/** The Well Cores: off for everyone until the owner turns them on. */
export const WELL_CORE_RELEASED: boolean = false
/** Whether the Well Cores' recipes and blueprints work on this page: released, or a preview's grant. */
export const wellCoresOpen = (): boolean => WELL_CORE_RELEASED || shipGranted()

export const WELL_CORE_1 = 72
export const WELL_CORE_2 = 73
export const WELL_CORE_4 = 74
export const WELL_CORE_8 = 75
export const WELL_CORE_16 = 76
export const WELL_CORE_32 = 77

export interface WellCoreDef {
  /** The size of the well it makes: its Singularity cores. */
  x: number
  /** Its block id. */
  id: number
  /** What it is called. */
  name: string
  /** Its blueprint's card id. */
  cardId: string
  /** The box of cores it is made of, one way round (x, y, z, +Y up); any order of these sides is the same recipe. */
  box: readonly [number, number, number]
  /** Its look (items.png): violet points round the heart, rings about it. */
  points: number
  rings: number
  /** Its blueprint's key and lookup, of `box` one way round (PBKDF2, checked by test against the real derivation). */
  keyHex: string
  lookup: string
}

export const WELL_CORES: readonly WellCoreDef[] = [
  { x: 1, id: WELL_CORE_1, name: 'Well Core 1', cardId: 'game:well-core-1', box: [1, 1, 1], points: 2, rings: 1,
    keyHex: '203a9b71f49b4078311208a7a0cbb0c0d92e22a970bbb918b1074d148d47ab43', lookup: '9daae3ec708c33b6fcce70908d303e795bcf0ae4f6c2eb48a7514c480c183876' },
  { x: 2, id: WELL_CORE_2, name: 'Well Core 2', cardId: 'game:well-core-2', box: [1, 2, 1], points: 4, rings: 1,
    keyHex: '8bd225cea0b23d642b95989264ab81aa30e20fa50e6a9332727bf59043209f9c', lookup: '0fa8ce36c1efb7c325ce2d9e0f7700f31d43cc7f1dcb67cd3678cd793d75f02c' },
  { x: 4, id: WELL_CORE_4, name: 'Well Core 4', cardId: 'game:well-core-4', box: [2, 1, 2], points: 6, rings: 1,
    keyHex: 'e6ec778351d0d4fed5cd552174c64304fd8e31b4e595e7b087c49ec6f8466d53', lookup: '7aea48a59ba044871f919df327c4193d867bec752063e9f12340c47555f9e16a' },
  { x: 8, id: WELL_CORE_8, name: 'Well Core 8', cardId: 'game:well-core-8', box: [2, 2, 2], points: 8, rings: 2,
    keyHex: '890ee4ea35c536749ddc779996ea93c64346500fa9a5c5f91bff4e679c143422', lookup: 'f9559946b43be9dc535253639f853ee55abe5a14a0d9bb77b202b9401353d951' },
  { x: 16, id: WELL_CORE_16, name: 'Well Core 16', cardId: 'game:well-core-16', box: [2, 2, 4], points: 10, rings: 2,
    keyHex: 'd6459b92cd44f1c471130755a7f4719d78dd17dadb855bf0d46028a4e32e9fa8', lookup: '9ef4fa501a34683896279af3b8ed0a106778cdc98474f4a671e7d5b2b1bc2dc2' },
  { x: 32, id: WELL_CORE_32, name: 'Well Core 32', cardId: 'game:well-core-32', box: [4, 2, 4], points: 12, rings: 2,
    keyHex: '7d1dab42e40b22fdf2c48ed6653d6d4661f5b31d7cf18127bd8878281651f5dc', lookup: '0a732f39680b90392b68578848e179f457b0d8a2b304a346d127e7f6dbb2550b' },
]

/** Whether a block is a Well Core. */
export const isWellCore = (id: number): boolean => id >= WELL_CORE_1 && id <= WELL_CORE_32
/** The Well Core of a block id, or null. */
export const wellCoreById = (id: number): WellCoreDef | null => WELL_CORES.find((w) => w.id === id) ?? null
/** The Well Core whose blueprint is `cardId`, or null. */
export const wellCoreByCard = (cardId: string | undefined): WellCoreDef | null => WELL_CORES.find((w) => w.cardId === cardId) ?? null

/** A box of Singularity cores, `size` along x, y and z. */
export function coreBox(size: readonly [number, number, number]): Arrangement {
  const blocks: Array<{ at: [number, number, number]; id: number }> = []
  for (let y = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) for (let x = 0; x < size[0]; x++) blocks.push({ at: [x, y, z], id: CORE_BLOCK })
  return arrangementFrom(blocks)!
}

/** Each Well Core's recipe one way round, as its blueprint shows it. */
export const WELL_CORE_RECIPES: ReadonlyMap<number, Arrangement> = new Map(WELL_CORES.map((w) => [w.x, coreBox(w.box)]))

const sorted = (s: readonly number[]): string => [...s].sort((a, b) => a - b).join('x')

/**
 * The Well Core an arrangement compiles into, or null: a box of Singularity cores, every cell filled, whose sides are a
 * Well Core's in any order (any way it is turned). Anything else in it, or a cell left empty, is no Well Core.
 */
export function wellCoreOf(a: Arrangement | null): WellCoreDef | null {
  if (!a || a.cells.length === 0) return null
  for (const c of a.cells) if (c !== CORE_BLOCK) return null
  const s = sorted(a.size)
  return WELL_CORES.find((w) => sorted(w.box) === s) ?? null
}

/** Every way round a Well Core's box stands: the distinct orders of its sides. */
export function wellCoreTurns(w: WellCoreDef): Array<readonly [number, number, number]> {
  const [a, b, c] = w.box, all: Array<[number, number, number]> = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]
  const seen = new Set<string>()
  return all.filter((s) => { const k = s.join('x'); if (seen.has(k)) return false; seen.add(k); return true })
}

/** What a Well Core is, on its card. */
export const wellCoreAbout = (w: WellCoreDef): string =>
  `The heart of a gravity well that pulls from ${radiusOf(w.x)} gibsons away, made of ${w.x} Singularity core${w.x === 1 ? '' : 's'}. Bigger vehicles are built round one.`
