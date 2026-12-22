/**
 * spriteKeep.test.ts - the CODEX's sprites through a device whose database is slow or fails (review of #1380,
 * 2026-12-22): what was found before travellers, in a session without the database, or in a tab of the old build is
 * never lost (store/spriteWatch.ts THE RECORD BEFORE, OUT OF REACH). The real lib/kvStore.ts on a made-up IndexedDB.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
const local = vi.hoisted(() => {
  const mem = new Map<string, string>()
  const s = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size },
  }
  Object.defineProperty(globalThis, 'localStorage', { value: s, configurable: true, writable: true })
  return s
})

vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), publish: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []) }))

import { hydrateKv, KV_DB, kvFlush, kvGet, kvMode, kvSet, MOVED_MARK, resetKvForTests } from '../../lib/kvStore'
import { spriteOfId } from '../../lib/sprites/id'
import { MtpBook } from '../../lib/sprites/motion'
import { newMark, pathNow, readSprites, writeSprites, type PathNow, type SpriteRecord } from '../../lib/sprites/watch'
import { fixtureBlocks, hash, spriteVectors as V, MOVERS, time } from '../../lib/sprites/__tests__/spritesFixture'
import { useCyberspace } from '../useCyberspace'
import { ASIDE_PREFIX, OLD_SPRITES_PREFIX, SPRITES_PREFIX, loadSprites, noteSpritesSeen, resetSpriteWatchForTest, saveSprites, setSpriteWatchBlocks, showSpriteTravel, startSpriteWatch, stepSpriteTravel, unwatchSprite, useSpriteWatch, watchSprite } from '../spriteWatch'

const ME = useCyberspace.getInitialState().identity.pubkey
const NEW = SPRITES_PREFIX + ME, OLD = OLD_SPRITES_PREFIX + ME
const id = (i: number): string => MOVERS[i].id
const gone = V.gone[1].id as string
const T0 = 1_766_000_000_000
/** What was found before travellers. */
const before = writeSprites({ watched: { [gone]: { at: T0, block: 970520, from: [1, 2, 3], upTo: 970530, sum: 65536 * 700 }, [id(0)]: newMark(T0, null) }, seen: { [gone]: 7, [id(0)]: 8 } })
const seen = (): string[] => Object.keys(useSpriteWatch.getState().record.seen).sort()
const watched = (): string[] => Object.keys(useSpriteWatch.getState().record.watched).sort()

/** The page closes: what it had written lands, and nothing in memory is left. */
async function close(): Promise<void> {
  await saveSprites()
  await kvFlush()
  resetSpriteWatchForTest()
  resetKvForTests()
}
async function open(): Promise<void> {
  expect(await hydrateKv()).toBe('idb')
  loadSprites()
}
/** A load on which the database never opens, or refuses to. */
async function openWithout(how: 'slow' | 'failed', mode: 'blind' | 'local' = 'blind'): Promise<void> {
  const real = indexedDB.open
  const spy = vi.spyOn(indexedDB, 'open').mockImplementation(function (this: IDBFactory, ...a: Parameters<IDBFactory['open']>) {
    if (how === 'failed') throw new Error('no database')
    void real
    void a
    return {} as IDBOpenDBRequest
  })
  expect(await hydrateKv(20)).toBe(mode)
  spy.mockRestore()
  loadSprites()
}

