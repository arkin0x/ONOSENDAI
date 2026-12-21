/**
 * codexDerez.test.ts - what you found stays found through a derezz (owner, 2026-12-21: "My Codex landmarks reset when I
 * de-resbed. I had visited three of the famous blocks"). The CODEX read the current chain alone, and a derezz starts a
 * new one. Now a chain left behind is kept on the device as it is retired (store/codexFinds.ts bankChain), and the
 * rides of every earlier chain are read back from the relay once, so visits lost before this come back by themselves
 * (store/codexPast.ts readPastRides).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})

import { nip19 } from 'nostr-tools'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { derezzNow } from '../../hud/DerezzPanel'
import type { Filter } from 'nostr-tools/filter'
import { blockId, emptyFinds, landfallsOf, nebulaId } from '../../lib/codex'
import { enterHyperspaceTemplate, hyperjumpTemplate, spawnTemplate, type NostrEvent } from '../../lib/events'
import { RIDES_A_PAGE, forgetCodexPast, readPastRides, stopPastRides, withPast, type AskRides } from '../codexPast'
import { bankChain, forgetCodexFinds, readCodexFinds, showPastFinds, startCodexFinds, useCodexFinds } from '../codexFinds'
import { useCyberspace } from '../useCyberspace'

const STOP = '56db6db6db6db6db6db6db3e27c436f9d3b79fb5fc6457798936b3e749e38f56'
const S = () => useCyberspace.getState()
const famous = (): string[] => Object.keys(useCodexFinds.getState().finds.firsts).filter((id) => id.startsWith('block:')).sort()

/** A chain of `sk`'s: a spawn, a boarding, and a ride to each height in turn, a minute apart. */
function rideChain(sk: Uint8Array, at: number, heights: readonly number[]): NostrEvent[] {
  const pubkey = getPublicKey(sk)
  const spawn = finalizeEvent(spawnTemplate(pubkey, at), sk)
  const enter = finalizeEvent(enterHyperspaceTemplate({ createdAt: at + 1, genesisId: spawn.id, previousId: spawn.id, coordHex: pubkey, proofHash: 'a'.repeat(64) }), sk)
  const events = [spawn, enter] as NostrEvent[]
  let from = 100
  let fromCoord = pubkey
  for (const [i, h] of heights.entries()) {
    const toCoord = STOP.slice(0, 63) + (i % 2 === 0 ? '6' : '4')
    events.push(finalizeEvent(hyperjumpTemplate({ createdAt: at + 60 * (i + 1), genesisId: spawn.id, previousId: events[events.length - 1]!.id, prevCoordHex: fromCoord, toCoordHex: toCoord, fromHeight: from, toHeight: h, asOf: 900_000, rootHex: '0'.repeat(64), mp: 'ab', mnHex: '0'.repeat(16) }), sk) as NostrEvent)
    from = h
    fromCoord = toCoord
  }
  return events
}

/** Put `events` in the store as the chain on this device. */
function stand(events: NostrEvent[]): void {
  useCyberspace.setState({ events, genesisId: events[0]!.id, prevEventId: events[events.length - 1]!.id })
}

let sk: Uint8Array
beforeEach(async () => {
  localStorage.clear()
  forgetCodexFinds()
  forgetCodexPast()
  startCodexFinds()
  sk = generateSecretKey()
  await S().useNsec(nip19.nsecEncode(sk))
})

describe('a derezz', () => {
  it('keeps the famous blocks visited, with when, though the CODEX was never opened before it', async () => {
    const me = getPublicKey(sk)
    stand(rideChain(sk, 1_765_000_000, [500_000, 525_100, 0]))
    expect(S().actions().every((a) => !a.breaks)).toBe(true)
    expect(await derezzNow()).toBeNull()
    expect(S().events).toHaveLength(1)
    await readCodexFinds(me, S().actions())
    expect(famous()).toEqual([blockId(0), blockId(500_000), blockId(525_100)])
    expect(useCodexFinds.getState().finds.firsts[blockId(500_000)]).toBe(1_765_000_060)
  })

  it('keeps it through a reload, and keeps the earliest visit when the new chain goes there again', async () => {
    const me = getPublicKey(sk)
    stand(rideChain(sk, 1_765_000_000, [500_000]))
    await derezzNow()
    forgetCodexFinds()
    forgetCodexPast()
    const again = rideChain(sk, 1_766_000_000, [500_000, 101])
    stand(again)
    await readCodexFinds(me, S().actions())
    expect(famous()).toEqual([blockId(101), blockId(500_000)])
    expect(useCodexFinds.getState().finds.firsts[blockId(500_000)]).toBe(1_765_000_060)
  })

  it('another identity has its own', async () => {
    stand(rideChain(sk, 1_765_000_000, [500_000]))
    await derezzNow()
    const other = generateSecretKey()
    await S().useNsec(nip19.nsecEncode(other))
    await readCodexFinds(getPublicKey(other), S().actions())
    expect(famous()).toEqual([])
  })

  it('the nebula tiers stood in are kept too, read on the frame budget from where the CODEX had read to', async () => {
    const me = getPublicKey(sk)
    const chain = (stand(rideChain(sk, 1_765_000_000, [500_000, 0, 101])), S().actions())
    const asked: string[] = []
    const kOf = (h: string): number => { asked.push(h); return h === me ? 3 : 8 }
    await readCodexFinds(me, chain.slice(0, 2), kOf)
    asked.length = 0
    await bankChain(me, chain, kOf)
    expect(asked).not.toContain(me)
    forgetCodexPast()
    expect(withPast(me, emptyFinds()).firsts[nebulaId('blue', 1)]).toBe(1_765_000_000)
  })
})

