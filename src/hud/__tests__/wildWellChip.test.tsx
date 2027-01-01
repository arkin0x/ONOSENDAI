/**
 * wildWellChip.test.tsx - wild wells on the room chip and in the CODEX (owner, 2026-12-26: "wild wells should show the
 * gravity chip. inside, the wild well should have a watch button to put it in the codex"; "obviously you can't change
 * the options nor pick up wild wells"; the WELLS row's HOME and ORBIT):
 * - near one, the chip shows, counts it and warns while it pulls; its row is read only, with WATCH alone;
 * - WATCH keeps it on this device (nothing published), and the CODEX's WELLS section has its row: size, pull, since,
 *   drifted, distance, home, VIEW WELL, ORBIT (on and off again) and UNWATCH;
 * - nothing edits a wild well: the placed wells' own changes refuse its id, and a change of placed wells keeps it pulling.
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

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { AuroraChip, whole } from '../AuroraChip'
import { setStatusPanel } from '../statusPanels'
import { CodexWells, SPEED_TICK_MS } from '../../terrain/BagCodexWells'
import { useWellPull } from '../../store/wellPull'
import { useTutorial } from '../../store/useTutorial'
import { useProfiles } from '../../store/useProfiles'
import { useCyberspace } from '../../store/useCyberspace'
import { useGravityWells, pickUpWell, setWellStrength } from '../../store/useGravityWells'
import { useWildWells, appliedOf } from '../../store/useWildWells'
import { useWildWatch, useWildHere, checkWildHere } from '../../store/wildWatch'
import { orbitLabel, useWildOrbit } from '../../store/wildOrbit'
import { wellField } from '../../store/wellHold'
import { setWildClockForTest } from '../../store/wildClock'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { TIERS, T0_MS, wellOf, wildKey, type WildWell } from '../../lib/wildWells/wildWells'
import { wildCode } from '../../lib/wildWells/wellCode'
import { WILD_WATCH_PREFIX, orbitWords, speedRangeWords, speedWords, wildCentreAt, wildHomeAt, wildSpeedAt } from '../../lib/wildWells/watch'
import { cameraPose } from '../../lib/cameraPose'
import { Vector3 } from 'three'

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
const ask = useProfiles.getState().request
const cursorWas = useCyberspace.getState().cursor
const planeWas = useCyberspace.getState().plane
const focusWas = useCyberspace.getState().focus

/** You stand at the well's core now, in its plane. */
function beside(): void {
  const at = wildCentreAt(well, NOW)
  useCyberspace.setState({ cursor: at, plane: well.plane })
  useWildWells.setState({ wells: [well] })
  checkWildHere()
}

beforeEach(() => {
  published.n = 0
  setWildWellsSwitchForTest(true)
  setWildClockForTest(() => NOW)
  useProfiles.setState({ request: () => {} })
  useTutorial.setState({ active: false })
  useGravityWells.setState({ owners: [], off: new Set() })
  useWildWatch.setState({ owner: '', record: { v: 1, watched: {} } })
  localStorage.clear()
})
afterEach(() => {
  setStatusPanel('auroras', false)
  useWellPull.setState({ wells: new Set(), warned: new Set(), on: true })
  useWildWells.setState({ wells: [] })
  useWildHere.setState({ wells: [] })
  useWildOrbit.setState({ shown: null })
  useCyberspace.setState({ cursor: cursorWas, plane: planeWas, focus: focusWas })
  useProfiles.setState({ request: ask })
  setWildWellsSwitchForTest(null)
  setWildClockForTest(null)
})

const classed = (m: { all: () => Host[] }, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))
/** The same, inside one host. */
const under = (h: Host): Host[] => [h, ...h.children.flatMap((c) => (typeof c === 'string' ? [] : under(c)))]
const classedIn = (h: Host, cls: string): Host[] => classed({ all: () => under(h) }, cls)

describe('the room chip near a wild well', () => {
  it('shows while its pull reaches you, counts it, and warns while it pulls', async () => {
    useCyberspace.setState({ cursor: { x: 0n, y: 0n, z: 0n } })
    const m = await mount(createElement(AuroraChip))
    expect(classed(m, 'statchip--aurora')).toHaveLength(0)
    beside(); await settle()
    const chip = classed(m, 'statchip--aurora')[0]
    expect(chip).toBeDefined()
    expect(String(chip.props['aria-label'])).toContain('A gravity well in this room.')
    expect(classed(m, 'well-mark')).toHaveLength(1)
    const k = wildKey(well, 0)
    useWellPull.setState({ wells: new Set([k]), warned: new Set([k]) }); await settle()
    expect(String(classed(m, 'statchip--aurora')[0].props['aria-label'])).toContain('You are being pulled.')
    await m.unmount()
  })

  it('its row is read only: its size, its cores and pull, DETAILS, WATCH and TARGET, nothing that changes it', async () => {
    beside()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    const row = classed(m, 'welllist__row--wild')[0]
    expect(row).toBeDefined()
    expect(textOf(row)).toContain('SMALL WILD WELL')
    // Its code after its name (lib/wildWells/wellCode.ts).
    expect(textOf(classedIn(row, 'auroralist__name')[0])).toBe(`SMALL WILD WELL${wildCode(well.id)}`)
    expect(classedIn(row, 'wellcode').map(textOf)).toEqual([wildCode(well.id)])
    expect(textOf(row)).toContain(`${well.core} CORES`)
    expect(textOf(row)).toContain(`${well.strength}X`)
    const buttons = (h: Host): Host[] => [h, ...h.children.flatMap((c) => (typeof c === 'string' ? [] : buttons(c)))].filter((x) => x.type === 'button')
    expect(buttons(row).map(textOf)).toEqual(['DETAILS', 'WATCH', 'TARGET'])
    // Bordered and chamfered, as the panel's other choices (owner, 2026-12-27: "I hate buttons without borders").
    for (const b of buttons(row)) expect(String(b.props.className).split(' ')).toEqual(expect.arrayContaining(['auroralist__choice', 'chamfered']))
    // No switch, no strengths, no pick up, no mute: none of a placed well's controls.
    for (const cls of ['welllist__strengths', 'welllist__strength', 'auroralist__switch', 'auroralist__ask']) expect(classed(m, cls)).toHaveLength(0)
    expect(m.all().some((h) => h.props['aria-label'] === 'Pick it up')).toBe(false)
    await m.unmount()
  })

  it('WATCH keeps it on this device alone, UNWATCH takes it off; nothing is published', async () => {
    beside()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    await m.press('WATCH'); await settle()
    expect(Object.keys(useWildWatch.getState().record.watched)).toEqual([well.id])
    expect(JSON.parse(String(localStorage.getItem(WILD_WATCH_PREFIX + me()))).watched[well.id].at).toBe(NOW)
    expect(m.says('UNWATCH')).toBe(true)
    await m.press('UNWATCH'); await settle()
    expect(useWildWatch.getState().record.watched).toEqual({})
    expect(published.n).toBe(0)
    await m.unmount()
  })
})

