/**
 * hiddenOrders.test.ts - what you hid and your door secrets, through orders nobody chose.
 *
 * Random orders of what a player does (hide, change, move, take off, put back, learn a
 * secret), what the app does by itself (publish a bag again) and what goes wrong (a check
 * that fails, a database that does not open, runs out of time or refuses a write, a row
 * damaged before it was checked, a full localStorage, a tab closed). Then one statement:
 * what the player did last is there, in its order, what they took off is not back, and no
 * secret, closed door or row of nobody's is gone. Each order has a number: ORDER=<n> runs
 * that one, ORDERS=<n> runs more.
 *
 * Left out, as it is a fault of its own (commitDirty, putBack, heard): a write the database
 * refused stays in hand and is written later over what another tab changed in that row
 * since. So after a refusal only that tab goes on, until its next save lands or it is gone.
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
  const state = { now: 1_000, full: false, probe: false, bad: 0, noConfirm: false, slowAt: '', slow: null as null | Promise<void>, timeUp: (): void => {}, refuse: null as null | Error }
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
    // Done on disk, and answered only after the session has gone on without it.
    addMissing: async (...a: Parameters<typeof real.addMissing>) => { const added = await real.addMissing(...a); if (h.state.slowAt === 'add') { h.state.timeUp(); await h.state.slow } return added },
    commit: (...a: Parameters<typeof real.commit>) => (h.state.refuse ? Promise.reject(h.state.refuse) : real.commit(...a)),
    // The first or the second look at what was written fails.
    readEverything: async (...a: Parameters<typeof real.readEverything>) => { const all = await real.readEverything(...a); if (h.state.slowAt === 'read') { h.state.timeUp(); await h.state.slow } if (h.state.bad > 0 && --h.state.bad === 0) throw new Error('did not read back'); return all },
  }
})

const X = 'a1'.repeat(32)
const BARE = 'onosendai:deployments'
const CLOSED = { lock: 'c'.repeat(64), room: 'r', shut: true }
type Row = { eventId: string; text: string; lookupId: string; keyHex: string; bagId: string }
interface Tab { st: typeof import('../hiddenStorage'); sec: typeof import('../doorSecrets'); up: boolean }
/** What the player did: `sure` once the app said it was saved. */
interface Did { t: number; what: 'hide' | 'text' | 'move' | 'bag' | 'off' | 'back'; id: string; to: string; sure: boolean }

const TIME_LIMIT_MS = 15_000
const realTimeout = globalThis.setTimeout

let tabs: Tab[] = []
/** Loads that ran out of time and have not gone on yet. */
let asleep: Array<{ tab: Tab; wake: () => void }> = []
/** A page gone: nothing of it goes on either. */
function gone(t: Tab): void { asleep = asleep.filter((l) => l.tab !== t); t.st.resetHiddenForTests(); t.sec.resetDoorSecrets(); t.up = false }

