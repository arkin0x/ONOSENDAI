/**
 * unpublishedWork.test.tsx - work nobody else can see, said while LIVE on the
 * CHAIN chip, its notice and its open panel (owner item 24, 2026-12-07: a
 * player sat in LIVE for days with his moves kept behind the shut gate and
 * his blocks only on his device, and never knew).
 *
 * Each state, what it says, and that it clears the moment the work is out;
 * never while LOCAL, never where the HUD is quiet (the tutorial, /demo, TV),
 * never on someone else's chain. PUBLISH is pressed against the store only:
 * nothing here reaches a relay.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))
// Nothing here may reach a relay, and the explorer's comment count is not this file's.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publish: vi.fn(async () => ({ ok: false, reason: 'test' })), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../hooks/useSocial', () => ({ useActionComments: () => ({ comments: [], loading: false, refresh: () => {} }) }))
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (el: unknown) => el }))

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { ChainExplorer, STUCK_AFTER_S, WAKE_GAP_S, chainNotice, stuckMoves, unpublishedOf, unpublishedWords, watchDrain, type DrainWatch } from '../ChainExplorer'
import { BUILDS_LINE, unpublishedLine } from '../LiveSwitch'
import { NoticeLine, noticesShown, useNotices, type Notice } from '../NoticeLine'
import { useCyberspace, type PublishStatus } from '../../store/useCyberspace'
import { useChainUi } from '../../store/useChainUi'
import { useReleaseGate } from '../../lib/release'
import { useShare } from '../../store/terrainShare'
import { Upload } from 'lucide-react'
import type { NostrEvent } from '../../lib/events'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined }

const ME = 'a'.repeat(64)
const spawn = { id: 'e'.repeat(64), pubkey: ME, createdAt: 1_700_000_000, type: 'spawn', name: 'spawn', role: 'spawn', coordHex: 'c'.repeat(64), position: { x: 1n, y: 2n, z: 3n }, plane: 0, prevCoordHex: null, genesisId: null, previousId: null, proofHash: null, sector: '0-0-0' }
const realChain = useCyberspace.getState().focusChain
const realIdentity = useCyberspace.getState().identity
const now = Math.floor(Date.now() / 1000)

/** A chain of `n` actions, the last `unsent` of them not on a relay, signed `age` seconds ago. */
function chainOf(n: number, unsent: number, age = 5): void {
  const ids = Array.from({ length: n }, (_, i) => i.toString(16).padStart(64, '0'))
  const chain = ids.map((id) => ({ ...spawn, id }))
  const events = ids.map((id) => ({ id, pubkey: ME, kind: 3333, created_at: now - age, tags: [], content: '', sig: '' })) as unknown as NostrEvent[]
  const published: Record<string, PublishStatus> = Object.fromEntries(ids.map((id, i) => [id, i < n - unsent ? 'ok' : 'queued']))
  useCyberspace.setState({ focusChain: () => chain as unknown as ReturnType<typeof realChain>, events, published, identity: { ...realIdentity, pubkey: ME } })
}
/** Every action on a relay: what a drain ends with. */
function allOut(): void {
  const s = useCyberspace.getState()
  useCyberspace.setState({ published: Object.fromEntries(s.events.map((e) => [e.id, 'ok' as PublishStatus])) })
}
const byClass = (m: Mounted, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))
const tap = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {} }) }
const chip = (m: Mounted): Host => byClass(m, 'explorer__toggle--compact')[0]
const amber = (m: Mounted): boolean => String(chip(m).props.className).split(' ').includes('is-unpub')
const notices = (m: Mounted): string[] => byClass(m, 'hudnotice').map((h) => textOf(h))
const row = (props: { quiet?: boolean } = {}) => createElement('div', null, createElement(ChainExplorer, props), createElement(NoticeLine))

afterEach(() => {
  useCyberspace.setState({ focusChain: realChain, events: [], published: {}, spectate: null, exploreIndex: null, forkNotice: null, live: false, walking: false, held: false, chainConflict: null, identity: realIdentity })
  useReleaseGate.setState({ open: false })
  useShare.setState({ unnamed: null })
  useChainUi.setState({ explorerOpen: false })
  useNotices.setState({ items: {} })
})

