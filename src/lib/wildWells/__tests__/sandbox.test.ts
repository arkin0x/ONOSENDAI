/**
 * sandbox.test.ts - the wild wells switch and its sandbox (lib/wildWells/switch.ts): on only on a preview host, and
 * once on in an origin, nothing from that origin is sent, in that session or any later one, until its site data is
 * cleared (coordinator's ruling, 2026-12-26). Every place a send leaves the device is watched from beneath: the shared
 * pool's publish, the cairns' own relay connections and the Blossom upload. No socket is opened and nothing is sent:
 * the spies stand where the bytes would go.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AbstractSimplePool } from 'nostr-tools/abstract-pool'
import { AbstractRelay } from 'nostr-tools/abstract-relay'
import type { NostrEvent } from '../../events'
import { SANDBOX_COOKIE, SANDBOX_KEY, readWildSwitch, setWildSandboxForTest, setWildWellsSwitchForTest, wildSandbox, wildWellsOn } from '../switch'

/** A page at `host` with `search`, its own storage and cookies (kept across "reloads" until cleared). */
function page(host: string, search: string, store: Map<string, string>, jar: Set<string>): void {
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { hostname: host, search })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
    removeItem: (k: string) => { store.delete(k) },
  })
  vi.stubGlobal('document', {
    get cookie() { return [...jar].join('; ') },
    set cookie(v: string) { const [pair] = v.split(';'); const [name] = pair.split('='); for (const c of [...jar]) if (c.startsWith(`${name}=`)) jar.delete(c); jar.add(pair.trim()) },
  })
  readWildSwitch()
}

const event = (kind: number): NostrEvent => ({ id: 'a'.repeat(64), pubkey: 'b'.repeat(64), created_at: 1_800_000_000, kind, tags: [], content: '', sig: 'c'.repeat(128) })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  setWildWellsSwitchForTest(null)
  setWildSandboxForTest(null)
  readWildSwitch()
})

describe('the switch is on only on a preview host', () => {
  it('on localhost, ?wildwells=1 turns it on and makes the origin a sandbox', () => {
    page('localhost', '?wildwells=1', new Map(), new Set())
    expect(wildWellsOn()).toBe(true)
    expect(wildSandbox()).toBe(true)
  })

  it('on the production host, ?wildwells=1 and a stored 1 and a sandbox mark all give nothing, and nothing is written', () => {
    for (const host of ['www.onosendai.tech', 'onosendai.tech']) {
      const store = new Map([['onosendai:wild-wells', '1'], [SANDBOX_KEY, '1']])
      const jar = new Set([`${SANDBOX_COOKIE}=1`])
      page(host, '?wildwells=1', store, jar)
      expect(wildWellsOn()).toBe(false)
      expect(wildSandbox()).toBe(false)
      const fresh = new Map<string, string>()
      const freshJar = new Set<string>()
      page(host, '?wildwells=1', fresh, freshJar)
      expect(fresh.size).toBe(0)
      expect(freshJar.size).toBe(0)
    }
  })

  it('wherever previewHost says no (a production deployment on a vercel.app address), a stored 1 gives nothing', () => {
    const store = new Map([['onosendai:wild-wells', '1']])
    // No VITE_VERCEL_ENV in tests: a vercel.app address is not a preview here, as a production deployment's is not.
    vi.stubEnv('DEV', false)
    page('onosendai-v2.vercel.app', '?wildwells=1', store, new Set())
    expect(wildWellsOn()).toBe(false)
    expect(wildSandbox()).toBe(false)
    vi.unstubAllEnvs()
  })
})

describe('once on in an origin, the sandbox stays', () => {
  it('a later session without the switch, and one that asks it off, still sends nothing', () => {
    const store = new Map<string, string>()
    const jar = new Set<string>()
    page('localhost', '?wildwells=1', store, jar)
    page('localhost', '', store, jar)
    expect(wildWellsOn()).toBe(true)
    expect(wildSandbox()).toBe(true)
    page('localhost', '?wildwells=0', store, jar)
    expect(wildWellsOn()).toBe(false)
    expect(wildSandbox()).toBe(true)
  })

  it('losing the stored mark alone, or the cookie alone, keeps it, and each is put back', () => {
    const store = new Map<string, string>()
    const jar = new Set<string>()
    page('localhost', '?wildwells=1', store, jar)
    page('localhost', '?wildwells=0', store, jar)
    store.delete(SANDBOX_KEY)
    page('localhost', '', store, jar)
    expect(wildSandbox()).toBe(true)
    expect(store.get(SANDBOX_KEY)).toBe('1')
    jar.clear()
    page('localhost', '', store, jar)
    expect(wildSandbox()).toBe(true)
    expect(jar.has(`${SANDBOX_COOKIE}=1`)).toBe(true)
  })

  it('clearing the site data (both) ends it; an origin never switched on was never a sandbox', () => {
    const store = new Map<string, string>()
    const jar = new Set<string>()
    page('localhost', '?wildwells=1', store, jar)
    store.clear(); jar.clear()
    page('localhost', '', store, jar)
    expect(wildSandbox()).toBe(false)
    page('127.0.0.1', '', new Map(), new Set())
    expect(wildSandbox()).toBe(false)
  })
})

