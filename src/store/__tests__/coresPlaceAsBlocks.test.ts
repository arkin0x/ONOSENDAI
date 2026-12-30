/**
 * coresPlaceAsBlocks.test.ts: Singularity cores place like any other block (owner, 2026-12-30: "just make singularity
 * cores place like normal blocks. we can add a blueprint for gravity wells"). A core placed alone is a block, one to a
 * cell, stuck as any placed block is; a second core aimed at the same cell is refused as any block is, and no gravity well is
 * ever made by PLACE. The Brawler, built from its blocks with its core and smashed, is the Brawler.
 * The app is loaded afresh with a storage of its own and one fake relay, as the Sailfin's journey is
 * (sailfinJourney.test.ts, whose harness this is): nothing leaves the test.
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

/** The app loaded on a disk, standing in TERRAIN; the Brawler out. */
async function boot(disk: Disk) {
  await shut?.()
  shut = null
  vi.resetModules()
  h.state.ls = disk.ls
  ;(globalThis as { indexedDB: unknown }).indexedDB = disk.idb
  ;(await import('../../lib/ships/released')).setShipReleasedForTest('brawler', true)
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

const MADE = (id: number): boolean => id >= 64 && id <= 191
const place = (app: App, cell: [number, number, number], id: number): void => {
  if (!app.T().inventory.hotbar.includes(id)) app.T().assignSlot(id, 8)
  app.T().selectSlot(app.T().inventory.hotbar.indexOf(id))
  expect(app.T().place(null, { cell, eye: null }), `${id} at ${cell}: ${app.T().message}`).toBe(true)
}

interface Recipe { size: readonly [number, number, number]; cells: Uint16Array }
/** A recipe's blocks placed from the bag and struck. Only blocks of the ground are handed out: a material must be in the bag already. */
async function build(app: App, recipe: Recipe, bare: boolean, before?: () => Promise<void>): Promise<void> {
  const { strike } = await import('../../lib/blueprint/smashRun')
  const [w, tall, d] = recipe.size
  for (let y = 5; y < 7 + tall; y++) for (let z = 7; z < 9 + d; z++) for (let x = 7; x < 9 + w; x++) app.w.setCs(x, y, z, 0)
  const need: Record<number, number> = {}
  for (const id of recipe.cells) if (id) need[id] = (need[id] ?? 0) + 1
  for (const [id, n] of Object.entries(need)) {
    if (MADE(Number(id))) expect(app.count(Number(id)), `material ${id} in the bag`).toBeGreaterThanOrEqual(n)
    else app.T().carry(Number(id), n)
  }
  const had = Object.fromEntries(Object.keys(need).map((id) => [id, app.count(Number(id))]))
  let i = 0
  for (let y = 0; y < tall; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) { const id = recipe.cells[i++]; if (id) place(app, [8 + x, 6 + y, 8 + z], id) }
  for (const [id, n] of Object.entries(need)) expect(app.count(Number(id)), `${id} spent`).toBe(had[id] - n)
  await before?.()
  await strike(hitOf(recipe), bare)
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

/** What the smash would ask first, for the build standing at the building place (lib/blueprint/smashConfirm.ts). */
async function asks(app: App, recipe: Recipe): Promise<string | null> {
  const { smashAsk } = await import('../../lib/blueprint/smashConfirm')
  const { shipsOwnedBy } = await import('../../lib/blueprint/smashRun')
  return smashAsk((x, y, z) => app.w.blockCs(x, y, z), hitOf(recipe), false, undefined, [], shipsOwnedBy(app.me))?.words ?? null
}


const CORE = 196
const wellsNow = async (): Promise<number> => {
  const { useGravityWells } = await import('../useGravityWells')
  const g = useGravityWells.getState()
  return g.owners.reduce((n, o) => n + o.wells.length, 0)
}
const placingNow = async (): Promise<unknown> => (await import('../useGravityWells')).useGravityWells.getState().placing
/** Nothing sent anywhere carries a gravity well: no 3345 entry, alone or in a bag written by this test. */
const noWellSent = (): boolean => h.sent.every((e) => e.kind !== 3345)

describe('Singularity cores place like any other block', () => {
  let app: App
  beforeAll(() => { h.events.length = 0; h.sent.length = 0 })
  afterAll(async () => { vi.restoreAllMocks(); await shut?.(); shut = null })

  it('a core placed alone is a block: one in the cell, one fewer held, no card and no well', async () => {
    app = await boot(newDisk())
    const cell: [number, number, number] = [9, 6, 9]
    for (let y = 5; y < 9; y++) app.w.setCs(9, y, 9, 0)
    app.T().carry(CORE, 2)
    place(app, cell, CORE)
    expect(app.w.blockCs(...cell)).toBe(CORE)
    expect(app.count(CORE)).toBe(1)
    expect(await placingNow()).toBeNull()
    expect(await wellsNow()).toBe(0)
    expect(noWellSent()).toBe(true)
  }, 180_000)

  it('cores never stack into a well: a second at the same cell is refused as any block is; stuck as any placed block is', async () => {
    const cell: [number, number, number] = [9, 6, 9]
    app.T().selectSlot(app.T().inventory.hotbar.indexOf(CORE))
    expect(app.T().place(null, { cell, eye: null })).toBe(false)
    expect(app.w.blockCs(...cell)).toBe(CORE)
    expect(app.count(CORE)).toBe(1)
    expect(await placingNow()).toBeNull()
    expect(await wellsNow()).toBe(0)
    // A placed block stays put with a block in hand (the Hammer or the Compiler strikes it loose), a core as every other.
    expect(app.T().mine({ cell, normal: [0, 1, 0], distance: 1 })).toBe(false)
    expect(app.w.blockCs(...cell)).toBe(CORE)
    expect(await wellsNow()).toBe(0)
    expect(noWellSent()).toBe(true)
  }, 180_000)

  it('the Brawler built with its core and smashed is the Brawler, taken onto the bar', async () => {
    const { BRAWLER } = await import('../../lib/ships/shipDef'), { takeToy } = await import('../../lib/blueprint/smashRun')
    const recipe = BRAWLER.recipe!
    expect([...recipe.cells].filter((id) => id === CORE)).toHaveLength(1)
    // Its materials handed over (crafting them is the Sailfin's journey); the core is a block of the ground, carried.
    const need: Record<number, number> = {}
    for (const id of recipe.cells) if (MADE(id)) need[id] = (need[id] ?? 0) + 1
    for (const [id, n] of Object.entries(need)) app.T().carry(Number(id), n)
    // build() carries the ground's blocks it places, the core among them, and checks each was spent from the bag.
    await build(app, recipe, false, async () => {
      expect(app.w.blockCs(8 + 5, 6 + 1, 8 + 6)).toBe(CORE)
      expect(await placingNow()).toBeNull()
      expect(await asks(app, recipe)).toBeNull()
    })
    expect(standing(app, recipe)).toBe(0)
    const toys = app.useBlueprints.getState().toys
    expect(toys.map((t) => [t.name, t.prize])).toEqual([['The Brawler', { type: 'tool', tool: 'ship', ship: 'brawler' }]])
    expect(await takeToy(toys[0].rowKey)).toBe(true)
    expect(app.T().inventory.ships?.brawler).toBe('made')
    expect(app.T().inventory.hotbar).toContain(BRAWLER.itemId)
    expect(await wellsNow()).toBe(0)
    expect(noWellSent()).toBe(true)
  }, 240_000)
})
