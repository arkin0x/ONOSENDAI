/**
 * pinnedBlueprint.test.tsx: one blueprint pinned from BAG > BLUEPRINTS, shown and hidden with ` or the button left of
 * BAG (owner, 2026-12-17; store/pinnedBlueprint.ts, hud/blueprint/PinnedBlueprint.tsx, terrain/TerrainDock.tsx
 * DockPinned). PIN pins, another PIN replaces it, UNPIN clears it; ` toggles the sheet itself, never while typing (CHAT's
 * box); the sheet opens exactly where it was scrolled; an archived or deleted card takes the pin with it; the button is
 * there only while something is pinned. Mounted with no DOM: the strip's scroll box is a record the test fills in.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../blueprint/BlueprintModel', async () => {
  const { createElement } = await import('react')
  return { BlueprintModel: ({ label }: { label?: string }) => createElement('i', { 'data-model': label ?? '' }) }
})

import { createElement } from 'react'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { recordTemplate, sheetShape, type Arrangement, type Sheet } from '../../lib/blueprint/format'
import { makerSecret } from '../../lib/blueprint/make'
import { SEEN_SINCE } from '../../lib/itemsSeen'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { pinBlueprint, pinnedList, togglePinned, unpinBlueprint, usePinnedBlueprint } from '../../store/pinnedBlueprint'
import { BlueprintRow, cardViews } from '../blueprint/BlueprintsModal'
import { PinnedBlueprint } from '../blueprint/PinnedBlueprint'
import { DockPinned } from '../../terrain/TerrainDock'
import { useEscape } from '../../hooks/useEscape'
import { useTerrain } from '../../store/useTerrain'

const ARR: Arrangement = { size: [2, 1, 1], cells: Uint16Array.from([1, 42]) }
let me = ''
let sk: Uint8Array = new Uint8Array()
let was = useCyberspace.getState().identity

function made(title: string, held: number, extra: Partial<BlueprintCard> = {}): BlueprintCard {
  const sheet: Sheet = { ...sheetShape(ARR, (i) => i === 1), lock: 'standard', prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  const rec = finalizeEvent(recordTemplate({ lookup: held.toString(16).padStart(64, '0'), sheet, sealed: 'AAAA', title, createdAt: SEEN_SINCE }), sk) as NostrEvent
  return { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source: 'made', at: held, secret: makerSecret(ARR, new Uint8Array(32)), ...extra }
}

/** Cards held and read for `me`, as useBlueprints.load leaves them. */
function hold(cards: BlueprintCard[]): void {
  useBlueprints.setState({ owner: me, loadedFor: me, cards, toys: [], fresh: new Set() })
}

/** A window whose keydown listeners the test fires (window is globalThis here). */
type Listener = (e: KeyboardEvent) => void
const keyListeners = new Set<Listener>()
const w = globalThis as unknown as { addEventListener?: unknown; removeEventListener?: unknown }
const hadAdd = w.addEventListener
const hadRemove = w.removeEventListener
function key(code: string, extra: Partial<KeyboardEvent> & { target?: unknown } = {}): { prevented: boolean } {
  const out = { prevented: false }
  const e = { code, key: code === 'Backquote' ? '`' : code, repeat: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, target: null, preventDefault: () => { out.prevented = true }, stopImmediatePropagation: () => {}, ...extra } as unknown as KeyboardEvent
  for (const f of [...keyListeners]) f(e)
  return out
}

const sheetOf = (m: Mounted): Host | undefined => m.all().find((h) => h.props.role === 'dialog' && String(h.props['aria-label']).startsWith('Examine blueprint'))
const stripOf = (m: Mounted): Host & { scrollLeft: number; scrollTop: number } => m.all().find((h) => /^bp-ex__wrap( |$)/.test(String(h.props.className))) as Host & { scrollLeft: number; scrollTop: number }
const buttonIn = (m: Mounted, words: string): Host | undefined => m.all().find((n) => n.type === 'button' && textOf(n) === words)
const press = async (h: Host): Promise<void> => { (h.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } }); await settled() }

