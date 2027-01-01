/**
 * wellItem.test.ts - the Wells (owner's design, 2026-12-31: onosendai/well-blueprint-2026-12-31/DESIGN.md, step 2):
 * each a Well Core in a Coil on every face, Cobaltine in the other 20 inner cells and a Chromeblade shell without its
 * corners, the same from every side, compiling into one block-sized Well of its own, its own stack; a sculpted piece
 * with a picture, never a cube; ONE Gravity Well blueprint for the six, its middle any Well Core, taught by compiling any
 * Well Core; out for everyone (the preview's grant opens them where they are closed), and nothing of it anywhere while closed.
 */

import '../../../test/materialsOn'
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { arrangementFrom } from '../../blueprint/arrangement'
import { compile, BARE_REACH, type SmashDeps } from '../../blueprint/smash'
import { cardBuildsOf, gameBuilds, knownName, toldRecipes } from '../../blueprint/knownBuilds'
import { gameGifts, giftDue } from '../../blueprint/gameBlueprint'
import { gameNoDeploy, gamePrizeName, makesOf } from '../../blueprint/gameCard'
import { blueprintMark } from '../../blueprint/itemMark'
import { keyOf } from '../../blueprint/keyClient'
import { isPrize, type Arrangement } from '../../blueprint/format'
import { unlocked } from '../../blueprint/unlockRules'
import type { BlueprintCard } from '../../blueprint/blueprintDb'
import { bytesToHex } from '../../events'
import { materialPicture, materialTile } from '../../materials/materialPictures'
import { materialTint } from '../../materials/materialTints'
import { materialByCard, madeAbout } from '../../materials/materialRecipes'
import { onePiece } from '../../materials/craft/one'
import { grantAsked } from '../../flare/flareGrant'
import { KINDS, blockName, isMade } from '../../terrain/blocks'
import { CORE_BLOCK, fieldsOf, pickUpFields, placedFromWell, placingFields, strengthFields, wellTemplate } from '../wellRules'
import { WELL_CORES } from '../wellCore'
import { setWellsGrantForTest } from '../wellGrant'
import {
  WELL_ANY_CORE, WELL_CARD_ID, WELL_CARD_KEY_HEX, WELL_CARD_LOOKUP, WELL_GUIDE, WELL_ITEMS, WELL_ITEM_RELEASED, WELL_RECIPES, WELL_SHELL,
  isRetiredWellCard, isWellCard, isWellGuideView, isWellItem, setWellItemsReleasedForTest, wellBuild, wellItemOf, wellItemsOpen,
} from '../wellItem'
import { WELL_CORE_IDS } from '../../blueprint/draw'
import { nearMiss, nearMissLine } from '../../blueprint/nearMiss'
import { cellIndex } from '../../blueprint/format'

const COBALTINE = 41, CHROMEBLADE = 65, COIL = 68

const asked: string[] = []
const deps = (): SmashDeps => ({
  known: async (l) => { asked.push(l); return [] }, relay: async (l) => { asked.push(l); return [] }, remember: () => {},
  me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})

afterEach(() => { setWellItemsReleasedForTest(); setWellsGrantForTest(false); asked.length = 0 })

/** The blocks of an arrangement, each at its cell. */
const blocksOf = (a: Arrangement): Array<{ at: [number, number, number]; id: number }> => {
  const out: Array<{ at: [number, number, number]; id: number }> = []
  const [X, , Z] = a.size
  a.cells.forEach((id, i) => { if (id) out.push({ at: [i % X, Math.floor(i / (X * Z)), Math.floor(i / X) % Z], id }) })
  return out
}
/** The arrangement with one cell's block changed (0 empties it). */
const withCell = (a: Arrangement, at: [number, number, number], id: number): Arrangement | null =>
  arrangementFrom([...blocksOf(a).filter((b) => b.at.join() !== at.join()), ...(id ? [{ at, id }] : [])])

