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
 * - Its work or its signing failing puts it out, with a few words; put out
 *   while it was being signed, its ten minutes still count here.
 * - Everyone else's are read through the book: a notification each (one
 *   toast every 30 s, the rest quiet; their own cap, gone when they burn
 *   out), TV plays the newest, then one every five minutes, never cutting
 *   (not one asked off TV), and the chiron says HAS LIT A FLARE.
 * - VIEW puts the view where it burns.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const spectated = vi.hoisted(() => ({ pubkeys: [] as string[] }))
vi.mock('../../lib/spectator', () => ({ spectate: vi.fn(async (pubkey: string) => { spectated.pubkeys.push(pubkey) }) }))
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools'
import {
  ALREADY_LIT, WENT_OUT, burningBlock, flareWorking, lastLit, lightFlare, putOutFlare, resetFlaresForTest, setFlareBitsForTest, setFlareClockForTest, setFlareMiner, setFlareSoundsForTest,
  setFlareSubForTest, shownFlares, takeFlareEvent, useFlares, flushFlares, onFlaresLit, FLARE_BATCH_MS, type LightDeps,
} from '../useFlares'
import { FLARE_BITS, FLARE_LIFE_S, flareTemplate, isOut, outTemplate, workHolds } from '../../lib/flare/flareEvent'
import { mineChunk, nonceTagged, type MineTemplate } from '../../lib/avatarMine'
import { FLARE_NOTES_KEPT, FLARE_TOAST_GAP_S, flareNotification, flareToasts, fromRelays, keepFlareNotes, madeHere, mentionNotification, unreadCount } from '../../lib/notifications'
import { segmentDoing } from '../../hud/TvSegments'
import { chironDoing } from '../../scene/tvPainter'
import { FLARE_CUT_GAP_MS, cuesFlare, flareCutDue, flareTapeItem, listenForFlares, setTvFlareClockForTest, setTvFlareQueueForTest, stopTvFlares } from '../useTvFlares'
import { setTvOn } from '../tvOn'
import { itemLength, FLARE_S } from '../../lib/tv/director'
import { spectateFlare } from '../flareView'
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
  it('asks 20 bits of work, about a million tries (owner, 2026-12-11)', () => {
    expect(FLARE_BITS).toBe(20)
  })

  it('fizzes while its work runs and goes off with the sizzle as it is published: no countdown, the work is the fuse', async () => {
    const heard: string[] = []
    setFlareSoundsForTest({ fizz: () => { heard.push('fizz'); return () => heard.push('fizz stops') }, ignite: () => heard.push('sizzle') })
    let finish: ((r: { nonce: string; id: string }) => void) | null = null
    let template: MineTemplate | null = null
    setFlareMiner(((t: MineTemplate) => { template = t; return { done: new Promise((res) => { finish = res }), cancel: () => {} } }) as never)
    const d = deps()
    lightFlare(42, at, 0, d)
    await settle()
    // The work runs: it fizzes, its slot's arc turns, only the fuse is drawn, nothing has gone out.
    expect(heard).toEqual(['fizz'])
    expect(flareWorking(useFlares.getState().own, me, 42)).toBe(true)
    expect(flareWorking(useFlares.getState().own, me, 43)).toBe(false)
    expect(shownFlares(useFlares.getState(), me, new Set(), now)[0].mining).toBe(true)
    expect(d.sent).toHaveLength(0)
    // However long it takes (here 40 s): still the fuse until the work is done.
    now += 40
    await settle()
    expect(useFlares.getState().own?.phase).toBe('mining')
    finish!(mineChunk(template!, BITS, 0, 1 << 22)!)
    await settle()
    // Done: published, and at that moment it goes off.
    expect(d.sent).toHaveLength(1)
    expect(useFlares.getState().own?.phase).toBe('lit')
    expect(heard).toEqual(['fizz', 'fizz stops', 'sizzle'])
    expect(flareWorking(useFlares.getState().own, me, 42)).toBe(false)
    expect(shownFlares(useFlares.getState(), me, new Set(), now)[0].mining).toBeUndefined()
    setFlareSoundsForTest(null)
  })

  it('its work failing or put out on its fuse: the fizz stops, no sizzle, the slot\'s arc goes', async () => {
    const heard: string[] = []
    setFlareSoundsForTest({ fizz: () => { heard.push('fizz'); return () => heard.push('fizz stops') }, ignite: () => heard.push('sizzle') })
    setFlareMiner((() => ({ done: Promise.reject(new Error('worker died')), cancel: () => {} })) as never)
    lightFlare(42, at, 0, deps())
    await settle()
    expect(heard).toEqual(['fizz', 'fizz stops'])
    expect(flareWorking(useFlares.getState().own, me, 42)).toBe(false)
    heard.length = 0
    setFlareMiner((() => ({ done: new Promise(() => {}), cancel: () => {} })) as never)
    const d = deps()
    lightFlare(42, at, 0, d)
    expect(putOutFlare(d)).toBe(true)
    await settle()
    expect(heard).toEqual(['fizz', 'fizz stops'])
    expect(d.sent).toHaveLength(0)
    setFlareSoundsForTest(null)
  })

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

  it('goes out, with a few words, when its signing fails; the bag holds it again', async () => {
    const said: string[] = []
    const d = deps({ sign: async () => { throw new Error('refused') }, say: (w) => said.push(w) })
    lightFlare(42, at, 0, d)
    await settle()
    expect(useFlares.getState().own).toBeNull()
    expect(burningBlock(me)).toBeNull()
    expect(d.sent).toHaveLength(0)
    expect(said).toEqual([WENT_OUT])
    expect(WENT_OUT).toBe('The flare went out.')
  })

  it('goes out, with a few words, when its work fails', async () => {
    const said: string[] = []
    setFlareMiner((() => ({ done: Promise.reject(new Error('worker died')), cancel: () => {} })) as never)
    lightFlare(42, at, 0, deps({ say: (w) => said.push(w) }))
    await settle()
    expect(useFlares.getState().own).toBeNull()
    expect(said).toEqual([WENT_OUT])
  })

  it('put out while it was being signed: the out marker follows it, and its ten minutes still count', async () => {
    let release: (() => void) | null = null
    let signs = 0
    // The flare's signing waits until it is put out; the out marker's is at once.
    const d = deps({ sign: (t) => (signs++ === 0 ? new Promise((res) => { release = () => res(finalizeEvent(t, sk) as NostrEvent) }) : Promise.resolve(finalizeEvent(t, sk) as NostrEvent)) })
    lightFlare(42, at, 0, d)
    await settle()
    expect(release).not.toBeNull()
    putOutFlare(d)
    release!()
    await settle()
    await settle()
    expect(lastLit(me)).toBe(now)
    expect(d.sent.map((e) => isOut(e))).toEqual([false, true])
    expect(lightFlare(42, at, 0, d)).toMatch(/^One flare every ten minutes/)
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

  it('raise one toast every 30 s; the rest go to the list quietly', () => {
    expect(flareToasts(null, now)).toBe(true)
    expect(flareToasts(now, now + FLARE_TOAST_GAP_S - 1)).toBe(false)
    expect(flareToasts(now, now + FLARE_TOAST_GAP_S)).toBe(true)
    const loud = flareNotification({ id: 'a'.repeat(64), pubkey: them, createdAt: now, coord: 'a'.repeat(64), plane: 0 })
    const quiet = flareNotification({ id: 'b'.repeat(64), pubkey: them, createdAt: now + 1, coord: 'a'.repeat(64), plane: 0 }, true)
    expect(unreadCount([loud, quiet], now - 1)).toBe(1)
  })

  it(`keep their own ${FLARE_NOTES_KEPT} in the notifications, gone when they burn out, never a tag in chat pushed out`, () => {
    const tags = Array.from({ length: 5 }, (_, i) => mentionNotification({ id: `t${i}`, from: them, at: now - 2000 - i, text: 'hi' }))
    const flares = Array.from({ length: FLARE_NOTES_KEPT + 10 }, (_, i) => flareNotification({ id: `f${i}`, pubkey: them, createdAt: now - i, coord: 'a'.repeat(64), plane: 0 }))
    const kept = keepFlareNotes([...flares, ...tags], now)
    expect(kept.filter((n) => n.what === 'flare').map((n) => n.id)).toEqual(flares.slice(0, FLARE_NOTES_KEPT).map((n) => n.id))
    expect(kept.filter((n) => n.what === 'mention')).toHaveLength(5)
    // Ten minutes after it was lit, a flare's notification goes; the tags stay.
    expect(keepFlareNotes(kept, now + FLARE_LIFE_S).filter((n) => n.what === 'flare')).toEqual([])
    expect(keepFlareNotes(kept, now + FLARE_LIFE_S).filter((n) => n.what === 'mention')).toHaveLength(5)
  })

  it('TV plays the newest burning when it starts, then one every five minutes, never through the test helper that cuts', () => {
    const queued: string[] = []
    let ms = 1_000_000
    setTvOn(true)
    setFlareSubForTest(() => () => {})
    setTvFlareQueueForTest((item) => { queued.push(item.id); return true })
    setTvFlareClockForTest(() => ms)
    try {
      const a = generateSecretKey(); const b = generateSecretKey(); const c = generateSecretKey(); const e = generateSecretKey()
      const of = (k: Uint8Array, createdAt: number): NostrEvent => {
        const t = flareTemplate({ at, plane: 0, block: 43, chainId: 'd'.repeat(64), createdAt })
        const f = mineChunk({ ...t, pubkey: getPublicKey(k) }, BITS, 0, 1 << 22)!
        return finalizeEvent(nonceTagged(t, f.nonce, BITS), k) as NostrEvent
      }
      now = Math.floor(ms / 1000)
      takeFlareEvent(of(a, now - 30))
      takeFlareEvent(of(b, now - 10))
      // Heard together: in the store at the batch's end (FLARE_BATCH_MS).
      flushFlares()
      listenForFlares()
      // Of the two burning, only the newest.
      expect(queued).toHaveLength(1)
      expect(queued[0]).toBe(useFlares.getState().live[0].id)
      // One lit a minute on waits; another lit after it takes its place; neither cuts in.
      ms += 60_000; now = Math.floor(ms / 1000)
      takeFlareEvent(of(c, now))
      ms += 1_000; now = Math.floor(ms / 1000)
      const late = of(e, now)
      takeFlareEvent(late)
      expect(queued).toHaveLength(1)
      expect(flareCutDue(ms - 61_000, ms)).toBe(false)
      expect(flareCutDue(ms - FLARE_CUT_GAP_MS, ms)).toBe(true)
    } finally {
      stopTvFlares()
      setTvFlareQueueForTest(null)
      setTvFlareClockForTest(null)
      setFlareSubForTest(null)
      setTvOn(false)
    }
  })

  it('TV plays the one that waited once the five minutes are up, if it still burns', async () => {
    vi.useFakeTimers()
    const queued: string[] = []
    let ms = 2_000_000
    setTvOn(true)
    setFlareSubForTest(() => () => {})
    setTvFlareQueueForTest((item) => { queued.push(item.id); return true })
    setTvFlareClockForTest(() => ms)
    try {
      now = Math.floor(ms / 1000)
      listenForFlares()
      takeFlareEvent(theirs(now - 5))
      expect(queued).toHaveLength(1)
      const k2 = generateSecretKey()
      const t = flareTemplate({ at, plane: 0, block: 43, chainId: 'd'.repeat(64), createdAt: now + 60 })
      const f = mineChunk({ ...t, pubkey: getPublicKey(k2) }, BITS, 0, 1 << 22)!
      ms += 60_000; now = Math.floor(ms / 1000)
      const second = finalizeEvent(nonceTagged(t, f.nonce, BITS), k2) as NostrEvent
      takeFlareEvent(second)
      expect(queued).toHaveLength(1)
      ms += FLARE_CUT_GAP_MS; now = Math.floor(ms / 1000)
      await vi.advanceTimersByTimeAsync(FLARE_CUT_GAP_MS)
      expect(queued).toEqual([queued[0], second.id])
    } finally {
      stopTvFlares()
      setTvFlareQueueForTest(null)
      setTvFlareClockForTest(null)
      setFlareSubForTest(null)
      setTvOn(false)
    }
  })

  it('SPECTATE on a flare spectates its lighter, the zoom left as it was (owner: "clicking on the flair chip should spectate that user"); your own puts the view where it burns', () => {
    takeFlareEvent(theirs(now - 10))
    const f = useFlares.getState().live[0]
    spectated.pubkeys.length = 0
    useCyberspace.setState({ scaleExp: 6 })
    const viewAt = vi.spyOn(useCyberspace.getState(), 'viewAt').mockImplementation(() => {})
    useCyberspace.setState({ viewAt } as never)
    spectateFlare(f)
    expect(spectated.pubkeys).toEqual([f.pubkey])
    expect(viewAt).not.toHaveBeenCalled()
    expect(useCyberspace.getState().scaleExp).toBe(6)
    // Your own: nobody else to spectate; the view goes where it burns, and no zoom is asked for.
    spectateFlare({ ...f, pubkey: useCyberspace.getState().identity.pubkey })
    expect(viewAt).toHaveBeenCalledTimes(1)
    expect(viewAt.mock.calls[0][0]).toEqual(at)
    expect(viewAt.mock.calls[0][1]).toBe(0)
    expect(viewAt.mock.calls[0][3]).toBeUndefined()
  })
})

