/**
 * voidsiren-melodies-shots.mjs: the Voidsiren played for itself, at 412x915 and 1440x900 (owner, 2026-12-25): its notes
 * as marks over the pads, the ✕ and SAVE, saved, its title, a saved melody played again (the gold frame drawing in and
 * settled, and "You played <title>"), and BAG > ITEMS > OTHER LOOT > MELODY with PLAY, TITLE and DELETE's question.
 * BEFORE=1 for the same steps on a build without it (played, and OTHER LOOT), for a before-and-after.
 *
 * On a fixed throwaway key in LOCAL mode. Every other host is refused and every socket answered here: nothing is sent.
 *
 * Usage: start the dev server (npx vite --port 5231), then
 *   node scripts/voidsiren-melodies-shots.mjs [http://localhost:5231/] [out dir]
 * ONLY=<width>x<height> for one screen. Exit 1 if a step did not happen.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const BASE = (process.argv[2] ?? 'http://localhost:5231/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/voidsiren-melodies-shots'
const BEFORE = !!process.env.BEFORE
mkdirSync(OUT, { recursive: true })
const SK = Uint8Array.from(Buffer.from('6e2b0c1a9f8d7e6c5b4a3928170f6e5d4c3b2a19080f6e5d4c3b2a19080f6e5d', 'hex'))
const PK = getPublicKey(SK), NS = nip19.nsecEncode(SK)
const SIZES = [{ name: '412x915', w: 412, h: 915, touch: true }, { name: '1440x900', w: 1440, h: 900 }].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
let failed = 0
const check = (size, what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${size} ${what}${more ? ` (${more})` : ''}`) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })

async function open(size) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  const sent = []
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent.push(m[1]); ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) } })
  })
  const page = await ctx.newPage(), errors = []
  page.on('pageerror', (e) => { errors.push(e.message); console.log(`${size.name} page error: ${e.message}`) })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [PK, NS])
  await page.goto(BASE + '?voidsiren=1', { timeout: 120_000 })
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    if (!t.getState().active) await t.getState().enter()
  })
  await page.waitForTimeout(6000)
  if (!size.touch && await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  await page.getByRole('button', { name: 'Hide panels' }).click({ timeout: 1500, force: true }).catch(() => {})
  return { ctx, page, errors, sent }
}

const still = (page) => page.evaluate(() => { for (const a of document.getAnimations()) if (a.effect?.getTiming().iterations === Infinity) { a.pause(); a.currentTime = 0 } })
/** Every gold animation held at `ms` from its start (null: run to its end), so a picture shows one moment of it. */
const goldAt = (page, ms) => page.evaluate((ms) => { for (const a of document.getAnimations()) if (/voidsiren-gold/.test(a.animationName ?? '')) { if (ms === null) a.finish(); else { a.pause(); a.currentTime = ms } } }, ms)
const KEY = { 72: 'KeyZ', 74: 'KeyX', 76: 'KeyC', 77: 'KeyV', 79: 'KeyB', 81: 'KeyN', 83: 'KeyM', 84: 'KeyQ', 86: 'KeyW', 88: 'KeyE', 89: 'KeyR', 91: 'KeyT', 93: 'KeyY', 95: 'KeyU', 96: 'KeyI' }
const TUNE = [72, 76, 79, 84, 83, 79, 81, 76]
const play = async (page, notes, gap = 260) => { for (const n of notes) { await page.keyboard.press(KEY[n]); await page.waitForTimeout(gap) } }
const marks = (page) => page.evaluate(() => document.querySelectorAll('.voidsiren__free .mmark.is-on').length)
const box = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), seen: getComputedStyle(e).visibility !== 'hidden' } }, sel)
const tap = async (page, size, sel) => { const l = page.locator(sel).first(); if (size.touch) await l.tap({ timeout: 10_000 }); else await l.click({ timeout: 10_000 }) }
/** The bag, on ITEMS, on OTHER LOOT, as a player gets there. */
async function toLoot(page) {
  await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('items', { chip: 'loot' }) })
  await page.waitForTimeout(2000)
  await page.evaluate(() => document.exitPointerLock?.())
  await page.waitForTimeout(300)
  await page.locator('button', { hasText: /^\s*ITEMS\s*$/ }).first().click({ timeout: 5000 }).catch((e) => console.log(`ITEMS: ${e.message.split('\n')[0]}`))
  await page.waitForTimeout(800)
  await page.locator('.bagitems__chip', { hasText: 'OTHER LOOT' }).first().click({ timeout: 5000 }).catch((e) => console.log(`OTHER LOOT: ${e.message.split('\n')[0]}`))
  await page.waitForTimeout(1500)
}
const overlap = (a, b) => !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

