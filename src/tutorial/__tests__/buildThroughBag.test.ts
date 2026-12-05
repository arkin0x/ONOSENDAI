/**
 * buildThroughBag.test.ts - the tour's BUILD SOMETHING step walked end to end through the bag (unified BAG plan, PR 6:
 * the PLACE HERE chooser and "Place an object" are gone). The shard already in the workshop with no PLACE IT row, each
 * press is the one the step points at, the step's note and glow following it (tutorial/buildRoute.ts):
 *
 *   the menu (shut) -> CREATE's BUILD -> the BUILD bar's BUILD (the bag on MAKE) -> SHARDS -> the shard -> PLACE ->
 *   HIDE, and the step is done.
 *
 * A wrong turn on the way (SHARDS › FEED) points back at MINE. Real stores; relays mocked; nothing is published.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publish: vi.fn(async () => ({ ok: true, accepted: [] })), publishMany: vi.fn(async () => ({ ok: true, accepted: [] })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), queryEach: vi.fn(async () => []), relaySet: () => ['wss://relay.test'], readRelaySet: () => ['wss://relay.test'] }))
// TERRAIN opening reads your follows off the general relays (store/terrainShare.ts loadFollows): none here.
vi.mock('../../lib/contacts', async (orig) => ({ ...(await orig() as object), fetchContacts: vi.fn(async () => []), followsOf: vi.fn(async () => []) }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))

import { newShard, type ShardModel } from 'sno-core/shards'
import { useTutorial } from '../../store/useTutorial'
import { usePanelLayout } from '../../store/usePanelLayout'
import { useShards } from '../../store/useShards'
import { useWorkshop } from '../../store/useWorkshop'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { useTerrain } from '../../store/useTerrain'
import { useMenuIsOpen } from '../../hooks/useMenuOpen'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { moveDirection } from '../../lib/moves'
import { aimBagAtEmpty, aimOpenBagAtEmpty, bagClosed, pickInBag, showSource, showTab, useBagOpen } from '../../terrain/bagOpen'
import { placeEntryFromBag } from '../../terrain/bagPlace'
import { openBagOnMake } from '../../terrain/openBag'
import { TUTORIAL_SCRIPT } from '../script'
import { BUILD_STAGES, type BuildStage } from '../buildRoute'

const T = () => useTutorial.getState()
const id = (): string => T().script.steps[T().index].id
/** An empty hotbar slot tapped with the bag shut, as terrain/Hotbar.tsx pressSlot does: the bag aimed at it, then opened. */
const emptySlotTapped = (): void => { aimBagAtEmpty(); useTerrain.setState({ sheet: true }) }

/** The step points at `stage`: its words and its glow. */
const at = (stage: BuildStage): void => {
  expect(T().stepNote, stage).toBe(BUILD_STAGES[stage].note)
  expect(T().stepHighlight, stage).toBe(BUILD_STAGES[stage].glow)
}

function model(name: string): ShardModel {
  return { ...newShard(name), unit: 6, vertices: [{ p: [0, 0, 0], c: [1, 0, 0] }, { p: [2, 0, 0], c: [0, 1, 0] }, { p: [0, 1, 0], c: [0, 0, 1] }], faces: [[0, 1, 2]] }
}

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
  useCyberspace.setState({ live: false })
  useShards.setState({ mine: [], pending: null, placedLast: null, deployStatus: 'idle', deployError: null, deployInto: null })
  useBuilder.getState().exit()
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ returnTo: null })
  useMenuIsOpen.setState({ open: false })
  useTutorial.setState({ script: TUTORIAL_SCRIPT, doneChoices: [] })
  usePanelLayout.setState({ front: null, frontOnly: false })
  await placeSpawn()
})
afterEach(() => {
  T().pause()
  if (useShards.getState().pending) useShards.getState().cancelDeploy()
  useBuilder.getState().exit()
  useTerrain.setState({ sheet: false })
})

