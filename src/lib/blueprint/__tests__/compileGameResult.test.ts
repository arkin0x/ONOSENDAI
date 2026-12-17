/**
 * compileGameResult.test.ts - the owner on the live site, 2026-12-17: "when i go to compile the swarm pod or the
 * missiles, it says "unknown result". Shouldn't it tell me if I have the blueprint that it's correct? Also the missile
 * model does not show up in the prize bubble floating in front of me after I compile it."
 *
 * The smash compiled both (smash.ts compile knows their recipes), but the preview's list of the game's builds
 * (knownBuilds.ts GAME_BUILDS) still named only the Compiler and the Quarry Charge, so a Swarm Pod or a Missile built
 * right said UNKNOWN RESULT. And the prize toy had no model for the missiles (toyModel.ts). Every game gift's recipe
 * built right now says COMPILES and its card's name, and every game tool's toy shows something.
 */

import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { GAME_GIFTS, MISSILE_GIFT, POD_GIFT } from '../gameBlueprint'
import { knownName } from '../knownBuilds'
import { smashPreview } from '../smashPreview'
import { smashAsk } from '../smashConfirm'
import { cellAt, type Arrangement } from '../format'
import { flareRecipeOf } from '../../flare/flareRecipe'
import { COBALTINE } from '../recipes'
import { toyGeometryFor, toyModelFor } from '../toyModel'
import { MISSILE_CARD_ID, gamePrizeName, isFlarePrize } from '../gameCard'
import { prizeName } from '../../../store/usePrizePick'
import { missileGeometry } from '../../swarm/missileModel'

/** An arrangement built in the open, its corner at (10, 10, 10), every other cell air. */
function built(a: Arrangement): { read: (x: number, y: number, z: number) => number; cells: Array<[number, number, number]> } {
  const at = new Map<string, number>()
  const cells: Array<[number, number, number]> = []
  a.cells.forEach((id, i) => {
    if (!id) return
    const [x, y, z] = cellAt(a.size, i)
    at.set(`${10 + x},${10 + y},${10 + z}`, id)
    cells.push([10 + x, 10 + y, 10 + z])
  })
  return { read: (x, y, z) => at.get(`${x},${y},${z}`) ?? 0, cells }
}

describe('a game recipe built right says so before the smash', () => {
  it('every game gift but the flare (whose centre is any block) is named by its card', () => {
    for (const g of GAME_GIFTS) {
      if (g.hidePrize) continue
      expect(knownName(g.recipe), g.title).toBe(g.title)
    }
    expect(knownName(flareRecipeOf(COBALTINE))).toBe('The Beacon Flare')
  })

  it('the Swarm Pod and the Missile say COMPILES and their names from every block, with the Compiler, and nothing is asked', () => {
    for (const g of [POD_GIFT, MISSILE_GIFT]) {
      const { read, cells } = built(g.recipe)
      const labels = new Set(cells.map((c) => smashPreview(read, c, false)!.label))
      expect([...labels], g.title).toEqual([`COMPILES: ${g.title}`])
      for (const c of cells) expect(smashAsk(read, c, false)).toBeNull()
    }
  })
})

describe('every game tool prize has a toy that shows something', () => {
  it('a model (the Compiler, the Tri-Pack, the Hex Hive), the flare drawn from its block, or the missile', () => {
    for (const g of GAME_GIFTS) {
      const p = g.prize
      if (p.type !== 'tool') continue
      if (isFlarePrize(p)) continue
      expect(toyModelFor(p) !== null || toyGeometryFor(p) !== null, g.title).toBe(true)
    }
  })

  it("the missiles' toy is the swarm's own dart, nose up (the card's prize)", () => {
    const read = toyGeometryFor(MISSILE_GIFT.prize as { type: 'tool'; tool: string })
    expect(read).toBe(missileGeometry)
    const g = read!()
    expect(g.positions.length).toBeGreaterThan(0)
    expect(g.colors.length).toBe(g.positions.length)
  })

  it("the missiles' bubble is named as their card's PRIZE line: 50 Missiles (owner: the model, \"but x50\")", () => {
    const toy = { prize: MISSILE_GIFT.prize as { type: 'tool'; tool: string; count: number }, name: 'Missiles' }
    expect(prizeName(toy)).toBe('50 Missiles')
    expect(prizeName(toy)).toBe(gamePrizeName(MISSILE_CARD_ID))
    // The rest keep their names.
    expect(prizeName({ prize: POD_GIFT.prize as { type: 'tool'; tool: string }, name: 'x' })).toBe('The Swarm Pod')
  })
})
