/**
 * chargeGoesOff.test.ts - A charge goes off once, whenever the page stops (coordinator, 2026-12-24): the page closed after
 * each of the steps it stores as the fuse ends. Opened again, it burns and goes off, or it has gone off; never neither.
 * And with two tabs, or storage that refuses for a while: once all the same, and shown in one. Counted once too, when
 * its blast is stored: that it went off (FEATS' DEMOLITION) and the blocks it took (MINING's quarried).
 */

import 'fake-indexeddb/auto'
import { IDBDatabase as Db } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })), publish: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'],
}))

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
type Cell = [number, number, number]
const CENTRE: Cell = [14, 10, 14]
let run = 0
let A = ''
let kindNow: 'charge' | 'plus' = 'charge'
/** What every page still open counted of charges going off. */
let heard: Array<{ type: string; blocks?: number }> = []
/** How often a charge was counted going off, and the blocks counted taken by blasts. */
const counted = () => ({ wentOff: heard.filter((e) => e.type === 'detonate').length, blocks: heard.reduce((n, e) => n + (e.type === 'blast' ? e.blocks ?? 0 : 0), 0) })

/** A page of its own on the shared storage: the app loaded anew, standing in the field. */
async function page() {
  vi.resetModules()
  const { useCyberspace } = await import('../useCyberspace'), { useWalk } = await import('../useWalk'), terrain = await import('../useTerrain')
  const { useQuarry } = await import('../useQuarry'), db = await import('../../lib/terrain/terrainDb'), q = await import('../../lib/terrain/quarry')
  const { chunkKey, chunkOf } = await import('../../lib/terrain/coords'), { EMPTY } = await import('../../lib/terrain/blocks')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
  await terrain.useTerrain.getState().enter()
  const s = () => terrain.terrainSession!, key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!s().world.slotByKey(key)?.surveyed) await terrain.useTerrain.getState().survey(key)
  await vi.waitFor(() => expect(s().world.slotByKey(key)?.blocks).toBeTruthy(), { timeout: 10_000 })
  const Q = () => useQuarry.getState()
  let open = true
  ;(await import('../miningStats')).onMining((ev) => { if (open && (ev.type === 'detonate' || ev.type === 'blast')) heard.push(ev) })
  return {
    Q,
    /** Gone for good: nothing it counts from now on is kept anywhere. */
    shut: () => { open = false },
    /** The blocks standing in a box, in the chunk you can build in. */
    stands: (cells: readonly Cell[]) => cells.filter((c) => c.every((v) => v >= 0 && v < 32) && s().world.blockCs(...c) !== EMPTY).length,
    box: () => q.blastCells(CENTRE, q.boxOf(Q().charges[0])) as Cell[],
    floats: () => Q().drops.reduce((n, d) => n + q.dropBlocks(d), 0),
    /** Every charge here at its fuse's end, waited for until it is gone and all is stored. */
    over: async () => {
      await new Promise((r) => setTimeout(r, 100))
      for (const c of Q().charges) await Q().detonate(c.id)
      await vi.waitFor(() => expect(Q().charges).toEqual([]), { timeout: 15_000 })
      await vi.waitFor(() => expect([...s().pending.values()].flat().some((p) => p.state)).toBe(false), { timeout: 20_000 })
    },
    armed: async () => {
      expect(Q().arm(CENTRE, undefined, kindNow)).toBe(true)
      const box = q.blastCells(CENTRE, q.boxOf(Q().charges[0])) as Cell[]
      await vi.waitFor(async () => { const d = await db.openTerrainDb(); try { expect(q.tidyKeptCharges(await db.readCharges(d, A), Date.now())).toHaveLength(1) } finally { d.close() } })
      return box
    },
    /** A field of its own whose storage refuses every write, until it is told to work again. */
    refuses: () => { const d = s().db!, real = d.transaction.bind(d); d.transaction = ((n: string[], m?: IDBTransactionMode) => { if (m === 'readwrite' && n.includes('ops')) throw new DOMException('full', 'QuotaExceededError'); return real(n, m) }) as never; return () => { d.transaction = real as never } },
    session: s, terrain,
    /** To the other plane or back: the field is made anew. */
    toPlane: async (plane: 0 | 1) => {
      useCyberspace.setState({ plane, headPlane: plane } as never)
      await terrain.syncTerrain()
      await vi.waitFor(() => expect([terrain.terrainSession?.plane, terrain.terrainSession?.kept]).toEqual([plane, 'ready']), { timeout: 20_000 })
      if (plane === 0) await vi.waitFor(() => expect(s().world.slotByKey(key)?.blocks).toBeTruthy(), { timeout: 10_000 })
      await new Promise((r) => setTimeout(r, 100))
    },
    settled: () => vi.waitFor(() => expect([...s().pending.values()].flat().some((p) => p.state)).toBe(false), { timeout: 20_000 }),
    kept: async () => { const d = await db.openTerrainDb(); try { return q.tidyKeptCharges(await db.readCharges(d, A), Date.now()).length } finally { d.close() } },
  }
}