describe('the six Wells', () => {
  it('are made blocks 78 to 83, named by their size, each with a picture, a tile and a sculpted piece that is no cube', () => {
    expect(WELL_ITEMS.map((w) => [w.x, w.id, blockName(w.id), w.core.id])).toEqual([
      [1, 78, 'Well 1', 72], [2, 79, 'Well 2', 73], [4, 80, 'Well 4', 74], [8, 81, 'Well 8', 75], [16, 82, 'Well 16', 76], [32, 83, 'Well 32', 77],
    ])
    KINDS.forEach((k, i) => expect(k.index).toBe(i))
    for (const w of WELL_ITEMS) {
      expect(isMade(w.id)).toBe(true)
      expect(isWellItem(w.id)).toBe(true)
      expect(materialPicture(w.id), w.name).toMatch(/^data:image\/webp;base64,/)
      expect(materialTile(w.id)).toHaveLength(256)
      expect(materialTint(w.id)?.icon).toBe(true)
      // Plates, six vents, rings and blades: far more facets than a cube's twelve, more as it grows.
      expect(onePiece(w.id)!.solid.indices.length / 3).toBeGreaterThan(900)
    }
    const tris = WELL_ITEMS.map((w) => onePiece(w.id)!.solid.indices.length)
    expect([...tris].sort((a, b) => a - b)).toEqual(tris)
    expect(WELL_ITEMS.map((w) => [w.blades, w.rings])).toEqual([[2, 1], [4, 1], [6, 1], [8, 2], [10, 2], [12, 2]])
  })

  it('each is the design\'s 117 blocks round its Well Core, with the key and lookup the format derives', async () => {
    for (const w of WELL_ITEMS) {
      const a = WELL_RECIPES.get(w.x)!
      expect(a.size).toEqual([5, 5, 5])
      const n: Record<number, number> = {}
      for (const id of a.cells) if (id) n[id] = (n[id] ?? 0) + 1
      expect(n, w.name).toEqual({ [w.core.id]: 1, ...WELL_SHELL })
      expect(n).toEqual({ [w.core.id]: 1, [COIL]: 6, [COBALTINE]: 20, [CHROMEBLADE]: 90 })
      // The heart in the very middle, a Coil on each of its faces, the 8 corners of the shell left off.
      expect(a.cells[2 + 5 * (2 + 5 * 2)]).toBe(w.core.id)
      for (const [x, y, z] of [[1, 2, 2], [3, 2, 2], [2, 1, 2], [2, 3, 2], [2, 2, 1], [2, 2, 3]]) expect(a.cells[x + 5 * (z + 5 * y)]).toBe(COIL)
      for (const c of [0, 4]) for (const d of [0, 4]) for (const e of [0, 4]) expect(a.cells[c + 5 * (e + 5 * d)]).toBe(0)
      const k = await keyOf(a)
      expect([bytesToHex(k.key), k.lookup], w.name).toEqual([w.keyHex, w.lookup])
    }
    expect(new Set(WELL_ITEMS.map((w) => w.lookup)).size).toBe(6)
    // None is a Well Core's.
    for (const w of WELL_ITEMS) expect(WELL_CORES.map((c) => c.lookup)).not.toContain(w.lookup)
  }, 120_000)

  it('is the same from every side: every quarter turn and every way up, built cell by cell turned, is the one Well', () => {
    const turn = (p: [number, number, number], axis: number): [number, number, number] => {
      const [x, y, z] = p
      return axis === 0 ? [x, z, 4 - y] : axis === 1 ? [z, y, 4 - x] : [y, 4 - x, z]
    }
    for (const w of WELL_ITEMS) for (const axis of [0, 1, 2]) for (const times of [1, 2, 3]) {
      const turned = blocksOf(WELL_RECIPES.get(w.x)!).map((b) => {
        let at = b.at
        for (let i = 0; i < times; i++) at = turn(at, axis)
        return { at: [at[0] + 11, at[1] - 3, at[2] + 7] as [number, number, number], id: b.id }
      })
      expect(wellItemOf(arrangementFrom(turned))?.x, `${w.name} turned ${times} about ${axis}`).toBe(w.x)
    }
  })

  it('anything else is no Well: a wrong heart, a Coil where Cobaltine goes, a corner filled, a cell left empty, too big', () => {
    const eight = WELL_RECIPES.get(8)!
    expect(wellItemOf(eight)?.x).toBe(8)
    // A Singularity core, a Glowcore or nothing at the heart.
    expect(wellItemOf(wellBuild(CORE_BLOCK))).toBeNull()
    expect(wellItemOf(wellBuild(42))).toBeNull()
    expect(wellItemOf(withCell(eight, [2, 2, 2], 0))).toBeNull()
    // Coil in an inner corner, Cobaltine on a face, Chromeblade within, the shell's corner filled, a shell cell missing.
    expect(wellItemOf(withCell(eight, [1, 1, 1], COIL))).toBeNull()
    expect(wellItemOf(withCell(eight, [2, 1, 2], COBALTINE))).toBeNull()
    expect(wellItemOf(withCell(eight, [1, 2, 1], CHROMEBLADE))).toBeNull()
    expect(wellItemOf(withCell(eight, [0, 0, 0], CHROMEBLADE))).toBeNull()
    expect(wellItemOf(withCell(eight, [2, 0, 2], 0))).toBeNull()
    // The inner 3 x 3 x 3 alone, and one more block outside.
    expect(wellItemOf(arrangementFrom(blocksOf(eight).filter((b) => b.at.every((v) => v >= 1 && v <= 3))))).toBeNull()
    expect(wellItemOf(arrangementFrom([...blocksOf(eight), { at: [5, 2, 2], id: CHROMEBLADE }]))).toBeNull()
  })
})

