/**
 * flares.test.ts - beacon flares in play (store/useFlares.ts) and where they
 * show (owner's rulings of 2026-12-11):
 *
 * - Lighting starts the work at once; the flare burns when the work is done,
 *   signed and published when LIVE, and burns all the same when the relay
 *   refuses it, or in LOCAL, where nothing is sent.
 * - One every ten minutes: a second sooner is refused with when.
 * - Picked up early it goes out, and an out marker with no work replaces it;
 *   after its ten minutes it goes out by itself. It was never spent.
 * - Everyone else's are read through the book: a notification each, TV cues
 *   each (not one asked off TV), and the chiron says HAS LIT A FLARE.
 * - VIEW puts the view where it burns.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import {
  ALREADY_LIT, burningBlock, lightFlare, putOutFlare, resetFlaresForTest, setFlareBitsForTest, setFlareClockForTest, setFlareMiner,
  shownFlares, takeFlareEvent, useFlares, type LightDeps,
} from '../useFlares'
import { FLARE_LIFE_S, flareTemplate, isOut, workHolds } from '../../lib/flare/flareEvent'
import { mineChunk, nonceTagged, type MineTemplate } from '../../lib/avatarMine'
import { flareNotification, fromRelays, madeHere } from '../../lib/notifications'
import { segmentDoing } from '../../hud/TvSegments'
import { chironDoing } from '../../scene/tvPainter'
import { cuesFlare, flareTapeItem } from '../useTvFlares'
import { itemLength, FLARE_S } from '../../lib/tv/director'
import { viewFlare } from '../flareView'
import { useCyberspace } from '../useCyberspace'
import type { NostrEvent } from '../../lib/events'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const BITS = 8
const sk = generateSecretKey()
const me = getPublicKey(sk)
const at = { x: 5_000_000n, y: 2_000n, z: 9_000_000n }
let now = 1_800_000_000

/** The miner, in line: the real search, at the test's work. */
function inline(t: MineTemplate, target: number): { done: Promise<{ nonce: string; id: string }>; cancel: () => void } {
  return { done: Promise.resolve(mineChunk(t, target, 0, 1 << 22)!), cancel: () => {} }
}

function deps(over: Partial<LightDeps> = {}): LightDeps & { sent: NostrEvent[] } {
  const sent: NostrEvent[] = []
  return {
    owner: me, live: true, chainId: 'c'.repeat(64),
    sign: async (t) => finalizeEvent(t, sk) as NostrEvent,
    publish: async (ev) => { sent.push(ev); return true },
    ...over, sent,
  }
}

const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve() }

beforeEach(() => {
  localStorage.clear()
  resetFlaresForTest()
  setFlareBitsForTest(BITS)
  setFlareMiner(inline as never)
  now = 1_800_000_000
  setFlareClockForTest(() => now)
})
afterEach(() => {
  resetFlaresForTest()
  setFlareMiner(null)
  setFlareBitsForTest(null)
  setFlareClockForTest(null)
  vi.useRealTimers()
})

