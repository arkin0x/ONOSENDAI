/**
 * smashWarning.test.ts - "Ask before a wasted smash" covers every game recipe. Until 2026-12-21 the near miss knew three
 * (the Compiler, the Quarry Charge, the Beacon Flare), so a Swarm Pod, an Aurora, a Missile or a Missile Battery that
 * was turned, mirrored or a block wrong said UNKNOWN RESULT, asked nothing, and its blocks were spent for nothing.
 *
 * Every case runs over the game's own list (knownBuilds.ts GAME_BUILDS) and every gift, so a recipe added later is
 * tested here without a line changed, and the last block fails when a recipe is written that the list does not hold.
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
import { GAME_GIFTS, giftRecord } from '../gameBlueprint'
import { GAME_BUILDS, heldBuildsOf, knownName, type KnownBuild } from '../knownBuilds'
import { arrangementFrom, connected } from '../arrangement'
import { cellAt, recordTemplate, sheetShape, type Arrangement } from '../format'
import { nearMiss, nearMissLine } from '../nearMiss'
import { smashPreview } from '../smashPreview'
import { smashAsk } from '../smashConfirm'
import { GRIDSTONE, MISSILE_RECIPE, SWARM_POD_RECIPE, sameArrangement } from '../recipes'
import { FLARE_RECIPE, flareRecipeOf } from '../../flare/flareRecipe'
import { AURORA_RECIPE } from '../../aurora/auroraRecipe'
import * as keyClient from '../keyClient'

type B = readonly [number, number, number, number]
type Read = (x: number, y: number, z: number) => number

/** Every game recipe: the list the preview names builds from, and one flare standing for the flares. */
const RECIPES: ReadonlyArray<{ name: string; recipe: Arrangement }> = [
  ...GAME_BUILDS.map((b) => ({ name: b.name, recipe: b.arrangement })),
  { name: 'The Beacon Flare', recipe: flareRecipeOf(40) },
]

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
    let turned = 0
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
      if (!same) turned++
    }
    expect(turned).toBeGreaterThan(0)
  })

  it('any one block wrong: WRONG BLOCK', () => {
    right.forEach((_, i) => {
      // The flare's centre takes any block.
      if (name === 'The Beacon Flare' && right[i][0] === 1 && right[i][1] === 0 && right[i][2] === 1) return
      const b = right.map((c, j) => (j === i ? [c[0], c[1], c[2], ODD] as const : c))
      const s = said(world(b), b[(i + 1) % b.length])
      expect(s.label, `${i}`).toBe('WRONG BLOCK')
      expect(s.asks).toMatch(/^Won't make .* goes\. Breaks/)
    })
  })

  it('any one block missing: MISSING A BLOCK, unless the gap leaves a small build in pieces', () => {
    right.forEach((_, i) => {
      const b = right.filter((_c, j) => j !== i)
      if (b.length < 10 && !connected(arr(b))) return
      const w = world(b)
      for (const h of [b[0], b[b.length - 1]]) {
        const s = said(w, h)
        expect(s.label, `${i}`).toBe('MISSING A BLOCK')
        expect(s.asks, `${i}`).toMatch(/: a block missing\. Breaks/)
      }
    })
  })

  it('right, but on the ground or against a placed block: NOT AIR GAPPED', () => {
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
  })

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
      expect(nearMiss(world(shuffled).read, [shuffled[0][0], shuffled[0][1], shuffled[0][2]])).toBeNull()
      const random = shuffled.map((b) => [b[0], b[1], b[2], 1 + rnd(14)] as const)
      expect(nearMiss(world(random).read, [random[0][0], random[0][1], random[0][2]])).toBeNull()
    }
    // The recipe's own shape, all of one of its blocks: a player's plain build.
    for (const id of new Set(ids)) {
      const plain = right.map((b) => [b[0], b[1], b[2], id] as const)
      expect(nearMiss(world(plain).read, [plain[0][0], plain[0][1], plain[0][2]])).toBeNull()
    }
    expect(box).toBeGreaterThan(0)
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
async function cardOf(source: BlueprintCard['source'], recipe: Arrangement, o: { lock?: 'location'; hidden?: (i: number) => boolean; title?: string } = {}): Promise<BlueprintCard> {
  const record = source === 'game'
    ? await giftRecord({ ...GAME_GIFTS[0], cardId: 'game:hidden', title: o.title ?? 'The Relic', recipe }, {})
    : { ...recordTemplate({ lookup: 'a'.repeat(64), sheet: { ...sheetShape(recipe, (i) => !o.hidden?.(i)), lock: o.lock ?? 'standard', ...(o.lock ? { height: 5 } : {}), prize: { reveal: 'hidden' } } as never, sealed: 'AAAA'.repeat(16), title: o.title ?? 'Theirs', createdAt: 1 }), id: 'f'.repeat(64), pubkey: 'd'.repeat(64), sig: 'c'.repeat(128) }
  return { rowKey: 'r', owner: 'o', lookup: '', record: record as never, source, at: 1 }
}

