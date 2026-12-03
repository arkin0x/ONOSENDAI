/**
 * statusRow.test.tsx - the status row at the top left (owner, 2026-12-03:
 * the decluttered phone, unified-inventory/PROPOSAL-v2.1.md "build it as
 * mocked"): the chain chip with its bar and LIVE dot, NEARBY and who is here
 * beside it, notices under it, LOCAL and LIVE in the open chip, HYPERSPACE
 * READY only for a few seconds, and the fold that takes all of it.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
// The going-LIVE question is a portal: drawn in place here.
// Nothing here may reach a relay, and the explorer's comment count is not this file's.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../hooks/useSocial', () => ({ useActionComments: () => ({ comments: [], loading: false, refresh: () => {} }) }))
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (el: unknown) => el }))

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { ChainExplorer, chainNotice, chipFace } from '../ChainExplorer'
import { GO_LIVE_BODY, LIVE_LINE, LiveSwitch, keptLine } from '../LiveSwitch'
import { GO_LIVE_BODY as PAD_GO_LIVE_BODY } from '../TouchControls'
import { READY_NOTICE_MS, scrubChipShown } from '../LineScrubber'
import { useCyberspace } from '../../store/useCyberspace'
import { useChainUi } from '../../store/useChainUi'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined }

const spawn = { id: 'e'.repeat(64), pubkey: 'a'.repeat(64), createdAt: 1_700_000_000, type: 'spawn', name: 'spawn', role: 'spawn', coordHex: 'c'.repeat(64), position: { x: 1n, y: 2n, z: 3n }, plane: 0, prevCoordHex: null, genesisId: null, previousId: null, proofHash: null, sector: '0-0-0' }
const realChain = useCyberspace.getState().focusChain
const chainOf = (n: number): void => {
  const chain = Array.from({ length: n }, (_, i) => ({ ...spawn, id: i.toString(16).padStart(64, '0') }))
  useCyberspace.setState({ focusChain: () => chain as unknown as ReturnType<typeof realChain>, events: [] })
}
const byClass = (m: Mounted, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))
const tap = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {} }) }

afterEach(() => {
  useCyberspace.setState({ focusChain: realChain, events: [], spectate: null, exploreIndex: null, forkNotice: null, live: false, walking: false })
  useChainUi.setState({ explorerOpen: false })
})

describe('the chain chip\'s face', () => {
  it('is cyan and full at the head, amber and part full in history', () => {
    expect(chipFace('', true, 1)).toEqual({ fill: 1, tone: 'ok' })
    expect(chipFace('', false, 0.25)).toEqual({ fill: 0.25, tone: 'history' })
  })

  it('fills amber as far as a catch-up has got, half when the relay could not count', () => {
    expect(chipFace('catching:168:400:60', true, 1)).toEqual({ fill: 0.42, tone: 'sync' })
    expect(chipFace('catching:168::', true, 1)).toEqual({ fill: 0.5, tone: 'sync' })
    expect(chipFace('verifying', true, 1).tone).toBe('sync')
    expect(chipFace('loading:900', true, 1).tone).toBe('sync')
    expect(chipFace('unchecked', true, 1).tone).toBe('bad')
    // Someone else's chain: its own state is not yours to colour.
    expect(chipFace('catching:1:4:', false, 1).tone).toBe('ok')
  })
})

describe('the chain\'s notices under the row', () => {
  const base = { fork: null, fresh: true, own: true }
  it('say nothing in the steady states, LOCAL\'s kept moves included (the dot and the open chip say those)', () => {
    expect(chainNotice({ ...base, chipState: '' })).toBeNull()
    expect(chainNotice({ ...base, chipState: 'local:3' })).toBeNull()
  })

  it('say what the chip said, each in its colour, with what a tap does', () => {
    const catching = chainNotice({ ...base, chipState: 'catching:168:400:60' })!
    expect(catching).toMatchObject({ words: 'CATCHING UP 168 / 400 · 1 MIN LEFT', tone: 'warn', press: 'chip' })
    expect(chainNotice({ ...base, chipState: 'unchecked' })).toMatchObject({ words: 'CHAIN NOT CHECKED', tone: 'bad' })
    expect(chainNotice({ ...base, chipState: 'kept:2' })).toMatchObject({ words: '2 KEPT HERE: PUBLISH', press: 'publish' })
    const dropped = chainNotice({ ...base, fork: { adopted: 0, dropped: 2, replaced: false, at: 1 } as never, chipState: '' })!
    expect(dropped).toMatchObject({ words: '2 ACTIONS DROPPED', tone: 'bad', press: 'fork' })
    // An adoption is said for a while, then it goes (fresh).
    const adopted = { adopted: 3, dropped: 0, replaced: false, at: 1 } as never
    expect(chainNotice({ ...base, fork: adopted, chipState: '' })).toMatchObject({ tone: 'info' })
    expect(chainNotice({ ...base, fork: adopted, fresh: false, chipState: '' })).toBeNull()
  })
})

describe('the chip in the row: one size in every state', () => {
  it('always CHAIN, its bar, the dot and the chevron: a state change paints, nothing beside it moves', async () => {
    chainOf(4)
    const m = await mount(createElement(ChainExplorer, { beside: createElement('i', { className: 'beside' }) }))
    const chip = (): Host => byClass(m, 'explorer__toggle--compact')[0]
    const parts = (): string[] => chip().children.filter((c): c is Host => typeof c !== 'string').map((c) => `${c.type}.${String(c.props.className ?? '').split(' ')[0]}`)
    const steady = parts()
    expect(textOf(chip())).toBe('CHAIN')
    // NEARBY and who is here stand in the same row, after the chip.
    const row = byClass(m, 'statusrow')[0]
    expect(row.children.some((c) => typeof c !== 'string' && c.props.className === 'beside')).toBe(true)
    // History: the bar part full, the words the same.
    useCyberspace.setState({ exploreIndex: 1 }); await settled()
    expect(parts()).toEqual(steady)
    expect(textOf(chip())).toBe('CHAIN')
    expect(String(chip().props.className)).toContain('is-history')
    useCyberspace.setState({ exploreIndex: null }); await settled()
    // A fold from another device: a notice under the row, the chip unchanged.
    useCyberspace.setState({ forkNotice: { adopted: 0, dropped: 2, replaced: false, at: 1 } as never }); await settled()
    expect(parts()).toEqual(steady)
    expect(byClass(m, 'hudnotice')).toHaveLength(1)
    expect(textOf(byClass(m, 'hudnotice')[0])).toContain('2 ACTIONS DROPPED')
    await m.unmount()
  })

  it('wears the LIVE dot: green LIVE, grey with a slash LOCAL', async () => {
    chainOf(2)
    useCyberspace.setState({ live: true })
    const m = await mount(createElement(ChainExplorer))
    expect(byClass(m, 'livedot')[0].props.className).toBe('livedot livedot--live')
    expect(byClass(m, 'livedot')[0].props['aria-label']).toBe('LIVE')
    useCyberspace.setState({ live: false }); await settled()
    expect(byClass(m, 'livedot')[0].props.className).toBe('livedot livedot--local')
    await m.unmount()
  })

  it('opens the explorer with LOCAL and LIVE at its top and the counts the chip no longer prints', async () => {
    chainOf(3)
    const m = await mount(createElement(ChainExplorer))
    tap(byClass(m, 'explorer__toggle--compact')[0])
    await settled()
    expect(m.says('WHO SEES WHAT YOU DO')).toBe(true)
    expect(m.says('3 / 3')).toBe(true)
    await m.unmount()
  })

  it('opens LOCAL and LIVE even before there is a chain of your own', async () => {
    chainOf(0)
    const m = await mount(createElement(ChainExplorer))
    tap(byClass(m, 'explorer__toggle--compact')[0])
    await settled()
    expect(byClass(m, 'liveswitch')).toHaveLength(1)
    await m.unmount()
  })
})

describe('LOCAL and LIVE in the open chip', () => {
  const opt = (m: Mounted, which: 'local' | 'live'): Host => byClass(m, `liveswitch__opt--${which}`)[0]
  it('going LIVE asks first, with his words unchanged; CANCEL leaves LOCAL', async () => {
    const m = await mount(createElement(LiveSwitch))
    expect(opt(m, 'local').props['aria-pressed']).toBe(true)
    expect(m.says(LIVE_LINE.local)).toBe(true)
    tap(opt(m, 'live'))
    await settled()
    expect(useCyberspace.getState().live).toBe(false)
    expect(m.says('SWITCH TO LIVE')).toBe(true)
    await m.press('CANCEL')
    expect(useCyberspace.getState().live).toBe(false)
    tap(opt(m, 'live'))
    await settled()
    await m.press('SWITCH TO LIVE')
    expect(useCyberspace.getState().live).toBe(true)
    await m.unmount()
  })

  it('going LOCAL needs no question', async () => {
    useCyberspace.setState({ live: true })
    const m = await mount(createElement(LiveSwitch))
    tap(opt(m, 'local'))
    await settled()
    expect(useCyberspace.getState().live).toBe(false)
    expect(m.says('SWITCH TO LIVE')).toBe(false)
    await m.unmount()
  })

  it('counts the moves kept on this device while LOCAL; the tour still reads the same words', async () => {
    expect(keptLine(0)).toBe('')
    expect(keptLine(1)).toBe('1 move kept on this device')
    expect(keptLine(1200)).toBe('1,200 moves kept on this device')
    expect(PAD_GO_LIVE_BODY).toBe(GO_LIVE_BODY)
    expect(GO_LIVE_BODY).toContain('Switch to LIVE now?')
  })
})

describe('HYPERSPACE READY is a notice for a few seconds', () => {
  it('shows while open, while a destination is set, and for a few seconds after the line turns ready; never while syncing', () => {
    const t = 1_000_000
    expect(scrubChipShown(false, null, true, t, t + 100)).toBe(true)
    expect(scrubChipShown(false, null, true, t, t + READY_NOTICE_MS + 1)).toBe(false)
    expect(scrubChipShown(false, 105, true, t, t + 60_000)).toBe(true)
    expect(scrubChipShown(true, null, true, t, t + 60_000)).toBe(true)
    expect(scrubChipShown(false, null, false, null, t)).toBe(false)
  })
})

describe('the fold takes the row, the notices and the toasts, and stays under everything', () => {
  const app = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8')
  it('renders the row inside the stack the fold unmounts, and the arrow after it, on its own line', () => {
    const stack = app.indexOf("{chipPhase !== 'hidden' && <InstrumentStack groups={{")
    const row = app.indexOf('row: tutorialActive', stack)
    const status = app.indexOf('status: tutorialActive', stack)
    const toast = app.indexOf('toast: <>', stack)
    const fold = app.indexOf('{foldOffered && <ChipFold', stack)
    expect(stack).toBeGreaterThan(-1)
    for (const at of [row, status, toast]) expect(at).toBeGreaterThan(stack)
    expect(fold).toBeGreaterThan(toast)
    // The row's chip and its neighbours are the stack's, not drawn anywhere else.
    expect(app.match(/<NearbyChip \/>/g)?.length).toBe(3)
    expect(app.match(/<PresenceChip \/>/g)?.length).toBe(1)
  })
})
