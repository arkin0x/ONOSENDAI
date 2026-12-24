/**
 * hiddenStorage.test.ts - the record of what you hid and door secrets in IndexedDB.
 * A "page" here is the modules fresh, as a reload leaves them, over one localStorage
 * and one database. The owner hit this on his phone: localStorage full, a live door
 * placed, its record and secret at risk on reload.
 */

import '../../test/quietClock'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const mem = new Map<string, string>()
  const state = { full: false, failCommit: false, failProbe: false, failAdd: false, hangProbe: false, commitErrors: [] as unknown[], hangCommit: false, slowCommitMs: 0, commits: 0, badRead: null as null | 'rows' | 'secrets' | 'closed', failConfirm: false, confirmsLeft: Infinity, confirms: 0, holdConfirm: null as null | Promise<void>, onRead: null as null | (() => void) }
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size },
    key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (state.full) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e }
      mem.set(k, String(v))
    },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  return { mem, state, events: [] as Array<{ id: string; kind: number; pubkey: string; created_at: number; tags: string[][] }>, sent: [] as number[] }
})

vi.mock('../../lib/relay', () => {
  const answer = async (f: { kinds?: number[]; authors?: string[]; '#d'?: string[] }): Promise<unknown[]> => h.events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f['#d'] || f['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')))
  return {
    publishMany: vi.fn(async (_r: string[], ev: (typeof h.events)[number]) => {
      h.sent.push(ev.kind)
      const d = ev.tags.find((t) => t[0] === 'd')?.[1]
      if (ev.kind >= 30000 && ev.kind < 40000) h.events = h.events.filter((e) => !(e.kind === ev.kind && e.pubkey === ev.pubkey && e.tags.find((t) => t[0] === 'd')?.[1] === d))
      h.events.push(ev)
      return { ok: true }
    }),
    query: vi.fn(answer),
    queryAny: vi.fn((_r: string[], f: Parameters<typeof answer>[0]) => answer(f)),
    queryEach: vi.fn(async (f: Parameters<typeof answer>[0]) => [{ url: 'wss://relay.test', outcome: 'answered', events: await answer(f) }]),
    relaySet: () => ['wss://relay.test'],
  }
})

vi.mock('../../lib/hiddenDb', async (orig) => {
  const real = await orig<typeof import('../../lib/hiddenDb')>()
  return {
    ...real,
    commit: (...a: Parameters<typeof real.commit>) => {
      h.state.commits++
      if (h.state.failCommit) return Promise.reject(new Error('quota'))
      if (h.state.commitErrors.length > 0) return Promise.reject(h.state.commitErrors.shift())
      if (h.state.hangCommit) return new Promise<void>(() => {})
      // Begun at once, in order, and answered late: as a busy browser does.
      if (h.state.slowCommitMs > 0) { const ms = h.state.slowCommitMs; return real.commit(...a).then(() => new Promise<void>((r) => setTimeout(r, ms))) }
      return real.commit(...a)
    },
    probe: (...a: Parameters<typeof real.probe>) => (h.state.hangProbe ? new Promise<void>(() => {}) : h.state.failProbe ? Promise.reject(new Error('private mode')) : real.probe(...a)),
    addMissing: vi.fn((...a: Parameters<typeof real.addMissing>) => (h.state.failAdd ? Promise.reject(new Error('crash')) : real.addMissing(...a))),
    // Done on disk, and answered only when the test says so.
    confirm: async (...a: Parameters<typeof real.confirm>) => {
      if (h.state.failConfirm || h.state.confirmsLeft-- <= 0) throw new Error('refused')
      await real.confirm(...a)
      h.state.confirms++
      await h.state.holdConfirm
    },
    // The disk giving back less than was written: the row cut short, the secret or the closed door not there.
    readEverything: async (...a: Parameters<typeof real.readEverything>) => {
      const all = await real.readEverything(...a)
      h.state.onRead?.()
      if (h.state.badRead === 'rows') return { ...all, rows: all.rows.map((r, i) => (i === 0 ? { ...r, json: r.json.slice(0, -1) } : r)) }
      return h.state.badRead ? { ...all, [h.state.badRead]: [] } : all
    },
  }
})

const X = 'a1'.repeat(32)
const Y = 'b2'.repeat(32)
const BARE = 'onosendai:deployments'
const SECRETS = 'onosendai:door-secrets'
const CURSOR = { x: (1n << 70n) + 0x1d3c5a7f0n, y: (1n << 60n) + 0x2b0n, z: (1n << 72n) + 0x7e0n }
const tick = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms))

function row(author: string, id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { eventId: id, inner: { id, pubkey: author, kind: 1, created_at: 1, tags: [], content: '' }, bagId: `bag-${id}`, type: 'message', text: 'hello', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4, lookupId: `l-${id}`, keyHex: '00'.repeat(32), relays: [], createdAt: 1, published: true, ...extra }
}

type Page = Awaited<ReturnType<typeof page>>
type MineRow = ReturnType<Page['useShards']['getState']>['mine'][number]
let last: { st: { resetHiddenForTests: () => void } } | null = null

/** A page load: the last page gone, the modules fresh, the read before the first draw done. */
async function page(opts: { hydrate?: boolean; keepLast?: boolean } = {}) {
  if (!opts.keepLast) last?.st.resetHiddenForTests()
  vi.resetModules()
  const st = await import('../hiddenStorage')
  const { useShards } = await import('../useShards')
  const { useCyberspace } = await import('../useCyberspace')
  const secrets = await import('../doorSecrets')
  const { useToast } = await import('../useToast')
  const { useWorkshop } = await import('../useWorkshop')
  const rooms = await import('../rooms')
  const chests = await import('../../lib/chests')
  const hidden = await import('../../lib/hidden')
  if (opts.hydrate !== false) await st.hydrateHidden()
  await tick()
  useCyberspace.setState({ live: true, cursor: CURSOR, position: CURSOR, anchor: CURSOR })
  const p = {
    st, useShards, useCyberspace, secrets, useToast, useWorkshop, rooms, chests, hidden,
    me: (): string => useCyberspace.getState().identity.pubkey,
    signIn: (pubkey: string): void => { useCyberspace.setState({ identity: { pubkey, npub: 'n' } }) },
    ids: (): string[] => useShards.getState().mine.map((d) => d.eventId),
    toast: (): string | undefined => useToast.getState().toast?.label,
  }
  last = p
  return p
}

async function sealDoor(p: Page): Promise<{ door: ReturnType<Page['useShards']['getState']>['mine'][number]; lock: ReturnType<Page['chests']['forgeKey']> }> {
  const S = p.useShards.getState
  const lock = p.chests.forgeKey('Silver Key')
  const before = new Set(p.ids())
  S().startPlaceDoor()
  S().setDeployHeight(4)
  S().placeChest()
  await S().sealPlacedChest({ name: 'North Door', lock: { pubkey: lock.itemPubkey, label: lock.name }, requires: 'the Silver Key', contents: [] })
  return { door: S().mine.find((d) => !before.has(d.eventId))!, lock }
}

async function dbRows(): Promise<Array<{ bucket: string; key: string; json: string }>> {
  const { openHiddenDb, readEverything } = await import('../../lib/hiddenDb')
  const d = await openHiddenDb()
  try { return (await readEverything(d)).rows } finally { d.close() }
}

beforeEach(() => {
  last?.st.resetHiddenForTests()
  last = null
  ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
  h.mem.clear()
  h.events = []
  h.sent = []
  Object.assign(h.state, { full: false, failCommit: false, failProbe: false, failAdd: false, hangProbe: false, commitErrors: [], hangCommit: false, slowCommitMs: 0, commits: 0, badRead: null, failConfirm: false, confirmsLeft: Infinity, confirms: 0, holdConfirm: null, onRead: null })
  vi.unstubAllGlobals()
})

describe('the case he hit: localStorage full, a live door placed', () => {
  // The file's first test pays the first import of the store's module graph
  // (a cold transform, over 4 s alone, that later page loads do not pay), so
  // under a parallel suite it passed 5 s on the import alone, and the next
  // test failed on a row it left behind. A warm-up in beforeAll is not used: a
  // store loaded there keeps working into the first test's fresh database.
  it('keeps the row and the secret through a reload, with no toast', { timeout: 20_000 }, async () => {
    const p = await page()
    expect(p.st.storageMode()).toBe('indexeddb')
    h.state.full = true
    const { door } = await sealDoor(p)
    expect(p.useShards.getState().deployError).toBeNull()
    expect(p.toast()).not.toBe('NOT SAVED ON THIS DEVICE')
    const secret = p.secrets.doorSecret(p.me(), door.eventId)
    expect(secret).toMatch(/^[0-9a-f]{64}$/)
    await tick()
    const next = await page()
    expect(next.st.storageMode()).toBe('indexeddb')
    expect(next.ids()).toContain(door.eventId)
    expect(next.secrets.doorSecret(next.me(), door.eventId)).toBe(secret)
  })
})

describe('a row that cannot be saved', () => {
  it('says so, stays in hand, and is written with the next save', async () => {
    const p = await page()
    p.signIn(X)
    h.state.failCommit = true
    expect(await p.st.saveRows(X, [row(X, 'x1') as never], JSON.stringify, () => false)).toBe(false)
    expect((await dbRows()).length).toBe(0)
    h.state.failCommit = false
    expect(await p.st.saveRows(X, [row(X, 'x1') as never, row(X, 'x2') as never], JSON.stringify, () => false)).toBe(true)
    expect((await dbRows()).map((r) => r.key).sort()).toEqual(['x1', 'x2'])
  })

  it('a deploy whose row cannot be saved shows the toast', async () => {
    const p = await page()
    const { door } = await sealDoor(p)
    expect(door).toBeDefined()
    h.state.failCommit = true
    await p.useShards.getState().deleteInstance(door.eventId).catch(() => {})
    await vi.waitFor(() => expect(p.toast()).toBe('NOT SAVED ON THIS DEVICE'))
  })
})

