/**
 * nowPlayingRowLayout.test.tsx - NOW PLAYING in the status row, measured in a real browser (owner, 2026-12-06).
 *
 * "i noticed the audio chip is a different size than every other chip, and it gets its own row when it doesn't need
 * it." It was the old presence pill (a 29px column with a 100% wide head) drawn among the statuses under the row, one
 * line of its own. Now it is a count chip in the status row, after NEARBY and who is here (hud/NowPlaying.tsx).
 *
 * The real NowPlayingChip, rendered with the app's own stylesheet into the row as App.tsx and ChainExplorer.tsx draw
 * it, in headless Chromium at 360x800, 390x844 and 430x932 upright and 844x390 on its side, in MAIN (TERRAIN's big
 * compass) and in VIEW:
 *   - the audio chip is exactly as tall as CHAIN, NEARBY and who is here, with their padding, font and chamfer;
 *   - it sits on the row's first line whenever the row has room for it, and wraps only when it has not;
 *   - its box never changes as the count goes from 1 to 2, or MUTE ALL turns on;
 *   - open, its list keeps one width whatever plays, and a long title ends in an ellipsis;
 * and at 360 and 390, in MAIN and VIEW, what is under the row (the notice line, TAP FOR SOUND, the fold arrow) starts
 * right under the row's lowest chip as NEARBY, its +N, who is here or NOW PLAYING come and go: in VIEW the fullest row
 * (NEARBY 168 +12) is one line with no height kept for a second, so nothing under it moves (fitStatusRow: tight before
 * it wraps, a kept height only beside TERRAIN's big compass); in MAIN the room kept for a second line is given back
 * while that line is empty (owner, 2026-12-11, HYPERSPACE READY's gap; InstrumentStack.tsx liftFoldArrow), so what is
 * under the row moves only with a chip wrapping onto that line or leaving it, by the fold's glide in the app.
 * Nothing is fetched: the page is set from a string, every request but data: refused. With NOWPLAYING_SHOTS=1 each
 * case is also saved as a picture (onosendai/screenshots-audio-chip/after-*.png). Skipped, saying so, where
 * Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser, type Page } from 'playwright'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { NowPlayingChip } from '../NowPlaying'
import { SpeakeasyChip } from '../SpeakeasyChip'
import { useSpeakeasyMode, toActive } from '../../store/speakeasyMode'
import { useStatusPanel } from '../statusPanels'
import { boxesIn, fitStatusRow, flareChipFits, liftFoldArrow, readFoldLift, topIn } from '../InstrumentStack'
import { cardKey, useHiddenAudio, worldKey, type AudioEntry } from '../../store/useHiddenAudio'
import { useSoundMutes } from '../../store/useSoundMutes'
import { useTvMusic } from '../../store/useTvMusic'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const APP = readFileSync(fileURLToPath(new URL('../../App.tsx', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('nowPlayingRowLayout: Playwright Chromium is not installed here; the NOW PLAYING row layout test is skipped')
const SHOTS = process.env.NOWPLAYING_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/screenshots-audio-chip' : null

const SIZES = [
  { name: '360x800', w: 360, h: 800 },
  { name: '390x844', w: 390, h: 844 },
  { name: '430x932', w: 430, h: 932 },
  { name: '844x390', w: 844, h: 390 },
]

const LONG = 'A very long field recording of rain on a tin roof somewhere far out past the last sector anyone has walked'
const one: Record<string, AudioEntry> = { [worldKey('w1')]: { phase: 'playing', title: 'Trickling water', mode: 'world', itemKey: 'w1', trackId: 't1' } }
const two: Record<string, AudioEntry> = { ...one, [cardKey('c1')]: { phase: 'playing', title: LONG, mode: 'card', itemKey: 'c1', trackId: 't2' } }

const markup: Record<string, string> = {}

type Chips = { nearby: false | number | 'plus'; people: boolean; flare?: boolean; door?: string }
const ALL: Chips = { nearby: 4, people: true }

/**
 * The row as ChainExplorer.tsx draws it, CHAIN's chip with its marks, then App's beside: NEARBY (with a +N or not), who
 * is here, NOW PLAYING; under it the notice line, TAP FOR SOUND among the statuses and the fold arrow.
 */
