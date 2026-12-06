/**
 * relayFrames.test.ts - a builder key's pages read from the relay's frames
 * (lib/relay.ts queryAnyFrames, lib/terrain/namingPageClient.ts askThinned):
 * the frames are kept as they came, never parsed or checked on this thread,
 * and what they come to is what queryAnyUnverified's parsed events come to,
 * thinned. relay.ts and nostr-tools' pool over fake sockets: nothing leaves
 * the process.
 */
import v8 from 'node:v8'
import { describe, expect, it, vi } from 'vitest'

vi.unmock('../relay')

const net = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) }, clear: () => { m.clear() },
  }
  const state = { frames: [] as string[], checks: 0, handlerMs: 0, challenges: 0, prompts: 0, waiting: [] as (() => void)[] }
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
      setTimeout(() => {
        this.readyState = 1
        this.onopen?.()
        // A relay that challenges on connect, and serves reads to anyone all the same.
        if (this.url.includes('gated')) this.onmessage?.({ data: JSON.stringify(['AUTH', `challenge-${++state.challenges}`]) })
      }, 2)
    }
    send(raw: string): void {
      const msg = JSON.parse(raw) as unknown[]
      if (msg[0] !== 'REQ') return
      setTimeout(() => {
        // Each frame as the relay sends it, under this subscription's id.
        // The time the socket's handler takes over each frame (nostr-tools, relay.ts), counted.
        for (const f of state.frames) {
          const data = f.replace('"SUB"', JSON.stringify(msg[1]))
          const t = performance.now()
          this.onmessage?.({ data })
          state.handlerMs += performance.now() - t
        }
        this.onmessage?.({ data: JSON.stringify(['EOSE', msg[1]]) })
      }, 5)
    }
    close(): void {
      if (this.readyState === 3) return
      this.readyState = 3
      setTimeout(() => this.onclose?.({ code: 1000, reason: '' }), 0)
    }
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket
  return state
})

// The store's signEvent, as an AUTH sees it: a signer that has not answered (Amber, away), bounded by signWithin.
vi.mock('../../store/useCyberspace', async () => {
  const { signWithin } = await import('../signWithin')
  const signer = {
    signEvent: async (t: Record<string, unknown>) => {
      net.prompts++
      await new Promise<void>((resolve) => { net.waiting.push(resolve) })
      return { ...t, id: 'a'.repeat(64), pubkey: 'b'.repeat(64), sig: 'c'.repeat(128) }
    },
  }
  return { useCyberspace: { getState: () => ({ signEvent: (t: never, patienceMs?: number, late?: (ev: never) => void) => signWithin(signer as never, t, patienceMs, late as never) }) } }
})

// The pool's check of each parsed event (nostr-tools calls it right after JSON.parse), counted.
vi.mock('../verifiedSigs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../verifiedSigs')>()
  return { ...actual, verifyUnlessDeferred: (e: Parameters<typeof actual.verifyUnlessDeferred>[0]) => { net.checks++; return actual.verifyUnlessDeferred(e) } }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { dropRelays, noteRelayGates, queryAnyFrames, queryAnyUnverified } from '../relay'
import { askThinned } from '../terrain/namingPageClient'
import { thinAction, thinFrames } from '../terrain/namingPage'
import type { NostrEvent } from '../events'

const sk = generateSecretKey()
const author = getPublicKey(sk)
const k = getPublicKey(generateSecretKey())
const actions = Array.from({ length: 60 }, (_, i) => JSON.parse(JSON.stringify(finalizeEvent({ kind: 3333, created_at: 1_797_000_000 - i, tags: [['A', 'hop'], ['mp', 'ab'.repeat(200)], ...(i === 9 ? [['builder', k]] : [])], content: '' }, sk))) as NostrEvent)
const someoneElse = finalizeEvent({ kind: 3333, created_at: 1_797_000_000, tags: [['builder', k]], content: '' }, generateSecretKey())
const frame = (e: unknown): string => `["EVENT","SUB",${JSON.stringify(e)}]`
const RELAY = 'wss://r1.example/'
const filter = { kinds: [3333], authors: [author], limit: 500 }

