/**
 * voidsiren-light-shots.mjs: the light the Voidsiren's notes open behind it (terrain/voidsiren/VoidsirenLight.tsx), at
 * 390x844 and 1440x900: at rest, one low note, one high note, a chord, right after a strum, and half faded. With CHORD=1
 * instead: a chord in each view, and that nothing of the light is left behind; STILL=1 with "reduce motion". With FILM=1
 * instead: the frames of a slow tune and a strum at 390x844, 15 a second for 8 seconds (film/0000.jpg ...); FROM=<n>
 * takes them from frame n on, for a machine too slow to take them all in one go.
 *
 * Notes are played with the real keys; the light's clock is held and stepped (window.__voidsirenLightNow), so each
 * picture is the same every time. On a fixed throwaway key in LOCAL mode; every other host is refused: nothing is sent.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/voidsiren-light-shots.mjs [http://localhost:5391/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const BASE = (process.argv[2] ?? 'http://localhost:5391/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/voidsiren-light'
mkdirSync(`${OUT}/film`, { recursive: true })
const SK = Uint8Array.from(Buffer.from('7f3c1d0b9a8e6f5d4c3b2a1908f7e6d5c4b3a29180f7e6d5c4b3a29180f7e6d5', 'hex'))
const PK = getPublicKey(SK), NS = nip19.nsecEncode(SK)
const FILM = !!process.env.FILM
const SIZES = [{ name: '390x844', w: 390, h: 844, touch: true }, { name: '1440x900', w: 1440, h: 900 }].filter((s) => (FILM ? s.touch : !process.env.ONLY || s.name === process.env.ONLY))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })

for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: FILM ? 1 : 2, reducedMotion: process.env.STILL ? 'reduce' : 'no-preference' } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && /WebGL|shader|voidsiren/i.test(m.text())) console.log(`${size.name} console: ${m.text().slice(0, 800)}`) })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [PK, NS])
  await page.addInitScript(() => { window.__lights = []; const was = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (...a) { const g = was.apply(this, a); if (g && this.classList.contains('voidsiren__light') && !window.__lights.includes(g)) window.__lights.push(g); return g } })
  await page.goto(`${BASE}?voidsiren=1`, { timeout: 120_000 })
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
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.selectSlot(t.inventory.hotbar.indexOf(1010)) })
  await page.waitForTimeout(2500)
  if (size.touch) await page.locator('.terrain-act--play').tap({ timeout: 20_000 })
  else { await page.mouse.click(size.w / 2, size.h * 0.4); await page.waitForTimeout(5000); await page.keyboard.press('e') }
  await page.waitForSelector('.voidsiren__pads .mpad', { timeout: 20_000 })
  await page.waitForTimeout(1500)
  const codes = await page.evaluate(async () => { const k = Object.entries((await import('/src/lib/voidsiren/notes.ts')).KEYS); return Array.from({ length: 25 }, (_, n) => k.find((e) => e[1] === n)[0]) })
  await page.evaluate(() => { for (const a of document.getAnimations()) if (a.effect?.getTiming().iterations === Infinity) { a.pause(); a.currentTime = 0 } window.__voidsirenLightNow = 0 })

  let now = 0
  /** The light's clock on to `ms`, drawn every 40 ms on the way. */
  const to = async (ms) => { await page.evaluate(([a, b]) => { for (let t = a + 40; t < b; t += 40) { window.__voidsirenLightNow = t; window.__voidsirenLightDraw?.() } window.__voidsirenLightNow = b; window.__voidsirenLightDraw?.() }, [now, ms]); now = ms }
  const closeUp = () => (size.touch ? page.locator('.voidsiren__nearer').tap() : page.locator('.voidsiren__nearer').click())
  const note = (i) => page.keyboard.press(codes[i])
  const settled = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const shot = async (name) => { await settled(); await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, timeout: 180_000 }) }
  const strum = async () => { for (let i = 0; i < codes.length; i++) { await note(i); await to(now + 55) } }

  if (FILM) {
    const tune = [[300, 0], [1150, 4], [2000, 2], [2850, 7], [3700, 5]]
    let strummed = false
    for (let f = 0; f < 120; f++) {
      const t = Math.round((f * 1000) / 15)
      while (tune.length && tune[0][0] <= t) { await to(tune[0][0]); await note(tune.shift()[1]) }
      if (!strummed && t >= 5000) { strummed = true; await to(5000); await strum() }
      if (t > now) await to(t)
      if (f < Number(process.env.FROM ?? 0)) continue
      await settled()
      await page.screenshot({ path: `${OUT}/film/${String(f).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 92, timeout: 180_000 })
    }
  } else if (process.env.CHORD) {
    // A chord in each view, the world back after the last note, and twenty times open and shut.
    const chord = async (at, name) => { await to(at); for (const i of [0, 7, 16]) await note(i); await to(at + 1100); await shot(name) }
    await chord(1000, 'light-pads')
    await to(14000)
    await page.evaluate(() => { delete window.__voidsirenLightNow }); await closeUp(); await page.waitForTimeout(2500)
    await page.evaluate(() => { window.__voidsirenLightNow = 14000 })
    await chord(15000, 'light-thumbs')
    await page.evaluate(() => { delete window.__voidsirenLightNow })
    for (let i = 0; i < Number(process.env.TIMES ?? 20); i++) {
      await page.evaluate(async () => (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(false)); await page.waitForTimeout(250)
      await page.evaluate(async () => (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(true)); await page.waitForSelector('.voidsiren__light', { state: 'attached' }); await page.waitForTimeout(250)
    }
    const seen = () => page.locator('.voidsiren__light').evaluate((e) => e.style.visibility)
    await note(4); await page.waitForTimeout(700); const lit = await seen(), began = Date.now(), frames = page.evaluate(() => new Promise((r) => { let n = 0; const go = () => { n++; requestAnimationFrame(go) }; go(); setTimeout(() => r(n / 5), 5000) }))
    while (await seen() !== 'hidden' && Date.now() - began < 90_000) await page.waitForTimeout(250)
    console.log(size.name, 'with a note the light is', lit, 'and then', await seen(), 'after', ((Date.now() - began) / 1000).toFixed(1), 's at', await frames, 'frames a second')
    await page.evaluate(async () => (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(false)); await page.waitForTimeout(600)
    console.log(size.name, 'lights opened and still alive', JSON.stringify(await page.evaluate(() => [window.__lights.length, window.__lights.filter((g) => !g.isContextLost()).length])), 'in the hand', await page.locator('.voidsiren__light').count())
  } else {
    await shot('1-rest')
    await to(1000); await note(0); await to(2000); await shot('2-low')
    await to(14000); await note(codes.length - 1); await to(14800); await shot('3-high')
    await to(27000); for (const i of [1, 3, 5]) await note(i); await to(28100); await shot('4-chord')
    await to(40000); await strum(); await to(now + 450); await shot('5-strum')
    await to(now + 1500); await shot('6-half-faded')
    await to(now + 14000); await shot('7-rest-again')
  }
  await ctx.close()
  console.log(`${size.name} done`)
}
await browser.close()
