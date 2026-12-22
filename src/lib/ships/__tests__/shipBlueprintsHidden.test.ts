/**
 * On the live site no ship blueprint exists for anybody, whatever they hold (owner, 2026-12-22; lib/ships/shipDef.ts
 * SHIP_BLUEPRINTS_LIVE). Run as production, for a player with every block in the game.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); localStorage.clear() })

/** Every block id there could be, a thousand of each. */
const everything: Record<number, number> = Object.fromEntries(Array.from({ length: 4096 }, (_, i) => [i + 1, 1000]))

async function app(): Promise<{
  ships: typeof import('../shipDef'); gifts: typeof import('../../blueprint/gameBlueprint'); cards: typeof import('../../blueprint/gameCard')
  builds: typeof import('../../blueprint/knownBuilds'); smash: typeof import('../../blueprint/smash'); grant: typeof import('../shipGrant')
}> {
  return {
    ships: await import('../shipDef'), gifts: await import('../../blueprint/gameBlueprint'), cards: await import('../../blueprint/gameCard'),
    builds: await import('../../blueprint/knownBuilds'), smash: await import('../../blueprint/smash'), grant: await import('../shipGrant'),
  }
}
const deps = { known: async () => [], relay: async () => [], remember: () => {}, me: () => '', follows: () => new Set<string>(), muted: () => new Set<string>(), lockHeights: () => [], regionKey: () => null }

const PRODUCTION: Array<[string, () => void]> = [
  ['www.onosendai.tech, even in a dev build, even with ?ship=1', () => { vi.stubGlobal('location', { hostname: 'www.onosendai.tech', search: '?ship=1' }); vi.stubEnv('DEV', true) }],
  ['onosendai.tech', () => { vi.stubGlobal('location', { hostname: 'onosendai.tech', search: '?ship=1' }); vi.stubEnv('DEV', false); vi.stubEnv('VITE_VERCEL_ENV', 'production') }],
  ["a production deployment's own *.vercel.app address", () => { vi.stubGlobal('location', { hostname: 'onosendai-abc123.vercel.app', search: '?ship=1' }); vi.stubEnv('DEV', false); vi.stubEnv('VITE_VERCEL_ENV', 'production') }],
]

describe('on the live site, a player with every block in the game', () => {
  for (const [where, set] of PRODUCTION) {
    it(`is shown, listed and given no ship blueprint: ${where}`, async () => {
      set()
      const a = await app()
      expect(a.ships.SHIP_BLUEPRINTS_LIVE).toBe(false)
      expect(a.ships.shipBlueprintsOpen()).toBe(false)
      expect(a.ships.BLUEPRINT_SHIPS).toEqual([])
      // Not among the game's gifts, so holding a Singularity core (and everything else) raises no card and no NEW BLUEPRINT.
      expect(a.gifts.SHIP_GIFTS).toEqual([])
      expect(a.gifts.holdsTypeOf).toBeTypeOf('function')
      for (const g of a.gifts.GAME_GIFTS) {
        expect(g.prize.type === 'tool' && (g.prize as { tool?: string }).tool === 'ship', g.cardId).toBe(false)
        for (const k of a.ships.SHIP_KINDS) { expect(g.cardId).not.toBe(k.cardId); expect(g.lookup).not.toBe(k.lookup); expect(g.title).not.toBe(k.name) }
      }
      const raised = a.gifts.GAME_GIFTS.filter((g) => a.gifts.holdsTypeOf(g, everything))
      expect(raised.length).toBeGreaterThan(0)
      for (const g of raised) expect(a.ships.shipByCard(g.cardId)).toBeNull()
      // Not listed or ranked among the tool blueprints.
      for (const k of a.ships.SHIP_KINDS) { expect(a.cards.TOOL_CARD_ORDER).not.toContain(k.cardId); expect(a.cards.toolRank(`game/${k.cardId}`)).toBe(-1) }
      // Its blocks are no build the game knows: no name, no COMPILES with a name, no warning before the smash.
      for (const k of a.ships.SHIP_KINDS) {
        expect(a.builds.gameBuilds().some((b) => b.name === k.name)).toBe(false)
        expect(a.builds.knownName(k.recipe)).toBeNull()
        expect(a.builds.toldRecipes([]).some((b) => b.name === k.name)).toBe(false)
      }
      // And smashing them gives nothing special: no ship, no prize of the game's.
      for (const k of a.ships.SHIP_KINDS) {
        const got = await a.smash.compile(k.recipe, deps)
        expect(got.found).toEqual([])
      }
      // `?ship=1` does nothing here.
      expect(a.grant.shipGranted()).toBe(false)
    })
  }

  it('and a ship somebody already holds is still a ship: its kind, its item and its steps are there', async () => {
    PRODUCTION[0][1]()
    const a = await app()
    expect(a.ships.SHIP_KINDS.map((k) => k.id)).toEqual(['skiff'])
    const skiff = a.ships.shipKind('skiff')
    expect(skiff).not.toBeNull()
    expect(a.ships.shipByItem(skiff!.itemId)).toBe(skiff)
    expect(skiff!.steps.length).toBeGreaterThan(1)
  })
})

describe('on a preview build or a local server', () => {
  it('the blueprint is there to build and test', async () => {
    vi.stubGlobal('location', { hostname: 'onosendai-git-x.vercel.app', search: '' }); vi.stubEnv('DEV', false); vi.stubEnv('VITE_VERCEL_ENV', 'preview')
    const a = await app()
    expect(a.ships.shipBlueprintsOpen()).toBe(true)
    expect(a.ships.BLUEPRINT_SHIPS).toEqual(a.ships.SHIP_KINDS)
    expect(a.gifts.SHIP_GIFTS.length).toBe(a.ships.SHIP_KINDS.length)
    const got = await a.smash.compile(a.ships.SHIP_KINDS[0].recipe, deps)
    expect(got.found.map((f) => f.prize)).toEqual([{ type: 'tool', tool: 'ship', ship: 'skiff' }])
  })
  it('the switch alone opens it everywhere, when the owner turns it', async () => {
    PRODUCTION[0][1]()
    const a = await app()
    expect(a.ships.shipBlueprintsOpen(true)).toBe(true)
    expect(a.ships.shipBlueprintsOpen(false)).toBe(false)
  })
})
