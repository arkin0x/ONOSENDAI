/**
 * hiddenBlueprintJourney.test.tsx: a hidden game recipe's one card, from its author's BLUEPRINT tool to the prize in
 * somebody else's bag (lib/blueprint/hiddenRecipes.ts).
 *
 * Every device here is the app loaded afresh with a storage of its own (localStorage and IndexedDB), its own key, and
 * one fake relay between them, so nothing reaches a player except by the relay. The recipe is a stand-in: a real one is
 * never written in this repo. Materials are released here, as they must be before such a card is hidden.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'

interface Disk { ls: Map<string, string>; idb: IDBFactory }
const h = vi.hoisted(() => {
  const state = { ls: new Map<string, string>() }
  const page = globalThis as { window?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  page.window ??= globalThis
  page.addEventListener ??= () => {}
  page.removeEventListener ??= () => {}
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return state.ls.size },
    key: (i: number) => [...state.ls.keys()][i] ?? null,
    getItem: (k: string) => state.ls.get(k) ?? null,
    setItem: (k: string, v: string) => { state.ls.set(k, String(v)) },
    removeItem: (k: string) => { state.ls.delete(k) },
    clear: () => { state.ls.clear() },
  }
  type Ev = { id: string; pubkey: string; kind: number; created_at: number; tags: string[][]; content: string; sig: string }
  type F = { ids?: string[]; kinds?: number[]; authors?: string[]; [tag: `#${string}`]: string[] | undefined }
  const events: Ev[] = []
  /** Everything ever sent, replaced or not. */
  const sent: Ev[] = []
  const address = (e: Ev): string => (e.kind >= 30000 && e.kind < 40000 ? `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')?.[1] ?? ''}` : e.kind >= 10000 && e.kind < 20000 ? `${e.kind}:${e.pubkey}` : e.id)
  const fits = (f: F, e: Ev): boolean => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey))
    && Object.entries(f).every(([k, v]) => !k.startsWith('#') || !v || e.tags.some((t) => t[0] === k.slice(1) && (v as string[]).includes(t[1])))
  return {
    state, events, sent,
    ask: (f: F): Ev[] => events.filter((e) => fits(f, e)),
    take: (e: Ev): void => {
      sent.push(e)
      const i = events.findIndex((x) => address(x) === address(e))
      if (i >= 0) { if (events[i].created_at > e.created_at) return; events.splice(i, 1) }
      events.push(e)
    },
  }
})

