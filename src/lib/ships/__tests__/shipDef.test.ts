/**
 * shipDef.test.ts - a ship as an item (lib/ships/shipDef.ts): the Skiff's
 * recipe is the owner's three layers, block for block; its key and lookup
 * are what the format derives from it; building it compiles to the ship and
 * nothing else; its blueprint arrives with a Singularity core; the ship
 * joins the bar once, syncs as a tool made (never a granted one), and the
 * throttle's thumb reads as its table says (lib/ships/throttleDrag.ts).
 */
import { describe, expect, it } from 'vitest'
import { bytesToHex } from '@noble/hashes/utils.js'
import { deriveKey, encodeArrangement, isPrize, lookupOf } from '../../blueprint/format'
import { compile, type SmashDeps } from '../../blueprint/smash'
import { GAME_GIFTS, SHIP_GIFTS } from '../../blueprint/gameBlueprint'
import { TOOL_CARD_ORDER, gamePrizeName, toolName, toolWhat } from '../../blueprint/gameCard'
import { toyGeometryFor, toyModelFor } from '../../blueprint/toyModel'
import { blockName } from '../../terrain/blocks'
import { emptyInventory, isShip, ownsShip, placeable, tidyInventory, withShip, withoutGrantedShips } from '../../terrain/terrainDb'
import { isTool } from '../../terrain/hotbarSlots'
import { deltaOf, emptyDelta, emptyRecord, inventoryFrom, withDelta } from '../../inventoryRecord'
import { SHIP_CRUISE_MAX, SHIP_KINDS, SINGULARITY_CORE, SKIFF, isShipItem, isShipPrize, shipByCard, shipByItem, shipKind, shipOfPrize, shipToolName } from '../shipDef'
import { DETENT_PX, REST_MS, SIDE_DEAD_PX, SIDE_FULL_PX, ThrottleDrag } from '../throttleDrag'
import { FLUID_RUN_SPEED } from '../../fluidWalk'

const deps: SmashDeps = { known: async () => [], relay: async () => null, remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null }

describe('the Skiff', () => {
  it('is the owner\'s three layers: 9 wide, 3 tall, 8 long, 46 blocks', () => {
    expect(SKIFF.recipe.size).toEqual([9, 3, 8])
    const counts: Record<string, number> = {}
    for (const id of SKIFF.recipe.cells) if (id) counts[blockName(id)] = (counts[blockName(id)] ?? 0) + 1
    expect(counts).toEqual({ Rustband: 14, 'Canopy glass': 10, Frostshale: 8, Umberslate: 4, Cobaltine: 4, Rimeglass: 3, Magmaflow: 2, 'Singularity core': 1 })
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(46)
    // One core, in the middle layer, on the centre line.
    const at = SKIFF.recipe.cells.indexOf(SINGULARITY_CORE)
    expect([at % 9, Math.floor(at / 72)]).toEqual([4, 1])
  })

  it('has the key and the lookup the format derives from its blocks', async () => {
    const key = await deriveKey(encodeArrangement(SKIFF.recipe))
    expect(bytesToHex(key)).toBe(SKIFF.keyHex)
    expect(await lookupOf(key)).toBe(SKIFF.lookup)
  }, 60_000)

  it('built, compiles to the ship and nothing else; one block off, it does not', async () => {
    const got = await compile(SKIFF.recipe, deps)
    expect(got.found.map((f) => f.prize)).toEqual([{ type: 'tool', tool: 'ship', ship: 'skiff' }])
    expect(got.lookup).toBe(SKIFF.lookup)
    expect(got.found[0].name).toBe('The Skiff')
    const cells = SKIFF.recipe.cells.slice()
    cells[cells.indexOf(SINGULARITY_CORE)] = 12
    expect((await compile({ ...SKIFF.recipe, cells }, deps)).found.some((f) => isShipPrize(f.prize))).toBe(false)
  }, 60_000)

  it('its prize is a prize, named and described, with a toy made from its recipe', () => {
    const prize = { type: 'tool', tool: 'ship', ship: 'skiff' } as const
    expect(isPrize(prize)).toBe(true)
    expect(isPrize({ type: 'tool', tool: 'ship' })).toBe(false)
    expect(shipOfPrize(prize)).toBe(SKIFF)
    expect(toolName(prize)).toBe('The Skiff')
    expect(toolWhat(prize)).toContain('tap its slot to get in')
    expect(gamePrizeName(SKIFF.cardId)).toBe('The Skiff')
    expect(toyModelFor(prize)).toBeNull()
    const g = toyGeometryFor(prize)!()
    // 46 cubes of 12 triangles.
    expect(g.positions.length).toBe(46 * 36 * 3)
  })

  it('its blueprint is one of the game\'s, due once you hold a Singularity core', () => {
    expect(SHIP_GIFTS).toHaveLength(SHIP_KINDS.length)
    const gift = GAME_GIFTS.find((g) => g.cardId === SKIFF.cardId)!
    expect(gift.types).toEqual([SINGULARITY_CORE])
    expect(gift.recipe).toBe(SKIFF.recipe)
    expect(gift.lookup).toBe(SKIFF.lookup)
    expect(TOOL_CARD_ORDER).toContain(SKIFF.cardId)
    expect(new Set(GAME_GIFTS.map((g) => g.cardId)).size).toBe(GAME_GIFTS.length)
    expect(new Set(GAME_GIFTS.map((g) => g.lookup)).size).toBe(GAME_GIFTS.length)
  })

  it('its numbers keep the shape the owner gave: stationary, three steps faster than a run, then the afterburner', () => {
    expect(SKIFF.steps).toHaveLength(4)
    expect(SKIFF.steps[0]).toBe(0)
    expect(SKIFF.steps[1]).toBeGreaterThan(FLUID_RUN_SPEED)
    for (let i = 1; i < SKIFF.steps.length; i++) expect(SKIFF.steps[i]).toBeGreaterThan(SKIFF.steps[i - 1])
    expect(SKIFF.burn).toBeGreaterThan(SKIFF.steps[3])
    expect(SHIP_CRUISE_MAX).toBe(SKIFF.steps[3])
  })

  it('is found by its id, its item and its card', () => {
    expect(shipKind('skiff')).toBe(SKIFF)
    expect(shipByItem(SKIFF.itemId)).toBe(SKIFF)
    expect(shipByCard(SKIFF.cardId)).toBe(SKIFF)
    expect(isShipItem(SKIFF.itemId)).toBe(true)
    for (const id of [0, 1, 196, 255, 1000, 1001, 1002, 1003]) expect(isShipItem(id)).toBe(false)
  })
})

