/**
 * speakeasyRelay.test.ts - SPEAKEASY MODE, step 2, through lib/relay.ts
 * itself, over a fake relay pair in this process: the main relay
 * (wss://relay.onosendai.tech) and a speakeasy on its host
 * (wss://relay.onosendai.tech/C/abc). Each records which EVENT reached it and
 * answers OK false; no EVENT and no socket leaves the process (a socket to
 * any other host fails the test).
 *
 * - Normal cyberspace: everything goes and is read where it was before.
 * - Inside: spatial events only to the speakeasy, 3333 and account data only
 *   to main; reads of spatial content only of the speakeasy, flares of both.
 * - Refused by the speakeasy: back to normal cyberspace, the toast, and
 *   nothing ever sent to main, a retry included.
 * - Composed inside and sent after EXIT: sent nowhere.
 * - Switch and EXIT: live feeds close and ask the new source again, whole.
 * - An old speakeasy address in the relay list is never written or read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.unmock('../relay')

const net = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  const HOSTS = new Set(['relay.onosendai.tech', 'cyberspace.nostr1.com'])
  const state = {
    /** Every EVENT a relay received: where, its kind and id. */
    events: [] as Array<{ url: string; kind: number; id: string }>,
    /** Every REQ: where, its id and filters. */
    reqs: [] as Array<{ url: string; id: string; filters: Array<Record<string, unknown>> }>,
    /** Every CLOSE: where and which. */
    closes: [] as Array<{ url: string; id: string }>,
    /** How the speakeasy answers an EVENT (OK false) and a REQ ('' : EOSE). */
    speakWrite: 'blocked: this test relay keeps nothing',
    /** How the main relay answers an EVENT (OK false). */
    mainWrite: 'blocked: this test relay keeps nothing',
    speakRead: '',
    /** How the speakeasy answers an AUTH ('' : OK true). */
    speakAuth: '',
  }
  const isSpeak = (url: string): boolean => new URL(url).pathname.replace(/\/+$/, '') !== ''
  let challenges = 0
  class FakeSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readyState = 0
    url: string
    onopen?: (() => void) | null
    onclose?: ((e: { code: number; reason: string }) => void) | null
    onmessage?: ((e: { data: string }) => void) | null
    onerror?: ((e: unknown) => void) | null
    constructor(url: string | URL) {
      this.url = String(url)
      // Abort anything that is not the fake pair: no socket leaves the process.
      if (!HOSTS.has(new URL(this.url).host)) throw new Error(`speakeasyRelay.test: no relay at ${this.url}`)
      setTimeout(() => {
        this.readyState = 1
        this.onopen?.()
        this.deliver(['AUTH', `challenge-${++challenges}`])
      }, 0)
    }
    deliver(frame: unknown[]): void {
      setTimeout(() => { if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(frame) }) }, 0)
    }
    send(raw: string): void {
      const msg = JSON.parse(raw) as unknown[]
      const url = this.url
      if (msg[0] === 'EVENT') {
        const ev = msg[1] as { id: string; kind: number }
        state.events.push({ url, kind: ev.kind, id: ev.id })
        this.deliver(['OK', ev.id, false, isSpeak(url) ? state.speakWrite : state.mainWrite])
      } else if (msg[0] === 'AUTH') {
        const no = isSpeak(url) ? state.speakAuth : ''
        this.deliver(['OK', (msg[1] as { id: string }).id, !no, no])
      } else if (msg[0] === 'REQ') {
        const id = msg[1] as string
        state.reqs.push({ url, id, filters: msg.slice(2) as Array<Record<string, unknown>> })
        if (isSpeak(url) && state.speakRead) this.deliver(['CLOSED', id, state.speakRead])
        else this.deliver(['EOSE', id])
      } else if (msg[0] === 'CLOSE') {
        state.closes.push({ url, id: msg[1] as string })
      }
    }
    close(): void {
      this.readyState = 3
      setTimeout(() => this.onclose?.({ code: 1000, reason: '' }), 0)
    }
  }
  return { state, FakeSocket }
})

