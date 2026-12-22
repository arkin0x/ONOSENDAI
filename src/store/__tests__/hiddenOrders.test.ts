/**
 * hiddenOrders.test.ts - what you hid and your door secrets, through orders nobody chose.
 *
 * Random orders of what a player does (hide, change, move, take off, put back, learn a
 * secret), what the app does by itself (publish a bag again) and what goes wrong (a check
 * that fails, a database that does not open, a row damaged before it was checked, a full
 * localStorage, a tab closed). Then one statement: what the player did last is there, what
 * they took off is not back, and no secret is gone. Each order has a number: ORDER=<n>
 * runs that one, ORDERS=<n> runs more.
 */

import '../../test/quietClock'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

/** Whether the database can also fail after the move, with another tab open meanwhile (lib/shutLog.ts). */
const ANY_TIME: boolean = true
const ORDERS = Number(process.env.ORDERS ?? 400)

const h = vi.hoisted(() => {
  const mem = new Map<string, string>()
  const state = { now: 1_000, full: false, probe: false, bad: 0, noConfirm: false }
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size },
    key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { if (state.full) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e } mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  // Heard by the other tabs in the order sent, without waiting on a real channel.
  const open = new Set<{ onmessage: ((e: { data: unknown }) => void) | null }>()
  class Channel { onmessage: ((e: { data: unknown }) => void) | null = null; constructor() { open.add(this) } postMessage(data: unknown): void { for (const c of open) if (c !== this) queueMicrotask(() => c.onmessage?.({ data })) } close(): void { open.delete(this) } }
  ;(globalThis as { BroadcastChannel?: unknown }).BroadcastChannel = Channel
  return { mem, state }
})
vi.mock('../useCyberspace', () => ({ useCyberspace: { getState: () => ({ identity: { pubkey: 'a1'.repeat(32) } }) } }))
vi.mock('../useToast', () => ({ useToast: { getState: () => ({ show: () => {} }) } }))
vi.mock('../../lib/hiddenDb', async (orig) => {
  const real = await orig<typeof import('../../lib/hiddenDb')>()
  return {
    ...real,
    probe: (...a: Parameters<typeof real.probe>) => (h.state.probe ? Promise.reject(new Error('shut')) : real.probe(...a)),
    confirm: (...a: Parameters<typeof real.confirm>) => (h.state.noConfirm ? Promise.reject(new Error('refused')) : real.confirm(...a)),
    // The first or the second look at what was written fails.
    readEverything: async (...a: Parameters<typeof real.readEverything>) => { const all = await real.readEverything(...a); if (h.state.bad > 0 && --h.state.bad === 0) throw new Error('did not read back'); return all },
  }
})

const X = 'a1'.repeat(32)
const BARE = 'onosendai:deployments'
type Row = { eventId: string; text: string; lookupId: string; keyHex: string; bagId: string }
interface Tab { st: typeof import('../hiddenStorage'); sec: typeof import('../doorSecrets'); up: boolean }
/** What the player did: `sure` once the app said it was saved. */
interface Did { t: number; what: 'hide' | 'text' | 'move' | 'off' | 'back'; id: string; to: string; sure: boolean }

let tabs: Tab[] = []
beforeAll(async () => {
  vi.spyOn(Date, 'now').mockImplementation(() => h.state.now)
  for (let i = 0; i < 2; i++) {
    vi.resetModules()
    tabs.push({ st: await import('../hiddenStorage'), sec: await import('../doorSecrets'), up: false })
  }
})
afterAll(() => { for (const t of tabs) t.st.resetHiddenForTests(); vi.restoreAllMocks() })

const quiet = async (): Promise<void> => { for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)) }
const place = (n: string): Pick<Row, 'lookupId' | 'keyHex' | 'bagId'> => ({ lookupId: n, keyHex: `key of ${n}`, bagId: `${n}/0` })
const made = (id: string, text: string, where: string): Row => ({ eventId: id, inner: { id, pubkey: X, kind: 1, created_at: 1, tags: [], content: '' }, type: 'message', text, ...place(where), createdAt: 1, relays: [] }) as unknown as Row

function chance(seed: number): (n: number) => number {
  let a = (seed * 0x9e3779b1) | 0
  return (n) => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n }
}

/** One row not yet compared, damaged where it lies: what the check is for. */
async function damage(pick: (n: number) => number): Promise<string | null> {
  const { openHiddenDb } = await vi.importActual<typeof import('../../lib/hiddenDb')>('../../lib/hiddenDb')
  const d = await openHiddenDb()
  const os = d.transaction('rows', 'readwrite').objectStore('rows')
  const hit = await new Promise<string | null>((resolve) => {
    const all = os.getAll()
    all.onsuccess = () => {
      const marked = (all.result as Array<{ key: string; json: string; pending?: true; before?: unknown }>).filter((r) => r.pending || r.before !== undefined)
      if (marked.length === 0) { resolve(null); return }
      const r = marked[pick(marked.length)]
      os.put({ ...r, json: r.json.slice(0, -1) }).onsuccess = () => resolve(r.key)
    }
  })
  d.close()
  await quiet()
  return hit
}