describe('DETAILS beside a wild well: the codex row\'s details, watched or not', () => {
  const buttonsIn = (h: Host): Host[] => [h, ...h.children.flatMap((c) => (typeof c === 'string' ? [] : buttonsIn(c)))].filter((x) => x.type === 'button')

  it('not watched: its core, size, pull, distance and home, VIEW WELL and ORBIT, with nothing to count from; DETAILS again closes it', async () => {
    beside()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    expect(classed(m, 'welllist__details')).toHaveLength(0)
    await m.press('DETAILS'); await settle()
    const open = classed(m, 'welllist__details')
    expect(open).toHaveLength(1)
    // The codex's own view, not a copy of it.
    expect(classed(m, 'codexwatch__hit')).toHaveLength(1)
    expect(classed(m, 'codex-art--well')).toHaveLength(1)
    const words = textOf(open[0])
    for (const w of ['Wild well', 'Small', 'Pull', `${well.strength}X`, 'Speed', 'Since', 'Drifted', 'Distance', 'Home']) expect(words).toContain(w)
    expect(classed(m, 'codexwatch__value').map(textOf).slice(4, 6)).toEqual(['Not watched', 'Not watched'])
    expect(buttonsIn(open[0]).map(textOf)).toEqual(['VIEW WELL', 'VIEW HOME', 'ORBIT'])
    expect(classed(m, 'codex-frame__pin')).toHaveLength(0)
    expect(m.buttons('DETAILS')[0].props['aria-expanded']).toBe(true)
    await m.press('DETAILS'); await settle()
    expect(classed(m, 'welllist__details')).toHaveLength(0)
    expect(published.n).toBe(0)
    await m.unmount()
  })

  it('watched: the block it was watched at and how far it drifted; WATCH and UNWATCH while open keep it open', async () => {
    beside()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    await m.press('DETAILS'); await settle()
    await m.press(/^WATCH$/); await settle()
    expect(classed(m, 'welllist__details')).toHaveLength(1)
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } }); await settle()
    const values = classed(m, 'codexwatch__value').map(textOf)
    expect(values[4]).toBe('Block 930,000')
    expect(values[5]).toMatch(/gibson/)
    expect(classed(m, 'codex-frame__pin')).toHaveLength(1)
    // One UNWATCH, the row's own: the details add only VIEW WELL, VIEW HOME and ORBIT.
    expect(m.buttons('UNWATCH')).toHaveLength(1)
    const view = vi.spyOn(useCyberspace.getState(), 'viewAt').mockImplementation(() => {})
    try {
      await m.press('ORBIT'); await settle()
      expect(useWildOrbit.getState().shown?.well.id).toBe(well.id)
      await m.press('VIEW WELL'); await settle()
      expect(view.mock.calls[view.mock.calls.length - 1][0]).toEqual(wildCentreAt(well, NOW))
    } finally { view.mockRestore() }
    await m.press('UNWATCH'); await settle()
    expect(classed(m, 'welllist__details')).toHaveLength(1)
    expect(classed(m, 'codexwatch__value').map(textOf).slice(4, 6)).toEqual(['Not watched', 'Not watched'])
    expect(published.n).toBe(0)
    await m.unmount()
  })
})

