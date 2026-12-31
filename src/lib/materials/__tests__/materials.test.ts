/**
 * materials.test.ts - the seven materials (owner, 2026-12-21): their recipes compile into blocks, on a preview only;
 * each recipe states what earns its blueprint; and a recipe this public repo must not hold is recognised by its lookup.
 */

import '../../../test/materialsOn'
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { CHROMEBLADE, COIL, HULLPLATE, MATERIAL_RECIPES, STRUT } from '../materialRecipes'
import { MATERIAL_GIFTS } from '../materialGifts'
import { materialsOn } from '../released'
import { materialPicture, materialTile } from '../materialPictures'
import { materialShape } from '../materialShape'
import { GAME_GIFTS, giftDue, giftRecord, type GameGift } from '../../blueprint/gameBlueprint'
import { craftAny, unlocked } from '../../blueprint/unlockRules'
import { hiddenRecipeOf, setHiddenRecipesForTest } from '../../blueprint/hiddenRecipes'
import { compile, prizesOf, smashGroup, type SmashDeps } from '../../blueprint/smash'
import { gameBuilds, knownBuildsOf, knownName } from '../../blueprint/knownBuilds'
import { nearMiss, nearMissLine, posesOf } from '../../blueprint/nearMiss'
import { arrangementFrom } from '../../blueprint/arrangement'
import { bytesFromCells, isPrize, readRecord, recordTemplate, sealPrize, sheetShape, toBase64, type RecordEvent } from '../../blueprint/format'
import { keyOf } from '../../blueprint/keyClient'
import { bytesToHex } from '../../events'
import { FERROVEIN, GRIDSTONE, MOSSVEIL, UMBERSLATE, sameArrangement } from '../../blueprint/recipes'
import { gameNoDeploy, gamePrizeName, toolWhat } from '../../blueprint/gameCard'
import { prizeName } from '../../../store/usePrizePick'
import { KINDS, blockName, isMade } from '../../terrain/blocks'
import { surveyCard, type Assay } from '../../terrain/assay'
import { encodeLayer, applyLayer } from '../../terrain/layer'

const asked: string[] = []
const deps = (): SmashDeps => ({
  known: async (l) => { asked.push(l); return [] }, relay: async (l) => { asked.push(l); return [] }, remember: () => {},
  me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})

beforeEach(() => { asked.length = 0 })
afterEach(() => { setHiddenRecipesForTest([]) })

describe('the kinds', () => {
  it('are there on a preview opened with the switch', () => { expect(materialsOn()).toBe(true) })

  it('are ids 64 to 71 by name, each with a picture, a tile and a shape', () => {
    expect(KINDS.filter((k) => isMade(k.id)).map((k) => [k.id, k.name])).toEqual([
      [64, 'Hullplate'], [65, 'Chromeblade'], [66, 'Darkglass'], [67, 'Strut'], [68, 'Coil'], [69, 'Thruster'], [70, 'Lens'], [71, 'Mossweave'],
      // And the Well Cores (lib/gravityWell/wellCore.ts), made of Singularity cores.
      [72, 'Well Core 1'], [73, 'Well Core 2'], [74, 'Well Core 4'], [75, 'Well Core 8'], [76, 'Well Core 16'], [77, 'Well Core 32'],
      // And the Wells (lib/gravityWell/wellItem.ts), each a Well Core in its shell.
      [78, 'Well 1'], [79, 'Well 2'], [80, 'Well 4'], [81, 'Well 8'], [82, 'Well 16'], [83, 'Well 32'],
    ])
    KINDS.forEach((k, i) => expect(k.index).toBe(i))
    for (const { id } of KINDS.filter((k) => isMade(k.id))) {
      expect(materialPicture(id)).toMatch(/^data:image\/webp;base64,/)
      expect(materialTile(id)).toHaveLength(256)
      const s = materialShape(id)!
      expect(s.positions.length).toBe(s.colors.length)
      expect(s.index.length).toBeGreaterThanOrEqual(18)
      expect(Math.max(...s.index)).toBe(s.positions.length / 3 - 1)
      expect([...s.positions].every(Number.isFinite)).toBe(true)
    }
    expect(materialPicture(GRIDSTONE)).toBeNull()
  })

  it('go through a block layer and back', () => {
    const ground = new Uint8Array(32768).fill(GRIDSTONE)
    const own = ground.slice()
    for (let i = 0; i < 8; i++) own[i * 100] = 64 + i
    expect(applyLayer(ground, encodeLayer(ground, own, 0, 2), 2)).toEqual(own)
  })
})