beforeAll(async () => {
  // The look at the database runs out of time where an order says it does, and never otherwise: by no clock, so an order always goes the same way.
  globalThis.setTimeout = ((f: () => void, ms?: number, ...rest: unknown[]) => { if (ms !== TIME_LIMIT_MS) return realTimeout(f, ms, ...rest); h.state.timeUp = f; return 0 }) as typeof setTimeout
  vi.spyOn(Date, 'now').mockImplementation(() => h.state.now)
  for (let i = 0; i < 2; i++) {
    vi.resetModules()
    tabs.push({ st: await import('../hiddenStorage'), sec: await import('../doorSecrets'), up: false })
  }
})
afterAll(() => { tabs.forEach(gone); globalThis.setTimeout = realTimeout; vi.restoreAllMocks() })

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
  const learned: Array<{ door: string; to: string; sure: boolean }> = []
  tabs.forEach(gone)
  ;(globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory()
  h.mem.clear()
  Object.assign(h.state, { now: 1_000, full: false, probe: false, bad: 0, noConfirm: false, slowAt: '', refuse: null })
  const { eventId: _none, ...nobodys } = made('u1', 'nobody', 'A')
  h.mem.set(BARE, JSON.stringify([made('x1', 'first', 'A'), nobodys, made('x2', 'first', 'A')]))
  h.mem.set('onosendai:door-secrets', JSON.stringify({ [X]: { d0: '0'.repeat(64), said: 'f'.repeat(64) } }))
  h.mem.set('onosendai:door-secrets-only-said', JSON.stringify({ [X]: { said: true } }))
  h.mem.set('onosendai:doors-closed', JSON.stringify({ [X]: { shut: CLOSED } }))
  learned.push({ door: 'd0', to: '0'.repeat(64), sure: true })
  for (const id of ['x1', 'x2']) did.push({ t: 0, what: 'hide', id, to: 'first', sure: true }, { t: 0, what: 'move', id, to: 'A', sure: true }, { t: 0, what: 'bag', id, to: 'A/0', sure: true })
  let next = 0
  let moved = false
  /** The tab with a write the database refused still in hand, and what it was. */
  let inHand: { i: number; what: Array<{ sure: boolean }> } | null = null
  const refusing = (t: Tab): boolean => {
    if (t.st.storageMode() !== 'indexeddb' || pick(8) !== 0) return false
    h.state.refuse = pick(2) ? Object.assign(new Error('full'), { name: 'QuotaExceededError' }) : new Error('refused')
    return true
  }
  /** What a write came to: refused, it is in hand; and one that lands brings with it what was. */
  const came = (i: number, ok: boolean, what: Array<{ sure: boolean }>): void => {
    const refused = !!h.state.refuse
    h.state.refuse = null
    if (refused && ok) wrongAtOnce.push('a refused write was said to be saved')
    if (refused) inHand = { i, what: [...(inHand?.what ?? []), ...what] }
    else if (ok && inHand?.i === i) { for (const e of inHand.what) e.sure = true; inHand = null }
  }
  const wrongAtOnce: string[] = []

  const load = async (i: number, how: number, quietly = false): Promise<void> => {
    const t = tabs[i]
    gone(t)
    if (inHand?.i === i) inHand = null
    await quiet()
    if (pick(5) === 0) { const hit = await damage(pick); if (hit) told.push(`damaged on disk before it was checked: ${hit}`) }
    h.state.probe = how === 1
    h.state.bad = how === 2 ? 1 : how === 3 ? 2 : 0
    h.state.noConfirm = how === 4
    h.state.slowAt = how === 5 ? 'add' : how === 6 ? 'read' : ''
    if (h.state.slowAt) h.state.slow = new Promise((wake) => { asleep.push({ tab: t, wake }) })
    t.up = true
    const loading = t.st.hydrateHidden()
    // The first draw does not wait for ever: the player may act while the load is still deciding.
    if (ANY_TIME && !quietly && pick(3) === 0) { for (let n = pick(40); n > 0; n--) await new Promise((r) => setImmediate(r)); told.push(`tab ${i} is still loading`); await act(i, true) }
    const mode = await loading
    await quiet()
    Object.assign(h.state, { probe: false, bad: 0, noConfirm: false, slowAt: '' })
    if (mode === 'indexeddb') moved = true
    told.push(`tab ${i} loads (${['good', 'does not open', 'check fails', 'second check fails', 'marks stay', 'out of time, written', 'out of time, read'][how]}): ${mode}`)
  }
  const rowsOf = (t: Tab): Row[] => t.st.entriesIn(X).flatMap((e) => (e.row ? [e.row as unknown as Row] : []))
  const save = async (i: number, rows: Row[], what: string, events: Array<Omit<Did, 't' | 'sure'>>, busy: boolean, then = (): void => {}): Promise<void> => {
    const t = tabs[i]
    h.state.full = t.st.storageMode() === 'local' && pick(8) === 0
    const refused = refusing(t)
    const work = t.st.saveRows(X, rows as never, (d) => JSON.stringify(d), () => false)
    then()
    const closed = !busy && pick(12) === 0
    if (closed) gone(t)
    const ok = closed ? false : await work
    await quiet()
    told.push(`tab ${i} ${what} (${t.st.storageMode()}${h.state.full ? ', full' : ''}${refused ? ', refused' : ''}${closed ? ', closed at once' : ''}): ${ok}`)
    h.state.full = false
    const its = events.map((e) => ({ ...e, t: h.state.now, sure: ok }))
    did.push(...its)
    came(i, ok, its)
    if (closed && inHand?.i === i) inHand = null
    // The other tabs hear of localStorage as a browser tells them.
    for (const o of tabs) if (o !== t && o.up) o.st.reloadLocalView()
  }
  /** Taken off by the player: kept in the list of those too, which the app writes in the same go. */
  const deleted = (id: string, off: boolean): void => {
    const all = new Set(JSON.parse(h.mem.get(`${BARE}-deleted`) ?? '[]') as string[])
    if (off) all.add(id)
    else all.delete(id)
    h.mem.set(`${BARE}-deleted`, JSON.stringify([...all]))
  }
  const removed = new Map<string, Row>()

  /** One thing the player or the app does in this tab. `busy`: while it is still loading. */
  const act = async (i: number, busy: boolean): Promise<void> => {
    const t = tabs[i]
    const rows = rowsOf(t)
    const row = rows[pick(rows.length || 1)]
    const change = (id: string, to: Partial<Row>): Row[] => rows.map((d) => (d.eventId === id ? { ...d, ...to } : d))
    switch (pick(9)) {
      case 0: { const id = `n${++next}`; await save(i, [...rows, made(id, 'new', 'A')], `hides ${id}`, [{ what: 'hide', id, to: 'new' }, { what: 'move', id, to: 'A' }, { what: 'bag', id, to: 'A/0' }], busy); break }
      case 1: case 2: if (row) { const to = ANY_TIME && pick(4) === 0 ? 'first' : `text ${h.state.now}`; if (row.text !== to) await save(i, change(row.eventId, { text: to }), `changes ${row.eventId}`, [{ what: 'text', id: row.eventId, to }], busy) } break
      case 3: if (row) { const to = ANY_TIME && pick(4) === 0 ? 'A' : `room ${h.state.now}`; if (row.lookupId !== to) await save(i, change(row.eventId, place(to)), `moves ${row.eventId}`, [{ what: 'move', id: row.eventId, to }, { what: 'bag', id: row.eventId, to: `${to}/0` }], busy) } break
      case 4: if (row) { removed.set(row.eventId, row); await save(i, rows.filter((d) => d !== row), `takes off ${row.eventId}`, [{ what: 'off', id: row.eventId, to: '' }], busy, () => deleted(row.eventId, true)) } break
      case 5: {
        const back = [...removed.values()].find((d) => !rows.some((r) => r.eventId === d.eventId))
        if (back) { removed.delete(back.eventId); deleted(back.eventId, false); await save(i, [...rows, back], `puts back ${back.eventId}`, [{ what: 'back', id: back.eventId, to: '' }, ...(ANY_TIME ? [] : [{ what: 'text' as const, id: back.eventId, to: back.text }, { what: 'move' as const, id: back.eventId, to: back.lookupId }, { what: 'bag' as const, id: back.eventId, to: back.bagId }])], busy) }
        break
      }
      case 6: if (row) await save(i, rows.map((d) => (d.lookupId === row.lookupId ? { ...d, bagId: `${d.lookupId}/${h.state.now}` } : d)), `publishes the bag of ${row.eventId} again`, rows.filter((d) => d.lookupId === row.lookupId).map((d) => ({ what: 'bag' as const, id: d.eventId, to: `${d.lookupId}/${h.state.now}` })), busy); break
      case 7: case 8: {
        const door = `d${pick(5)}`
        const own = `${door[1]}${h.state.now.toString(16)}`.padStart(64, '0')
        const refused = refusing(t)
        h.state.full = t.st.storageMode() === 'local' && pick(6) === 0
        const ok = await t.sec.commitDoorSecret(X, door, own).then(() => true, () => false)
        h.state.full = false
        await quiet()
        told.push(`tab ${i} learns the secret of ${door} (${t.st.storageMode()}${refused ? ', refused' : ''}): ${ok}`)
        const it = { door, to: own, sure: ok }
        learned.push(it)
        came(i, ok, [it])
      }
    }
  }

  for (let step = 0; step < 6 + pick(14); step++) {
    h.state.now += 1_000
    if (asleep.length > 0 && pick(3) === 0) { for (const l of asleep.splice(0)) l.wake(); await quiet(); told.push('a load that ran out of time goes on') }
    const i: number = (inHand as { i: number } | null)?.i ?? pick(2)
    const t = tabs[i]
    if (!t.up || pick(4) === 0) {
      // Mostly bad before the first good one: that is where the holes were.
      const how = moved || pick(5) === 0 ? pick(8) : [1, 2, 3, 5, 6][pick(5)]
      // Without the log, one tab at a time until the first good load, and only good ones after it.
      if (!ANY_TIME && !moved) { for (const [j, o] of tabs.entries()) if (j !== i) gone(o); await quiet() }
      await load(i, !ANY_TIME && moved && how !== 4 ? 0 : how === 7 ? 0 : how)
      continue
    }
    await act(i, false)
  }

  tabs.forEach(gone)
  await quiet()
  const wrong: string[] = wrongAtOnce
  for (const look of ['first', 'second']) {
    h.state.now += 1_000
    await load(0, 0)
    // Changed too often while it loaded, it stays on the old lists: nothing is lost, and the next load has it.
    if (ANY_TIME && tabs[0].st.storageMode() === 'local') await load(0, 0, true)
    if (tabs[0].st.storageMode() !== 'indexeddb') { wrong.push(`${look} good load: ${tabs[0].st.storageMode()}`); break }
    const list = rowsOf(tabs[0]).map((d) => d.eventId)
    const all = new Map(rowsOf(tabs[0]).map((d) => [d.eventId, d]))
    const aside = await setAside()
    if (all.size !== list.length) wrong.push(`${look}: a row twice in ${list.join(' ')}`)
    // As they were hidden. One put back may stand where it was, or last. A session that could not see the rows of
    // another puts its own where they come on its own list, so then only the rows there from the start are asked about.
    const still = [...new Set(did.filter((d) => !ANY_TIME || d.t === 0).map((d) => d.id))].filter((id) => all.has(id) && !did.some((d) => d.id === id && d.what === 'off'))
    if (list.filter((id) => still.includes(id)).join(' ') !== still.join(' ')) wrong.push(`${look}: in the order ${list.join(' ')}, not ${still.join(' ')}`)
    for (const id of new Set(did.map((d) => d.id))) {
      const its = did.filter((d) => d.id === id)
      const d = all.get(id)
      const off = its.map((e) => e.what).lastIndexOf('off')
      const later = its.slice(off + 1)
      if (off < 0 || later.some((e) => e.what === 'back' && e.sure)) { if (!d && its.some((e) => e.sure && e.what !== 'off')) wrong.push(`${look}: ${id} is missing`) }
      else if (later.length === 0 && its[off].sure && d) wrong.push(`${look}: ${id} is back`)
      // Changed where it still showed after it was taken off elsewhere: it is on the list, or what was changed is set aside.
      else if (!d) for (const what of ['text', 'move']) {
        const last = later.slice(later.map((e) => e.what === what && e.sure).lastIndexOf(true)).filter((e) => e.what === what)
        if (last[0]?.sure && !last.some((e) => aside.includes(e.to))) wrong.push(`${look}: ${id} is off, and its ${last[0].to} was dropped`)
      }
      if (!d) continue
      if (d.keyHex !== `key of ${d.lookupId}` || !d.bagId.startsWith(`${d.lookupId}/`)) wrong.push(`${look}: ${id} names ${d.lookupId} with ${d.keyHex}, ${d.bagId}`)
      // The last one saved, or one after it the app never said was saved. Of a row put back: what it was changed to since.
      const back = later.map((e) => e.what === 'back' && e.sure).lastIndexOf(true)
      if (off >= 0 && back < 0) continue
      const since = off < 0 ? its : later.slice(back + 1)
      const may = (...what: Did['what'][]): string[] | null => { const e = since.filter((x) => what.includes(x.what) && (x.what !== 'bag' || x.to.startsWith(`${d.lookupId}/`))); const n = e.map((x) => x.sure).lastIndexOf(true); return n < 0 ? null : e.slice(n).map((x) => x.to) }
      for (const [has, last] of [[d.text, may('hide', 'text')], [d.lookupId, may('move')], [d.bagId, may('bag')]] as const) if (last && !last.includes(has)) wrong.push(`${look}: ${id} has ${has}, not ${last.join(' or ')}`)
    }
    for (const door of new Set(learned.map((l) => l.door))) {
      const its = learned.filter((l) => l.door === door)
      const n = its.map((l) => l.sure).lastIndexOf(true)
      const has = tabs[0].sec.doorSecret(X, door)
      if (n >= 0 && !its.slice(n).some((l) => l.to === has)) wrong.push(`${look}: the secret of ${door} is ${has ? 'an older one' : 'gone'}`)
    }
    if (tabs[0].sec.doorSecret(X, 'said') !== 'f'.repeat(64) || !tabs[0].sec.doorSecretOnlySaid(X, 'said')) wrong.push(`${look}: a secret another door told, or the mark that says so, is gone`)
    const shut = tabs[0].st.closedOf(X).shut
    if (shut?.lock !== CLOSED.lock || shut.room !== CLOSED.room || !shut.shut) wrong.push(`${look}: a closed door is open`)
    // One of X's, taken off and not saved, may be among them: kept, and listed for nobody.
    if (!tabs[0].st.entriesIn('unclaimed').some((e) => (e.row as unknown as Row | null)?.text === 'nobody')) wrong.push(`${look}: a row of nobody's is gone`)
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