describe('in a sandbox nothing leaves, by any path', () => {
  let poolSends: ReturnType<typeof vi.spyOn>
  let relaySends: ReturnType<typeof vi.spyOn>
  let relayOpens: ReturnType<typeof vi.spyOn>
  // The real module, not the tests' offline stand-in (src/test/offlineRelay.ts), loaded once and outside any one test's
  // time: on a busy machine the import alone takes seconds.
  let relay: typeof import('../../relay')
  beforeAll(async () => { relay = await vi.importActual<typeof import('../../relay')>('../../relay') }, 60_000)
  beforeEach(() => {
    setWildSandboxForTest(true)
    poolSends = vi.spyOn(AbstractSimplePool.prototype, 'publish')
    relaySends = vi.spyOn(AbstractRelay.prototype, 'publish')
    relayOpens = vi.spyOn(AbstractRelay.prototype, 'connect')
  })

  it('every send of lib/relay (the shared pool and the TV ping), for every kind this client signs', async () => {
    // The canonical relay reads as open with no AUTH pending, so the TV ping's own checks would let it through: only the
    // sandbox stops it. And were anything to reach the pool, it is answered here, never by a socket.
    relay.getPool()
    vi.spyOn(AbstractSimplePool.prototype, 'listConnectionStatus').mockReturnValue({ get: () => true } as unknown as Map<string, boolean>)
    poolSends.mockImplementation(() => [Promise.resolve('')])
    const kinds = [0, 1, 3, 5, 7, 14, 1059, 1111, 1738, 3333, 10000, 10002, 11333, 13334, 23330, 23334, 30078, 33330, 33331, 33335, 33339, 33343]
    for (const k of kinds) {
      const ev = event(k)
      expect((await relay.publish(ev)).ok).toBe(false)
      const first = await relay.publish(ev, { first: true })
      expect(first.ok).toBe(false)
      await first.all
      expect((await relay.publishMany(['wss://relay.example'], ev)).ok).toBe(false)
      expect((await relay.publishOnceTo('wss://relay.example', ev)).ok).toBe(false)
      expect((await relay.publishFirst(ev)).ok).toBe(false)
      expect(await relay.publishLight(ev)).toBe(false)
    }
    expect(poolSends).not.toHaveBeenCalled()
  })

  it('a cairn, on its own relay connections, opens none and sends nothing', async () => {
    const { anonPublish } = await import('../../anonRelay')
    const sent = await anonPublish(['wss://relay.example', 'wss://other.example'], event(1738), 1000)
    expect(sent.every((s) => !s.ok)).toBe(true)
    expect(relayOpens).not.toHaveBeenCalled()
    expect(relaySends).not.toHaveBeenCalled()
  })

  it('a Blossom upload signs nothing and asks no server', async () => {
    const { uploadBlob } = await import('../../blossom')
    const fetched = vi.fn()
    const signed = vi.fn()
    await expect(uploadBlob('https://blossom.example', new Blob([new Uint8Array([1, 2, 3])]), signed, fetched)).rejects.toThrow()
    expect(signed).not.toHaveBeenCalled()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('the chain publisher never sends, whatever else says go: every movement action waits, as LOCAL', async () => {
    const { maySend } = await import('../../release')
    expect(maySend({ live: true, held: false, chainConflict: null }, true)).toBe(false)
    setWildSandboxForTest(false)
    expect(maySend({ live: true, held: false, chainConflict: null }, true)).toBe(true)
  })

  it('HOSAKA starts, orders and deposits nothing (no money spent on what is never published); its prices still come', async () => {
    const { createHosaka } = await import('../../hosaka')
    const asked: string[] = []
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      asked.push(`${init?.method ?? 'GET'} ${String(url).replace('http://h', '')}`)
      return new Response(JSON.stringify({ cost_msats: 1000 }), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    const sign = vi.fn()
    const c = createHosaka({ apiUrl: 'http://h', sign, fetch: fetch as unknown as typeof globalThis.fetch, lostAnswerDelaysMs: [] })
    const at = { x: 1n, y: 2n, z: 3n, plane: 0 as const }
    const paid: Array<() => Promise<unknown>> = [
      () => c.submitHop(at, at, 'e'.repeat(64)),
      () => c.submitSidestep(at, at, 'e'.repeat(64)),
      () => c.submitRide('e'.repeat(64), 12, 13),
      () => c.startJob('job-1'),
      () => c.deposit(1000),
      () => c.claimDeposit('dep-1'),
    ]
    for (const p of paid) await expect(p()).rejects.toThrow()
    expect(asked).toEqual([])
    expect(sign).not.toHaveBeenCalled()
    await c.quote('hop', at, at)
    await c.rideQuote(12, 13)
    expect(asked).toEqual(['POST /api/v1/quote', 'POST /api/v1/ride/quote'])
  })
})