describe('the entry says it was placed from a Well (§8.12.4)', () => {
  const at = { x: 1n << 70n, y: 1n << 60n, z: 1n << 72n }
  it('["from", "well"] after placed, carried by a strength change and a pick-up; absent from cores', () => {
    const t = wellTemplate(placingFields(at, 0, 8, '1', 1_800_000_000, true))
    expect(t.tags.map((x) => x[0])).toEqual(['version', 'C', 'cores', 'strength', 'placed', 'from', '-'])
    const f = fieldsOf(t)!
    expect(f.fromWell).toBe(true)
    const later = wellTemplate(strengthFields(f, '2', 1_800_000_100))
    expect(placedFromWell(later)).toBe(true)
    const out = wellTemplate(pickUpFields(fieldsOf(later)!, 1_800_000_200))
    expect(out.tags.map((x) => x[0])).toEqual(['version', 'C', 'cores', 'strength', 'placed', 'from', 'status', '-'])
    const cores = wellTemplate(placingFields(at, 0, 8, '1', 1_800_000_000))
    expect(cores.tags.map((x) => x[0])).toEqual(['version', 'C', 'cores', 'strength', 'placed', '-'])
    expect(placedFromWell(cores)).toBe(false)
    expect('fromWell' in fieldsOf(cores)!).toBe(false)
  })
  it('only exactly one ["from", "well"] counts: twice, another value or an extra element is from cores', () => {
    const base = wellTemplate(placingFields(at, 0, 4, '1', 1_800_000_000)).tags
    const withTags = (...extra: string[][]) => ({ tags: [...base.slice(0, 5), ...extra, ['-']] })
    expect(placedFromWell(withTags(['from', 'well']))).toBe(true)
    expect(placedFromWell(withTags(['from', 'well'], ['from', 'well']))).toBe(false)
    expect(placedFromWell(withTags(['from', 'cores']))).toBe(false)
    expect(placedFromWell(withTags(['from', 'well', 'x']))).toBe(false)
  })
})

