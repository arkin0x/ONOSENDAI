/**
 * blocks-apart-shots.mjs (throwaway): MINING in the menu's ITEMS and the BLUEPRINT tool's block picker with blocks and
 * materials both held, at 412x915 and 1440x900. LOCAL, a throwaway key, every socket answered here, every other host refused.
 *   node scripts/blocks-apart-shots.mjs <address> <out dir> [tag]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'shots'
const TAG = process.argv[4] ?? process.env.TAG ?? 'after'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ w: 412, h: 915, touch: true }, { w: 1440, h: 900, touch: false }]
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0, bad = 0
for (const size of SIZES) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: local'])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`${s} page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:tutorial:off', '1'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (name, sel) => { const at = `${OUT}/${TAG}-${name}-${s}.png`; if (sel) await page.locator(sel).first().screenshot({ path: at }); else await page.screenshot({ path: at }); console.log(`${s} ${name}`) }
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.evaluate(async () => { const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } }) }).catch(() => {})
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(6000)
  await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    for (const [id, n] of [[1, 40], [2, 12], [5, 7], [9, 3], [42, 2], [195, 1], [64, 6], [65, 3], [66, 2], [67, 9], [68, 1], [69, 4], [70, 2]]) t.getState().carry(id, n)
  })
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }); (await import('/src/store/useTerrain.ts')).useTerrain.setState({ hint: 3, message: null }) }).catch(() => {})
  console.log(s, 'bag', JSON.stringify(await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts)))
  // The menu, MINING in sight.
  if (!(await page.locator('.items-res').count())) await page.locator('.hamburger-menu').first().click({ force: true }).catch((e) => console.log(s, 'no menu button', e.message))
  await page.waitForTimeout(1500)
  const found = await page.evaluate(() => { const e = document.querySelector('.items-res'); e?.scrollIntoView({ block: 'center' }); return !!e })
  console.log(s, 'MINING found', found)
  await page.waitForTimeout(1200)
  await shot('menu')
  if (found) await shot('mining', '.items-res')
  await page.keyboard.press('Escape').catch(() => {})
  await page.locator('.hamburger-menu').first().click({ force: true }).catch(() => {})
  await page.waitForTimeout(800)
  // The BLUEPRINT tool's blocks.
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false); const b = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool.getState(); b.openTool(); b.createNew(); b.set({ composing: true }) })
  await page.waitForTimeout(2500)
  await page.evaluate(async () => { const b = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool; const cage = new Uint16Array(4096); for (let i = 0; i < 7; i++) cage[4 + i + 16 * 8] = 64 + i; b.setState({ cage, brush: 64 }) })
  await page.waitForTimeout(1200)
  await shot('tool')
  await shot('picker', '.bpt-palette')
  console.log(s, 'picker', JSON.stringify(await page.evaluate(() => { const p = document.querySelector('.bpt-palette'); return p ? { w: p.clientWidth, sw: p.scrollWidth, h: p.clientHeight } : null })))
  await page.evaluate(() => { const p = document.querySelector('.bpt-palette'); if (p) p.scrollLeft = p.scrollWidth })
  await page.waitForTimeout(800)
  await shot('picker-end', '.bpt-palette')
  await shot('tool-end')
  await ctx.close()
}
await browser.close()
console.log('events sent to the stand-in relay:', sent, 'page errors:', bad)
process.exit(0)
