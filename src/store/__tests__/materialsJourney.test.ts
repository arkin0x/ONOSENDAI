/**
 * materialsJourney.test.ts: a material from the smash to the bag, a build and back, across a reload, a second device, and
 * an app from before materials (lib/materials/released.ts off, which is what that version does with them). Every device
 * is the app loaded afresh with a storage of its own, one fake relay between them. Nothing lost, nothing given twice.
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

// Taking a placed block is the subject elsewhere (store/__tests__/hammerTake.test.ts): here every block is taken as
// ground is, as before the Hammer (owner, 2026-12-26).
vi.mock('../../lib/hammer/hammerRules', async (orig) => ({ ...(await orig<typeof import('../../lib/hammer/hammerRules')>()), takeRule: () => 'take' }))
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
vi.mock('../../lib/materials/released', () => ({ get MATERIALS_RELEASED() { return h.state.on }, materialsOn: () => h.state.on, materialsSwitched: () => false, MATERIALS_WORKER: 'materials' }))

const PLACE = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const HULLPLATE = 64, DARKGLASS = 66
const newDisk = (sk = generateSecretKey()): Disk => ({ ls: new Map([['onosendai:nsec', nip19.nsecEncode(sk)]]), idb: new IDBFactory() })
let shut: (() => Promise<void>) | null = null

/** The app loaded on a disk, `on` with materials, standing in TERRAIN. */
async function boot(disk: Disk, on: boolean) {
  await shut?.()
  shut = null
  vi.resetModules()
  h.state.ls = disk.ls
  h.state.on = on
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
  return { T, useBlueprints, w: s.world, count: (id: number): number => T().inventory.counts[id] ?? 0 }
}
type App = Awaited<ReturnType<typeof boot>>

const place = (app: App, cell: [number, number, number], id: number): void => {
  if (!app.T().inventory.hotbar.includes(id)) app.T().assignSlot(id, 8)
  app.T().selectSlot(app.T().inventory.hotbar.indexOf(id))
  expect(app.T().place(null, { cell, eye: null }), `${id} at ${cell}: ${app.T().message}`).toBe(true)
}
const mine = (app: App, cell: [number, number, number]): void => { expect(app.T().mine({ cell, normal: [0, 1, 0], distance: 1 }), `${cell}: ${app.T().message}`).toBe(true) }

/** A recipe's blocks placed from the bag, struck, and its prize taken. */
async function craft(app: App, cardId: string, bare: boolean): Promise<void> {
  const { MATERIAL_RECIPES } = await import('../../lib/materials/materialRecipes'), { strike, takeToy } = await import('../../lib/blueprint/smashRun')
  const { recipe } = MATERIAL_RECIPES.find((m) => m.cardId === cardId)!, [w, tall, d] = recipe.size
  for (let y = 5; y < 7 + tall; y++) for (let z = 7; z < 9 + d; z++) for (let x = 7; x < 9 + w; x++) app.w.setCs(x, y, z, 0)
  const need: Record<number, number> = {}
  for (const id of recipe.cells) if (id) need[id] = (need[id] ?? 0) + 1
  for (const [id, n] of Object.entries(need)) app.T().carry(Number(id), n)
  let i = 0
  for (let y = 0; y < tall; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) { const id = recipe.cells[i++]; if (id) place(app, [8 + x, 6 + y, 8 + z], id) }
  for (const id of Object.keys(need)) expect(app.count(Number(id))).toBe(0)
  await strike([8, 6, 8], bare)
  const [toy] = app.useBlueprints.getState().toys
  expect(toy?.name, String(app.T().message)).toBeTruthy()
  expect(await takeToy(toy.rowKey)).toBe(true)
  expect(await takeToy(toy.rowKey)).toBe(false)
  expect(app.useBlueprints.getState().toys).toEqual([])
}
const CELLS: Array<[number, number, number]> = [[18, 20, 18], [19, 20, 18], [20, 20, 18], [21, 20, 18], [18, 21, 18]]
const SPARE: [number, number, number] = [19, 21, 18]
const IDS = [HULLPLATE, HULLPLATE, HULLPLATE, HULLPLATE, DARKGLASS]
const standing = (app: App): number[] => CELLS.map((c) => app.w.blockCs(...c))