vi.mock('../../lib/relay', async (orig) => {
  const real = await orig<typeof import('../../lib/relay')>()
  const url = real.CYBERSPACE_RELAY
  return {
    ...real, ...(await import('../../test/offlineRelay')).offlineRelay,
    relaySet: () => [url], readRelaySet: () => [url],
    publish: async (e: never) => { h.take(e); return { ok: true } },
    publishMany: async (_: string[], e: never) => { h.take(e); return { ok: true, accepted: [url] } },
    query: async (f: never) => h.ask(f), queryAny: async (_: string[], f: never) => h.ask(f),
    queryChecked: async (f: never) => ({ events: h.ask(f), trouble: null, whole: true }),
    queryEach: async (f: never) => [{ url, outcome: 'answered', events: h.ask(f) }],
  }
})
vi.mock('../../lib/materials/released', async (orig) => ({ ...(await orig<object>()), MATERIALS_RELEASED: true, materialsOn: () => true, materialsSwitched: () => false }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../blueprint/BlueprintModel', () => ({ BlueprintModel: () => null }))

import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

/** The build: three materials in an L. Nothing like any real recipe. */
const PLACE = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const GAME_TITLE = 'The Test Ship'
const CARD_TITLE = 'Something in the dark'
const PRIZE_COUNT = 5

const opened: Array<{ shut: () => Promise<void> }> = []

/** The app loaded on a disk: a reload when the disk was used before. */
async function boot(disk: Disk, lookup?: string) {
  for (const d of opened.splice(0)) await d.shut()
  vi.resetModules()
  h.state.ls = disk.ls
  ;(globalThis as { indexedDB: unknown }).indexedDB = disk.idb
  const { useCyberspace, chainReadyToDraw, chainStand } = await import('../../store/useCyberspace')
  const { useBlueprints } = await import('../../store/useBlueprints')
  const { useShards } = await import('../../store/useShards')
  const { useTerrain, terrainSession } = await import('../../store/useTerrain')
  const { useWalk } = await import('../../store/useWalk')
  const { setHiddenRecipesForTest } = await import('../../lib/blueprint/hiddenRecipes')
  const recipes = await import('../../lib/materials/materialRecipes')
  const { startInventorySync } = await import('../../store/inventorySyncLive')
  const sync = await import('../../store/inventorySync')
  if (lookup) setHiddenRecipesForTest([{ title: GAME_TITLE, prizes: { [lookup]: { type: 'block', block: recipes.CHROMEBLADE, count: PRIZE_COUNT } } }])
  useWalk.setState({ gravity: false })
  // Its saved chain is read first (it stands at its spawn until then), and then it is where the card is.
  await chainReadyToDraw()
  await vi.waitFor(() => expect(chainStand()).not.toBe('reading'), { timeout: 20_000 })
  useCyberspace.setState({ position: { ...PLACE }, cursor: { ...PLACE }, anchor: { ...PLACE }, plane: 0, headPlane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: true })
  await useBlueprints.getState().load(useCyberspace.getState().identity.pubkey)
  startInventorySync()
  const app = { useCyberspace, useBlueprints, useShards, useTerrain, recipes, sync, field: () => terrainSessionNow(), me: useCyberspace.getState().identity.pubkey }
  const mod = await import('../../store/useTerrain')
  const terrainSessionNow = () => mod.terrainSession
  void terrainSession
  opened.push({ shut: async () => {
    if (useTerrain.getState().active) await useTerrain.getState().exit()
    await sync.syncInventory().catch(() => {})
    await sync.inventorySettled()
    await new Promise((r) => setTimeout(r, 50))
    sync.resetInventorySync()
  } })
  return app
}
type App = Awaited<ReturnType<typeof boot>>

const newDisk = (sk = generateSecretKey()): Disk => ({ ls: new Map([['onosendai:nsec', nip19.nsecEncode(sk)]]), idb: new IDBFactory() })
const held = (app: App): number => app.useTerrain.getState().inventory.counts[app.recipes.CHROMEBLADE] ?? 0
const secretOf = async (r: App['recipes']) => (await import('../../lib/blueprint/arrangement')).arrangementFrom([{ at: [0, 0, 0], id: r.COIL }, { at: [0, 1, 0], id: r.STRUT }, { at: [1, 1, 0], id: r.HULLPLATE }])!

/** SEAL in the BLUEPRINT tool, by its own buttons. Returns the card kept. */
async function sealInTool(app: App) {
  const { mount } = await import('../../test/elementRoot')
  const { BlueprintTool } = await import('../blueprint/BlueprintTool')
  const { useBlueprintTool } = await import('../../store/useBlueprintTool')
  const { fromPayload } = await import('sno-core/shards')
  const shard = fromPayload({ v: 2, name: 'Paperweight', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] }, 'paper')!
  useBlueprintTool.setState({ open: true, view: 'make', step: 3, arrangement: await secretOf(app.recipes), prize: { shard, name: 'Paperweight' } as never, reveal: 'hidden', lock: 'standard', title: CARD_TITLE, sealing: false, error: null })
  const m = await mount(createElement(BlueprintTool))
  const button = (name: string) => m.all().find((b) => b.type === 'button' && (b.props['aria-label'] === name || String(b.props.className).includes(name)))!
  ;(button('bpt-go--seal').props.onClick as () => void)()
  await vi.waitFor(() => expect([useBlueprintTool.getState().error, app.useBlueprints.getState().cards.length]).toEqual([null, 1]), { timeout: 20_000 })
  await vi.waitFor(() => expect(useBlueprintTool.getState().view).toBe('list'))
  useBlueprintTool.setState({ open: false })
  await m.unmount?.()
  return { card: app.useBlueprints.getState().cards[0] }
}

/** Left where the author stands, from BLUEPRINTS. */
async function leaveCard(app: App): Promise<void> {
  const { startPlaceBlueprint } = await import('../../lib/blueprint/place')
  expect(startPlaceBlueprint(app.useBlueprints.getState().cards[0], 'here')).toBeNull()
  app.useShards.getState().setDeployHeight(6)
  await app.useShards.getState().deploy()
  expect([app.useShards.getState().deployStatus, app.useShards.getState().deployError]).toEqual(['done', null])
}

/** What a player standing there finds, with a key made from the place alone, and takes as TAKE A COPY does (hud/ItemRows.tsx). */
async function findCard(app: App): Promise<void> {
  const { regionKeyAt } = await import('../../lib/shardCrypto')
  const { bytesToHex } = await import('../../lib/events')
  const region = regionKeyAt(PLACE, 6, 12)
  await app.useShards.getState().rescan(region.lookupId, bytesToHex(region.key))
  const cards = Object.values(app.useShards.getState().discovered).filter((x) => x.type === 'blueprint')
  expect(cards).toHaveLength(1)
  const [item] = cards
  const { reach } = await import('../../store/onSite')
  const { chainStand } = await import('../../store/useCyberspace')
  expect([reach(item.eventId, item), chainStand()]).toEqual(['here', { at: PLACE, plane: 0 }])
  expect(app.useBlueprints.getState().addFound(item.blueprint!.record, item.author, { id: item.eventId, place: item })).not.toBeNull()
}

/** Built block by block in the open air in TERRAIN and smashed, as a player does. */
async function buildAndSmash(app: App): Promise<void> {
  const { chunkKey, chunkOf } = await import('../../lib/terrain/coords')
  const { strike } = await import('../../lib/blueprint/smashRun')
  const T = app.useTerrain.getState
  await T().enter()
  const key = chunkKey(chunkOf(PLACE.x, PLACE.y, PLACE.z, 0))
  if (!app.field()!.world.slotByKey(key)?.surveyed) await T().survey(key)
  const O = [19, 13, 19]
  const air: Array<[number, number, number]> = []
  for (let x = -2; x <= 3; x++) for (let y = -2; y <= 3; y++) for (let z = -2; z <= 2; z++) air.push([O[0] + x, O[1] + y, O[2] + z])
  expect(T().clear(air)).toBeNull()
  const { COIL, STRUT, HULLPLATE } = app.recipes
  for (const [dx, dy, id] of [[0, 0, COIL], [0, 1, STRUT], [1, 1, HULLPLATE]] as const) {
    T().carry(id)
    T().assignSlot(id, T().inventory.slot)
    expect(T().place(null, { cell: [O[0] + dx, O[1] + dy, O[2]] } as never), T().message ?? '').toBe(true)
  }
  expect([COIL, STRUT, HULLPLATE].map((id) => T().inventory.counts[id] ?? 0)).toEqual([0, 0, 0])
  await strike([O[0], O[1], O[2]], true)
}

beforeEach(() => { h.events.length = 0; h.sent.length = 0 })
afterEach(async () => { for (const d of opened.splice(0)) await d.shut() })

it('one card: sealed, left LIVE, found by someone else, checked, listed, built, smashed, and the prize kept', async () => {
  const authorDisk = newDisk()
  let author = await boot(authorDisk)
  const { keyOf } = await import('../../lib/blueprint/keyClient')
  // The list ships first: the lookup is made from the blocks, before any card exists.
  const { lookup } = await keyOf(await secretOf(author.recipes))

  // SEALED, LIVE. It is the listed one, and its record goes nowhere.
  author = await boot(authorDisk, lookup)
  const sealed = await sealInTool(author)
  expect(sealed.card.lookup).toBe(lookup)
  expect(sealed.card.published).toBe(false)
  expect(h.sent.filter((e) => e.kind === 33343)).toEqual([])

  // LEFT, LIVE: in its bag, encrypted to the place.
  await leaveCard(author)
  expect(h.sent.some((e) => e.kind === 33330)).toBe(true)
  // Neither the record nor the card is ever sent by itself, and nothing sent names the recipe or shows it.
  expect(h.sent.filter((e) => e.kind === 33343 || e.kind === 3343)).toEqual([])
  const wire = JSON.stringify(h.sent)
  for (const secret of [lookup, sealed.card.record.id, sealed.card.record.content, CARD_TITLE]) expect(wire).not.toContain(secret)

  // FOUND by another player, on another device.
  const sk = generateSecretKey()
  const phone = newDisk(sk)
  let player = await boot(phone, lookup)
  expect(player.me).toBe(getPublicKey(sk))
  expect(player.me).not.toBe(author.me)
  expect(player.useBlueprints.getState().cards).toEqual([])
  await findCard(player)
  const card = () => player.useBlueprints.getState().cards.find((c) => c.lookup === lookup)!
  expect(card().source).toBe('found')

  // CHECKED: its blocks do answer to its lookup, so the game names what they build.
  await vi.waitFor(() => expect(card().verified).toBe(true), { timeout: 20_000 })
  const { knownBuildsOf } = await import('../../lib/blueprint/knownBuilds')
  expect(knownBuildsOf([card()], new Set())).toMatchObject([{ name: GAME_TITLE, hidden: true }])

  // LISTED in BLUEPRINTS.
  {
    const { mountItemsAndBag, shutBag } = await import('../../test/bagMount')
    const m = await mountItemsAndBag({ open: 'blueprints' })
    expect(m.says(CARD_TITLE)).toBe(true)
    shutBag()
    await m.unmount?.()
  }

  // BUILT and SMASHED: the game's own prize, not the paperweight sealed in the card.
  await buildAndSmash(player)
  const toys = player.useBlueprints.getState().toys
  expect(toys).toMatchObject([{ name: GAME_TITLE, maker: 'game', lookup, prize: { type: 'block', count: PRIZE_COUNT } }])
  expect(card().built).toBe(1)

  // IN HAND, once.
  const { takeToy } = await import('../../lib/blueprint/smashRun')
  expect(await takeToy(toys[0].rowKey)).toBe(true)
  expect(await takeToy(toys[0].rowKey)).toBe(false)
  expect(held(player)).toBe(PRIZE_COUNT)

  // After a RELOAD: the prize once, the card still checked and counted.
  player = await boot(phone, lookup)
  await player.useTerrain.getState().enter()
  await vi.waitFor(() => expect(held(player)).toBe(PRIZE_COUNT))
  expect(player.useBlueprints.getState().toys).toEqual([])
  expect(card()).toMatchObject({ verified: true, built: 1 })

  // On a SECOND DEVICE of the same player: nothing but the key to begin with.
  player = await boot(newDisk(sk), lookup)
  await player.sync.syncInventory(false)
  await player.useTerrain.getState().enter()
  await vi.waitFor(() => expect(held(player)).toBe(PRIZE_COUNT))
  // And still never told to anyone.
  expect(h.sent.filter((e) => e.kind === 33343 || e.kind === 3343)).toEqual([])
}, 180_000)
