/**
 * voidsirenJourney.test.ts: the Voidsiren from the first Voidpearl to one of your own (owner, 2026-12-23). The first
 * Voidpearl held shows its blueprint; its 64 blocks built from the bag and smashed are the instrument, taken once, kept
 * over a reload and on every device; a second build is asked about first and gives nothing more. A device whose app is
 * older than it keeps it in the record, and a melody can be played with it wherever it lies.
 * The app is loaded afresh with a storage of its own and one fake relay, as the Sailfin's journey is.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { generateSecretKey, nip19 } from 'nostr-tools'

interface Disk { ls: Map<string, string>; idb: IDBFactory }
const h = vi.hoisted(() => {
  const state = { ls: new Map<string, string>(), on: true }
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
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))

const PLACE = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const newDisk = (sk = generateSecretKey()): Disk => ({ ls: new Map([['onosendai:nsec', nip19.nsecEncode(sk)]]), idb: new IDBFactory() })
let shut: (() => Promise<void>) | null = null

/** The app loaded on a disk, standing in TERRAIN. */
async function boot(disk: Disk) {
  await shut?.()
  shut = null
  vi.resetModules()
  h.state.ls = disk.ls
  ;(globalThis as { indexedDB: unknown }).indexedDB = disk.idb
  const { useCyberspace, chainReadyToDraw, chainStand } = await import('../useCyberspace'), { useBlueprints } = await import('../useBlueprints'), terrain = await import('../useTerrain'), sync = await import('../inventorySync')
  const { startInventorySync } = await import('../inventorySyncLive'), { chunkKey, chunkOf } = await import('../../lib/terrain/coords')
  ;(await import('../useWalk')).useWalk.setState({ gravity: false })
  await chainReadyToDraw()
  await vi.waitFor(() => expect(chainStand()).not.toBe('reading'), { timeout: 20_000 })
  useCyberspace.setState({ position: { ...PLACE }, cursor: { ...PLACE }, anchor: { ...PLACE }, plane: 0, headPlane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: true })
  await useBlueprints.getState().load(useCyberspace.getState().identity.pubkey)
  startInventorySync()
  const T = terrain.useTerrain.getState
  // Blocks go to the relay and come from it (store/terrainShare.ts); no worker and no network here.
  const share = await import('../terrainShare'), { verifyEvent } = await import('nostr-tools'), { generate } = await import('../../lib/terrain/generate'), { builderKeyValid } = await import('../../lib/terrain/blockLayer'), { spawnTemplate } = await import('../../lib/events')
  share.sceneDraws(true)
  share.setShareDeps({
    live: () => true, publish: async (e) => { h.take(e as never); return { ok: true } }, query: async (f) => h.ask(f as never) as never,
    keyStatus: async (author, keys) => new Map(keys.map((k) => [k, builderKeyValid(k, h.events.filter((e) => e.pubkey === author && e.kind === 3333) as never) ? 'valid' : 'void'] as const)),
    ground: async (b, r) => generate(b, null, r).blocks, muted: () => new Set(), follows: async () => [], othersNear: () => false, verify: (e) => verifyEvent(e as never), now: () => Date.now(),
  })
  await T().enter()
  // This device's own builder key is named by the next move signed on it.
  const me = useCyberspace.getState().identity.pubkey
  h.take(await useCyberspace.getState().signEvent(spawnTemplate(me, Math.floor(Date.now() / 1000))) as never)
  await share.confirmTags()
  await vi.waitFor(() => expect(terrain.terrainSession?.kept).toBe('ready'), { timeout: 20_000 })
  const key = chunkKey(chunkOf(PLACE.x, PLACE.y, PLACE.z, 0)), s = terrain.terrainSession!
  if (!s.world.slotByKey(key)?.surveyed) await T().survey(key)
  await sync.syncInventory()
  await sync.inventorySettled()
  shut = async () => {
    await share.flush('test')
    await T().exit()
    await sync.syncInventory().catch(() => {})
    await sync.inventorySettled()
    await new Promise((r) => setTimeout(r, 100))
    sync.resetInventorySync()
  }
  return { T, useBlueprints, useCyberspace, me, w: s.world, count: (id: number): number => T().inventory.counts[id] ?? 0 }
}
type App = Awaited<ReturnType<typeof boot>>

const place = (app: App, cell: [number, number, number], id: number): void => {
  if (!app.T().inventory.hotbar.includes(id)) app.T().assignSlot(id, 8)
  app.T().selectSlot(app.T().inventory.hotbar.indexOf(id))
  expect(app.T().place(null, { cell, eye: null }), `${id} at ${cell}: ${app.T().message}`).toBe(true)
}

