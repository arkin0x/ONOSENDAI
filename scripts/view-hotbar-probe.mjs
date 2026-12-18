/**
 * view-hotbar-probe.mjs: is VIEW's hotbar and BAG up in each way VIEW opens past the tour?
 * 390x844 touch, LOCAL, a throwaway key, every origin but localhost refused, relays answered locally (EVENTs refused).
 * Usage: node view-hotbar-probe.mjs <url> <outdir> <tag>
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const [url, out, tag] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const results = []
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/localhost|127\.0\.0\.1/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    })
  })
  const page = await ctx.newPage()
  const sk = generateSecretKey()
  await page.addInitScript(([pk, ns]) => {
    try {
      localStorage.setItem('onosendai:live', '0')
      localStorage.setItem('onosendai:tutorial', 'off')
      localStorage.setItem('onosendai:nsec', ns)
      localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
    } catch {}
  }, [getPublicKey(sk), nip19.nsecEncode(sk)])
  page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) console.log(`PAGEERROR: ${e.message}`) })
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__store && !!window.__walk, null, { timeout: 180_000 })
  await page.waitForTimeout(3000)
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
  const settle = (ms = 900) => page.waitForTimeout(ms)
  const gotIt = async () => { for (let i = 0; i < 4; i++) { const g = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b }); if (!g) return; await page.waitForTimeout(400) } }
  const vis = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' })`
  const state = () => page.evaluate(async (v) => {
    const pm = await import('/src/store/padMode.ts')
    const vt = (await import('/src/store/viewToggle.ts')).useViewToggle.getState()
    const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
    const s = window.__store.getState()
    return { mode: pm.currentPadMode(), terrain: t.active, fromMain: vt.fromMain, viewing: s.viewing(), hotbar: eval(v.hotbar), bag: eval(v.bag), placeHere: eval(v.place), nudge: eval(v.nudge) }
  }, { hotbar: vis('.terrain-viewbar'), bag: vis('.terraindock__btn--bag'), place: vis('.terrain-placehere, [aria-keyshortcuts="E"]'), nudge: vis('.touchpad__nudge, [aria-label*="NUDGE" i], [title*="NUDGE" i]') })
  const shot = async (name) => {
    await settle(1200)
    await gotIt()
    await page.screenshot({ path: `${out}/${tag}-${name}.png` })
    const st = await state()
    results.push({ name, ...st })
    console.log(name, JSON.stringify(st))
  }
  const toMain = async () => {
    await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); window.__store.getState().clearFocus?.(); pm.enterTerrainMode() })
    for (let i = 0; i < 40; i++) { const st = await state(); if (st.terrain) break; await page.waitForTimeout(250) }
    await settle(1500)
  }
  for (let i = 0; i < 240; i++) { const st = await state(); if (st.terrain) break; await page.waitForTimeout(250) }
  await gotIt(); await settle(2000); await gotIt()
  await shot('0-main')

  // 1: VIEW from MAIN's VIEW button, then the cursor flown far off (the owner's usual way).
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
  await settle(1500)
  await page.evaluate(async () => {
    const s = window.__store.getState()
    const far = { x: s.position.x + (1n << 40n), y: s.position.y, z: s.position.z + (1n << 40n) }
    s.viewAt(far, s.plane, 'VIEW')
  })
  await shot('1-view-from-main-far')
  await toMain()

  // 2: the watcher's VIEW: the cursor off your avatar, then MAIN closed into the old HOP (viewOrMain).
  await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
    const s = window.__store.getState()
    window.__store.setState({ cursor: { x: s.position.x + (1n << 40n), y: s.position.y, z: s.position.z + (1n << 40n) } })
    await t.exit()
  })
  await settle(2500)
  await shot('2-watcher-viewormain')
  await toMain()

  // 3: a goal lined up from a plain look (the old HOP under it): lineUpHop with the pad in HOP.
  await page.evaluate(async () => {
    const vt = await import('/src/store/viewToggle.ts')
    const s = window.__store.getState()
    const far = { x: s.position.x + (1n << 40n), y: s.position.y, z: s.position.z + (1n << 40n) }
    s.focusOn(far, s.plane, 'GO TO IT')
    await new Promise((r) => setTimeout(r, 800))
    const pm = await import('/src/store/padMode.ts')
    console.log('mode under look', pm.currentPadMode())
    window.__modeUnderLook = pm.currentPadMode()
    vt.lineUpHop(far, s.plane)
  })
  await shot('3-lineuphop-from-look')
  await toMain()

  // 4: the star's place card VIEW (StarredPlaceCard viewAt) from MAIN.
  await page.evaluate(async () => {
    const s = window.__store.getState()
    const far = { x: s.position.x + (1n << 41n), y: s.position.y, z: s.position.z }
    s.viewAt(far, s.plane, 'HEARTHLIGHT', undefined, { named: true })
  })
  await shot('4-viewat-from-main')
} finally { await browser.close() }
fs.writeFileSync(`${out}/${tag}-results.json`, JSON.stringify(results, null, 2))
