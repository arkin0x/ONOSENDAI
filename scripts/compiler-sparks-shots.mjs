/**
 * compiler-sparks-shots.mjs: the held Compiler swung at nothing (F, #1083),
 * shot as it charges, swings and lands, to see where its sparks go (they fly
 * wide of the hammer, across the screen). Opens TERRAIN with a fresh
 * throwaway key in LOCAL mode, makes the Compiler and three Quarry Charges
 * yours (the charge on the bar, as the owner's is) with the Compiler in hand,
 * presses F (a swing at nothing), then plays the same swing on a clock
 * stepped by hand (window.__hammerAt, a dev build's), 16 ms a frame, so a slow
 * software GPU still draws every frame. Shoots at a phone's size and a
 * desktop's. Nothing reaches a relay: every socket is answered here and every
 * other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5241), then
 *   node scripts/compiler-sparks-shots.mjs [http://localhost:5241/] [out dir] [tag]
 * ONLY=desktop|phone for one size; AT=ms,ms,... for the moments shot (from the swing's start); STRICT=1 to
 * composite the Compiler's canvas strictly (see below).
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5241/'
const OUT = process.argv[3] ?? 'compiler-sparks-shots'
const TAG = process.argv[4] ?? 'now'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: 'desktop', w: 1440, h: 900, touch: false },
  { name: 'phone', w: 390, h: 844, touch: true },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
/** Moments shot, in ms from the swing's start: the downswing (180 ms), the burst as it lands, the sparks flying out. */
const AT = (process.env.AT ?? '120,200,280,400,560').split(',').map(Number)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const results = {}
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  // Every relay socket answered here: a REQ ends at once, and nothing is ever sent on.
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(4000)
  // The Compiler yours and in hand.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const inv = db.withCharges(db.withCompiler(t.useTerrain.getState().inventory, 'made'), 3)
    t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(db.COMPILER_ID) } })
  })
  await page.waitForTimeout(3000)
  // The menu closed (M), so the screen is the field, the hammer and the bar.
  if (await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  // STRICT=1: the canvas composited strictly as premultiplied (an identity CSS filter on its box makes Chromium do so):
  // light written at alpha 0 is dropped, as the owner's browser dropped it (2026-12-11).
  if (process.env.STRICT === '1') await page.addStyleTag({ content: '.terrain-compiler { filter: brightness(1.001); }' })
  await page.mouse.move(size.w / 2, size.h / 2)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.w}x${size.h}-rest.png` })
  // What on screen makes the browser blend the page itself: a blend mode or a backdrop filter on anything shown.
  const blends = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => {
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && (cs.mixBlendMode !== 'normal' || (cs.backdropFilter && cs.backdropFilter !== 'none'))
  }).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')} blend=${getComputedStyle(el).mixBlendMode} backdrop=${getComputedStyle(el).backdropFilter}`))
  console.log(`${size.name}: blending on screen: ${blends.length ? blends.join(' | ') : 'none'}`)
  // F for real at nothing: a swing at nothing, no hold (lib/blueprint/smashRun.ts swingAtNothing, #1083).
  await page.keyboard.down('f')
  await page.waitForTimeout(100)
  const pressed = await page.evaluate(async () => (await import('/src/terrain/smashHold.ts')).useSmashHold.getState().swingAt !== null)
  await page.keyboard.up('f')
  await page.waitForTimeout(2500)
  // The same swing on the stepped clock: it begins now.
  const S = await page.evaluate(async () => {
    const h = await import('/src/terrain/smashHold.ts')
    const S = performance.now()
    window.__hammerAt = S
    h.useSmashHold.setState({ swingAt: S })
    return S
  })
  const shots = []
  let t = 0
  for (const at of AT) {
    while (t < at) {
      t = Math.min(at, t + 16)
      await page.evaluate(async (v) => {
        window.__hammerAt = v
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())))
      }, S + t)
    }
    const file = `${OUT}/${TAG}-${size.w}x${size.h}-f${String(at).padStart(4, '0')}.png`
    await page.screenshot({ path: file })
    shots.push({ at, file })
  }
  await page.evaluate(() => { window.__hammerAt = null })
  results[size.name] = { pressed, shots }
  console.log(`${size.name}: F swung at nothing: ${pressed}; shot ${shots.map((s) => s.at).join(', ')}`)
  await ctx.close()
}
writeFileSync(`${OUT}/${TAG}-results.json`, JSON.stringify(results, null, 2))
await browser.close()
