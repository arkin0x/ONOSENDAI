/**
 * quarryPlus.test.ts - Quarry Charge+'s blueprint (owner, 2026-12-24): the Quarry Charge's cross in a full cube of 27,
 * its key and lookup by the real derivation, seven from one compile in either hand, never a rare block, and its card:
 * once, with the hundredth charge placed over all your devices.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { arrangementFrom, type Cell } from '../arrangement'
import { QUARRY_CHARGE_RECIPE, QUARRY_PLUS_RECIPE, sameArrangement } from '../recipes'
import { QUARRY_CARD_ID, QUARRY_PLUS_CARD_ID, QUARRY_PLUS_KEY_HEX, QUARRY_PLUS_LOOKUP, TOOL_CARD_ORDER, gameNoDeploy, gamePrizeName, toolName, toolWhat } from '../gameCard'
import { compile, compiles, smashGroup, type SmashDeps } from '../smash'
import { isPrize } from '../format'
import { keyOf } from '../keyClient'
import { bytesToHex } from '../../events'
import { blockName } from '../../terrain/blocks'
import { rareTierOf } from '../../sfxFiles'
import { PIC } from '../../../test/pictures'

const deps: SmashDeps = { known: async () => [], relay: async () => [], remember: () => {}, me: () => 'a'.repeat(64), follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null }
const blocks = Array.from(QUARRY_PLUS_RECIPE.cells).flatMap((id, i) => (id ? [{ at: [i % 3, Math.floor(i / 9), Math.floor(i / 3) % 3] as Cell, id }] : []))

describe('the recipe', () => {
  it('fills a cube of 27 round the Quarry Charge\'s own cross', () => {
    expect(QUARRY_PLUS_RECIPE.size).toEqual([3, 3, 3])
    expect(blocks).toHaveLength(27)
    const n: Record<string, number> = {}
    for (const b of blocks) n[blockName(b.id)] = (n[blockName(b.id)] ?? 0) + 1
    expect(n).toEqual({ Mossveil: 8, Driftsilt: 8, Lumenwood: 4, Rustband: 3, Umberslate: 2, Ferrovein: 1, Cinderrock: 1 })
    QUARRY_CHARGE_RECIPE.cells.forEach((id, i) => { if (id) expect(QUARRY_PLUS_RECIPE.cells[i]).toBe(id) })
    // Corners Mossveil, upright edges Lumenwood, the edges that lie Driftsilt.
    for (const { at: [x, y, z], id } of blocks) {
      const off = [x, y, z].filter((v) => v !== 1).length
      if (off === 3) expect(blockName(id)).toBe('Mossveil')
      if (off === 2) expect(blockName(id)).toBe(y === 1 ? 'Lumenwood' : 'Driftsilt')
    }
  })

  it('asks for no rare block', () => { for (const b of blocks) expect(rareTierOf(b.id), blockName(b.id)).toBe(-1) })

  it('its key and lookup, by the real derivation', async () => {
    const k = await keyOf(QUARRY_PLUS_RECIPE)
    expect([bytesToHex(k.key), k.lookup]).toEqual([QUARRY_PLUS_KEY_HEX, QUARRY_PLUS_LOOKUP])
  }, 60_000)

  it('gives seven struck at any block, bare-handed or with the Compiler; mirrored across X it gives none', async () => {
    const world = (list: typeof blocks) => { const m = new Map(list.map((b) => [b.at.map((v) => v + 9).join(), b.id])); return (x: number, y: number, z: number): number => m.get(`${x},${y},${z}`) ?? 0 }
    for (const bare of [true, false]) for (const b of blocks) {
      const g = smashGroup(world(blocks), [b.at[0] + 9, b.at[1] + 9, b.at[2] + 9], bare)
      expect(sameArrangement(g.arrangement!, QUARRY_PLUS_RECIPE)).toBe(true)
      expect(compiles(g.arrangement)).toBe(true)
    }
    expect((await compile(QUARRY_PLUS_RECIPE, deps)).found).toEqual([{ prize: { type: 'tool', tool: 'quarry-charge-plus', count: 7 }, name: 'Quarry Charge+', maker: 'game', lookup: QUARRY_PLUS_LOOKUP, record: null }])
    const mirrored = arrangementFrom(blocks.map((b) => ({ at: [2 - b.at[0], b.at[1], b.at[2]] as Cell, id: b.id })))!
    expect((await compile(mirrored, deps)).found).toEqual([])
    expect((await compile(QUARRY_CHARGE_RECIPE, deps)).found[0].prize).toMatchObject({ tool: 'quarry-charge' })
  }, 60_000)

  it('its words, and its place right after the Quarry Charge', () => {
    const p = { type: 'tool', tool: 'quarry-charge-plus', count: 7 }
    expect(isPrize(p)).toBe(true)
    expect([toolName(p), gamePrizeName(QUARRY_PLUS_CARD_ID)]).toEqual(['Quarry Charge+', '7 Quarry Charge+'])
    expect(toolWhat(p)).toContain('14x14x14')
    expect(gameNoDeploy({ record: { id: QUARRY_PLUS_CARD_ID } })).toBe('Quarry Charge+ loosens all blocks in a 14x14x14 area so you can easily collect them.')
    expect(TOOL_CARD_ORDER.indexOf(QUARRY_PLUS_CARD_ID)).toBe(TOOL_CARD_ORDER.indexOf(QUARRY_CARD_ID) + 1)
  })
})

const four = async (): Promise<Record<string, string>> => ({ iso: PIC, z: PIC, y: PIC, x: PIC })
let n = 0
const fresh = (): string => (++n).toString(16).padStart(64, 'd')

/** A page opened by `pk`, on the one storage of this file, its MINING `here` charges on this device and `there` on another. */
async function page(pk: string, here: number, there = 0) {
  vi.resetModules()
  const { useBlueprints } = await import('../../../store/useBlueprints'), { useCyberspace } = await import('../../../store/useCyberspace')
  const { useBlueprintUnlock } = await import('../../../store/blueprintUnlock'), g = await import('../gameBlueprint'), mining = await import('../../../store/miningStats')
  const mem = new Map<string, string>()
  mining.setMiningDeps({ storage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) } } as never, self: () => pk, tutorial: () => false })
  const l = mining.localFor(pk)
  const stats = (charges: number) => ({ c: charges ? { charges } : {}, k: {}, u: 1_790_000_000 })
  mem.set(`${mining.MINING_PREFIX}${pk}`, JSON.stringify({ ...l, rec: { ...l.rec, devices: { [l.device]: stats(here), ...(there ? { bbbbbbbbbbbbbbbb: stats(there) } : {}) } } }))
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
  await useBlueprints.getState().load(pk)
  const key = `${pk}/${g.QUARRY_PLUS_GIFT.cardId}`
  return {
    g, mining,
    ask: () => g.grantGiftIfDue(g.QUARRY_PLUS_GIFT, pk, {}, four),
    held: () => useBlueprints.getState().cards.filter((c) => c.rowKey === key).length,
    notices: () => useBlueprintUnlock.getState().queue.filter((u) => u.rowKey === key).length,
  }
}