describe('lighting your flare', () => {
  it('mines, signs, publishes and burns; the event carries its work', async () => {
    const d = deps()
    expect(lightFlare(197, at, 0, d)).toBeNull()
    expect(useFlares.getState().own?.phase).toBe('mining')
    await settle()
    const own = useFlares.getState().own!
    expect(own.phase).toBe('lit')
    expect(own.published).toBe(true)
    expect(d.sent).toHaveLength(1)
    expect(workHolds(d.sent[0], BITS)).toBe(true)
    expect(d.sent[0].tags.find((t) => t[0] === 'block')?.[1]).toBe('197')
    expect(burningBlock(me)).toBe(197)
  })

  it('burns on this screen when the relay refuses the kind', async () => {
    const d = deps({ publish: async () => false })
    lightFlare(42, at, 0, d)
    await settle()
    expect(useFlares.getState().own?.phase).toBe('lit')
    expect(useFlares.getState().own?.published).toBe(false)
    expect(shownFlares(useFlares.getState(), me, new Set(), now)).toHaveLength(1)
  })

  it('in LOCAL signs and sends nothing, and burns here', async () => {
    const sign = vi.fn()
    const d = deps({ live: false, sign })
    lightFlare(42, at, 0, d)
    await settle()
    expect(sign).not.toHaveBeenCalled()
    expect(d.sent).toHaveLength(0)
    expect(useFlares.getState().own?.phase).toBe('lit')
  })

  it('refuses a second while one burns, and another within ten minutes of the last', async () => {
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    expect(lightFlare(42, at, 0, d)).toBe(ALREADY_LIT)
    putOutFlare(d)
    await settle()
    now += 120
    expect(lightFlare(42, at, 0, d)).toMatch(/^One flare every ten minutes\. The next in 8 min\.$/)
    now += FLARE_LIFE_S
    expect(lightFlare(42, at, 0, d)).toBeNull()
  })

  it('picked up, goes out and an out marker with no work replaces it on the relays', async () => {
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    expect(putOutFlare(d)).toBe(true)
    await settle()
    expect(useFlares.getState().own).toBeNull()
    expect(d.sent).toHaveLength(2)
    expect(isOut(d.sent[1])).toBe(true)
    expect(d.sent[1].tags.some((t) => t[0] === 'nonce')).toBe(false)
  })

  it('goes out by itself after its ten minutes', async () => {
    vi.useFakeTimers()
    const d = deps()
    lightFlare(42, at, 0, d)
    await vi.advanceTimersByTimeAsync(0)
    expect(useFlares.getState().own?.phase).toBe('lit')
    now += FLARE_LIFE_S
    await vi.advanceTimersByTimeAsync(FLARE_LIFE_S * 1000)
    expect(useFlares.getState().own).toBeNull()
    expect(burningBlock(me)).toBeNull()
  })
})

describe('everyone\'s flares', () => {
  const other = generateSecretKey()
  const them = getPublicKey(other)
  function theirs(createdAt: number, extra: string[][] = []): NostrEvent {
    const t = flareTemplate({ at, plane: 0, block: 43, chainId: 'd'.repeat(64), createdAt })
    t.tags.push(...extra)
    const f = mineChunk({ ...t, pubkey: them }, BITS, 0, 1 << 22)!
    return finalizeEvent(nonceTagged(t, f.nonce, BITS), other) as NostrEvent
  }

  it('are read once per pubkey, hidden when muted, and shown as a notification', () => {
    expect(takeFlareEvent(theirs(now - 10))).toBe('lit')
    expect(takeFlareEvent(theirs(now - 5))).toBeNull()
    const s = useFlares.getState()
    expect(shownFlares(s, me, new Set(), now)).toHaveLength(1)
    expect(shownFlares(s, me, new Set([them]), now)).toHaveLength(0)
    const f = s.live[0]
    const n = flareNotification({ id: f.id, pubkey: f.pubkey, createdAt: f.createdAt, coord: 'a'.repeat(64), plane: 0 })
    expect(n.what).toBe('flare')
    expect(madeHere(n)).toBe(true)
    expect(fromRelays([n])).toEqual([])
  })

  it('are a TV segment: "<name> / HAS LIT A FLARE", live, never one asked off TV', () => {
    takeFlareEvent(theirs(now - 10))
    const f = useFlares.getState().live[0]
    const item = flareTapeItem(f)
    expect(item.kind).toBe('flare')
    expect(segmentDoing(item)).toBe('HAS LIT A FLARE')
    expect(chironDoing({ item, beats: [] } as never, 0)).toBe('HAS LIT A FLARE')
    expect(itemLength(item)).toBe(FLARE_S)
    expect(cuesFlare({ ...f, noBroadcast: true }, now, new Set())).toBe(false)
    expect(cuesFlare(f, now, new Set([them]))).toBe(false)
  })

  it('VIEW puts the view where it burns', () => {
    takeFlareEvent(theirs(now - 10))
    const f = useFlares.getState().live[0]
    const viewAt = vi.spyOn(useCyberspace.getState(), 'viewAt').mockImplementation(() => {})
    useCyberspace.setState({ viewAt } as never)
    viewFlare(f)
    expect(viewAt).toHaveBeenCalledTimes(1)
    expect(viewAt.mock.calls[0][0]).toEqual(at)
    expect(viewAt.mock.calls[0][1]).toBe(0)
  })
})