describe('what counts as unpublished', () => {
  it('moves kept behind the shut gate while LIVE, at once, with PUBLISH', () => {
    expect(unpublishedOf({ live: true, chipState: 'kept:12' })).toEqual({ moves: 12, canPublish: true, builds: false })
  })

  it('never while LOCAL (a choice), and never where the HUD is quiet (the tutorial, /demo, TV)', () => {
    expect(unpublishedOf({ live: false, chipState: 'local:12', builds: true })).toBeNull()
    expect(unpublishedOf({ live: true, quiet: true, chipState: 'kept:12', builds: true })).toBeNull()
  })

  it('moves waiting with the gate open count once the relay has taken none for a minute, and never over a more pressing chip state', () => {
    const w = watchDrain(null, 'a', true, now)
    expect(stuckMoves(3, w, now + 5)).toBe(0)
    const later = [20, 40, STUCK_AFTER_S].reduce((x, dt) => watchDrain(x, 'a', true, now + dt), w)
    expect(stuckMoves(3, later, now + STUCK_AFTER_S)).toBe(3)
    expect(stuckMoves(0, watchDrain(null, null, true, now), now + 999)).toBe(0)
    expect(unpublishedOf({ live: true, chipState: '', stuck: 3 })).toEqual({ moves: 3, canPublish: false, builds: false })
    expect(unpublishedOf({ live: true, chipState: 'catching:1:4:', stuck: 3 })).toBeNull()
    expect(unpublishedOf({ live: true, chipState: 'unchecked', stuck: 3 })).toBeNull()
  })

  it('blocks waiting only for the builder key, alone or beside kept moves', () => {
    expect(unpublishedOf({ live: true, chipState: '', builds: true })).toEqual({ moves: 0, canPublish: false, builds: true })
    expect(unpublishedOf({ live: true, chipState: 'kept:2', builds: true })).toEqual({ moves: 2, canPublish: true, builds: true })
  })
})

describe('no false alarm while the queue drains (review of #1208)', () => {
  /** The watch through looks every 10 s from `from` to `to`, the oldest unsent at each look from `head(t)`, the gate from `gate(t)`. */
  function run(w: DrainWatch | null, from: number, to: number, head: (t: number) => string | null, gate: (t: number) => boolean = () => true): { w: DrainWatch; stuckAt: number | null } {
    let stuckAt: number | null = null
    for (let t = from; t <= to; t += 10) {
      w = watchDrain(w, head(t), gate(t), t)
      if (stuckAt === null && stuckMoves(5, w, t) > 0) stuckAt = t
    }
    return { w: w!, stuckAt }
  }

  it('after PUBLISH, moves signed long ago get their minute from the press, and a drain that keeps taking them never turns amber', () => {
    // Kept for an hour behind the shut gate: the watch was running, gate shut.
    const kept = run(null, now - 3600, now, () => 'old-1', () => false)
    expect(kept.stuckAt).toBeNull()
    // PUBLISH opens the gate; the relay takes one every look for three minutes.
    const drain = run(kept.w, now + 10, now + 190, (t) => `m-${t}`)
    expect(drain.stuckAt).toBeNull()
    // Opened and then nothing taken: amber a minute after the press, not at once.
    const none = run(kept.w, now + 10, now + 120, () => 'old-1')
    expect(none.stuckAt).toBe(now + 10 + STUCK_AFTER_S)
  })

  it('a long fluid walk outrunning the relay: the backlog never empties, but the relay keeps taking moves, so it is never stuck', () => {
    // Five minutes of walking: there is always a backlog, its oldest move taken every 10 s.
    expect(run(null, now, now + 300, (t) => `walk-${Math.floor((t - now) / 10)}`).stuckAt).toBeNull()
    // The same walk, the relay taking one only every 50 s: still progress inside each minute.
    expect(run(null, now, now + 300, (t) => `walk-${Math.floor((t - now) / 50)}`).stuckAt).toBeNull()
    // The relay stops taking any: amber a minute after its last.
    expect(run(null, now, now + 300, (t) => (t < now + 100 ? `walk-${t}` : 'walk-stuck')).stuckAt).toBe(now + 100 + STUCK_AFTER_S)
  })

  it('a phone waking with an old move unconfirmed gets a fresh minute, on a load and after a sleep', () => {
    // A load: the watch starts at the first look, whatever the move's age.
    const loaded = run(null, now, now + 50, () => 'signed-yesterday')
    expect(loaded.stuckAt).toBeNull()
    // Asleep for an hour (no ticks), then awake: a fresh minute, not amber at once.
    const awake = watchDrain(loaded.w, 'signed-yesterday', true, now + 3650)
    expect(now + 3650 - (loaded.w.tick) > WAKE_GAP_S).toBe(true)
    expect(stuckMoves(1, awake, now + 3650)).toBe(0)
    expect(run(awake, now + 3660, now + 3800, () => 'signed-yesterday').stuckAt).toBe(now + 3650 + STUCK_AFTER_S)
  })
})

