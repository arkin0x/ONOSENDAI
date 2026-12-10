/**
 * bagMake.test.tsx - the BAG's MAKE tab and every way into it (unified BAG plan, PR 6; owner, 2026-12-05: "I want the
 * Bag modal to replace the BUILD overlay ... you should be able to create new things (message, forge, seal, etc.)").
 *
 * - The tiles: NEW SHARD, MESSAGE, AUDIO, ITEM, CHEST, DOOR, SEED, BLUEPRINT, CASHU, then AGAIN once there is a placement to
 *   repeat; the teaching list leaves BLUEPRINT out. PLACED BY YOU counts what you placed and opens the Stashed bags.
 * - Each tile opens today's composer over the bag (or lines its thing up at once: CHEST, DOOR, AGAIN); what it lines
 *   up closes the bag for the cards and keeps MAKE for the way back.
 * - The ways in: CREATE's BUILD, the teaching BUILD bar's BUILD (hud/__tests__/buildBarActs.test.tsx), the compass
 *   BUILD (viewMenuPlace.test.tsx) and B (hooks/__tests__/mainViewKeys.test.tsx; here buildKey itself: shut, MAKE;
 *   another tab, MAKE; on MAKE, shut).
 * - /demo builds nothing: a tile says why in the line and opens nothing; B opens nothing.
 * - A door's room ends when the bag that came back for it is shut; the blueprint tool's CAPTURE puts the bag away.
 *
 * Mounted for real (test/elementRoot.ts); the relay is a mock. No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
;(globalThis as { window?: unknown }).window ??= globalThis

vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))

import { act } from 'react'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { BagMake, MAKE_LINE, MAKE_TILES, makeTile, makeTiles } from '../BagMake'
import { ShardsPanel } from '../ShardsPanel'
import { useStash } from '../stash'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useBlueprintTool } from '../../store/useBlueprintTool'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards, type PlacedLast } from '../../store/useShards'
import { useTerrain } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { TOUR_BUILDS_NOTHING, setTouring } from '../../store/tourBuilds'
import { bagClosed, useBagOpen } from '../../terrain/bagOpen'
import { buildKey, openBagOnMake } from '../../terrain/openBag'

const S = () => useShards.getState()
const G = () => useBagOpen.getState()
const sheet = (): boolean => useTerrain.getState().sheet
const tiles = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && h.props['data-make'] !== undefined)
const tile = (m: Mounted, id: string): Host => tiles(m).find((h) => h.props['data-make'] === id)!
const tap = async (h: Host): Promise<void> => { await act(async () => { (h.props.onClick as (e?: unknown) => void)() }) }
const placedOnce = (): void => useShards.setState({ placedLast: { pending: { type: 'message', text: 'hello' } } as unknown as PlacedLast })
const later = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

beforeEach(() => {
  setTouring(false)
  useNewcomer.setState({ record: { seen: [] } })
  useCyberspace.setState({ live: false })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', deployInto: null, mine: [] })
  useStash.getState().close()
  useBlueprintTool.setState({ open: false, capturing: false })
  useWorkshop.setState({ open: false, shards: [], currentId: null })
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ returnTo: null })
})

afterEach(() => {
  setTouring(false)
  if (S().pending) S().cancelDeploy()
  useStash.getState().close()
  useBuilder.getState().exit()
  useTerrain.setState({ sheet: false })
})

describe('the tiles', () => {
  it('past the tour: every maker in the BUILD bar\'s order; the teaching list leaves BLUEPRINT out', () => {
    expect(makeTiles(false).map((t) => t.word)).toEqual(['NEW SHARD', 'MESSAGE', 'AUDIO', 'ITEM', 'CHEST', 'DOOR', 'SEED', 'BLUEPRINT', 'CASHU'])
    expect(makeTiles(true).map((t) => t.word)).toEqual(['NEW SHARD', 'MESSAGE', 'AUDIO', 'ITEM', 'CHEST', 'DOOR', 'SEED', 'CASHU'])
    // Plain words, no em dash, and a tooltip on every tile.
    for (const t of MAKE_TILES) {
      expect(t.title.length).toBeGreaterThan(10)
      expect(`${t.word} ${t.title}`).not.toMatch(/—/)
    }
    expect(MAKE_LINE).not.toMatch(/—/)
  })

  it('drawn: the tiles, AGAIN last only after a placement, and PLACED BY YOU with its count opening the Stashed bags', async () => {
    useShards.setState({ mine: [{} as never, {} as never, {} as never] })
    const m = await mount(<BagMake />)
    expect(tiles(m).map(textOf)).toEqual(['NEW SHARD', 'MESSAGE', 'AUDIO', 'ITEM', 'CHEST', 'DOOR', 'SEED', 'BLUEPRINT', 'CASHU'])
    expect(m.says(MAKE_LINE)).toBe(true)
    const placed = m.all().find((h) => h.type === 'button' && String(h.props.className).includes('bagmake__placed'))!
    expect(textOf(placed)).toContain('PLACED BY YOU')
    expect(textOf(placed)).toContain('3')
    await tap(placed)
    expect(useStash.getState().bags).toBe(true)
    await m.unmount()

    placedOnce()
    const again = await mount(<BagMake />)
    expect(tiles(again).map(textOf).at(-1)).toBe('AGAIN')
    expect(tile(again, 'again').props.title).toBe('Place "hello" again, with the same settings')
    await again.unmount()
  })

  it('on the teaching list: no BLUEPRINT tile', async () => {
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never })
    const m = await mount(<BagMake />)
    expect(tiles(m).some((h) => h.props['data-make'] === 'blueprint')).toBe(false)
    await m.unmount()
  })
})

describe('each tile', () => {
  beforeEach(() => { openBagOnMake() })

  it('MESSAGE opens its composer over the bag; its PLACE closes the bag for the cards and keeps MAKE', async () => {
    const m = await mount(<BagMake />)
    await tap(tile(m, 'message'))
    expect(useStash.getState().message).toBe(true)
    expect(sheet()).toBe(true)
    // The composer's last button.
    S().startDeployMessage('hello')
    expect(sheet()).toBe(false)
    expect(G().returnTo).toMatchObject({ tab: 'make' })
    await m.unmount()
  })

  it('AUDIO, ITEM and SEED open their composers', () => {
    makeTile('audio')
    expect(useStash.getState().audio).toBe(true)
    useStash.getState().close()
    makeTile('key')
    expect(useStash.getState().key).toBe(true)
    useStash.getState().close()
    makeTile('seed')
    expect(useStash.getState().seed).toBe(true)
  })

  it('CHEST and DOOR line their thing up at once: the bag goes for the cards, MAKE kept', () => {
    makeTile('chest')
    const p = S().pending
    expect(p?.type === 'chest' && !p.door).toBe(true)
    expect(sheet()).toBe(false)
    expect(G().returnTo).toMatchObject({ tab: 'make' })
    S().cancelDeploy()
    useBagOpen.setState({ returnTo: null })
    openBagOnMake()
    makeTile('door')
    const d = S().pending
    expect(d?.type === 'chest' && d.door).toBe(true)
    expect(sheet()).toBe(false)
  })

  it('AGAIN lines up the last placement again, through the bag\'s PLACE', () => {
    const real = S().placeAgain
    const placeAgain = vi.fn(() => { useShards.setState({ pending: { type: 'message', text: 'hello' } as never }); return true })
    useShards.setState({ placeAgain })
    try {
      makeTile('again')
      expect(placeAgain).toHaveBeenCalledTimes(1)
      expect(S().pending).toMatchObject({ type: 'message', text: 'hello' })
      expect(sheet()).toBe(false)
      expect(G().returnTo).toMatchObject({ tab: 'make' })
    } finally { useShards.setState({ placeAgain: real }) }
  })

  it('BLUEPRINT opens the blueprint tool; its CAPTURE puts the bag away so the build can be aimed at', () => {
    makeTile('blueprint')
    expect(useBlueprintTool.getState().open).toBe(true)
    expect(sheet()).toBe(true)
    useBlueprintTool.setState({ capturing: true })
    expect(sheet()).toBe(false)
  })

  it('NEW SHARD opens the workshop on a new shard, or on an empty one already there', () => {
    makeTile('shard')
    expect(useWorkshop.getState().open).toBe(true)
    expect(useWorkshop.getState().shards).toHaveLength(1)
    const first = useWorkshop.getState().currentId
    useWorkshop.setState({ open: false })
    makeTile('shard')
    expect(useWorkshop.getState().shards).toHaveLength(1)
    expect(useWorkshop.getState().currentId).toBe(first)
  })

  it('something already lined up (not a copy): a tile opens nothing and says why in the line', async () => {
    useShards.setState({ pending: { type: 'message', text: 'mine' } as never })
    const m = await mount(<BagMake />)
    await tap(tile(m, 'message'))
    expect(useStash.getState().message).toBe(false)
    expect(G().refusal).toBe('Finish or cancel what is lined up first.')
    expect(m.says('Finish or cancel what is lined up first.')).toBe(true)
    await m.unmount()
    useShards.setState({ pending: null })
  })
})

describe('/demo builds nothing', () => {
  it('a tile opens nothing and says why; B opens no bag', () => {
    setTouring(true)
    openBagOnMake()
    makeTile('message')
    expect(useStash.getState().message).toBe(false)
    expect(G().refusal).toBe(TOUR_BUILDS_NOTHING)
    makeTile('chest')
    expect(S().pending).toBeNull()
    useTerrain.setState({ sheet: false })
    expect(buildKey()).toBe(false)
    expect(sheet()).toBe(false)
  })
})

describe('the ways in', () => {
  it('B: shut, the bag on MAKE; on another tab, MAKE; on MAKE, shut', () => {
    expect(buildKey()).toBe(true)
    expect(sheet()).toBe(true)
    expect(G().tab).toBe('make')
    useBagOpen.setState({ tab: 'items' })
    expect(buildKey()).toBe(true)
    expect(sheet()).toBe(true)
    expect(G().tab).toBe('make')
    expect(buildKey()).toBe(true)
    expect(sheet()).toBe(false)
  })

  it("CREATE's BUILD, past the tour: the bag on MAKE, no BUILD mode", async () => {
    const m = await mount(<ShardsPanel />)
    const build = m.all().find((h) => h.type === 'button' && String(h.props.className).includes('shards__build'))!
    expect(textOf(build).trim()).toBe('BUILD')
    await tap(build)
    expect(sheet()).toBe(true)
    expect(G().tab).toBe('make')
    expect(useBuilder.getState().active).toBe(false)
    await m.unmount()
  })
})

describe("a door's room", () => {
  it('ends when the bag that came back for it is shut with nothing lined up (past the tour)', async () => {
    openBagOnMake()
    useShards.setState({ deployInto: 7 })
    useTerrain.getState().setSheet(false)
    await later()
    expect(S().deployInto).toBeNull()
  })

  it('stays while a placement from the bag is under way', async () => {
    openBagOnMake()
    useShards.setState({ deployInto: 7 })
    useBagOpen.setState({ returnTo: { tab: 'make', query: '', folder: null, itemsChip: 'loot', blueprintsList: null } })
    useTerrain.getState().setSheet(false)
    await later()
    expect(S().deployInto).toBe(7)
    useShards.setState({ deployInto: null })
  })
})