describe('each wild well\'s "Pulling you": under its mark, at the start of its facts line, where a placed well\'s is', () => {
  it('a wild well that pulls you: its triangle in its facts line; not pulling, its place kept and empty', async () => {
    beside()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    const line = (): Host => classedIn(classed(m, 'welllist__row--wild')[0], 'welllist__well')[0]
    const place = (): Host => classedIn(line(), 'welllist__pull')[0]
    expect(place()).toBeDefined()
    expect([place().props['aria-label'] ?? null, place().children.length]).toEqual([null, 0])
    const k = wildKey(well, 0)
    useWellPull.setState({ wells: new Set([k]), warned: new Set([k]) }); await settle()
    expect(place().props['aria-label']).toBe('Pulling you')
    expect(under(line()).filter((h) => String(h.props.className ?? '').includes('pullmark'))).toHaveLength(1)
    // First in its line, before its cores.
    expect((line().children.find((c) => typeof c !== 'string') as Host).props.className).toBe('welllist__pull')
    await m.unmount()
  })

  it('a pair says which of its wells pulls: one triangle place each, in order, on the row', async () => {
    let pair: WildWell | null = null
    const n = BigInt(TIERS[0].n)
    for (let i = 0; i < 80000 && !pair; i++) {
      const w = wellOf(0, (300_000n + BigInt(i)) << n, 77n << n, (400_000n + BigInt(i % 7)) << n, 0)
      if (w && w.pair) pair = w
    }
    if (!pair) throw new Error('no pair')
    useCyberspace.setState({ cursor: wildCentreAt(pair, NOW), plane: pair.plane })
    useWildWells.setState({ wells: [pair] })
    checkWildHere()
    useWellPull.setState({ warned: new Set([wildKey(pair, 1)]) })
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    const row = classed(m, 'welllist__row--wild')[0]
    const places = classed(m, 'welllist__pull')
    expect(row).toBeDefined()
    expect(places).toHaveLength(2)
    // Stacked together in the one place under the mark.
    expect(classedIn(classedIn(row, 'welllist__pulls')[0], 'welllist__pull')).toHaveLength(2)
    expect(places.map((p) => p.props['aria-label'] ?? null)).toEqual([null, 'Pulling you'])
    await m.unmount()
  })

  it('there the stylesheet hides nothing: the cores, the pull and the triangles shown, the actions ending the facts\' line, the name whole', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    const at = css.indexOf('.auroralist:has(.welllist__row--wild) { --hudpanel-bottom')
    expect(at).toBeGreaterThan(0)
    const block = css.slice(css.lastIndexOf('@media (orientation: landscape) and (max-height: 520px)', at), css.indexOf('\n}\n', at))
    expect(block).toMatch(/\.welllist__well :is\(\.welllist__wellacts, \.welllist__wildacts\) \{ flex: 0 0 auto; display: flex; margin-left: auto;/)
    expect(block).not.toMatch(/display: none/)
    expect(block).not.toMatch(/\.welllist__wells \{[^}]*display: none/)
    expect(block).not.toMatch(/\.welllist__pull \{[^}]*display: none/)
    expect(block).not.toMatch(/\.auroralist__name \{[^}]*(ellipsis|display: none)/)
    // EFFECT kept (coordinator, 2026-12-27: keep EFFECT, no half-cut rows): never hidden here.
    expect(block).not.toMatch(/welllist__effect[^{]*\{[^}]*(display: none|visibility: hidden)/)
  })

  it('your well\'s row keeps its two lines with EFFECT: its buttons on its name\'s line, its cores and EFFECT under; PICK UP its arrow, its word for screen readers', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    const at = css.indexOf('.auroralist:has(.welllist__row--wild) { --hudpanel-bottom')
    const block = css.slice(css.lastIndexOf('@media (orientation: landscape) and (max-height: 520px)', at), css.indexOf('\n}\n', at))
    const own = '.welllist__row:has(> .welllist__wells > .welllist__well:only-child > .welllist__wellacts)'
    const esc = own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    expect(block).toMatch(new RegExp(`${esc} > \\.welllist__wells, ${esc} \\.welllist__well \\{ display: contents; \\}`))
    expect(block).toMatch(new RegExp(`${esc} \\.welllist__wellacts \\{ order: 1; \\}`))
    expect(block).toMatch(new RegExp(`${esc}::after \\{ content: ''; order: 2; flex-basis: 100%; \\}`))
    expect(block).toMatch(new RegExp(`${esc} :is\\(\\.welllist__pull, \\.welllist__facts\\) \\{ order: 3; \\}`))
    // The word tucked away for the eye alone, never display: none, so a screen reader still reads PICK UP.
    expect(block).toMatch(/\.welllist__pickup-word \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\); white-space: nowrap; \}/)
    // A shorter phone on its side: the rows a little tighter so two show whole above MOVE.
    expect(css).toMatch(/@media \(orientation: landscape\) and \(max-height: 400px\) \{\n[^}]*\}\n  \.auroralist__row \{ padding: 0; row-gap: 0; \}\n  \.welllist__well :is\(\.auroralist__choice, \.welllist__strength\), \.welllist__row \.auroralist__act \{ height: 24px; \}/)
    // The details card beside the list: lines 12px tall, so seven facts and a wrapped orbit fit above the reticle; on a
    // shorter phone on its side its picture gives way to the facts and it may end 20px over the reticle's middle.
    expect(css).toMatch(/\.welllist__card \.codexwatch__value, \.welllist__card \.codexwatch__hit--well \.codexwatch__label \{ line-height: 12px; \}/)
    const short = css.slice(css.indexOf('  /* The details card on a shorter phone on its side'))
    const shortBlock = short.slice(0, short.indexOf('\n}'))
    expect(shortBlock).toMatch(/\.welllist__card \{ max-height: calc\(50dvh - 20px - /)
    expect(shortBlock).toMatch(/\.welllist__card \.codexwatch__hit--well \{ grid-template-columns: minmax\(0, 1fr\) auto; grid-template-areas: "more acts"; \}/)
    expect(shortBlock).toMatch(/\.welllist__card \.codexwatch__hit--well > \.codexwatch__acts > \* \{ height: 26px; \}/)
    expect(shortBlock).toMatch(/\.welllist__card \.codexwatch__hit--well > \.chamfer \{ display: none; \}/)
    expect(css.lastIndexOf('@media (orientation: landscape) and (max-height: 400px) {', css.indexOf('  /* The details card on a shorter phone'))).toBeGreaterThan(css.indexOf('.welllist__card .spritecard__view {'))
    const src = readFileSync(new URL('../AuroraChip.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/aria-label="Pick it up" title="Pick up"><ArrowDownToLine size=\{13\} strokeWidth=\{2\.25\} aria-hidden \/><span className="welllist__pickup-word">PICK UP<\/span><\/button>/)
  })
})

describe('the triangle with gravity off: an outline where a well would pull you (owner, 2026-12-27: "the gravity well alert icon needs to show whether you have gravity turned on or off")', () => {
  const triangles = (m: { all: () => Host[] }): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes('pullmark'))
  const classes = (h: Host): string[] => String(h.props.className).split(' ').filter((c) => !c.startsWith('lucide')).sort()

  it('inside a pull with gravity on: solid; off: an outline; outside: none, on the chip and on its row', async () => {
    beside()
    const m = await mount(createElement(AuroraChip))
    const k = wildKey(well, 0)
    const chip = (): Host => classed(m, 'statchip--aurora')[0]
    // Outside every pull: no triangle, gravity on or off.
    for (const on of [true, false]) {
      useWellPull.setState({ wells: new Set(), warned: new Set(), on }); await settle()
      expect(triangles(m)).toHaveLength(0)
      expect(String(chip().props['aria-label'])).not.toMatch(/pull/)
    }
    useWellPull.setState({ wells: new Set([k]), warned: new Set([k]), on: true }); await settle()
    expect(triangles(m).map(classes)).toEqual([['pullmark', 'statchip__pull']])
    expect(String(chip().props['aria-label'])).toContain('You are being pulled.')
    useWellPull.setState({ on: false }); await settle()
    expect(triangles(m).map(classes)).toEqual([['is-would', 'pullmark', 'statchip__pull']])
    expect(String(chip().props['aria-label'])).toContain('A well would pull you.')
    expect(String(chip().props['aria-label'])).not.toContain('You are being pulled.')
    // The opened list: the same rule beside the well.
    setStatusPanel('auroras', true); await settle()
    const place = (): Host => classedIn(classed(m, 'welllist__row--wild')[0], 'welllist__pull')[0]
    expect(place().props['aria-label']).toBe('Would pull you')
    expect(classedIn(place(), 'pullmark').map(classes)).toEqual([['is-would', 'pullmark']])
    useWellPull.setState({ on: true }); await settle()
    expect(place().props['aria-label']).toBe('Pulling you')
    expect(classedIn(place(), 'pullmark').map(classes)).toEqual([['pullmark']])
    await m.unmount()
  })

  it('turning gravity on or off changes its look alone: the same place, the same size, the same chip, the same count', async () => {
    beside()
    const m = await mount(createElement(AuroraChip))
    const k = wildKey(well, 0)
    const shape = (h: Host): unknown => h.props.className === undefined ? h.type : [h.type, String(h.props.className).split(' ').filter((c) => c !== 'is-would').join(' '), h.props.width ?? null, h.props.height ?? null, h.props.size ?? null, h.props.strokeWidth ?? null, h.children.map((c) => (typeof c === 'string' ? c : shape(c)))]
    const chip = (): Host => classed(m, 'statchip--aurora')[0]
    const seen: unknown[] = []
    for (const on of [true, false, true, false]) {
      useWellPull.setState({ wells: new Set([k]), warned: new Set([k]), on }); await settle()
      seen.push(JSON.stringify(shape(chip())))
      expect(classed(m, 'statchip__pullslot').map((h) => h.props.className)).toEqual(['statchip__pullslot is-on'])
    }
    expect(new Set(seen).size).toBe(1)
    // The stylesheet: the outline changes colour, fill, glow and fade alone, never a size or a place.
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    const rule = css.match(/\.pullmark\.is-would \{([^}]*)\}/)
    expect(rule).not.toBeNull()
    expect(rule![1]).toMatch(/fill: none/)
    expect(rule![1]).not.toMatch(/width|height|margin|padding|display|position|transform|stroke-width/)
    await m.unmount()
  })
})