/**
 * From now on this page's storage takes `steps` more writes; every one after that, and every one still under way then, is
 * undone. What it returns closes the page for good: its timers run on here, but it stores nothing any more.
 */
function stopAfter(steps: number): () => void {
  const real = Db.prototype.transaction, open = new Set<IDBTransaction>()
  let left = steps
  const its = new Set<IDBDatabase>()
  const refuse = (): never => { throw new DOMException('the page is gone', 'InvalidStateError') }
  vi.spyOn(Db.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, ...args: unknown[]) {
    const counts = args[1] === 'readwrite' && /terrain/i.test(this.name)
    if (/terrain/i.test(this.name)) its.add(this)
    if (counts && left <= 0) refuse()
    const tx = (real as unknown as (...a: unknown[]) => IDBTransaction).apply(this, args)
    if (counts) {
      open.add(tx)
      tx.addEventListener('abort', () => open.delete(tx))
      tx.addEventListener('complete', () => { open.delete(tx); if (--left === 0) for (const t of open) { try { t.abort() } catch { /* over already */ } } })
    }
    return tx
  } as never)
  return () => { for (const db of its) db.transaction = refuse; vi.restoreAllMocks() }
}

beforeEach(() => { run++; A = run.toString(16).padStart(64, 'c'); heard = [] })
afterEach(() => { vi.restoreAllMocks() })