describe('the review of #1250', () => {
  const keyed = (k: Uint8Array, createdAt: number): NostrEvent => {
    const t = flareTemplate({ at, plane: 0, block: 43, chainId: 'd'.repeat(64), createdAt })
    const f = mineChunk({ ...t, pubkey: getPublicKey(k) }, BITS, 0, 1 << 22)!
    return finalizeEvent(nonceTagged(t, f.nonce, BITS), k) as NostrEvent
  }

  it(`a flood of flares reaches the store and the listeners at most once each ${FLARE_BATCH_MS} ms: the first at once, the rest together`, async () => {
    vi.useFakeTimers()
    const batches: number[] = []
    onFlaresLit((fs) => batches.push(fs.length))
    const events = Array.from({ length: 12 }, () => keyed(generateSecretKey(), now - 10))
    const v0 = useFlares.getState().version
    for (const ev of events) expect(takeFlareEvent(ev)).toBe('lit')
    // The first at once; the other eleven wait for the window's end.
    expect(useFlares.getState().version).toBe(v0 + 1)
    expect(useFlares.getState().live).toHaveLength(1)
    expect(batches).toEqual([1])
    await vi.advanceTimersByTimeAsync(FLARE_BATCH_MS)
    expect(useFlares.getState().version).toBe(v0 + 2)
    expect(useFlares.getState().live).toHaveLength(12)
    expect(batches).toEqual([1, 11])
  })

  it('an out marker heard before its flare: the flare is never shown lit, nor announced', () => {
    const k = generateSecretKey()
    const heard: string[] = []
    onFlaresLit((fs) => heard.push(...fs.map((f) => f.id)))
    expect(takeFlareEvent(finalizeEvent(outTemplate(now - 5), k) as NostrEvent)).toBeNull()
    const ev = keyed(k, now - 10)
    expect(takeFlareEvent(ev)).toBe('out')
    flushFlares()
    expect(useFlares.getState().live).toHaveLength(0)
    expect(heard).toEqual([])
  })

  it('in LOCAL, lighting never starts the ten minutes before the next', async () => {
    const d = deps({ live: false })
    expect(lightFlare(42, at, 0, d)).toBeNull()
    await settle()
    expect(useFlares.getState().own?.phase).toBe('lit')
    expect(lastLit(me)).toBeNull()
    putOutFlare(d)
    expect(lightFlare(42, at, 0, d)).toBeNull()
  })
})