describe('a phone on its side: the list scrolls in whole rows', () => {
  it('room under the last row for it to rise to the top, only while the list scrolls, none when off', () => {
    const el = { getBoundingClientRect: () => ({}), lastElementChild: { offsetHeight: 55 }, style: { paddingBottom: '' }, scrollHeight: 116, clientHeight: 61, children: [] }
    const off = whole(el as unknown as HTMLUListElement, true)
    expect(el.style.paddingBottom).toBe('6px')
    // Already padded: worked out from the rows alone, so it holds.
    el.scrollHeight = 122
    whole(el as unknown as HTMLUListElement, true)
    expect(el.style.paddingBottom).toBe('6px')
    off?.()
    expect(el.style.paddingBottom).toBe('')
    // Not scrolling (it all fits): nothing under it.
    el.scrollHeight = 55
    whole(el as unknown as HTMLUListElement, true)
    expect(el.style.paddingBottom).toBe('')
    // Off (upright, or a desktop): nothing.
    el.scrollHeight = 116
    whole(el as unknown as HTMLUListElement, false)
    expect(el.style.paddingBottom).toBe('')
    // Padded, then the list shrinks to fit (a row gone): worked out from its rows, not its padding, so the room goes.
    // Its rows now fill it exactly (61 of 61) and its padding (6) is still on: counting the padding as rows would keep it.
    whole(el as unknown as HTMLUListElement, true)
    expect(el.style.paddingBottom).toBe('6px')
    el.scrollHeight = 61 + 6
    whole(el as unknown as HTMLUListElement, true)
    expect(el.style.paddingBottom).toBe('')
  })

  it('while it scrolls, only as tall as its whole rows: one row whole and the next under the edge, never one cut at its foot', () => {
    // A 77px list (812 by 375), rows 44 and 45 tall from its top at 1: the first ends at 45, the second at 90, past it.
    const row = (top: number, h: number): unknown => ({ offsetHeight: h, getBoundingClientRect: () => ({ top: 100 + top, bottom: 100 + top + h }) })
    const rows = [row(1, 44), row(45, 45)]
    const el = { getBoundingClientRect: () => ({ top: 100 }), scrollTop: 0, lastElementChild: rows[1], style: { paddingBottom: '', maxHeight: '' }, scrollHeight: 90, clientHeight: 77, children: rows }
    const off = whole(el as unknown as HTMLUListElement, true)
    expect(el.style.maxHeight).toBe('45px')
    // Worked out again (its rows changed, the screen turned): the same cut. Its height as read counts the room under it.
    el.scrollHeight = 90 + (parseFloat(el.style.paddingBottom) || 0)
    whole(el as unknown as HTMLUListElement, true)
    expect(el.style.maxHeight).toBe('45px')
    off?.()
    expect(el.style.maxHeight).toBe('')
    // Both rows fit (a taller screen): nothing cut.
    el.clientHeight = 92
    el.scrollHeight = 90
    whole(el as unknown as HTMLUListElement, true)
    expect(el.style.maxHeight).toBe('')
    // Off: nothing cut.
    el.clientHeight = 77
    whole(el as unknown as HTMLUListElement, false)
    expect(el.style.maxHeight).toBe('')
  })

  it('the cut follows the room: turned to a taller screen it grows to the rows that fit now, and scrolled it cuts the same', () => {
    // A list whose height is its room, or its cut where cut, as a page lays it out.
    const row = (top: number, h: number): { offsetHeight: number; getBoundingClientRect: () => { top: number; bottom: number } } => ({ offsetHeight: h, getBoundingClientRect: () => ({ top: 100 + top - el.scrollTop, bottom: 100 + top + h - el.scrollTop }) })
    let room = 77
    const style = { paddingBottom: '', maxHeight: '' }
    const el = {
      getBoundingClientRect: () => ({ top: 100 }), clientTop: 0, scrollTop: 0, style,
      get clientHeight() { return style.maxHeight ? Math.min(parseFloat(style.maxHeight), room) : room },
      get scrollHeight() { return 135 + (parseFloat(style.paddingBottom) || 0) },
      children: [] as unknown[], lastElementChild: null as unknown,
    }
    el.children = [row(1, 44), row(45, 45), row(90, 45)]
    el.lastElementChild = el.children[2]
    const off = whole(el as unknown as HTMLUListElement, true)
    expect(style.maxHeight).toBe('45px')
    // Turned to a taller screen: its room read through no cut, so two rows show now.
    room = 92
    whole(el as unknown as HTMLUListElement, true)
    expect(style.maxHeight).toBe('90px')
    // Scrolled down a row: the same rows fit, the same cut.
    el.scrollTop = 44
    whole(el as unknown as HTMLUListElement, true)
    expect(style.maxHeight).toBe('90px')
    off?.()
  })

  it('only on a phone on its side: the panel asks for it while open there, and an upright list gets none', () => {
    const chip = readFileSync(new URL('../AuroraChip.tsx', import.meta.url), 'utf8')
    expect(chip).toContain('useLayoutEffect(() => whole(list.current, open && sideways), [open, sideways, picking])')
  })
})

