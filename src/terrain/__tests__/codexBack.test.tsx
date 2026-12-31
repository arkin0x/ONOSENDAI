/**
 * codexBack.test.tsx - back to the CODEX from what one of its rows showed in the world (terrain/codexBack.ts,
 * hud/CodexBackButton.tsx; owner, 2026-12-27): a WELLS row's VIEW WELL and ORBIT leave CODEX up while their VIEW lasts,
 * and CODEX, Escape or the device's back open the CODEX again on the same section, its list scrolled where it was, the
 * sprite card that was open over it open again. The same buttons from the gravity chip leave nothing; the VIEW ending
 * any other way lets the way back go, and its history entry with it. Nothing is published.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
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

const published = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  publish: vi.fn(async () => { published.n++; return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../store/codexFinds', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../store/codexFinds')>()), readCodexFinds: vi.fn(async () => {}) }))
vi.mock('../../store/codexPinsLive', () => ({ startCodexPins: () => {} }))
vi.mock('../../store/miningStats', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../store/miningStats')>()), nudgeMining: vi.fn() }))

import { createElement } from 'react'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { BagCodex, resetCodexSection } from '../BagCodex'
import { CodexWells } from '../BagCodexWells'
import { backToCodex, codexPlace, keepCodexPlace, onCodexPop, resetCodexBack, setCodexHistoryForTest, useCodexBack, type CodexHistory } from '../codexBack'
import { useBagOpen } from '../bagOpen'
import { CodexBackButton } from '../../hud/CodexBackButton'
import { FocusBar } from '../../hud/FocusBar'
import { openSpriteCard, useSpriteCard } from '../../hud/spriteOffer'
import { escapeTop } from '../../hooks/useEscape'
import { useCyberspace } from '../../store/useCyberspace'
import { useTerrain } from '../../store/useTerrain'
import { useTutorial } from '../../store/useTutorial'
import { useWildWells } from '../../store/useWildWells'
import { useWildWatch, checkWildHere } from '../../store/wildWatch'
import { orbitLabel, useWildOrbit } from '../../store/wildOrbit'
import { setWildClockForTest } from '../../store/wildClock'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { TIERS, T0_MS, wellOf, type WildWell } from '../../lib/wildWells/wildWells'
import { WILD_WATCH_PREFIX, wildCentreAt, wildHomeAt, wildSizeWords } from '../../lib/wildWells/watch'
import { homeLabel } from '../BagCodexWells'

const NOW = T0_MS + 555_000_000_000
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

function firstWell(): WildWell {
  const n = BigInt(TIERS[0].n)
  for (let i = 0; i < 40000; i++) {
    const w = wellOf(0, (300_000n + BigInt(i)) << n, 77n << n, (400_000n + BigInt(i % 7)) << n, 0)
    if (w && !w.pair) return w
  }
  throw new Error('no well')
}
const well = firstWell()
const me = (): string => useCyberspace.getState().identity.pubkey
const wellLabel = `${wildSizeWords(well)} wild well`.toUpperCase()
const was = { cursor: useCyberspace.getState().cursor, plane: useCyberspace.getState().plane, focus: useCyberspace.getState().focus }

const classed = (m: { all: () => Host[] }, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))

/**
 * A history of its own, as a browser's: entries and where you are among them; a push drops what was ahead; back() lands
 * a moment later, on the entry before the one current when it was asked, its popstate then.
 */
interface FakeHistory extends CodexHistory { stack: unknown[]; at: number; pops: number; hold: boolean; held: Array<() => void>; land: () => void }
function fakeHistory(): FakeHistory {
  const h = {
    stack: [{ other: 1 }] as unknown[],
    at: 0,
    pops: 0,
    /** Held: a back() lands only when the test says (land), as a slow one would. */
    hold: false,
    held: [] as Array<() => void>,
    get state() { return h.stack[h.at] },
    pushState(state: unknown) { h.stack = h.stack.slice(0, h.at + 1); h.stack.push(state); h.at++ },
    back() {
      const to = h.at - 1
      if (to < 0) return
      const lands = (): void => { h.at = to; h.pops++; onCodexPop() }
      if (h.hold) h.held.push(lands)
      else setTimeout(lands, 0)
    },
    land() { for (const f of h.held.splice(0)) f() },
  }
  return h as unknown as FakeHistory
}

/** You beside the well, watching it, the bag open on the CODEX's WELLS, its list scrolled down. */
async function openOnWells(scroll: number): Promise<Awaited<ReturnType<typeof mount>>> {
  useCyberspace.setState({ cursor: wildCentreAt(well, NOW), plane: well.plane, focus: null })
  useWildWells.setState({ wells: [well] })
  checkWildHere()
  useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
  localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
  useBagOpen.setState({ tab: 'codex' })
  useTerrain.setState({ sheet: true })
  const m = await mount(createElement(BagCodex))
  await m.press('WELLS'); await settle()
  const list = classed(m, 'codex__scroll--wells')[0] as Host & { scrollTop?: number }
  expect(list).toBeDefined()
  list.scrollTop = scroll
  return m
}