/** What did not go in, as text. */
async function setAside(): Promise<string> {
  const { openHiddenDb } = await vi.importActual<typeof import('../../lib/hiddenDb')>('../../lib/hiddenDb')
  const d = await openHiddenDb()
  try { return await new Promise((resolve) => { const r = d.transaction('meta').objectStore('meta').getAll(IDBKeyRange.bound('aside', 'aside\uffff')); r.onsuccess = () => resolve(JSON.stringify(r.result)) }) } finally { d.close() }
}

async function run(order: number): Promise<{ told: string[]; wrong: string[] }> {
  const pick = chance(order)
  const told: string[] = []
  const did: Did[] = []
  const secrets = new Map<string, string>()
  for (const t of tabs) { t.st.resetHiddenForTests(); t.sec.resetDoorSecrets(); t.up = false }
  ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
  h.mem.clear()
  Object.assign(h.state, { now: 1_000, full: false, probe: false, bad: 0, noConfirm: false })
  h.mem.set(BARE, JSON.stringify([made('x1', 'first', 'A'), made('x2', 'first', 'A')]))
  h.mem.set('onosendai:door-secrets', JSON.stringify({ [X]: { d0: '0'.repeat(64) } }))
  secrets.set('d0', '0'.repeat(64))
  for (const id of ['x1', 'x2']) did.push({ t: 0, what: 'hide', id, to: 'first', sure: true }, { t: 0, what: 'move', id, to: 'A', sure: true })
  let next = 0
  let moved = false

  const load = async (i: number, how: number): Promise<void> => {
    const t = tabs[i]
    t.st.resetHiddenForTests()
    t.sec.resetDoorSecrets()
    await quiet()
    if (pick(5) === 0) { const hit = await damage(pick); if (hit) told.push(`damaged on disk before it was checked: ${hit}`) }
    h.state.probe = how === 1
    h.state.bad = how === 2 ? 1 : how === 3 ? 2 : 0
    h.state.noConfirm = how === 4
    t.up = true
    const mode = await t.st.hydrateHidden()
    await quiet()
    Object.assign(h.state, { probe: false, bad: 0, noConfirm: false })
    if (mode === 'indexeddb') moved = true
    told.push(`tab ${i} loads (${['good', 'does not open', 'check fails', 'second check fails', 'marks stay'][how]}): ${mode}`)
  }
  const rowsOf = (t: Tab): Row[] => t.st.entriesIn(X).flatMap((e) => (e.row ? [e.row as unknown as Row] : []))
  const save = async (i: number, rows: Row[], what: string, events: Array<Omit<Did, 't' | 'sure'>>): Promise<void> => {
    const t = tabs[i]
    h.state.full = t.st.storageMode() === 'local' && pick(8) === 0
    const work = t.st.saveRows(X, rows as never, (d) => JSON.stringify(d), () => false)
    const closed = pick(12) === 0
    if (closed) { t.st.resetHiddenForTests(); t.up = false }
    const ok = closed ? false : await work
    await quiet()
    told.push(`tab ${i} ${what} (${t.st.storageMode()}${h.state.full ? ', full' : ''}${closed ? ', closed at once' : ''}): ${ok}`)
    h.state.full = false
    for (const e of events) did.push({ ...e, t: h.state.now, sure: ok })
    // The other tabs hear of localStorage as a browser tells them.
    for (const o of tabs) if (o !== t && o.up) o.st.reloadLocalView()
  }
  /** Taken off by the player: kept in the list of those too, which the app writes after. */
  const deleted = (id: string, off: boolean): void => {
    const all = new Set(JSON.parse(h.mem.get(`${BARE}-deleted`) ?? '[]') as string[])
    if (off) all.add(id)
    else all.delete(id)
    h.mem.set(`${BARE}-deleted`, JSON.stringify([...all]))
  }
  const removed = new Map<string, Row>()

  for (let step = 0; step < 6 + pick(14); step++) {
    h.state.now += 1_000
    const i = pick(2)
    const t = tabs[i]
    if (!t.up || pick(4) === 0) {
      // Mostly bad before the first good one: that is where the holes were.
      const how = moved || pick(5) === 0 ? pick(6) : 1 + pick(3)
      // Without the log, one tab at a time until the first good load, and only good ones after it.
      if (!ANY_TIME && !moved) { for (const [j, o] of tabs.entries()) if (j !== i && o.up) { o.st.resetHiddenForTests(); o.up = false } await quiet() }
      await load(i, !ANY_TIME && moved && how !== 4 ? 0 : how === 5 ? 0 : how)
      continue
    }
    const rows = rowsOf(t)
    const row = rows[pick(rows.length || 1)]
    const change = (id: string, to: Partial<Row>): Row[] => rows.map((d) => (d.eventId === id ? { ...d, ...to } : d))
    switch (pick(9)) {
      case 0: { const id = `n${++next}`; await save(i, [...rows, made(id, 'new', 'A')], `hides ${id}`, [{ what: 'hide', id, to: 'new' }, { what: 'move', id, to: 'A' }]); break }
      case 1: case 2: if (row) { const to = `text ${h.state.now}`; await save(i, change(row.eventId, { text: to }), `changes ${row.eventId}`, [{ what: 'text', id: row.eventId, to }]) } break
      case 3: if (row) { const to = `room ${h.state.now}`; await save(i, change(row.eventId, place(to)), `moves ${row.eventId}`, [{ what: 'move', id: row.eventId, to }]) } break
      case 4: if (row) { removed.set(row.eventId, row); await save(i, rows.filter((d) => d !== row), `takes off ${row.eventId}`, [{ what: 'off', id: row.eventId, to: '' }]); deleted(row.eventId, true) } break
      case 5: {
        const back = [...removed.values()].find((d) => !rows.some((r) => r.eventId === d.eventId))
        if (back) { removed.delete(back.eventId); deleted(back.eventId, false); await save(i, [...rows, back], `puts back ${back.eventId}`, [{ what: 'back', id: back.eventId, to: '' }]) }
        break
      }
      case 6: if (row) await save(i, rows.map((d) => (d.lookupId === row.lookupId ? { ...d, bagId: `${d.lookupId}/${h.state.now}` } : d)), `publishes the bag of ${row.eventId} again`, []); break
      case 7: case 8: {
        const door = `d${pick(5)}`
        const own = `${door[1]}`.repeat(64)
        h.state.full = t.st.storageMode() === 'local' && pick(6) === 0
        const ok = await t.sec.commitDoorSecret(X, door, own).then(() => true, () => false)
        h.state.full = false
        await quiet()
        told.push(`tab ${i} learns the secret of ${door} (${t.st.storageMode()}): ${ok}`)
        if (ok) secrets.set(door, own)
      }
    }
  }

  for (const t of tabs) { t.st.resetHiddenForTests(); t.sec.resetDoorSecrets(); t.up = false }
  await quiet()
  const wrong: string[] = []
  for (const look of ['first', 'second']) {
    h.state.now += 1_000
    await load(0, 0)
    if (tabs[0].st.storageMode() !== 'indexeddb') { wrong.push(`${look} good load: ${tabs[0].st.storageMode()}`); break }
    const all = new Map(rowsOf(tabs[0]).map((d) => [d.eventId, d]))
    const aside = await setAside()
    for (const id of new Set(did.map((d) => d.id))) {
      const its = did.filter((d) => d.id === id)
      const d = all.get(id)
      const off = its.map((e) => e.what).lastIndexOf('off')
      const later = its.slice(off + 1)
      if (off < 0 || later.some((e) => e.what === 'back' && e.sure)) { if (!d && its.some((e) => e.sure && e.what !== 'off')) wrong.push(`${look}: ${id} is missing`) }
      else if (later.length === 0 && its[off].sure && d) wrong.push(`${look}: ${id} is back`)
      // Changed where it still showed after it was taken off elsewhere: it is on the list, or what was changed is set aside.
      else if (!d) for (const e of later) if (e.sure && e.what !== 'back' && !aside.includes(e.to)) wrong.push(`${look}: ${id} is off, and its ${e.to} was dropped`)
      if (!d) continue
      if (d.keyHex !== `key of ${d.lookupId}` || !d.bagId.startsWith(`${d.lookupId}/`)) wrong.push(`${look}: ${id} names ${d.lookupId} with ${d.keyHex}, ${d.bagId}`)
      if (off >= 0) continue
      // The last one saved, or one after it the app never said was saved.
      const may = (what: Did['what'][]): string[] => { const e = its.filter((x) => what.includes(x.what)); const n = e.map((x) => x.sure).lastIndexOf(true); return e.slice(Math.max(0, n)).map((x) => x.to) }
      if (!may(['hide', 'text']).includes(d.text)) wrong.push(`${look}: ${id} says ${d.text}, not ${may(['hide', 'text']).join(' or ')}`)
      if (!may(['move']).includes(d.lookupId)) wrong.push(`${look}: ${id} is in ${d.lookupId}, not ${may(['move']).join(' or ')}`)
    }
    for (const [door, s] of secrets) if (tabs[0].sec.doorSecret(X, door) !== s) wrong.push(`${look}: the secret of ${door} is gone`)
  }
  return { told, wrong }
}

it('whatever the order, what was done last is there, what was taken off is not back, and no secret is gone', { timeout: 1_100_000 }, async () => {
  const only = process.env.ORDER
  const bad: string[] = []
  for (let n = only ? Number(only) : 1; n <= (only ? Number(only) : ORDERS) && bad.length < 5; n++) {
    const { told, wrong } = await run(n)
    if (wrong.length) bad.push(`ORDER ${n}\n  ${told.join('\n  ')}\n  WRONG ${wrong.join('\n  WRONG ')}`)
  }
  expect(bad.join('\n')).toBe('')
})