describe('the recipes', () => {
  it('have the real key and lookup, all different', async () => {
    for (const m of MATERIAL_RECIPES) {
      const k = await keyOf(m.recipe)
      expect([bytesToHex(k.key), k.lookup], m.title).toEqual([m.keyHex, m.lookup])
    }
    expect(new Set([...MATERIAL_RECIPES, ...GAME_GIFTS].map((m) => m.lookup)).size).toBe(MATERIAL_RECIPES.length + GAME_GIFTS.length)
  }, 60_000)

  it('make the design\'s counts, on a preview, without reading a record', async () => {
    const made = []
    for (const m of MATERIAL_RECIPES) {
      const { found } = await compile(m.recipe, deps())
      expect(found).toHaveLength(1)
      made.push([knownName(m.recipe), found[0].prize])
    }
    expect(made).toEqual([
      ['Hullplate', { type: 'block', block: 64, count: 8 }], ['Bulk Hullplate', { type: 'block', block: 64, count: 40 }],
      ['Chromeblade', { type: 'block', block: 65, count: 4 }], ['Darkglass', { type: 'block', block: 66, count: 3 }],
      ['Strut', { type: 'block', block: 67, count: 3 }], ['Coil', { type: 'block', block: 68, count: 3 }],
      ['Thruster', { type: 'block', block: 69, count: 1 }], ['Lens', { type: 'block', block: 70, count: 3 }],
      ['Mossweave', { type: 'block', block: 71, count: 12 }],
    ])
    expect(asked).toEqual([])
  })

  it('Mossweave is a layer of Mossveil on a layer of Umberslate, and only where every block was placed', () => {
    const moss = MATERIAL_RECIPES.find((m) => m.title === 'Mossweave')!
    // Temperate ground is Mossveil on Umberslate by itself (lib/terrain/generate.ts), so ground left standing never counts.
    const at = new Map<string, number>()
    for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) { at.set(`${x},0,${z}`, UMBERSLATE); at.set(`${x},1,${z}`, MOSSVEIL) }
    const read = (x: number, y: number, z: number): number => at.get(`${x},${y},${z}`) ?? 0
    const placed = smashGroup(read, [1, 1, 1], true, () => false)
    expect(placed.arrangement && sameArrangement(placed.arrangement, moss.recipe)).toBe(true)
    // One block of the ground among them, and it is no construction: it only breaks.
    const one = smashGroup(read, [1, 1, 1], true, (x, y, z) => x === 0 && y === 0 && z === 0)
    expect([one.arrangement, one.naturalOnly]).toEqual([null, true])
    // Upside down it is another arrangement.
    const up = arrangementFrom([...at].map(([k, id]) => { const [x, y, z] = k.split(',').map(Number); return { at: [x, 1 - y, z] as [number, number, number], id } }))!
    expect(sameArrangement(up, moss.recipe)).toBe(false)
    // The other recipes keep the rule they had: one placed block makes a construction.
    const pr = (x: number, y: number, z: number): number => (x >= 0 && x < 3 && z >= 0 && z < 3 ? [GRIDSTONE, FERROVEIN, UMBERSLATE][y] ?? 0 : 0)
    expect(smashGroup(pr, [1, 1, 1], true, (x, y, z) => !(x === 0 && y === 0 && z === 0)).arrangement).not.toBeNull()
  })

  it('compile one way round only', async () => {
    const plate = MATERIAL_RECIPES[0]
    const flipped = posesOf(plate.recipe).filter((p) => p.turned)
    expect(flipped).toHaveLength(5)
    for (const p of flipped) {
      const a = arrangementFrom(p.blocks.map(([x, y, z, id]) => ({ at: [x, y, z], id })))!
      expect(sameArrangement(a, plate.recipe)).toBe(false)
      expect(knownName(a)).toBeNull()
    }
  })

  it('built wrong, say so before the smash where they can be made', () => {
    const plate = MATERIAL_RECIPES[0], turned = posesOf(plate.recipe).find((p) => p.turned)!
    const read = (x: number, y: number, z: number): number => turned.blocks.find((b) => b[0] === x && b[1] === y && b[2] === z)?.[3] ?? 0
    const [x, y, z] = turned.blocks[0]
    expect(nearMissLine(nearMiss(read, [x, y, z])!)).toBe('No Hullplate: turned the wrong way.')
    expect(gameBuilds().filter((b) => MATERIAL_RECIPES.some((m) => m.title === b.name))).toHaveLength(MATERIAL_RECIPES.length)
  })
})