describe('DETAILS on a phone on its side: a card beside the panel', () => {
  it('opens beside the list, not in it, with the same details; DETAILS again, or closing the panel, takes it away', async () => {
    const was = (globalThis as { matchMedia?: unknown }).matchMedia
    ;(globalThis as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: q.includes('landscape'), media: q, addEventListener: () => {}, removeEventListener: () => {} })
    try {
      beside()
      const m = await mount(createElement(AuroraChip))
      setStatusPanel('auroras', true); await settle()
      await m.press('DETAILS'); await settle()
      const card = classed(m, 'welllist__card')
      expect(card).toHaveLength(1)
      expect(classed(m, 'welllist__details')).toHaveLength(0)
      const list = classed(m, 'auroralist__list')[0]
      const inside = (h: Host, x: Host): boolean => h === x || h.children.some((c) => typeof c !== 'string' && inside(c, x))
      expect(inside(list, card[0])).toBe(false)
      expect(classed(m, 'codexwatch__hit')).toHaveLength(1)
      expect(textOf(card[0])).toContain('Distance')
      expect(textOf(card[0])).toContain('VIEW WELL')
      expect(textOf(card[0])).toContain('ORBIT')
      await m.press('DETAILS'); await settle()
      expect(classed(m, 'welllist__card')).toHaveLength(0)
      await m.press('DETAILS'); await settle()
      setStatusPanel('auroras', false); await settle()
      setStatusPanel('auroras', true); await settle()
      expect(classed(m, 'welllist__card')).toHaveLength(0)
      await m.unmount()
    } finally { (globalThis as { matchMedia?: unknown }).matchMedia = was }
  })

  it('goes when its well is no longer near: wild wells turned off, or you walk out of its reach', async () => {
    const was = (globalThis as { matchMedia?: unknown }).matchMedia
    ;(globalThis as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: q.includes('landscape'), media: q, addEventListener: () => {}, removeEventListener: () => {} })
    // A placed well of yours in the room too, so the panel stays open when the wild one goes.
    const at0 = wildCentreAt(well, NOW)
    useGravityWells.setState({ owners: [{ owner: me(), wells: [{ owner: me(), id: 'mine', at: at0, plane: well.plane, cores: 1, strength: '1', placed: 1, createdAt: 1, out: false }] }] })
    try {
      beside()
      const m = await mount(createElement(AuroraChip))
      setStatusPanel('auroras', true); await settle()
      await m.press('DETAILS'); await settle()
      expect(classed(m, 'welllist__card')).toHaveLength(1)
      setWildWellsSwitchForTest(false)
      checkWildHere(); await settle()
      expect(classed(m, 'auroralist')).toHaveLength(1)
      expect(classed(m, 'welllist__card')).toHaveLength(0)
      await m.unmount()
      setWildWellsSwitchForTest(true)
      beside()
      const n = await mount(createElement(AuroraChip))
      setStatusPanel('auroras', true); await settle()
      await n.press('DETAILS'); await settle()
      expect(classed(n, 'welllist__card')).toHaveLength(1)
      const at = wildCentreAt(well, NOW)
      useCyberspace.setState({ cursor: { ...at, x: at.x + BigInt(Math.ceil(well.reach * 4)) } })
      checkWildHere(); await settle()
      expect(classed(n, 'auroralist')).toHaveLength(1)
      expect(classed(n, 'welllist__card')).toHaveLength(0)
      await n.unmount()
    } finally { (globalThis as { matchMedia?: unknown }).matchMedia = was }
  })
})

