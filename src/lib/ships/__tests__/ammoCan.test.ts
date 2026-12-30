/**
 * ammoCan.test.ts - Brawler slice 3, the Ammo Can (coordinator, 2026-12-29; lib/ships/ammoCan.ts):
 * - its recipe: six blocks of cheap, common materials that read as a can, its key by the real derivation; one can from
 *   a compile in either hand; mirrored, nothing;
 * - its blueprint: due once you own a ship with a gatling (a preview's grant too), and named only for whoever holds it;
 * - the item: a count in the bag, synced as `ammo_can`; a can opens by itself as the rounds run out, 500 rounds more,
 *   the can and its rounds in one change, carried to your other devices;
 * - its model: a can, not a block, with a belt of rounds out of its side.
 * No nostr event is sent: nothing here publishes.
 */

import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

// The preview's host (lib/blueprint/devGrant.ts): a test has no location, which reads as production.
vi.mock('../../blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../blueprint/devGrant')>()), previewHost: () => true }))

import { AMMO_CAN_CARD_ID, AMMO_CAN_KEY_HEX, AMMO_CAN_LOOKUP, AMMO_CAN_NAME, AMMO_CAN_RECIPE, AMMO_CAN_ROUNDS } from '../ammoCan'
import { ammoCanGeometry, BELT_ROUNDS } from '../ammoCanModel'
import { BRAWLER, SAILFIN } from '../shipDef'
import { arrangementFrom, type Cell } from '../../blueprint/arrangement'
import { sameArrangement } from '../../blueprint/recipes'
import { compile, compiles, smashGroup, type SmashDeps } from '../../blueprint/smash'
import { keyOf } from '../../blueprint/keyClient'
import { bytesToHex } from '../../events'
import { isPrize } from '../../blueprint/format'
import { TOOL_CARD_ORDER, gameNoDeploy, gamePrizeName, gameRequires, toolName, toolWhat } from '../../blueprint/gameCard'
import { CARD_BUILDS, gameBuilds, knownName } from '../../blueprint/knownBuilds'
import { AMMO_CAN_GIFT, gameGifts } from '../../blueprint/gameBlueprint'
import { toyGeometryFor, toyModelFor } from '../../blueprint/toyModel'
import { blockName, isMade } from '../../terrain/blocks'
import { rareTierOf } from '../../sfxFiles'
import { ammoCansHeld, emptyInventory, openedCan, roundsHeld, withAmmoCans, withShip, type Inventory } from '../../terrain/terrainDb'
import { AMMO_CAN, ROUNDS, deltaOf, emptyRecord, heldAfter, inventoryFrom, withDelta } from '../../inventoryRecord'
import { useTerrain } from '../../../store/useTerrain'

const deps: SmashDeps = { known: async () => [], relay: async () => [], remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null }
const blocks = Array.from(AMMO_CAN_RECIPE.cells).flatMap((id, i) => {
  const [sx, , sz] = AMMO_CAN_RECIPE.size
  return id ? [{ at: [i % sx, Math.floor(i / (sx * sz)), Math.floor(i / sx) % sz] as Cell, id }] : []
})