interface Recipe { size: readonly [number, number, number]; cells: Uint16Array }
/** A recipe's blocks placed from the bag and struck. */
async function build(app: App, recipe: Recipe, before?: () => Promise<void>): Promise<void> {
  const { strike } = await import('../../lib/blueprint/smashRun')
  const [w, tall, d] = recipe.size
  for (let y = 5; y < 7 + tall; y++) for (let z = 7; z < 9 + d; z++) for (let x = 7; x < 9 + w; x++) app.w.setCs(x, y, z, 0)
  const need: Record<number, number> = {}
  for (const id of recipe.cells) if (id) need[id] = (need[id] ?? 0) + 1
  for (const [id, n] of Object.entries(need)) app.T().carry(Number(id), n)
  const had = Object.fromEntries(Object.keys(need).map((id) => [id, app.count(Number(id))]))
  let i = 0
  for (let y = 0; y < tall; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) { const id = recipe.cells[i++]; if (id) place(app, [8 + x, 6 + y, 8 + z], id) }
  for (const [id, n] of Object.entries(need)) expect(app.count(Number(id)), `${id} spent`).toBe(had[id] - n)
  await before?.()
  await strike(hitOf(recipe), false)
}
/** A block of the build to strike: its first, since a corner of its box may be empty. */
function hitOf(recipe: Recipe): [number, number, number] {
  const [w, , d] = recipe.size, i = recipe.cells.findIndex((id) => id > 0)
  return [8 + (i % w), 6 + Math.floor(i / (w * d)), 8 + (Math.floor(i / w) % d)]
}
const standing = (app: App, recipe: Recipe): number => {
  const [w, tall, d] = recipe.size
  let n = 0
  for (let y = 0; y < tall; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) if (app.w.blockCs(8 + x, 6 + y, 8 + z)) n++
  return n
}
/** What the smash would ask first, for the build standing at the building place (lib/blueprint/smashConfirm.ts). */
async function asks(app: App, recipe: Recipe): Promise<string | null> {
  const { smashAsk } = await import('../../lib/blueprint/smashConfirm'), { shipsOwnedBy, hasVoidsirens } = await import('../../lib/blueprint/smashRun'), { knownNow } = await import('../knownBuildsNow')
  const ask = smashAsk((x, y, z) => app.w.blockCs(x, y, z), hitOf(recipe), false, undefined, knownNow(), shipsOwnedBy(app.me), () => hasVoidsirens(app.me))
  if (ask) expect(ask.always).toBe(ask.words.startsWith('You already have') ? true : undefined)
  return ask?.words ?? null
}

/** Every gift checked, as the app does when the bag changes (lib/blueprint/gameBlueprint.ts startCompilerGrant). */
async function gifts(app: App): Promise<void> {
  const { gameGifts, grantGiftIfDue } = await import('../../lib/blueprint/gameBlueprint'), { collectedFor } = await import('../inventorySync')
  const counts = { ...collectedFor(app.me), ...app.T().inventory.counts }
  for (const g of gameGifts()) await grantGiftIfDue(g, app.me, counts, async () => ({}))
}
const CARD = 'game:voidsiren', PEARL = 193
const holds = (app: App): boolean => app.useBlueprints.getState().cards.some((c) => c.rowKey === `${app.me}/${CARD}`)
/** Its recipe, read from the app as loaded. */
const recipeNow = async (): Promise<Recipe> => (await import('../../lib/voidsiren/recipe')).VOIDSIREN_RECIPE
const AGAIN = 'You already have The Voidsiren. This makes a second one.'