describe('a door\'s secret comes first', () => {
  it('a secret that cannot be written publishes nothing, and says so', async () => {
    const p = await page()
    h.state.failCommit = true
    const before = h.sent.length
    const S = p.useShards.getState
    const lock = p.chests.forgeKey('Silver Key')
    S().startPlaceDoor()
    S().setDeployHeight(4)
    S().placeChest()
    await S().sealPlacedChest({ name: 'North Door', lock: { pubkey: lock.itemPubkey, label: lock.name }, requires: 'the Silver Key', contents: [] })
    expect(h.sent.length).toBe(before)
    expect(S().deployStatus).toBe('error')
    expect(S().deployError).toContain('could not save the door')
    expect(p.ids()).toEqual([])
  })

  it('the secret is on disk by the time the door reaches a relay', async () => {
    const p = await page()
    const relay = await import('../../lib/relay')
    let heldAtPublish: Array<{ doorId: string }> = []
    const real = vi.mocked(relay.publishMany).getMockImplementation()!
    vi.mocked(relay.publishMany).mockImplementation(async (...a) => {
      const { openHiddenDb, readEverything } = await import('../../lib/hiddenDb')
      const d = await openHiddenDb()
      heldAtPublish = (await readEverything(d)).secrets
      d.close()
      return real(...a)
    })
    const { door } = await sealDoor(p)
    vi.mocked(relay.publishMany).mockImplementation(real)
    expect(heldAtPublish.map((s) => s.doorId)).toContain(door.eventId)
  })

  it('with no database, a secret that cannot be written publishes nothing too', async () => {
    h.state.failProbe = true
    const p = await page()
    h.state.full = true
    const { door } = await sealDoor(p)
    expect(door).toBeUndefined()
    expect(h.sent).toEqual([])
    expect(p.useShards.getState().deployError).toContain('could not save the door')
  })
})

describe('the move', () => {
  const seed = (rows: unknown[], secrets: unknown = {}): void => { h.mem.set(BARE, JSON.stringify(rows)); h.mem.set(SECRETS, JSON.stringify(secrets)) }

  it('copies each row to its owner and each secret, read back, and leaves localStorage byte for byte', async () => {
    seed([row(X, 'x1'), row(Y, 'y1'), row(X, 'x2')], { [X]: { d1: 'a'.repeat(64) } })
    const bare = h.mem.get(BARE); const sec = h.mem.get(SECRETS)
    const p = await page()
    expect(p.st.storageMode()).toBe('indexeddb')
    p.signIn(X)
    expect(p.ids()).toEqual(['x1', 'x2'])
    expect(p.secrets.doorSecret(X, 'd1')).toBe('a'.repeat(64))
    expect((await dbRows()).filter((r) => r.bucket === Y).map((r) => r.key)).toEqual(['y1'])
    await tick()
    expect(h.mem.get(BARE)).toBe(bare)
    expect(h.mem.get(SECRETS)).toBe(sec)
  })

  it('never writes the old values again, on a save, a delete or a new secret', async () => {
    seed([row(X, 'x1', { published: false })], { [X]: { d1: 'a'.repeat(64) } })
    const bare = h.mem.get(BARE); const sec = h.mem.get(SECRETS)
    const p = await page()
    p.signIn(X)
    await p.useShards.getState().deleteInstance('x1')
    await p.secrets.commitDoorSecret(X, 'd2', 'b'.repeat(64))
    expect(h.mem.get(BARE)).toBe(bare)
    expect(h.mem.get(SECRETS)).toBe(sec)
    const next = await page()
    next.signIn(X)
    expect(next.ids()).toEqual([])
    expect(next.secrets.doorSecret(X, 'd2')).toBe('b'.repeat(64))
  })

  it('a crash mid-move leaves the old list in use and nothing half-done, and the next load finishes it, once', async () => {
    seed([row(X, 'x1'), row(X, 'x2')])
    h.state.failAdd = true
    const p = await page()
    expect(p.st.storageMode()).toBe('local')
    p.signIn(X)
    expect(p.ids()).toEqual(['x1', 'x2'])
    expect(await dbRows()).toEqual([])
    h.state.failAdd = false
    const next = await page()
    expect(next.st.storageMode()).toBe('indexeddb')
    next.signIn(X)
    expect(next.ids()).toEqual(['x1', 'x2'])
    const again = await page()
    again.signIn(X)
    expect(again.ids()).toEqual(['x1', 'x2'])
    expect((await dbRows()).length).toBe(2)
  })

  it.each(['rows', 'secrets', 'closed'] as const)('%s that do not read back as written leave the old list in use, and nothing is lost', async (what) => {
    seed([row(X, 'x1'), row(X, 'x2')], { [X]: { d1: 'a'.repeat(64) } })
    h.mem.set('onosendai:doors-closed', JSON.stringify({ [X]: { d2: { lock: 'c'.repeat(64), room: 'r', shut: true } } }))
    h.state.badRead = what
    const p = await page()
    expect(p.st.storageMode()).toBe('local')
    p.signIn(X)
    expect(p.ids()).toEqual(['x1', 'x2'])
    expect(p.secrets.doorSecret(X, 'd1')).toBe('a'.repeat(64))
    expect((await import('../closedDoors')).closedByMe(X, 'd2', 'c'.repeat(64))).toBe(true)
  })

  it('two tabs moving at once add each row once', async () => {
    seed([row(X, 'x1'), row(X, 'x2')])
    const a = await page({ hydrate: false })
    const b = await page({ hydrate: false, keepLast: true })
    await Promise.all([a.st.hydrateHidden(), b.st.hydrateHidden()])
    expect((await dbRows()).length).toBe(2)
    a.st.resetHiddenForTests()
  })

  it('keeps corrupt rows, lists none of them, and a save keeps them', async () => {
    const bad = row(X, 'bad', { type: 'shard', text: undefined, shard: { unit: 0.5, vertices: [], faces: [] } })
    seed([row(X, 'x1'), bad, { junk: true }, row(X, 'nothing', { text: undefined })])
    const p = await page()
    p.signIn(X)
    expect(p.ids()).toEqual(['x1'])
    await p.secrets.commitDoorSecret(X, 'd', 'c'.repeat(64))
    p.useShards.getState().addDiscovered([])
    await tick()
    const rows = await dbRows()
    expect(rows.filter((r) => r.bucket === X).map((r) => r.key).sort()).toEqual(['bad', 'x1'])
    expect(rows.filter((r) => r.bucket === p.st.UNCLAIMED).length).toBe(2)
  })
})