/** The record as the database has it now, whatever this page thinks. */
async function row<T>(how: 'readonly' | 'readwrite', body: (entries: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open(KV_DB); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
  const out = await new Promise<T>((resolve, reject) => { const tx = d.transaction(['entries'], how); const q = body(tx.objectStore('entries')); tx.oncomplete = () => resolve(q.result); tx.onerror = () => reject(tx.error) })
  d.close()
  return out
}
const inDatabase = async (): Promise<SpriteRecord> => readSprites((await row('readonly', (e) => e.get(NEW) as IDBRequest<{ value: string } | undefined>))?.value ?? null)
/** Another tab saves the record, and this one has not heard of it: it is hidden, and reads others' changes when it is shown. */
async function otherTab(fn: (r: SpriteRecord) => SpriteRecord): Promise<void> {
  const value = writeSprites(fn(await inDatabase()))
  await row('readwrite', (e) => e.put({ key: NEW, value, at: Date.now() }))
}

beforeEach(async () => {
  resetSpriteWatchForTest()
  resetKvForTests()
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  local.clear()
  // The old build's record, in the database as it is on every device since records moved there.
  local.setItem(OLD, before)
  await hydrateKv()
  expect(local.getItem(OLD)).toBeNull()
  await close()
})
afterEach(() => { resetSpriteWatchForTest(); resetKvForTests(); vi.restoreAllMocks() })

for (const how of ['slow', 'failed'] as const) {
  describe(`the database is ${how} on the first load after the update`, () => {
    it('a sprite found in that session starts a record of its own, and the next load has it and every old find', async () => {
      await openWithout(how)
      expect(seen()).toEqual([])
      noteSpritesSeen([id(4)], 900)
      watchSprite(id(5), null, T0 + 5)
      await close()
      await open()
      expect(seen()).toEqual([gone, id(0), id(4), id(5)].sort())
      expect(watched()).toEqual([gone, id(0), id(5)].sort())
      expect(useSpriteWatch.getState().record.watched[gone]).toMatchObject({ upTo: 970530, sum: 65536 * 700 })
      // And it is kept so: the load after reads one record, and the old one is as it was.
      await close()
      await open()
      expect(seen()).toEqual([gone, id(0), id(4), id(5)].sort())
      expect(kvGet(OLD)).toBe(before)
    })
  })
}

describe('a later load without the database', () => {
  it('what is found then is set aside by the next load, and taken back into the record', async () => {
    await open()
    noteSpritesSeen([id(1)], 100)
    await close()
    await openWithout('slow')
    noteSpritesSeen([id(4)], 900)
    watchSprite(id(5), null, T0 + 5)
    expect(local.getItem(ASIDE_PREFIX + ME)).toBe('1')
    await close()
    await open()
    await vi.waitFor(() => expect(local.getItem(ASIDE_PREFIX + ME)).toBeNull())
    expect(seen()).toEqual([gone, id(0), id(1), id(4), id(5)].sort())
    expect(watched()).toEqual([gone, id(0), id(5)].sort())
    await close()
    await open()
    expect(seen()).toEqual([gone, id(0), id(1), id(4), id(5)].sort())
  })
})

describe('a tab of the old build left open', () => {
  it('what it finds after the record moved is merged in, and what the player took off here stays off', async () => {
    await open()
    unwatchSprite(id(0))
    noteSpritesSeen([id(1)], 100)
    const was = readSprites(before)
    kvSet(OLD, writeSprites({ watched: { ...was.watched, [id(3)]: newMark(T0 + 50, null) }, seen: { ...was.seen, [id(2)]: 950 } }))
    loadSprites()
    expect(seen()).toEqual([gone, id(0), id(1), id(2)].sort())
    expect(watched()).toEqual([gone, id(3)].sort())
    await close()
    await open()
    expect(seen()).toEqual([gone, id(0), id(1), id(2)].sort())
    expect(readSprites(kvGet(NEW)).seen[id(2)]).toBe(950)
  })
})

describe('a hidden tab that has not read what another tab saved', () => {
  const HOUR = 3_600_000
  const START = V.sprites[0].positions[0].t_ms as number
  const mover = id(3)
  const placed = (): { block: number; units: PathNow['P'] } => { const n = pathNow(spriteOfId(mover)!, START, { clock: 970600, time, hash, mtp: new MtpBook(time) }) as PathNow; return { block: n.k, units: n.P } }

  it('keeps the other tab\'s finds when it saves how far a watched sprite has gone', async () => {
    await open()
    setSpriteWatchBlocks(fixtureBlocks(970600))
    watchSprite(mover, placed(), START)
    watchSprite(id(1), null, START)
    await saveSprites()
    await kvFlush()
    await otherTab((r) => {
      const { [id(1)]: off, ...left } = r.watched
      return { ...r, watched: { ...left, [id(5)]: newMark(START + 5, null) }, seen: { ...r.seen, [id(4)]: 900, [id(5)]: 901 }, off: { ...r.off, [id(1)]: off.at } }
    })
    const hide = showSpriteTravel()
    stepSpriteTravel(START + 4 * HOUR, { ms: Infinity, turns: Infinity })
    hide()
    expect(useSpriteWatch.getState().record.watched[mover].upTo).toBeGreaterThan(0)
    await saveSprites()
    await kvFlush()
    const now = await inDatabase()
    expect(now.watched[mover].upTo).toBeGreaterThan(0)
    expect(now.seen).toMatchObject({ [id(4)]: 900, [id(5)]: 901 })
    expect(now.watched[id(5)]).toBeDefined()
    // What the other tab took off stays off, and this page has all of it now too.
    expect(now.watched[id(1)]).toBeUndefined()
    expect(watched()).toEqual([gone, id(0), mover, id(5)].sort())
    expect(seen()).toContain(id(4))
  })

  it('and when it saves a find, a watch or a watch taken off', async () => {
    await open()
    watchSprite(id(1), null, START)
    await saveSprites()
    await kvFlush()
    let n = 0
    for (const act of [() => noteSpritesSeen([id(2)], 100), () => watchSprite(id(6), null, START), () => unwatchSprite(id(1))]) {
      const found = id(7 + n)
      await otherTab((r) => ({ ...r, seen: { ...r.seen, [found]: 900 + n } }))
      act()
      await saveSprites()
      await kvFlush()
      expect((await inDatabase()).seen[found]).toBe(900 + n)
      n++
    }
    expect(Object.keys((await inDatabase()).watched).sort()).toEqual([gone, id(0), id(6)].sort())
  })
})

describe('a newer player, whose records were never moved out of localStorage', () => {
  it('what is found in a session without the database is taken back all the same', async () => {
    // A device that began with the database: nothing was ever moved, so there is no mark of it.
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    local.clear()
    await open()
    noteSpritesSeen([id(1)], 100)
    await close()
    expect(local.getItem(MOVED_MARK)).toBeNull()
    await openWithout('slow', 'local')
    expect(kvMode()).toBe('local')
    expect(seen()).toEqual([])
    noteSpritesSeen([id(4)], 900)
    watchSprite(id(5), null, T0 + 5)
    await close()
    await open()
    await vi.waitFor(() => expect(seen()).toEqual([id(1), id(4), id(5)].sort()))
    await vi.waitFor(() => expect(local.getItem(ASIDE_PREFIX + ME)).toBeNull())
    await close()
    await open()
    expect(seen()).toEqual([id(1), id(4), id(5)].sort())
    expect(watched()).toEqual([id(5)])
  })
})

describe('saving', () => {
  it('a save the database refuses is kept in the page and lands when it is tried again', async () => {
    await open()
    await saveSprites()
    const refuse = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => { throw new Error('the connection is closing') })
    noteSpritesSeen([id(4)], 900)
    expect(await saveSprites()).toBe(false)
    refuse.mockRestore()
    expect(seen()).toContain(id(4))
    expect((await inDatabase()).seen[id(4)]).toBeUndefined()
    expect(await saveSprites()).toBe(true)
    expect((await inDatabase()).seen[id(4)]).toBe(900)
  })

  it('a find is on screen at once, with the record neither read nor written there and then', async () => {
    await open()
    await saveSprites()
    const parse = vi.spyOn(JSON, 'parse'), write = vi.spyOn(JSON, 'stringify')
    for (let i = 1; i < 6; i++) noteSpritesSeen([id(i)], 900 + i)
    const did = [parse.mock.calls.length, write.mock.calls.length]
    parse.mockRestore()
    write.mockRestore()
    expect(did).toEqual([0, 0])
    expect(seen()).toContain(id(5))
    // And saved a moment later with nobody asking.
    await vi.waitFor(async () => expect(Object.keys((await inDatabase()).seen)).toContain(id(5)), 5000)
  })

  it('what waits for idle time is saved as the page goes', async () => {
    const on: Record<string, () => void> = {}
    const listen = vi.spyOn(globalThis as unknown as Window, 'addEventListener').mockImplementation((k: string, f: unknown) => { on[k] = f as () => void })
    await open()
    startSpriteWatch()
    listen.mockRestore()
    await saveSprites()
    noteSpritesSeen([id(4)], 900)
    on.pagehide()
    await vi.waitFor(async () => expect((await inDatabase()).seen[id(4)]).toBe(900), 200)
  })

  it('another player on screen before it lands: each find is in the record of who found it', async () => {
    await open()
    noteSpritesSeen([id(4)], 900)
    const { identity } = useCyberspace.getState()
    useCyberspace.setState({ identity: { ...identity, pubkey: 'b'.repeat(64) } })
    try {
      loadSprites()
      expect(seen()).toEqual([])
      noteSpritesSeen([id(5)], 901)
      await saveSprites()
      expect(Object.keys(readSprites(kvGet(SPRITES_PREFIX + 'b'.repeat(64))).seen)).toEqual([id(5)])
    } finally { useCyberspace.setState({ identity }) }
    loadSprites()
    expect(seen()).toEqual([gone, id(0), id(4)].sort())
    expect((await inDatabase()).seen[id(5)]).toBeUndefined()
  })
})