describe.each([['a new player', false], ['one with a full bag', true]])('%s', (_, full) => {
  const sk = generateSecretKey(), one = newDisk(sk), two = newDisk(sk), old = newDisk(sk), other = newDisk()
  let app: App
  // Each step goes on from the one before, so after one that fails the rest say nothing.
  let broken = false
  const step = (name: string, run: () => Promise<void>): void => it(name, async (ctx) => {
    if (broken) ctx.skip()
    broken = true
    await run()
    broken = false
  }, 120_000)
  const bag = (): number[] => [app.count(HULLPLATE), app.count(DARKGLASS)]
  const soon = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 40_000 })
  beforeAll(() => { h.events.length = 0; h.sent.length = 0 })
  afterAll(async () => { await shut?.(); shut = null })

  step('crafts by hand and with the Compiler, each prize taken once', async () => {
    app = await boot(one, true)
    // Every slot of the bar taken and a great many carried.
    if (full) for (const id of [3, 4, 5, 9, 11, 12, 13, 43, 192, 193]) app.T().carry(id, 500)
    await craft(app, 'game:darkglass', true)
    await craft(app, 'game:hullplate', true)
    await craft(app, 'game:hullplate-bulk', false)
    expect(bag()).toEqual([48, 3])
  })

  step('builds with them', async () => {
    for (const c of CELLS) if (app.w.blockCs(...c)) mine(app, c)
    CELLS.forEach((c, i) => place(app, c, IDS[i]))
    expect(bag()).toEqual([44, 2])
    if (full) expect(app.count(193)).toBe(500)
  })

  step('has it all after a reload', async () => {
    app = await boot(one, true)
    expect(standing(app)).toEqual(IDS)
    expect(bag()).toEqual([44, 2])
  })

  step('mines one back after the reload, and puts it back', async () => {
    mine(app, CELLS[4])
    expect([...bag(), app.w.blockCs(...CELLS[4])]).toEqual([44, 3, 0])
    place(app, CELLS[4], DARKGLASS)
    expect(bag()).toEqual([44, 2])
    app = await boot(one, true)
    expect([bag(), standing(app)]).toEqual([[44, 2], IDS])
  })

  step('has it all on a second device', async () => {
    app = await boot(two, true)
    expect(h.events.filter((e) => e.kind === 33339).length).toBeGreaterThan(0)
    await soon(() => expect(standing(app)).toEqual(IDS))
    expect(bag()).toEqual([44, 2])
  })

  // It has no name for them, and keeps every one.
  step('on the version before materials: sees them, places one, mines it back', async () => {
    app = await boot(old, false)
    await soon(() => expect(standing(app)).toEqual(IDS))
    expect((await import('../../lib/terrain/blocks')).blockName(HULLPLATE)).toBe('Unknown block')
    expect(bag()).toEqual([44, 2])
    if (app.w.blockCs(...SPARE)) mine(app, SPARE)
    place(app, SPARE, HULLPLATE)
    expect(bag()).toEqual([43, 2])
    app = await boot(old, false)
    expect([...bag(), app.w.blockCs(...SPARE)]).toEqual([43, 2, HULLPLATE])
    mine(app, SPARE)
    expect(bag()).toEqual([44, 2])
  })

  step('another player on that version sees them standing, and is given none', async () => {
    app = await boot(other, false)
    await soon(() => expect(standing(app)).toEqual(IDS))
    mine(app, CELLS[0])
    expect(bag()).toEqual([0, 0])
  })

  step('that older version, updated, knows them by name', async () => {
    app = await boot(old, true)
    expect((await import('../../lib/terrain/blocks')).blockName(HULLPLATE)).toBe('Hullplate')
    expect(bag()).toEqual([44, 2])
  })

  step('on the first device again: all of it, once', async () => {
    app = await boot(one, true)
    await soon(() => expect(bag()).toEqual([44, 2]))
    await soon(() => expect(standing(app)).toEqual(IDS))
    if (full) expect(app.count(193)).toBe(500)
  })
})
