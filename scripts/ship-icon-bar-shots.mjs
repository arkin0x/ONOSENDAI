/**
 * ship-icon-bar-shots.mjs: the ships' pictures (scripts/ship-icon.mjs) where they are seen: the real hotbar at 390 wide,
 * with the ships' slots plain, chosen, and greyed with the slash. Twice: with the pictures as they were at a commit
 * (BEFORE, default HEAD) and as they are in the folder now. For looking at; it checks only that both ships are there.
 *   <out>/bar-<before|after>-<plain|chosen|off>.png, and <out>/bar.png with all six, before on the left
 * The greyed state is the bar's own (.is-view-off and its slash, as the bar draws it while its tools rest), put on the
 * ships' slots here so both show it at once.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay. It starts its own dev server.
 *
 * Usage: node scripts/ship-icon-bar-shots.mjs [out dir]      BEFORE=<commit>
 */
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = process.argv[2] ?? '/tmp/ship-icon-bar-shots'
const BEFORE = process.env.BEFORE ?? 'HEAD'
mkdirSync(OUT, { recursive: true })
const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5392, strictPort: false, host: '127.0.0.1', hmr: false } })
await server.listen()
const URL = `http://127.0.0.1:${server.httpServer.address().port}/`
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const shots = {}
for (const when of ['before', 'after']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  // BEFORE: the pictures as they were at that commit, in place of the folder's.
  if (when === 'before') await ctx.route(/\/src\/lib\/ships\/(\w+)\/\1\.png(\?.*)?$/, (r) => {
    const m = /\/src\/lib\/ships\/(\w+)\/\1\.png(\?.*)?$/.exec(r.request().url())
    if (m[2] && /import/.test(m[2])) return r.continue()
    try { r.fulfill({ contentType: 'image/png', body: execFileSync('git', ['-C', ROOT, 'show', `${BEFORE}:src/lib/ships/${m[1]}/${m[1]}.png`], { maxBuffer: 1 << 24 }) }) } catch { r.continue() }
  })
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000); page.setDefaultNavigationTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${when}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  })
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const ships = await page.evaluate(() => [...document.querySelectorAll('.terrain-slot--ship img')].map((i) => i.naturalWidth))
  if (ships.length < 2 || ships.some((w) => !w)) { bad++; console.log(`[${when}] FAIL the ships are not both on the bar with a picture ${JSON.stringify(ships)}`) }
  const bar = page.locator('.terrain-hotbar').first()
  const snap = async (how) => {
    await page.waitForTimeout(500)
    const hb = await bar.boundingBox()
    const path = join(OUT, `bar-${when}-${how}.png`)
    await page.screenshot({ path, clip: { x: 0, y: Math.max(0, hb.y - 8), width: 390, height: hb.height + 16 }, scale: 'device' })
    shots[`${when}-${how}`] = path
  }
  // Plain: another slot chosen. Chosen: each ship's slot made the chosen one, as the bar marks it (no ship is boarded).
  const mark = (how) => page.evaluate((how) => {
    const all = [...document.querySelectorAll('.terrain-hotbar .terrain-slot')], ships = all.filter((s) => s.classList.contains('terrain-slot--ship'))
    for (const s of all) { s.classList.remove('is-on', 'is-view-off'); s.querySelector('.terrain-slot__slash[data-shot]')?.remove() }
    if (how === 'plain') (all.find((s) => !s.classList.contains('terrain-slot--ship')) ?? all[0]).classList.add('is-on')
    if (how === 'chosen') for (const s of ships) s.classList.add('is-on')
    if (how === 'off') for (const s of ships) { s.classList.add('is-view-off'); const i = document.createElement('span'); i.className = 'terrain-slot__slash'; i.dataset.shot = '1'; s.appendChild(i) }
  }, how)
  for (const how of ['plain', 'chosen', 'off']) { await mark(how); await snap(how) }
  await ctx.close()
}
// All six on one sheet, before on the left.
{
  const uri = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`
  const row = (how, says) => `<tr><th>${says}</th><td><img src="${uri(shots[`before-${how}`])}" width="390"></td><td><img src="${uri(shots[`after-${how}`])}" width="390"></td></tr>`
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#000;color:#fff;font:13px monospace;padding:14px}th{padding:6px 12px;text-align:left;font-weight:400}td{padding:6px}img{display:block}</style>
    <table><tr><th></th><th>BEFORE</th><th>AFTER</th></tr>${row('plain', 'plain')}${row('chosen', 'chosen')}${row('off', 'greyed')}</table>`
  const ctx = await browser.newContext({ viewport: { width: 940, height: 400 }, deviceScaleFactor: 3 })
  const page = await ctx.newPage(); await page.setContent(html); await page.screenshot({ path: join(OUT, 'bar.png'), fullPage: true }); await ctx.close()
}
await browser.close()
await server.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
