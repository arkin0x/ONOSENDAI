/**
 * sidewaysCorners.test.ts - the two top corners of a phone on its side, with the app's own stylesheet in a real browser:
 *   - the compass is up in its corner once VIEW has given way to MAIN under a card that kept its size, and under the
 *     card while VIEW has it in the compass's columns (hud/DemoCoach.tsx keepCoachOffsets, run on the page as it is);
 *   - in a ship the toast (WALL, and the longest ones) is clear of the throttle, the row, a notice, the fuel, the card
 *     and the compass (hud/ToastChip.tsx placeToast, run on the page as it is), a target marker heading up through its
 *     place stops short of it, and it stands in the stack as ever on a phone held upright, on foot and on a desktop
 *     (beside the row where the stack has room across, else under it).
 * Skipped, saying so, where Playwright's Chromium is not installed.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { keepCoachOffsets } from '../DemoCoach'
import { placeToast } from '../ToastChip'
import { edgePlace, markerBox, boxesOverlap, type Reach } from '../../lib/markerClear'

const read = (p: string): string => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const CSS = [read('../ui/chamfer.css'), read('../../styles.css')].join('\n')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('sidewaysCorners: Playwright Chromium is not installed here; the test is skipped')

type Box = [number, number, number, number]
const meet = (a: Box, b: Box): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const COMPASS = '<div class="compassdock"><div class="compass-3d compass-3d--tappable" style="height:112px"></div></div>'
const CARD = '<div class="demo tutorial"><div class="demo__body" style="height:80px"></div></div>'
const VIEW = '<div id="mode" class="terraindock terraindock--view"></div>'
/** A toast as ToastChip draws it: WALL by default; `long` the longest ones there are. */
interface Words { label: string; meta: string; kind: string; reload?: boolean; sticky?: boolean }
const WALL: Words = { label: 'WALL', meta: 'Platform 4', kind: ' hyperbar--buildtoast hyperbar--walktoast' }
const LONG: Record<string, Words> = {
  forked: { label: 'CHAIN MAY HAVE FORKED', meta: 'Another tab moved first while this one was sending. Nothing more goes out from here. Reload.', kind: ' hyperbar--buildtoast', reload: true, sticky: true },
  cloud: { label: 'CLOUD COMPUTE JOB COMPLETE - 3f9a01bc', meta: 'Thanks for using HOSAKA!', kind: '' },
  ride: { label: 'HOSAKA RIDE COMPLETE - 3f9a01bc', meta: 'Checked on this device and signed. Thanks for using HOSAKA!', kind: '' },
  line: { label: 'WALL', meta: 'A grid line this device cannot cross. HOP takes you over it.', kind: ' hyperbar--buildtoast hyperbar--walktoast' },
}
const toastHtml = (t: Words): string => `<div class="hyperbar hyperbar--found hyperbar--toast${t.kind}" role="status"><svg class="toast__build" width="16" height="16"></svg><span class="hyperbar__text"><span class="hyperbar__label">${t.label}</span><span class="hyperbar__meta">${t.meta}</span></span>${t.reload ? '<button class="hyperbar__end">RELOAD</button>' : ''}${t.sticky ? '<span class="toast__dismiss">✕</span>' : ''}</div>`
const NOTICE = '<div class="hudnotices" role="status"><div class="hudnotices__first"><button class="hudnotice hudnotice--warn chamfered"><span class="hudnotice__words">HYPERSPACE RETRYING</span></button></div></div>'
/** The stack as App.tsx draws it, `row` px of chips on its top line, with the toast up; in a ship the throttle, as tall as the Sailfin's there (188px, or what the row leaves it), and its fuel. */
const stack = (o: { row: number; notice?: boolean; card?: boolean; seated: boolean; lever?: number; words?: Words }): string => '<div class="terrainview"></div>' + COMPASS + (o.card ? CARD : '')
  + `<div class="instruments instruments--shown"><div class="instruments__group instruments__group--row"><div class="statusrow"><button class="statchip chamfered" style="width:${o.row}px"></button></div>${o.notice ? NOTICE : ''}</div><div class="instruments__group instruments__group--toast">${toastHtml(o.words ?? WALL)}</div></div>`
  + (o.seated ? `<div><div class="touchpad touchpad--mode-walk touchpad--terrain"><span class="walkstick-slot"><div class="ship-throttle is-terrain" style="height:${o.lever ?? 168}px"></div><button class="ship-refuel chamfered" style="--lever:188px"><span>0</span></button></span></div></div>` : '')