describe('DETAILS: kept up to date while open, and only yours', () => {
  it('worked out again each second while open, and its clock stops when it closes', async () => {
    beside()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } }); await settle()
    const made: unknown[] = [], cleared: unknown[] = []
    const set = globalThis.setInterval, clear = globalThis.clearInterval
    const s1 = vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => { const id = set(fn, ms); made.push(id); return id }) as typeof setInterval)
    const s2 = vi.spyOn(globalThis, 'clearInterval').mockImplementation(((id?: Parameters<typeof clearInterval>[0]) => { cleared.push(id); clear(id) }) as typeof clearInterval)
    try {
      await m.press('DETAILS'); await settle()
      const drifted = (): string => classed(m, 'codexwatch__value').map(textOf)[5]
      const before = drifted()
      // A quarter of a lap on: the well is well along its way.
      const later = NOW + well.P * 250
      setWildClockForTest(() => later)
      // You go along with it, so it still reaches you.
      useCyberspace.setState({ cursor: wildCentreAt(well, later) })
      checkWildHere()
      await new Promise((r) => setTimeout(r, 1100)); await settle()
      expect(drifted()).not.toBe(before)
      expect(made.length).toBeGreaterThan(0)
      await m.press('DETAILS'); await settle()
      for (const id of made) expect(cleared).toContain(id)
    } finally { s1.mockRestore(); s2.mockRestore() }
    await m.unmount()
  })

  it('SPEED in the chip is how fast it goes now, read again a few times a second; the CODEX keeps its range', async () => {
    beside()
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    await m.press('DETAILS'); await settle()
    const codex = await mount(createElement(CodexWells))
    const live = (): string => textOf(m.all().filter((h) => h.props['data-speed'] === 'live')[0])
    expect(live()).toBe(speedWords(wildSpeedAt(well, NOW)))
    // An eighth of a lap on, it goes another speed, and the chip says so within a tick; the CODEX's range stands.
    let later = NOW
    for (let k = 1; k < 16 && speedWords(wildSpeedAt(well, later)) === live(); k++) later = NOW + (k / 16) * well.P * 1000
    expect(speedWords(wildSpeedAt(well, later))).not.toBe(live())
    setWildClockForTest(() => later)
    await new Promise((r) => setTimeout(r, SPEED_TICK_MS + 50)); await settle()
    expect(live()).toBe(speedWords(wildSpeedAt(well, later)))
    expect(live()).toMatch(/^\d+\.\d g\/s$/)
    expect(codex.all().filter((h) => h.props['data-speed'] === 'live')).toHaveLength(0)
    expect(classed(codex, 'codexwatch__value').map(textOf)[3]).toBe(speedRangeWords(well))
    await codex.unmount()
    await m.unmount()
  })

  it('another identity\'s watch is not shown in DETAILS: nothing to count from', async () => {
    beside()
    const other = 'e'.repeat(64)
    const theirs = { v: 1 as const, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } }
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    await m.press('DETAILS'); await settle()
    useWildWatch.setState({ owner: other, record: theirs }); await settle()
    expect(classed(m, 'codexwatch__value').map(textOf).slice(4, 6)).toEqual(['Not watched', 'Not watched'])
    expect(classed(m, 'codex-frame__pin')).toHaveLength(0)
    await m.unmount()
  })

  it('a well that is not a real wild well (a test copy) has no DETAILS to open', async () => {
    const copy = { ...well, id: `near:${well.id}@1,2,3` }
    useCyberspace.setState({ cursor: wildCentreAt(well, NOW), plane: well.plane })
    useWildWells.setState({ wells: [copy] })
    checkWildHere()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    const details = m.buttons('DETAILS')
    expect(details).toHaveLength(1)
    expect(details[0].props.disabled).toBe(true)
    expect(classed(m, 'welllist__details')).toHaveLength(0)
    await m.unmount()
  })
})

describe('the guards: the switch, the identity, the view', () => {
  it('with wild wells off on this device, no wild well is near and the chip has no wild row', async () => {
    setWildWellsSwitchForTest(false)
    beside()
    expect(useWildHere.getState().wells).toEqual([])
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    expect(classed(m, 'welllist__row--wild')).toHaveLength(0)
    expect(classed(m, 'statchip--aurora')).toHaveLength(0)
    await m.unmount()
  })

  it('another identity\'s watches show neither on the chip nor in the codex', async () => {
    beside()
    const other = 'f'.repeat(64)
    expect(other).not.toBe(me())
    const theirs = { v: 1 as const, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } }
    useWildWatch.setState({ owner: other, record: theirs })
    localStorage.setItem(WILD_WATCH_PREFIX + other, JSON.stringify(theirs))
    const chip = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    // Theirs is not loaded over: what is held is still another's, and the row offers WATCH, not UNWATCH.
    useWildWatch.setState({ owner: other, record: theirs }); await settle()
    const row = classed(chip, 'welllist__row--wild')[0]
    expect(textOf(row)).toContain('WATCH')
    expect(textOf(row)).not.toContain('UNWATCH')
    await chip.unmount()
    const codex = await mount(createElement(CodexWells))
    useWildWatch.setState({ owner: other, record: theirs }); await settle()
    expect(classed(codex, 'codexwatch__row--well')).toHaveLength(0)
    await codex.unmount()
  })

  it('ORBIT goes when its view ends, or something else is looked at', () => {
    const shown = { well, plane: well.plane, label: orbitLabel(well), points: new Float64Array(6) }
    const focus = { position: wildCentreAt(well, NOW), plane: well.plane, label: orbitLabel(well), view: true }
    useCyberspace.setState({ focus })
    useWildOrbit.setState({ shown })
    useCyberspace.setState({ focus: { ...focus } })
    expect(useWildOrbit.getState().shown).toBe(shown)
    useCyberspace.setState({ focus: { ...focus, label: 'EARTH' } })
    expect(useWildOrbit.getState().shown).toBeNull()
    useCyberspace.setState({ focus })
    useWildOrbit.setState({ shown })
    useCyberspace.setState({ focus: null })
    expect(useWildOrbit.getState().shown).toBeNull()
  })
})