describe('a builder key\'s pages from the frames', () => {
  it('keeps each relay\'s event frames as they came: none parsed, none checked on this thread', async () => {
    net.frames = actions.map(frame)
    net.checks = 0
    const got = await queryAnyFrames([RELAY], filter)
    expect(got.trouble).toBeNull()
    expect(got.answers).toHaveLength(1)
    expect(got.answers[0].events).toEqual([])
    expect(got.answers[0].frames).toHaveLength(60)
    expect(JSON.parse(got.answers[0].frames[9])[2]).toEqual(actions[9])
    expect(net.checks).toBe(0)
  }, 30_000)

  it('comes to what queryAnyUnverified\'s parsed events come to, thinned: someone else\'s, a repeat and a broken frame dropped the same', async () => {
    net.frames = [frame(someoneElse), ...actions.map(frame), frame(actions[3]), '["EVENT","SUB",{"id":"x"']
    net.checks = 0
    const before = await queryAnyUnverified([RELAY], filter)
    expect(net.checks).toBeGreaterThanOrEqual(60)
    net.checks = 0
    const after = await askThinned([RELAY], author)(filter)
    expect(net.checks).toBe(0)
    expect(after.trouble).toBe(before.trouble)
    expect(after.events).toEqual(before.events.map((e) => thinAction(e, author)))
    expect(after.events.filter((e) => e.sig).map((e) => e.id)).toEqual([actions[9].id])
  }, 30_000)

  it('counted: the main thread\'s time over a page of 500 hops of about 8 KB, before and after', async () => {
    const hex = (n: number): string => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('')
    const page = Array.from({ length: 500 }, (_, i) => ({ id: hex(32), pubkey: author, created_at: 1_797_000_000 - i, kind: 3333, tags: [['A', 'hop'], ['e', hex(32), '', 'genesis'], ['e', hex(32), '', 'previous'], ['c', hex(32)], ['proof', hex(32)], ['mn', hex(8)], ['mp', hex(3_800)], ['S', '1'], ['X', '2'], ['Y', '3'], ['Z', '4'], ...(i === 40 ? [['builder', k]] : [])], content: '', sig: hex(64) }))
    net.frames = page.map(frame)
    const rounds = 5
    const timed = async (read: () => Promise<unknown>): Promise<number> => {
      await read()
      net.handlerMs = 0
      for (let r = 0; r < rounds; r++) await read()
      return net.handlerMs / rounds
    }
    const beforeMs = await timed(() => queryAnyUnverified([RELAY], filter))
    const framesMs = await timed(() => queryAnyFrames([RELAY], filter))
    // The hand-off to the worker and back, as postMessage copies it (node:v8, the same structured clone): the main
    // thread writes the request and reads the answer; the worker reads the request, thins it, and writes the answer.
    const frames = (await queryAnyFrames([RELAY], filter)).answers.map((a) => a.frames)
    const thinned = frames.map((f) => thinFrames(f, [filter], author))
    const request = v8.serialize({ seq: 1, frames, filter, author })
    const answer = v8.serialize({ seq: 1, events: thinned })
    const each = (fn: () => unknown): number => { fn(); const t = performance.now(); for (let r = 0; r < rounds; r++) fn(); return (performance.now() - t) / rounds }
    const handOffMs = each(() => v8.serialize({ seq: 1, frames, filter, author })) + each(() => v8.deserialize(answer))
    const workerMs = each(() => { const q = v8.deserialize(request) as { frames: string[][] }; v8.serialize({ seq: 1, events: q.frames.map((f) => thinFrames(f, [filter], author)) }) })
    const reached = v8.deserialize(answer) as { events: NostrEvent[][] }
    const before = (await queryAnyUnverified([RELAY], filter)).events
    console.log(`[naming page over the socket] 500 frames | before: main thread ${beforeMs.toFixed(1)} ms handling frames, ${before.length} events parsed | after: main thread ${framesMs.toFixed(1)} ms handling frames + ${handOffMs.toFixed(1)} ms hand-off, ${reached.events[0].filter((e) => e.sig).length} whole events + ${reached.events[0].filter((e) => !e.sig).length} id/time pairs; worker ${workerMs.toFixed(1)} ms`)
    expect(before).toHaveLength(500)
    expect(thinned[0]).toHaveLength(500)
  }, 60_000)

  it('at a relay that gates, with a signer that has not answered, a page that came is kept, not thrown away to sign in (review of #1164)', async () => {
    const GATED = 'wss://gated.example/'
    net.frames = actions.slice(0, 20).map(frame)
    vi.useFakeTimers()
    try {
      /** How long a read takes on the fake clock, and what it came to. */
      const timedRead = async <T,>(read: () => Promise<T>): Promise<{ ms: number; value: T }> => {
        dropRelays([GATED])
        noteRelayGates(GATED)
        let value: T | undefined
        let done = false
        void read().then((v) => { value = v; done = true })
        let ms = 0
        while (!done && ms < 120_000) { await vi.advanceTimersByTimeAsync(250); ms += 250 }
        expect(done).toBe(true)
        return { ms, value: value as T }
      }
      const before = await timedRead(() => queryAnyUnverified([GATED], filter))
      expect(before.value.trouble).toBeNull()
      expect(before.value.events).toHaveLength(20)
      const prompts = net.prompts
      const after = await timedRead(() => queryAnyFrames([GATED], filter))
      expect(after.value.trouble).toBeNull()
      expect(after.value.answers[0].frames).toHaveLength(20)
      // No longer than the old read, and no more asks of the signer: the frames that came are the answer.
      expect(after.ms).toBeLessThanOrEqual(before.ms)
      expect(net.prompts - prompts).toBeLessThanOrEqual(prompts)
      const thinned = await timedRead(() => askThinned([GATED], author)(filter))
      expect(thinned.value.trouble).toBeNull()
      expect(thinned.value.events).toEqual(before.value.events.map((e) => thinAction(e, author)))
    } finally {
      for (const go of net.waiting.splice(0)) go()
      await vi.advanceTimersByTimeAsync(0)
      dropRelays(['wss://gated.example/'])
      vi.useRealTimers()
    }
  }, 60_000)
})
