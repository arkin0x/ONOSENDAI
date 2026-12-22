/**
 * firstLookStand.test.ts: where you stand (useCyberspace chainStand) on a
 * device with no saved chain, through this page's own first look at the relays
 * (selfSync.ts startSelfSync): the real check, the real pool, on a fake clock
 * over fake sockets.
 *
 * What would go wrong silently: a relay that fails or hangs leaving you at
 * your spawn, so the chest your chain ends beside says it is too far away
 * (review of #1374).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// relay.ts itself, not the tests' offline relay (src/test/noNetwork.ts).
vi.unmock('../relay')

const net = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) },
    clear: () => { m.clear() },
  }
  const state = { mode: 'answers' as 'answers' | 'fails' | 'hangs' | 'silent', hold: [] as { kind: number; pubkey: string; id: string }[] }
  class FakeSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readyState = 0
    onopen?: (() => void) | null
    onerror?: ((e: unknown) => void) | null
    onclose?: ((e: { code: number; reason: string }) => void) | null
    onmessage?: ((e: { data: string }) => void) | null
    constructor(readonly url: string | URL) {
      if (state.mode === 'hangs') return
      const fails = state.mode === 'fails'
      setTimeout(() => {
        if (fails) { this.readyState = 3; this.onerror?.({}); this.onclose?.({ code: 1006, reason: '' }); return }
        this.readyState = 1
        this.onopen?.()
      }, 0)
    }
    send(raw: string): void {
      const [verb, id, ...filters] = JSON.parse(raw) as [string, string, ...{ kinds?: number[]; authors?: string[]; ids?: string[] }[]]
      if (state.mode !== 'answers' || verb !== 'REQ') return
      setTimeout(() => {
        for (const f of filters) for (const e of state.hold) {
          if ((f.kinds && !f.kinds.includes(e.kind)) || (f.authors && !f.authors.includes(e.pubkey)) || (f.ids && !f.ids.includes(e.id))) continue
          this.onmessage?.({ data: JSON.stringify(['EVENT', id, e]) })
        }
        this.onmessage?.({ data: JSON.stringify(['EOSE', id]) })
      }, 0)
    }
    close(): void { if (this.readyState !== 3) { this.readyState = 3; this.onclose?.({ code: 1000, reason: '' }) } }
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket
  return state
})

import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { hopTemplate, spawnTemplate, type NostrEvent } from '../events'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const spawn = { at: { x: home.x, y: home.y, z: home.z }, plane: home.plane }
/** Where the chain ends: another h12 than the spawn's, a chest beside it. */
const end = { at: { ...spawn.at, x: home.x ^ (1n << 13n) }, plane: home.plane }
const chest = end
const first = finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent
const chain = [first, finalizeEvent(hopTemplate({ createdAt: 1_001, genesisId: first.id, previousId: first.id, prevCoordHex: pk, to: end.at, plane: end.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00' }), sk) as NostrEvent]

/** A page opened by this identity on a device that never held its chain. */
async function openPage() {
  vi.resetModules()
  localStorage.clear()
  const nsec = nip19.nsecEncode(sk)
  localStorage.setItem('onosendai:nsec', nsec)
  localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec }))
  const { useCyberspace, chainStand } = await import('../../store/useCyberspace')
  const { reach } = await import('../../store/onSite')
  const { startSelfSync, recheckNow, selfSyncBusy } = await import('../selfSync')
  expect(useCyberspace.getState().identity.pubkey).toBe(pk)
  expect(useCyberspace.getState().events).toEqual([])
  return { S: useCyberspace.getState, chainStand, toChest: () => reach('0'.repeat(64), chest), startSelfSync, recheckNow, selfSyncBusy }
}

/** The clock run on, a quarter second at a time, until `done`, or two minutes. */
async function runUntil(done: () => boolean): Promise<void> {
  for (let i = 0; i < 480 && !done(); i++) await vi.advanceTimersByTimeAsync(250)
  expect(done()).toBe(true)
}

vi.setConfig({ testTimeout: 30_000 })
beforeEach(() => { vi.useFakeTimers(); net.hold = []; net.mode = 'answers' })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

describe('a device with no saved chain', () => {
  it.each(['fails', 'hangs', 'silent'] as const)('a relay that %s: finding you while it is asked, then no telling and nothing refused, until it answers', async (mode) => {
    net.mode = mode
    const p = await openPage()
    p.startSelfSync()
    expect(p.S().chainSync).toEqual({ pubkey: pk, status: 'checking' })
    expect(p.toChest()).toBe('reading')

    await runUntil(() => p.S().chainSync?.status !== 'checking')
    expect(p.S().chainSync?.status).toBe('unreachable')
    expect(p.chainStand()).toBe('unknown')
    expect(p.toChest()).toBe('here')

    // A recheck that is out, and one that fails too, refuse nothing either.
    await runUntil(() => !p.selfSyncBusy())
    p.recheckNow()
    expect(p.toChest()).toBe('here')
    await runUntil(() => !p.selfSyncBusy())
    expect(p.toChest()).toBe('here')

    // It answers: you stand where your chain ends, and a later failure does not take that back.
    net.mode = 'answers'
    net.hold = chain
    p.recheckNow()
    await runUntil(() => p.S().events.length === 2)
    expect(p.chainStand()).toEqual(end)
    expect(p.toChest()).toBe('here')
    net.mode = mode
    p.recheckNow()
    await runUntil(() => !p.selfSyncBusy())
    expect(p.chainStand()).toEqual(end)
  })

  it('relays that hold no chain for you: your spawn, through a recheck that fails', async () => {
    const p = await openPage()
    p.startSelfSync()
    expect(p.toChest()).toBe('reading')
    await runUntil(() => p.S().chainSync?.status === 'done')
    expect(p.chainStand()).toEqual(spawn)
    expect(p.toChest()).toBe('away')
    net.mode = 'fails'
    await runUntil(() => !p.selfSyncBusy())
    p.recheckNow()
    expect(p.toChest()).toBe('away')
    await runUntil(() => !p.selfSyncBusy())
    expect(p.toChest()).toBe('away')
  })
})