describe('a wild well\'s facts: EFFECT, its orbit, distances in gibsons and metres with the way to them, the same in the chip and the CODEX', () => {
  const facts = (m: { all: () => Host[] }): Record<string, string> => Object.fromEntries(classed(m, 'codexwatch__fact').map((f) => { const v = f.children[1] as Host; return [textOf(f.children[0] as Host), String(v.props['aria-label'] ?? textOf(v))] }))
  it('in the chip\'s DETAILS and in the CODEX row alike', async () => {
    beside()
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
    // You a few hundred gibsons off it, so the distance is a real one.
    const c = wildCentreAt(well, NOW)
    useCyberspace.setState({ cursor: { x: c.x - 100n, y: c.y, z: c.z }, plane: well.plane })
    checkWildHere()
    const chip = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    await chip.press('DETAILS'); await settle()
    const codex = await mount(createElement(CodexWells))
    const a = facts(chip), b = facts(codex)
    expect(Object.keys(a)).toEqual(['Pull', 'Effect', 'Orbit', 'Speed', 'Since', 'Drifted', 'Distance', 'Home'])
    // SPEED: the chip how fast it goes now, the CODEX its slowest to fastest (owner, 2026-12-29); the rest alike.
    expect(a.Speed).toBe(speedWords(wildSpeedAt(well, NOW)))
    expect(b.Speed).toBe(speedRangeWords(well))
    expect({ ...a, Speed: '' }).toEqual({ ...b, Speed: '' })
    // Its code after its name, in the chip's details and in the CODEX alike.
    for (const m of [chip, codex]) expect(classed(m, 'codexwatch__name').map(textOf)).toEqual([`Wild well${wildCode(well.id)}`])
    expect(a.Effect).toBe(`${well.reach.toLocaleString('en-US')} gibsons`)
    expect(a.Orbit).toBe(orbitWords(well))
    for (const k of ['Distance', 'Home']) expect(a[k]).toMatch(/^([\d,]+|2\^\d+) gibsons? · [\d.]+ \S+$/)
    expect(a.Distance).toMatch(/^(99|100|101) gibsons · /)
    // Gibsons spelled out everywhere in the details: never a lone G, which reads as gravity beside a well.
    for (const v of Object.values(a)) expect(v).not.toMatch(/\bG\b/)
    // The way to it and to its HOME: SAVED's arrow, beside DISTANCE and HOME, in both.
    for (const m of [chip, codex]) {
      const values = classed(m, 'codexwatch__value')
      const arrows = values.map((v) => classedIn(v, 'saved-arrow').length)
      expect(arrows).toEqual([0, 0, 0, 0, 0, 0, 1, 1])
    }
    // The picture with its name and size beside it; every fact in one table under them (one label column, one value
    // column: never two tables); the buttons in one row under everything.
    const hit = classed(chip, 'codexwatch__hit')[0]
    const parts = (hit.children as Host[]).filter((h) => typeof h !== 'string').map((h) => String(h.props.className ?? ''))
    expect(parts.length).toBe(4)
    expect(parts.map((c, i) => c.includes(['codex-frame', 'codexwatch__words', 'codexwatch__facts--all', 'codexwatch__acts'][i]))).toEqual([true, true, true, true])
    expect(classedIn(hit, 'codexwatch__facts').length).toBe(1)
    expect(classedIn(classedIn(hit, 'codexwatch__words')[0], 'codexwatch__fact').length).toBe(0)
    expect(classedIn(classedIn(hit, 'codexwatch__facts--all')[0], 'codexwatch__fact').map((f) => textOf(f.children[0] as Host))).toEqual(['Pull', 'Effect', 'Orbit', 'Speed', 'Since', 'Drifted', 'Distance', 'Home'])
    await chip.unmount()
    await codex.unmount()
  })

  it('the arrow points the way to it: to your right, the arrow turns to the right', async () => {
    beside()
    const axes = useCyberspace.getState().axes()
    // A well straight off to the right of the view, level with you.
    const c = wildCentreAt(well, NOW)
    const step = 100n * BigInt(axes.right.dir)
    const at = { ...c }
    at[axes.right.axis] = c[axes.right.axis] - step
    useCyberspace.setState({ cursor: at, plane: well.plane })
    checkWildHere()
    const chip = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    await chip.press('DETAILS'); await settle()
    const arrow = classedIn(classed(chip, 'codexwatch__value')[6], 'saved-arrow')[0]
    expect((arrow.props.style as Record<string, string>)['--deg']).toBe('90deg')
    await chip.unmount()
  })

  it('the HOME arrow points to its home, not to the well: home to your right, its arrow turns right and the well\'s does not', async () => {
    beside()
    const axes = useCyberspace.getState().axes()
    const h = wildHomeAt(well)
    const at = { ...h }
    at[axes.right.axis] = h[axes.right.axis] - 100n * BigInt(axes.right.dir)
    useCyberspace.setState({ cursor: at, plane: well.plane })
    checkWildHere()
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
    const codex = await mount(createElement(CodexWells)); await settle()
    const deg = (i: number): string => (classedIn(classed(codex, 'codexwatch__value')[i], 'saved-arrow')[0].props.style as Record<string, string>)['--deg']
    expect(deg(7)).toBe('90deg')
    expect(deg(6)).not.toBe('90deg')
    await codex.unmount()
  })

  it('the arrows follow the view, in the chip and in the CODEX: a quarter turn left, the arrow to your right points ahead', async () => {
    const g = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
    const real = { raf: g.requestAnimationFrame, cancel: g.cancelAnimationFrame }
    const frames: Array<(t: number) => void> = []
    g.requestAnimationFrame = (cb: (t: number) => void): number => frames.push(cb)
    g.cancelAnimationFrame = (): void => {}
    const frame = async (): Promise<void> => { for (const cb of frames.splice(0)) cb(0); await settle() }
    beside()
    const axes = useCyberspace.getState().axes()
    const c = wildCentreAt(well, NOW)
    const at = { ...c }
    at[axes.right.axis] = c[axes.right.axis] - 100n * BigInt(axes.right.dir)
    useCyberspace.setState({ cursor: at, plane: well.plane })
    checkWildHere()
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
    const chip = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    await chip.press('DETAILS'); await settle()
    const codex = await mount(createElement(CodexWells)); await settle()
    const deg = (m: { all: () => Host[] }): string => (classedIn(classed(m, 'codexwatch__value')[6], 'saved-arrow')[0].props.style as Record<string, string>)['--deg']
    try {
      await frame()
      expect([deg(chip), deg(codex)]).toEqual(['90deg', '90deg'])
      // Only the camera turns, a quarter to the right: the well, on your right before, is ahead now.
      const was = cameraPose.clone()
      cameraPose.setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2)
      try {
        await frame()
        expect([deg(chip), deg(codex)]).toEqual(['0deg', '0deg'])
      } finally { cameraPose.copy(was) }
    } finally {
      await chip.unmount()
      await codex.unmount()
      g.requestAnimationFrame = real.raf
      g.cancelAnimationFrame = real.cancel
    }
  })

  it('in another plane, nothing to view: VIEW WELL, VIEW HOME, ORBIT and TARGET stand off, its distances say so', async () => {
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
    useCyberspace.setState({ cursor: wildCentreAt(well, NOW), plane: well.plane === 0 ? 1 : 0 })
    const codex = await mount(createElement(CodexWells)); await settle()
    const buttons = codex.all().filter((h) => h.type === 'button')
    const off = Object.fromEntries(buttons.map((b) => [textOf(b), b.props.disabled === true]))
    expect(off).toEqual({ 'VIEW WELL': true, 'VIEW HOME': true, ORBIT: true, TARGET: true, UNWATCH: false })
    expect([facts(codex).Distance, facts(codex).Home]).toEqual(['Another plane', 'Another plane'])
    await codex.unmount()
  })

  it('the stylesheet: picture and name, one table of facts across, the buttons one row of equal widths; four in two rows of two', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.codexwatch__hit--well \{ display: grid; grid-template-columns: auto minmax\(0, 1fr\); grid-template-areas: "art words" "more more" "acts acts";/)
    expect(css).toMatch(/\.codexwatch__hit--well > \.codexwatch__acts \{ grid-area: acts; display: grid; grid-template-columns: repeat\(auto-fit, minmax\(88px, 1fr\)\);/)
    expect(css).toMatch(/\.codexwatch__hit--well > \.codexwatch__acts:has\(> :nth-child\(4\)\) \{ grid-template-columns: 1fr 1fr; \}/)
    expect(css).toMatch(/\.codexwatch__value--wrap \{ white-space: normal; \}/)
    // On a phone on its side the card's table sits beside its picture, no name line, all seven facts one table.
    expect(css).toMatch(/\.welllist__card \.codexwatch__hit--well \{ grid-template-columns: auto minmax\(0, 1fr\) auto; grid-template-areas: "art more acts";/)
    expect(css).toMatch(/\.welllist__card \.codexwatch__words \{ display: none; \}/)
    // A label stays beside its value's first line when the value wraps.
    expect(css).toMatch(/\.codexwatch__hit--well \.codexwatch__label \{ align-self: start; line-height: 15px; \}/)
    // The flat orbit's metres under its gibsons when narrow, the dot only while they share a line.
    expect(css).toMatch(/\.codexwatch__parts \{ display: flex; flex-wrap: wrap; margin-left: -1\.6em; \}/)
    expect(css).toMatch(/\.codexwatch__value \{[^}]*overflow: hidden/)
  })
})