describe.each(['charge', 'plus'] as const)('%s', (kind) => {
  beforeEach(() => { kindNow = kind })

  it.each([0, 1, 2, 3])('the page closed after %i more steps in storage as it goes off: opened again, it goes off or has gone off, once', async (steps) => {
    const one = await page()
    await one.settled()
    expect(one.Q().arm(CENTRE, undefined, kind)).toBe(true)
    await vi.waitFor(async () => expect(await one.kept()).toBe(1))
    const box = one.box(), took = one.stands(box)
    expect(took).toBeGreaterThan(0)
    const close = stopAfter(steps)
    await one.Q().detonate(one.Q().charges[0].id)
    await new Promise((r) => setTimeout(r, 400))
    close()
    one.shut()

    // Burning still: its fuse ends, once the claim of the page that is gone is over.
    const two = await page()
    await two.over()
    expect({ stands: two.stands(box), floats: two.floats(), kept: await two.kept() }).toEqual({ stands: 0, floats: took, kept: 0 })

    // And never again.
    const three = await page()
    await new Promise((r) => setTimeout(r, 100))
    expect({ burning: three.Q().charges.length, stands: three.stands(box), floats: three.floats() }).toEqual({ burning: 0, stands: 0, floats: took })
    expect(counted()).toEqual({ wentOff: 1, blocks: took })
  }, 60_000)

  it('its blast stored: counted at once, once', async () => {
    const one = await page(), box = await one.armed(), took = one.stands(box)
    await one.Q().detonate(one.Q().charges[0].id)
    await one.settled()
    expect(counted()).toEqual({ wentOff: 1, blocks: took })
    await new Promise((r) => setTimeout(r, 500))
    expect(counted()).toEqual({ wentOff: 1, blocks: took })
  }, 60_000)

  it('two tabs, both at its fuse\'s end in the same moment: it goes off in one, and the other has none of its blocks', async () => {
    const one = await page(), box = await one.armed(), took = one.stands(box)
    const two = await page()
    await vi.waitFor(() => expect(two.Q().charges).toHaveLength(1))
    await Promise.all([one.Q().detonate(one.Q().charges[0].id), two.Q().detonate(two.Q().charges[0].id)])
    await one.over()
    await two.over()
    expect(one.floats() + two.floats()).toBe(took)
    const three = await page()
    await vi.waitFor(() => expect(three.floats()).toBe(took))
    expect([three.Q().charges.length, three.stands(box), await three.kept()]).toEqual([0, 0, 0])
    expect(counted()).toEqual({ wentOff: 1, blocks: took })
  }, 60_000)

  it('storage refuses its blast for a while: the charge stays kept until the blast is stored, then it is gone', async () => {
    const one = await page(), box = await one.armed(), took = one.stands(box)
    const works = one.refuses()
    await one.Q().detonate(one.Q().charges[0].id)
    await new Promise((r) => setTimeout(r, 300))
    expect([one.floats(), await one.kept()]).toEqual([took, 1])
    expect(counted()).toEqual({ wentOff: 0, blocks: 0 })
    works()
    await one.settled()
    expect([one.stands(box), one.floats(), await one.kept()]).toEqual([0, took, 0])
    expect(counted()).toEqual({ wentOff: 1, blocks: took })
  }, 60_000)

  it('storage refuses its blast, and another tab sets it off meanwhile: the first shows none of it any more', async () => {
    const one = await page(), box = await one.armed(), took = one.stands(box)
    const two = await page()
    await vi.waitFor(() => expect(two.Q().charges).toHaveLength(1))
    const works = one.refuses()
    await one.Q().detonate(one.Q().charges[0].id)
    expect(one.floats()).toBe(took)
    await two.over()
    expect([two.floats(), await two.kept()]).toEqual([took, 0])
    works()
    await one.settled()
    await vi.waitFor(() => expect(one.Q().drops).toEqual([]))
    const three = await page()
    await vi.waitFor(() => expect(three.floats()).toBe(took))
    expect(three.stands(box)).toBe(0)
    expect(counted()).toEqual({ wentOff: 1, blocks: took })
  }, 60_000)

  it.each([false, true])('storage refuses its blast until the plane is changed (working again just before: %s): there it is stored, or it burns again on the way back; once', async (works) => {
    const one = await page(), box = await one.armed(), took = one.stands(box)
    const again = one.refuses()
    await one.Q().detonate(one.Q().charges[0].id)
    await new Promise((r) => setTimeout(r, 300))
    expect([one.floats(), await one.kept()]).toEqual([took, 1])
    if (works) again()
    await one.toPlane(1)
    // Never its drops without its holes, nor the charge gone without either.
    expect([await one.kept(), one.floats()]).toEqual(works ? [0, took] : [1, 0])
    await one.toPlane(0)
    if (!works) await vi.waitFor(() => expect(one.Q().charges).toHaveLength(1))
    await one.over()
    await vi.waitFor(() => expect(one.stands(box)).toBe(0), { timeout: 10_000 })
    expect([one.floats(), await one.kept()]).toEqual([took, 0])
    const two = await page()
    await vi.waitFor(() => expect(two.floats()).toBe(took))
    expect([two.stands(box), two.Q().charges.length]).toEqual([0, 0])
    expect(counted()).toEqual({ wentOff: 1, blocks: took })
  }, 90_000)

  it('its box empty: it is gone all the same', async () => {
    const one = await page(), box = await one.armed()
    one.terrain.useTerrain.getState().blast(box)
    await one.settled()
    await one.over()
    await vi.waitFor(async () => expect(await one.kept()).toBe(0))
    const two = await page()
    await new Promise((r) => setTimeout(r, 100))
    expect(two.Q().charges).toEqual([])
    expect(counted()).toEqual({ wentOff: 1, blocks: 0 })
  }, 60_000)
})