describe('the prize', () => {
  it('is said as a count of the block', () => {
    const toy = { prize: { type: 'block', block: HULLPLATE, count: 8 } as const, name: 'Hullplate' }
    expect(prizeName(toy)).toBe('8 Hullplate')
    expect(toolWhat(toy.prize)).toBe(MATERIAL_RECIPES.find((m) => m.id === (toy.prize as { block: number }).block)!.about)
    expect(gamePrizeName('game:hullplate-bulk')).toBe('40 Hullplate')
    expect(gamePrizeName('game:thruster')).toBe('Thruster')
    expect(gamePrizeName('game:lens')).toBe('3 Lenses')
    expect(gameNoDeploy({ record: { id: 'game:lens' } })).toMatch(/^Everyone gets this one\. A lamp that casts/)
  })

  it('is a made block only, and never honoured from someone\'s record', async () => {
    expect(isPrize({ type: 'block', block: 64, count: 8 })).toBe(true)
    for (const bad of [{ block: 197 }, { block: 1 }, { block: 255 }, { block: 64, count: 0 }, { block: '64' }]) expect(isPrize({ type: 'block', ...bad })).toBe(false)
    const a = arrangementFrom([{ at: [0, 0, 0], id: 1 }, { at: [0, 1, 0], id: 2 }])!
    const { key, lookup } = await keyOf(a)
    const sealed = await sealPrize(key, { type: 'block', block: 69, count: 999 })
    const rec: RecordEvent = { ...recordTemplate({ lookup, sealed, title: 'Free engines', createdAt: 1, sheet: { ...sheetShape(a, () => true), lock: 'standard', prize: { reveal: 'hidden' } } }), id: 'b'.repeat(64), pubkey: 'c'.repeat(64) }
    const unknown = { count: 0 }
    expect(await prizesOf([rec], lookup, key, deps(), 32, unknown)).toEqual([])
    expect(unknown.count).toBe(1)
  })
})