for (const size of SIZES) {
  const { ctx, page, errors, sent } = await open(size)
  const shot = async (name) => { await still(page); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/${BEFORE ? 'before' : 'after'}-${size.name}-${name}.png`, timeout: 180_000 }) }
  const at = await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.hotbar.indexOf(1010))
  check(size.name, 'the Voidsiren is on the bar', at >= 0)
  await page.evaluate(async (k) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(k) }, at)
  await page.waitForFunction(() => document.querySelector('.terrain-held--voidsiren canvas'), null, { timeout: 90_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(async () => { (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(true) })
  await page.waitForTimeout(2500)
  await shot('1-open')
  const pads0 = await box(page, '.voidsiren__pads'), room0 = await box(page, '.voidsiren__mark--room')
  if (!BEFORE) check(size.name, 'its line stands just over the pads, in its own room, with no button yet', !!(await box(page, '.voidsiren__free')) && (await page.locator('.voidsiren__free-act').count()) === 0)
  // One note by a real touch or click on a pad, the rest by the keys.
  const pad = page.locator('.voidsiren__pads .mpad[data-pad="0"]').first()
  if (size.touch) await pad.tap(); else await pad.click()
  await page.waitForTimeout(300)
  const firstMark = await page.evaluate(() => Math.round(document.querySelector('.voidsiren__free .mmark')?.getBoundingClientRect().x ?? -1))
  await play(page, TUNE.slice(1))
  await page.waitForTimeout(600)
  await shot('2-played')
  if (BEFORE) {
    await page.evaluate(async () => { (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(false) })
    await page.waitForTimeout(1200)
    await toLoot(page)
    await shot('3-other-loot')
    await ctx.close()
    continue
  }
  check(size.name, 'a mark for each note, left to right; the first never moved as the buttons came', (await marks(page)) === TUNE.length && firstMark === await page.evaluate(() => Math.round(document.querySelector('.voidsiren__free .mmark').getBoundingClientRect().x)), String(await marks(page)))
  const line = await box(page, '.voidsiren__free'), pads = await box(page, '.voidsiren__pads'), room = await box(page, '.voidsiren__mark--room')
  check(size.name, 'nothing moved as the notes came', JSON.stringify(pads) === JSON.stringify(pads0) && JSON.stringify(room) === JSON.stringify(room0))
  check(size.name, 'the line is just over the pads and clear of them and of the ✕ and close-up buttons', line.y + line.h <= pads.y && pads.y - (line.y + line.h) <= 6 && !overlap(line, await box(page, '.voidsiren__close')) && !overlap(line, await box(page, '.voidsiren__nearer')), JSON.stringify({ line, pads }))
  const x = await box(page, '.voidsiren__free-act[aria-label="Clear"]'), s = await box(page, '.voidsiren__free-act[aria-label="Save"]')
  const lastMark = await page.evaluate(() => { const m = [...document.querySelectorAll('.voidsiren__free .mmark')].pop(); const r = m.getBoundingClientRect(); return { x: r.x, w: r.width } })
  const close = await box(page, '.voidsiren__close')
  check(size.name, 'the ✕ right after the last mark, SAVE right after it, smaller than the close ✕ and away from it', !!x && !!s && x.x - (lastMark.x + lastMark.w) <= 12 && s.x > x.x && s.x - (x.x + x.w) <= 4 && (await box(page, '.voidsiren__free-act--clear svg')).w < close.w && !overlap(x, close) && Math.abs(x.y - close.y) + Math.abs(x.x - close.x) > 60, JSON.stringify({ lastMark, x, s, close }))
  void 0
  // The ✕ clears.
  await tap(page, size, '.voidsiren__free-act[aria-label="Clear"]')
  await page.waitForTimeout(400)
  check(size.name, 'the ✕ clears them', (await marks(page)) === 0 && (await page.locator('.voidsiren__free-act').count()) === 0)
  // Played again and saved.
  await play(page, TUNE)
  await page.waitForTimeout(400)
  await tap(page, size, '.voidsiren__free-act[aria-label="Save"]')
  await page.waitForTimeout(250)
  await shot('3-saved')
  await page.waitForTimeout(1200)
  // (What is kept is read from the bag's MELODY below: a module imported from here is not always the page's own.)
  check(size.name, 'saved: a title field follows', (await page.locator('.voidsiren__title').count()) === 1)
  await shot('4-title-field')
  // Its title typed and kept.
  await tap(page, size, '.voidsiren__title')
  await page.keyboard.type('Wind Chest', { delay: 30 })
  await page.waitForTimeout(200)
  await shot('5-title-typed')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
  check(size.name, 'its title kept: the field is gone', (await page.locator('.voidsiren__title').count()) === 0)
  // A second, untitled, played again: the gold frame alone.
  const SHORT = [79, 77, 76, 74, 72]
  await play(page, SHORT, 200)
  await tap(page, size, '.voidsiren__free-act[aria-label="Save"]')
  await page.waitForTimeout(1300)
  await play(page, SHORT, 330)
  await page.waitForTimeout(50)
  await goldAt(page, 330)
  check(size.name, 'an untitled melody played again: the gold frame, no words', (await page.locator('.voidsiren__gold').count()) === 1 && (await page.locator('.voidsiren__played').count()) === 0)
  await shot('6-gold-drawing')
  await goldAt(page, null)
  await shot('7-gold-settled-untitled')
  await tap(page, size, '.voidsiren__free-act[aria-label="Clear"]')
  await page.waitForTimeout(300)
  // The titled one played again, in another rhythm: the frame and "You played Wind Chest".
  await play(page, TUNE, 180)
  await page.waitForTimeout(100)
  await goldAt(page, null)
  const said = await page.locator('.voidsiren__played').textContent().catch(() => null)
  check(size.name, 'the titled one played again: the frame and its line', (await page.locator('.voidsiren__gold').count()) === 1 && said === 'You played Wind Chest', String(said))
  const playedBox = await box(page, '.voidsiren__played .mbar__name')
  check(size.name, 'its line clear of the buttons', !overlap(playedBox, await box(page, '.voidsiren__close')) && !overlap(playedBox, await box(page, '.voidsiren__nearer')) && !overlap(playedBox, await box(page, '.voidsiren__free')), JSON.stringify(playedBox))
  await shot('8-you-played-title')
  await play(page, [96])
  check(size.name, 'one more note and both go', (await page.locator('.voidsiren__gold').count()) === 0 && (await page.locator('.voidsiren__played').count()) === 0)
  // The bag.
  await page.evaluate(async () => { (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(false) })
  await page.waitForTimeout(1200)
  await toLoot(page)
  await shot('9-other-loot-tabs')
  await tap(page, size, '#loot-kinds-tab-melody')
  await page.waitForTimeout(800)
  const rows = await page.locator('.held__row--melody .item__name').allTextContents()
  check(size.name, 'MELODY lists both, newest first, the older with its title', (await page.locator('.held__row--melody').count()) === 2 && JSON.stringify(rows) === '["Wind Chest"]' && (await page.locator('.held__row--melody').nth(1).locator('.item__name').count()) === 1, JSON.stringify(rows))
  await shot('10-melody-tab')
  await page.locator('.held__row--melody').nth(1).getByRole('button', { name: 'PLAY' }).click()
  await page.waitForTimeout(700)
  await shot('11-melody-playing')
  await page.waitForTimeout(2500)
  await page.locator('.held__row--melody').nth(0).getByRole('button', { name: 'TITLE' }).click()
  await page.waitForTimeout(300)
  await page.keyboard.type('Falling', { delay: 30 })
  await shot('12-title-edit')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  await page.locator('.held__row--melody').nth(0).getByRole('button', { name: 'DELETE' }).click()
  await page.waitForTimeout(500)
  await shot('13-delete-asks')
  await page.getByRole('button', { name: 'CANCEL' }).click()
  await page.waitForTimeout(300)
  check(size.name, 'CANCEL keeps it', (await page.locator('.held__row--melody').count()) === 2)
  check(size.name, 'nothing sent', sent.length === 0, `${sent.length} tried`)
  check(size.name, 'no errors', errors.length === 0, errors.join(' | ').slice(0, 300))
  await ctx.close()
}
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all ok')
process.exit(failed ? 1 : 0)