const stack = (audio: string, view: boolean, chips: Chips = ALL): string => '<div class="instruments instruments--shown">'
  + '<div class="instruments__group instruments__group--row"><div class="explorer"><div class="explorer__chiprow statusrow">'
  + '<button class="explorer__toggle explorer__toggle--compact chamfered is-ok"><svg class="explorer__icon" width="13" height="13"></svg><span class="explorer__words">CHAIN</span>'
  + '<span class="explorer__bar"><i></i></span><span class="livedot livedot--live"></span><svg class="explorer__chev" width="12" height="12"></svg></button>'
  // The speakeasy door first after CHAIN (hud/SpeakeasyChip.tsx), while the relay places you inside one.
  + (chips.door ?? '')
  + (chips.nearby === false ? '' : `<button class="statchip statchip--nearby chamfered${chips.nearby === 'plus' ? ' is-fresh' : ''}"><svg width="13" height="13"></svg><span class="statchip__n">${chips.nearby === 'plus' ? 168 : chips.nearby}</span>${chips.nearby === 'plus' ? '<span class="statchip__plus">+12</span>' : ''}</button>`)
  + (chips.people ? '<div class="statchip-wrap" role="status"><button class="statchip statchip--presence chamfered"><svg width="13" height="13"></svg><span class="statchip__n">2</span></button></div>' : '')
  + audio
  // A beacon flare's chip after NOW PLAYING (hud/FlareChip.tsx): the lighter's face, the flame, +N for the others.
  + (chips.flare ? '<button class="statchip statchip--flare chamfered"><span class="pfp pfp--fallback" style="width:18px;height:18px"></span><span class="flare-mark"><svg width="13" height="13"></svg></span><span class="statchip__plus">+3</span></button>' : '')
  + '</div></div>'
  + '<div class="hudnotices" role="status"><div class="hudnotices__first"><button class="hudnotice hudnotice--warn chamfered"><span class="hudnotice__words">PUBLISHING PAUSED</span></button></div></div></div>'
  + '<div class="instruments__group instruments__group--return"></div><div class="instruments__group instruments__group--status">'
  + '<div class="hyperbar presence hyperbar--found" role="status"><button class="presence__head"><svg width="12" height="12"></svg><span class="hyperbar__label">TAP FOR SOUND 1</span></button></div></div>'
  + '<div class="instruments__group instruments__group--toast"></div>'
  + '<button class="chipfold chamfered" aria-label="Fold">‹</button></div>'
  + `<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div></div>`
  + (view ? '' : '<div class="terrainview"></div>')