describe('a move that did not compare the same', { timeout: 40_000 }, () => {
  const CLOSED = 'onosendai:doors-closed'
  const seed = (): void => {
    h.mem.set(BARE, JSON.stringify([row(X, 'x1'), row(X, 'x2')]))
    h.mem.set(SECRETS, JSON.stringify({ [X]: { d1: 'a'.repeat(64) } }))
    h.mem.set(CLOSED, JSON.stringify({ [X]: { d2: { lock: 'c'.repeat(64), room: 'r', shut: true } } }))
  }
  const list = (p: Page): string[] => { p.signIn(X); return p.useShards.getState().mine.map((d) => `${d.eventId} ${d.text}`) }
  /** x1's words changed and saved by this page. */
  const edit = async (p: Page, text: string): Promise<void> => {
    p.signIn(X)
    const rows = p.useShards.getState().mine.map((d) => (d.eventId === 'x1' ? { ...d, text } : d))
    expect(await p.st.saveRows(X, rows, (d) => JSON.stringify(d), () => false)).toBe(true)
  }
  /** What the disk really holds, past this file's stand-ins, and a change to it. */
  const disk = async <T,>(f: (d: IDBDatabase, m: typeof import('../../lib/hiddenDb')) => Promise<T>): Promise<T> => {
    const m = await vi.importActual<typeof import('../../lib/hiddenDb')>('../../lib/hiddenDb')
    const d = await m.openHiddenDb()
    try { return await f(d, m) } finally { d.close() }
  }
  const stores = (names: string[], f: (tx: IDBTransaction) => void): Promise<void> => disk((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(names, 'readwrite')
    f(tx)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  }))
  const pending = (): Promise<string[]> => disk(async (d) => {
    const all = (name: string): Promise<Array<{ pending?: true; key?: string; doorId?: string }>> => new Promise((resolve, reject) => { const r = d.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
    return [...await all('rows'), ...await all('secrets'), ...await all('meta')].filter((r) => r.pending).map((r) => r.doorId ?? r.key!)
  })

  it('is compared again at the next load: what was damaged on disk is put right from the old list, never trusted', async () => {
    seed()
    h.state.badRead = 'rows'
    expect((await page()).st.storageMode()).toBe('local')
    h.state.badRead = null
    expect((await pending()).length).toBe(4)
    // The row, the secret and the closed door, each damaged where it lies.
    await stores(['rows', 'secrets', 'meta'], (tx) => {
      for (const [name, change] of [['rows', { json: '{"cut' }], ['secrets', { secret: 'wrong' }], ['meta', { value: { owner: X, doorId: 'd2', lock: 'wrong', room: '' } }]] as const) {
        const os = tx.objectStore(name)
        const r = os.openCursor()
        r.onsuccess = () => { const c = r.result; if (!c) return; if ((c.value as { pending?: true }).pending) c.update({ ...c.value, ...change }); c.continue() }
      }
    })
    const next = await page()
    expect(next.st.storageMode()).toBe('indexeddb')
    expect(list(next)).toEqual(['x1 hello', 'x2 hello'])
    expect(next.secrets.doorSecret(X, 'd1')).toBe('a'.repeat(64))
    expect((await import('../closedDoors')).closedByMe(X, 'd2', 'c'.repeat(64))).toBe(true)
    expect(await pending()).toEqual([])
  })

  it('keeps an edit made in the session after it', async () => {
    seed()
    h.state.badRead = 'rows'
    await edit(await page(), 'edited')
    h.state.badRead = null
    const next = await page()
    expect(next.st.storageMode()).toBe('indexeddb')
    expect(list(next)).toEqual(['x1 edited', 'x2 hello'])
  })

  it('stays on the old list, with every row in it, for as many loads as it fails', async () => {
    seed()
    const bare = h.mem.get(BARE)
    h.state.badRead = 'rows'
    for (let i = 0; i < 3; i++) {
      const p = await page()
      expect(p.st.storageMode()).toBe('local')
      expect(list(p)).toEqual(['x1 hello', 'x2 hello'])
      expect(h.mem.get(BARE)).toBe(bare)
    }
  })

  it('a row the old list and its own later change both name is one row, the change, in its place: no failure', async () => {
    seed()
    h.state.failProbe = true
    await edit(await page(), 'edited')
    h.state.failProbe = false
    const next = await page()
    expect(next.st.storageMode()).toBe('indexeddb')
    expect(list(next)).toEqual(['x1 edited', 'x2 hello'])
  })

  it('once compared, the old list never writes over a row again, not even when the mark could not be taken off', async () => {
    seed()
    h.state.failConfirm = true
    const p = await page()
    expect(p.st.storageMode()).toBe('indexeddb')
    await edit(p, 'edited')
    expect((await pending()).sort()).toEqual([expect.stringContaining('d2'), 'd1', 'x2'].sort())
    h.state.failConfirm = false
    expect(list(await page())).toEqual(['x1 edited', 'x2 hello'])
    await edit(last as Page, 'edited twice')
    expect(list(await page())).toEqual(['x1 edited twice', 'x2 hello'])
  })

  it('taking the marks off holds nothing up: the session is on the database by then, and what is changed in it is kept', async () => {
    seed()
    h.state.holdConfirm = new Promise(() => {})
    const p = await page()
    expect(p.st.storageMode()).toBe('indexeddb')
    await edit(p, 'edited')
    p.secrets.keepDoorSecret(X, 'd1', 'b'.repeat(64))
    await tick(100)
    const next = await page()
    expect(list(next)).toEqual(['x1 edited', 'x2 hello'])
    expect(next.secrets.doorSecret(X, 'd1')).toBe('b'.repeat(64))
  })

  it('a row another tab takes off while the marks come off stays off, after a save here too', async () => {
    seed()
    const a = await page()
    h.mem.set(BARE, JSON.stringify([row(X, 'x1'), row(X, 'x2'), row(X, 'x3')]))
    let go = (): void => {}
    h.state.holdConfirm = new Promise((r) => { go = r })
    const before = h.state.confirms
    const loading = page({ keepLast: true })
    await vi.waitFor(() => expect(h.state.confirms).toBeGreaterThan(before), { timeout: 20_000 })
    a.signIn(X)
    await a.st.saveRows(X, a.useShards.getState().mine.filter((d) => d.eventId !== 'x2'), (d) => JSON.stringify(d), () => false)
    go()
    const b = await loading
    await tick(100)
    expect(list(b)).toEqual(['x1 hello', 'x3 hello'])
    await edit(b, 'edited')
    b.st.resetHiddenForTests()
    a.st.resetHiddenForTests()
    expect(list(await page())).toEqual(['x1 edited', 'x3 hello'])
  })

  it('a row hidden in a failed session and taken off in the next stays off, and one put back stays', async () => {
    seed()
    h.state.badRead = 'rows'
    const save = async (p: Page, f: (ids: MineRow[]) => unknown[]): Promise<void> => { p.signIn(X); expect(await p.st.saveRows(X, f(p.useShards.getState().mine) as never, (d) => JSON.stringify(d), () => false)).toBe(true) }
    await save(await page(), (r) => [...r, row(X, 'n1'), row(X, 'n2')])
    await save(await page(), (r) => r.filter((d) => d.eventId !== 'n1' && d.eventId !== 'n2'))
    expect(list(await page())).toEqual(['x1 hello', 'x2 hello'])
    await save(last as Page, (r) => [...r, row(X, 'n2')])
    h.state.badRead = null
    const next = await page()
    expect(next.st.storageMode()).toBe('indexeddb')
    expect(list(next)).toEqual(['x1 hello', 'x2 hello', 'n2 hello'])
    expect(list(await page())).toEqual(['x1 hello', 'x2 hello', 'n2 hello'])
  })

  it('what a session without the database took off stays off though the marks did not come off, and what another tab took off meanwhile is not forgotten', async () => {
    seed()
    const GONE = `onosendai:deployments-gone:${X}`
    const off = async (p: Page, id: string): Promise<void> => { p.signIn(X); await p.st.saveRows(X, p.useShards.getState().mine.filter((d) => d.eventId !== id), (d) => JSON.stringify(d), () => false) }
    h.state.failProbe = true
    await off(await page(), 'x1')
    h.state.failProbe = false
    h.state.failConfirm = true
    for (let i = 0; i < 2; i++) expect(list(await page())).toEqual(['x2 hello'])
    h.state.failConfirm = false
    let go = (): void => {}
    h.state.holdConfirm = new Promise((r) => { go = r })
    await page()
    h.mem.set(GONE, JSON.stringify(['x1', 'x2']))
    go()
    await tick(50)
    expect(list(await page())).toEqual([])
    await tick(50)
    expect(h.mem.has(GONE)).toBe(false)
    expect(list(await page())).toEqual([])
  })

  it.each([['once it is loaded, no mark taken off', false, 0], ['while it loads, no mark taken off', true, 0], ['while it loads, only its own mark taken off', true, 1], ['while it loads', true, Infinity]])('a row put back on the database stays, though the list of what was taken off without it is still waiting: %s', async (_when, loading, marks) => {
    seed()
    const save = async (p: Page, f: (r: MineRow[]) => MineRow[]): Promise<void> => { p.signIn(X); await p.st.saveRows(X, f(p.useShards.getState().mine), (d) => JSON.stringify(d), () => false) }
    h.state.failProbe = true
    const p = await page()
    p.signIn(X)
    const x1 = p.useShards.getState().mine.find((d) => d.eventId === 'x1')!
    await save(p, (r) => r.filter((d) => d.eventId !== 'x1'))
    h.state.failProbe = false
    h.state.confirmsLeft = marks
    const next = await page({ hydrate: !loading })
    const loaded = next.st.hydrateHidden()
    await save(next, (r) => [x1, ...r.filter((d) => d.eventId !== 'x1')])
    await loaded
    h.state.confirmsLeft = Infinity
    for (let i = 0; i < 2; i++) expect(list(await page()).sort()).toEqual(['x1 hello', 'x2 hello'])
  })

  it('a row taken off while the first load is still looking, and the check then fails, stays off', async () => {
    seed()
    h.state.badRead = 'rows'
    const p = await page({ hydrate: false })
    const loaded = p.st.hydrateHidden()
    p.signIn(X)
    const saved = p.st.saveRows(X, p.useShards.getState().mine.filter((d) => d.eventId !== 'x1'), (d) => JSON.stringify(d), () => false)
    expect(await loaded).toBe('local')
    expect(await saved).toBe(true)
    h.state.badRead = null
    for (let i = 0; i < 2; i++) expect(list(await page())).toEqual(['x2 hello'])
  })

  it('a door opened again in a failed session stays open', async () => {
    seed()
    const doors = (): Promise<typeof import('../closedDoors')> => import('../closedDoors')
    const reopen = async (): Promise<void> => { expect(await (await doors()).writeClosed([{ owner: X, doorId: 'd2', lock: 'c'.repeat(64), room: 'r' }])).toBe(true) }
    h.state.badRead = 'closed'
    await page()
    await reopen()
    h.state.badRead = null
    for (let i = 0; i < 2; i++) { await page(); expect((await doors()).closedByMe(X, 'd2')).toBe(false) }
  })

  it('a row another tab compared and changed meanwhile is not a failure', async () => {
    seed()
    const real = await vi.importActual<typeof import('../../lib/hiddenDb')>('../../lib/hiddenDb')
    const p = await page({ hydrate: false })
    const { addMissing } = await import('../../lib/hiddenDb')
    vi.mocked(addMissing).mockImplementationOnce(async (d, ...rest) => {
      const added = await real.addMissing(d, ...rest)
      const x1 = added.rows.find((r) => r.key === 'x1')!
      await real.commit(d, [{ put: { ...x1, json: x1.json.replace('hello', 'other tab') } }])
      return added
    })
    await p.st.hydrateHidden()
    expect(p.st.storageMode()).toBe('indexeddb')
    expect(list(p)).toEqual(['x1 other tab', 'x2 hello'])
  })
})

describe('changed in a session where the database did not open', { timeout: 40_000 }, () => {
  const LOG = 'onosendai:deployments-shut'
  const BAG = { lookupId: 'l-x1', keyHex: '00'.repeat(32) }
  type Row = Page['useShards'] extends { getState: () => { mine: Array<infer R> } } ? R : never
  const rows = (p: Page): Row[] => { p.signIn(X); return p.useShards.getState().mine as Row[] }
  const find = (p: Page, id: string): Row | undefined => rows(p).find((d) => d.eventId === id)
  const save = (p: Page, next: unknown[]): Promise<boolean> => { p.useShards.setState({ mine: next as never }); return p.st.saveRows(X, next as never, (d) => JSON.stringify(d), () => false) }
  const change = (p: Page, id: string, extra: Record<string, unknown>): Promise<boolean> => save(p, rows(p).map((d) => (d.eventId === id ? { ...d, ...extra } : d)))
  /** A page over a database that opens, or does not. */
  const open = (opts?: Parameters<typeof page>[0]): Promise<Page> => { h.state.failProbe = false; return page(opts) }
  const shut = (opts?: Parameters<typeof page>[0]): Promise<Page> => { h.state.failProbe = true; return page(opts) }
  const aside = async (): Promise<unknown[]> => {
    const { openHiddenDb } = await import('../../lib/hiddenDb')
    const d = await openHiddenDb()
    try { return await new Promise((resolve) => { const r = d.transaction('meta').objectStore('meta').getAll(IDBKeyRange.bound('aside', 'aside\uffff')); r.onsuccess = () => resolve(r.result) }) } finally { d.close() }
  }
  const at = (t: number): void => { vi.spyOn(Date, 'now').mockReturnValue(t) }
  beforeEach(async () => {
    vi.restoreAllMocks()
    h.mem.set(BARE, JSON.stringify([row(X, 'x1', BAG), row(X, 'x2')]))
    expect((await open()).st.storageMode()).toBe('indexeddb')
  })

  it('an edit made there is on the row at the next load, and the log is cleared', async () => {
    expect(await change(await shut(), 'x1', { text: 'edited' })).toBe(true)
    expect(h.mem.has(LOG)).toBe(true)
    expect(find(await open(), 'x1')?.text).toBe('edited')
    expect(h.mem.has(LOG)).toBe(false)
    expect(await aside()).toEqual([])
  })

  it('the app publishing a bag again there never puts an old door and key over newer ones', async () => {
    await change(await open(), 'x1', { lookupId: 'room', keyHex: '11'.repeat(32), room: { doorId: 'new' }, bagId: 'room bag', bagAt: 5 })
    const p = await shut()
    expect(find(p, 'x1')?.keyHex).toBe('00'.repeat(32))
    await save(p, rows(p).map((d) => ({ ...d, bagId: 'again', bagAt: 9 })))
    const next = await open()
    expect(find(next, 'x1')).toMatchObject({ lookupId: 'room', keyHex: '11'.repeat(32), room: { doorId: 'new' }, bagId: 'room bag', bagAt: 5 })
    expect(find(next, 'x2')).toMatchObject({ bagId: 'again', bagAt: 9 })
    expect((await aside()).length).toBe(1)
  })

  it('a save there that changes nothing writes no log', async () => {
    const p = await shut()
    await save(p, rows(p).map((d) => ({ ...d })))
    expect(h.mem.has(LOG)).toBe(false)
  })

  it('different fields changed on each side are both kept; the same field is the newest one\'s', async () => {
    const p = await open()
    at(1_000_000); await change(p, 'x1', { text: 'database', lineage: 'mine' })
    at(2_000_000); await change(await shut(), 'x1', { text: 'shut', putBack: { id: 'pb' } })
    at(3_000_000)
    expect(find(await open(), 'x1')).toMatchObject({ text: 'shut', lineage: 'mine', putBack: { id: 'pb' } })
    at(5_000_000); await change(await open(), 'x1', { text: 'newer' })
    at(4_000_000); await change(await shut(), 'x1', { text: 'older' })
    at(6_000_000)
    expect(find(await open(), 'x1')?.text).toBe('newer')
    expect(JSON.stringify(await aside())).toContain('older')
  })

  it.each([['the same time', 1_000_000], ['a time in the future', 9_000_000]])('with %s, the database\'s stays and the other is set aside', async (_what, t) => {
    const p = await open()
    at(1_000_000); await change(p, 'x1', { text: 'database' })
    at(t); await change(await shut(), 'x1', { text: 'shut' })
    at(2_000_000)
    expect(find(await open(), 'x1')?.text).toBe('database')
    expect(JSON.stringify(await aside())).toContain('shut')
  })

  it('a row taken off there does not come back', async () => {
    const p = await shut()
    await save(p, rows(p).filter((d) => d.eventId !== 'x1'))
    expect(rows(await open()).map((d) => d.eventId)).toEqual(['x2'])
    expect(rows(await open()).map((d) => d.eventId)).toEqual(['x2'])
  })

  it('a row taken off there with a wrong clock, or changed since in the database, stays', async () => {
    const p = await open()
    at(1_000_000); await change(p, 'x2', { lookupId: 'moved' })
    const q = await shut()
    at(9_000_000); await save(q, rows(q).filter((d) => d.eventId !== 'x1'))
    at(1_500_000); await save(q, [])
    at(2_000_000)
    expect(rows(await open()).map((d) => d.eventId).sort()).toEqual(['x1', 'x2'])
  })

  it('a row removed from the database before an edit there stays removed, the edit set aside', async () => {
    const p = await open()
    await save(p, rows(p).filter((d) => d.eventId !== 'x1'))
    await change(await shut(), 'x1', { text: 'edited' })
    expect(rows(await open()).map((d) => d.eventId)).toEqual(['x2'])
    expect(JSON.stringify(await aside())).toContain('edited')
  })

  it('stays in the log until the read-back agrees, however many loads that takes', async () => {
    const p = await shut()
    await change(p, 'x1', { text: 'edited' })
    await save(p, [...rows(p), row(X, 'x3')])
    h.state.badRead = 'rows'
    for (let i = 0; i < 2; i++) { expect((await open()).st.storageMode()).toBe('local'); expect(h.mem.has(LOG)).toBe(true) }
    h.state.badRead = null
    // And what it wrote is damaged where it lies: played again from the row before it.
    const { openHiddenDb } = await import('../../lib/hiddenDb')
    const d = await openHiddenDb()
    let marked = false
    await new Promise<void>((resolve) => {
      const tx = d.transaction('rows', 'readwrite')
      const r = tx.objectStore('rows').openCursor()
      r.onsuccess = () => { const c = r.result; if (!c) return; const v = c.value as { key: string; before?: unknown }; if (v.key === 'x1') { marked = v.before !== undefined; c.update({ ...v, json: '{"cut' }) } c.continue() }
      tx.oncomplete = () => resolve()
    })
    d.close()
    expect(marked).toBe(true)
    const next = await open()
    expect(find(next, 'x1')).toMatchObject({ text: 'edited', keyHex: '00'.repeat(32) })
    expect(find(next, 'x3')).toBeTruthy()
    expect(h.mem.has(LOG)).toBe(false)
  })

  it('a row taken off there and then put back in a tab with the database stays', async () => {
    const a = await open()
    const x1 = find(a, 'x1')!
    const b = await shut({ keepLast: true })
    at(1_000_000); await save(b, rows(b).filter((d) => d.eventId !== 'x1'))
    at(2_000_000); await save(a, rows(a).filter((d) => d.eventId !== 'x1'))
    at(3_000_000); await save(a, [...rows(a), x1])
    b.st.resetHiddenForTests()
    a.st.resetHiddenForTests()
    at(4_000_000)
    for (let i = 0; i < 2; i++) expect(rows(await open()).map((d) => d.eventId).sort()).toEqual(['x1', 'x2'])
  })

  it('a row put back there, played but never compared, and then taken off there stays off', async () => {
    const p = await shut()
    const x2 = find(p, 'x2')!
    await save(p, rows(p).filter((d) => d.eventId !== 'x2'))
    expect(rows(await open()).map((d) => d.eventId)).toEqual(['x1'])
    const q = await shut()
    // x1 too: the damaged row is the first one, and only a changed one is compared.
    await change(q, 'x1', { text: 'edited' })
    await save(q, [...rows(q), x2])
    h.state.badRead = 'rows'
    const r = await open()
    h.state.badRead = null
    expect(r.st.storageMode()).toBe('local')
    expect((await dbRows()).map((d) => d.key).sort()).toEqual(['x1', 'x2'])
    await save(r, rows(r).filter((d) => d.eventId !== 'x2'))
    for (let i = 0; i < 2; i++) expect(rows(await open()).map((d) => `${d.eventId} ${d.text}`)).toEqual(['x1 edited'])
  })

  it('a row the player took off there stays off, though the app has published its bag again since', async () => {
    const a = await open()
    rows(a)
    const b = await shut({ keepLast: true })
    at(1_000_000); await save(b, rows(b).filter((d) => d.eventId !== 'x1'))
    h.mem.set(`${BARE}-deleted`, JSON.stringify(['x1']))
    at(2_000_000); await change(a, 'x1', { bagId: 'again', bagAt: 9 })
    b.st.resetHiddenForTests()
    a.st.resetHiddenForTests()
    at(3_000_000)
    expect(rows(await open()).map((d) => d.eventId)).toEqual(['x2'])
  })

  it('changed after it was put back, before the database first opened well and with no room to start the log: the change is kept', async () => {
    h.mem.clear()
    ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
    h.mem.set(BARE, JSON.stringify([row(X, 'x1', BAG), row(X, 'x2')]))
    const setItem = localStorage.setItem
    localStorage.setItem = (k: string, v: string) => { if (k === 'onosendai:deployments-moved') throw new Error('full'); setItem(k, v) }
    try {
      h.state.badRead = 'rows'
      const p = await open()
      expect(p.st.storageMode()).toBe('local')
      const x1 = find(p, 'x1')!
      await save(p, rows(p).filter((d) => d.eventId !== 'x1'))
      const q = await open()
      expect(q.st.storageMode()).toBe('local')
      await save(q, [{ ...x1, text: 'edited' }, ...rows(q)])
      expect(h.mem.has(LOG)).toBe(false)
      h.state.badRead = null
      expect(find(await open(), 'x1')?.text).toBe('edited')
    } finally { localStorage.setItem = setItem }
  })

  it('moved there, it takes nothing of the place it had in the database', async () => {
    await change(await open(), 'x1', { lookupId: 'room', keyHex: '11'.repeat(32), room: { doorId: 'd' }, plane: 1 })
    await change(await shut(), 'x1', { lookupId: 'field', keyHex: '22'.repeat(32) })
    const x1 = find(await open(), 'x1')!
    expect(x1).toMatchObject({ lookupId: 'field', keyHex: '22'.repeat(32), plane: 0 })
    expect(x1.room).toBeUndefined()
  })

  it('a log that does not fit is a save that failed, and what it held goes in with the next', async () => {
    const p = await shut()
    const setItem = localStorage.setItem
    localStorage.setItem = (k: string, v: string) => { if (k === LOG) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); setItem(k, v) }
    try { expect(await change(p, 'x1', { text: 'edited' })).toBe(false) } finally { localStorage.setItem = setItem }
    expect(await change(p, 'x2', { text: 'edited' })).toBe(true)
    expect(rows(await open()).map((d) => d.text)).toEqual(['edited', 'edited'])
  })

  it('what another tab adds to the log while it is played is not cleared with it', async () => {
    const b = await shut()
    await change(b, 'x1', { text: 'first' })
    let go = (): void => {}
    h.state.holdConfirm = new Promise((r) => { go = r })
    const before = h.state.confirms
    const loading = open({ keepLast: true })
    await vi.waitFor(() => expect(h.state.confirms).toBeGreaterThan(before), { timeout: 20_000 })
    await change(b, 'x1', { text: 'second' })
    h.state.holdConfirm = null
    go()
    await loading
    b.st.resetHiddenForTests()
    expect(find(await open(), 'x1')?.text).toBe('second')
  })

  it.each([['the move', 5, 9], ['the bag', 9, 5]])('a tab moved a row, another published its old bag, and %s is noted late: the new place, whole', async (_what, movedAt, bagAt) => {
    const { noteEdit, play } = await import('../../lib/shutLog')
    const { sigOf } = await import('../hiddenStorage')
    const at = { bucket: X, key: 'x1', seq: 1 }
    const was = JSON.stringify({ lookupId: 'A', keyHex: 'key of A', bagId: 'A/0' })
    const next = JSON.stringify({ lookupId: 'B', keyHex: 'key of B', bagId: 'B/0' })
    const log: Parameters<typeof noteEdit>[0] = { rows: {}, closed: {}, secrets: {} }
    const notes = [() => noteEdit(log, 'x1', at, was, next, movedAt, sigOf), () => noteEdit(log, 'x1', at, was, was.replace('A/0', 'A/1'), bagAt, sigOf)]
    for (const f of movedAt < bagAt ? notes.reverse() : notes) f()
    expect(JSON.parse(play({ ...at, json: was }, undefined, log.rows.x1, 10, sigOf, false).put!.json)).toEqual(JSON.parse(next))
  })

  it.each([['moved the row since: the bag', 6, 'C/1'], ['had moved the row before, unheard of here: the move', 3, 'B/0']])('a move noted there, and a bag published where another tab %s', async (_what, there, bag) => {
    const { noteEdit, play } = await import('../../lib/shutLog')
    const { sigOf } = await import('../hiddenStorage')
    const at = { bucket: X, key: 'x1', seq: 1 }
    const [A, B, C] = ['A', 'B', 'C'].map((n) => JSON.stringify({ lookupId: n, keyHex: `key of ${n}`, bagId: `${n}/0` }))
    const log: Parameters<typeof noteEdit>[0] = { rows: {}, closed: {}, secrets: {} }
    noteEdit(log, 'x1', at, A, B, 5, sigOf)
    noteEdit(log, 'x1', at, C, C.replace('C/0', 'C/1'), 9, sigOf)
    expect(JSON.parse(play({ ...at, json: C, times: { lookupId: there, keyHex: there, bagId: there } }, undefined, log.rows.x1, 10, sigOf, false).put!.json)).toEqual({ lookupId: bag[0], keyHex: `key of ${bag[0]}`, bagId: bag })
    expect(play({ ...at, json: C, times: { lookupId: there, keyHex: there, bagId: there } }, undefined, log.rows.x1, 10, sigOf, false).aside).toBe(true)
  })

  it('moved away and back there, and its bag published in the database since: the newer bag', async () => {
    const a = await open()
    rows(a)
    const b = await shut({ keepLast: true })
    at(1_000_000); await change(b, 'x1', { lookupId: 'l-else', keyHex: '11'.repeat(32), bagId: 'bag-else' })
    at(2_000_000); await change(b, 'x1', { ...BAG, bagId: 'bag-x1' })
    at(3_000_000); await change(a, 'x1', { bagId: 'published since' })
    b.st.resetHiddenForTests()
    a.st.resetHiddenForTests()
    at(4_000_000)
    for (let i = 0; i < 2; i++) expect(find(await open(), 'x1')).toMatchObject({ ...BAG, bagId: 'published since' })
  })

  it('a row this load added, taken off while it looks, and one more save while that is played: on the database', async () => {
    h.mem.clear()
    ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
    h.mem.set(BARE, JSON.stringify([row(X, 'x1', BAG), row(X, 'x2')]))
    const p = await page({ hydrate: false })
    const saves: Array<Promise<boolean>> = []
    // The third look: at what the load goes on with, once the removal is played.
    let reads = 0
    h.state.onRead = () => { if (++reads === 3) saves.push(change(p, 'x2', { text: 'second' })) }
    const loading = p.st.hydrateHidden()
    saves.push(save(p, rows(p).filter((d) => d.eventId !== 'x1')))
    expect(await loading).toBe('indexeddb')
    h.state.onRead = null
    expect(await Promise.all(saves)).toEqual([true, true])
    expect(rows(await open()).map((d) => `${d.eventId} ${d.text}`)).toEqual(['x2 second'])
  })

  it('a change to what the database says already counts as made: an older one noted late does not go over it', async () => {
    const { noteEdit, play } = await import('../../lib/shutLog')
    const { sigOf } = await import('../hiddenStorage')
    const at = { bucket: X, key: 'x1', seq: 1 }
    const [one, two, three] = ['one', 'two', 'three'].map((text) => JSON.stringify({ lookupId: 'A', text }))
    const played = (rec: Parameters<typeof play>[0], from: string, to: string, when: number): Parameters<typeof play>[0] => {
      const log: Parameters<typeof noteEdit>[0] = { rows: {}, closed: {}, secrets: {} }
      noteEdit(log, 'x1', at, from, to, when, sigOf)
      return play(rec, undefined, log.rows.x1, 10, sigOf, false).put ?? rec
    }
    const same = played({ ...at, json: one }, two, one, 9)
    expect(played(same, two, three, 8)!.json).toBe(one)
  })

  it('put back there, then taken off in the database: it stays off, and is set aside', async () => {
    const { noteEdit, play } = await import('../../lib/shutLog')
    const { sigOf } = await import('../hiddenStorage')
    const log: Parameters<typeof noteEdit>[0] = { rows: {}, closed: {}, secrets: {} }
    noteEdit(log, 'x1', { bucket: X, key: 'x1', seq: 1 }, null, JSON.stringify({ text: 'hello' }), 5, sigOf)
    expect(play(undefined, 7, log.rows.x1, 10, sigOf, true)).toEqual({ aside: true })
    expect(play(undefined, 4, log.rows.x1, 10, sigOf, true).put).toBeDefined()
  })

  it('a door secret kept there does not go over a newer one, and is set aside', async () => {
    const p = await shut()
    at(1_000_000); await p.secrets.commitDoorSecret(X, 'd1', 'a'.repeat(64))
    const LISTS = [LOG, SECRETS].map((k) => [k, h.mem.get(k)!] as const)
    for (const [k] of LISTS) h.mem.delete(k)
    const q = await open()
    at(2_000_000); await q.secrets.commitDoorSecret(X, 'd1', 'b'.repeat(64))
    for (const [k, v] of LISTS) h.mem.set(k, v)
    at(3_000_000)
    expect((await open()).secrets.doorSecret(X, 'd1')).toBe('b'.repeat(64))
    expect(JSON.stringify(await aside())).toContain('a'.repeat(64))
  })

  it('two tabs, one with the database and one without: both one\'s changes are kept', async () => {
    const a = await open()
    rows(a)
    const b = await shut({ keepLast: true })
    await change(b, 'x1', { text: 'from b' })
    await save(b, [...rows(b), row(X, 'x3')])
    a.signIn(X)
    await change(a, 'x1', { lineage: 'from a' })
    await change(a, 'x2', { text: 'from a' })
    a.st.resetHiddenForTests()
    const next = await open()
    expect(find(next, 'x1')).toMatchObject({ text: 'from b', lineage: 'from a' })
    expect(find(next, 'x2')?.text).toBe('from a')
    expect(find(next, 'x3')).toBeTruthy()
  })

  it.each(['before', 'after'])('two tabs, one that failed the check: what it changes %s the other takes the marks off reaches the database', async (when) => {
    h.mem.clear()
    ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
    h.mem.set(BARE, JSON.stringify([row(X, 'x1', BAG), row(X, 'x2')]))
    h.mem.set(SECRETS, JSON.stringify({ [X]: { d1: 'a'.repeat(64) } }))
    h.state.badRead = 'rows'
    const a = await open()
    h.state.badRead = null
    expect(a.st.storageMode()).toBe('local')
    const work = async (): Promise<void> => {
      await change(a, 'x1', { text: 'from a' })
      await save(a, rows(a).filter((d) => d.eventId !== 'x2'))
      a.secrets.keepDoorSecret(X, 'd1', 'b'.repeat(64))
      a.secrets.keepDoorSecret(X, 'd2', 'c'.repeat(64))
    }
    if (when === 'before') await work()
    const b = await open({ keepLast: true })
    expect(b.st.storageMode()).toBe('indexeddb')
    await tick(100)
    if (when === 'after') await work()
    b.st.resetHiddenForTests()
    a.st.resetHiddenForTests()
    const next = await open()
    expect(rows(next).map((d) => `${d.eventId} ${d.text}`)).toEqual(['x1 from a'])
    expect(next.secrets.doorSecret(X, 'd1')).toBe('b'.repeat(64))
    expect(next.secrets.doorSecret(X, 'd2')).toBe('c'.repeat(64))
    expect(h.mem.has(LOG)).toBe(false)
  })

  it('two tabs without the database: neither drops a door secret the other learned', async () => {
    const a = await shut()
    a.secrets.keepDoorSecret(X, 'd1', 'a'.repeat(64))
    const b = await shut({ keepLast: true })
    b.secrets.keepDoorSecret(X, 'd2', 'b'.repeat(64))
    a.secrets.keepDoorSecret(X, 'd3', 'c'.repeat(64))
    b.st.resetHiddenForTests()
    a.st.resetHiddenForTests()
    const next = await open()
    expect(['d1', 'd2', 'd3'].map((d) => next.secrets.doorSecret(X, d)?.[0])).toEqual(['a', 'b', 'c'])
  })

  it('what another door of a room said there never goes over a door\'s own secret', async () => {
    ;(await open()).secrets.keepDoorSecret(X, 'd1', 'a'.repeat(64))
    await tick(100)
    ;(await shut()).secrets.keepDoorSecret(X, 'd1', 'b'.repeat(64), { onlySaid: true })
    expect((await open()).secrets.doorSecret(X, 'd1')).toBe('a'.repeat(64))
    expect(JSON.stringify(await aside())).toContain('b'.repeat(64))
  })

  it.each(['a log on disk', 'only a save of its own'])('what is saved while the log is played, with %s, is kept', async (first) => {
    if (first === 'a log on disk') await change(await shut(), 'x2', { text: 'one' })
    let go = (): void => {}
    h.state.holdConfirm = new Promise((r) => { go = r })
    const before = h.state.confirms
    const p = await open({ hydrate: false })
    const loading = p.st.hydrateHidden()
    const saves = first === 'a log on disk' ? [] : [change(p, 'x2', { text: 'one' })]
    await vi.waitFor(() => expect(h.state.confirms).toBeGreaterThan(before), { timeout: 20_000 })
    saves.push(change(p, 'x1', { text: 'while it was played' }))
    h.state.holdConfirm = null
    go()
    await loading
    expect(await Promise.all(saves)).toEqual(saves.map(() => true))
    for (let i = 0; i < 2; i++) expect(rows(await open()).map((d) => d.text)).toEqual(['while it was played', 'one'])
  })

  it('changed in the database after it, and changed back: what it says now stays, the other is set aside', async () => {
    const a = await open()
    rows(a)
    const b = await shut({ keepLast: true })
    at(1_000_000); await change(b, 'x1', { text: 'older' })
    at(2_000_000); await change(a, 'x1', { text: 'middle' })
    at(3_000_000); await change(a, 'x1', { text: 'hello' })
    b.st.resetHiddenForTests()
    a.st.resetHiddenForTests()
    at(4_000_000)
    expect(find(await open(), 'x1')?.text).toBe('hello')
    expect(JSON.stringify(await aside())).toContain('older')
  })

  it.each([['the same time', 2_000_000], ['a time in the future', 9_000_000]])('a door secret kept there with %s does not go over the database\'s', async (_what, t) => {
    const p = await shut()
    at(t); await p.secrets.commitDoorSecret(X, 'd1', 'a'.repeat(64))
    const LISTS = [LOG, SECRETS].map((k) => [k, h.mem.get(k)!] as const)
    for (const [k] of LISTS) h.mem.delete(k)
    const q = await open()
    at(2_000_000); await q.secrets.commitDoorSecret(X, 'd1', 'b'.repeat(64))
    for (const [k, v] of LISTS) h.mem.set(k, v)
    at(3_000_000)
    expect((await open()).secrets.doorSecret(X, 'd1')).toBe('b'.repeat(64))
    expect(JSON.stringify(await aside())).toContain('a'.repeat(64))
  })

  it('taken off there, or put back, though the database wrote the row once with a clock ahead', async () => {
    const p = await open()
    at(9_000_000); await change(p, 'x1', { text: 'clock ahead' })
    const x2 = find(p, 'x2')!
    await save(p, rows(p).filter((d) => d.eventId !== 'x2'))
    const q = await shut()
    at(2_000_000); await save(q, rows(q).filter((d) => d.eventId !== 'x1' && d.eventId !== 'x2'))
    h.mem.set(`${BARE}-deleted`, JSON.stringify(['x1']))
    at(2_500_000); await save(q, [x2])
    at(3_000_000)
    expect(rows(await open()).map((d) => d.eventId)).toEqual(['x2'])
    expect(JSON.stringify(await aside())).toContain('clock ahead')
  })

  it('a door sealed there keeps its secret, and with nowhere to write it no door goes out', async () => {
    const p = await shut()
    const { door } = await sealDoor(p)
    const secret = p.secrets.doorSecret(p.me(), door.eventId)
    expect(secret).toMatch(/^[0-9a-f]{64}$/)
    const sent = h.sent.length
    h.state.full = true
    await sealDoor(p)
    expect(p.useShards.getState().deployError).toMatch(/could not save the door's secret, so nothing was sent/)
    expect(h.sent.length).toBe(sent)
    h.state.full = false
    const next = await open()
    next.signIn(p.me())
    expect(next.secrets.doorSecret(p.me(), door.eventId)).toBe(secret)
    expect(next.ids()).toContain(door.eventId)
  })

  it('a door closed there, or opened again, is so at the next load', async () => {
    const lock = 'c'.repeat(64)
    const closed = async (): Promise<typeof import('../closedDoors')> => import('../closedDoors')
    await shut()
    await (await closed()).writeClosed([{ owner: X, doorId: 'd1', lock, room: 'r', shut: true }])
    await open()
    expect((await closed()).closedByMe(X, 'd1', lock)).toBe(true)
    await shut()
    await (await closed()).writeClosed([{ owner: X, doorId: 'd1', lock, room: 'r' }])
    await open()
    expect((await closed()).closedByMe(X, 'd1', lock)).toBe(false)
  })
})

describe('a stale tab of an older build', () => {
  it('adds the rows it wrote since, by id, without overwriting, and what was deleted here stays deleted', async () => {
    h.mem.set(BARE, JSON.stringify([row(X, 'x1', { text: 'first' }), row(X, 'gone', { published: false })]))
    const p = await page()
    p.signIn(X)
    await p.useShards.getState().deleteInstance('gone')
    await tick()
    // The old build writes its whole list: an edit, the deleted row again, and a new one.
    h.mem.set(BARE, JSON.stringify([row(X, 'x1', { text: 'stale edit' }), row(X, 'gone', { published: false }), row(X, 'new')]))
    const next = await page()
    next.signIn(X)
    expect(next.ids()).toEqual(['x1', 'new'])
    expect(next.useShards.getState().mine[0].text).toBe('first')
  })
})

describe('two tabs', () => {
  it('a row saved in one reaches the other, and a save there keeps it', async () => {
    h.mem.set(BARE, JSON.stringify([row(X, 'x1')]))
    const a = await page()
    const b = await page({ keepLast: true })
    a.signIn(X); b.signIn(X)
    a.useShards.getState().addDiscovered([])
    const { useShards: A } = a
    const fresh = row(X, 'from-a') as never
    A.setState({ mine: [...A.getState().mine, fresh] })
    await a.st.saveRows(X, A.getState().mine, JSON.stringify, () => false)
    await vi.waitFor(() => expect(b.ids()).toContain('from-a'))
    await b.st.saveRows(X, [...b.useShards.getState().mine, row(X, 'from-b') as never], JSON.stringify, () => false)
    await vi.waitFor(() => expect(a.ids()).toContain('from-b'))
    expect((await dbRows()).filter((r) => r.bucket === X).map((r) => r.key).sort()).toEqual(['from-a', 'from-b', 'x1'])
    a.st.resetHiddenForTests()
  })
})

describe('what a stored row costs in memory', () => {
  // arkinox's spot, seeded (2026-11-18): every row's JSON was kept beside the row, 25 MB for 120 hides.
  it('a row is held with a short signature of its JSON, never the JSON', async () => {
    const big = row(X, 'big', { text: 'x'.repeat(200_000) })
    h.mem.set(BARE, JSON.stringify([big]))
    const p = await page()
    p.signIn(X)
    const [e] = p.st.entriesIn(X)
    expect(e.row?.eventId).toBe('big')
    expect(Object.keys(e).sort()).toEqual(['key', 'row', 'seq', 'sig'])
    expect(e.sig.length).toBeLessThan(40)
    expect(e.sig).toBe(p.st.sigOf(JSON.stringify(big)))
  })

  it('a save writes the rows that changed and none that did not, by signature', async () => {
    h.mem.set(BARE, JSON.stringify([row(X, 'a1'), row(X, 'a2')]))
    const p = await page()
    p.signIn(X)
    const rows = (): Array<Record<string, unknown>> => p.st.entriesIn(X).map((e) => e.row as never)
    const written: string[] = []
    const stored = (d: object): string => { written.push((d as { eventId: string }).eventId); return JSON.stringify(d) }
    // Rows read back from the database, saved as they are: nothing serialized twice, nothing written.
    const loaded = rows()
    for (const [i, e] of p.st.entriesIn(X).entries()) p.st.noteStored(loaded[i] as never, e.sig)
    expect(await p.st.saveRows(X, loaded as never, stored, () => false)).toBe(true)
    expect(written).toEqual([])
    // One character changed: that row, and only that row, goes to the database.
    const changed = [loaded[0], { ...loaded[1], text: 'hellO' }]
    await p.st.saveRows(X, changed as never, stored, () => false)
    expect(written).toEqual(['a2'])
    expect((await dbRows()).find((r) => r.key === 'a2')?.json).toContain('hellO')
  })

  it('tells apart JSON that differs in one character, or only in length', () => {
    return import('../hiddenStorage').then(({ sigOf }) => {
      const a = JSON.stringify(row(X, 'a', { text: 'abc' }))
      expect(sigOf(a)).toBe(sigOf(String(a)))
      expect(sigOf(a)).not.toBe(sigOf(a.replace('abc', 'abd')))
      expect(sigOf('ab')).not.toBe(sigOf('ba'))
      expect(sigOf('a')).not.toBe(sigOf('a ' ))
    })
  })
})

describe('a switch mid-write', () => {
  it('a door sealed by P that finishes after a switch lands on P\'s list, never Q\'s', async () => {
    const p = await page()
    const relay = await import('../../lib/relay')
    const P = p.me()
    const real = vi.mocked(relay.publishMany).getMockImplementation()!
    let release = (): void => {}
    const gate = new Promise<void>((r) => { release = r })
    let reached = (): void => {}
    const at = new Promise<void>((r) => { reached = r })
    vi.mocked(relay.publishMany).mockImplementation(async (...a) => { reached(); await gate; return real(...a) })
    const sealing = sealDoor(p)
    await at
    p.signIn(Y)
    release()
    await sealing
    vi.mocked(relay.publishMany).mockImplementation(real)
    await tick()
    expect(p.ids()).toEqual([])
    const rows = await dbRows()
    expect(rows.filter((r) => r.bucket === Y)).toEqual([])
    expect(rows.filter((r) => r.bucket === P).length).toBe(1)
  })
})

describe('work begun before a switch', () => {
  it('is not signed by the next identity: a hide reaching its bag after the switch sends nothing', async () => {
    const p = await page()
    const relay = await import('../../lib/relay')
    const real = vi.mocked(relay.queryEach).getMockImplementation()!
    let release = (): void => {}
    const gate = new Promise<void>((r) => { release = r })
    vi.mocked(relay.queryEach).mockImplementation(async (...a) => { await gate; return real(...a) })
    const sealing = sealDoor(p).catch(() => undefined)
    await tick()
    const before = h.sent.length
    p.signIn(Y)
    release()
    await sealing
    vi.mocked(relay.queryEach).mockImplementation(real)
    expect(h.sent.length).toBe(before)
    expect(p.ids()).toEqual([])
    expect((await dbRows()).filter((r) => r.bucket === Y)).toEqual([])
  })
})

describe('a database that hangs', () => {
  it('leaves the session on localStorage after 15 s, and saves are answered', async () => {
    h.state.hangProbe = true
    const p = await page({ hydrate: false })
    const mode = await p.st.hydrateHidden()
    expect(mode).toBe('local')
    expect(await p.st.saveRows(X, [row(X, 'x1') as never], JSON.stringify, () => false)).toBe(true)
  }, 20_000)
})

describe('with no database', () => {
  it('a failed probe keeps the old path, each identity\'s list its own, with what differs under its own key', async () => {
    h.mem.set(BARE, JSON.stringify([row(X, 'x1'), row(Y, 'y1')]))
    const frozen = h.mem.get(BARE)
    h.state.failProbe = true
    const p = await page()
    expect(p.st.storageMode()).toBe('local')
    p.signIn(X)
    expect(p.ids()).toEqual(['x1'])
    await p.useShards.getState().deleteInstance('x1').catch(() => {})
    await tick()
    expect(h.mem.get(BARE)).toBe(frozen)
    const next = await page()
    next.signIn(X)
    expect(next.ids()).toEqual([])
    next.signIn(Y)
    expect(next.ids()).toEqual(['y1'])
  })

  it('what a session without the database saved joins the database at the next load', async () => {
    h.state.failProbe = true
    const p = await page()
    await sealDoor(p)
    await tick()
    const me = p.me()
    const id = p.ids()[0]
    const secret = p.secrets.doorSecret(me, id)
    h.state.failProbe = false
    const next = await page()
    expect(next.st.storageMode()).toBe('indexeddb')
    expect(next.ids()).toEqual([id])
    expect(next.secrets.doorSecret(me, id)).toBe(secret)
  })
})

describe('rolling back', () => {
  it('the old code finds this identity\'s rows and secrets again, and only its own', async () => {
    h.mem.set(BARE, JSON.stringify([row(X, 'x1')]))
    const p = await page()
    p.signIn(X)
    const fresh = row(X, 'after-move') as never
    await p.st.saveRows(X, [...p.useShards.getState().mine, fresh], JSON.stringify, () => false)
    await p.st.saveRows(Y, [row(Y, 'theirs') as never], JSON.stringify, () => false)
    await p.secrets.commitDoorSecret(X, 'd', 'c'.repeat(64))
    const { rollbackMineToBare } = await import('../mineRollback')
    expect(await rollbackMineToBare(X)).toBe(true)
    expect(await rollbackMineToBare(X)).toBe(true)
    expect((JSON.parse(h.mem.get(BARE)!) as Array<{ eventId: string }>).map((d) => d.eventId)).toEqual(['x1', 'after-move'])
    expect(JSON.parse(h.mem.get(SECRETS)!)[X].d).toBe('c'.repeat(64))
    // And forward again: nothing lost, nothing twice.
    const next = await page()
    next.signIn(X)
    expect(next.ids()).toEqual(['x1', 'after-move'])
  })

  it('says so when localStorage has no room', async () => {
    const p = await page()
    p.signIn(X)
    await p.st.saveRows(X, [row(X, 'x1') as never], JSON.stringify, () => false)
    h.state.full = true
    const { rollbackMineToBare } = await import('../mineRollback')
    expect(await rollbackMineToBare(X)).toBe(false)
  })
})

describe('recovery: a LIVE door whose row was lost', () => {
  it('comes back on a rescan, and opening it with its key relearns the secret', async () => {
    const p = await page()
    const { door, lock } = await sealDoor(p)
    const me = p.me()
    const secret = p.secrets.doorSecret(me, door.eventId)!
    const outer = h.events.find((e) => e.kind === p.hidden.HIDDEN_KIND && e.id === door.bagId)
    expect(outer).toBeDefined()
    // Everything this device knew about it, gone.
    p.st.resetHiddenForTests()
    await new Promise<void>((r) => { const q = indexedDB.deleteDatabase(p.st.HIDDEN_DB); q.onsuccess = () => r(); q.onerror = () => r(); q.onblocked = () => r() })
    const next = await page()
    expect(next.ids()).toEqual([])
    expect(next.secrets.doorSecret(me, door.eventId)).toBeNull()
    // The rescan: the bag, opened with the region key anyone standing there derives.
    const hiddenLib = next.hidden
    const found = await hiddenLib.unbag(outer as never, Uint8Array.from(Buffer.from(door.keyHex, 'hex')))
    next.useShards.getState().addDiscovered(found)
    expect(next.ids()).toEqual([door.eventId])
    const row2 = next.useShards.getState().mine[0]
    expect(row2.chest?.door).toBe(4)
    expect(next.secrets.doorSecret(me, door.eventId)).toBeNull()
    // Opening it with the key it is locked to.
    const { doorSecretWithKey } = await import('../../lib/doors')
    const learned = doorSecretWithKey(row2.chest!, lock.secretHex)
    expect(learned).toBe(secret)
    next.rooms.openDoorNow(found.find((f) => f.eventId === door.eventId)!, learned!)
    await vi.waitFor(() => expect(next.secrets.doorSecret(me, door.eventId)).toBe(secret))
    await tick()
    const after = await page()
    expect(after.secrets.doorSecret(me, door.eventId)).toBe(secret)
    expect(after.ids()).toEqual([door.eventId])
  })
})

/**
 * The owner saw NOT SAVED ON THIS DEVICE, "no room left", on a phone using 327 MB
 * of a 2 GB quota (2026-11-22). Every way a save can fail, and what it says.
 */
describe('why a save did not land: the toast says the real cause', () => {
  const err = (name: string): DOMException => new DOMException(`the browser said ${name}`, name)
  const meta = (p: Page): string | undefined => p.useToast.getState().toast?.meta
  async function failedDelete(p: Page, arrange: () => void): Promise<void> {
    const { door } = await sealDoor(p)
    arrange()
    await p.useShards.getState().deleteInstance(door.eventId).catch(() => {})
  }

  it('says no room only for a real QuotaExceededError', async () => {
    const p = await page()
    const { NOT_SAVED_WHY } = await import('../useShards')
    await failedDelete(p, () => { h.state.commitErrors = [err('QuotaExceededError'), err('QuotaExceededError')] })
    await vi.waitFor(() => expect(meta(p)).toBe(NOT_SAVED_WHY.full))
  })

  it('never says no room for any other refusal, and tries it once more at once', async () => {
    const p = await page()
    const { NOT_SAVED_WHY } = await import('../useShards')
    await failedDelete(p, () => { h.state.commits = 0; h.state.commitErrors = [err('UnknownError'), err('UnknownError')] })
    await vi.waitFor(() => expect(meta(p)).toBe(NOT_SAVED_WHY.refused))
    expect(meta(p)).not.toMatch(/no room/)
    expect(h.state.commits).toBeGreaterThanOrEqual(2)
  })

  it('a connection the browser closed is opened again and the write lands, with nothing said', async () => {
    const p = await page()
    p.signIn(X)
    h.state.commitErrors = [err('InvalidStateError')]
    expect(await p.st.saveRows(X, [row(X, 'x1') as never], JSON.stringify, () => false)).toBe(true)
    expect((await dbRows()).map((r) => r.key)).toEqual(['x1'])
    await failedDelete(p, () => { h.state.commitErrors = [err('AbortError')] })
    await tick(50)
    expect(p.toast()).not.toBe('NOT SAVED ON THIS DEVICE')
  })

  it('a write that is only slow, and lands, says nothing', async () => {
    const p = await page()
    p.st.setSaveTimingForTests({ commitMs: 30, lateMs: 2_000, retryMs: [] })
    // Through a delete: no toast.
    await failedDelete(p, () => { h.state.slowCommitMs = 150 })
    await tick(400)
    expect(p.toast()).not.toBe('NOT SAVED ON THIS DEVICE')
    p.signIn(X)
    h.state.slowCommitMs = 150
    const r = await p.st.saveRowsResult(X, [row(X, 'x1') as never], JSON.stringify, () => false)
    expect(r).toMatchObject({ ok: false, trouble: 'slow' })
    expect(await r.late).toBeNull()
    expect((await dbRows()).map((x) => x.key)).toEqual(['x1'])
    // Landed late: nothing is left in hand to write again.
    h.state.commits = 0
    expect(await p.st.saveRows(X, [row(X, 'x1') as never], JSON.stringify, () => false)).toBe(true)
    expect(h.state.commits).toBe(0)
  })

  it('a newer save of the same row while a slow write runs is kept, and written after the slow one lands', async () => {
    const p = await page()
    p.signIn(X)
    p.st.setSaveTimingForTests({ commitMs: 30, lateMs: 2_000, retryMs: [] })
    h.state.slowCommitMs = 200
    const first = await p.st.saveRowsResult(X, [row(X, 'x1', { text: 'first' }) as never], JSON.stringify, () => false)
    expect(first.trouble).toBe('slow')
    h.state.slowCommitMs = 0
    // The newer one waits behind the slow transaction, and is a change of its own.
    const second = p.st.saveRows(X, [row(X, 'x1', { text: 'second' }) as never], JSON.stringify, () => false)
    expect(await first.late).toBeNull()
    expect(await second).toBe(true)
    const rows = await dbRows()
    expect(rows.map((r) => (JSON.parse(r.json) as { text: string }).text)).toEqual(['second'])
  })

  it('a slow write that then fails says nothing when a retry already wrote all of it', async () => {
    const p = await page()
    p.signIn(X)
    p.st.setSaveTimingForTests({ commitMs: 30, lateMs: 400, retryMs: [] })
    h.state.hangCommit = true
    const r = await p.st.saveRowsResult(X, [row(X, 'x1') as never], JSON.stringify, () => false)
    expect(r.trouble).toBe('slow')
    h.state.hangCommit = false
    // The next save writes what was in hand, the slow one's change with it.
    expect(await p.st.saveRows(X, [row(X, 'x1') as never], JSON.stringify, () => false)).toBe(true)
    expect(await r.late).toBeNull()
    expect((await dbRows()).map((x) => x.key)).toEqual(['x1'])
  })

  it('a slow write that fails while its retry is still in flight waits for the retry: told when the retry fails too', async () => {
    const p = await page()
    p.signIn(X)
    p.st.setSaveTimingForTests({ commitMs: 30, lateMs: 60, retryMs: [] })
    h.state.hangCommit = true
    const r = await p.st.saveRowsResult(X, [row(X, 'x1') as never], JSON.stringify, () => false)
    expect(r.trouble).toBe('slow')
    // A retry in flight that will fail for lack of space.
    h.state.hangCommit = false
    h.state.commitErrors = [err('QuotaExceededError')]
    const retry = p.st.saveRows(X, [row(X, 'x1') as never], JSON.stringify, () => false)
    expect(await r.late).not.toBeNull()
    expect(await retry).toBe(false)
  })

  it('a door secret that cannot be written says why, and asks for space only when the device is full', async () => {
    const p = await page()
    const ds = await import('../doorSecrets')
    h.state.commitErrors = [err('UnknownError'), err('UnknownError')]
    await expect(ds.commitDoorSecret(X, 'door-a', 'c'.repeat(64))).rejects.toThrow(ds.SECRET_NOT_SENT.refused)
    h.state.commitErrors = [err('QuotaExceededError')]
    await expect(ds.commitDoorSecret(X, 'door-b', 'c'.repeat(64))).rejects.toThrow(ds.SECRET_NOT_SENT.full)
    h.state.commitErrors = [err('UnknownError'), err('UnknownError')]
    ds.keepDoorSecret(X, 'door-c', 'd'.repeat(64))
    await vi.waitFor(() => expect(meta(p)).toBe(ds.SECRET_NOT_KEPT.refused))
    for (const [why, words] of [...Object.entries(ds.SECRET_NOT_KEPT), ...Object.entries(ds.SECRET_NOT_SENT)]) {
      expect(words).not.toMatch(/\u2014/)
      expect(/free some space/i.test(words)).toBe(why === 'full')
    }
  })

  it('a write that never lands says the storage did not answer, not that it is full', async () => {
    const p = await page()
    const { NOT_SAVED_WHY } = await import('../useShards')
    await failedDelete(p, () => { p.st.setSaveTimingForTests({ commitMs: 30, lateMs: 60, retryMs: [] }); h.state.hangCommit = true })
    await vi.waitFor(() => expect(meta(p)).toBe(NOT_SAVED_WHY.slow))
  })

  it('a database that did not open in time is slow, not full', async () => {
    const p = await page()
    expect(await p.st.troubleOf(new Error('IndexedDB did not open in time'), 'indexeddb')).toBe('slow')
    expect(await p.st.troubleOf(new Error('IndexedDB did not answer in time'), 'indexeddb')).toBe('slow')
  })

  it('a failed write is tried again by itself, without another save', async () => {
    const p = await page()
    p.signIn(X)
    p.st.setSaveTimingForTests({ retryMs: [40] })
    h.state.commitErrors = [err('UnknownError'), err('UnknownError')]
    expect(await p.st.saveRows(X, [row(X, 'x1') as never], JSON.stringify, () => false)).toBe(false)
    await vi.waitFor(async () => expect((await dbRows()).map((r) => r.key)).toEqual(['x1']))
  })

  describe('on localStorage, because the database did not open at load', () => {
    async function localFull(estimate?: { usage: number; quota: number }): Promise<string | undefined> {
      vi.stubGlobal('navigator', estimate ? { storage: { estimate: async () => estimate } } : {})
      h.state.failProbe = true
      const p = await page()
      expect(p.st.storageMode()).toBe('local')
      p.signIn(X)
      h.state.full = true
      const r = await p.st.saveRowsResult(X, [row(X, 'x1') as never], JSON.stringify, () => false)
      expect(r.ok).toBe(false)
      return r.trouble
    }
    it('localStorage full while the device has room: a reload fixes it, not "no room"', async () => {
      expect(await localFull({ usage: 327e6, quota: 2e9 })).toBe('fallback')
    })
    it('localStorage full and the device nearly full too: no room', async () => {
      expect(await localFull({ usage: 1_999e6, quota: 2e9 })).toBe('full')
    })
    it('localStorage full and no estimate to ask: no room, as before', async () => {
      expect(await localFull()).toBe('full')
    })
  })

  it('every reason is plain words: no em dashes, and only a full device says no room', async () => {
    await page()
    const { NOT_SAVED_WHY } = await import('../useShards')
    for (const [why, words] of Object.entries(NOT_SAVED_WHY)) {
      expect(words).not.toMatch(/—/)
      expect(/no room/.test(words)).toBe(why === 'full')
    }
  })
})

describe('a hidden tab does not read what another tab wrote until it is shown', () => {
  it('holds no read open while hidden (a frozen tab would hold the other tab\'s write), and reads it once shown', async () => {
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as 'visible' | 'hidden' })
    vi.stubGlobal('document', doc)
    const a = await page()
    const b = await page({ keepLast: true })
    a.signIn(X); b.signIn(X)
    doc.visibilityState = 'hidden'
    await a.st.saveRows(X, [row(X, 'from-a') as never], JSON.stringify, () => false)
    await tick(100)
    expect(b.st.entriesIn(X).map((e) => e.row?.eventId)).not.toContain('from-a')
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(b.st.entriesIn(X).map((e) => e.row?.eventId)).toContain('from-a'))
    a.st.resetHiddenForTests()
  })
})
