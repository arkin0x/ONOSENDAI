/**
 * busySocket.test.ts - a socket busy carrying a long answer is not taken for
 * a dead one (the owner, 2026-12-09: "after my chain settles, i cant spectate
 * my friend and get his latest events. the events show on the relay
 * homepage, but never load in my client").
 *
 * The relay answers one socket's REQs in order, so the pool's keep-alive ping
 * (every 29 s, 20 s for its EOSE) and the liveness probe (8 s) wait behind
 * every page already asked for. A friend's chain is pages of 500 moves, about
 * 4 MB each, and on a slow link both gave up while the pages were still
 * arriving: the socket was replaced, the reads began again on the new one,
 * and the next ping or probe replaced that too. The relay's log showed the
 * owner's desktop on a new socket every 20 s. A socket that sends anything
 * while it is asked is busy, not dead; one that sends nothing at all (a
 * half-open socket) is still replaced. The relay is the fake one of
 * authGatedNet.ts, answering in order (inOrder): no socket leaves the process.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.unmock('../../lib/relay')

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

vi.mock('../workers', async (o) => ({ ...(await o<typeof import('../workers')>()), postProof: vi.fn(), cancelProof: vi.fn() }))
vi.mock('../chains', async (o) => ({ ...(await o<typeof import('../chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []) }))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { authGatedNet, CANON, type AuthGatedNet } from './authGatedNet'

afterEach(() => { vi.useRealTimers() })

/** A friend's moves: `n` events of one author, which the relay streams one every `streamMs`. */
function friendChain(net: AuthGatedNet, n: number): string {
  const sk = generateSecretKey()
  for (let i = 0; i < n; i++) net.hold.push(finalizeEvent({ kind: 3333, created_at: 1_700_000_000 + i, tags: [], content: String(i) }, sk) as never)
  return getPublicKey(sk)
}

/** A page load on a relay that serves reads unsigned and answers each socket's REQs in order. */
async function visit(moves: number) {
  vi.resetModules()
  vi.useFakeTimers()
  const net = authGatedNet()
  net.openReads = true
  net.inOrder = true
  net.listeners = true
  net.streamMs = 100
  const friend = friendChain(net, moves)
  net.install()
  const relay = await import('../relay')
  const got = new Set<string>()
  const stop = relay.subscribe({ kinds: [3333], authors: [friend] }, (ev) => { got.add(ev.id) })
  return { net, relay, got, stop }
}

describe('a socket busy with a long answer', () => {
  // 600 moves at 100 ms: a minute of answer, past the ping's 29 s and its 20 s wait.
  it('is kept by the pool\'s keep-alive ping, and the whole answer arrives on it', async () => {
    const { net, got, stop } = await visit(600)
    await vi.advanceTimersByTimeAsync(75_000)
    stop()
    expect(net.canon.sockets).toBe(1)
    expect(got.size).toBe(600)
  }, 60_000)

  it('is kept by the liveness probe', async () => {
    const { net, relay, stop } = await visit(600)
    await vi.advanceTimersByTimeAsync(5_000)
    const outcome = relay.probeLiveness()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await outcome).toBe('alive')
    stop()
    expect(net.canon.sockets).toBe(1)
  }, 60_000)
})

describe('a publish that times out behind a long answer', () => {
  it('keeps the busy socket, and the relay\'s late OK settles the send', async () => {
    // 80 moves at 100 ms: 8 s of answer. The publish, sent at 2 s, waits 4.4 s a try (nostr-tools'
    // publishTimeout): past its first try, inside its second.
    const { net, relay, got, stop } = await visit(80)
    await vi.advanceTimersByTimeAsync(2_000)
    const sk = generateSecretKey()
    const ev = finalizeEvent({ kind: 1, created_at: Math.floor(Date.now() / 1000), tags: [], content: 'a move' }, sk)
    const sent = relay.publishMany([CANON], ev as never)
    await vi.advanceTimersByTimeAsync(20_000)
    expect((await sent).ok).toBe(true)
    stop()
    // Not dropped: the feed's answer came whole over the one socket. The event was sent twice over it, the
    // same signed event both times, so a real relay stores it once (the fake records every send).
    expect(net.canon.sockets).toBe(1)
    expect(got.size).toBe(80)
    expect(net.canon.taken.filter((id) => id === ev.id).length).toBeGreaterThanOrEqual(1)
  }, 60_000)
})

describe('a socket whose reads are stuck while live events still arrive', () => {
  /** Live moves every second on the feed's finished read, while every new REQ goes unanswered. */
  async function stuck(ms: number, net: AuthGatedNet): Promise<void> {
    const sk = generateSecretKey()
    net.stuckReqs = true
    for (let t = 0; t < ms; t += 1_000) {
      net.pushLive(finalizeEvent({ kind: 3333, created_at: 1_800_000_000 + t, tags: [], content: 'live' }, sk) as never)
      await vi.advanceTimersByTimeAsync(1_000)
    }
  }

  it('is replaced by the liveness probe', async () => {
    const { net, relay, stop } = await visit(3)
    await vi.advanceTimersByTimeAsync(3_000)
    const outcome = relay.probeLiveness()
    await stuck(10_000, net)
    expect(await outcome).toBe('dead')
    stop()
  }, 60_000)

  it('is closed by the pool\'s keep-alive ping', async () => {
    const { net, stop } = await visit(3)
    await vi.advanceTimersByTimeAsync(3_000)
    await stuck(60_000, net)
    stop()
    expect(net.canon.sockets).toBeGreaterThan(1)
  }, 60_000)
})

describe('a socket that sends nothing (half-open)', () => {
  it('is still replaced by the liveness probe', async () => {
    const { net, relay, stop } = await visit(3)
    await vi.advanceTimersByTimeAsync(3_000)
    net.halfOpenCanon()
    const outcome = relay.probeLiveness()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await outcome).toBe('dead')
    await vi.advanceTimersByTimeAsync(5_000)
    stop()
    expect(net.canon.sockets).toBeGreaterThan(1)
  }, 60_000)

  it('is still closed by the pool\'s keep-alive ping', async () => {
    const { net, stop } = await visit(3)
    await vi.advanceTimersByTimeAsync(3_000)
    net.halfOpenCanon()
    // The ping at 29 s gets no EOSE within 20 s: the socket is closed and the feed reissued on a new one.
    await vi.advanceTimersByTimeAsync(60_000)
    stop()
    expect(net.canon.sockets).toBeGreaterThan(1)
  }, 60_000)
})