describe('BUILD SOMETHING through the bag', () => {
  it('menu, CREATE BUILD, BUILD, SHARDS, the shard, PLACE, HIDE: each pointed at in turn, then done', async () => {
    await import('../buildRoute')
    // Moved to the workshop already, with no PLACE IT row left.
    const tee = model('basilica-hedge-tee')
    useWorkshop.setState({ shards: [tee], currentId: tee.id })
    T().start({ at: 'choice' })
    T().choose('build')
    expect(id()).toBe('build-place')
    at('reopen')

    useMenuIsOpen.setState({ open: true })
    at('build')
    expect(usePanelLayout.getState().front).toBe('create')

    // CREATE's BUILD on the teaching list: BUILD mode, the menu shut behind it.
    useBuilder.getState().toggle()
    useMenuIsOpen.setState({ open: false })
    expect(useBuilder.getState().active).toBe(true)
    at('make')

    // The BUILD bar's BUILD: the bag on MAKE.
    openBagOnMake()
    expect(useBagOpen.getState().tab).toBe('make')
    at('shards')

    showTab('shards')
    at('pick')
    // A wrong turn: FEED is everyone's; MINE has the shard.
    showSource('feed')
    at('mine')
    showSource('mine')
    at('pick')

    const entry = { kind: 'shard' as const, id: tee.id, name: tee.name }
    pickInBag({ tab: 'shards', key: tee.id, name: tee.name, entry })
    at('placeshard')

    expect(placeEntryFromBag('shards', entry)).toBeNull()
    expect(useTerrain.getState().sheet).toBe(false)
    at('place')

    // HIDE, off your avatar.
    const cs = useCyberspace.getState()
    cs.moveCursor(moveDirection(cs.axes(), 'up'))
    cs.moveCursor(moveDirection(useCyberspace.getState().axes(), 'up'))
    expect(T().done).toBe(false)
    await useShards.getState().deploy()
    expect(useShards.getState().deployError).toBeNull()
    expect(useShards.getState().mine).toHaveLength(1)
    expect(T().done).toBe(true)
  })

  it('a bag opened from an empty slot during the step picks the shard, as the step asks; past the step it fills slots again (review of #1147)', async () => {
    await import('../buildRoute')
    const tee = model('basilica-hedge-tee')
    useWorkshop.setState({ shards: [tee], currentId: tee.id })
    T().start({ at: 'choice' })
    T().choose('build')
    useBuilder.getState().toggle()
    // The bag opened from an empty slot, not from BUILD: no slot to fill while the step is up.
    emptySlotTapped()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().forSlot).toBe(false)
    showTab('shards')
    at('pick')
    pickInBag({ tab: 'shards', key: tee.id, name: tee.name, entry: { kind: 'shard', id: tee.id, name: tee.name } })
    at('placeshard')
    // An empty slot tapped with the bag open holds to picking too.
    aimOpenBagAtEmpty()
    expect(useBagOpen.getState().forSlot).toBe(false)
    // Past the step, an empty slot opens the bag for itself again.
    T().pause()
    useTerrain.setState({ sheet: false })
    bagClosed()
    emptySlotTapped()
    expect(useBagOpen.getState().forSlot).toBe(true)
  })

  it('the shard still in OTHER LOOT: ITEMS opens on OTHER LOOT, no tap on its chip; KEY ITEMS chosen after stays (review of #1156)', async () => {
    await import('../buildRoute')
    useWorkshop.setState({ shards: [], currentId: null })
    T().start({ at: 'choice' })
    T().choose('build')
    expect(id()).toBe('build-place')
    // The bag opened on another tab, then ITEMS tapped: OTHER LOOT at once, the step on to ACTIONS.
    useTerrain.setState({ sheet: true })
    showTab('shards')
    showTab('items')
    expect(useBagOpen.getState().itemsChip).toBe('loot')
    at('actions')
    // KEY ITEMS chosen by hand is left alone, and the step points back at OTHER LOOT.
    useBagOpen.setState({ itemsChip: 'keys' })
    expect(useBagOpen.getState().itemsChip).toBe('keys')
    at('keys')
    // Shut and opened again on ITEMS: OTHER LOOT again.
    useTerrain.setState({ sheet: false })
    useTerrain.setState({ sheet: true })
    expect(useBagOpen.getState().itemsChip).toBe('loot')
    // With a shard of yours in the workshop already, ITEMS is not steered.
    useWorkshop.setState({ shards: [model('basilica-hedge-tee')] })
    useBagOpen.setState({ itemsChip: 'keys' })
    showTab('shards')
    showTab('items')
    expect(useBagOpen.getState().itemsChip).toBe('keys')
  })
})