beforeAll(async () => {
  useSoundMutes.setState({ tracks: new Set(), master: false, ready: true })
  useTvMusic.setState({ track: null, muted: false })
  useHiddenAudio.setState({ entries: one })
  markup.one = renderToString(createElement(NowPlayingChip))
  useHiddenAudio.setState({ entries: two })
  markup.two = renderToString(createElement(NowPlayingChip))
  useSoundMutes.setState({ master: true })
  markup.muted = renderToString(createElement(NowPlayingChip))
  useSoundMutes.setState({ master: false })
  useStatusPanel.setState({ open: 'audio' })
  markup.open = renderToString(createElement(NowPlayingChip))
  useHiddenAudio.setState({ entries: one })
  markup.openOne = renderToString(createElement(NowPlayingChip))
  useStatusPanel.setState({ open: null })
  // The door: inside two speakeasies, then inside the named one, its name longer than the chip's cap.
  const here = [
    { region: '0fe6b3deeb67e952f852e8c1df15', name: 'fiatjafs-speakeasy-upstairs', url: 'wss://relay.onosendai.tech/C/0fe6b3deeb67e952f852e8c1df15', created_at: 1 },
    { region: '0fe6', name: null, url: 'wss://relay.onosendai.tech/C/0fe6', created_at: 1 },
  ]
  useSpeakeasyMode.setState({ place: here[0].region + 'a'.repeat(36), here, active: null })
  markup.door = renderToString(createElement(SpeakeasyChip))
  useSpeakeasyMode.setState({ active: toActive(here[0]) })
  markup.doorActive = renderToString(createElement(SpeakeasyChip))
  useSpeakeasyMode.setState({ active: toActive(here[1]) })
  markup.doorShort = renderToString(createElement(SpeakeasyChip))
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 90_000)
let browser: Browser | null = null
afterAll(async () => { await browser?.close() })

type Box = { l: number; t: number; r: number; b: number }

/** The stack drawn, then the row fitted to its fullest case and what follows it placed, as the app's useStatusRowHeight does on every change. */
async function setStack(tab: Page, html: string): Promise<void> {
  await tab.evaluate((h) => { document.querySelector('.app')!.innerHTML = h }, html)
  await tab.evaluate(`(() => { ${[boxesIn, topIn, readFoldLift, liftFoldArrow].map((f) => f.toString()).join('\n')}`
    + ` const row = document.querySelector('.statusrow'); const fit = (${fitStatusRow.toString()})(row);`
    + ` row.classList.toggle('statusrow--tight', fit.tight); row.style.minHeight = fit.reserve > 0 ? fit.reserve + 'px' : '';`
    + ` liftFoldArrow(document.querySelector('.instruments')) })()`)
}
type Look = { h: string; pad: string; font: string; chamfer: string }
type Measured = {
  row: Box; rowMax: number; gap: number; chain: Box; nearby: Box; people: Box; audio: Box
  looks: Record<'nearby' | 'people' | 'audio', Look>; icon: number; drop: Box | null; ellipsis: boolean
}

async function measure(w: number, h: number, mode: 'MAIN' | 'VIEW'): Promise<Record<'one' | 'two' | 'muted' | 'open' | 'openOne', Measured>> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
  const out = {} as Record<'one' | 'two' | 'muted' | 'open' | 'openOne', Measured>
  for (const k of ['one', 'two', 'muted', 'open', 'openOne'] as const) {
    await setStack(tab, stack(markup[k]!, mode === 'VIEW'))
    out[k] = await tab.evaluate(() => {
      const box = (e: Element | null): { l: number; t: number; r: number; b: number } => {
        const r = e!.getBoundingClientRect()
        return { l: r.left, t: r.top, r: r.right, b: r.bottom }
      }
      const look = (sel: string): { h: string; pad: string; font: string; chamfer: string } => {
        const s = getComputedStyle(document.querySelector(sel)!)
        return { h: s.height, pad: `${s.paddingLeft} ${s.paddingRight}`, font: `${s.fontSize} ${s.fontFamily}`, chamfer: s.getPropertyValue('--chamfer').trim() }
      }
      const drop = document.querySelector('.nowplaying__drop')
      const long = [...document.querySelectorAll('.nowplaying__drop .presence__name')].find((n) => (n.textContent ?? '').startsWith('A very long')) as HTMLElement | undefined
      const row = document.querySelector('.statusrow')!
      return {
        row: box(row),
        rowMax: parseFloat(getComputedStyle(row).maxWidth),
        gap: parseFloat(getComputedStyle(row).columnGap),
        chain: box(document.querySelector('.explorer__toggle--compact')),
        nearby: box(document.querySelector('.statchip--nearby')),
        people: box(document.querySelector('.statchip--presence')),
        audio: box(document.querySelector('.statchip--audio')),
        looks: { nearby: look('.statchip--nearby'), people: look('.statchip--presence'), audio: look('.statchip--audio') },
        icon: document.querySelector('.statchip--audio svg')!.getBoundingClientRect().width,
        drop: drop ? box(drop) : null,
        ellipsis: long ? long.scrollWidth > long.clientWidth && getComputedStyle(long).textOverflow === 'ellipsis' : false,
      }
    })
    if (SHOTS) await tab.screenshot({ path: `${SHOTS}/after-${w}x${h}-${mode.toLowerCase()}-${k}.png` })
  }
  await ctx.close()
  return out
}

describe('NOW PLAYING is in the status row', () => {
  it('App hands it to the row with NEARBY and who is here, after them (a flare\'s chip after it), and no longer draws it among the statuses', () => {
    expect(APP).toContain('beside={<><SpeakeasyChip /><NearbyChip /><PresenceChip /><NowPlayingChip /><FlareChip /></>}')
    expect(APP.match(/<NowPlayingChip \/>/g)).toHaveLength(1)
  })
})