describe('its card', () => {
  beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => { /* fake-indexeddb */ }) })

  it('not at 99 charges placed, and with the hundredth; asked again, still once', async () => {
    const pk = fresh(), a = await page(pk, 99)
    expect(await a.ask()).toBe(false)
    expect(a.held()).toBe(0)
    a.mining.noteMining({ type: 'charge' }, pk)
    expect(await Promise.all([a.ask(), a.ask()])).toEqual([true, false])
    a.mining.noteMining({ type: 'charge' }, pk)
    expect(await a.ask()).toBe(false)
    expect([a.held(), a.notices()]).toEqual([1, 1])
  }, 60_000)

  it('counts every device, and what was placed before it existed; the next page has it with no second notice', async () => {
    const pk = fresh(), a = await page(pk, 60, 40)
    expect(await a.ask()).toBe(true)
    expect(a.notices()).toBe(1)
    const b = await page(pk, 60, 40)
    expect(await b.ask()).toBe(false)
    expect([b.held(), b.notices()]).toEqual([1, 0])
  }, 60_000)

  it('open in two tabs: both have it, one says so', async () => {
    const pk = fresh(), a = await page(pk, 100), b = await page(pk, 100)
    expect(await a.ask()).toBe(true)
    expect(await b.ask()).toBe(true)
    expect([a.held(), b.held(), a.notices(), b.notices()]).toEqual([1, 1, 1, 0])
  }, 60_000)

  it('comes by itself as the hundredth is placed, and not for blocks mined', async () => {
    const pk = fresh(), a = await page(pk, 99)
    a.g.startGameGrants(four)
    for (let i = 0; i < 5; i++) a.mining.noteMining({ type: 'mine', kind: 1 }, pk)
    await new Promise((r) => setTimeout(r, 50))
    expect(a.held()).toBe(0)
    a.mining.noteMining({ type: 'charge' }, pk)
    await vi.waitFor(() => expect([a.held(), a.notices()]).toEqual([1, 1]), { timeout: 5000 })
  }, 60_000)
})
