/**
 * shipDef.test.ts - a ship as an item (lib/ships/shipDef.ts): the Skiff's
 * recipe is the owner's three layers, block for block; its key and lookup
 * are what the format derives from it; building it compiles to the ship and
 * nothing else; its blueprint arrives with a Singularity core; the ship
 * joins the bar once, syncs as a tool made (never a granted one), and the
 * throttle's thumb reads as its table says (lib/ships/throttleDrag.ts).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isPrize } from '../../blueprint/format'
import { GAME_GIFTS, SHIP_GIFTS } from '../../blueprint/gameBlueprint'
import { TOOL_CARD_ORDER, toolName, toolWhat } from '../../blueprint/gameCard'
import { toyGeometryFor, toyModelFor } from '../../blueprint/toyModel'
import { emptyInventory, isShip, ownsShip, placeable, tidyInventory, withShip, withoutGrantedShips } from '../../terrain/terrainDb'
import { isTool } from '../../terrain/hotbarSlots'
import { deltaOf, emptyDelta, emptyRecord, inventoryFrom, withDelta } from '../../inventoryRecord'
import { setShipReleasedForTest } from '../released'
import { BLUEPRINT_SHIPS, BRAWLER, HORNET, HORNET_PAINTED, SAILFIN, SHIP_CRUISE_MAX, SHIP_KINDS, SKIFF, isShipItem, isShipPrize, shipByCard, shipByItem, shipKind, shipOfPrize, shipToolName } from '../shipDef'
import { DETENT_PX, REST_MS, SIDE_DEAD_PX, SIDE_FULL_PX, ThrottleDrag } from '../throttleDrag'
import { FLUID_RUN_SPEED } from '../../fluidWalk'


describe('the Skiff', () => {
  it('has no recipe in this code: it is hidden; the Sailfin\'s is the one a ship has here', async () => {
    expect(SKIFF.recipe).toBeUndefined()
    expect(SKIFF.keyHex).toBeUndefined()
    expect(SKIFF.lookup).toBeUndefined()
    expect(SKIFF.unlock).toEqual([])
    expect(BLUEPRINT_SHIPS).toEqual([SAILFIN, BRAWLER, HORNET])
    expect(SHIP_GIFTS.map((g) => g.cardId)).toEqual([SAILFIN.cardId, BRAWLER.cardId, HORNET.cardId])
    // No ship's blueprint is among the gifts every player is checked for: a ship's is given once it is out (released.ts).
    for (const k of SHIP_KINDS) expect(GAME_GIFTS.some((g) => g.cardId === k.cardId || g.title === k.name)).toBe(false)
    expect(TOOL_CARD_ORDER).not.toContain(SKIFF.cardId)
    // A ship's blueprint card comes first of those waiting, ahead of every tool's; the tools keep their order.
    for (const k of BLUEPRINT_SHIPS) for (const g of GAME_GIFTS) expect(TOOL_CARD_ORDER.indexOf(k.cardId)).toBeLessThan(TOOL_CARD_ORDER.indexOf(g.cardId))
    expect(TOOL_CARD_ORDER.filter((c) => GAME_GIFTS.some((g) => g.cardId === c))).toEqual(GAME_GIFTS.map((g) => g.cardId))
    // Nothing in the source of the ship kinds spells an arrangement out.
    const fs = await import('node:fs'), path = await import('node:path')
    const src = fs.readFileSync(path.resolve(__dirname, '../shipDef.ts'), 'utf8')
    expect(src).not.toMatch(/arrangementFrom|SKIFF_RECIPE|SKIFF_LAYERS/)
  })

  it('its prize is a prize, named and described, with its own model for a toy', () => {
    const prize = { type: 'tool', tool: 'ship', ship: 'skiff' } as const
    expect(isPrize(prize)).toBe(true)
    expect(isPrize({ type: 'tool', tool: 'ship' })).toBe(false)
    expect(shipOfPrize(prize)).toBe(SKIFF)
    expect(isShipPrize(prize)).toBe(true)
    expect(toolName(prize)).toBe('The Skiff')
    expect(toolWhat(prize)).toContain('tap its slot to get in')
    expect(toyModelFor(prize)).toBeNull()
    expect(toyGeometryFor(prize)).not.toBeNull()
  })

  it('its numbers keep the shape the owner gave: stationary, three steps faster than a run, then the afterburner', () => {
    expect(SKIFF.steps).toHaveLength(4)
    expect(SKIFF.steps[0]).toBe(0)
    expect(SKIFF.steps[1]).toBeGreaterThan(FLUID_RUN_SPEED)
    for (let i = 1; i < SKIFF.steps.length; i++) expect(SKIFF.steps[i]).toBeGreaterThan(SKIFF.steps[i - 1])
    expect(SKIFF.burn).toBeGreaterThan(SKIFF.steps[3])
    expect(SHIP_CRUISE_MAX).toBe(SKIFF.steps[3])
  })

  it('the Sailfin, the starter: slower everywhere, livelier, softer into the afterburner, and the one that runs out', () => {
    expect(SHIP_KINDS).toEqual([SAILFIN, SKIFF, BRAWLER, HORNET, ...HORNET_PAINTED])
    expect(SAILFIN).toMatchObject({ id: 'sailfin', name: 'The Sailfin', steps: [0, 14, 18, 22], burn: 36, power: 'glowcore' })
    expect(SAILFIN.steps[1]).toBeGreaterThan(FLUID_RUN_SPEED)
    expect(SAILFIN.steps[3]).toBeLessThan(SKIFF.steps[2])
    expect(SAILFIN.accel).toBeGreaterThan(SKIFF.accel)
    expect(SAILFIN.decel).toBeGreaterThan(SKIFF.decel)
    expect(SAILFIN.burnEase).toBeGreaterThan(SKIFF.burnEase)
    expect(SAILFIN.thrust).toBeLessThan(SKIFF.thrust)
    expect(SKIFF.power ?? 'singularity').toBe('singularity')
    expect(SAILFIN.itemId).not.toBe(SKIFF.itemId)
    expect(isShipItem(SAILFIN.itemId)).toBe(true)
  })

  it('the Sailfin is 53 blocks with its wings, six kinds of material round one Glowcore, with the key and lookup the format derives', async () => {
    const { keyOf } = await import('../../blueprint/keyClient'), { bytesToHex } = await import('../../events'), { isMade } = await import('../../terrain/blocks')
    const a = SAILFIN.recipe!
    expect(a.size).toEqual([9, 6, 14])
    const count: Record<number, number> = {}
    for (const id of a.cells) if (id) count[id] = (count[id] ?? 0) + 1
    // The drawing's own counts: 39 Hullplate (one Bulk Hullplate gives 40), 4 Darkglass, 4 Strut, 2 Coil, 2 Thruster, 1 Lens, 1 Glowcore.
    expect(count).toEqual({ 42: 1, 64: 39, 66: 4, 67: 4, 68: 2, 69: 2, 70: 1 })
    expect(Object.values(count).reduce((s, n) => s + n, 0)).toBe(53)
    // Mirrored left and right, cell for cell: a one-sided build is not the Sailfin.
    const at = (x: number, y: number, z: number): number => a.cells[x + a.size[0] * (z + a.size[2] * y)]
    for (let y = 0; y < a.size[1]; y++) for (let z = 0; z < a.size[2]; z++) for (let x = 0; x < a.size[0]; x++) expect(at(x, y, z), `${x},${y},${z}`).toBe(at(a.size[0] - 1 - x, y, z))
    // The drawing, layer by layer from the ground up, each row from the nose to the tail.
    const NAME: Record<number, string> = { 0: '.', 42: 'O', 64: 'H', 66: 'G', 67: 'S', 68: 'C', 69: 'T', 70: 'L' }
    const layers = Array.from({ length: a.size[1] }, (_, y) => Array.from({ length: a.size[2] }, (_, z) => Array.from({ length: a.size[0] }, (_, x) => NAME[at(x, y, z)]).join('')).join(' '))
    expect(layers).toEqual([
      '....L.... ....H.... ....H.... ....H.... ....H.... ....G.... ....G.... ....G.... ....G.... ...HHH... ..HHHHH.. .HHHHHHH. HH.CHC.HH H..TST..H',
      '......... ......... ......... ......... ......... ......... ......... ......... ....H.... ....H.... ....H.... ....H.... ...SOS... .........',
      '......... ......... ......... ......... ......... ......... ......... ......... ......... ....H.... ....H.... ....H.... ....S.... .........',
      '......... ......... ......... ......... ......... ......... ......... ......... ......... ......... ....H.... ....H.... ....H.... .........',
      '......... ......... ......... ......... ......... ......... ......... ......... ......... ......... ......... ......... ....H.... ....H....',
      '......... ......... ......... ......... ......... ......... ......... ......... ......... ......... ......... ......... ......... ....H....',
    ])
    // The 39 cells of before the wings stand as they were, in the middle three columns; the wings add Hullplate alone,
    // seven a side on the ground layer, every one touching the build by a face, and the whole inside the Compiler's reach.
    const before = [
      '.L. .H. .H. .H. .H. .G. .G. .G. .G. .H. HHH HHH CHC TST', '... ... ... ... ... ... ... ... .H. .H. .H. .H. SOS ...', '... ... ... ... ... ... ... ... ... .H. .H. .H. .S. ...',
      '... ... ... ... ... ... ... ... ... ... .H. .H. .H. ...', '... ... ... ... ... ... ... ... ... ... ... ... .H. .H.', '... ... ... ... ... ... ... ... ... ... ... ... ... .H.',
    ].map((l) => l.split(' '))
    const wing: Array<[number, number, number]> = []
    for (let y = 0; y < a.size[1]; y++) for (let z = 0; z < a.size[2]; z++) for (let x = 0; x < a.size[0]; x++) {
      const was = x >= 3 && x <= 5 ? before[y][z][x - 3] : '.'
      if (was !== '.') expect(NAME[at(x, y, z)], `${x},${y},${z}`).toBe(was)
      else if (at(x, y, z)) { expect(at(x, y, z)).toBe(64); expect(y).toBe(0); wing.push([x, y, z]) }
    }
    expect(wing.filter(([x]) => x < 4)).toHaveLength(7)
    expect(wing).toHaveLength(14)
    const inside = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && z >= 0 && x < a.size[0] && y < a.size[1] && z < a.size[2]
    // One piece through faces alone: no cell hangs on by an edge or a corner.
    const start = a.cells.findIndex((c) => c > 0), seen = new Set<number>([start]), queue = [start]
    while (queue.length) {
      const i = queue.pop()!, x = i % a.size[0], z = Math.floor(i / a.size[0]) % a.size[2], y = Math.floor(i / (a.size[0] * a.size[2]))
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const j = x + dx + a.size[0] * (z + dz + a.size[2] * (y + dy))
        if (inside(x + dx, y + dy, z + dz) && a.cells[j] && !seen.has(j)) { seen.add(j); queue.push(j) }
      }
    }
    expect(seen.size).toBe(53)
    const { MAX_SIDE } = await import('../../blueprint/format')
    for (const side of a.size) expect(side).toBeLessThanOrEqual(MAX_SIDE)
    // Unlike every other recipe the game holds, near misses included: searched against all of them but itself, the
    // build is no recipe built wrong; and its lookup is no hidden recipe's (the Skiff is known by its lookup alone).
    const { GAME_BUILDS, CARD_BUILDS } = await import('../../blueprint/knownBuilds'), { MATERIAL_RECIPES } = await import('../../materials/materialRecipes')
    const { sameArrangement } = await import('../../blueprint/recipes'), { recipeSet, findRecipe } = await import('../../blueprint/recipeSearch')
    const { isHiddenLookup } = await import('../../blueprint/hiddenRecipes')
    const others = [...GAME_BUILDS.map((b) => b.arrangement), ...CARD_BUILDS.map((b) => b.arrangement), ...MATERIAL_RECIPES.map((m) => m.recipe)]
    expect(others.length).toBeGreaterThan(10)
    for (const o of others) expect(sameArrangement(a, o)).toBe(false)
    const read = (x: number, y: number, z: number): number => (inside(x, y, z) ? at(x, y, z) : 0)
    const set = recipeSet(others)
    for (const hit of [[4, 0, 0], [0, 0, 13], [4, 5, 13], [4, 1, 12]] as const) expect(findRecipe(read, hit, undefined, set), hit.join()).toBeNull()
    expect(isHiddenLookup(SAILFIN.lookup!)).toBe(false)
    // Its engines: a Thruster at each side of the tail, a Strut between them.
    expect([at(3, 0, 13), at(4, 0, 13), at(5, 0, 13)]).toEqual([69, 67, 69])
    expect(Object.keys(count).map(Number).filter((id) => !isMade(id))).toEqual([42])
    const k = await keyOf(a)
    expect([bytesToHex(k.key), k.lookup]).toEqual([SAILFIN.keyHex, SAILFIN.lookup])
    // Shown by crafting any of its materials, never by holding a block.
    expect(SAILFIN.unlock).toEqual([])
    expect(SHIP_GIFTS[0].unlock?.kind).toBe('crafted')
    expect(new Set((SHIP_GIFTS[0].unlock as { blocks: readonly number[] }).blocks)).toEqual(new Set([64, 66, 67, 68, 69, 70]))
  }, 60_000)

  it('is found by its id, its item and its card', () => {
    expect(shipKind('skiff')).toBe(SKIFF)
    expect(shipByItem(SKIFF.itemId)).toBe(SKIFF)
    expect(shipByCard(SKIFF.cardId)).toBe(SKIFF)
    expect(isShipItem(SKIFF.itemId)).toBe(true)
    for (const id of [0, 1, 196, 255, 1000, 1001, 1002, 1003]) expect(isShipItem(id)).toBe(false)
  })
})

describe('a ship in the inventory', () => {
  // A made ship is one whose kind is out (../released.ts); what a made one is while its kind is shut: shipReleased.test.ts.
  beforeEach(() => { for (const k of SHIP_KINDS) setShipReleasedForTest(k.id) })
  afterEach(() => { setShipReleasedForTest() })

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

  it('with the bar full it takes the first slot whose block has run out; with none it waits in the bag, and nothing is pushed off', () => {
    const full = { ...emptyInventory(), hotbar: [5, 6, 7, 8, 9, 10, 11, 12, 13], counts: { 5: 3, 6: 1, 8: 2, 9: 1, 10: 1, 11: 1, 12: 1, 13: 1 } }
    const inv = withShip(full, SKIFF)
    expect(inv.hotbar).toEqual([5, 6, SKIFF.itemId, 8, 9, 10, 11, 12, 13])
    expect(inv.slot).toBe(full.slot)
    const none = withShip({ ...full, counts: { ...full.counts, 7: 4 } }, SKIFF)
    expect(none.hotbar).toEqual(full.hotbar)
    expect(none.ships).toEqual({ skiff: 'made' })
    expect(ownsShip(none, 'skiff')).toBe(true)
    // A tool's slot is never one that has run out.
    const tools = withShip({ ...full, hotbar: [SAILFIN.itemId, 6, 1000, 8, 9, 10, 11, 12, 13], counts: { ...full.counts }, ships: { sailfin: 'made' } }, SKIFF)
    expect(tools.hotbar).toEqual([SAILFIN.itemId, 6, 1000, 8, 9, 10, 11, 12, 13])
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
  it('the flight is handed to the look in its own shape, a turn to the right as its negative', async () => {
    const { toLookState } = await import('../looks')
    const { makeShipFlightState } = await import('../look/shipFlightState')
    const out = toLookState(makeShipFlightState(1), { seated: true, kind: 'skiff', step: 2, speed: 20, asked: 24, top: 64, burn: 0.5, yawRate: 1.5, pitchRate: 0.2, strafe: -1, lift: 1, reverse: false, fuel: 0.5, fuelLow: false, fuelEmpty: false, thrustShare: 1 }, SKIFF.steps)
    expect(out).toMatchObject({ seated: true, step: 2, speed: 20, speedAsked: 24, topSpeed: 64, burn: 0.5, yawRate: -1.5, pitchRate: 0.2, strafe: -1, lift: 1, steps: SKIFF.steps, fuel: 0.5, fuelLow: false, fuelEmpty: false, parked: false, brake: 0 })
  })
})
