/**
 * speakeasyRoute.test.ts - SPEAKEASY MODE, step 2 (owner, 2026-12-12, rules
 * 3.1 and 3.3; decisions 2 and 3): where an event goes and where a read is
 * asked, by kind (lib/speakeasyRoute.ts).
 *
 * - The kind table covers every kind ONOSENDAI publishes or reads, and every
 *   publish path goes through lib/relay.ts, where the route is taken.
 * - With no speakeasy active, every route is exactly what was asked.
 * - While one is active: 3333 and account data to main, spatial content and
 *   flares to the speakeasy only; reads of spatial content from the
 *   speakeasy only, flares from both.
 * - A spatial event made inside is bound to its speakeasy: after EXIT, a
 *   switch or a refusal it is sent nowhere, never to main.
 * - Unknown kinds are spatial.
 * Pure: nothing here opens a socket.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import * as nip98 from 'nostr-tools/nip98'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A device's storage: the bindings are kept there.
vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
import {
  BOUND_KEEP_MS, KIND_ROUTES, SPEAKEASY_HELD, SPEAKEASY_KEPT, SPEAKEASY_UNCHECKED, bindComposed, boundSent, boundTo, composedIn, eventClass, isSpeakeasyRelay, kindClass, setBindingStore, type BindingStore,
  failWords, speakeasyWords, noteSpeakeasyAuthRefused, noteSpeakeasyRefusal, noteSpeakeasyUnreachable, onSpeakeasySwitch, refusesYou, routeRead, routeReadOne, routeWrite,
  setSpeakeasyHeadSource, withoutSpeakeasies,
} from '../speakeasyRoute'
import { AUTH_SIGNER_REFUSED, AUTH_STALLED } from '../relayOutcome'
import { activeSpeakeasy, enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../../store/speakeasyMode'
import { useToast } from '../../store/useToast'
import type { Speakeasy } from '../speakeasy'

const MAIN = 'wss://relay.onosendai.tech'
const OWN = 'wss://my.relay.example'
const REGION = 'abc'
const ROOM: Speakeasy = { region: REGION, name: null, url: `wss://relay.onosendai.tech/C/${REGION}`, created_at: 1 }
const OTHER: Speakeasy = { region: 'ab', name: 'backroom', url: 'wss://relay.onosendai.tech/C/ab', created_at: 1 }
const INSIDE = REGION + '0'.repeat(61)
const OUTSIDE = 'f'.repeat(64)

const ME = 'b'.repeat(64)
let n = 0
const ev = (kind: number, tags: string[][] = []): { id: string; pubkey: string; kind: number; tags: string[][] } => ({ id: (++n).toString(16).padStart(64, '0'), pubkey: ME, kind, tags })
/** An event signed now, as the store's signEvent binds it: to the speakeasy active as signing began. */
const composed = (kind: number, tags: string[][] = []): ReturnType<typeof ev> => bindComposed(ev(kind, tags), composedIn())

/** The device's storage for bindings, in memory: one record per event, under its identity. */
const kept = {
  rows: new Map<string, string>(),
  sent: new Set<string>(),
  loads: 0,
  puts: 0,
  fail: false,
  /** Reads fail (a database that will not open). */
  readFail: false,
  /** Reads wait on this (a database that never answers). */
  readGate: null as Promise<void> | null,
  gate: null as Promise<void> | null,
  store: null as unknown as BindingStore,
}
kept.store = {
  get: async (owner, id) => {
    kept.loads++
    if (kept.readGate) await kept.readGate
    if (kept.readFail) throw new Error('UnknownError')
    return kept.rows.get(`${owner}|${id}`) ?? null
  },
  sent: async (owner, id) => { kept.sent.add(`${owner}|${id}`) },
  put: async (owner, id, relay) => {
    kept.puts++
    if (kept.gate) await kept.gate
    if (kept.fail) throw new Error('QuotaExceededError')
    kept.rows.set(`${owner}|${id}`, relay)
  },
}

function enter(s: Speakeasy = ROOM, head = INSIDE): void {
  setSpeakeasyHere(head, [s, OTHER].filter((x, i, a) => a.findIndex((y) => y.url === x.url) === i))
  expect(enterSpeakeasy(s)).toBe(true)
}