describe('a ship in the inventory', () => {
  it('joins the bar in the first empty slot, once, and is a tool that places nothing', () => {
    const inv = withShip({ ...emptyInventory(), hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], counts: { 5: 3 } }, SKIFF)
    expect(inv.hotbar[1]).toBe(SKIFF.itemId)
    expect(inv.ships).toEqual({ skiff: 'made' })
    expect(withShip(inv, SKIFF)).toBe(inv)
    expect(isShip(inv.hotbar[1])).toBe(true)
    expect(isTool(inv.hotbar[1])).toBe(true)
    expect(ownsShip(inv, 'skiff')).toBe(true)
    expect(placeable({ ...inv, slot: 1 })).toBeNull()
  })

  it('made beats granted, and taking the grant away leaves a made ship alone', () => {
    const granted = withShip(emptyInventory(), SKIFF, 'granted')
    expect(granted.ships).toEqual({ skiff: 'granted' })
    const gone = withoutGrantedShips(granted)
    expect(gone.ships).toBeUndefined()
    expect(gone.hotbar).not.toContain(SKIFF.itemId)
    const made = withShip(granted, SKIFF, 'made')
    expect(made.ships).toEqual({ skiff: 'made' })
    expect(withoutGrantedShips(made)).toBe(made)
  })

  it('a kept inventory keeps a made ship, and drops a ship\'s slot nobody owns', () => {
    const kept = tidyInventory({ counts: {}, hotbar: [SKIFF.itemId, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0, ships: { skiff: 'made' } })
    expect(kept.ships).toEqual({ skiff: 'made' })
    expect(kept.hotbar[0]).toBe(SKIFF.itemId)
    const stray = tidyInventory({ counts: {}, hotbar: [SKIFF.itemId, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 })
    expect(stray.hotbar).not.toContain(SKIFF.itemId)
  })

  it('syncs as a tool made, under the grow-only tools the record already has; a granted ship never syncs', () => {
    const made = deltaOf(emptyInventory(), withShip(emptyInventory(), SKIFF, 'made'))
    expect(made.tools).toEqual([shipToolName(SKIFF)])
    expect(emptyDelta(made)).toBe(false)
    expect(emptyDelta(deltaOf(emptyInventory(), withShip(emptyInventory(), SKIFF, 'granted')))).toBe(true)
    const rec = withDelta(emptyRecord(), 'dev1', made, 1000)
    expect(rec.tools.ship_skiff).toBe(1000)
    // Another device reads the record: the ship is its own, on its bar.
    const there = inventoryFrom(emptyInventory(), rec)
    expect(there.ships).toEqual({ skiff: 'made' })
    expect(there.hotbar).toContain(SKIFF.itemId)
  })
})

describe('a thumb on the throttle', () => {
  const up = (n: number): number => -n * DETENT_PX
  it('a detent up or down is a step, kept inside the steps', () => {
    const d = new ThrottleDrag(1, 3, 0)
    expect(d.move(0, up(1), 10)).toMatchObject({ step: 2, burn: false, reverse: false })
    expect(d.move(0, up(2), 20)).toMatchObject({ step: 3, burn: false })
    expect(d.move(0, up(-1), 30)).toMatchObject({ step: 0, reverse: false })
    // A hard pull back from a step is all stop, never back thrust.
    expect(d.move(0, up(-4), 40)).toMatchObject({ step: 0, reverse: false })
  })

  it('past the top is the afterburner while held, and letting go is the step it last rested on', () => {
    const flick = new ThrottleDrag(1, 3, 0)
    const top = flick.move(0, up(3), 50)
    expect(top).toMatchObject({ burn: true, step: 1 })
    expect(flick.end(top)).toBe(1)
    // Resting on a step on the way makes that step the one to go back to.
    const slow = new ThrottleDrag(1, 3, 0)
    slow.move(0, up(2), 100)
    slow.move(0, up(2), 100 + REST_MS)
    const burn = slow.move(0, up(3), 200 + REST_MS)
    expect(burn).toMatchObject({ burn: true, step: 3 })
    expect(slow.end(burn)).toBe(3)
    // Back down out of the afterburner without lifting: a step again.
    expect(slow.move(0, up(1), 300 + REST_MS)).toMatchObject({ burn: false, step: 2 })
  })

  it('from a standstill, pulled back is back thrust while held, and letting go is stationary', () => {
    const d = new ThrottleDrag(0, 3, 0)
    const back = d.move(0, up(-1), 10)
    expect(back).toMatchObject({ reverse: true, step: 0, burn: false })
    expect(d.end(back)).toBe(0)
  })

  it('sideways past the dead zone is the side thrusters, as far as pushed', () => {
    const d = new ThrottleDrag(2, 3, 0)
    expect(d.move(SIDE_DEAD_PX - 1, 0, 10).side).toBe(0)
    expect(d.move(SIDE_FULL_PX, 0, 20)).toMatchObject({ side: 1, step: 2 })
    expect(d.move(-SIDE_FULL_PX * 2, 0, 30).side).toBe(-1)
    const half = d.move(-(SIDE_DEAD_PX + (SIDE_FULL_PX - SIDE_DEAD_PX) / 2), 0, 40).side
    expect(half).toBeCloseTo(-0.5, 6)
  })
})

describe('the two halves of the Skiff', () => {
  it('the look side\'s blocks are the recipe\'s, block for block', async () => {
    const { FIRST_SHIP_BLOCKS, FIRST_SHIP_SEAT, FIRST_SHIP_CORE } = await import('../look/firstShip')
    const min = [0, 1, 2].map((a) => Math.min(...FIRST_SHIP_BLOCKS.map((b) => b[a])))
    const [sx, , sz] = SKIFF.recipe.size
    const cells = new Uint16Array(SKIFF.recipe.cells.length)
    for (const [x, y, z, id] of FIRST_SHIP_BLOCKS) cells[(x - min[0]) + (z - min[2]) * sx + (y - min[1]) * sx * sz] = id
    expect(Array.from(cells)).toEqual(Array.from(SKIFF.recipe.cells))
    // The seat is the empty cell in front of the core.
    const at = (p: readonly [number, number, number]): number => SKIFF.recipe.cells[(p[0] - min[0]) + (p[2] - min[2]) * sx + (p[1] - min[1]) * sx * sz]
    expect(at(FIRST_SHIP_CORE)).toBe(SINGULARITY_CORE)
    expect(at(FIRST_SHIP_SEAT)).toBe(0)
  })

  it('the flight is handed to the look in its own shape, a turn to the right as its negative', async () => {
    const { toLookState } = await import('../looks')
    const { makeShipFlightState } = await import('../look/shipFlightState')
    const out = toLookState(makeShipFlightState(1), { seated: true, kind: 'skiff', step: 2, speed: 20, asked: 24, top: 64, burn: 0.5, yawRate: 1.5, pitchRate: 0.2, strafe: -1, lift: 1, reverse: false, fuel: 0.5, fuelLow: false, fuelEmpty: false, thrustShare: 1 }, SKIFF.steps)
    expect(out).toMatchObject({ seated: true, step: 2, speed: 20, speedAsked: 24, topSpeed: 64, burn: 0.5, yawRate: -1.5, pitchRate: 0.2, strafe: -1, lift: 1, steps: SKIFF.steps, fuel: 0.5, fuelLow: false, fuelEmpty: false, parked: false, brake: 0 })
  })
})
