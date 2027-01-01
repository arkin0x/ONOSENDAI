/**
 * smashWarning.test.ts - "Ask before a wasted smash" covers every game recipe. Until 2026-12-21 the near miss knew three
 * (the Compiler, the Quarry Charge, the Beacon Flare), so a Swarm Pod, an Aurora, a Missile or a Missile Battery that
 * was turned, mirrored or a block wrong said UNKNOWN RESULT, asked nothing, and its blocks were spent for nothing.
 *
 * Every case runs over the game's own list (knownBuilds.ts gameBuilds) and every gift, so a recipe added later is
 * tested here without a line changed, and the last block fails when a recipe is written that the list does not hold.
 * smashWarningMaterials.test.ts runs all of it again with the materials on, so their recipes are among them.
 */

import 'fake-indexeddb/auto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import type { BlueprintCard } from '../blueprintDb'
import { gameGifts } from '../gameBlueprint'
import { CARD_BUILDS, GAME_BUILDS, gameBuilds, heldBuildsOf, knownName, toldRecipes, type KnownBuild } from '../knownBuilds'
import { arrangementFrom, connected } from '../arrangement'
import { cellAt, recordTemplate, sheetShape, type Arrangement } from '../format'
import { nearMiss, nearMissLine } from '../nearMiss'
import { faultsMax } from '../recipeSearch'
import { previewCause, smashPreview } from '../smashPreview'
import { smashAsk } from '../smashConfirm'
import { GRIDSTONE, MISSILE_RECIPE, SWARM_POD_RECIPE, sameArrangement } from '../recipes'
import { FLARE_RECIPE, flareRecipeOf } from '../../flare/flareRecipe'
import { AURORA_RECIPE } from '../../aurora/auroraRecipe'
import { HORNET_BUILD } from '../../ships/hornetRecipe'
import { WELL_GUIDE } from '../../gravityWell/wellItem'
import * as keyClient from '../keyClient'

type B = readonly [number, number, number, number]
type Read = (x: number, y: number, z: number) => number

/** The names that are said of many, and one of them; every other name is its own word for one. */
const ONE_OF: Readonly<Record<string, string>> = { Missiles: 'Missile' }
const oneOf = (name: string): string => { const n = name.replace(/^The /, ''); return ONE_OF[n] ?? n }

/** Every game recipe: the list the preview names builds from, and one flare standing for the flares. */
const RECIPES: ReadonlyArray<{ name: string; one: string; recipe: Arrangement }> = [
  ...gameBuilds().map((b) => ({ name: b.name, one: oneOf(b.name), recipe: b.arrangement })),
  { name: 'The Beacon Flare', one: 'Beacon Flare', recipe: flareRecipeOf(40) },
]
/** Whether a recipe is one kind of block and nothing else (a Strut: three Ferrovein), so any wall of that block has it all over. */
const plain = (a: Arrangement): boolean => new Set(a.cells.filter((id) => id !== 0)).size === 1

/** A block no game recipe uses anywhere, so putting it in is always wrong. */
const ODD = 60

const blocksOf = (a: Arrangement): B[] => [...a.cells].flatMap((id, i) => (id ? [[...cellAt(a.size, i), id] as unknown as B] : []))
const arr = (b: ReadonlyArray<B>): Arrangement => arrangementFrom(b.map(([x, y, z, id]) => ({ at: [x, y, z], id })))!
/** Placed blocks in the open, or with natural ground round them (`floor`: its top layer at y = -1). */
function world(b: ReadonlyArray<B>, ground: (x: number, y: number, z: number) => number = () => 0): { read: Read; natural: (x: number, y: number, z: number) => boolean } {
  const m = new Map(b.map(([x, y, z, id]) => [`${x},${y},${z}`, id]))
  return { read: (x, y, z) => m.get(`${x},${y},${z}`) ?? ground(x, y, z), natural: (x, y, z) => !m.has(`${x},${y},${z}`) && ground(x, y, z) !== 0 }
}
const floor: Read = (_x, y) => (y < 0 ? GRIDSTONE : 0)

/**
 * The time limit of the two tests that run hundreds of searches each (one for every block of the biggest builds, in
 * several worlds). Each search is a few milliseconds, but together they were near the usual 5 s on a busy machine
 * before the Sailfin had wings (4.6 s and 5.7 s measured), and a little over it since.
 */
const LONG = 30_000