describe('what earns a blueprint', () => {
  const me = 'a'.repeat(64)

  it('a material\'s: any block its recipe uses, and nothing else', async () => {
    for (const g of MATERIAL_GIFTS) {
      const uses = new Set(g.recipe.cells)
      for (const k of KINDS) expect(giftDue(g, me, { [k.id]: 1 }), `${g.title} by ${k.name}`).toBe(uses.has(k.id))
      expect(readRecord(await giftRecord(g, {}))?.title).toBe(g.title)
    }
  })

  // A made-up build.
  const recipe = arrangementFrom([{ at: [0, 0, 0], id: HULLPLATE }, { at: [0, 1, 0], id: STRUT }, { at: [0, 2, 0], id: 2 }])!
  const lamp: GameGift = { ...GAME_GIFTS[0], cardId: 'game:test-lamp', recipe, types: [], unlock: craftAny(recipe) }

  it('by crafting: any material the blueprint uses; its raw blocks do not', () => {
    expect(giftDue(lamp, me, { 2: 5, [GRIDSTONE]: 900 })).toBe(false)
    expect(giftDue(lamp, me, { [CHROMEBLADE]: 4 })).toBe(false)
    expect(giftDue(lamp, me, { [STRUT]: 3 })).toBe(true)
    expect(giftDue(lamp, me, { [HULLPLATE]: 8 })).toBe(true)
  })

  it('by one named block; a found one: never by itself', () => {
    const named: GameGift = { ...lamp, unlock: { kind: 'obtained', blocks: [9] } }
    expect(giftDue(named, me, { 9: 1 })).toBe(true)
    expect(giftDue(named, me, { 11: 1, [HULLPLATE]: 8 })).toBe(false)
    const everything = { collected: Object.fromEntries(KINDS.map((k) => [k.id, 9])), holdsCard: () => true, counted: () => 1e9 }
    expect(unlocked({ kind: 'found' }, everything)).toBe(false)
    expect(unlocked({ kind: 'card', card: 'x' }, { collected: {}, holdsCard: (c) => c === 'x', counted: () => 0 })).toBe(true)
  })
})

describe('a recipe the repo does not hold', () => {
  // A stand-in: a real one's recipe is never written here (hiddenRecipes.ts).
  const secret = arrangementFrom([{ at: [0, 0, 0], id: COIL }, { at: [0, 1, 0], id: STRUT }, { at: [1, 1, 0], id: HULLPLATE }])!
  const prize = { type: 'block', block: 69, count: 2 } as const

  it('is recognised by its lookup alone, gives the app\'s own prize, and no record is read for it', async () => {
    const { lookup } = await keyOf(secret)
    expect((await compile(secret, deps())).found).toEqual([])
    setHiddenRecipesForTest([{ title: 'The Test Lamp', prizes: { [lookup]: prize } }])
    asked.length = 0
    const { found } = await compile(secret, deps())
    expect(found).toEqual([{ prize, name: 'The Test Lamp', maker: 'game', lookup, record: null }])
    expect(asked).toEqual([])
    expect(hiddenRecipeOf('constructor')).toBeNull()
  })

  it('is named before the smash, and marked for the warning, only for a player whose found card was checked', async () => {
    const { key, lookup } = await keyOf(secret)
    setHiddenRecipesForTest([{ title: 'The Test Lamp', prizes: { [lookup]: prize } }])
    const sealed = await sealPrize(key, { type: 'sno', payload: {} })
    const record = { ...recordTemplate({ lookup, sealed, title: 'some other name', createdAt: 1, sheet: { ...sheetShape(secret, () => true), lock: 'standard', prize: { reveal: 'hidden' } } }), id: 'd'.repeat(64), pubkey: 'e'.repeat(64), sig: '' }
    const card = { rowKey: 'x', owner: 'a', lookup, record, source: 'found' as const, at: 1 }
    expect(knownName(secret, knownBuildsOf([], new Set()))).toBeNull()
    expect(knownBuildsOf([card], new Set())).toEqual([])
    expect(knownBuildsOf([{ ...card, verified: false }], new Set())).toEqual([])
    const known = knownBuildsOf([{ ...card, verified: true }], new Set([record.pubkey]))
    expect(known).toMatchObject([{ name: 'The Test Lamp', hidden: true }])
    expect(toBase64(bytesFromCells(known[0].arrangement.cells))).toBe(toBase64(bytesFromCells(secret.cells)))
    expect(knownName(secret, known)).toBe('The Test Lamp')
  })
})

it('a survey card says what the ground holds, not what was built on it', () => {
  const counts = new Uint32Array(256), shown = new Uint32Array(256)
  counts[GRIDSTONE] = 500; counts[FERROVEIN] = 4; counts[UMBERSLATE] = 20; counts[HULLPLATE] = 300
  const card = surveyCard({ counts, shown, strata: new Uint8Array(32) } satisfies Assay, null, {})
  expect([...card.finds, ...card.common].map((r) => r.name)).not.toContain(blockName(HULLPLATE))
  expect(card.total).toBe(524)
})