describe.skipIf(!HAVE_CHROMIUM)('NOW PLAYING in the status row, in a real browser', () => {
  for (const { name, w, h } of SIZES) {
    for (const mode of ['MAIN', 'VIEW'] as const) {
      it(`${name} ${mode}: one size with every chip, on the row's line when there is room, steady as it changes`, async () => {
        const m = await measure(w, h, mode)
        const { one: c } = m
        const height = (b: Box): number => b.b - b.t
        // One size: CHAIN's, NEARBY's and who is here's height, padding, font and chamfer.
        expect(height(c.audio), 'audio chip height').toBeCloseTo(height(c.chain), 1)
        expect(height(c.audio)).toBeCloseTo(height(c.nearby), 1)
        expect(c.looks.audio).toEqual(c.looks.nearby)
        expect(c.looks.audio).toEqual(c.looks.people)
        expect(c.icon, 'the audio mark at the row\'s 13px').toBeCloseTo(13, 0)
        // On the row's first line when it fits there; wrapped only when it does not.
        const needed = c.people.r + c.gap + (c.audio.r - c.audio.l) - c.row.l
        if (c.chain.t === c.people.t && needed <= c.rowMax) {
          expect(c.audio.t, `audio top ${c.audio.t}, CHAIN's ${c.chain.t}`).toBeCloseTo(c.chain.t, 1)
          expect(c.audio.l, 'right after who is here').toBeCloseTo(c.people.r + c.gap, 1)
        } else {
          // The row is genuinely full: the chip starts the next line, flush left, the row's gap under the line above.
          expect(c.audio.t).toBeGreaterThan(c.chain.t)
        }
        // VIEW's small compass leaves room for CHAIN and all three count chips on one line, tight where it must be.
        if (mode === 'VIEW') expect(c.audio.t, `${name}: VIEW's small compass leaves room for the whole row`).toBeCloseTo(c.chain.t, 1)
        // Steady: two playing, MUTE ALL on, or open, the chip keeps its box and nothing in the row moves.
        for (const k of ['two', 'muted', 'open', 'openOne'] as const) {
          expect(m[k].audio, `${k}: the audio chip's box`).toEqual(c.audio)
          expect(m[k].row, `${k}: the row's box`).toEqual(c.row)
        }
        // Open, the list under the row keeps one width whatever plays; a long title ends in an ellipsis.
        expect(m.open.drop).not.toBeNull()
        expect(m.open.drop!.r - m.open.drop!.l).toBeCloseTo(m.openOne.drop!.r - m.openOne.drop!.l, 1)
        expect(m.open.drop!.t).toBeGreaterThanOrEqual(c.row.b)
        expect(m.open.ellipsis, 'the long title truncates').toBe(true)
      }, 60_000)
    }
  }
})

/** The chips that come and go while audio plays, and audio starting and stopping: each a state of the row. */
const STATES: { name: string; chips: Chips; audio: boolean }[] = [
  { name: 'all, audio playing', chips: ALL, audio: true },
  { name: 'NEARBY gone', chips: { ...ALL, nearby: false }, audio: true },
  { name: 'NEARBY with +12 and three figures', chips: { ...ALL, nearby: 'plus' }, audio: true },
  { name: 'who is here gone', chips: { ...ALL, people: false }, audio: true },
  { name: 'NEARBY and who is here gone', chips: { nearby: false, people: false }, audio: true },
  { name: 'audio stopped', chips: ALL, audio: false },
  { name: 'audio stopped, +12', chips: { ...ALL, nearby: 'plus' }, audio: false },
  { name: 'nothing but CHAIN', chips: { nearby: false, people: false }, audio: false },
]