describe('the words', () => {
  const base = { fork: null, fresh: true, own: true, chipState: '' }
  it('state the fact, then the one action; no hint words', () => {
    expect(unpublishedWords(12)).toBe('12 MOVES NOT PUBLISHED')
    expect(unpublishedWords(1)).toBe('1 MOVE NOT PUBLISHED')
    expect(unpublishedWords(1200)).toBe('1,200 MOVES NOT PUBLISHED')
    expect(unpublishedLine(12)).toBe('Nobody else can see your last 12 moves.')
    expect(unpublishedLine(1)).toBe('Nobody else can see your last move.')
    expect(BUILDS_LINE).toBe('Your builds here are only on this device. They go out with your next move.')
    for (const w of [unpublishedWords(3), unpublishedLine(3), BUILDS_LINE]) { expect(w).not.toMatch(/TAP|—|relay|builder key/i) }
  })

  it('kept moves: PUBLISH; moves a relay has not taken: no action, a tap opens the chip; blocks: the cause', () => {
    expect(chainNotice({ ...base, unpub: { moves: 12, canPublish: true, builds: true } })).toMatchObject({ words: '12 MOVES NOT PUBLISHED', act: 'PUBLISH', press: 'publish', tone: 'warn', kind: 'kept' })
    const stuck = chainNotice({ ...base, unpub: { moves: 4, canPublish: false, builds: false } })!
    expect(stuck).toMatchObject({ words: '4 MOVES NOT PUBLISHED', press: 'chip', kind: 'stuck' })
    expect(stuck.act).toBeUndefined()
    expect(chainNotice({ ...base, unpub: { moves: 0, canPublish: false, builds: true } })).toMatchObject({ words: 'BUILDS ONLY ON THIS DEVICE', press: 'chip', kind: 'builds' })
    // In history the chain's own progress is not reported, but this still is.
    expect(chainNotice({ ...base, own: false, unpub: { moves: 12, canPublish: true, builds: false } })).toMatchObject({ kind: 'kept' })
    expect(chainNotice({ ...base, unpub: null })).toBeNull()
  })

  it('the moves a relay has not taken are said once when publishing already says they wait for one', () => {
    const n = (kind: string, rank: number): Notice => ({ words: kind, label: kind, tone: 'warn', Icon: Upload, press: () => {}, rank, kind })
    expect(noticesShown({ chain: n('stuck', 5), publish: n('waiting', 6) }, false).map((x) => x.kind)).toEqual(['waiting'])
    expect(noticesShown({ chain: n('kept', 5), publish: n('waiting', 6) }, false).map((x) => x.kind)).toEqual(['kept', 'waiting'])
  })
})