let history: FakeHistory
beforeEach(() => {
  published.n = 0
  setWildWellsSwitchForTest(true)
  setWildClockForTest(() => NOW)
  useTutorial.setState({ active: false })
  useWildWatch.setState({ owner: '', record: { v: 1, watched: {} } })
  localStorage.clear()
  resetCodexSection()
  resetCodexBack()
  history = fakeHistory()
  setCodexHistoryForTest(history)
})
afterEach(() => {
  resetCodexBack()
  setCodexHistoryForTest(undefined)
  useTerrain.setState({ sheet: false })
  useSpriteCard.setState({ id: null, stir: undefined })
  useWildWells.setState({ wells: [] })
  useWildOrbit.setState({ shown: null })
  useCyberspace.setState({ cursor: was.cursor, plane: was.plane, focus: was.focus })
  setWildWellsSwitchForTest(null)
  setWildClockForTest(null)
})

describe('VIEW WELL from the CODEX, and back', () => {
  it('the row says VIEW WELL, as a sprite card says VIEW SPRITE', async () => {
    const m = await openOnWells(0)
    const row = classed(m, 'codexwatch__row--well')[0]
    expect(m.buttons(/VIEW WELL|VIEW HOME|ORBIT|UNWATCH/).map(textOf)).toEqual(['VIEW WELL', 'VIEW HOME', 'ORBIT', 'UNWATCH'])
    expect(textOf(row)).not.toContain('ROUTE')
    const view = m.buttons('VIEW WELL')[0]
    expect(String(view.props.className).split(' ')).toEqual(['spritecard__view', 'chamfered'])
    await m.unmount()
  })

  it('CODEX while its VIEW is up; pressed, the VIEW ends and the CODEX opens on WELLS, its list where it was', async () => {
    const m = await openOnWells(240)
    const back = await mount(createElement(CodexBackButton))
    expect(back.buttons(/./)).toHaveLength(0)
    await m.press('VIEW WELL'); await settle()
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useCyberspace.getState().focus?.label).toBe(wellLabel)
    expect(useCodexBack.getState().back).toMatchObject({ section: 'wells', scroll: 240, outer: 0, card: null, label: wellLabel })
    // One bordered button, lucide's arrow and CODEX, no other words.
    const btn = back.buttons(/./)
    expect(btn.map(textOf)).toEqual(['CODEX'])
    expect(String(btn[0].props.className).split(' ')).toEqual(expect.arrayContaining(['spritecard__view', 'chamfered', 'codexback']))
    await m.unmount()
    resetCodexSection()
    await back.press('CODEX'); await settle()
    expect(useCodexBack.getState().back).toBeNull()
    expect(useCyberspace.getState().focus?.label).not.toBe(wellLabel)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('codex')
    // The bag's CODEX as it opens: WELLS, not the GROUND it would open on, its list scrolled where it was.
    const again = await mount(createElement(BagCodex))
    const list = classed(again, 'codex__scroll--wells')[0] as Host & { scrollTop?: number }
    expect(list).toBeDefined()
    expect(list.scrollTop).toBe(240)
    expect(classed(again, 'codexwatch__row--well')).toHaveLength(1)
    // Its history entry taken off as it went, back where the page was.
    expect(history.at).toBe(0)
    expect(back.buttons(/./)).toHaveLength(0)
    expect(published.n).toBe(0)
    await again.unmount()
    await back.unmount()
  })

  it('ORBIT the same, and Escape goes back before the VIEW\'s own Escape', async () => {
    const m = await openOnWells(96)
    const bar = await mount(createElement(FocusBar))
    const back = await mount(createElement(CodexBackButton))
    await m.press('ORBIT'); await settle()
    expect(useWildOrbit.getState().shown?.well.id).toBe(well.id)
    expect(useCodexBack.getState().back).toMatchObject({ section: 'wells', scroll: 96, label: orbitLabel(well) })
    await m.unmount()
    resetCodexSection()
    expect(escapeTop()).toBe(true); await settle()
    expect(useCodexBack.getState().back).toBeNull()
    expect(useWildOrbit.getState().shown).toBeNull()
    expect(useTerrain.getState().sheet).toBe(true)
    const again = await mount(createElement(BagCodex))
    expect((classed(again, 'codex__scroll--wells')[0] as Host & { scrollTop?: number }).scrollTop).toBe(96)
    await again.unmount()
    await back.unmount()
    await bar.unmount()
  })

  it('the device\'s back goes back too', async () => {
    const m = await openOnWells(180)
    await m.press('VIEW WELL'); await settle()
    expect(history.at).toBe(1)
    expect(history.state).toEqual({ onosendaiCodexBack: useCodexBack.getState().back?.entry })
    await m.unmount()
    resetCodexSection()
    history.back(); await vi.waitFor(() => expect(useTerrain.getState().sheet).toBe(true))
    expect(useCodexBack.getState().back).toBeNull()
    expect(useCyberspace.getState().focus?.label).not.toBe(wellLabel)
    expect(useTerrain.getState().sheet).toBe(true)
    const again = await mount(createElement(BagCodex))
    expect((classed(again, 'codex__scroll--wells')[0] as Host & { scrollTop?: number }).scrollTop).toBe(180)
    await again.unmount()
  })

  it('the VIEW ending any other way lets the way back go, and its history entry with it', async () => {
    const m = await openOnWells(50)
    await m.press('VIEW WELL'); await settle()
    expect(useCodexBack.getState().back).not.toBeNull()
    await m.unmount()
    const f = useCyberspace.getState().focus
    useCyberspace.setState({ focus: f ? { ...f, label: 'EARTH' } : null })
    expect(useCodexBack.getState().back).toBeNull()
    // Nothing reopens: the back that took the entry off is not a way back.
    await settle()
    expect(history.at).toBe(0)
    expect(history.pops).toBe(1)
    expect(useTerrain.getState().sheet).toBe(false)
    backToCodex(); await settle()
    expect(useTerrain.getState().sheet).toBe(false)
  })
})

