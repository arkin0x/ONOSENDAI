/**
 * sailfinJourney.test.ts: the Sailfin from nothing to flying (owner, 2026-12-22). A new player crafts its materials
 * from their real recipes, out of blocks of the ground, and the first one crafted shows its blueprint. They build its
 * blocks from the bag, smash it, take the ship, sit in it and fly. A second build is a second ship, with a tank of its
 * own, on every device of theirs; one block short it is none. Until the Sailfin is out
 * (lib/ships/released.ts) none of this happens: no blueprint, and the same build yields nothing.
 * The app is loaded afresh with a storage of its own and one fake relay, as the materials' journey is.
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

/** The app loaded on a disk, standing in TERRAIN; the Sailfin out when `out`. */
async function boot(disk: Disk, out: boolean) {
  await shut?.()
  shut = null
  vi.resetModules()
  h.state.ls = disk.ls
  ;(globalThis as { indexedDB: unknown }).indexedDB = disk.idb
  ;(await import('../../lib/ships/released')).setShipReleasedForTest('sailfin', out)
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
async function asks(app: App, recipe: Recipe): Promise<string | null> {
  const { smashAsk } = await import('../../lib/blueprint/smashConfirm')
  const { shipsOwnedBy } = await import('../../lib/blueprint/smashRun')
  return smashAsk((x, y, z) => app.w.blockCs(x, y, z), hitOf(recipe), false, undefined, [], shipsOwnedBy(app.me))?.words ?? null
}

/** A material crafted from its real recipe, its prize taken. */
async function craft(app: App, cardId: string, times = 1): Promise<void> {
  const { MATERIAL_RECIPES } = await import('../../lib/materials/materialRecipes'), { takeToy } = await import('../../lib/blueprint/smashRun')
  const m = MATERIAL_RECIPES.find((r) => r.cardId === cardId)!
  for (let n = 0; n < times; n++) {
    await build(app, m.recipe, Math.max(...m.recipe.size) <= 3)
    const [toy] = app.useBlueprints.getState().toys
    expect(toy?.name, `${cardId}: ${app.T().message}`).toBeTruthy()
    expect(await takeToy(toy.rowKey)).toBe(true)
    expect(app.useBlueprints.getState().toys).toEqual([])
  }
}
/** Every gift checked, as the app does when the bag changes (lib/blueprint/gameBlueprint.ts startCompilerGrant). */
async function gifts(app: App): Promise<void> {
  const { gameGifts, grantGiftIfDue } = await import('../../lib/blueprint/gameBlueprint'), { collectedFor } = await import('../inventorySync')
  const counts = { ...collectedFor(app.me), ...app.T().inventory.counts }
  for (const g of gameGifts()) await grantGiftIfDue(g, app.me, counts, async () => ({}))
}
const CARD = 'game:ship-sailfin'
const holds = (app: App): boolean => app.useBlueprints.getState().cards.some((c) => c.rowKey === `${app.me}/${CARD}`)

describe('the Sailfin, from nothing to flying', () => {
  const sk = generateSecretKey(), one = newDisk(sk)
  let app: App
  let broken = false
  const step = (name: string, run: () => Promise<void>): void => it(name, async (ctx) => {
    if (broken) ctx.skip()
    broken = true
    await run()
    broken = false
  }, 180_000)
  beforeAll(() => { h.events.length = 0; h.sent.length = 0 })
  afterAll(async () => { vi.restoreAllMocks(); await shut?.(); shut = null })

  step('not out: materials crafted show no blueprint of it, and its build yields nothing', async () => {
    app = await boot(newDisk(), false)
    const { SAILFIN } = await import('../../lib/ships/shipDef'), { gameGifts } = await import('../../lib/blueprint/gameBlueprint')
    expect(gameGifts().some((g) => g.cardId === CARD)).toBe(false)
    await craft(app, 'game:strut')
    await gifts(app)
    expect(holds(app)).toBe(false)
    // The whole ship built anyway, its materials handed over for this one check: the smash makes nothing of it.
    for (const id of new Set(SAILFIN.recipe!.cells)) if (MADE(id)) app.T().carry(id, 40)
    await build(app, SAILFIN.recipe!, false)
    expect(app.useBlueprints.getState().toys).toEqual([])
    expect(app.T().inventory.ships?.sailfin).toBeUndefined()
  })

  step('out: the first material crafted shows its blueprint, once', async () => {
    app = await boot(one, true)
    await gifts(app)
    expect(holds(app)).toBe(false)
    await craft(app, 'game:strut')
    await gifts(app)
    expect(holds(app)).toBe(true)
    await gifts(app)
    expect(app.useBlueprints.getState().cards.filter((c) => c.rowKey === `${app.me}/${CARD}`)).toHaveLength(1)
  })

  step('every material it asks for is crafted from the ground\'s blocks', async () => {
    const { SAILFIN } = await import('../../lib/ships/shipDef'), { MATERIAL_RECIPES } = await import('../../lib/materials/materialRecipes')
    /** Crafted until `n` are held, what it is made of first. */
    const need = async (id: number, n: number): Promise<void> => {
      const m = MATERIAL_RECIPES.find((r) => r.id === id)!
      while (app.count(id) < n) {
        const parts: Record<number, number> = {}
        for (const c of m.recipe.cells) if (MADE(c)) parts[c] = (parts[c] ?? 0) + 1
        // Twice: making one part may have used up another.
        for (let pass = 0; pass < 2; pass++) for (const [c, k] of Object.entries(parts)) await need(Number(c), k)
        await craft(app, m.cardId)
      }
    }
    const of: Record<number, number> = {}
    for (const id of SAILFIN.recipe!.cells) if (MADE(id)) of[id] = (of[id] ?? 0) + 1
    // One pass more: a material made for the ship may have gone into the next.
    for (let pass = 0; pass < 2; pass++) for (const [id, n] of Object.entries(of)) await need(Number(id), n)
    for (const [id, n] of Object.entries(of)) expect(app.count(Number(id)), `material ${id}`).toBeGreaterThanOrEqual(n)
  })

  step('built from the bag and smashed, it is the ship: taken once, on the bar, its Glowcore a full tank', async () => {
    const { SAILFIN } = await import('../../lib/ships/shipDef'), { takeToy } = await import('../../lib/blueprint/smashRun')
    const { inventoryRecordFor, inventorySettled } = await import('../inventorySync'), { fuelLeft, TANK } = await import('../../lib/ships/fuel')
    // A first ship built right: the smash asks nothing.
    await build(app, SAILFIN.recipe!, false, async () => { expect(await asks(app, SAILFIN.recipe!)).toBeNull() })
    expect(standing(app, SAILFIN.recipe!)).toBe(0)
    const toys = app.useBlueprints.getState().toys
    expect(toys.map((t) => [t.name, t.prize])).toEqual([['The Sailfin', { type: 'tool', tool: 'ship', ship: 'sailfin' }]])
    // Smashed and not taken yet, it already counts as theirs: a second build would be asked about (and of another identity's, not).
    const { shipsOwnedBy } = await import('../../lib/blueprint/smashRun')
    expect([app.T().inventory.ships?.sailfin, shipsOwnedBy(app.me)('sailfin'), shipsOwnedBy('f'.repeat(64))('sailfin'), shipsOwnedBy(app.me)('skiff')]).toEqual([undefined, 1, 0, 0])
    const before = app.T().inventory
    expect(await takeToy(toys[0].rowKey)).toBe(true)
    expect(app.T().message).toMatch(/^The Sailfin/)
    const line = app.T().message
    expect(await takeToy(toys[0].rowKey)).toBe(false)
    expect(app.T().inventory.ships?.sailfin).toBe('made')
    // The bar was full of what it was built from. It took the first slot whose block had run out, and the line names it;
    // nothing still held was pushed off.
    const at = app.T().inventory.hotbar.indexOf(SAILFIN.itemId)
    expect(at).toBeGreaterThanOrEqual(0)
    expect(before.hotbar.every((id) => id > 0)).toBe(true)
    expect(before.counts[before.hotbar[at]] ?? 0).toBe(0)
    expect(before.hotbar.slice(0, at).every((id) => id >= 255 || (before.counts[id] ?? 0) > 0)).toBe(true)
    expect(app.T().inventory.hotbar.filter((id, i) => i !== at && id !== before.hotbar[i])).toEqual([])
    expect(line).toBe(`The Sailfin: slot ${at + 1}.`)
    await inventorySettled()
    expect(fuelLeft(inventoryRecordFor(app.me), 'sailfin')).toBe(TANK)
  })

  step('they sit in it and fly: it holds its first step, and burns its fuel', async () => {
    const { SAILFIN } = await import('../../lib/ships/shipDef'), ship = await import('../useShip'), { useWalk, tickFall } = await import('../useWalk')
    const { tickFluid } = await import('../walkFluid'), { wallsBuilt } = await import('../walkWalls'), { walkFacing } = await import('../../lib/walkEye'), { shipFuel } = await import('../shipFuel')
    app.T().selectSlot(app.T().inventory.hotbar.indexOf(SAILFIN.itemId))
    useWalk.getState().setGravity(false)
    useWalk.getState().enter()
    app.useCyberspace.setState({ screenAxes: { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } })
    // Nose along the open way from where they stand.
    walkFacing.forward = { x: 0, y: 0, z: 1 }; walkFacing.right = { x: 1, y: 0, z: 0 }; walkFacing.valid = true
    let clock = performance.now()
    const now = vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const frames = (ms: number): void => { for (let t = 0; t < ms; t += 16) { clock += 16; tickFluid(clock); tickFall(clock); ship.tickShip(clock) } }
    try {
      frames(32)
      await wallsBuilt()
      expect(ship.enterShip(SAILFIN)).toBe(true)
      expect(ship.useShip.getState().seated?.id).toBe('sailfin')
      expect(shipFuel.gauge).toBe(1)
      const { fluidState } = await import('../walkFluid')
      const from = { ...app.useCyberspace.getState().cursor }
      const st = fluidState()
      /** Where the ship is, in steps from where the cursor was: its anchor and its smooth place in it. */
      const at = (): number[] => (['x', 'y', 'z'] as const).map((k) => Number(((st.anchor ?? from)[k] - from[k]) >> BigInt(st.scaleExp)) + st.frac[k])
      const start = at()
      // Along the open way: fifteen empty cells ahead (straight up there is rock five cells above, and a ship stops at it).
      expect(Array.from({ length: 15 }, (_, i) => app.w.blockCs(16, 16, 17 + i)).every((id) => id === 0)).toBe(true)
      ship.setThrottle(1)
      frames(1000)
      // Its first step is 14 gibsons a second, and a second on it is flying at it, nose first.
      const v = st.v
      expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThan(13.5)
      expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(14.5)
      expect(v.z).toBeGreaterThan(13.5)
      expect([...st.held.keys()]).toEqual([])
      // And it really is somewhere else: a second at 14, less the moment it takes to get there (24 a second each second).
      const flown = at()[2] - start[2]
      expect(flown).toBeGreaterThan(14 - (14 * 14) / (2 * 24) - 1)
      expect(flown).toBeLessThan(14)
      expect(shipFuel.gauge).toBeLessThan(1)
      ship.allStop()
      frames(1500)
      ship.exitShip()
      expect(ship.useShip.getState().seated).toBeNull()
    } finally { now.mockRestore() }
  })

  /** How many Sailfins the bag shows, and the record says. */
  const fleet = async (a: App): Promise<[number, number]> => {
    const { shipsHeld } = await import('../../lib/terrain/terrainDb'), { shipsOf } = await import('../../lib/ships/count'), { inventoryRecordFor, inventorySettled } = await import('../inventorySync')
    await inventorySettled()
    return [shipsHeld(a.T().inventory, 'sailfin'), shipsOf(inventoryRecordFor(a.me).tools, 'sailfin')]
  }
  /** The materials of one more ship, handed over: crafting them was shown above. */
  const handOver = async (a: App): Promise<void> => {
    const { SAILFIN } = await import('../../lib/ships/shipDef')
    for (const id of new Set(SAILFIN.recipe!.cells)) if (MADE(id)) a.T().carry(id, 40)
  }

  step('a build one block short makes no ship, and they still have the one', async () => {
    const { SAILFIN } = await import('../../lib/ships/shipDef')
    const short = { size: SAILFIN.recipe!.size, cells: Uint16Array.from(SAILFIN.recipe!.cells) }
    short.cells[Math.max(...[...short.cells.keys()].filter((i) => short.cells[i] > 0))] = 0
    await handOver(app)
    await build(app, short, false)
    expect(app.useBlueprints.getState().toys).toEqual([])
    expect(await fleet(app)).toEqual([1, 1])
  })

  let before = 0
  step('a second build asks first, every time', async () => {
    const { SAILFIN } = await import('../../lib/ships/shipDef')
    const { inventoryRecordFor, inventorySettled } = await import('../inventorySync'), { fuelLeft, TANK } = await import('../../lib/ships/fuel')
    await inventorySettled()
    before = fuelLeft(inventoryRecordFor(app.me), 'sailfin')
    expect(before).toBeLessThan(TANK)
    await handOver(app)
    await build(app, SAILFIN.recipe!, false, async () => {
      expect(await asks(app, SAILFIN.recipe!)).toBe('You already have The Sailfin. This makes a second one.')
      // "Don't ask again", ticked on some other question long ago, does not silence it.
      const confirm = await import('../../lib/blueprint/smashConfirm'), { shipsOwnedBy } = await import('../../lib/blueprint/smashRun')
      const ask = confirm.smashAsk((x, y, z) => app.w.blockCs(x, y, z), hitOf(SAILFIN.recipe!), false, undefined, [], shipsOwnedBy(app.me))
      expect(ask?.always).toBe(true)
      confirm.setSmashAsking(false)
      try {
        expect(confirm.smashAskingFor(app.me)).toBe(false)
        expect(confirm.askDue(app.me, ask)).toBe(ask)
        expect(confirm.askDue(app.me, { ...ask!, always: undefined })).toBeNull()
      } finally { confirm.setSmashAsking(true) }
    })
    expect(app.useBlueprints.getState().toys.map((t) => t.name)).toEqual(['The Sailfin'])
    // Not taken yet: they have one, and a third build would be asked about with both.
    expect(await fleet(app)).toEqual([1, 1])
    expect((await import('../../lib/blueprint/smashRun')).shipsOwnedBy(app.me)('sailfin')).toBe(2)
  })

  step('the page reloaded before it is taken: it waits, and taken it is their second, with a tank of its own', async () => {
    app = await boot(one, true)
    const { SAILFIN } = await import('../../lib/ships/shipDef'), { takeToy } = await import('../../lib/blueprint/smashRun')
    const { inventoryRecordFor } = await import('../inventorySync'), { fuelLeft, TANK } = await import('../../lib/ships/fuel')
    const bar = app.T().inventory.hotbar.indexOf(SAILFIN.itemId)
    const [toy] = app.useBlueprints.getState().toys
    expect(toy?.name).toBe('The Sailfin')
    expect(await takeToy(toy.rowKey)).toBe(true)
    expect(app.T().message).toBe('Sailfin: you have 2 now.')
    expect(await fleet(app)).toEqual([2, 2])
    expect(app.T().inventory.ships).toEqual({ sailfin: 'made' })
    expect(app.T().inventory.hotbar.filter((id) => id === SAILFIN.itemId)).toHaveLength(1)
    expect(app.T().inventory.hotbar.indexOf(SAILFIN.itemId)).toBe(bar)
    expect(fuelLeft(inventoryRecordFor(app.me), 'sailfin')).toBe(before + TANK)
    // The same prize once more, as a page that died before its row was gone would offer it.
    app.T().gainShip(SAILFIN, toy.rowKey)
    expect(await fleet(app)).toEqual([2, 2])
    expect(fuelLeft(inventoryRecordFor(app.me), 'sailfin')).toBe(before + TANK)
  })

  step('after a reload: both ships, the blueprint and the fuel are all there, once', async () => {
    app = await boot(one, true)
    const { SAILFIN } = await import('../../lib/ships/shipDef'), { inventoryRecordFor } = await import('../inventorySync'), { fuelLeft, TANK } = await import('../../lib/ships/fuel')
    expect(app.T().inventory.ships?.sailfin).toBe('made')
    expect(app.T().inventory.hotbar.filter((id) => id === SAILFIN.itemId)).toHaveLength(1)
    expect(holds(app)).toBe(true)
    expect(app.useBlueprints.getState().toys).toEqual([])
    expect(await fleet(app)).toEqual([2, 2])
    expect(fuelLeft(inventoryRecordFor(app.me), 'sailfin')).toBe(before + TANK)
  })

  step('their other device has both too, and is asked with the number', async () => {
    app = await boot(newDisk(sk), true)
    const { SAILFIN } = await import('../../lib/ships/shipDef')
    expect(await fleet(app)).toEqual([2, 2])
    await handOver(app)
    await build(app, SAILFIN.recipe!, false, async () => { expect(await asks(app, SAILFIN.recipe!)).toBe('You already have 2 Sailfins. This makes another one.') })
  })

  step('with no room for its name in the record, the ship waits and nothing is lost', async () => {
    const { applyInventory } = await import('../inventorySync'), { takeToy, NO_ROOM_LINE } = await import('../../lib/blueprint/smashRun')
    const [toy] = app.useBlueprints.getState().toys
    expect(toy?.name).toBe('The Sailfin')
    await applyInventory(app.me, () => ({ add: {}, spend: {}, compiler: false, tools: Array.from({ length: 505 }, (_, i) => `filler_${i}`) }))
    expect(await takeToy(toy.rowKey)).toBe(false)
    expect(app.T().message).toBe(NO_ROOM_LINE)
    expect(app.useBlueprints.getState().toys.map((t) => t.rowKey)).toEqual([toy.rowKey])
    expect(await fleet(app)).toEqual([2, 2])
  })
})