describe('on the chip, its notice and its panel', () => {
  it('kept moves: the chip goes amber at one size, the notice counts them with PUBLISH, the panel says who cannot see them; out, all of it clears', async () => {
    chainOf(14, 12)
    useCyberspace.setState({ live: true })
    const m = await mount(row())
    const parts = (): string[] => chip(m).children.filter((c): c is Host => typeof c !== 'string').map((c) => `${c.type}.${String(c.props.className ?? '').split(' ')[0]}`)
    expect(amber(m)).toBe(true)
    expect(textOf(chip(m))).toBe('CHAIN')
    expect(notices(m)).toEqual(['12 MOVES NOT PUBLISHEDPUBLISH'])
    expect(byClass(m, 'hudnotice__act').map(textOf)).toEqual(['PUBLISH'])
    const amberParts = parts()
    tap(chip(m)); await settled()
    expect(m.says('Nobody else can see your last 12 moves.')).toBe(true)
    expect(byClass(m, 'liveswitch__publish')).toHaveLength(1)
    // PUBLISH asks the store to publish now: the gate's own request, nothing signed.
    const before = useCyberspace.getState().publishRequest
    tap(byClass(m, 'liveswitch__publish')[0]); await settled()
    expect(useCyberspace.getState().publishRequest).toBe(before + 1)
    // The drain lands every move: the chip, the notice and the panel's lines clear at once.
    allOut(); await settled()
    expect(amber(m)).toBe(false)
    expect(notices(m)).toEqual([])
    expect(m.says('Nobody else can see')).toBe(false)
    expect(byClass(m, 'liveswitch__publish')).toHaveLength(0)
    // Nothing in the chip came or went: only its colour changed.
    expect(parts()).toEqual(amberParts)
    await m.unmount()
  })

  it('moves the relay has not taken for a minute, with the gate open: quiet at first however old, then amber, counted, no PUBLISH; clears when they land', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
    chainOf(5, 3, 3600)
    useCyberspace.setState({ live: true })
    useReleaseGate.setState({ open: true })
    const m = await mount(row())
    // Signed an hour ago, but the relay has had no minute yet on this page: nothing said.
    expect(amber(m)).toBe(false)
    expect(notices(m)).toEqual([])
    // A minute and more with none taken (the chip's clock ticks every 10 s).
    vi.advanceTimersByTime((STUCK_AFTER_S + 10) * 1000); await settled()
    expect(amber(m)).toBe(true)
    expect(notices(m)).toEqual(['3 MOVES NOT PUBLISHED'])
    tap(chip(m)); await settled()
    expect(m.says('Nobody else can see your last 3 moves.')).toBe(true)
    expect(byClass(m, 'liveswitch__publish')).toHaveLength(0)
    allOut(); await settled()
    expect(amber(m)).toBe(false)
    expect(notices(m)).toEqual([])
    await m.unmount()
    } finally { vi.useRealTimers() }
  })

  it('a move on its way (the gate open, signed a moment ago) says nothing: no flicker on every hop', async () => {
    chainOf(5, 1, 1)
    useCyberspace.setState({ live: true })
    useReleaseGate.setState({ open: true })
    const m = await mount(row())
    expect(amber(m)).toBe(false)
    expect(notices(m)).toEqual([])
    await m.unmount()
  })

  it('blocks waiting for the builder key: amber, BUILDS ONLY ON THIS DEVICE, the cause in the panel; clears once named', async () => {
    chainOf(3, 0)
    useCyberspace.setState({ live: true })
    useShare.setState({ unnamed: ME })
    const m = await mount(row())
    expect(amber(m)).toBe(true)
    expect(notices(m)).toEqual(['BUILDS ONLY ON THIS DEVICE'])
    tap(chip(m)); await settled()
    expect(m.says(BUILDS_LINE)).toBe(true)
    expect(byClass(m, 'liveswitch__publish')).toHaveLength(0)
    useShare.setState({ unnamed: null }); await settled()
    expect(amber(m)).toBe(false)
    expect(notices(m)).toEqual([])
    expect(m.says('Your builds here')).toBe(false)
    await m.unmount()
  })

  it('blocks waiting for another identity\'s key say nothing for this one', async () => {
    chainOf(3, 0)
    useCyberspace.setState({ live: true })
    useShare.setState({ unnamed: 'b'.repeat(64) })
    const m = await mount(row())
    expect(amber(m)).toBe(false)
    expect(notices(m)).toEqual([])
    await m.unmount()
  })

  it('kept moves and blocks together: one notice (the moves, whose PUBLISH may name the key), both lines in the panel', async () => {
    chainOf(4, 2)
    useCyberspace.setState({ live: true })
    useShare.setState({ unnamed: ME })
    const m = await mount(row())
    expect(notices(m)).toEqual(['2 MOVES NOT PUBLISHEDPUBLISH'])
    tap(chip(m)); await settled()
    expect(m.says('Nobody else can see your last 2 moves.')).toBe(true)
    expect(m.says(BUILDS_LINE)).toBe(true)
    expect(byClass(m, 'liveswitch__publish')).toHaveLength(1)
    await m.unmount()
  })

  it('never while LOCAL, never where quiet (tutorial, /demo, TV), never on someone else\'s chain', async () => {
    chainOf(14, 12)
    useShare.setState({ unnamed: ME })
    const local = await mount(row())
    expect(amber(local)).toBe(false)
    expect(notices(local)).toEqual([])
    await local.unmount()

    useCyberspace.setState({ live: true })
    const quiet = await mount(row({ quiet: true }))
    expect(amber(quiet)).toBe(false)
    expect(notices(quiet)).toEqual([])
    tap(chip(quiet)); await settled()
    expect(quiet.says('Nobody else can see')).toBe(false)
    await quiet.unmount()
    useChainUi.setState({ explorerOpen: false })

    useCyberspace.setState({ spectate: { pubkey: 'b'.repeat(64) } as never })
    const theirs = await mount(row())
    expect(amber(theirs)).toBe(false)
    expect(notices(theirs).some((w) => w.includes('NOT PUBLISHED'))).toBe(false)
    await theirs.unmount()
  })
})
