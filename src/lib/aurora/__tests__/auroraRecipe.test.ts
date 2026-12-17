/**
 * auroraRecipe.test.ts - the Aurora's game recipe (DECK-0010 §8.7): the spec's 22 blocks, its key and lookup by the
 * real derivation and as the spec's vectors give them; it compiles bare-handed into one Aurora, from the client's own
 * copy; turned about Y it is the same, upside down it compiles nothing; its card is due on holding any of its blocks.
 */

import { describe, expect, it } from 'vitest'
import { arrangementFrom, type Cell } from '../../blueprint/arrangement'
import { sameArrangement } from '../../blueprint/recipes'
import { compile, smashGroup, type SmashDeps } from '../../blueprint/smash'
import { AURORA_CARD_ID, AURORA_NAME, gameNoDeploy, isAuroraPrize, toolName, toolWhat } from '../../blueprint/gameCard'
import { AURORA_GIFT, GAME_GIFTS, holdsTypeOf } from '../../blueprint/gameBlueprint'
import { isPrize } from '../../blueprint/format'
import { keyOf } from '../../blueprint/keyClient'
import { bytesToHex } from '../../events'
import { AURORA_KEY_HEX, AURORA_LOOKUP, AURORA_RECIPE, AURORA_TYPES, AURORIC, DRIFTSILT, GLOWCORE, PRISMITE, RIMEGLASS } from '../auroraRecipe'
import vectors from '../../blueprint/__tests__/fixtures/blueprints-vectors.json'

type Cell4 = [number, number, number, number]
const arr = (cells: readonly Cell4[]) => arrangementFrom(cells.map(([x, y, z, id]) => ({ at: [x, y, z] as const, id })))!
const vec = (name: string) => (vectors.arrangements as unknown as Array<{ name: string; cells: Cell4[]; key: string; lookup: string }>).find((a) => a.name === name)!

const deps = (): SmashDeps => ({
  known: async () => [], relay: async () => null, remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})

function world(cells: readonly Cell4[]): (x: number, y: number, z: number) => number {
  const m = new Map(cells.map(([x, y, z, id]) => [`${x},${y},${z}`, id]))
  return (x, y, z) => m.get(`${x},${y},${z}`) ?? 0
}

describe('the Aurora recipe (DECK-0010 §8.7)', () => {
  it('is the spec\'s 22 blocks: Driftsilt round a Glowcore, Rimeglass round the Auroric, Prismite on the top corners', () => {
    expect([DRIFTSILT, PRISMITE, RIMEGLASS, GLOWCORE, AURORIC]).toEqual([3, 8, 10, 42, 194])
    expect(AURORA_RECIPE.size).toEqual([3, 3, 3])
    expect(AURORA_RECIPE.cells.filter(Boolean)).toHaveLength(22)
    const v = vec('aurora')
    expect(sameArrangement(AURORA_RECIPE, arr(v.cells))).toBe(true)
    expect(v.key).toBe(AURORA_KEY_HEX)
    expect(v.lookup).toBe(AURORA_LOOKUP)
    expect([...AURORA_TYPES].sort((a, b) => a - b)).toEqual([3, 8, 10, 42, 194])
  })

  it('its key and lookup are the spec\'s, by the real derivation', async () => {
    const k = await keyOf(AURORA_RECIPE)
    expect(bytesToHex(k.key)).toBe(AURORA_KEY_HEX)
    expect(k.lookup).toBe(AURORA_LOOKUP)
  }, 60_000)

  it('turned about Y it is the same arrangement; upside down it is another, and compiles nothing', async () => {
    expect(sameArrangement(arr(vec('aurora-turned').cells), AURORA_RECIPE)).toBe(true)
    const down = vec('aurora-upside-down')
    expect(sameArrangement(arr(down.cells), AURORA_RECIPE)).toBe(false)
    const out = await compile(arr(down.cells), deps())
    expect(out.lookup).toBe(down.lookup)
    expect(out.found).toEqual([])
  }, 60_000)

  it('struck bare-handed on its Prismite, the spec\'s gather: one Aurora, the game\'s own, never a record\'s', async () => {
    const g0 = (vectors.gather as unknown as Array<{ name: string; world: Cell4[]; hit: Cell; lookup: string }>).find((g) => g.name === 'aurora-bare')!
    const g = smashGroup(world(g0.world), g0.hit, true)
    expect(g.isolated).toBe(true)
    expect(sameArrangement(g.arrangement!, AURORA_RECIPE)).toBe(true)
    const out = await compile(g.arrangement!, deps())
    expect(out.lookup).toBe(g0.lookup)
    expect(out.found).toHaveLength(1)
    expect(out.found[0]).toMatchObject({ prize: { type: 'tool', tool: 'aurora' }, name: AURORA_NAME, maker: 'game', record: null, lookup: AURORA_LOOKUP })
  })

  it('its prize and words', () => {
    const p = { type: 'tool', tool: 'aurora' }
    expect(isPrize(p)).toBe(true)
    expect(isAuroraPrize(p)).toBe(true)
    expect(toolName(p)).toBe('The Aurora')
    expect(toolWhat(p)).toMatch(/sky of the room you stand in/)
    expect(gameNoDeploy({ record: { id: AURORA_CARD_ID } })).toMatch(/Aurora/)
  })

  it('its card is due on holding any one of its five blocks, and no other', () => {
    expect(GAME_GIFTS).toContain(AURORA_GIFT)
    for (const t of [DRIFTSILT, PRISMITE, RIMEGLASS, GLOWCORE, AURORIC]) expect(holdsTypeOf(AURORA_GIFT, { [t]: 1 })).toBe(true)
    expect(holdsTypeOf(AURORA_GIFT, { 2: 5, 40: 1 })).toBe(false)
    expect(holdsTypeOf(AURORA_GIFT, { [DRIFTSILT]: 0 })).toBe(false)
  })
})

describe('the Aurora\'s toy (lib/aurora/auroraModel.ts)', () => {
  it('is its own crystal, solid, every face on its vertices, made once', async () => {
    const { auroraModel } = await import('../auroraModel')
    const m = auroraModel()
    expect(m.name).toBe('The Aurora')
    expect(m.mode).toBe('solid')
    expect(m.faces.length).toBeGreaterThan(0)
    expect(m.faces.flat().every((i) => i >= 0 && i < m.vertices.length)).toBe(true)
    expect(auroraModel()).toBe(m)
  })
})