describe('the recipe (coordinator, 2026-12-29)', () => {
  it('six blocks, one deep: four Hullplate the case, a Coil the feed out of its side, a Strut the handle on top', () => {
    expect(AMMO_CAN_RECIPE.size).toEqual([3, 3, 1])
    expect(blocks).toHaveLength(6)
    const n: Record<string, number> = {}
    for (const b of blocks) n[blockName(b.id)] = (n[blockName(b.id)] ?? 0) + 1
    expect(n).toEqual({ Hullplate: 4, Coil: 1, Strut: 1 })
    // Every block a cheap made material, none rare.
    for (const b of blocks) { expect(isMade(b.id)).toBe(true); expect(rareTierOf(b.id), blockName(b.id)).toBe(-1) }
    // The handle stands over the middle, the feed beside the case's upper half.
    expect(blocks.find((b) => blockName(b.id) === 'Strut')!.at).toEqual([1, 2, 0])
    expect(blocks.find((b) => blockName(b.id) === 'Coil')!.at).toEqual([2, 1, 0])
  })

  it('its key and lookup, by the real derivation', async () => {
    const k = await keyOf(AMMO_CAN_RECIPE)
    expect([bytesToHex(k.key), k.lookup]).toEqual([AMMO_CAN_KEY_HEX, AMMO_CAN_LOOKUP])
  }, 60_000)

  it('one can struck at any block, bare-handed or with the Compiler; mirrored, none', async () => {
    const world = (list: typeof blocks) => { const m = new Map(list.map((b) => [b.at.map((v) => v + 9).join(), b.id])); return (x: number, y: number, z: number): number => m.get(`${x},${y},${z}`) ?? 0 }
    for (const bare of [true, false]) for (const b of blocks) {
      const g = smashGroup(world(blocks), [b.at[0] + 9, b.at[1] + 9, b.at[2] + 9], bare)
      expect(sameArrangement(g.arrangement!, AMMO_CAN_RECIPE)).toBe(true)
      expect(compiles(g.arrangement)).toBe(true)
    }
    expect((await compile(AMMO_CAN_RECIPE, deps)).found).toEqual([{ prize: { type: 'tool', tool: 'ammo-can', count: 1 }, name: AMMO_CAN_NAME, maker: 'game', lookup: AMMO_CAN_LOOKUP, record: null }])
    const mirrored = arrangementFrom(blocks.map((b) => ({ at: [2 - b.at[0], b.at[1], b.at[2]] as Cell, id: b.id })))!
    expect((await compile(mirrored, deps)).found).toEqual([])
  }, 60_000)

  it('its words: the card, the prize line, what it needs, its place right after the missiles', () => {
    const p = { type: 'tool', tool: 'ammo-can', count: 1 }
    expect(isPrize(p)).toBe(true)
    expect([toolName(p), gamePrizeName(AMMO_CAN_CARD_ID)]).toEqual([AMMO_CAN_NAME, AMMO_CAN_NAME])
    expect(toolWhat(p)).toContain(`${AMMO_CAN_ROUNDS} gatling rounds`)
    expect(gameNoDeploy({ record: { id: AMMO_CAN_CARD_ID } })).toContain('opens by itself')
    // Whatever ship has a gatling: today the Brawler, read from the ship table, never named in the code.
    expect(gameRequires(AMMO_CAN_CARD_ID)).toBe(BRAWLER.name)
    expect(TOOL_CARD_ORDER.indexOf(AMMO_CAN_CARD_ID)).toBe(TOOL_CARD_ORDER.indexOf('game:missile-battery') + 1)
  })

  it('named only once its card is held: in CARD_BUILDS, not in the public list', () => {
    expect(CARD_BUILDS.some((b) => b.cardId === AMMO_CAN_CARD_ID && sameArrangement(b.arrangement, AMMO_CAN_RECIPE))).toBe(true)
    expect(gameBuilds().some((b) => sameArrangement(b.arrangement, AMMO_CAN_RECIPE))).toBe(false)
    expect(knownName(AMMO_CAN_RECIPE)).toBeNull()
  })
})

describe('its blueprint', () => {
  afterEach(() => { useTerrain.setState({ inventory: emptyInventory() }) })

  it('is listed where the Brawler is out, and due once you own a ship with a gatling, a preview grant too; a Sailfin is not one', () => {
    expect(gameGifts()).toContain(AMMO_CAN_GIFT)
    const me = 'c'.repeat(64)
    useTerrain.setState({ inventory: emptyInventory() })
    expect(AMMO_CAN_GIFT.due!(me, {})).toBe(false)
    useTerrain.setState({ inventory: withShip(emptyInventory(), SAILFIN, 'made') })
    expect(AMMO_CAN_GIFT.due!(me, {})).toBe(false)
    useTerrain.setState({ inventory: withShip(emptyInventory(), BRAWLER, 'granted') })
    expect(AMMO_CAN_GIFT.due!(me, {})).toBe(true)
    useTerrain.setState({ inventory: withShip(emptyInventory(), BRAWLER, 'made') })
    expect(AMMO_CAN_GIFT.due!(me, {})).toBe(true)
  })
})