beforeEach(async () => {
  ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()
  was = useCyberspace.getState().identity
  sk = generateSecretKey()
  me = getPublicKey(sk)
  useCyberspace.setState({ identity: { ...was, pubkey: me }, live: false })
  w.addEventListener = (t: string, f: Listener) => { if (t === 'keydown') keyListeners.add(f) }
  w.removeEventListener = (t: string, f: Listener) => { if (t === 'keydown') keyListeners.delete(f) }
  await pinnedList.setOwner(me)
  await pinnedList.flush()
})
afterEach(() => {
  unpinBlueprint()
  useBlueprints.setState({ cards: [], toys: [], loadedFor: '' })
  useCyberspace.setState({ identity: was })
  keyListeners.clear()
  w.addEventListener = hadAdd
  w.removeEventListener = hadRemove
})

describe('PIN in BAG > BLUEPRINTS', () => {
  it('pins one; another PIN replaces it; UNPIN clears it; the pinned row says PINNED', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    const b = made('Bridge', SEEN_SINCE + 2)
    hold([b, a])
    const ra = await mount(createElement(BlueprintRow, { card: a, views: cardViews(a)! }))
    const rb = await mount(createElement(BlueprintRow, { card: b, views: cardViews(b)! }))
    await press(buttonIn(ra, 'PIN')!)
    expect(usePinnedBlueprint.getState().rowKey).toBe(a.rowKey)
    expect(ra.says('PINNED')).toBe(true)
    expect(buttonIn(ra, 'UNPIN')?.props['aria-pressed']).toBe(true)
    await press(buttonIn(rb, 'PIN')!)
    expect(usePinnedBlueprint.getState().rowKey).toBe(b.rowKey)
    expect(buttonIn(ra, 'PIN')).toBeDefined()
    expect(ra.says('PINNED')).toBe(false)
    await press(buttonIn(rb, 'UNPIN')!)
    expect(usePinnedBlueprint.getState().rowKey).toBe('')
    await ra.unmount()
    await rb.unmount()
  })

  it('an archived card has no PIN', async () => {
    const a = made('Arch', SEEN_SINCE + 1, { archived: SEEN_SINCE + 5 })
    hold([a])
    const r = await mount(createElement(BlueprintRow, { card: a, views: cardViews(a)! }))
    expect(buttonIn(r, 'PIN')).toBeUndefined()
    await r.unmount()
  })

  it('is this identity\'s own, on this device: read back for it, and not another identity\'s', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    pinBlueprint(a.rowKey)
    await pinnedList.flush()
    const mine = me
    await pinnedList.setOwner(getPublicKey(generateSecretKey()))
    await pinnedList.flush()
    expect(usePinnedBlueprint.getState().rowKey).toBe('')
    await pinnedList.setOwner(mine)
    await pinnedList.flush()
    expect(usePinnedBlueprint.getState()).toMatchObject({ owner: mine, rowKey: a.rowKey })
  })
})

describe('the pin clears itself', () => {
  it('when the pinned card is archived', () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    pinBlueprint(a.rowKey)
    useBlueprints.getState().archive(a.rowKey, true)
    expect(usePinnedBlueprint.getState().rowKey).toBe('')
  })

  it('when the pinned card is deleted', () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    pinBlueprint(a.rowKey)
    // Deleting needs it archived first, which already clears the pin; a card gone by any other way clears it too.
    usePinnedBlueprint.setState({ rowKey: a.rowKey })
    hold([])
    expect(usePinnedBlueprint.getState().rowKey).toBe('')
  })

  it('never from cards not read yet (a switch shows none at first)', () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    pinBlueprint(a.rowKey)
    useBlueprints.setState({ loadedFor: '', cards: [] })
    expect(usePinnedBlueprint.getState().rowKey).toBe(a.rowKey)
  })
})