describe('VIEW HOME from the CODEX, and back (owner, 2026-12-27: "it says home but there is no way to view the home, so we need a home button too")', () => {
  it('beside VIEW WELL, the same bordered chamfered button; it views the well\'s HOME, and CODEX goes back to WELLS where it was', async () => {
    const m = await openOnWells(150)
    const back = await mount(createElement(CodexBackButton))
    const home = m.buttons('VIEW HOME')[0]
    expect(String(home.props.className).split(' ')).toEqual(expect.arrayContaining(['spritecard__view', 'chamfered']))
    const view = vi.spyOn(useCyberspace.getState(), 'viewAt')
    await m.press('VIEW HOME'); await settle()
    const call = view.mock.calls[view.mock.calls.length - 1]
    view.mockRestore()
    // The place its HOME line measures to, in its plane, at the scale VIEW WELL views the well at.
    expect([call[0], call[1], call[2]]).toEqual([wildHomeAt(well), well.plane, homeLabel(well)])
    expect(call[0]).not.toEqual(wildCentreAt(well, NOW))
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useCyberspace.getState().focus?.label).toBe(homeLabel(well))
    expect(useCodexBack.getState().back).toMatchObject({ section: 'wells', scroll: 150, label: homeLabel(well) })
    await m.unmount()
    resetCodexSection()
    await back.press('CODEX'); await settle()
    expect(useCodexBack.getState().back).toBeNull()
    expect(useCyberspace.getState().focus?.label).not.toBe(homeLabel(well))
    expect([useTerrain.getState().sheet, useBagOpen.getState().tab]).toEqual([true, 'codex'])
    const again = await mount(createElement(BagCodex))
    expect((classed(again, 'codex__scroll--wells')[0] as Host & { scrollTop?: number }).scrollTop).toBe(150)
    expect(history.at).toBe(0)
    expect(published.n).toBe(0)
    await again.unmount()
    await back.unmount()
  })
})