describe('compiling one, and its blueprint', () => {
  it('is out for everyone: open with no grant, on the production host too', () => {
    expect(WELL_ITEM_RELEASED).toBe(true)
    vi.stubGlobal('location', { hostname: 'www.onosendai.tech', search: '' })
    try { expect(wellItemsOpen()).toBe(true) } finally { vi.unstubAllGlobals() }
  })

  it('closed, nothing of it: the smash yields nothing of it, no blueprint, no name, no card, no codex row, no flare', async () => {
    setWellItemsReleasedForTest(false)
    for (const w of WELL_ITEMS) {
      const { found } = await compile(WELL_RECIPES.get(w.x)!, deps())
      expect(found.some((f) => f.prize.type === 'block' && f.prize.block === w.id), w.name).toBe(false)
      expect(knownName(WELL_RECIPES.get(w.x)!)).toBeNull()
    }
    expect(materialByCard(WELL_CARD_ID)).toBeNull()
    expect(gameGifts().some((g) => g.cardId === WELL_CARD_ID || /^game:well-\d/.test(g.cardId))).toBe(false)
    const held = [{ source: 'game', record: { id: WELL_CARD_ID } }] as unknown as BlueprintCard[]
    expect(cardBuildsOf(held)).toEqual([])
    expect(grantAsked('all')!.some(isWellItem)).toBe(false)
  }, 60_000)

  it('closed, the preview\'s grant opens them on a preview host, never on the production host', () => {
    setWellItemsReleasedForTest(false)
    setWellsGrantForTest(true)
    vi.stubGlobal('location', { hostname: 'www.onosendai.tech', search: '' })
    try { expect(wellItemsOpen()).toBe(false) } finally { vi.unstubAllGlobals() }
    vi.stubGlobal('location', { hostname: 'localhost', search: '' })
    try { expect(wellItemsOpen()).toBe(true) } finally { vi.unstubAllGlobals() }
  })

  it('open, each yields one of its Well, from its own copy, without reading a record; Compiler only', async () => {
    setWellItemsReleasedForTest(true)
    for (const w of WELL_ITEMS) {
      const { found, lookup } = await compile(WELL_RECIPES.get(w.x)!, deps())
      expect(found.map((f) => f.prize), w.name).toEqual([{ type: 'block', block: w.id, count: 1 }])
      expect(isPrize(found[0].prize)).toBe(true)
      expect(found[0].name).toBe(w.name)
      expect(lookup).toBe(w.lookup)
    }
    expect(asked).toEqual([])
    // Five wide: more than a bare hand reaches.
    expect(WELL_RECIPES.get(1)!.size[0]).toBeGreaterThan(BARE_REACH)
  }, 60_000)

  it('ONE blueprint for the six, its middle any Well Core, taught by compiling any Well Core and only then', () => {
    setWellItemsReleasedForTest(true)
    const gifts = gameGifts().filter((g) => g.cardId === WELL_CARD_ID || /^game:well-\d/.test(g.cardId))
    expect(gifts.map((g) => [g.cardId, g.title])).toEqual([[WELL_CARD_ID, 'Gravity Well']])
    const g = gifts[0]
    expect(g.recipe).toBe(WELL_GUIDE)
    expect(g.recipe.cells[2 + 5 * (2 + 5 * 2)]).toBe(WELL_ANY_CORE)
    for (const w of WELL_ITEMS) expect([...WELL_GUIDE.cells].map((v) => (v === WELL_ANY_CORE ? w.core.id : v))).toEqual([...WELL_RECIPES.get(w.x)!.cells])
    // Its stand-in key and lookup: the SHA-256 of "CYBERSPACE_GRAVITY_WELL" and of that.
    expect(g.keyHex).toBe(WELL_CARD_KEY_HEX)
    expect(g.lookup).toBe(WELL_CARD_LOOKUP)
    expect(g.unlock).toEqual({ kind: 'crafted', blocks: WELL_CORES.map((c) => c.id) })
    expect(g.found).toBe('You found the Gravity Well blueprint')
    // Any Well Core collected teaches it, on this device or (collected) on another; the shell's blocks and cores do not.
    for (const w of WELL_ITEMS) expect(giftDue(g, 'a'.repeat(64), { [w.core.id]: 1 }), w.name).toBe(true)
    expect(giftDue(g, 'a'.repeat(64), {})).toBe(false)
    expect(giftDue(g, 'a'.repeat(64), { [CORE_BLOCK]: 32, [COIL]: 6, [COBALTINE]: 20, [CHROMEBLADE]: 90 })).toBe(false)
    expect(unlocked(g.unlock!, { collected: { [WELL_ITEMS[0].id]: 1 }, holdsCard: () => false, counted: () => 0 })).toBe(false)
    expect(gamePrizeName(g.cardId)).toBe('A Well')
    expect(gameNoDeploy({ record: { id: g.cardId } })).toMatch(/its size is the Well Core you set in the middle/)
    expect(gameNoDeploy({ record: { id: g.cardId } })).not.toMatch(/Everyone gets this one/)
    expect(makesOf({ source: 'game', rowKey: `game/${g.cardId}`, record: { id: g.cardId } })).toBe('tools')
    // An object you place, as the Aurora is: the ITEM mark, never MATERIAL.
    expect(blueprintMark({ source: 'game', prizeKind: 'block', record: { id: g.cardId } })).toBe('tool')
    for (const w of WELL_ITEMS) expect(madeAbout(w.id), w.name).toMatch(new RegExp(`gravity well of ${w.x} Singularity core.*ready to place`))
  })

  it('is the spec\'s Gravity Well family: its slot, the cores it takes, the shell, and each fill\'s key and yield (DECK-0010 §8.21)', async () => {
    const V = (await import('../../blueprint/__tests__/fixtures/blueprints-vectors.json')).default as unknown as { families: { gravity_well: { slot: number[]; slot_takes: number[]; shell: number[][]; fills: Array<{ slot: number; key: string; lookup: string; yields: unknown }>; no_fill: Array<{ slot: number; recipe: null }> } } }
    const f = V.families.gravity_well
    expect(f.slot).toEqual([2, 2, 2])
    expect(f.slot_takes).toEqual(WELL_ITEMS.map((w) => w.core.id))
    expect(arrangementFrom(f.shell.map(([x, y, z, id]) => ({ at: [x, y, z] as [number, number, number], id: id === undefined ? 0 : id })))).toEqual(arrangementFrom(blocksOf(WELL_GUIDE).filter((b) => b.id !== WELL_ANY_CORE)))
    for (const [i, w] of WELL_ITEMS.entries()) expect([f.fills[i].slot, f.fills[i].key, f.fills[i].lookup, f.fills[i].yields]).toEqual([w.core.id, w.keyHex, w.lookup, { type: 'block', block: w.id, count: 1 }])
    for (const n of f.no_fill) expect(wellItemOf(n.slot ? withCell(WELL_GUIDE, [2, 2, 2], n.slot) : arrangementFrom(blocksOf(WELL_GUIDE).filter((b) => b.id !== WELL_ANY_CORE))), String(n.slot)).toBeNull()
  })

  it('its guide is told by its picture alone; the six cards it replaced are retired', () => {
    const viewOf = (a: Arrangement) => ({ size: a.size, revealed: new Map([...a.cells].flatMap((v, i): Array<[number, number]> => (v ? [[i, v]] : []))) })
    expect(isWellGuideView(viewOf(WELL_GUIDE))).toBe(true)
    expect(isWellGuideView(viewOf(WELL_RECIPES.get(8)!))).toBe(false)
    expect(isWellCard(WELL_CARD_ID)).toBe(true)
    expect(WELL_CORE_IDS).toEqual(WELL_CORES.map((c) => c.id))
    for (const w of WELL_ITEMS) expect(isRetiredWellCard(`game:well-${w.x}`)).toBe(true)
    expect(isRetiredWellCard(WELL_CARD_ID)).toBe(false)
    expect(isRetiredWellCard('game:well-core-8')).toBe(false)
  })

  it('named and warned about only once its card is held, as a later recipe is', () => {
    setWellItemsReleasedForTest(true)
    const eight = WELL_RECIPES.get(8)!
    expect(gameBuilds().some((b) => /^Well \d/.test(b.name))).toBe(false)
    expect(knownName(eight)).toBeNull()
    const card = { source: 'game', record: { id: WELL_CARD_ID } } as unknown as BlueprintCard
    const known = cardBuildsOf([card])
    // The one card names all six, each by the core in its middle: the cross says COMPILES Well 2, Well 16 ...
    expect(known.map((k) => k.name)).toEqual(WELL_ITEMS.map((w) => w.name))
    for (const w of WELL_ITEMS) expect(knownName(WELL_RECIPES.get(w.x)!, known)).toBe(w.name)
    expect(knownName(wellBuild(CORE_BLOCK), known)).toBeNull()
    expect(toldRecipes(known).some((r) => r.name === 'Well 8')).toBe(true)
    expect(toldRecipes([]).some((r) => /^Well \d/.test(r.name))).toBe(false)
    // A near miss is "a Well" and its middle "a Well Core", never one size.
    const wrong = wellBuild(CORE_BLOCK)
    const read = (x: number, y: number, z: number): number => (x < 0 || y < 0 || z < 0 || x > 4 || y > 4 || z > 4 ? 0 : wrong.cells[cellIndex(wrong.size, x, y, z)])
    const m = nearMiss(read, [0, 2, 2], undefined, known)
    expect(m && nearMissLine(m)).toBe('No Well: a Singularity core where a Well Core goes.')
        // The card a preview gave for one size alone names nothing now.
    expect(cardBuildsOf([{ source: 'game', record: { id: 'game:well-8' } } as unknown as BlueprintCard])).toEqual([])
    void eight
  })
})