describe('the item: a count in the bag, opened by itself as the rounds run out', () => {
  afterEach(() => { useTerrain.setState({ inventory: emptyInventory() }) })
  const withRoundsNow = (inv: Inventory, rounds: number): Inventory => ({ ...inv, rounds, testRounds: 0 })

  it('a can opened is one fewer and 500 rounds more, in one change; none held, nothing changes', () => {
    const inv = withAmmoCans(withRoundsNow(emptyInventory(), 3), 2)
    const out = openedCan(inv, AMMO_CAN_ROUNDS)
    expect([ammoCansHeld(out), out.rounds]).toEqual([1, 503])
    expect(openedCan(withAmmoCans(emptyInventory(), 0), AMMO_CAN_ROUNDS).rounds).toBeUndefined()
  })

  it('FIRE spends the rounds, then opens a can and goes on; with no can it stops at none', () => {
    useTerrain.setState({ inventory: withAmmoCans(withRoundsNow(emptyInventory(), 2), 1) })
    const s = () => useTerrain.getState()
    expect(s().spendRounds(1)).toBe(1)
    expect([roundsHeld(s().inventory), ammoCansHeld(s().inventory)]).toEqual([1, 1])
    // Three asked with one left: the can opens first, and all three leave.
    expect(s().spendRounds(3)).toBe(3)
    expect([roundsHeld(s().inventory), ammoCansHeld(s().inventory)]).toEqual([AMMO_CAN_ROUNDS - 2, 0])
    expect(s().spendRounds(AMMO_CAN_ROUNDS)).toBe(AMMO_CAN_ROUNDS - 2)
    expect(s().spendRounds(1)).toBe(0)
    expect(roundsHeld(s().inventory)).toBe(0)
  })

  it('a can is never opened while rounds are left for the shot', () => {
    useTerrain.setState({ inventory: withAmmoCans(withRoundsNow(emptyInventory(), 40), 3) })
    useTerrain.getState().spendRounds(20)
    expect([roundsHeld(useTerrain.getState().inventory), ammoCansHeld(useTerrain.getState().inventory)]).toEqual([20, 3])
  })

  it('cans made are gained; carried to your other devices, opened on one, the other holds the same', () => {
    useTerrain.setState({ inventory: withRoundsNow(withShip(emptyInventory(), BRAWLER, 'made'), 0) })
    useTerrain.getState().gainAmmoCans(2)
    const made = useTerrain.getState().inventory
    expect(ammoCansHeld(made)).toBe(2)
    let r = withDelta(emptyRecord(), 'phone', deltaOf(emptyInventory(), made), 100)
    const opened = openedCan(made, AMMO_CAN_ROUNDS)
    const d = deltaOf(made, opened)
    // One change: a can spent and its rounds gained together.
    expect([d.spend[AMMO_CAN], d.add[ROUNDS]]).toEqual([1, AMMO_CAN_ROUNDS])
    r = withDelta(r, 'phone', d, 101)
    const other = inventoryFrom(emptyInventory(), r)
    expect([other.ammoCans, other.rounds]).toEqual([1, AMMO_CAN_ROUNDS])
    expect(AMMO_CAN).toBe('ammo_can')
    // After a change here, the rounds and the cans are shown as the totals say, never as a block's count.
    const after = heldAfter(opened, r, d)
    expect([after.ammoCans, after.rounds]).toEqual([1, AMMO_CAN_ROUNDS])
    expect(Object.keys(after.counts).every((k) => /^\d+$/.test(k))).toBe(true)
  })
})

describe('its model (NOT BLOCK WORLD)', () => {
  it('stands as a geometry made in code, the prize toy, the card and the bag alike', () => {
    expect(toyModelFor({ type: 'tool', tool: 'ammo-can' })).toBeNull()
    expect(toyGeometryFor({ type: 'tool', tool: 'ammo-can' })).toBe(ammoCanGeometry)
  })

  it('a can, not a box: many faces, its belt of rounds out past the side, taller with its handle than a cube is', () => {
    const g = ammoCanGeometry()
    expect(g.positions.length % 9).toBe(0)
    expect(g.colors.length).toBe(g.positions.length)
    expect(g.positions.length / 9).toBeGreaterThan(600)
    const xs: number[] = [], ys: number[] = []
    for (let i = 0; i < g.positions.length; i += 3) { xs.push(g.positions[i]); ys.push(g.positions[i + 1]) }
    // The belt reaches well out of the case's right side (the case is 0.42 from the middle).
    expect(Math.max(...xs)).toBeGreaterThan(0.42 + BELT_ROUNDS * 0.08)
    expect(Math.min(...ys)).toBeCloseTo(0, 5)
    // Every triangle has some area and faces somewhere (no degenerate slivers).
    for (let i = 0; i < g.positions.length; i += 9) {
      const p = g.positions
      const ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2]
      expect(Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)).toBeGreaterThan(0)
    }
  })
})