describe('the Voidsiren, from the first Voidpearl to one of your own', () => {
  const sk = generateSecretKey(), one = newDisk(sk)
  let app: App
  let broken = false
  const step = (name: string, run: () => Promise<void>): void => it(name, async (ctx) => {
    if (broken) ctx.skip()
    broken = true
    await run()
    broken = false
  }, 180_000)
  /** Whether it is theirs: in the bag shown, in the record, and how many slots have it. */
  const theirs = async (): Promise<[boolean, boolean, number]> => {
    const { inventoryRecordFor, inventorySettled } = await import('../inventorySync'), inv = app.T().inventory
    await inventorySettled()
    return [inv.voidsiren === 'made', inventoryRecordFor(app.me).tools.voidsiren !== undefined, inv.hotbar.filter((id) => id === 1010).length]
  }
  /** How many are theirs: by the bag shown, and by the record read into an empty bag. */
  const many = async (): Promise<[number, number]> => {
    const { inventoryRecordFor, inventorySettled } = await import('../inventorySync'), { voidsirensHeld, emptyInventory } = await import('../../lib/terrain/terrainDb'), { inventoryFrom } = await import('../../lib/inventoryRecord')
    await inventorySettled()
    return [voidsirensHeld(app.T().inventory), voidsirensHeld(inventoryFrom(emptyInventory(), inventoryRecordFor(app.me)))]
  }
  beforeAll(() => { h.events.length = 0; h.sent.length = 0 })
  afterAll(async () => { vi.restoreAllMocks(); await shut?.(); shut = null })

  step('its other blocks show nothing, not even a word of it; the first Voidpearl shows its blueprint, once', async () => {
    app = await boot(one)
    for (const id of [9, 10, 13, 40, 42, 194, 195]) app.T().carry(id, 1)
    await gifts(app)
    expect(holds(app)).toBe(false)
    const { knownNow } = await import('../knownBuildsNow'), { knownName, toldRecipes } = await import('../../lib/blueprint/knownBuilds')
    const named = async (): Promise<string | null> => knownName(await recipeNow() as never, knownNow())
    const told = (): boolean => toldRecipes(knownNow()).some((b) => /Voidsiren/.test(b.name))
    expect([await named(), told()]).toEqual([null, false])
    app.T().carry(PEARL, 1)
    await gifts(app)
    await gifts(app)
    expect(app.useBlueprints.getState().cards.filter((c) => c.rowKey === `${app.me}/${CARD}`)).toHaveLength(1)
    expect([await named(), told()]).toEqual(['The Voidsiren', true])
  })

  step('a Voidpearl held once, long placed or on another device, shows it too', async () => {
    const { giftDue, VOIDSIREN_GIFT } = await import('../../lib/blueprint/gameBlueprint'), { collectedFor } = await import('../inventorySync')
    place(app, [20, 6, 20], PEARL)
    expect(app.count(PEARL)).toBe(0)
    expect(giftDue(VOIDSIREN_GIFT, app.me, { ...collectedFor(app.me), ...app.T().inventory.counts })).toBe(true)
  })

  step('a block wrong: said before the smash, and nothing is won', async () => {
    const right = await recipeNow(), wrong = { size: right.size, cells: Uint16Array.from(right.cells) }
    wrong.cells[wrong.cells.findIndex((id) => id === 13)] = 9
    await build(app, wrong, async () => { expect(await asks(app, wrong)).toMatch(/Won't make the Voidsiren/) })
    expect(app.useBlueprints.getState().toys).toEqual([])
    expect(await theirs()).toEqual([false, false, 0])
  })

  step('built right and smashed, it is the instrument: taken once, in a slot', async () => {
    const { takeToy } = await import('../../lib/blueprint/smashRun'), recipe = await recipeNow()
    await build(app, recipe, async () => { expect(await asks(app, recipe)).toBeNull() })
    expect(standing(app, recipe)).toBe(0)
    const [toy, ...more] = app.useBlueprints.getState().toys
    expect([toy.name, toy.prize, more.length]).toEqual(['The Voidsiren', { type: 'tool', tool: 'voidsiren' }, 0])
    const before = app.T().inventory
    expect(await takeToy(toy.rowKey)).toBe(true)
    const at = app.T().inventory.hotbar.indexOf(1010)
    expect(app.T().message).toBe(`The Voidsiren: slot ${at + 1}.`)
    expect(await takeToy(toy.rowKey)).toBe(false)
    expect(await theirs()).toEqual([true, true, 1])
    expect(await many()).toEqual([1, 1])
    // It took a slot whose block had run out, and nothing still held was pushed off.
    expect(before.counts[before.hotbar[at]] ?? 0).toBe(0)
    expect(app.T().inventory.hotbar.filter((id, i) => i !== at && id !== before.hotbar[i])).toEqual([])
  })

  step('put away by hand it is still theirs, a melody can be played, and the bag puts it back', async () => {
    const at = app.T().inventory.hotbar.indexOf(1010), { voidsirenOwned } = await import('../../lib/voidsiren/item')
    app.T().emptySlot(at)
    expect(await theirs()).toEqual([true, true, 0])
    expect(voidsirenOwned(app.T().inventory)).toBe(true)
    app.T().assignSlot(1010, at)
    expect(await theirs()).toEqual([true, true, 1])
  })

  step('after a reload it is there, in its slot, and so is the blueprint', async () => {
    const at = app.T().inventory.hotbar.indexOf(1010)
    app = await boot(one)
    expect(await theirs()).toEqual([true, true, 1])
    expect(app.T().inventory.hotbar.indexOf(1010)).toBe(at)
    expect(holds(app)).toBe(true)
    expect(app.useBlueprints.getState().toys).toEqual([])
  })

  step('a second build asks first, and says it makes a second one; smashed, it is one more of their own, in the same slot', async () => {
    const { takeToy } = await import('../../lib/blueprint/smashRun'), recipe = await recipeNow()
    await build(app, recipe, async () => { expect(await asks(app, recipe)).toBe(AGAIN) })
    const [toy] = app.useBlueprints.getState().toys
    // Smashed and waiting to be taken, it already counts for the next question.
    const { hasVoidsirens } = await import('../../lib/blueprint/smashRun')
    expect(hasVoidsirens(app.me)).toBe(2)
    expect(await takeToy(toy.rowKey)).toBe(true)
    expect(app.T().message).toBe('Voidsiren: you have 2 now.')
    expect(await theirs()).toEqual([true, true, 1])
    expect(await many()).toEqual([2, 2])
    // The same prize taken again is no third.
    expect(await takeToy(toy.rowKey)).toBe(false)
    expect(await many()).toEqual([2, 2])
  })

  step('their other device has both, and a third build there is asked as another one', async () => {
    app = await boot(newDisk(sk))
    const recipe = await recipeNow()
    expect(await theirs()).toEqual([true, true, 1])
    expect(await many()).toEqual([2, 2])
    await build(app, recipe, async () => { expect(await asks(app, recipe)).toBe('You already have 2 Voidsirens. This makes another one.') })
    const { takeToy } = await import('../../lib/blueprint/smashRun'), [toy] = app.useBlueprints.getState().toys
    expect(await takeToy(toy.rowKey)).toBe(true)
    expect(app.T().message).toBe('Voidsiren: you have 3 now.')
    expect(await many()).toEqual([3, 3])
  })

  step('an app from before it writes the record in between: it is still there', async () => {
    const OLD = await import('../../lib/salvage/__tests__/fixtures/recordBeforeSalvage'), { decodeRecord, inventoryFrom } = await import('../../lib/inventoryRecord'), { emptyInventory } = await import('../../lib/terrain/terrainDb')
    const { inventoryRecordFor } = await import('../inventorySync'), { encodeRecord } = await import('../../lib/inventoryRecord'), id = 'b'.repeat(16)
    const mine = encodeRecord(inventoryRecordFor(app.me)), its = OLD.withDelta(OLD.emptyRecord(), id, { add: { 1: 5 }, spend: {}, compiler: true }, 1_790_000_000)
    for (const merged of [OLD.mergeRecords(its, OLD.decodeRecord(mine)), OLD.mergeRecords(OLD.decodeRecord(mine), its)]) {
      // It shows nothing of it, and what it writes after mining and spending still says it.
      const wrote = OLD.withDelta(merged, id, { add: { 9: 3 }, spend: { 1: 2 }, compiler: false }, 1_790_000_100)
      const back = decodeRecord(OLD.planRecord(wrote, id, 1_790_000_200).text)
      expect(back.tools.voidsiren).toBe(inventoryRecordFor(app.me).tools.voidsiren)
      expect(inventoryFrom(emptyInventory(), back).voidsiren).toBe('made')
      // Every one of them, too.
      const { voidsirensHeld } = await import('../../lib/terrain/terrainDb')
      expect(voidsirensHeld(inventoryFrom(emptyInventory(), back))).toBe(3)
    }
  })

  step('an older tab of this device that kept the bag without it: the record brings it back', async () => {
    const { readOwner, openTerrainDb, writeInventory } = await import('../../lib/terrain/terrainDb')
    await shut?.()
    shut = null
    ;(globalThis as { indexedDB: unknown }).indexedDB = one.idb
    const db = await openTerrainDb(), kept = (await readOwner(db, app.me)).inventory
    expect(kept.voidsiren).toBe('made')
    const { voidsiren: _v, ...without } = kept
    await writeInventory(db, app.me, { ...without, hotbar: kept.hotbar.map((id) => (id === 1010 ? 0 : id)) })
    db.close()
    app = await boot(one)
    expect(await theirs()).toEqual([true, true, 1])
  })
})