describe('blueprints the smash cannot be promised for', () => {
  const pod = blocksOf(SWARM_POD_RECIPE)
  const theirs = pod.map((b, j) => (j === 5 ? [b[0], b[1], b[2], ODD] as const : b))
  const quiet = (cards: BlueprintCard[], muted: string[] = []): boolean => said(world(theirs), theirs[0], heldBuildsOf(cards, new Set(muted))).asks === null

  it('one not checked yet, one locked to a place, and one with some smoke: never asked about, never named', async () => {
    const card = await cardOf('found', arr(theirs))
    expect(heldBuildsOf([card], new Set())).toHaveLength(1)
    expect(said(world(theirs), theirs[0], heldBuildsOf([card], new Set()))).toEqual({ label: 'UNKNOWN RESULT', asks: null, line: null })
    expect(quiet([await cardOf('found', arr(theirs), { lock: 'location' })])).toBe(true)
    expect(quiet([await cardOf('found', arr(theirs), { hidden: (i) => i % 5 === 0 })])).toBe(true)
  })

  it('but a card nearly all smoke, a muted maker\'s, and one that lies do not turn the warning off', async () => {
    const card = await cardOf('found', arr(theirs))
    expect(quiet([await cardOf('found', arr(theirs), { hidden: (i) => i % 8 !== 0 })])).toBe(false)
    expect(quiet([card], [card.record.pubkey])).toBe(false)
    expect(quiet([{ ...card, verified: false }])).toBe(false)
  })
})

describe('a hidden recipe, of which the app knows only the lookup', () => {
  const layers = [[0, 0, 0, 3], [1, 0, 0, 10], [2, 0, 0, 3], [0, 1, 0, 8], [1, 1, 0, 198], [2, 1, 0, 40], [1, 2, 0, 8], [1, 3, 0, 41], [1, 4, 0, 41]] as const
  const recipe = arr(layers)
  const flipped = layers.map(([x, y, z, id]) => [x, 4 - y, z, id] as const)

  it('is warned about for whoever holds its card, and says nothing to anyone else', async () => {
    const held = heldBuildsOf([await cardOf('game', recipe)], new Set())
    expect(said(world(flipped), flipped[0], held)).toMatchObject({ label: 'TURNED', line: 'No Relic: turned the wrong way.', asks: expect.stringMatching(/^Won't make the Relic: turned the wrong way\./) })
    expect(said(world(layers, floor), layers[0], held).label).toBe('NOT AIR GAPPED')
    // Built right: nothing asked.
    expect(said(world(layers), layers[0], held)).toMatchObject({ asks: null, line: null })
    // Without the card: as any build the player does not know.
    expect(said(world(flipped), flipped[0])).toEqual({ label: 'UNKNOWN RESULT', asks: null, line: null })
  })

  it("the game's cards for recipes the app has change nothing", async () => {
    const held = heldBuildsOf(await Promise.all(GAME_GIFTS.map(async (g) => ({ ...(await cardOf('game', g.recipe)), record: await giftRecord(g, {}) as never }))), new Set())
    expect(held).toHaveLength(GAME_GIFTS.length)
    const p = turns(blocksOf(SWARM_POD_RECIPE))[2]
    expect(said(world(p), p[0], held)).toEqual(said(world(p), p[0]))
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
  const covered = (a: Arrangement): boolean => sameArrangement(a, FLARE_RECIPE) || knownName(a) !== null

  it("every gift's recipe is in the game's list", () => {
    for (const g of GAME_GIFTS) expect(covered(g.recipe), g.title).toBe(true)
  })

  it('every recipe written anywhere in src/lib is in it too', async () => {
    const lib = join(__dirname, '..', '..')
    const files = (readdirSync(lib, { recursive: true }) as string[]).filter((f) => /\.ts$/.test(f) && !f.includes('__tests__'))
    let seen = 0
    for (const f of files) {
      const names = [...readFileSync(join(lib, f), 'utf8').matchAll(/^export const (\w*RECIPE\w*): Arrangement\b/gm)].map((m) => m[1])
      if (!names.length) continue
      const mod = await import(/* @vite-ignore */ join(lib, f)) as Record<string, Arrangement>
      for (const n of names) { expect(covered(mod[n]), `${f} ${n}: add it to knownBuilds.ts GAME_BUILDS`).toBe(true); seen++ }
    }
    expect(seen).toBeGreaterThanOrEqual(GAME_BUILDS.length)
  })
})