describe.skipIf(!HAVE_CHROMIUM)('what is under the status row starts right under its lowest chip as its chips come and go', () => {
  for (const { name, w, h } of SIZES.filter((s) => s.w < 400)) {
    for (const mode of ['MAIN', 'VIEW'] as const) {
      it(`${name} ${mode}: the notice line, TAP FOR SOUND and the fold arrow under the lowest chip, still in VIEW`, async () => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
          + `<style>${CHAMFER}\n${CSS}\n*{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
        const under: Record<string, number[]> = {}
        const rows: Record<string, { h: number; kept: string; tight: boolean; tops: number[]; widths: number[]; foot: number }> = {}
        for (const st of STATES) {
          await setStack(tab, stack(st.audio ? markup.one! : '', mode === 'VIEW', st.chips))
          under[st.name] = await tab.evaluate(() => ['.hudnotices', '.instruments__group--status > *', '.chipfold'].map((q) => document.querySelector(q)!.getBoundingClientRect().top))
          rows[st.name] = await tab.evaluate(() => {
            const row = document.querySelector('.statusrow') as HTMLElement
            const kids = [...row.querySelectorAll('.explorer__toggle--compact, .statchip')].map((k) => k.getBoundingClientRect())
            return { h: row.getBoundingClientRect().height, kept: row.style.minHeight, tight: row.classList.contains('statusrow--tight'), tops: kids.map((k) => k.top), widths: [...row.querySelectorAll('.statchip--presence, .statchip--audio')].map((k) => k.getBoundingClientRect().width), foot: Math.max(...kids.map((k) => k.bottom)) }
          })
          if (SHOTS && (st.name === 'all, audio playing' || st.name === 'nothing but CHAIN' || st.name === 'NEARBY with +12 and three figures')) {
            const what = st.name === 'nothing but CHAIN' ? 'chain-only' : st.name.startsWith('NEARBY with') ? 'fullest' : 'all'
            await tab.screenshot({ path: `${SHOTS}/after-${w}x${h}-${mode.toLowerCase()}-${what}.png` })
          }
        }
        await ctx.close()
        // Which size and mode keep a height for a second line, and how much (the report reads this line).
        console.log(`statusrow ${name} ${mode}: tight ${rows[STATES[0].name].tight}, kept height ${rows[STATES[0].name].kept || 'none'}`)
        // Tight or not is the fullest case's, whatever is drawn: the chips never change size as others come and go.
        for (const st of STATES) expect(rows[st.name].tight, `${st.name}: tight as the fullest case decided`).toBe(rows[STATES[0].name].tight)
        // Who is here and NOW PLAYING alike, in every state.
        for (const st of STATES) if (rows[st.name].widths.length === 2) expect(rows[st.name].widths[0]).toBeCloseTo(rows[st.name].widths[1], 1)
        if (mode === 'VIEW') {
          // VIEW: the fullest row on one line, and no height kept for a second.
          const fullest = rows['NEARBY with +12 and three figures']
          expect(fullest.tops.every((t) => Math.abs(t - fullest.tops[0]) <= 0.5), `fullest row on one line: ${fullest.tops.join(', ')}`).toBe(true)
          expect(rows[STATES[0].name].kept, 'VIEW keeps no second line').toBe('')
          expect(fullest.h).toBeCloseTo(44, 0)
        }
        // The notice line right under the row's lowest chip, the stack's 8px gap between, in every state.
        for (const st of STATES) expect(Math.abs(under[st.name][0] - (rows[st.name].foot + 8)), `${st.name}: the notice line at ${under[st.name][0]}, the lowest chip's foot ${rows[st.name].foot}`).toBeLessThanOrEqual(0.5)
        // Everything under the row moves together, and only as far as the row's lowest chip does: in VIEW, not at all.
        const first = under[STATES[0].name]
        const firstFoot = rows[STATES[0].name].foot
        for (const st of STATES) {
          const by = rows[st.name].foot - firstFoot
          if (mode === 'VIEW') expect(Math.abs(by), `${st.name}: VIEW's row keeps one line`).toBeLessThanOrEqual(0.5)
          under[st.name].forEach((t, i) => expect(Math.abs(t - first[i] - by), `${st.name}: ${['the notice line', 'TAP FOR SOUND', 'the fold arrow'][i]} at ${t}, was ${first[i]}, the row's foot moved ${by}`).toBeLessThanOrEqual(0.5))
        }
      }, 60_000)
    }
  }
})