/** A relay holding `events`: newest first, up to the limit, by author, tag and time; every question asked is noted. */
function relayOf(events: readonly NostrEvent[], asked: Filter[], whole: (n: number) => boolean = () => true): AskRides {
  return async (f) => {
    asked.push(f)
    const has = (e: NostrEvent, name: string, want?: string[]): boolean => !want || e.tags.some((t) => t[0] === name && want.includes(t[1]!))
    const hit = events
      .filter((e) => f.authors!.includes(e.pubkey) && f.kinds!.includes(e.kind) && has(e, 'A', f['#A']) && has(e, 'B', f['#B']) && e.created_at <= f.until! && e.created_at >= (f.since ?? 0))
      .sort((a, b) => b.created_at - a.created_at)
    return { events: hit.slice(0, f.limit), whole: whole(asked.length) }
  }
}

describe('visits lost before this, read back from the relay', () => {
  const T = 1_765_000_000
  const spawnAt = (at: number): { id: string; createdAt: number } => ({ id: 'f'.repeat(64), createdAt: at })

  it('every earlier chain\'s rides come back by themselves, the earliest visit of each, and nothing is asked again', async () => {
    const me = getPublicKey(sk)
    const held = [...rideChain(sk, T, [101, 0]), ...rideChain(sk, T + 10_000, [500_000]), ...rideChain(sk, T + 20_000, [500_000, 525_100, 0, 700_001])]
    const asked: Filter[] = []
    let told = 0
    await readCodexFinds(me, [])
    await readPastRides(me, spawnAt(T + 30_000), () => { told++; showPastFinds(me) }, relayOf(held, asked))
    expect(told).toBeGreaterThan(0)
    expect(famous()).toEqual([0, 101, 500_000, 525_100, 700_001].map(blockId).sort())
    const { finds } = useCodexFinds.getState()
    expect(finds.firsts[blockId(0)]).toBe(T + 120)
    expect(finds.firsts[blockId(500_000)]).toBe(T + 10_060)
    expect(landfallsOf(finds).map((a) => a.height)).toEqual([700_001])
    // Rides alone are asked for, never a chain; the famous blocks first.
    expect(asked.every((f) => f['#B'] || f['#A']?.join() === 'hyperjump')).toBe(true)
    expect(asked[0]!['#B']).toContain('500000')
    const n = asked.length
    forgetCodexPast()
    await readPastRides(me, spawnAt(T + 30_000), () => {}, relayOf(held, asked))
    expect(asked).toHaveLength(n)
    // After the next derezz, only what is newer.
    await readPastRides(me, spawnAt(T + 40_000), () => {}, relayOf(held, asked))
    expect(asked.slice(n).every((f) => f.since === T + 30_000)).toBe(true)
  })

  it('many rides are read a page at a time, and a read cut off goes on from the page it reached', async () => {
    const me = getPublicKey(sk)
    const held = rideChain(sk, T, Array.from({ length: RIDES_A_PAGE * 2 + 5 }, (_, i) => 600_000 + i))
    const asked: Filter[] = []
    // The relay fails after the famous question and one page.
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, asked, (n) => n < 3))
    expect(asked).toHaveLength(3)
    const reached = asked[2]!.until!
    forgetCodexPast()
    asked.length = 0
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, asked))
    expect(asked[0]!.until).toBe(reached)
    expect(Object.keys(withPast(me, emptyFinds()).arrivals)).toHaveLength(RIDES_A_PAGE * 2 + 5)
  })

  it('the current chain\'s own rides are left to the chain\'s read, another key\'s never count, and closing the CODEX stops it', async () => {
    const me = getPublicKey(sk)
    const mine = rideChain(sk, T, [500_000])
    const theirs = rideChain(generateSecretKey(), T, [0])
    const all: AskRides = async () => ({ events: [...mine, ...theirs], whole: true })
    await readPastRides(me, { id: mine[0]!.id, createdAt: T + 90 }, () => {}, all)
    expect(withPast(me, emptyFinds()).firsts).toEqual({})
    const asked: Filter[] = []
    const relay = relayOf(rideChain(sk, T + 100, [101]), asked)
    await readPastRides(me, spawnAt(T + 900), () => {}, async (f) => { const r = await relay(f); stopPastRides(); return r })
    expect(asked).toHaveLength(1)
    expect(withPast(me, emptyFinds()).firsts).toEqual({})
  })
})