let browser: Browser | null = null
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await chromium.launch() }, 60_000)
afterAll(async () => { await browser?.close() })

async function open(w: number, h: number, touch: boolean, html: string): Promise<import('playwright').Page> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const page = await ctx.newPage()
  await page.route('**/*', (r) => r.abort())
  await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}\n*{transition:none !important;animation:none !important}</style></head><body><div class="app">${html}</div></body></html>`)
  return page
}
const boxes = (page: import('playwright').Page): Promise<Record<string, Box | null>> => page.evaluate(() => Object.fromEntries(['.compass-3d', '.demo', '.hyperbar--toast', '.ship-throttle', '.ship-refuel', '.statusrow', '.hudnotices__first'].map((sel) => {
  const r = document.querySelector(sel)?.getBoundingClientRect()
  return [sel, r ? [r.left, r.top, r.right, r.bottom] : null]
}))) as Promise<Record<string, Box | null>>

describe.skipIf(!HAVE_CHROMIUM)('the top corners of a phone on its side', () => {
  for (const [w, h] of [[915, 320], [915, 412]] as const) {
    it(`the compass at ${w}x${h}: under the card in VIEW, back up in its corner in MAIN, and the same again`, async () => {
      const page = await open(w, h, true, COMPASS + CARD + VIEW)
      await page.evaluate(`window.stop = (${keepCoachOffsets.toString()})(document.querySelector('.demo'))`)
      const settle = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done()))) }))
      const card = (await boxes(page))['.demo']!
      for (let i = 0; i < 2; i++) {
        await settle()
        const view = await boxes(page)
        expect(view['.demo']![2], 'in VIEW the card is in the compass\'s columns').toBeGreaterThan(view['.compass-3d']![0])
        expect(meet(view['.compass-3d']!, view['.demo']!), 'the compass clear of it').toBe(false)
        await page.evaluate(() => { const d = document.getElementById('mode')!; d.className = 'terraindock'; document.querySelector('.app')!.insertAdjacentHTML('beforeend', '<div class="terrainview"></div>') })
        await settle()
        const main = await boxes(page)
        expect(main['.demo']![3] - main['.demo']![1], 'the card as tall as before').toBeCloseTo(card[3] - card[1], 0)
        expect(main['.compass-3d']![1], 'the compass in its corner').toBe(12)
        await page.evaluate(() => { document.getElementById('mode')!.className = 'terraindock terraindock--view'; document.querySelector('.terrainview')!.remove() })
      }
      await page.evaluate(() => { (window as unknown as { stop: () => void }).stop() })
      expect(await page.evaluate(() => document.documentElement.getAttribute('style') ?? '')).not.toContain('--demo-coach')
      await page.context().close()
    }, 60_000)
  }

  const place = async (w: number, h: number, touch: boolean, o: Parameters<typeof stack>[0]): Promise<Record<string, Box | null> & { where: string }> => {
    const page = await open(w, h, touch, stack(o))
    const where = await page.evaluate(`(${placeToast.toString()})(document.querySelector('.hyperbar--toast'))`) as string
    const out = await boxes(page)
    await page.context().close()
    return Object.assign(out, { where })
  }
  const clear = (at: Record<string, Box | null>, w: number): void => {
    const toast = at['.hyperbar--toast']!
    for (const sel of ['.ship-throttle', '.ship-refuel', '.statusrow', '.hudnotices__first', '.demo', '.compass-3d']) if (at[sel]) expect(meet(toast, at[sel]!), `${JSON.stringify(toast)} on ${sel} ${JSON.stringify(at[sel])}`).toBe(false)
    expect(toast[2]).toBeLessThanOrEqual(w)
  }
  for (const [w, h, o] of [
    [915, 320, { row: 44, card: true }], [915, 412, { row: 44, card: true }],
    [915, 320, { row: 149 }], [915, 412, { row: 149 }], [915, 320, { row: 149, notice: true }], [915, 412, { row: 149, notice: true }], [667, 331, { row: 260, notice: true }], [844, 390, { row: 260, notice: true }],
  ] as const) {
    it(`WALL in a ship at ${w}x${h}${'card' in o ? ', the card up' : ''}${'notice' in o ? ', a notice up' : ''}: clear of everything beside it`, async () => {
      const at = await place(w, h, true, { ...o, seated: true, lever: Math.min(188, h - 92 - 60) })
      clear(at, w)
      const toast = at['.hyperbar--toast']!
      expect(toast[3] - toast[1], 'its two lines, not wrapped').toBeLessThanOrEqual(37)
    }, 60_000)
  }
  for (const [w, h] of [[667, 331], [667, 375], [844, 390], [915, 320], [915, 412]] as const) {
    for (const [name, words] of Object.entries(LONG)) {
      it(`the longest toasts in a ship at ${w}x${h} (${name}): clear of the compass and everything beside it`, async () => {
        const at = await place(w, h, true, { row: 260, notice: true, seated: true, lever: Math.min(188, h - 92 - 60), words })
        clear(at, w)
      }, 60_000)
    }
  }
  // A target above you: its chevron lands on the top line, where the toast now stands. The toast is a marker cover
  // there (hud/ToastChip.tsx useCover), so the chevron and its name stop short of it (lib/markerClear edgePlace).
  const MARKER: Reach = { left: -10, top: -12, right: 130, bottom: 12 }
  const CHEVRON: Reach = { left: -10, top: -10, right: 10, bottom: 10 }
  // At 915x412 the stack, running across (owner, 2027-01-02), leaves the toast its own place under the row and the notice,
  // clear of the throttle: it stays in the stack, a cover there as well.
  for (const [w, h, where] of [[915, 320, 'top'], [915, 412, 'stack']] as const) {
    it(`at ${w}x${h} a target marker heading up through the toast's place stops short of it`, async () => {
      const at = await place(w, h, true, { row: 149, notice: true, seated: true, lever: Math.min(188, h - 92 - 60) })
      expect(at.where).toBe(where)
      const [l, t, r, b] = at['.hyperbar--toast']!
      const toast = { left: l, top: t, right: r, bottom: b }
      const cx = w / 2, cy = h / 2
      let met = 0
      for (let x = l - 120; x <= r; x += 10) {
        const far = { x: cx + (x - cx) * 40, y: cy + (t - cy) * 40 }
        const bare = edgePlace(w, h, cx, cy, far.x, far.y, 26, [], MARKER, CHEVRON)
        if (boxesOverlap(markerBox(bare.x, bare.y, MARKER), toast)) met++
        const p = edgePlace(w, h, cx, cy, far.x, far.y, 26, [toast], MARKER, CHEVRON)
        expect(boxesOverlap(markerBox(p.x, p.y, MARKER), toast), `heading for ${x}: ${JSON.stringify(p)}`).toBe(false)
      }
      if (where === 'top') expect(met, 'without the cover some would land on it').toBeGreaterThan(0)
    }, 60_000)
  }
  it.each([[412, 915, true, true], [390, 844, true, true], [1440, 900, false, true], [915, 320, true, false], [915, 412, true, false]])('at %ix%i (touch %s, in a ship %s) it stands in the stack as ever: beside the row where that has room, else under it', async (w, h, touch, seated) => {
    const at = await place(w, h, touch, { row: 149, seated: seated && touch })
    expect(at.where).toBe('stack')
    const row = at['.statusrow']!, toast = at['.hyperbar--toast']!
    // The stack runs across (owner, 2027-01-02): side by side, the stack's 6px between, or on the next row, 8px under.
    if (toast[1] < row[3]) expect([toast[0], toast[1]]).toEqual([row[2] + 6, row[1]])
    else expect([toast[0], toast[1]]).toEqual([row[0], row[3] + 8])
  }, 60_000)
})
