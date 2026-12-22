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
import { FAMOUS_BLOCKS, blockId, emptyFinds, landfallsOf, nebulaId } from '../../lib/codex'
import { enterHyperspaceTemplate, hyperjumpTemplate, spawnTemplate, type NostrEvent } from '../../lib/events'
import { RIDES_A_PAGE, RIDES_AN_OPENING, forgetCodexPast, readPastRides, stopPastRides, withPast, type AskRides } from '../codexPast'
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

/** One ride to `height`, at the second `at`, on a chain of its own. */
function rideAt(sk: Uint8Array, at: number, height: number): NostrEvent {
  const link = height.toString(16).padStart(64, '0')
  return finalizeEvent(hyperjumpTemplate({ createdAt: at, genesisId: link, previousId: link, prevCoordHex: getPublicKey(sk), toCoordHex: STOP.slice(0, 63) + '4', fromHeight: 100, toHeight: height, asOf: 900_000, rootHex: '0'.repeat(64), mp: 'ab', mnHex: '0'.repeat(16) }), sk) as NostrEvent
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

/**
 * A relay holding `events`: newest first, up to the limit, by author, tag and time; every question asked is noted.
 * `link` says how many of an answer's events arrive for the nth question (all of them, and the answer in full, by default).
 */
function relayOf(events: readonly NostrEvent[], asked: Filter[], link: (n: number, f: Filter) => number = () => Infinity): AskRides {
  return async (f) => {
    asked.push(f)
    const has = (e: NostrEvent, name: string, want?: string[]): boolean => !want || e.tags.some((t) => t[0] === name && want.includes(t[1]!))
    const hit = events
      .filter((e) => f.authors!.includes(e.pubkey) && f.kinds!.includes(e.kind) && has(e, 'A', f['#A']) && has(e, 'B', f['#B']) && e.created_at <= f.until! && e.created_at >= (f.since ?? 0))
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, f.limit)
    const lands = link(asked.length, f)
    return { events: hit.slice(0, lands), whole: lands === Infinity }
  }
}
const pastBlocks = (me: string): number => Object.keys(withPast(me, emptyFinds()).arrivals).length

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
    expect(asked.findIndex((f) => !f['#B'])).toBe(FAMOUS_BLOCKS.length)
    const n = asked.length
    forgetCodexPast()
    await readPastRides(me, spawnAt(T + 30_000), () => {}, relayOf(held, asked))
    expect(asked).toHaveLength(n)
    // After the next derezz, only what is newer.
    await readPastRides(me, spawnAt(T + 40_000), () => {}, relayOf(held, asked))
    expect(asked.length).toBeGreaterThan(n)
    expect(asked.slice(n).every((f) => f.since === T + 30_000)).toBe(true)
  })

  it('a slow link: each answer cut off after its first ride still brings them all, and a step is made even when one ride lands an opening', async () => {
    const me = getPublicKey(sk)
    // The review's case: 60 later rides, and a famous block from before them all.
    const held = [...rideChain(sk, T, [500_000]), ...rideChain(sk, T + 1_000, Array.from({ length: 60 }, (_, i) => 600_000 + i))]
    const asked: Filter[] = []
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, asked, () => 1))
    expect(pastBlocks(me)).toBe(61)

    // Worse: after the famous blocks, one ride lands and then the link is gone, every time.
    localStorage.clear()
    forgetCodexPast()
    let before = 0
    for (let opening = 1; opening <= 61; opening++) {
      let paged = 0
      await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, asked, (_n, f) => (f['#B'] ? Infinity : paged++ === 0 ? 1 : 0)))
      if (opening === 1) expect(withPast(me, emptyFinds()).firsts[blockId(500_000)]).toBe(T + 60)
      if (before < 61) expect(pastBlocks(me), `opening ${opening}`).toBeGreaterThan(before)
      before = pastBlocks(me)
      forgetCodexPast()
    }
    expect(before).toBe(61)
  })

  /** `n` rides to blocks of their own, all signed in one second, and one before and one after them. */
  const burst = (n: number): NostrEvent[] => {
    const at = T + 5_000
    return [
      ...rideChain(sk, T, [500_001]),
      ...Array.from({ length: n }, (_, i) => rideAt(sk, at, 600_000 + i)),
      ...rideChain(sk, T + 10_000, [500_002]),
    ]
  }

  it('more rides in one second than a page: asked again with a larger limit until the second is in, and only then past it', async () => {
    for (const n of [5, 40, 130]) {
      localStorage.clear()
      forgetCodexPast()
      const me = getPublicKey(sk)
      const asked: Filter[] = []
      for (let i = 0; i < 3; i++) await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(burst(n), asked))
      expect(pastBlocks(me), `${n} in a second`).toBe(n + 2)
      // Done, and only now: nothing is asked again.
      const before = asked.length
      await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(burst(n), asked))
      expect(asked).toHaveLength(before)
    }
  })

  it('an answer cut off inside a second is never the end of it: the second is asked for again, across openings', async () => {
    const me = getPublicKey(sk)
    const held = burst(6)
    // Every page of rides cut after its first, down to the bottom, which answers whole.
    const cut = (_n: number, f: Filter): number => (f['#B'] || f.since !== undefined || f.until! < T + 60 ? Infinity : 1)
    const asked: Filter[] = []
    let owedCut = true
    const relay = relayOf(held, asked, (n, f) => (f.since !== undefined && owedCut ? 1 : cut(n, f)))
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relay)
    expect(pastBlocks(me)).toBeLessThan(8)
    // The page reloads; the second is still owed, and a link that cuts it off again does not make it done.
    forgetCodexPast()
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relay)
    expect(pastBlocks(me)).toBeLessThan(8)
    owedCut = false
    forgetCodexPast()
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relay)
    expect(pastBlocks(me)).toBe(8)
    const n = asked.length
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relay)
    expect(asked).toHaveLength(n)
  })

  it('a famous block whose question fails holds up no other, and is asked again next time', async () => {
    const me = getPublicKey(sk)
    const held = rideChain(sk, T, [0, 101, 500_000])
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, [], (_n, f) => (f['#B']?.[0] === '101' || !f['#B'] ? 0 : Infinity)))
    expect(Object.keys(withPast(me, emptyFinds()).firsts).sort()).toEqual([blockId(0), blockId(500_000)].sort())
    const asked: Filter[] = []
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, asked, (_n, f) => (f['#B'] ? Infinity : 0)))
    expect(asked.some((f) => f['#B']?.[0] === '101')).toBe(true)
    expect(withPast(me, emptyFinds()).firsts[blockId(101)]).toBe(T + 120)
  })

  it('hundreds of rides come over several openings, RIDES_AN_OPENING or so at a time, a page never over RIDES_A_PAGE; the famous one at once', async () => {
    const me = getPublicKey(sk)
    const held = [...rideChain(sk, T, [500_000]), ...rideChain(sk, T + 1_000, Array.from({ length: 249 }, (_, i) => 600_000 + i))]
    const asked: Filter[] = []
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, asked))
    const first = pastBlocks(me)
    expect(first).toBeGreaterThan(RIDES_AN_OPENING / 2)
    expect(first).toBeLessThan(RIDES_AN_OPENING + RIDES_A_PAGE)
    expect(withPast(me, emptyFinds()).firsts[blockId(500_000)]).toBe(T + 60)
    expect(Math.max(...asked.map((f) => f.limit!))).toBe(RIDES_A_PAGE)
    for (let i = 0; i < 3; i++) await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, asked))
    expect(pastBlocks(me)).toBe(250)
    const n = asked.length
    await readPastRides(me, spawnAt(T + 90_000), () => {}, relayOf(held, asked))
    expect(asked).toHaveLength(n)
  })

  it('the current chain\'s own rides are left to the chain\'s read, another key\'s never count, and closing the CODEX ends the asking', async () => {
    const me = getPublicKey(sk)
    const mine = rideChain(sk, T, [500_000])
    const theirs = rideChain(generateSecretKey(), T, [0])
    let n = 0
    await readPastRides(me, { id: mine[0]!.id, createdAt: T + 90 }, () => {}, async () => (n++ < 9 ? { events: [...mine, ...theirs], whole: true } : { events: [], whole: true }))
    expect(withPast(me, emptyFinds()).firsts).toEqual({})
    const asked: Filter[] = []
    const relay = relayOf(rideChain(sk, T + 100, [0]), asked)
    // Closed while the first answer was on its way: what it brought is kept, and nothing more is asked.
    await readPastRides(me, spawnAt(T + 900), () => {}, async (f) => { const r = await relay(f); stopPastRides(); return r })
    expect(asked).toHaveLength(1)
    expect(Object.keys(withPast(me, emptyFinds()).firsts)).toEqual([blockId(0)])
  })
})
