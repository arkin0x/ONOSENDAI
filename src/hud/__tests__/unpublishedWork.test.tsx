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
import { ChainExplorer, STUCK_AFTER_S, chainNotice, stuckMoves, unpublishedOf, unpublishedWords } from '../ChainExplorer'
import { buildsLine, unpublishedLine } from '../LiveSwitch'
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

  it('moves waiting with the gate open count once the oldest has waited a minute, and never over a more pressing chip state', () => {
    expect(stuckMoves(3, now - 5, now)).toBe(0)
    expect(stuckMoves(3, now - STUCK_AFTER_S, now)).toBe(3)
    expect(stuckMoves(0, null, now)).toBe(0)
    expect(unpublishedOf({ live: true, chipState: '', stuck: 3 })).toEqual({ moves: 3, canPublish: false, builds: false })
    expect(unpublishedOf({ live: true, chipState: 'catching:1:4:', stuck: 3 })).toBeNull()
    expect(unpublishedOf({ live: true, chipState: 'unchecked', stuck: 3 })).toBeNull()
  })

  it('blocks waiting only for the builder key, alone or beside kept moves', () => {
    expect(unpublishedOf({ live: true, chipState: '', builds: true })).toEqual({ moves: 0, canPublish: false, builds: true })
    expect(unpublishedOf({ live: true, chipState: 'kept:2', builds: true })).toEqual({ moves: 2, canPublish: true, builds: true })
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
    expect(buildsLine(true)).toBe("Your builds here are only on this device. Your builder key isn't on the relay yet.")
    expect(buildsLine(false)).toBe("Your builds here are only on this device. Your builder key isn't on the relay yet. It goes out with your next move.")
    for (const w of [unpublishedWords(3), unpublishedLine(3), buildsLine(false)]) { expect(w).not.toMatch(/TAP|—/i) }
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

  it('moves the relay has not taken for a minute, with the gate open: amber, counted, no PUBLISH; clears when they land', async () => {
    chainOf(5, 3, STUCK_AFTER_S + 5)
    useCyberspace.setState({ live: true })
    useReleaseGate.setState({ open: true })
    const m = await mount(row())
    expect(amber(m)).toBe(true)
    expect(notices(m)).toEqual(['3 MOVES NOT PUBLISHED'])
    tap(chip(m)); await settled()
    expect(m.says('Nobody else can see your last 3 moves.')).toBe(true)
    expect(byClass(m, 'liveswitch__publish')).toHaveLength(0)
    allOut(); await settled()
    expect(amber(m)).toBe(false)
    expect(notices(m)).toEqual([])
    await m.unmount()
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
    expect(m.says(buildsLine(false))).toBe(true)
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
    expect(m.says(buildsLine(true))).toBe(true)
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