const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] as const
/** The 48 turns and mirrors of a build, each boxed from its low corner. */
function turns(b: ReadonlyArray<B>): B[][] {
  const out: B[][] = []
  for (const p of PERMS) for (let f = 0; f < 8; f++) {
    out.push(blocksOf(arr(b.map(([x, y, z, id]) => {
      const v = [x, y, z]
      return [f & 1 ? -v[p[0]] : v[p[0]], f & 2 ? -v[p[1]] : v[p[1]], f & 4 ? -v[p[2]] : v[p[2]], id] as const
    }))))
  }
  return out
}
/** What the preview, the question and the line after say, from one block, with the Compiler in hand. */
function said(w: ReturnType<typeof world>, hit: B, known: ReadonlyArray<KnownBuild> = [], bare = false): { label: string; asks: string | null; line: string | null } {
  const at = [hit[0], hit[1], hit[2]] as const
  const miss = nearMiss(w.read, at, w.natural, known)
  return { label: smashPreview(w.read, at, bare, w.natural, known)!.label, asks: smashAsk(w.read, at, bare, w.natural, known)?.words ?? null, line: miss ? nearMissLine(miss) : null }
}

let seed = 0x1234567
const rnd = (n: number): number => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; return seed % n }

describe.each(RECIPES)('$name, built wrong, always asks first', ({ name, recipe }) => {
  const right = blocksOf(recipe)

  it('built right: named, and nothing asked, from every block', () => {
    const w = world(right)
    for (const b of right) expect(said(w, b)).toEqual({ label: `COMPILES: ${name}`, asks: null, line: null })
    // Bare-handed it may be too big, but it is never called built wrong.
    for (const b of right) expect(smashPreview(w.read, [b[0], b[1], b[2]], true, w.natural)!.miss).toBeNull()
  })

  it('turned or mirrored any way that is not the recipe: TURNED', () => {
    for (const t of turns(right)) {
      const same = sameArrangement(arr(t), recipe)
      const w = world(t)
      for (const b of [t[0], t[t.length >> 1], t[t.length - 1]]) {
        const s = said(w, b)
        if (same) { expect(s.asks).toBeNull(); continue }
        expect(s.label).toBe('TURNED')
        expect(s.asks).toMatch(/^Won't make .*: turned the wrong way\. Breaks \d+ blocks/)
        expect(s.line).toMatch(/^No .*: turned the wrong way\.$/)
      }
    }
  })

  // A recipe of three or fewer is only ever caught whole: two blocks alone are anybody's.
  it.skipIf(!faultsMax(right.length))('any one block wrong: WRONG BLOCK', () => {
    right.forEach((_, i) => {
      // The flare's centre takes any block.
      if (name === 'The Beacon Flare' && right[i][0] === 1 && right[i][1] === 0 && right[i][2] === 1) return
      const b = right.map((c, j) => (j === i ? [c[0], c[1], c[2], ODD] as const : c))
      const s = said(world(b), b[(i + 1) % b.length])
      expect(s.label, `${i}`).toBe('WRONG BLOCK')
      expect(s.asks).toMatch(/^Won't make .* goes\. Breaks/)
    })
  })

  it.skipIf(!faultsMax(right.length))('any one block missing: MISSING A BLOCK, unless the gap leaves a small build in pieces', () => {
    right.forEach((_, i) => {
      const b = right.filter((_c, j) => j !== i)
      if (b.length < 10 && !connected(arr(b))) return
      // A gap that leaves another recipe is that recipe: a Cyber Hornet's color slot emptied is the yellow one.
      if (knownName(arr(b)) !== null) return
      const w = world(b)
      for (const h of [b[0], b[b.length - 1]]) {
        const s = said(w, h)
        expect(s.label, `${i}`).toBe('MISSING A BLOCK')
        expect(s.asks, `${i}`).toMatch(/: a block missing\. Breaks/)
      }
    })
  })

  // A recipe of one block (Well Core 1: one Singularity core) is anybody's block on the ground: nothing to say it is near.
  it.skipIf(right.length === 1)('right, but on the ground or against a placed block: NOT AIR GAPPED', () => {
    const w = world(right, floor)
    for (const b of right) {
      const s = said(w, b)
      expect(s.label).toBe('NOT AIR GAPPED')
      expect(s.asks).toMatch(/^Won't compile\. Not air gapped: touching the ground\./)
    }
    // The ground beside it is no part of it.
    expect(nearMiss(w.read, [right[0][0], -1, right[0][2]], w.natural)).toBeNull()
    const top = right.reduce((a, b) => (b[1] > a[1] ? b : a))
    const stray: B = [top[0], top[1] + 1, top[2], ODD]
    const p = world([...right, stray])
    for (const b of [...right, stray]) expect(said(p, b).label).toBe('NOT AIR GAPPED')
    expect(said(p, stray).line).toMatch(/Not air gapped: touching another block\.$/)
  }, LONG)

  it('other builds of its size stay silent: its own blocks shuffled in its own box, random ones, and a plain box', () => {
    const box = recipe.size[0] * recipe.size[1] * recipe.size[2]
    const ids = right.map((b) => b[3])
    for (let k = 0; k < 40; k++) {
      // Its own blocks thrown anywhere in its box grown by one, kept where they make one build unlike the recipe.
      const cells = new Map<number, B>()
      const s = [recipe.size[0] + 1, recipe.size[1] + 1, recipe.size[2] + 1] as const
      let id = 0
      while (cells.size < right.length) { const i = rnd(s[0] * s[1] * s[2]); if (!cells.has(i)) cells.set(i, [...cellAt(s, i), ids[id++]] as unknown as B) }
      const shuffled = [...cells.values()]
      // A few blocks can fall into the recipe by chance: four of a missile's kinds in a column is a missile turned over.
      if (right.length < 8) continue
      // The Well Cores are all boxes of one block: a heap of Singularity cores is near one or another of them.
      if (name.startsWith('Well Core')) continue
      expect(nearMiss(world(shuffled).read, [shuffled[0][0], shuffled[0][1], shuffled[0][2]])).toBeNull()
      const random = shuffled.map((b) => [b[0], b[1], b[2], 1 + rnd(14)] as const)
      expect(nearMiss(world(random).read, [random[0][0], random[0][1], random[0][2]])).toBeNull()
    }
    // The recipe's own shape, all of one of its blocks: a player's plain build.
    for (const id of new Set(ids)) {
      const same = right.map((b) => [b[0], b[1], b[2], id] as const)
      expect(nearMiss(world(same).read, [same[0][0], same[0][1], same[0][2]])).toBeNull()
    }
    expect(box).toBeGreaterThan(0)
  })
})

/** `n` of a recipe side by side along `axis`, each one's box against the next. */
const inARow = (a: Arrangement, n: number, axis = 0): B[] => Array.from({ length: n }, (_, k) => blocksOf(a).map(([x, y, z, id]) => {
  const c = [x, y, z]
  c[axis] += k * a.size[axis]
  return [c[0], c[1], c[2], id] as const
})).flat()

describe('several of one recipe built touching each other', () => {
  it.each(RECIPES.filter((r) => !plain(r.recipe)))('$name: two against each other, any way they touch, are said to be two, from every block', ({ one: short, recipe }) => {
    let seen = 0
    for (const axis of [0, 1, 2]) {
      const two = inARow(recipe, 2, axis)
      // Only where the two do touch: some recipes leave a gap at a side of their box.
      const n = two.length / 2
      if (!two.slice(0, n).some((p) => two.slice(n).some((q) => [0, 1, 2].every((a) => Math.abs(p[a] - q[a]) <= 1)))) continue
      seen++
      const w = world(two)
      for (const b of two) {
        const s = said(w, b)
        expect(s.label).toBe('NOT AIR GAPPED')
        expect(s.asks).toMatch(new RegExp(`^Won't (make .*|compile)\\. Not air gapped: two ${short} builds touching each other\\. Breaks \\d+ blocks`))
        expect(s.line).toMatch(new RegExp(`^No .*\\. Not air gapped: two ${short} builds touching each other\\.$`))
      }
    }
    expect(seen).toBeGreaterThan(0)
  }, LONG)

  it('the two missile columns: the whole question and the line after, in the air and on the ground', () => {
    const two = inARow(MISSILE_RECIPE, 2)
    expect(said(world(two), two[0])).toEqual({
      label: 'NOT AIR GAPPED',
      asks: "Won't make Missiles. Not air gapped: two Missile builds touching each other. Breaks 8 blocks, including placed Cinderrock.",
      line: 'No Missiles. Not air gapped: two Missile builds touching each other.',
    })
    for (const b of two) expect(said(world(two, floor), b).line).toBe('No Missiles. Not air gapped: two Missile builds touching each other and the ground.')
  })

  it('at a corner, a cell higher, and more than two', () => {
    const column = blocksOf(MISSILE_RECIPE)
    const at = (dx: number, dy: number, dz: number): B[] => column.map(([x, y, z, id]) => [x + dx, y + dy, z + dz, id] as const)
    for (const [b, n] of [[[...at(0, 0, 0), ...at(1, 0, 1)], 'two'], [[...at(0, 0, 0), ...at(1, 1, 0)], 'two'], [[...at(0, 0, 0), ...at(1, 0, 0), ...at(2, 0, 0)], 'three'], [inARow(MISSILE_RECIPE, 8), '8']] as const) {
      expect(said(world(b), b[0]).line).toBe(`No Missiles. Not air gapped: ${n} Missile builds touching each other.`)
    }
  })

  it('four in a square are the Missile Battery, and two of those are two batteries, not eight missiles', () => {
    const battery = GAME_BUILDS.find((b) => b.name === 'Missile Battery')!.arrangement
    expect(said(world(blocksOf(battery)), [0, 0, 0, 0])).toEqual({ label: 'COMPILES: Missile Battery', asks: null, line: null })
    expect(said(world(blocksOf(battery), floor), [0, 0, 0, 0]).line).toBe('No Missile Battery. Not air gapped: touching the ground.')
    expect(said(world(inARow(battery, 2)), [0, 0, 0, 0]).line).toBe('No Missile Battery. Not air gapped: two Missile Battery builds touching each other.')
  })

  it('with a gap between them each is its own build; a block more, or one wrong, is not exactly several', () => {
    const two = [...blocksOf(MISSILE_RECIPE), ...blocksOf(MISSILE_RECIPE).map(([x, y, z, id]) => [x + 2, y, z, id] as const)]
    expect(said(world(two), two[0])).toEqual({ label: 'COMPILES: Missiles', asks: null, line: null })
    const touching = inARow(MISSILE_RECIPE, 2)
    for (const b of [[...touching, [2, 0, 0, ODD] as const], touching.map((c, i) => (i === 5 ? [c[0], c[1], c[2], ODD] as const : c))]) expect(said(world(b), b[0]).line ?? '').not.toMatch(/builds touching/)
  })

  it('two different recipes, any two there are: both are named, from every block, in the air and on the ground', () => {
    const touch = (a: ReadonlyArray<B>, b: ReadonlyArray<B>): boolean => a.some((p) => b.some((q) => [0, 1, 2].every((i) => Math.abs(p[i] - q[i]) <= 1)))
    let seen = 0
    // The Cyber Hornet's colorways differ in one block, their hub: the yellow one and one colorway stand for the nine.
    const paired = RECIPES.filter((r) => !r.name.endsWith('Cyber Hornet') || r.name === 'The Cyber Hornet' || r.name === 'The Voidpearl Cyber Hornet')
    for (const [i, a] of paired.entries()) for (const b of paired.slice(i + 1)) {
      if (plain(a.recipe) && plain(b.recipe)) continue
      // Against each other on the first side where the two do touch, either one first.
      const pair = [0, 1, 2].flatMap((axis) => [[a, b], [b, a]].map(([p, q]) => {
        const first = blocksOf(p.recipe)
        return [first, blocksOf(q.recipe).map((c) => { const at = [...c]; at[axis] += p.recipe.size[axis]; return at as unknown as B })]
      })).find(([p, q]) => touch(p, q))
      if (!pair) continue
      seen++
      const both = pair.flat()
      // Some blocks all over the pair: there is one pair for every two recipes, more with each recipe added.
      const hits = both.filter((_, n) => n % Math.ceil(both.length / 6) === 0)
      const words = new RegExp(`Not air gapped: an? (${a.one} build and an? ${b.one}|${b.one} build and an? ${a.one}) build touching each other`)
      const air = hits.map((h) => said(world(both), h)), land = hits.map((h) => said(world(both, floor), h))
      for (const s of [...air, ...land]) {
        expect(s.label, `${a.name} and ${b.name}`).toBe('NOT AIR GAPPED')
        expect(s.asks).toMatch(words)
        expect(s.line).toMatch(words)
      }
      expect(new Set(air.map((s) => s.line)).size).toBe(1)
      expect(new Set(land.map((s) => s.line)).size).toBe(1)
      expect(land[0].line).toMatch(/touching each other and the ground\.$/)
    }
    expect(seen).toBeGreaterThan(paired.length)
  }, 180_000)

  it('a wall, a floor, a pillar or a corner of one block is never asked about, though a recipe of that block alone is all over it', () => {
    // Not the Well Cores: six boxes of Singularity cores, so a heap of cores is near one of them and is said to be (a 2 by 3
    // by 2 is "Won't make Well Core 16: four blocks missing"), and a placed core is rare, so breaking one is asked first.
    for (const { recipe } of RECIPES.filter((r) => plain(r.recipe) && !r.name.startsWith('Well Core'))) {
      const id = recipe.cells.find((c) => c !== 0)!, own = blocksOf(recipe)
      const box = (x: number, y: number, z: number): B[] => Array.from({ length: x * y * z }, (_, i) => [i % x, Math.floor(i / x) % y, Math.floor(i / (x * y)), id] as const)
      const built = [box(2, 3, 1), box(3, 3, 1), box(8, 3, 1), box(9, 3, 1), box(2, 3, 2), box(4, 2, 1), box(3, 1, 3), box(1, 4, 1), box(1, 5, 1), box(1, 6, 1), box(5, 1, 1), box(1, 3, 1).concat([[1, 0, 0, id]]), box(1, 3, 1).concat([[1, 0, 0, id], [2, 0, 0, id]]), inARow(recipe, 2, 1)]
      for (const b of built) {
        expect(b.length).toBeGreaterThan(own.length)
        for (const w of [world(b), world(b, floor)]) for (const h of b) for (const bare of [false, true]) {
          const s = said(w, h, [], bare)
          expect([s.asks, s.line], `${b.length} blocks`).toEqual([null, null])
          expect(s.label).not.toMatch(/AIR GAPPED|TURNED/)
        }
      }
    }
  }, LONG)

  it('a recipe of one block alone counts beside a build that has a pattern, once: two of it there are a wall', () => {
    for (const r of RECIPES.filter((q) => plain(q.recipe))) {
      const columns = (n: number): B[] => [...blocksOf(MISSILE_RECIPE), ...inARow(r.recipe, n).map(([x, y, z, id]) => [x + 1, y, z, id] as const)]
      for (const h of columns(1)) expect(said(world(columns(1)), h).line).toMatch(new RegExp(`(a ${r.one} build and a Missile|a Missile build and a ${r.one}) build touching each other\\.$`))
      for (const h of columns(2)) expect(said(world(columns(2)), h).line ?? '').not.toMatch(/builds? touching/)
    }
  })

  it("says one of each by its own word, whatever letter it ends in", () => {
    for (const b of gameBuilds()) expect(b.one, b.name).toBe(oneOf(b.name))
  })

  it('a missile column against a Quarry Charge: the whole question and the line after; and two columns with it', () => {
    const quarry = GAME_BUILDS.find((b) => b.name === 'The Quarry Charge')!.arrangement
    const charge = blocksOf(quarry)
    // A column beside the charge's lowest end, never in a cell of it.
    const beside = (dx: number): B[] => blocksOf(MISSILE_RECIPE).map(([x, y, z, id]) => [x + dx, y, z + charge[0][2], id] as const)
    const both = [...charge, ...beside(-1)]
    const s = said(world(both), both[0])
    expect(s.label).toBe('NOT AIR GAPPED')
    expect(s.asks).toMatch(/^Won't make Quarry Charges or Missiles\. Not air gapped: a Quarry Charge build and a Missile build touching each other\. Breaks \d+ blocks, including placed /)
    expect(s.line).toMatch(/^No Quarry Charges or Missiles\. Not air gapped: /)
    const three = [...both, ...beside(-2)]
    for (const h of three) expect(said(world(three), h).line).toMatch(/two Missile builds/)
    for (const h of three) expect(said(world(three), h).line).toMatch(/a Quarry Charge build/)
  })

  it('two different ones with a block more, or one wrong, are not said to be exactly those; with a gap between, each is itself', () => {
    const [a, b] = [blocksOf(MISSILE_RECIPE), blocksOf(RECIPES[0].recipe)]
    const far = b.map(([x, y, z, id]) => [x + 2, y, z, id] as const)
    expect(said(world([...a, ...far]), a[0])).toEqual({ label: 'COMPILES: Missiles', asks: null, line: null })
    const both = [...a, ...b.map(([x, y, z, id]) => [x + 1, y, z, id] as const)]
    for (const w of [[...both, [-1, 0, 0, ODD] as const], both.map((c, i) => (i === 1 ? [c[0], c[1], c[2], ODD] as const : c))]) expect(said(world(w), w[0]).line ?? '').not.toMatch(/touching each other/)
  })

  it('a wall of columns with other recipes in it is told quickly', () => {
    const wall = [...inARow(MISSILE_RECIPE, 7), ...blocksOf(RECIPES[0].recipe).map(([x, y, z, id]) => [x + 7, y, z, id] as const)]
    const t = performance.now()
    for (let i = 0; i < 20; i++) said(world(wall), wall[i % wall.length])
    expect((performance.now() - t) / 20).toBeLessThan(150)
    expect(said(world(wall), wall[0]).label).toBe('NOT AIR GAPPED')
  })

  it("a player's own or held blueprint of the two together is theirs: no question", () => {
    const two = inARow(MISSILE_RECIPE, 2)
    expect(said(world(two), two[0], [{ name: 'Twin', arrangement: arr(two) }])).toEqual({ label: 'COMPILES: Twin', asks: null, line: null })
    expect(nearMiss(world(two).read, [0, 0, 0], undefined, [{ name: '', arrangement: arr(two), unsure: true }])).toBeNull()
  })
})

describe('the words are the ones already used', () => {
  const line = (b: ReadonlyArray<B>, ground?: Read): string | null => said(world(b, ground), b[0]).line
  const flipped = (a: Arrangement): B[] => blocksOf(a).map(([x, y, z, id]) => [x, a.size[1] - 1 - y, z, id] as const)
  const swap = (a: Arrangement, i: number, id: number): B[] => blocksOf(a).map((b, j) => (j === i ? [b[0], b[1], b[2], id] as const : b))

  it('names each recipe as its card does', () => {
    expect(line(flipped(MISSILE_RECIPE))).toBe('No Missiles: turned the wrong way.')
    expect(line(flipped(AURORA_RECIPE))).toBe('No Aurora: turned the wrong way.')
    expect(line(flipped(SWARM_POD_RECIPE))).toBe('No Swarm Pod: turned the wrong way.')
    expect(line(swap(MISSILE_RECIPE, 3, GRIDSTONE))).toBe('No Missiles: a Gridstone where a Prismite goes.')
    expect(said(world(flipped(SWARM_POD_RECIPE)), flipped(SWARM_POD_RECIPE)[0]).asks).toBe("Won't make the Swarm Pod: turned the wrong way. Breaks 44 blocks, including placed Chronite and Glowcore.")
    const battery = GAME_BUILDS.find((b) => b.name === 'Missile Battery')!.arrangement
    expect(said(world(flipped(battery)), flipped(battery)[0]).asks).toMatch(/^Won't make a Missile Battery: turned the wrong way\./)
  })

  it('a big build says every fault: turned with a wrong block, a wrong block on the ground, many wrong blocks by their count', () => {
    const f = flipped(SWARM_POD_RECIPE)
    const i = f.findIndex((b) => b[3] === 42)
    expect(line(f.map((b, j) => (j === i ? [b[0], b[1], b[2], GRIDSTONE] as const : b)))).toBe('No Swarm Pod: a Gridstone where a Glowcore goes and turned the wrong way.')
    expect(line(swap(SWARM_POD_RECIPE, blocksOf(SWARM_POD_RECIPE).findIndex((b) => b[3] === 42), GRIDSTONE), floor)).toBe('No Swarm Pod: a Gridstone where a Glowcore goes. Not air gapped: touching the ground.')
    const pod = blocksOf(SWARM_POD_RECIPE)
    const many = pod.map((b, j) => (j % 9 === 0 ? [b[0], b[1], b[2], 60 + j / 9] as const : b))
    expect(line(many)).toBe('No Swarm Pod: five wrong blocks.')
  })
})

describe("a player's own or found blueprint never asks, however near a recipe", () => {
  const pod = blocksOf(SWARM_POD_RECIPE)
  const mine = pod.map((b, j) => (j === 5 ? [b[0], b[1], b[2], ODD] as const : b))
  const held: KnownBuild = { name: 'My Pod', arrangement: arr(mine) }

  it('with the Compiler, bare-handed (longer than the hand reaches), and on the ground', () => {
    expect(said(world(mine), mine[0]).label).toBe('WRONG BLOCK')
    expect(said(world(mine), mine[0], [held])).toEqual({ label: 'COMPILES: My Pod', asks: null, line: null })
    for (const w of [world(mine), world(mine, floor)]) for (const bare of [true, false]) for (const b of mine) {
      expect(smashPreview(w.read, [b[0], b[1], b[2]], bare, w.natural, [held])!.miss).toBeNull()
      expect(nearMiss(w.read, [b[0], b[1], b[2]], w.natural, [held])).toBeNull()
    }
  })
})

/** A card, its record showing every block but those `hidden` names. */
function cardOf(recipe: Arrangement, o: { lock?: 'location'; hidden?: (i: number) => boolean } = {}): BlueprintCard {
  const record = { ...recordTemplate({ lookup: 'a'.repeat(64), sheet: { ...sheetShape(recipe, (i) => !o.hidden?.(i)), lock: o.lock ?? 'standard', ...(o.lock ? { height: 5 } : {}), prize: { reveal: 'hidden' } } as never, sealed: 'AAAA'.repeat(16), title: 'Theirs', createdAt: 1 }), id: 'f'.repeat(64), pubkey: 'd'.repeat(64), sig: 'c'.repeat(128) }
  return { rowKey: 'r', owner: 'o', lookup: '', record: record as never, source: 'found', at: 1 }
}

describe('blueprints the smash cannot be promised for', () => {
  const pod = blocksOf(SWARM_POD_RECIPE)
  const theirs = pod.map((b, j) => (j === 5 ? [b[0], b[1], b[2], ODD] as const : b))
  const quiet = (cards: BlueprintCard[], muted: string[] = []): boolean => said(world(theirs), theirs[0], heldBuildsOf(cards, new Set(muted))).asks === null

  it('one not checked yet, one locked to a place, and one with some smoke: never asked about, never named', () => {
    const card = cardOf(arr(theirs))
    expect(heldBuildsOf([card], new Set())).toHaveLength(1)
    expect(said(world(theirs), theirs[0], heldBuildsOf([card], new Set()))).toEqual({ label: 'UNKNOWN RESULT', asks: null, line: null })
    expect(quiet([cardOf(arr(theirs), { lock: 'location' })])).toBe(true)
    expect(quiet([cardOf(arr(theirs), { hidden: (i) => i % 5 === 0 })])).toBe(true)
  })

  it('but a card nearly all smoke, a muted maker\'s, and one that lies do not turn the warning off', () => {
    const card = cardOf(arr(theirs))
    expect(quiet([cardOf(arr(theirs), { hidden: (i) => i % 8 !== 0 })])).toBe(false)
    expect(quiet([card], [card.record.pubkey])).toBe(false)
    expect(quiet([{ ...card, verified: false }])).toBe(false)
  })
})

describe('a secret recipe, hidden in the world on a card', () => {
  // Made up here: a real one is never written in this repo.
  const layers = [[0, 0, 0, 3], [1, 0, 0, 10], [2, 0, 0, 3], [0, 1, 0, 8], [1, 1, 0, 198], [2, 1, 0, 40], [1, 2, 0, 8], [1, 3, 0, 41], [1, 4, 0, 41]] as const
  const card: KnownBuild = { name: 'The Relic', arrangement: arr(layers), hidden: true }
  const wrongs: Array<[string, ReturnType<typeof world>, B]> = [
    ['turned', world(layers.map(([x, y, z, id]) => [x, 4 - y, z, id] as const)), [1, 0, 0, 41]],
    ['a block wrong', world(layers.map((b, i) => (i === 5 ? [b[0], b[1], b[2], ODD] as const : b))), layers[0]],
    ['a block missing', world(layers.slice(0, -1)), layers[0]],
    ['on the ground', world(layers, floor), layers[0]],
  ]

  it('is warned about for a player who holds its card', () => {
    expect(wrongs.map(([, w, hit]) => said(w, hit, [card]).label)).toEqual(['TURNED', 'WRONG BLOCK', 'MISSING A BLOCK', 'NOT AIR GAPPED'])
    expect(said(wrongs[0][1], wrongs[0][2], [card])).toMatchObject({ line: 'No Relic: turned the wrong way.', asks: expect.stringMatching(/^Won't make the Relic: turned the wrong way\./) })
    // Its card in the held list too, as the app's own list has it: still the recipe, not some other blueprint.
    expect(said(wrongs[3][1], wrongs[3][2], [card, { name: '', arrangement: card.arrangement, unsure: true }]).label).toBe('NOT AIR GAPPED')
    expect(said(world(layers), layers[0], [card])).toEqual({ label: 'COMPILES: The Relic', asks: null, line: null })
  })

  it('and to a player who has not found it every near match looks like any build: the same words, colour and question', () => {
    // Not held; and a list that has the recipe but not as held (its card not checked, or somebody's blueprint of it).
    const notHeld: KnownBuild[][] = [[], [{ name: '', arrangement: card.arrangement, unsure: true }], [{ ...card, unsure: true }]]
    for (const known of notHeld) {
      expect(toldRecipes(known)).toEqual(gameBuilds())
      for (const [what, w, hit] of wrongs) {
        const at = [hit[0], hit[1], hit[2]] as const
        expect(nearMiss(w.read, at, w.natural, known), what).toBeNull()
        const p = smashPreview(w.read, at, false, w.natural, known)!
        expect([p.label, p.miss, previewCause(p)], what).toEqual([what === 'on the ground' ? `BREAKS ${p.cells.length}` : 'UNKNOWN RESULT', null, null])
        // Its rare blocks ask, as any placed ones do in a smash that compiles nothing, and the words name no recipe.
        const ask = smashAsk(w.read, at, false, w.natural, known)
        expect(ask?.miss ?? null, what).toBeNull()
        if (ask) expect(ask.words).toMatch(/^Won't compile\. Breaks \d+ blocks, including placed /)
      }
    }
  })

  it('two of it touching: said to a player who holds it, and any build at all to one who does not', () => {
    const two = inARow(card.arrangement, 2)
    expect(said(world(two), two[0], [card]).line).toBe('No Relic. Not air gapped: two Relic builds touching each other.')
    // The same words and colour as a build of the same size that is near nothing.
    const plain = two.map(([x, y, z, id]) => [x, y, z, id === 3 ? ODD : id] as const)
    for (const known of [[], [{ name: '', arrangement: card.arrangement, unsure: true as const }], [{ ...card, unsure: true as const }]]) {
      for (const b of two) expect(nearMiss(world(two).read, [b[0], b[1], b[2]], undefined, known)).toBeNull()
      expect(said(world(two), two[0], known)).toEqual(said(world(plain), plain[0], known))
      expect(said(world(two), two[0], known).asks ?? '').not.toMatch(/Relic|touching|builds/)
    }
  })

  it('it against a missile column: both named to a player who holds it; to one who does not, as any blocks there', () => {
    const both = [...layers, ...blocksOf(MISSILE_RECIPE).map(([x, y, z, id]) => [x + 3, y, z, id] as const)]
    expect(said(world(both), both[0], [card]).line).toMatch(/a Relic build/)
    const plain = both.map(([x, y, z, id], i) => [x, y, z, i < layers.length && id === 3 ? ODD : id] as const)
    for (const known of [[], [{ name: '', arrangement: card.arrangement, unsure: true as const }], [{ ...card, unsure: true as const }]]) {
      for (const [i, h] of both.entries()) expect(said(world(both), h, known)).toEqual(said(world(plain), plain[i], known))
    }
  })

  it('found after a search without it, it is told at once; and lost to another player at once', () => {
    const [, w, hit] = wrongs[0]
    expect([[], [card], []].map((known) => said(w, hit, known).label)).toEqual(['UNKNOWN RESULT', 'TURNED', 'UNKNOWN RESULT'])
  })
})

describe('no key is made', () => {
  it('for a near miss of any recipe, its preview or its question', () => {
    const spy = vi.spyOn(keyClient, 'keyOf')
    try {
      for (const { recipe } of RECIPES) { const t = turns(blocksOf(recipe))[2]; said(world(t), t[0]) }
      expect(spy).not.toHaveBeenCalled()
    } finally { spy.mockRestore() }
  })
})

describe('a recipe added later is covered', () => {
  // The flare's, the Cyber Hornet's and the Gravity Well's guides hold the unknown block where a block of your choice goes.
  const covered = (a: Arrangement): boolean => sameArrangement(a, FLARE_RECIPE) || sameArrangement(a, HORNET_BUILD) || sameArrangement(a, WELL_GUIDE) || knownName(a) !== null || CARD_BUILDS.some((b) => sameArrangement(a, b.arrangement))

  it("every gift's recipe is in the game's list", () => {
    for (const g of gameGifts()) expect(covered(g.recipe), g.title).toBe(true)
  })

  it('every recipe written anywhere in src/lib is in it too', async () => {
    const lib = join(__dirname, '..', '..')
    const files = (readdirSync(lib, { recursive: true }) as string[]).filter((f) => /\.ts$/.test(f) && !f.includes('__tests__'))
    let seen = 0
    for (const f of files) {
      const names = [...readFileSync(join(lib, f), 'utf8').matchAll(/^export const (\w*RECIPE\w*): Arrangement\b/gm)].map((m) => m[1])
      if (!names.length) continue
      const mod = await import(/* @vite-ignore */ join(lib, f)) as Record<string, Arrangement>
      for (const n of names) { expect(covered(mod[n]), `${f} ${n}: add it to knownBuilds.ts GAME_BUILDS, or to CARD_BUILDS when it comes later on its own card; a secret recipe is never written in this repo`).toBe(true); seen++ }
    }
    expect(seen).toBeGreaterThanOrEqual(GAME_BUILDS.length)
  })
})