describe('` and the button left of BAG', () => {
  it('` shows the pinned sheet and hides it again', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    pinBlueprint(a.rowKey)
    const m = await mount(createElement(PinnedBlueprint))
    expect(sheetOf(m)).toBeUndefined()
    expect(key('Backquote').prevented).toBe(true)
    await settled()
    expect(String(sheetOf(m)?.props['aria-label'])).toBe('Examine blueprint Arch')
    key('Backquote')
    await settled()
    expect(sheetOf(m)).toBeUndefined()
    await m.unmount()
  })

  it('` is left alone in CHAT\'s box or any field, with a modifier, and with nothing pinned', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    const m = await mount(createElement(PinnedBlueprint))
    expect(key('Backquote').prevented).toBe(false)
    pinBlueprint(a.rowKey)
    const field = { closest: (sel: string) => (sel.includes('textarea') ? {} : null) }
    expect(key('Backquote', { target: field } as never).prevented).toBe(false)
    expect(key('Backquote', { ctrlKey: true }).prevented).toBe(false)
    await settled()
    expect(sheetOf(m)).toBeUndefined()
    expect(usePinnedBlueprint.getState().open).toBe(false)
    await m.unmount()
  })

  it('the button is there only while a blueprint is pinned, and toggles the sheet', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    const sheet = await mount(createElement(PinnedBlueprint))
    const dock = await mount(createElement(DockPinned))
    const btn = (): Host | undefined => dock.all().find((h) => /terraindock__btn--pinned/.test(String(h.props.className)))
    expect(btn()).toBeUndefined()
    pinBlueprint(a.rowKey)
    await settled()
    expect(btn()?.props['aria-pressed']).toBe(false)
    await press(btn()!)
    expect(sheetOf(sheet)).toBeDefined()
    expect(btn()?.props['aria-pressed']).toBe(true)
    await press(btn()!)
    expect(sheetOf(sheet)).toBeUndefined()
    unpinBlueprint()
    await settled()
    expect(btn()).toBeUndefined()
    await sheet.unmount()
    await dock.unmount()
  })
})

/** A window on the modal layer, as SecretModal or another EXAMINE registers (hooks/useEscape). */
function OtherModal(): null {
  useEscape('modal', true, () => {})
  return null
}

describe('` never opens over another window', () => {
  it('over another modal it does nothing and leaves the key alone; over the bag alone it opens', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    pinBlueprint(a.rowKey)
    const m = await mount(createElement(PinnedBlueprint))
    const other = await mount(createElement(OtherModal))
    expect(key('Backquote').prevented).toBe(false)
    await settled()
    expect(sheetOf(m)).toBeUndefined()
    // The bag is on the modal layer too. Open, with another window over it: two windows, and nothing opens.
    useTerrain.setState({ sheet: true })
    const bag = await mount(createElement(OtherModal))
    expect(key('Backquote').prevented).toBe(false)
    // The bag alone: the sheet comes up over it.
    await other.unmount()
    expect(key('Backquote').prevented).toBe(true)
    await settled()
    expect(sheetOf(m)).toBeDefined()
    // Up, ` always puts it away.
    key('Backquote')
    await settled()
    expect(sheetOf(m)).toBeUndefined()
    useTerrain.setState({ sheet: false })
    await bag.unmount()
    await m.unmount()
  })
})

describe('the sheet keeps its view', () => {
  it('your own blueprint switched to MAKER reopens in MAKER; a new pin opens as a finder sees it', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    const b = made('Bridge', SEEN_SINCE + 2)
    hold([b, a])
    pinBlueprint(a.rowKey)
    const m = await mount(createElement(PinnedBlueprint))
    togglePinned()
    await settled()
    expect(sheetOf(m)?.props['data-as']).toBe('finder')
    await m.press(/MAKER:/)
    expect(sheetOf(m)?.props['data-as']).toBe('maker')
    togglePinned()
    await settled()
    togglePinned()
    await settled()
    expect(sheetOf(m)?.props['data-as']).toBe('maker')
    togglePinned()
    pinBlueprint(b.rowKey)
    togglePinned()
    await settled()
    expect(sheetOf(m)?.props['data-as']).toBe('finder')
    await m.unmount()
  })
})

describe('the sheet keeps its scroll', () => {
  it('closed and opened again, it lands exactly where it was, left and top', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    hold([a])
    pinBlueprint(a.rowKey)
    const m = await mount(createElement(PinnedBlueprint))
    togglePinned()
    await settled()
    const strip = stripOf(m)
    Object.assign(strip, { scrollLeft: 1234, scrollTop: 56, clientWidth: 680, scrollWidth: 2400 })
    ;(strip.props.onScroll as () => void)()
    togglePinned()
    await settled()
    expect(sheetOf(m)).toBeUndefined()
    togglePinned()
    await settled()
    const again = stripOf(m)
    expect(again).not.toBe(strip)
    expect({ left: again.scrollLeft, top: again.scrollTop }).toEqual({ left: 1234, top: 56 })
    await m.unmount()
  })

  it('a new pin opens at its start', async () => {
    const a = made('Arch', SEEN_SINCE + 1)
    const b = made('Bridge', SEEN_SINCE + 2)
    hold([b, a])
    pinBlueprint(a.rowKey)
    usePinnedBlueprint.setState({ scroll: { left: 900, top: 0 } })
    pinBlueprint(b.rowKey)
    expect(usePinnedBlueprint.getState().scroll).toBeNull()
  })
})
