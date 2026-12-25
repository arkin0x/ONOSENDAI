/**
 * salvageUnlock.test.ts: Salvage's three blueprints come one at a time (owner, 2026-12-21): I with the Compiler made,
 * II after 10,000 salvaged blocks picked up (owner, 2026-12-25; 256 before), III after 16 rooms salvaged in. Until a tier's card is held nothing on
 * screen names it: no warning, no preview word, no question's words.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { useBlueprints } from '../../../store/useBlueprints'
import { useCyberspace } from '../../../store/useCyberspace'
import { inventoryRecordFor, noteInventory, resetInventorySync, setInventoryDeps } from '../../../store/inventorySync'
import { knownNow } from '../../../store/knownBuildsNow'
import { carriedInto, emptyInventory, withCompiler, type Inventory } from '../../terrain/terrainDb'
import { useTerrain } from '../../../store/useTerrain'
import { gameGifts, GAME_GIFTS, SALVAGE_GIFTS, grantGiftIfDue } from '../../blueprint/gameBlueprint'
import { SALVAGE_CARD_IDS } from '../../blueprint/gameCard'
import { CARD_BUILDS, gameBuilds } from '../../blueprint/knownBuilds'
import { smashPreview } from '../../blueprint/smashPreview'
import { smashAsk } from '../../blueprint/smashConfirm'
import { cellIndex, type Arrangement } from '../../blueprint/format'
import { CELLS_NEEDED, ROOMS_NEEDED, salvageProgress, type SalvagedAt } from '../salvage'

let n = 0
let me = ''
const draw = async () => ({})
const m = new Map<string, string>()
const cards = (): string[] => useBlueprints.getState().cards.map((c) => c.record.id).filter((id) => id.startsWith('game:salvage')).sort()
const check = async (counts: Record<number, number> = {}): Promise<string[]> => { for (const g of gameGifts()) await grantGiftIfDue(g, me, counts, draw); return cards() }
let inv: Inventory = emptyInventory()
const salvaged = (from: number, count: number, room: (i: number) => number): void => {
  // Each in its room, whatever its number: a room is 4096 gibsons a side.
  const at = Array.from({ length: count }, (_, i): SalvagedAt => ({ x: String(BigInt(room(from + i)) * 4096n + 9n), y: String((from + i) % 4000), z: '77', plane: 0 }))
  inv = noteInventory(me, inv, carriedInto(inv, 1, count), at)
}

beforeEach(async () => {
  me = (++n).toString(16).padStart(64, '9')
  m.clear()
  setInventoryDeps({ self: () => me, storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v) }, removeItem: (k) => { m.delete(k) } } })
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me } })
  useTerrain.setState({ inventory: emptyInventory() })
  await useBlueprints.getState().load(me)
  inv = emptyInventory()
})
afterEach(() => { resetInventorySync(); setInventoryDeps(null) })

describe('the three blueprints, one at a time', () => {
  it('no block held brings any: not even every kind of them', async () => {
    expect(await check(Object.fromEntries(Array.from({ length: 254 }, (_, i) => [i + 1, 9])))).toEqual([])
  })

  it('I when the Compiler is made, II at 10,000 blocks and not at 9,999, III at 16 rooms and not at 15', async () => {
    expect(CELLS_NEEDED).toBe(10_000)
    inv = noteInventory(me, inv, withCompiler(inv))
    expect(await check()).toEqual([SALVAGE_CARD_IDS[1]])
    expect(await check()).toEqual([SALVAGE_CARD_IDS[1]])
    salvaged(0, CELLS_NEEDED - 1, () => 1)
    expect(salvageProgress(inventoryRecordFor(me))).toEqual({ cells: CELLS_NEEDED - 1, rooms: 1 })
    expect(await check()).toEqual([SALVAGE_CARD_IDS[1]])
    salvaged(CELLS_NEEDED - 1, 1, () => 1)
    expect(await check()).toEqual([SALVAGE_CARD_IDS[1], SALVAGE_CARD_IDS[2]])
    salvaged(1000, ROOMS_NEEDED - 2, (i) => i)
    expect(salvageProgress(inventoryRecordFor(me)).rooms).toBe(ROOMS_NEEDED - 1)
    expect(await check()).toHaveLength(2)
    salvaged(3000, 1, (i) => i)
    expect(await check()).toEqual([1, 2, 3].map((t) => SALVAGE_CARD_IDS[t as 1 | 2 | 3]))
  })

  it('16 rooms first: III still waits for II', async () => {
    inv = noteInventory(me, inv, withCompiler(inv))
    salvaged(0, ROOMS_NEEDED, (i) => i)
    expect(await check()).toEqual([SALVAGE_CARD_IDS[1]])
  })

  it('their recipes are in no list everyone\'s builds are read from', () => {
    expect(GAME_GIFTS.some((g) => SALVAGE_GIFTS.includes(g))).toBe(false)
    expect(gameBuilds().some((b) => /salvage/i.test(`${b.name}${b.makes ?? ''}`))).toBe(false)
  })
})

describe('what the warning says of them', () => {
  type B = readonly [number, number, number, number]
  const blocks = (a: Arrangement): B[] => {
    const out: B[] = []
    for (let x = 0; x < a.size[0]; x++) for (let y = 0; y < a.size[1]; y++) for (let z = 0; z < a.size[2]; z++) { const id = a.cells[cellIndex(a.size, x, y, z)]; if (id) out.push([x, y, z, id]) }
    return out
  }
  const read = (bs: readonly B[]) => { const w = new Map(bs.map((b) => [`${b[0]},${b[1]},${b[2]}`, b[3]])); return (x: number, y: number, z: number): number => w.get(`${x},${y},${z}`) ?? 0 }
  const none = (): boolean => false
  const ODD = 9
  const says = (bs: readonly B[]): string => {
    const at = [bs[0][0], bs[0][1], bs[0][2]] as const
    const p = smashPreview(read(bs), at, false, none, knownNow())
    return `${p?.label ?? ''} | ${smashAsk(read(bs), at, false, none, knownNow())?.words ?? ''}`
  }
  const wrong = (a: Arrangement): B[] => blocks(a).map((b, i) => (i === 3 ? [b[0], b[1], b[2], ODD] as const : b))

  it('a tier not reached: right or a block wrong, it is said as any build is, and never by name', () => {
    expect(knownNow()).toEqual([])
    for (const b of CARD_BUILDS) {
      expect(says(blocks(b.arrangement))).toMatch(/^UNKNOWN RESULT/)
      expect(says(wrong(b.arrangement))).toMatch(/^UNKNOWN RESULT/)
      expect(says(blocks(b.arrangement)) + says(wrong(b.arrangement))).not.toMatch(/salvage/i)
    }
  })

  it('once the card is held, that tier and no later one is named and warned about', async () => {
    inv = noteInventory(me, inv, withCompiler(inv))
    await check()
    const [one, two, three] = CARD_BUILDS
    expect(says(blocks(one.arrangement))).toMatch(/^COMPILES: Salvage I /)
    expect(says(wrong(one.arrangement))).toMatch(/^WRONG BLOCK \| Won't make Salvage I:/)
    // II is I with a ring through it: nothing said of it leaks the tier, only what is wrong for the one known.
    for (const later of [two, three]) for (const bs of [blocks(later.arrangement), wrong(later.arrangement)]) expect(says(bs)).not.toMatch(/salvage I{2,3}/i)
  })
})