describe.skipIf(!HAVE_CHROMIUM)('a beacon flare\'s chip after NOW PLAYING (review of #1250)', () => {
  for (const { name, w, h } of SIZES.filter((s) => s.w < 400)) {
    for (const mode of ['MAIN', 'VIEW'] as const) {
      it(`${name} ${mode}: every chip showing, NOW PLAYING and everything under the row stay where they were`, async () => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
          + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
        const look = async (flare: boolean): Promise<{ audio: Box; under: number[]; flare: Box | null; chain: Box; drawn: boolean }> => {
          await setStack(tab, stack(markup.one!, mode === 'VIEW', { nearby: 'plus', people: true, flare }))
          // The chip drawn only where it fits, as hud/FlareChip.tsx does before paint.
          await tab.evaluate(`(() => { const c = document.querySelector('.statchip--flare'); if (c) c.style.display = (${flareChipFits.toString()})(c) ? '' : 'none' })()`)
          return tab.evaluate(() => {
            const box = (e: Element | null): { l: number; t: number; r: number; b: number } | null => {
              if (!e) return null
              const r = e.getBoundingClientRect()
              return { l: r.left, t: r.top, r: r.right, b: r.bottom }
            }
            return {
              audio: box(document.querySelector('.statchip--audio'))!,
              chain: box(document.querySelector('.explorer__toggle--compact'))!,
              flare: box(document.querySelector('.statchip--flare')),
              drawn: !!document.querySelector('.statchip--flare') && (document.querySelector('.statchip--flare') as HTMLElement).style.display !== 'none',
              under: ['.hudnotices', '.instruments__group--status > *', '.chipfold'].map((q) => document.querySelector(q)!.getBoundingClientRect().top),
            }
          })
        }
        const without = await look(false)
        const withFlare = await look(true)
        if (SHOTS || process.env.FLARE_ROW_SHOTS) await tab.screenshot({ path: `${process.env.FLARE_ROW_SHOTS ?? SHOTS}/row-every-chip-${w}x${h}-${mode.toLowerCase()}.png` })
        await ctx.close()
        console.log(`flare chip ${name} ${mode}: ${withFlare.drawn ? `drawn, top ${withFlare.flare!.t} (CHAIN ${withFlare.chain.t}), right ${withFlare.flare!.r} of ${w}` : 'no room: not drawn'}`)
        expect(withFlare.audio, 'NOW PLAYING never moves for the flare chip').toEqual(without.audio)
        if (withFlare.drawn) expect(withFlare.flare!.r, 'the flare chip inside the screen').toBeLessThanOrEqual(w)
        // MAIN keeps a second line on a phone: the chip has room there.
        if (mode === 'MAIN') expect(withFlare.drawn, 'MAIN draws it').toBe(true)
        withFlare.under.forEach((t, i) => expect(Math.abs(t - without.under[i]), `${['the notice line', 'TAP FOR SOUND', 'the fold arrow'][i]} at ${t}, was ${without.under[i]}`).toBeLessThanOrEqual(0.5))
      }, 60_000)
    }
  }
})

/** The door's states (closed with a count, open with a long name, open with a short one) under every other chip state. */
const DOOR_STATES: { name: string; chips: Chips; audio: boolean }[] = []
for (const door of ['door', 'doorActive', 'doorShort'] as const) {
  for (const st of STATES) DOOR_STATES.push({ name: `${door}: ${st.name}`, chips: { ...st.chips, door }, audio: st.audio })
}