describe('the device\'s back, kept right', () => {
  it('a second VIEW from the CODEX over the first keeps one entry, and back still goes to the CODEX', async () => {
    const m = await openOnWells(120)
    await m.press('VIEW WELL'); await settle()
    const first = useCodexBack.getState().back?.entry
    expect(history.at).toBe(1)
    // The bag open on the CODEX again over that VIEW, and ORBIT this time.
    useTerrain.setState({ sheet: true })
    useBagOpen.setState({ tab: 'codex' })
    await m.press('ORBIT'); await settle(); await settle()
    expect(useCodexBack.getState().back).toMatchObject({ label: orbitLabel(well), entry: first })
    expect(history.at).toBe(1)
    expect(history.state).toEqual({ onosendaiCodexBack: first })
    await m.unmount()
    history.back(); await vi.waitFor(() => expect(useTerrain.getState().sheet).toBe(true))
    expect(useCodexBack.getState().back).toBeNull()
    expect(useWildOrbit.getState().shown).toBeNull()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('codex')
  })

  it('a VIEW kept while the last entry is still being taken off waits for it, then has its own', async () => {
    const m = await openOnWells(0)
    await m.press('VIEW WELL'); await settle()
    const first = useCodexBack.getState().back?.entry
    await m.unmount()
    const again = await mount(createElement(CodexWells))
    history.hold = true
    backToCodex(); await settle()
    // Before the back lands: the CODEX open again, and VIEW WELL again.
    useTerrain.setState({ sheet: true })
    useBagOpen.setState({ tab: 'codex' })
    await again.press('VIEW WELL'); await settle()
    const b = useCodexBack.getState().back
    expect(b?.label).toBe(wellLabel)
    expect(b?.entry).not.toBe(first)
    // Not pushed yet: still over the old entry, whose back is on its way.
    expect(history.at).toBe(1)
    expect(history.state).toEqual({ onosendaiCodexBack: first })
    history.land(); await settle()
    expect(history.at).toBe(1)
    expect(history.state).toEqual({ onosendaiCodexBack: b?.entry })
    // And the device's back from there goes to the CODEX.
    history.hold = false
    await again.unmount()
    history.back(); await vi.waitFor(() => expect(useTerrain.getState().sheet).toBe(true))
    expect(useCodexBack.getState().back).toBeNull()
    expect(useTerrain.getState().sheet).toBe(true)
  })

  it('an entry of an earlier load (kept over a reload) is not taken for ours', async () => {
    history.stack = [{ other: 1 }, { onosendaiCodexBack: 'old:1' }]
    history.at = 1
    const m = await openOnWells(0)
    await m.press('VIEW WELL'); await settle()
    const entry = useCodexBack.getState().back?.entry
    expect(entry).not.toBe('old:1')
    expect(history.at).toBe(2)
    await m.unmount()
    history.back(); await vi.waitFor(() => expect(useTerrain.getState().sheet).toBe(true))
    // Back lands on the old entry: the way back all the same.
    expect(useCodexBack.getState().back).toBeNull()
    expect(useTerrain.getState().sheet).toBe(true)
  })

  it('opened from the menu, it is still the menu\'s after the way back', async () => {
    useTerrain.setState({ sheet: true })
    useBagOpen.setState({ tab: 'codex', menuBack: true })
    const place = codexPlace()
    useTerrain.setState({ sheet: false })
    useBagOpen.setState({ menuBack: false })
    useCyberspace.getState().viewAt(wildCentreAt(well, NOW), well.plane, wellLabel)
    keepCodexPlace(place, wellLabel)
    backToCodex(); await settle()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().menuBack).toBe(true)
  })
})

describe('only from the CODEX', () => {
  it('VIEW WELL with the bag shut (the gravity chip\'s DETAILS) leaves no way back', async () => {
    useCyberspace.setState({ cursor: wildCentreAt(well, NOW), plane: well.plane, focus: null })
    useWildWells.setState({ wells: [well] })
    checkWildHere()
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
    useTerrain.setState({ sheet: false })
    const m = await mount(createElement(CodexWells))
    await m.press('VIEW WELL'); await settle()
    expect(useCyberspace.getState().focus?.label).toBe(wellLabel)
    expect(useCodexBack.getState().back).toBeNull()
    expect(history.at).toBe(0)
    await m.unmount()
  })

  it('the bag open on another tab is not the CODEX', () => {
    useTerrain.setState({ sheet: true })
    useBagOpen.setState({ tab: 'items' })
    expect(codexPlace()).toBeNull()
    useBagOpen.setState({ tab: 'codex' })
    expect(codexPlace()).not.toBeNull()
  })

  it('kept only once its VIEW is up', () => {
    useTerrain.setState({ sheet: true })
    useBagOpen.setState({ tab: 'codex' })
    useCyberspace.setState({ focus: null })
    keepCodexPlace(codexPlace(), wellLabel)
    expect(useCodexBack.getState().back).toBeNull()
    // Another VIEW up is not the one it was for.
    useCyberspace.getState().viewAt(wildCentreAt(well, NOW), well.plane, 'EARTH')
    keepCodexPlace(codexPlace(), wellLabel)
    expect(useCodexBack.getState().back).toBeNull()
    expect(history.at).toBe(0)
  })
})

describe('a sprite card open over the CODEX', () => {
  it('is open again on the way back', async () => {
    useTerrain.setState({ sheet: true })
    useBagOpen.setState({ tab: 'codex' })
    openSpriteCard('sprite-a')
    const place = codexPlace()
    expect(place?.card).toBe('sprite-a')
    // As the card's VIEW leaves it: the bag shut, the card closed, a VIEW up.
    useTerrain.setState({ sheet: false })
    useSpriteCard.setState({ id: null })
    useCyberspace.getState().viewAt(wildCentreAt(well, NOW), well.plane, 'SPRITE A')
    keepCodexPlace(place, 'SPRITE A')
    expect(useCodexBack.getState().back?.card).toBe('sprite-a')
    backToCodex(); await settle()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('codex')
    expect(useSpriteCard.getState().id).toBe('sprite-a')
  })
})