let deviceHead: string | null = null
setSpeakeasyHeadSource(() => deviceHead)

beforeEach(() => {
  deviceHead = null
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  useToast.setState({ toast: null })
  kept.rows.clear()
  kept.loads = 0
  kept.puts = 0
  kept.fail = false
  kept.readFail = false
  kept.readGate = null
  kept.sent.clear()
  kept.gate = null
  localStorage.clear()
  setBindingStore(kept.store)
})

// ---------------------------------------------------------------------------------------------------------------

const SRC = join(__dirname, '..', '..')

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name === '__tests__' || name === 'test') continue
      sourceFiles(p, out)
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

/** Constants named *_KIND (or KIND) that are counts or ports, not event kinds. */
const NOT_A_KIND = new Set(['DRAW_KINDS_EVERY_S', 'DRAW_KINDS_KEPT', 'TOP_KINDS', 'KIND_PORT'])

describe('the kind table', () => {
  const files = sourceFiles(SRC)

  it('names every event kind declared or written in src', () => {
    const missing: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      const num = (t: string): number => Number(t.replace(/_/g, ''))
      const note = (k: number, where: string): void => { if (k !== 5 && !KIND_ROUTES.some((r) => r.kind === k)) missing.push(`${relative(SRC, file)}: ${where}`) }
      for (const m of text.matchAll(/\bconst ([A-Z_]*KIND[A-Z_]*)\s*(?::\s*number)?\s*=\s*(\d[\d_]*)\b/g)) {
        if (NOT_A_KIND.has(m[1])) continue
        note(num(m[2]), `${m[1]} = ${m[2]}`)
      }
      for (const m of text.matchAll(/\bkind:\s*(\d[\d_]*)\b/g)) note(num(m[1]), `kind: ${m[1]}`)
      // A filter's kinds written out: kinds: [1, 7] (named constants are read above).
      for (const m of text.matchAll(/\bkinds:\s*\[([^\]]*)\]/g)) {
        for (const part of m[1].split(',')) {
          const t = part.trim()
          if (/^\d[\d_]*$/.test(t)) note(num(t), `kinds: [${m[1]}]`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('names the kinds nostr-tools makes for this app: NIP-98 HTTP auth (nip98.getToken, HOSAKA) is account data, never bound', async () => {
    const users = files.filter((f) => /\bnip98\.getToken\(/.test(readFileSync(f, 'utf8')))
    expect(users.length).toBeGreaterThan(0)
    // The token's event as nostr-tools makes it: its kind is in the table, as account data.
    let made: { kind: number } | null = null
    await nip98.getToken('https://hosaka.example/x', 'post', async (t) => { made = t; return { ...t, id: 'a'.repeat(64), pubkey: ME, sig: 'b'.repeat(128) } as never })
    expect(made!.kind).toBe(27235)
    expect(KIND_ROUTES.some((r) => r.kind === made!.kind)).toBe(true)
    expect(kindClass(made!.kind)).toBe('account')
    // Signed inside a speakeasy: never bound, so no binding record is written for a token.
    enter()
    const token = bindComposed({ id: 'c'.repeat(64), pubkey: ME, kind: made!.kind, tags: [] }, composedIn())
    expect(boundTo(token.id)).toBeNull()
    expect(kept.puts).toBe(0)
  })

  it('has every kind once', () => {
    const kinds = KIND_ROUTES.map((r) => r.kind)
    expect(new Set(kinds).size).toBe(kinds.length)
  })

  it('every publish path goes through lib/relay.ts (where the route is taken): no other file sends on a pool itself', () => {
    const direct: string[] = []
    for (const file of files) {
      const rel = relative(SRC, file)
      if (rel === join('lib', 'relay.ts')) continue
      const text = readFileSync(file, 'utf8')
      // The NIP-46 signer's own pool (kind 24133, account) is the one other sender.
      if (rel === join('lib', 'signers.ts')) continue
      if (/getPool\(\)\s*\.\s*publish\b|getSignerPool\(\)\s*\.\s*publish\b|\bpool\s*\.\s*publish\(|\.publish\(\s*\[/.test(text)) direct.push(rel)
      if (/new\s+(Abstract)?SimplePool\b|Relay\.connect\(|new\s+WebSocket\(/.test(text)) direct.push(rel)
    }
    expect(direct).toEqual([])
  })

  it('sorts the kinds the owner named as ruled', () => {
    expect(kindClass(3333)).toBe('chain')
    for (const k of [0, 3, 10000, 30078, 10019, 1059]) expect(kindClass(k)).toBe('account')
    for (const k of [23330, 23333, 33331, 33330, 33335, 33339, 7, 1111, 3350, 3351, 3352]) expect(kindClass(k)).toBe('spatial')
    expect(kindClass(13334)).toBe('flare')
  })

  it('takes a kind it does not know for spatial: the private room is the safe side', () => {
    const unknown = [2, 4, 6, 1984, 9735, 30023, 30402, 34550, 39000, 40000, 65535]
    for (const k of unknown) {
      expect(KIND_ROUTES.some((r) => r.kind === k)).toBe(false)
      expect(kindClass(k)).toBe('spatial')
    }
  })

  it('sends a deletion where what it deletes went (its k tags)', () => {
    expect(eventClass(ev(5, [['k', '33330'], ['a', `33330:x:y`]]))).toBe('spatial')
    expect(eventClass(ev(5, [['k', '7']]))).toBe('spatial')
    expect(eventClass(ev(5, [['k', '30078']]))).toBe('account')
    expect(eventClass(ev(5, [['k', '30078'], ['k', '33331']]))).toBe('spatial')
    expect(eventClass(ev(5, []))).toBe('spatial')
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('publishing', () => {
  it('with no speakeasy active, goes exactly where it was asked, every class', async () => {
    const relays = [MAIN, OWN]
    for (const k of [3333, 0, 3, 30078, 23334, 13334, 33330, 33339, 7, 1111, 23330, 1984]) {
      const r = await routeWrite(ev(k), relays)
      expect(r).toEqual({ relays, speakeasy: null })
      // The same array, untouched.
      expect('relays' in r && r.relays).toBe(relays)
    }
    // An identity that never bound anything never opens the bindings' storage.
    expect(kept.loads).toBe(0)
  })

  it('while active: 3333 and account data stay on the main relays; spatial content and flares composed inside go to the speakeasy only', async () => {
    enter()
    const relays = [MAIN, OWN]
    for (const k of [3333, 0, 3, 10000, 30078, 10019, 1059, 10050, 23334]) expect(await routeWrite(composed(k), relays)).toEqual({ relays, speakeasy: null })
    for (const k of [13334, 33330, 33331, 33335, 33339, 23330, 7, 1111, 3351, 33340, 1984]) {
      const r = await routeWrite(composed(k), relays)
      expect('relays' in r && r.relays).toEqual([ROOM.url])
    }
  })

  it('3333 always goes to the main relays, inside or out', async () => {
    const relays = [MAIN]
    expect(await routeWrite(composed(3333), relays)).toEqual({ relays, speakeasy: null })
    enter()
    expect(await routeWrite(composed(3333), relays)).toEqual({ relays, speakeasy: null })
    exitSpeakeasy()
    expect(await routeWrite(composed(3333), relays)).toEqual({ relays, speakeasy: null })
  })

  it('a spatial event composed inside is bound: after EXIT it is refused, never sent to main, and the toast says so', async () => {
    enter()
    const bag = composed(33330)
    expect(await routeWrite(bag, [MAIN])).toMatchObject({ relays: [ROOM.url] })
    expect(boundTo(bag.id)).toBe(ROOM.url)
    exitSpeakeasy()
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(useToast.getState().toast?.label).toBe('NOTHING PUBLISHED')
    // Its retry finds it bound still: nowhere but its speakeasy, also after a switch to another.
    enter(OTHER)
    expect(await routeWrite(bag, [MAIN, OWN])).toEqual({ refused: SPEAKEASY_KEPT })
    enter(ROOM)
    expect(await routeWrite(bag, [MAIN])).toMatchObject({ relays: [ROOM.url] })
  })

  it('a spatial event composed inside goes there or nowhere, even when EXIT lands before it is sent', async () => {
    enter()
    const room = composedIn()
    exitSpeakeasy()
    const bag = bindComposed({ id: 'f'.repeat(64), pubkey: ME, kind: 33330, tags: [] }, room)
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    // Account data composed inside is not bound: it goes to main, as ever.
    const profile = bindComposed({ id: 'e'.repeat(64), pubkey: ME, kind: 0, tags: [] }, room)
    expect(boundTo(profile.id)).toBeNull()
    expect(await routeWrite(profile, [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
  })

  it('nothing is bound in normal cyberspace', async () => {
    const bag = bindComposed({ id: 'd'.repeat(64), pubkey: ME, kind: 33330, tags: [] }, composedIn())
    expect(boundTo(bag.id)).toBeNull()
    expect(await routeWrite(bag, [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
    expect(kept.puts).toBe(0)
  })

  it('made outside and put out again while inside (a copy, a retry): not sent into the speakeasy, not to main meanwhile; to main once back, with no toast', async () => {
    const copy = ev(33331)
    enter()
    expect(await routeWrite(copy, [MAIN])).toEqual({ refused: SPEAKEASY_HELD, held: true })
    expect(boundTo(copy.id)).toBeNull()
    expect(activeSpeakeasy()).not.toBeNull()
    expect(useToast.getState().toast).toBeNull()
    exitSpeakeasy()
    expect(await routeWrite(copy, [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
    expect(useToast.getState().toast).toBeNull()
  })

  it('fails closed: placed outside at the moment of publishing, nothing is sent, you are back in normal cyberspace, and the toast says so', async () => {
    enter()
    const bag = composed(33330)
    // The relay's placement moved out before the quiet exit landed.
    useSpeakeasyMode.setState({ place: OUTSIDE })
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast?.label).toBe('NOTHING PUBLISHED')
    // And stays unsent: the retry is refused too.
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
  })

  it('the ack window: a hop out not yet on the relays already stops spatial events (the unsent head is checked too)', async () => {
    enter()
    deviceHead = INSIDE
    expect(await routeWrite(composed(33330), [MAIN])).toMatchObject({ relays: [ROOM.url] })
    // Hopped out; the relays have not taken the move, so the published place is still inside.
    deviceHead = OUTSIDE
    const bag = composed(33330)
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast?.label).toBe('NOTHING PUBLISHED')
    // Nothing went to main, then or after.
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    // Account data and the move itself go to main as ever.
    expect(await routeWrite(composed(3333), [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
  })

  it('a binding is on the device before its event can be sent (write-ahead), one record per event, under its identity', async () => {
    enter()
    let release: () => void = () => {}
    kept.gate = new Promise<void>((r) => { release = r })
    const bag = composed(33331)
    let route: unknown = null
    const p = routeWrite(bag, [MAIN]).then((r) => { route = r })
    await new Promise((r) => setTimeout(r, 10))
    // Not routed while its binding is being written.
    expect(route).toBeNull()
    release()
    await p
    expect(route).toMatchObject({ relays: [ROOM.url] })
    expect(kept.rows.get(`${ME}|${bag.id}`)).toBe(ROOM.url)
  })

  it('a binding that cannot be kept fails closed: sent nowhere at all, inside or out', async () => {
    enter()
    kept.fail = true
    const bag = composed(33331)
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(useToast.getState().toast?.label).toBe('NOTHING PUBLISHED')
    exitSpeakeasy()
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
  })

  it('no storage for bindings at all fails closed too; normal cyberspace still publishes', async () => {
    setBindingStore(null)
    expect(await routeWrite(composed(33331), [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
    enter()
    expect(await routeWrite(composed(33331), [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
  })

  it('bindings survive a reload: a queue sending it again later still finds it bound', async () => {
    enter()
    const bag = composed(33331)
    await routeWrite(bag, [MAIN])
    exitSpeakeasy()
    // This page gone: only what the device kept.
    setBindingStore(kept.store)
    expect(boundTo(bag.id)).toBeNull()
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(boundTo(bag.id)).toBe(ROOM.url)
  })

  it('bindings of the first preview build (localStorage) are still honoured', async () => {
    const id = '9'.repeat(64)
    localStorage.setItem('onosendai:speakeasy:bound', JSON.stringify([[id, ROOM.url]]))
    setBindingStore(kept.store)
    expect(await routeWrite({ id, pubkey: ME, kind: 33330, tags: [] }, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    localStorage.removeItem('onosendai:speakeasy:bound')
  })

  it('a binding that could not be written on a device that never wrote one: the flag comes down, normal cyberspace is not held', async () => {
    kept.fail = true
    enter()
    const bag = composed(33331)
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    expect(localStorage.getItem(`onosendai:speakeasy:any:${ME}`)).toBeNull()
    exitSpeakeasy()
    kept.loads = 0
    // Made outside: goes, and the database is never asked.
    expect(await routeWrite(ev(33330), [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
    expect(kept.loads).toBe(0)
    // What failed is still sent nowhere on this page.
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
  })

  it('a later write that fails leaves the flag up when one was ever written', async () => {
    enter()
    await routeWrite(composed(33331), [MAIN])
    // A reload: the flag was up before this page.
    setBindingStore(kept.store)
    kept.fail = true
    await routeWrite(composed(33331), [MAIN])
    expect(localStorage.getItem(`onosendai:speakeasy:any:${ME}`)).toBe('1')
    // And on the same page: one write that worked keeps it up whatever fails after.
    localStorage.clear()
    setBindingStore(kept.store)
    kept.fail = false
    await routeWrite(composed(33331), [MAIN])
    kept.fail = true
    await routeWrite(composed(33331), [MAIN])
    expect(localStorage.getItem(`onosendai:speakeasy:any:${ME}`)).toBe('1')
  })

  it('a bindings read that fails holds spatial content, never main; the failure is remembered; 3333 and account data go on', async () => {
    enter()
    const bag = composed(33331)
    await routeWrite(bag, [MAIN])
    exitSpeakeasy()
    // A reload, and the database will not open.
    setBindingStore(kept.store)
    kept.readFail = true
    kept.loads = 0
    expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_UNCHECKED, held: true })
    // Made outside, but the device cannot say so: it waits too.
    expect(await routeWrite(ev(33330), [MAIN])).toEqual({ refused: SPEAKEASY_UNCHECKED, held: true })
    expect(await routeWrite(ev(13334), [MAIN])).toEqual({ refused: SPEAKEASY_UNCHECKED, held: true })
    // Asked once: the next sends wait at once, none asks the database again.
    expect(kept.loads).toBe(1)
    for (const k of [3333, 0, 30078, 33338]) expect(await routeWrite(ev(k), [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
    expect(kept.loads).toBe(1)
  })

  it('a bindings read that never answers times out to held, never main; 3333 never waits on it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      enter()
      const bag = composed(33331)
      await routeWrite(bag, [MAIN])
      exitSpeakeasy()
      setBindingStore(kept.store)
      kept.readGate = new Promise<void>(() => { /* never */ })
      kept.loads = 0
      let spatial: unknown = 'waiting'
      void routeWrite(bag, [MAIN]).then((r) => { spatial = r })
      // A move while the read hangs: main at once, the database never asked for it.
      let move: unknown = 'waiting'
      void routeWrite(ev(3333), [MAIN]).then((r) => { move = r })
      await Promise.resolve()
      await Promise.resolve()
      expect(move).toEqual({ relays: [MAIN], speakeasy: null })
      expect(spatial).toBe('waiting')
      expect(kept.loads).toBe(1)
      await vi.advanceTimersByTimeAsync(4_000)
      expect(spatial).toEqual({ refused: SPEAKEASY_UNCHECKED, held: true })
      // Remembered: the next spatial send is held at once.
      let next: unknown = 'waiting'
      void routeWrite(ev(33330), [MAIN]).then((r) => { next = r })
      await vi.advanceTimersByTimeAsync(0)
      expect(next).toEqual({ refused: SPEAKEASY_UNCHECKED, held: true })
      expect(kept.loads).toBe(1)
      // Asked again later: a read that works lets what was made outside go.
      kept.readGate = null
      await vi.advanceTimersByTimeAsync(30_000)
      expect(await routeWrite(ev(33330), [MAIN])).toEqual({ relays: [MAIN], speakeasy: null })
      expect(await routeWrite(bag, [MAIN])).toEqual({ refused: SPEAKEASY_KEPT })
    } finally {
      vi.useRealTimers()
    }
  })

  it('chain, account and global events never read bindings, so nothing about them waits', async () => {
    enter()
    await routeWrite(composed(33331), [MAIN])
    exitSpeakeasy()
    setBindingStore(kept.store)
    kept.loads = 0
    for (const k of [3333, 0, 3, 10002, 30078, 1059, 33338, 30063]) await routeWrite(ev(k), [MAIN])
    expect(kept.loads).toBe(0)
  })

  it('what the speakeasy took is marked sent, so its record can go once old; old records are pruned once a page', async () => {
    const prunes: number[] = []
    setBindingStore({ ...kept.store, prune: async (_owner, before) => { prunes.push(before) } })
    enter()
    const bag = composed(33331)
    await routeWrite(bag, [MAIN])
    boundSent(bag)
    await Promise.resolve()
    expect(kept.sent.has(`${ME}|${bag.id}`)).toBe(true)
    exitSpeakeasy()
    setBindingStore({ ...kept.store, prune: async (_owner, before) => { prunes.push(before) } })
    await routeWrite(bag, [MAIN])
    await routeWrite(ev(33330), [MAIN])
    expect(prunes).toHaveLength(1)
    expect(Date.now() - prunes[0]).toBeGreaterThanOrEqual(BOUND_KEEP_MS)
    expect(Date.now() - prunes[0]).toBeLessThan(BOUND_KEEP_MS + 60_000)
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('reading', () => {
  it('with no speakeasy active, every relay is asked the filter as given', () => {
    const f = { kinds: [33330, 3333], '#d': ['x'] }
    expect(routeRead([MAIN, OWN], f)).toEqual([{ url: MAIN, filter: f }, { url: OWN, filter: f }])
    expect(routeRead([MAIN, OWN], f)[0].filter).toBe(f)
    expect(routeReadOne(MAIN, f, MAIN)).toEqual([{ url: MAIN, filter: f }])
  })

  it('while active: spatial content only from the speakeasy, chains and account data from main', () => {
    enter()
    expect(routeRead([MAIN, OWN], { kinds: [33330] })).toEqual([{ url: ROOM.url, filter: { kinds: [33330] } }])
    expect(routeRead([MAIN, OWN], { kinds: [3333], authors: ['p'] })).toEqual([{ url: MAIN, filter: { kinds: [3333], authors: ['p'] } }, { url: OWN, filter: { kinds: [3333], authors: ['p'] } }])
    expect(routeRead([MAIN], { kinds: [0, 30078] })).toEqual([{ url: MAIN, filter: { kinds: [0, 30078] } }])
    // A mixed filter is split.
    expect(routeRead([MAIN], { kinds: [3333, 33330], since: 5 })).toEqual([
      { url: MAIN, filter: { kinds: [3333], since: 5 } },
      { url: ROOM.url, filter: { kinds: [33330], since: 5 } },
    ])
  })

  it('flares: from the speakeasy AND from main (decision 3)', () => {
    enter()
    expect(routeRead([MAIN, OWN], { kinds: [13334], since: 1 })).toEqual([
      { url: MAIN, filter: { kinds: [13334], since: 1 } },
      { url: OWN, filter: { kinds: [13334], since: 1 } },
      { url: ROOM.url, filter: { kinds: [13334], since: 1 } },
    ])
  })

  it('several filters: each relay its part', () => {
    enter()
    expect(routeRead([MAIN], [{ kinds: [3333] }, { kinds: [7] }])).toEqual([
      { url: MAIN, filter: [{ kinds: [3333] }] },
      { url: ROOM.url, filter: [{ kinds: [7] }] },
    ])
  })

  it('a filter naming no kind (by id) is asked of main and the speakeasy; of one relay alone, only of it', () => {
    enter()
    const f = { ids: ['a'.repeat(64)] }
    expect(routeRead([MAIN], f)).toEqual([{ url: MAIN, filter: f }, { url: ROOM.url, filter: f }])
    expect(routeReadOne(MAIN, f, MAIN)).toEqual([{ url: MAIN, filter: f }])
  })

  it('one relay alone: the speakeasy stands in for the canonical relay; another relay is not asked spatial content', () => {
    enter()
    expect(routeReadOne(MAIN, { kinds: [33331] }, MAIN)).toEqual([{ url: ROOM.url, filter: { kinds: [33331] } }])
    expect(routeReadOne(OWN, { kinds: [33331] }, MAIN)).toEqual([])
    expect(routeReadOne(OWN, { kinds: [3333] }, MAIN)).toEqual([{ url: OWN, filter: { kinds: [3333] } }])
    expect(routeReadOne(MAIN, { kinds: [13334] }, MAIN)).toEqual([{ url: MAIN, filter: { kinds: [13334] } }, { url: ROOM.url, filter: { kinds: [13334] } }])
  })

  it('after EXIT, as before', () => {
    enter()
    exitSpeakeasy()
    const f = { kinds: [33330] }
    expect(routeRead([MAIN], f)).toEqual([{ url: MAIN, filter: f }])
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('old speakeasy addresses in a relay list', () => {
  it('are kept out of the main relays, inside or out; the list is the same array when there is none', async () => {
    const list = [MAIN, OWN]
    expect(withoutSpeakeasies(list)).toBe(list)
    expect(withoutSpeakeasies([MAIN, ROOM.url, 'wss://relay.onosendai.tech/backroom', OWN])).toEqual([MAIN, OWN])
    expect(isSpeakeasyRelay(MAIN)).toBe(false)
    expect(isSpeakeasyRelay(`${MAIN}/`)).toBe(false)
    expect(isSpeakeasyRelay(ROOM.url)).toBe(true)
    // A publish of anything asked of such a list never reaches the speakeasy in normal cyberspace.
    expect(await routeWrite(ev(33330), [MAIN, ROOM.url])).toEqual({ relays: [MAIN], speakeasy: null })
    expect(await routeWrite(ev(0), [MAIN, OTHER.url])).toEqual({ relays: [MAIN], speakeasy: null })
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('refusal', () => {
  it('the region verdict returns you to normal cyberspace; a refused publish says nothing was published there', () => {
    enter()
    noteSpeakeasyRefusal(ROOM.url, "restricted: your cyberspace position is outside this relay's region", 'publish')
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast).toMatchObject({ label: 'NOTHING PUBLISHED', mark: 'block' })
  })

  it('a refused read returns you quietly, with no toast', () => {
    enter()
    noteSpeakeasyRefusal(ROOM.url, 'restricted: this relay is only for cyberspace identities inside its region; no movement chain found for your pubkey', 'read')
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast).toBeNull()
  })

  it('"try again" is no verdict, and another relay saying it changes nothing', () => {
    enter()
    noteSpeakeasyRefusal(ROOM.url, 'restricted: relay busy verifying chains, try again', 'publish')
    expect(activeSpeakeasy()).not.toBeNull()
    noteSpeakeasyRefusal(MAIN, "restricted: your cyberspace position is outside this relay's region", 'publish')
    expect(activeSpeakeasy()).not.toBeNull()
    expect(refusesYou('blocked: no')).toBe(false)
    expect(refusesYou(SPEAKEASY_KEPT)).toBe(false)
  })
})

describe('a speakeasy that turns you away or is gone', () => {
  it('the relay turning the AUTH down returns you quietly', () => {
    enter()
    noteSpeakeasyAuthRefused(MAIN)
    expect(activeSpeakeasy()).not.toBeNull()
    noteSpeakeasyAuthRefused(ROOM.url)
    expect(activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast).toBeNull()
  })

  it('a signer still answering is no refusal: you stay inside, and what waits stays unsent and bound', async () => {
    enter()
    const bag = composed(33330)
    for (const why of ['auth-required: the signer has not answered', 'auth-required: this relay only serves readers it can place; authenticate first', 'auth failed: the signer did not answer']) {
      noteSpeakeasyRefusal(ROOM.url, why, 'publish')
      noteSpeakeasyRefusal(ROOM.url, why, 'read')
      expect(refusesYou(why)).toBe(false)
    }
    expect(activeSpeakeasy()).not.toBeNull()
    expect(boundTo(bag.id)).toBe(ROOM.url)
    expect(await routeWrite(bag, [MAIN])).toMatchObject({ relays: [ROOM.url] })
  })

  it('one kind it does not take ("blocked:") is no verdict on you', () => {
    enter()
    noteSpeakeasyRefusal(ROOM.url, 'blocked: kind 1984 is not accepted here', 'publish')
    expect(activeSpeakeasy()).not.toBeNull()
  })

  it('unreachable while discovery still lists it: stays; once discovery no longer lists it (deleted, expired): returns you', () => {
    enter()
    noteSpeakeasyUnreachable(ROOM.url)
    expect(activeSpeakeasy()).not.toBeNull()
    setSpeakeasyHere(INSIDE, [OTHER])
    expect(activeSpeakeasy()).not.toBeNull()
    noteSpeakeasyUnreachable(ROOM.url)
    expect(activeSpeakeasy()).toBeNull()
  })
})

describe('switching', () => {
  it('tells each change of source once: enter, switch, EXIT', () => {
    const heard: Array<string | null> = []
    const stop = onSpeakeasySwitch((a) => heard.push(a?.relay ?? null))
    enter()
    enter(ROOM)
    enter(OTHER)
    exitSpeakeasy()
    exitSpeakeasy()
    stop()
    expect(heard).toEqual([ROOM.url, OTHER.url, null])
  })
})

// ---------------------------------------------------------------------------------------------------------------

describe('a failed publish in plain words', () => {
  const room = { region: REGION, name: null, relay: ROOM.url, label: 'C/abc' } as never
  it('the speakeasy\'s own reasons stand alone; a relay\'s answer there is said as what happened', () => {
    expect(speakeasyWords(SPEAKEASY_KEPT, null)).toBe(SPEAKEASY_KEPT)
    expect(speakeasyWords(SPEAKEASY_HELD, room)).toBe(SPEAKEASY_HELD)
    expect(speakeasyWords(SPEAKEASY_UNCHECKED, null)).toBe(SPEAKEASY_UNCHECKED)
    expect(speakeasyWords("restricted: your cyberspace position is outside this relay's region", room)).toBe('The speakeasy refused it.')
    expect(speakeasyWords('blocked: kind not accepted here', room)).toBe('The speakeasy refused it.')
    // The signer: still asking, or said no.
    expect(speakeasyWords(AUTH_STALLED, room)).toBe('Your signer did not answer, so it was not sent.')
    expect(speakeasyWords(AUTH_SIGNER_REFUSED, room)).toBe('Your signer refused it, so it was not sent.')
    expect(speakeasyWords('auth-required: the user rejected the request', room)).toBe('Your signer refused it, so it was not sent.')
    expect(speakeasyWords('auth-required: this relay only serves readers it can place; authenticate first', room)).toBe('Not signed in to the speakeasy, so it was not sent.')
    // No verdict: busy, never reached.
    expect(speakeasyWords('restricted: could not look up your chain, try again', room)).toBe('The speakeasy was busy, so it was not sent.')
    expect(speakeasyWords('connection failure: wss://relay.onosendai.tech/C/abc', room)).toBe('The speakeasy did not answer, so it was not sent.')
    // Sent, and no answer: whether it took it is not known, so not said either way.
    expect(speakeasyWords('publish timed out', room)).toBe('The speakeasy did not answer.')
    expect(speakeasyWords('relay hung, left alone for now', room)).toBe('The speakeasy did not answer.')
    // Its own error, a rate limit: not sent, said plainly.
    expect(speakeasyWords('error: could not save', room)).toBe('Not sent.')
    expect(speakeasyWords('rate-limited: slow down', room)).toBe('Not sent.')
  })

  it('normal cyberspace: a relay\'s words as ever', () => {
    expect(speakeasyWords('blocked: no', null)).toBeNull()
    expect(failWords('Not sent', 'blocked: no', null)).toBe('Not sent: blocked: no')
    expect(failWords('Not sent', SPEAKEASY_KEPT, null)).toBe(SPEAKEASY_KEPT)
  })
})