describe('the CODEX\'s WELLS section', () => {
  it('a row a watched well: size, pull, since, drifted, distance, home; VIEW WELL, ORBIT on and off, UNWATCH', async () => {
    beside()
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
    const m = await mount(createElement(CodexWells))
    const row = classed(m, 'codexwatch__row--well')[0]
    expect(row).toBeDefined()
    const words = textOf(row)
    for (const w of ['Wild well', 'Small', 'Pull', `${well.strength}X`, 'Speed', 'Since', 'Block 930,000', 'Drifted', 'Distance', 'Home']) expect(words).toContain(w)
    // Every fact short: no long count of gibsons that the row would cut off (far ones as a power of 2).
    const values = classed(m, 'codexwatch__value').map(textOf)
    expect(values.length).toBe(8)
    for (const v of values) expect(v.length).toBeLessThanOrEqual(40)
    expect(values.join(' ')).not.toMatch(/\d{1,3}(,\d{3}){3,}/)
    expect(m.buttons(/VIEW WELL|VIEW HOME|ORBIT|UNWATCH/).map(textOf)).toEqual(['VIEW WELL', 'VIEW HOME', 'ORBIT', 'UNWATCH'])
    const view = vi.spyOn(useCyberspace.getState(), 'viewAt').mockImplementation(() => {})
    try {
      await m.press('ORBIT'); await settle()
      expect(useWildOrbit.getState().shown?.well.id).toBe(well.id)
      expect(useWildOrbit.getState().shown?.points.length).toBeGreaterThan(96 * 3 * 6)
      await m.press('ORBIT'); await settle()
      expect(useWildOrbit.getState().shown).toBeNull()
      await m.press('VIEW WELL'); await settle()
      expect(view).toHaveBeenCalled()
      const at = view.mock.calls[view.mock.calls.length - 1][0]
      expect(at).toEqual(wildCentreAt(well, NOW))
    } finally { view.mockRestore() }
    await m.press('UNWATCH'); await settle()
    expect(classed(m, 'codexwatch__row--well')).toHaveLength(0)
    expect(published.n).toBe(0)
    await m.unmount()
  })
})

describe('nothing changes or removes a wild well', () => {
  it('the placed wells\' own changes refuse its id, and placed wells changing keep it in the field', async () => {
    expect(await pickUpWell('any-room', well.id)).toBe(false)
    expect(setWellStrength('any-room', well.id, '2')).not.toBeNull()
    wellField.setWild(appliedOf([well]), 0)
    wellField.set([], 0, true)
    expect(wellField.slotOf(wildKey(well, 0))).toBeGreaterThanOrEqual(0)
    wellField.setWild([], 0)
    expect(published.n).toBe(0)
  })
})

describe('docked in a parking orbit (owner, 2026-12-31: "the warning triangle icon in the gravity well chip should turn into a cyan breathing Orbit icon")', () => {
  it('the triangle\'s place holds the cyan orbit mark while docked, the same slot and size, no text; leaving, the triangle again', async () => {
    const { useOrbitDocked } = await import('../../store/shipOrbit')
    beside()
    const m = await mount(createElement(AuroraChip))
    const k = wildKey(well, 0)
    const chip = (): Host => classed(m, 'statchip--aurora')[0]
    const slot = (): Host => classedIn(chip(), 'statchip__pullslot')[0]
    useWellPull.setState({ wells: new Set([k]), warned: new Set([k]), on: true }); await settle()
    expect(classedIn(slot(), 'pullmark')).toHaveLength(1)
    const text = textOf(chip())
    // Docked: the pull is set aside (no triangle), the orbit mark in its place.
    useOrbitDocked.setState({ docked: true })
    useWellPull.setState({ wells: new Set(), warned: new Set() }); await settle()
    expect(String(slot().props.className).split(' ')).toContain('is-on')
    expect(classedIn(slot(), 'pullmark')).toHaveLength(0)
    const mark = classedIn(slot(), 'orbitmark')
    expect(mark).toHaveLength(1)
    expect(String(mark[0].props.width)).toBe('18')
    expect(String(mark[0].props.className)).toMatch(/lucide-orbit/)
    expect(String(chip().props['aria-label'])).toContain('Docked in orbit.')
    expect(textOf(chip())).toBe(text)
    // Leaving: back to the triangle while it pulls.
    useOrbitDocked.setState({ docked: false })
    useWellPull.setState({ wells: new Set([k]), warned: new Set([k]) }); await settle()
    expect(classedIn(slot(), 'orbitmark')).toHaveLength(0)
    expect(classedIn(slot(), 'pullmark')).toHaveLength(1)
    await m.unmount()
    // Cyan (the HUD's accent), breathing slowly, still under reduced motion.
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.orbitmark \{ color: var\(--accent\);[^}]*animation: orbitmark 3\.2s ease-in-out infinite; \}/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.orbitmark \{ animation: none; \} \}/)
  })
})