describe.skipIf(!HAVE_CHROMIUM)('the speakeasy door in the status row (review of #1293)', () => {
  for (const { name, w, h } of SIZES) {
    for (const mode of ['MAIN', 'VIEW'] as const) {
      it(`${name} ${mode}: the door never wraps, and nothing under the row moves as it opens, closes or the counts come and go`, async () => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
          + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
        type Seen = { tight: boolean; kept: string; door: DOMRect; chain: DOMRect; foot: number; under: number[]; doorW: number; right: number }
        const seen: Record<string, Seen> = {}
        for (const st of DOOR_STATES) {
          await setStack(tab, stack(st.audio ? markup.one! : '', mode === 'VIEW', { ...st.chips, door: markup[st.chips.door!] }))
          seen[st.name] = await tab.evaluate(() => {
            const row = document.querySelector('.statusrow') as HTMLElement
            const kids = [...row.querySelectorAll('.explorer__toggle--compact, .statchip')].map((k) => k.getBoundingClientRect())
            const door = document.querySelector('.statchip--speakeasy')!.getBoundingClientRect()
            return {
              tight: row.classList.contains('statusrow--tight'),
              kept: row.style.minHeight,
              door: door.toJSON(),
              chain: document.querySelector('.explorer__toggle--compact')!.getBoundingClientRect().toJSON(),
              foot: Math.max(...kids.map((k) => k.bottom)),
              under: ['.hudnotices', '.instruments__group--status > *', '.chipfold'].map((q) => document.querySelector(q)!.getBoundingClientRect().top),
              doorW: door.width,
              right: Math.max(...kids.map((k) => k.right)),
            }
          })
          const shot = process.env.SPEAKEASY_ROW_SHOTS
          if (shot && st.name.endsWith('NEARBY with +12 and three figures')) await tab.screenshot({ path: `${shot}/row-${st.name.split(':')[0]}-${w}x${h}-${mode.toLowerCase()}.png` })
        }
        // A beacon flare's chip too, every other chip showing, drawn only where it fits (hud/FlareChip.tsx).
        const withFlare = async (flare: boolean): Promise<{ door: DOMRect; chain: DOMRect; audio: DOMRect; under: number[]; drawn: boolean }> => {
          await setStack(tab, stack(markup.one!, mode === 'VIEW', { nearby: 'plus', people: true, flare, door: markup.doorActive }))
          await tab.evaluate(`(() => { const c = document.querySelector('.statchip--flare'); if (c) c.style.display = (${flareChipFits.toString()})(c) ? '' : 'none' })()`)
          return tab.evaluate(() => ({
            door: document.querySelector('.statchip--speakeasy')!.getBoundingClientRect().toJSON(),
            chain: document.querySelector('.explorer__toggle--compact')!.getBoundingClientRect().toJSON(),
            audio: document.querySelector('.statchip--audio')!.getBoundingClientRect().toJSON(),
            under: ['.hudnotices', '.instruments__group--status > *', '.chipfold'].map((q) => document.querySelector(q)!.getBoundingClientRect().top),
            drawn: !!document.querySelector('.statchip--flare') && (document.querySelector('.statchip--flare') as HTMLElement).style.display !== 'none',
          }))
        }
        const noFlare = await withFlare(false)
        const flared = await withFlare(true)
        if (process.env.SPEAKEASY_ROW_SHOTS) await tab.screenshot({ path: `${process.env.SPEAKEASY_ROW_SHOTS}/row-door-flare-${w}x${h}-${mode.toLowerCase()}.png` })
        await ctx.close()
        console.log(`speakeasy door with a flare ${name} ${mode}: flare chip ${flared.drawn ? 'drawn' : 'no room: not drawn'}`)
        expect(Math.abs(flared.door.top - flared.chain.top), 'with a flare: the door on CHAIN\'s line').toBeLessThanOrEqual(0.5)
        expect(flared.door, 'the door never moves for the flare chip').toEqual(noFlare.door)
        expect(flared.audio, 'NOW PLAYING never moves for the flare chip').toEqual(noFlare.audio)
        flared.under.forEach((t, i) => expect(Math.abs(t - noFlare.under[i]), `with a flare: what is under the row`).toBeLessThanOrEqual(0.5))
        const fullest = seen['doorActive: NEARBY with +12 and three figures']
        console.log(`speakeasy door ${name} ${mode}: tight ${fullest.tight}, kept height ${fullest.kept || 'none'}, door ${fullest.doorW}px`)
        for (const st of DOOR_STATES) {
          const s = seen[st.name]
          // The door on CHAIN's line, right after it, in every state: it never wraps.
          expect(Math.abs(s.door.top - s.chain.top), `${st.name}: the door on CHAIN's line`).toBeLessThanOrEqual(0.5)
          expect(s.door.left).toBeGreaterThan(s.chain.right)
          // One width, closed or open, whatever the name.
          expect(s.doorW, `${st.name}: the door's width`).toBeCloseTo(84, 0)
          // Tight or not is the fullest case's, the door counted: no chip resizes as another comes or goes.
          expect(s.tight, `${st.name}: tight as the fullest case decided`).toBe(fullest.tight)
          expect(s.right, `${st.name}: inside the screen`).toBeLessThanOrEqual(w)
          // Never more lines than the fullest case keeps room for.
          expect(s.foot - s.chain.top, `${st.name}: within the row's kept height`).toBeLessThanOrEqual((parseFloat(fullest.kept) || 44) + 0.5)
          // The notice line right under the row's lowest chip.
          expect(Math.abs(s.under[0] - (s.foot + 8)), `${st.name}: the notice line under the lowest chip`).toBeLessThanOrEqual(0.5)
        }
        // Entering, switching and leaving (closed, open with a long or a short name) move nothing in the row or under it.
        for (const st of STATES) {
          const closed = seen[`door: ${st.name}`]
          for (const open of [seen[`doorActive: ${st.name}`], seen[`doorShort: ${st.name}`]]) {
            expect(Math.abs(open.foot - closed.foot), `${st.name}: the row's foot as the door opens`).toBeLessThanOrEqual(0.5)
            expect(Math.abs(open.right - closed.right), `${st.name}: the chips after the door as it opens`).toBeLessThanOrEqual(0.5)
            open.under.forEach((t, i) => expect(Math.abs(t - closed.under[i]), `${st.name}: what is under the row as the door opens`).toBeLessThanOrEqual(0.5))
          }
        }
      }, 120_000)
    }
  }
})
