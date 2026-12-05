/**
 * hud-line-probe.mjs: where MAIN and VIEW say things (owner, 2026-12-05: "the "PLACE THIS IN VIEW" text above the
 * reticle... that's just bad ui design"). One page per screen, a phone held upright with a finger (412 by 915) and a
 * desktop with a mouse (1280 by 800): MAIN with a line said (a refusal, as a tap that cannot place says it), then
 * VIEW opened from MAIN with its own line said (a block slot chosen there). For each it prints the boxes of the line,
 * the cross, the hotbar and the controls, whether the line covers the cross, and its style, and writes a shot.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set
 * before load, and nothing is placed or sent.
 *
 * Usage: start the dev server (npx vite --port 5311), then
 *   node scripts/hud-line-probe.mjs [http://localhost:5311/] [out dir] [label]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/hud-line-probe'
const LABEL = process.argv[4] ?? 'after'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

const SCREENS = [
  { name: '412x915-touch', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1280x800-mouse', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
const WORDS = 'Survey this chunk first.'

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { console.log(`[${name}] TERRAIN did not open`); await ctx.close(); continue }
  await page.waitForTimeout(3500)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    for (let i = 0; i < 4; i++) { const key = t.surveyTarget(); if (!key) break; await t.useTerrain.getState().survey(key) }
    t.useTerrain.setState({ hint: 3, inventory: { ...t.useTerrain.getState().inventory, hotbar: [...t.useTerrain.getState().inventory.hotbar.map((v, i) => (i === 2 ? 5 : v))], counts: { ...t.useTerrain.getState().inventory.counts, 5: 9 }, slot: 2 } })
  })
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(1500)

  const boxes = (mode) => page.evaluate((mode) => {
    const box = (q) => { const el = document.querySelector(q); if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null }
    const lineQ = ['.hudline__text', '.terrain-message__text', '.terrain-viewline__text'].find((q) => document.querySelector(q))
    const line = lineQ ? document.querySelector(lineQ) : null
    const cross = { x: innerWidth / 2 - 12, y: innerHeight / 2 - 12, w: 24, h: 24 }
    const lb = lineQ ? box(lineQ) : null
    const overCross = !!lb && lb.x < cross.x + cross.w && lb.x + lb.w > cross.x && lb.y < cross.y + 60 + cross.h && lb.y + lb.h > cross.y - 60
    const cs = line ? getComputedStyle(line) : null
    return {
      mode,
      line: lb ? { q: lineQ, text: line.textContent, ...lb, spacing: cs.letterSpacing, size: cs.fontSize, colour: cs.color } : null,
      lineNearCross: overCross,
      hotbar: box('.terrain-hotbar'),
      tools: box('.terrain-tools'),
      jump: box('.walkside'),
      // What stands over the hotbar under the line (terrain/HudLine.tsx HUD_LINE_UNDER), highest first.
      under: (() => { const hb = document.querySelector('.terrain-hotbar')?.getBoundingClientRect(); if (!hb) return null; return [...document.querySelectorAll('button, .walkside, .walkstick-home, .terrain-hint > *')].filter((el) => { const c = getComputedStyle(el); const r = el.getBoundingClientRect(); return c.visibility !== 'hidden' && c.display !== 'none' && c.opacity !== '0' && r.width > 0 && r.bottom <= hb.top + 1 && r.bottom >= hb.top - 240 && r.top >= innerHeight / 2 + 60 }).map((el) => { const r = el.getBoundingClientRect(); return [String(el.className).slice(0, 40), Math.round(r.top), Math.round(r.left), Math.round(r.width)] }).sort((a, b) => a[1] - b[1]).slice(0, 4) })(),
      lineHost: (() => { const h = document.querySelector('.hudline'); if (!h) return null; const r = h.getBoundingClientRect(); return { html: h.outerHTML.slice(0, 200), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), vis: getComputedStyle(h).visibility, disp: getComputedStyle(h).display } })(),
    }
  }, mode)
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${LABEL}-${name}-${step}.png`, timeout: 120000 }) }

  // Set straight into the store, with no timer: on a loaded machine a shot takes longer than the line's 3.2 seconds.
  await page.evaluate(async (w) => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ message: w }) }, WORDS)
  await page.waitForTimeout(400)
  console.log(`[${name}] MAIN`, JSON.stringify(await boxes('main')))
  await shot('line-main')
  // VIEW from MAIN, and something said there: before, a block slot chosen (VIEW's own amber line); after, a block slot
  // goes back to MAIN, so the words are said straight into VIEW's line.
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
  await page.waitForTimeout(2500)
  await page.evaluate(async (label) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    t.setState({ message: null })
    const h = await import('/src/terrain/Hotbar.tsx')
    if (label === 'before') h.useViewLine.setState({ words: 'TOOLS AND BLOCKS WORK IN FIRST PERSON' })
    else t.setState({ message: 'This shard is gone from where it was kept.' })
  }, LABEL)
  await page.waitForTimeout(400)
  console.log(`[${name}] VIEW`, JSON.stringify(await boxes('view')))
  await shot('line-view')
  await ctx.close()
}
await browser.close()