vi.mock('../workers', async (o) => ({ ...(await o<typeof import('../workers')>()), postProof: vi.fn(), cancelProof: vi.fn() }))
vi.mock('../chains', async (o) => ({ ...(await o<typeof import('../chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []) }))

import { nip19 } from 'nostr-tools'
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../events'
import type { Speakeasy } from '../speakeasy'

const MAIN = 'wss://relay.onosendai.tech/'
const ROOM: Speakeasy = { region: 'abc', name: null, url: 'wss://relay.onosendai.tech/C/abc', created_at: 1 }
const INSIDE = 'abc' + '0'.repeat(61)
const OUTSIDE_VERDICT = "restricted: your cyberspace position is outside this relay's region"

const wait = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** Wait for `ok`, up to 3 s. */
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 300 && !ok(); i++) await wait(10)
}

async function page() {
  vi.resetModules()
  ;(globalThis as { WebSocket?: unknown }).WebSocket = net.FakeSocket
  net.state.events.length = 0
  net.state.reqs.length = 0
  net.state.closes.length = 0
  net.state.speakWrite = 'blocked: this test relay keeps nothing'
  net.state.mainWrite = 'blocked: this test relay keeps nothing'
  net.state.speakRead = ''
  net.state.speakAuth = ''
  localStorage.clear()
  const route = await import('../speakeasyRoute')
  // The device's storage for bindings (IndexedDB in the app), in memory.
  const kept = new Map<string, string>()
  /** Reads of the device's bindings: how many, and a gate they wait on (null: none). */
  const reads = { n: 0, gate: null as Promise<void> | null }
  route.setBindingStore({
    get: async (owner, id) => { reads.n++; if (reads.gate) await reads.gate; return kept.get(`${owner}|${id}`) ?? null },
    put: async (owner, id, relay) => { kept.set(`${owner}|${id}`, relay) },
  })
  const { useCyberspace } = await import('../../store/useCyberspace')
  const relay = await import('../relay')
  const mode = await import('../../store/speakeasyMode')
  const { useToast } = await import('../../store/useToast')
  const { useRelays } = await import('../../store/useRelays')
  const sk = generateSecretKey()
  await useCyberspace.getState().useNsec(nip19.nsecEncode(sk))
  const made = (kind: number, tags: string[][] = []): NostrEvent => finalizeEvent({ kind, created_at: Math.floor(Date.now() / 1000), tags, content: 'x' }, sk) as unknown as NostrEvent
  // Signed now, bound as the store's signEvent binds it: to the speakeasy active as signing began.
  const make = (kind: number, tags: string[][] = []): NostrEvent => route.bindComposed(made(kind, tags), route.composedIn())
  const enter = (): void => { mode.setSpeakeasyHere(INSIDE, [ROOM]); expect(mode.enterSpeakeasy(ROOM)).toBe(true) }
  const eventsAt = (url: string): number[] => net.state.events.filter((e) => e.url === url).map((e) => e.kind)
  const reqsAt = (url: string): Array<Record<string, unknown>> => net.state.reqs.filter((r) => r.url === url).flatMap((r) => r.filters)
  return { useCyberspace, relay, mode, useToast, useRelays, make, made, enter, eventsAt, reqsAt, reads }
}

let current: Awaited<ReturnType<typeof page>> | null = null
// A fresh page imports the whole store: under a loaded machine its first, cold import can take longer than 10 s.
beforeEach(async () => { current = await page() }, 30_000)
afterEach(() => { try { current?.relay.dropRelays([MAIN, ROOM.url, 'wss://cyberspace.nostr1.com/']) } catch { /* none open */ } })

describe('publishing', () => {
  it('normal cyberspace: every class goes to the main relays, none to the speakeasy', async () => {
    const { relay, make, eventsAt } = current!
    for (const k of [33330, 0, 13334, 7]) await relay.publishMany(relay.relaySet(), make(k))
    await relay.publish(make(3333))
    await wait()
    expect(eventsAt(MAIN)).toEqual([33330, 0, 13334, 7, 3333])
    expect(eventsAt(ROOM.url)).toEqual([])
  })

  it('inside: spatial content and flares only to the speakeasy; 3333 and account data only to main', async () => {
    const { relay, make, enter, eventsAt } = current!
    enter()
    for (const k of [33330, 33331, 23330, 7, 1111, 13334]) await relay.publishMany(relay.relaySet(), make(k))
    for (const k of [0, 3, 10000, 30078]) await relay.publishMany(relay.relaySet(), make(k))
    await relay.publish(make(3333))
    // A layer sent to the canonical relay by name (store/terrainShareLive.ts) goes to the speakeasy all the same.
    await relay.publishOnceTo(relay.CYBERSPACE_RELAY, make(33339))
    await wait()
    expect(eventsAt(ROOM.url)).toEqual([33330, 33331, 23330, 7, 1111, 13334, 33339])
    expect(eventsAt(MAIN)).toEqual([0, 3, 10000, 30078, 3333])
  })

  it('refused by the speakeasy: back to normal cyberspace, the toast, and nothing sent to main, a retry included', async () => {
    const { relay, make, enter, eventsAt, mode, useToast } = current!
    net.state.speakWrite = OUTSIDE_VERDICT
    enter()
    const bag = make(33330)
    const first = await relay.publishMany(relay.relaySet(), bag)
    expect(first.ok).toBe(false)
    expect(mode.activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast?.label).toBe('NOTHING PUBLISHED')
    // The queue sends it again, now in normal cyberspace: refused, sent nowhere.
    const again = await relay.publishMany(relay.relaySet(), bag)
    expect(again).toMatchObject({ ok: false, refused: true })
    await relay.publishOnceTo(relay.CYBERSPACE_RELAY, bag)
    await wait()
    expect(eventsAt(ROOM.url)).toEqual([33330])
    expect(eventsAt(MAIN)).toEqual([])
  })

  it('the ack window: a hop out of the region not yet on the relays sends nothing inside, and nothing to main', async () => {
    const { relay, enter, mode, eventsAt, useCyberspace } = current!
    enter()
    // This device's head (unsent moves included) is outside; the published place is still inside.
    const { setSpeakeasyHeadSource } = await import('../speakeasyRoute')
    setSpeakeasyHeadSource(() => 'f'.repeat(64))
    const bag = await useCyberspace.getState().signEvent({ kind: 33330, created_at: Math.floor(Date.now() / 1000), tags: [['d', 'z']], content: '' })
    expect(await relay.publishMany(relay.relaySet(), bag)).toMatchObject({ ok: false, refused: true })
    expect(mode.activeSpeakeasy()).toBeNull()
    expect(await relay.publishMany(relay.relaySet(), bag)).toMatchObject({ ok: false, refused: true })
    await wait()
    expect(eventsAt(ROOM.url)).toEqual([])
    expect(eventsAt(MAIN)).toEqual([])
  })

  it('composed inside, sent after EXIT: sent nowhere (fail closed)', async () => {
    const { relay, useCyberspace, enter, mode, eventsAt } = current!
    enter()
    const signing = useCyberspace.getState().signEvent({ kind: 33330, created_at: Math.floor(Date.now() / 1000), tags: [['d', 'x']], content: '' })
    mode.exitSpeakeasy()
    const bag = await signing
    expect(await relay.publishMany(relay.relaySet(), bag)).toMatchObject({ ok: false, refused: true })
    // Signed in normal cyberspace, it goes to main as before.
    const outside = await useCyberspace.getState().signEvent({ kind: 33330, created_at: Math.floor(Date.now() / 1000), tags: [['d', 'y']], content: '' })
    await relay.publishMany(relay.relaySet(), outside)
    await wait()
    expect(eventsAt(MAIN)).toEqual([33330])
    expect(net.state.events.filter((e) => e.id === bag.id)).toEqual([])
  })

  it('a send is routed once: the retry over a fresh socket goes where the first went, without asking again', async () => {
    const { relay, make, made, enter, mode, eventsAt, reads } = current!
    // An identity that bound something: its spatial sends read the device's bindings.
    enter()
    await relay.publishMany(relay.relaySet(), make(33331))
    mode.exitSpeakeasy()
    net.state.mainWrite = 'the socket hiccuped'
    reads.n = 0
    await relay.publishMany(relay.relaySet(), made(33330))
    await wait()
    // Sent twice (the first try and the retry), read once.
    expect(eventsAt(MAIN)).toEqual([33330, 33330])
    expect(reads.n).toBe(1)
  })

  it('3333 never waits on the bindings: sent while their read hangs', async () => {
    const { relay, make, made, enter, mode, eventsAt, reads } = current!
    enter()
    await relay.publishMany(relay.relaySet(), make(33331))
    mode.exitSpeakeasy()
    reads.gate = new Promise<void>(() => { /* never */ })
    reads.n = 0
    const started = Date.now()
    await relay.publish(made(3333))
    await relay.publishMany(relay.relaySet(), made(0))
    expect(Date.now() - started).toBeLessThan(2_000)
    await wait()
    expect(eventsAt(MAIN)).toEqual([3333, 0])
    expect(reads.n).toBe(0)
  })

  it('made outside and put out again inside (a copy, a retry): sent nowhere while inside, no refusal, no toast; to main after EXIT', async () => {
    const { relay, made, enter, mode, eventsAt, useToast } = current!
    const copy = made(33331)
    enter()
    const r = await relay.publishMany(relay.relaySet(), copy)
    expect(r.ok).toBe(false)
    expect('refused' in r && r.refused).toBeFalsy()
    expect(mode.activeSpeakeasy()).not.toBeNull()
    expect(useToast.getState().toast).toBeNull()
    await wait()
    expect(net.state.events).toEqual([])
    mode.exitSpeakeasy()
    await relay.publishMany(relay.relaySet(), copy)
    await wait()
    expect(eventsAt(MAIN)).toEqual([33331])
    expect(eventsAt(ROOM.url)).toEqual([])
  })

  it('the speakeasy turning the AUTH itself down: back to normal cyberspace, quietly, nothing sent to main', async () => {
    const { relay, make, enter, mode, eventsAt } = current!
    net.state.speakAuth = 'restricted: no movement chain found for your pubkey'
    enter()
    const bag = make(33330)
    await relay.publishMany(relay.relaySet(), bag)
    await until(() => mode.activeSpeakeasy() === null)
    expect(mode.activeSpeakeasy()).toBeNull()
    await relay.publishMany(relay.relaySet(), bag)
    await wait()
    expect(eventsAt(MAIN)).toEqual([])
  })

  it('an old speakeasy address in the relay list is never written to, in normal cyberspace', async () => {
    const { relay, useRelays, make, eventsAt } = current!
    useRelays.setState({ relays: ['wss://relay.onosendai.tech', ROOM.url] })
    expect(relay.relaySet()).toEqual(['wss://relay.onosendai.tech'])
    await relay.publishMany(useRelays.getState().relays, make(33330))
    await wait()
    expect(eventsAt(MAIN)).toEqual([33330])
    expect(eventsAt(ROOM.url)).toEqual([])
  })
})

describe('reading', () => {
  it('normal cyberspace: as before, never the speakeasy', async () => {
    const { relay, reqsAt } = current!
    await relay.query({ kinds: [33330] })
    await relay.query({ kinds: [13334] })
    expect(reqsAt(MAIN)).toEqual([{ kinds: [33330] }, { kinds: [13334] }])
    expect(reqsAt(ROOM.url)).toEqual([])
  })

  it('inside: spatial content only from the speakeasy, chains from main, flares from both', async () => {
    const { relay, enter, reqsAt } = current!
    enter()
    await relay.query({ kinds: [33330] })
    await relay.query({ kinds: [3333], authors: ['a'.repeat(64)] })
    await relay.query({ kinds: [13334], since: 1 })
    await relay.queryAny([relay.CYBERSPACE_RELAY], { kinds: [1111] })
    expect(reqsAt(ROOM.url)).toEqual([{ kinds: [33330] }, { kinds: [13334], since: 1 }, { kinds: [1111] }])
    expect(reqsAt(MAIN)).toEqual([{ kinds: [3333], authors: ['a'.repeat(64)] }, { kinds: [13334], since: 1 }])
  })

  it('one relay at a time (the Shard Feed, a catch-up): the speakeasy stands in for the canonical relay for spatial content', async () => {
    const { relay, enter, reqsAt } = current!
    enter()
    let eosed = false
    const sub = relay.subscribeOne(relay.CYBERSPACE_RELAY, { kinds: [33331], limit: 5 }, { onevent: () => {}, oneose: () => { eosed = true }, onclose: () => {} })
    await until(() => eosed)
    sub.close()
    await relay.askRelay(relay.CYBERSPACE_RELAY, { kinds: [0], authors: ['b'.repeat(64)] }, () => {})
    expect(reqsAt(ROOM.url)).toEqual([{ kinds: [33331], limit: 5 }])
    expect(reqsAt(MAIN)).toEqual([{ kinds: [0], authors: ['b'.repeat(64)] }])
  })

  it('refused by the speakeasy on a read: back to normal cyberspace quietly, no toast', async () => {
    const { relay, enter, mode, useToast } = current!
    net.state.speakRead = OUTSIDE_VERDICT
    enter()
    await relay.query({ kinds: [33330] })
    expect(mode.activeSpeakeasy()).toBeNull()
    expect(useToast.getState().toast).toBeNull()
  })
})

describe('a speakeasy read that did not answer', () => {
  it('counts as trouble, as the canonical relay\'s does: "try again" is never filed as nothing there, and you stay inside', async () => {
    const { relay, enter, mode } = current!
    net.state.speakRead = 'restricted: relay busy verifying chains, try again'
    enter()
    const r = await relay.queryChecked({ kinds: [33330] })
    expect(r.trouble).toBe('unreachable')
    expect(mode.activeSpeakeasy()).not.toBeNull()
  })

  it('normal cyberspace: the trouble is the canonical relay\'s alone, as before', async () => {
    const { relay } = current!
    expect(relay.troubleOf([{ url: 'wss://relay.onosendai.tech/C/abc', outcome: 'refused', reason: 'restricted: x', events: [] }])).toBeNull()
  })
})

describe('switching and EXIT', () => {
  it('a live feed asked of main and the speakeasy at once still hears the speakeasy close it (a refusal): back to normal cyberspace', async () => {
    const { relay, enter, mode, reqsAt } = current!
    net.state.speakRead = OUTSIDE_VERDICT
    enter()
    const stop = relay.subscribe({ kinds: [3333, 33330], since: 100 }, () => {})
    await until(() => mode.activeSpeakeasy() === null)
    expect(mode.activeSpeakeasy()).toBeNull()
    expect(reqsAt(MAIN).some((f) => JSON.stringify(f.kinds) === '[3333]')).toBe(true)
    stop()
  })

  it('a live feed closes and asks the new source again, whole; EXIT brings it back to main', async () => {
    const { relay, enter, mode, reqsAt } = current!
    const stop = relay.subscribe({ kinds: [33330], since: 100 }, () => {})
    await until(() => reqsAt(MAIN).length > 0)
    expect(reqsAt(MAIN)).toEqual([{ kinds: [33330], since: 100 }])
    enter()
    await until(() => reqsAt(ROOM.url).length > 0)
    // Closed on main, asked of the speakeasy, from the same `since`.
    expect(net.state.closes.some((c) => c.url === MAIN)).toBe(true)
    expect(reqsAt(ROOM.url)).toEqual([{ kinds: [33330], since: 100 }])
    mode.exitSpeakeasy()
    await until(() => reqsAt(MAIN).length > 1)
    expect(net.state.closes.some((c) => c.url === ROOM.url)).toBe(true)
    expect(reqsAt(MAIN)).toEqual([{ kinds: [33330], since: 100 }, { kinds: [33330], since: 100 }])
    stop()
  })
})
