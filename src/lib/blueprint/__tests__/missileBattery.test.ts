/**
 * missileBattery.test.ts - the Missile Battery (owner, 2026-12-18: "ship a missile bundle schematic ... 4 missile
 * blueprint builds adjacent in a bundle of four ... 400 missiles in one smash"; DECK-0010 §8.13): four missile columns
 * side by side in a square of two by two. Its shape, its key and lookup by the real derivation (the values the spec's
 * reference gives), compiling with the Compiler into 400 missiles from every block and never bare-handed, the builds
 * that are not it, its card (PRIZE "400 Missiles", REQUIRES The Swarm Pod, four darts), when it is due (once you hold
 * the Missile's blueprint), and its place among the tool blueprints (just after the Missile's).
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
import { arrangementFrom } from '../arrangement'
import { BASALTINE, CHRONITE, CINDERROCK, FROSTSHALE, GLOWCORE, GRIDSTONE, MISSILE_BATTERY_RECIPE, MISSILE_RECIPE, PRISMITE, sameArrangement } from '../recipes'
import { compile, compiles, smashGroup, type SmashDeps } from '../smash'
import {
  BATTERY_CARD_ID, BATTERY_KEY_HEX, BATTERY_LOOKUP, BATTERY_NAME, MISSILE_CARD_ID, MISSILE_LOOKUP, POD_CARD_ID, POD_NAME, TOOL_CARD_ORDER,
  gameNoDeploy, gamePrizeName, gameRequires, isBatteryPrize, isMissilePrize, toolName, toolWhat, toolsFirst,
} from '../gameCard'
import { BATTERY_GIFT, GAME_GIFTS, MISSILE_GIFT, giftDue, giftRecord, grantGiftIfDue, staleLook } from '../gameBlueprint'
import { cellAt, openPrize, readRecord, type Arrangement } from '../format'
import { knownName } from '../knownBuilds'
import { smashPreview } from '../smashPreview'
import { toyGeometryFor, toyModelFor } from '../toyModel'
import { missileGeometry } from '../../swarm/missileModel'
import { BATTERY_AUTHOR, batteryModel } from '../batteryModel'
import batteryJson from '../missileBattery.sno.json'
import podJson from '../swarmPodHexHive.sno.json'
import { MISSILE_BATTERY_COUNT, MISSILE_COUNT } from '../../swarm/swarmRules'
import { prizeName } from '../../../store/usePrizePick'
import { useBlueprints } from '../../../store/useBlueprints'
import { useCyberspace } from '../../../store/useCyberspace'
import { keyOf } from '../keyClient'
import { bytesToHex, hexToBytes } from '../../events'
import { PIC } from '../../../test/pictures'

const deps = (): SmashDeps => ({
  known: async () => [], relay: async () => null, remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
})

type Cell = { at: [number, number, number]; id: number }
const cellsOf = (a: Arrangement): Cell[] => {
  const out: Cell[] = []
  a.cells.forEach((id, i) => { if (id) out.push({ at: cellAt(a.size, i) as [number, number, number], id }) })
  return out
}
const moved = (cells: readonly Cell[], dx: number, dy: number, dz: number): Cell[] => cells.map((c) => ({ at: [c.at[0] + dx, c.at[1] + dy, c.at[2] + dz], id: c.id }))
function world(cells: readonly Cell[], at = [100, 50, 70]): (x: number, y: number, z: number) => number {
  const m = new Map(cells.map((c) => [`${c.at[0] + at[0]},${c.at[1] + at[1]},${c.at[2] + at[2]}`, c.id]))
  return (x, y, z) => m.get(`${x},${y},${z}`) ?? 0
}
const hitOf = (c: Cell, at = [100, 50, 70]): [number, number, number] => [c.at[0] + at[0], c.at[1] + at[1], c.at[2] + at[2]]
const column = cellsOf(MISSILE_RECIPE)

describe('the Missile Battery recipe (DECK-0010 §8.13)', () => {
  it('is 2 by 4 by 2, every cell filled: four Cinderrock, then four Basaltine, four Frostshale and four Prismite, a layer each', () => {
    expect(MISSILE_BATTERY_RECIPE.size).toEqual([2, 4, 2])
    expect(Array.from(MISSILE_BATTERY_RECIPE.cells)).toEqual([
      CINDERROCK, CINDERROCK, CINDERROCK, CINDERROCK, BASALTINE, BASALTINE, BASALTINE, BASALTINE,
      FROSTSHALE, FROSTSHALE, FROSTSHALE, FROSTSHALE, PRISMITE, PRISMITE, PRISMITE, PRISMITE,
    ])
  })

  it('is four Missile columns side by side in a square', () => {
    const four = [[0, 0], [1, 0], [0, 1], [1, 1]].flatMap(([x, z]) => moved(column, x, 0, z))
    expect(sameArrangement(arrangementFrom(four)!, MISSILE_BATTERY_RECIPE)).toBe(true)
  })

  it('its key and lookup are the reference\'s, by the real derivation', async () => {
    const k = await keyOf(MISSILE_BATTERY_RECIPE)
    expect(bytesToHex(k.key)).toBe(BATTERY_KEY_HEX)
    expect(k.lookup).toBe(BATTERY_LOOKUP)
    expect(BATTERY_KEY_HEX).toBe('244c1783813cca7df2367de401c99d2f14fb025c4521f59f5ec0ccde16138c0a')
    expect(BATTERY_LOOKUP).toBe('3c686803e1915ca9f0a81d01130f57a5e526de7f784e2d280ab5f18f0c004032')
    expect(BATTERY_LOOKUP).not.toBe(MISSILE_LOOKUP)
  }, 60_000)

  it('compiles with the Compiler into 400 missiles from every one of its blocks; bare hands reach 3, so never bare-handed', async () => {
    const cells = cellsOf(MISSILE_BATTERY_RECIPE)
    const read = world(cells)
    for (const c of cells) {
      const g = smashGroup(read, hitOf(c), false)
      expect(sameArrangement(g.arrangement!, MISSILE_BATTERY_RECIPE)).toBe(true)
      expect(compiles(g.arrangement)).toBe(true)
      const out = await compile(g.arrangement!, deps())
      expect(out.lookup).toBe(BATTERY_LOOKUP)
      expect(out.found.map((f) => f.prize)).toEqual([{ type: 'tool', tool: 'missile', count: 400 }])
      expect(out.found[0].name).toBe(BATTERY_NAME)
      const bare = smashGroup(read, hitOf(c), true)
      expect(bare.arrangement === null || !sameArrangement(bare.arrangement, MISSILE_BATTERY_RECIPE)).toBe(true)
    }
    expect(MISSILE_BATTERY_COUNT).toBe(400)
    expect(MISSILE_BATTERY_COUNT).toBe(MISSILE_COUNT * 8)
  })

  it('every quarter turn about Y and every mirror across X or Z is the same build; upside down is not', () => {
    const cells = cellsOf(MISSILE_BATTERY_RECIPE)
    for (const f of [
      ([x, y, z]: number[]) => [z, y, 1 - x], ([x, y, z]: number[]) => [1 - x, y, 1 - z], ([x, y, z]: number[]) => [1 - x, y, z], ([x, y, z]: number[]) => [x, y, 1 - z],
    ]) expect(sameArrangement(arrangementFrom(cells.map((c) => ({ at: f(c.at) as [number, number, number], id: c.id })))!, MISSILE_BATTERY_RECIPE)).toBe(true)
    const upsideDown = arrangementFrom(cells.map((c) => ({ at: [c.at[0], 3 - c.at[1], c.at[2]] as [number, number, number], id: c.id })))!
    expect(sameArrangement(upsideDown, MISSILE_BATTERY_RECIPE)).toBe(false)
  })

  it('four columns with a gap between them are four Missiles: a smash takes the one struck, fifty missiles', async () => {
    const apart = [[0, 0], [2, 0], [0, 2], [2, 2]].flatMap(([x, z]) => moved(column, x, 0, z))
    const read = world(apart)
    const g = smashGroup(read, hitOf(apart[0]), false)
    expect(g.cells.length).toBe(4)
    expect(sameArrangement(g.arrangement!, MISSILE_RECIPE)).toBe(true)
    const out = await compile(g.arrangement!, deps())
    expect(out.found.map((f) => f.prize)).toEqual([{ type: 'tool', tool: 'missile', count: MISSILE_COUNT }])
  })

  it('four in a row, or a square with one column a cell higher, are other builds: no game recipe', () => {
    const row = [0, 1, 2, 3].flatMap((x) => moved(column, x, 0, 0))
    const raised = [...moved(column, 0, 0, 0), ...moved(column, 1, 0, 0), ...moved(column, 0, 0, 1), ...moved(column, 1, 1, 1)]
    for (const build of [row, raised]) {
      const g = smashGroup(world(build), hitOf(build[0]), false)
      expect(g.arrangement).not.toBeNull()
      expect(sameArrangement(g.arrangement!, MISSILE_BATTERY_RECIPE)).toBe(false)
      expect(sameArrangement(g.arrangement!, MISSILE_RECIPE)).toBe(false)
      expect(knownName(g.arrangement!)).toBeNull()
    }
  })

  it('built right, it says COMPILES and its name from every block, with the Compiler', () => {
    const cells = cellsOf(MISSILE_BATTERY_RECIPE)
    const read = world(cells)
    expect(knownName(MISSILE_BATTERY_RECIPE)).toBe(BATTERY_NAME)
    const labels = new Set(cells.map((c) => smashPreview(read, hitOf(c), false)!.label))
    expect([...labels]).toEqual([`COMPILES: ${BATTERY_NAME}`])
  })
})

describe('the Missile Battery card', () => {
  it('says PRIZE 400 Missiles and REQUIRES The Swarm Pod, as the Missile\'s says 50 and the same', () => {
    expect(gamePrizeName(BATTERY_CARD_ID)).toBe('400 Missiles')
    expect(gameRequires(BATTERY_CARD_ID)).toBe(POD_NAME)
    expect(gameRequires(MISSILE_CARD_ID)).toBe(POD_NAME)
    expect(gameRequires(POD_CARD_ID)).toBeUndefined()
    expect(gameNoDeploy({ record: { id: BATTERY_CARD_ID } })).toBe('Everyone gets this one. Four hundred missiles for the Swarm Pod in one smash.')
  })

  it('its prize is missiles: named, said and counted as 400', () => {
    const p = BATTERY_GIFT.prize as { type: 'tool'; tool: string; count: number }
    expect(isMissilePrize(p)).toBe(true)
    expect(isBatteryPrize(p)).toBe(true)
    expect(isBatteryPrize(MISSILE_GIFT.prize as { type: 'tool'; tool: string; count: number })).toBe(false)
    expect(toolName(p)).toBe('Missiles')
    expect(toolWhat(p)).toBe('Four hundred missiles. They show on the Swarm Pod\'s slot.')
    expect(toolWhat({ type: 'tool', tool: 'missile', count: 50 })).toContain('Fifty missiles')
    expect(prizeName({ prize: p, name: BATTERY_NAME })).toBe('400 Missiles')
  })

  it('has a model of its own, a rack of the Swarm Pod\'s missiles: the prize toy, and the card\'s pictures (owner, 2026-12-25)', async () => {
    const m = await batteryModel()
    expect(m).not.toBeNull()
    expect(m!.mode).toBe('solid')
    expect(m!.faces.length).toBeGreaterThan(1000)
    // Its glow travels inside it under the zero key, so it draws with no fetch.
    expect(m!.parts?.length).toBeGreaterThan(0)
    for (const r of (batteryJson as { refs: string[][] }).refs) expect(r[1].startsWith(`33331:${BATTERY_AUTHOR}:missile-battery/`)).toBe(true)
    // Within what the other built-in models meet: no bigger than a third again of the Hex Hive, and every glow point drawn for everyone.
    expect(JSON.stringify(batteryJson).length).toBeLessThan(JSON.stringify(podJson).length * 1.34)
    const glow = Object.values((batteryJson as unknown as { objects: Record<string, { vertices: unknown[] }> }).objects).reduce((n, o) => n + o.vertices.length, 0)
    expect(glow).toBeLessThanOrEqual(500)
    // It stands as that model, not as darts; the missiles' own 50 are still the dart.
    expect(toyModelFor(BATTERY_GIFT.prize as { type: 'tool'; tool: string })).toBe(batteryModel)
    expect(toyGeometryFor(BATTERY_GIFT.prize as { type: 'tool'; tool: string })).toBeNull()
    expect(toyModelFor(MISSILE_GIFT.prize as { type: 'tool'; tool: string })).toBeNull()
    expect(toyGeometryFor(MISSILE_GIFT.prize as { type: 'tool'; tool: string })).toBe(missileGeometry)
    expect(toyGeometryFor({ type: 'tool', tool: 'missile' })).toBe(missileGeometry)
    // A card drawn with the four darts is made again with the rack.
    expect(staleLook(BATTERY_GIFT, { created_at: 1_795_000_006 })).toBe(true)
  })

  it('its record shows every block and its pictures, and its prize opens with its key: 400 missiles', async () => {
    const pic = PIC
    const rec = await giftRecord(BATTERY_GIFT, { iso: pic, z: pic, y: pic, x: pic })
    expect(rec.id).toBe(BATTERY_CARD_ID)
    const view = readRecord(rec)!
    expect(view.sheet.prize).toMatchObject({ reveal: 'render', name: BATTERY_NAME })
    expect(Object.keys(view.views).sort()).toEqual(['iso', 'x', 'y', 'z'])
    expect(await openPrize(hexToBytes(BATTERY_GIFT.keyHex), view.sealed)).toEqual({ type: 'tool', tool: 'missile', count: 400 })
    // Its own look: no other card's redraw moves it.
    expect(GAME_GIFTS.filter((g) => g.lookAt === BATTERY_GIFT.lookAt)).toEqual([BATTERY_GIFT])
  })
})

describe('when the Missile Battery shows', () => {
  it('once you hold the Missile\'s blueprint, not before, whatever blocks you hold; granted once', async () => {
    const pk = 'b7'.repeat(32)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
    await useBlueprints.getState().load(pk)
    const all = { [CINDERROCK]: 9, [BASALTINE]: 9, [FROSTSHALE]: 9, [PRISMITE]: 9, [GRIDSTONE]: 9, [CHRONITE]: 1, [GLOWCORE]: 1 }
    expect(giftDue(BATTERY_GIFT, pk, all)).toBe(false)
    expect(await grantGiftIfDue(BATTERY_GIFT, pk, all, async () => ({}))).toBe(false)
    expect(await grantGiftIfDue(MISSILE_GIFT, pk, { [FROSTSHALE]: 1 }, async () => ({}))).toBe(true)
    expect(giftDue(BATTERY_GIFT, pk, {})).toBe(true)
    expect(await grantGiftIfDue(BATTERY_GIFT, pk, {}, async () => ({}))).toBe(true)
    expect(useBlueprints.getState().cards.filter((c) => c.rowKey === `${pk}/${BATTERY_CARD_ID}`)).toHaveLength(1)
    expect(await grantGiftIfDue(BATTERY_GIFT, pk, {}, async () => ({}))).toBe(false)
  })

  it('an archived Missile blueprint still counts', async () => {
    const pk = 'b8'.repeat(32)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
    await useBlueprints.getState().load(pk)
    expect(await grantGiftIfDue(MISSILE_GIFT, pk, { [PRISMITE]: 1 }, async () => ({}))).toBe(true)
    useBlueprints.getState().archive(`${pk}/${MISSILE_CARD_ID}`, true)
    expect(giftDue(BATTERY_GIFT, pk, {})).toBe(true)
  })

  it('is checked right after the Missile\'s, so one check grants both', () => {
    const at = GAME_GIFTS.indexOf(BATTERY_GIFT)
    expect(at).toBe(GAME_GIFTS.indexOf(MISSILE_GIFT) + 1)
  })
})

describe('the Missile Battery among the tool blueprints (owner, 2026-12-17: "tool blueprints should be prioritized over all others")', () => {
  it('comes just after the Missile\'s, ahead of every blueprint that is not a tool', () => {
    expect(TOOL_CARD_ORDER.indexOf(BATTERY_CARD_ID)).toBe(TOOL_CARD_ORDER.indexOf(MISSILE_CARD_ID) + 1)
    const me = 'c9'.repeat(32)
    const rows = [`${me}/someone-else`, `${me}/${BATTERY_CARD_ID}`, `${me}/game:aurora`, `${me}/${MISSILE_CARD_ID}`].map((rowKey) => ({ rowKey }))
    expect(rows.sort(toolsFirst).map((r) => r.rowKey.slice(r.rowKey.indexOf('/') + 1))).toEqual([MISSILE_CARD_ID, BATTERY_CARD_ID, 'game:aurora', 'someone-else'])
  })
})
