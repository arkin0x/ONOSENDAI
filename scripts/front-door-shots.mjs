/**
 * front-door-shots.mjs: what block 500,000 looks like from every way to open it (launch, 2026-12-30): its /C/ link with
 * and without ?mode=view, before and after the block list comes in; the line scrubber's # entry; the View box, with
 * what it says to things it cannot use.
 *
 * THE CITY HERE IS A STAND-IN. The real one is XOR's, on a relay, and this runs with no network: plain towers are put
 * where it stands, over the same 176 gibsons and up to the same 96 high, so the framing is the real one and the look is
 * not. The block list is three blocks put in by hand.
 *
 * Nothing reaches a relay: every request that is not local is refused, every socket is answered here, LOCAL is set
 * before load. Usage: start the dev server, then
 *   node scripts/front-door-shots.mjs [http://localhost:5400/] [out dir] [before|after] [412x915,1440x900]
 * ONLY=city: the short link alone. `before` only photographs. Exits 1 when a check of `after` fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5400/', OUT = 'front-door', TAG = 'after', only] = process.argv.slice(2)
const CITY = '31951c69428a95a46b517ffb0de12fec1bd0b2392aec07b64573e03ded31621f'
const SIZES = [
  { name: '412x915', viewport: { width: 412, height: 915 }, touch: true },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, touch: false },
].filter((s) => !only || only.split(',').includes(s.name))
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (ok, what) => { if (TAG === 'before') { console.log(`info ${what}`); return } if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}`) }
const local = (u) => /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)[:/]/.test(u) || /^(data|blob):/.test(u)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

async function open(size, path, fresh = false) {
  const ctx = await browser.newContext({ viewport: size.viewport, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block' })
  let sent = 0
  await ctx.route((u) => !local(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (local(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: local'])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log(`loaded: ${f.url()}`) })
  page.on('console', (m) => { if (/\[vite\]|reload/i.test(m.text())) console.log(`page: ${m.text()}`) })
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  // `fresh`: a first visit, no key and the tutorial as it comes.
  if (fresh) await page.addInitScript(() => { try { localStorage.setItem('onosendai:live', '0') } catch {} })
  else await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:tutorial:off', '1'); localStorage.setItem('onosendai:menu-open', 'closed'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(new URL(path, BASE).toString(), { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => !!window.__store && !!window.__hyper && !!window.__scene && !!window.__shards, null, { timeout: 180_000 })
  await page.evaluate(() => {
    const dirs = [[0, 1], [1, 2], [2, 3], [3, 0]], hex = (n) => n.toString(16).padStart(64, '0')
    const port = { x: 10436878108191043394653125n, y: 6482171450978586118754129n, z: 26980298092821694634499123n }
    const rows = {}
    let n = 0
    for (let i = -5; i <= 5; i++) for (let k = -5; k <= 5; k++) {
      if (Math.abs(i) < 2 && Math.abs(k) < 2) continue
      const tall = 2 + ((i * 7 + k * 13 + 200) % 10), c = [[0.2, 0.9, 1], [1, 0.3, 0.8], [1, 0.7, 0.2]][(i + k * 2 + 60) % 3]
      const vertices = [], faces = []
      for (const y of [0, tall]) for (const [a, b] of [[-0, -0], [1, -0], [1, 1], [-0, 1]]) vertices.push({ p: [a, y, b], c: y ? c : c.map((v) => v * 0.25) })
      for (const [a, b] of dirs) faces.push([a, b, b + 4], [a, b + 4, a + 4])
      faces.push([4, 5, 6], [4, 6, 7])
      const id = hex(0xc17e0000 + n++)
      rows[id] = { eventId: id, type: 'shard', at: { x: port.x + BigInt(i * 16), y: port.y, z: port.z + BigInt(k * 16) }, plane: 1, height: 11, author: 'ab'.repeat(32), bagId: hex(0xba6), lookupId: hex(0x100c), createdAt: 1, keyHex: 'aa'.repeat(32),
        shard: { id, name: 'Stand-in tower', unit: 3, extent: 16, mode: 'solid', vertices, faces, up: false, spin: 0, updatedAt: 1 }, inner: { id, pubkey: 'ab'.repeat(32), kind: 3330, created_at: 1, content: '', tags: [] } }
    }
    window.__shards.setState((s) => ({ discovered: { ...s.discovered, ...rows } }))
  })
  return { ctx, page, sent: () => sent }
}

/** The block list coming in: 500,000 and a port on each side of it. */
const listIn = (page) => page.evaluate(async (city) => {
  const st = await import('/src/lib/hyperspace/station.ts'), { getStopIndex } = await import('/src/store/useHyperspace.ts')
  const c = BigInt(`0x${city}`)
  for (const [height, by] of [[499_999, 1n << 250n], [500_000, 0n], [500_001, 1n << 249n]]) { const at = c ^ by; st.insertStop(getStopIndex(), { height, kind: 'port', merkleRoot: at.toString(16).padStart(64, '0'), blockHash: null, coordExact: at, coordApprox: at }) }
  const ready = () => window.__hyper.store.setState({ tipHeight: 930_000, sync: { status: 'ready', loaded: 930_001, total: 930_001, error: null, source: 'relay' } })
  ready()
  // The line's own sync has no relay here and says so: said over.
  setInterval(ready, 200)
  window.__hyper.store.setState((s) => ({ indexVersion: s.indexVersion + 1 }))
}, CITY)

const state = (page) => page.evaluate(() => {
  const s = window.__store.getState(), h = window.__hyper.store.getState()
  let far = null, whole = null
  const v = window.__camera?.position
  if (v) {
    far = Math.round(Math.hypot(v.x, v.y, v.z) * 10) / 10
    // Where the whole city is in view and fills it, for the angle the camera really has (lib/hyperspace/city.ts).
    const up = Math.tan(window.__camera.fov * Math.PI / 360)
    whole = Math.round(Math.max(18 / (up * innerWidth / innerHeight), 20 / up) * 10) / 10
  }
  return { zoom: s.scaleExp, looksAt: s.focus?.label ?? null, viewed: h.viewedStop, camera: far, whole, toast: document.querySelector('.hyperbar--toast')?.textContent ?? null }
})
const isCity = (s) => s.zoom === 3 && s.viewed === 500_000 && Math.abs(s.camera - s.whole) < 1

for (const size of SIZES) {
  const shot = async (page, name) => { await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-${name}.png`, timeout: 120_000 }) }
  try {
    if (process.env.ONLY !== 'city') for (const [name, path] of [['link', `C/${CITY}`], ['link-mode-view', `C/${CITY}?mode=view`]]) {
      const { ctx, page, sent } = await open(size, path)
      await page.waitForTimeout(15_000)
      let s = await state(page)
      check(isCity(s), `${size.name} ${name}, before the block list: ${JSON.stringify(s)}`)
      await shot(page, `${name}-1-before-list`)
      await listIn(page)
      await page.waitForTimeout(9000)
      s = await state(page)
      check(isCity(s) && !!s.toast, `${size.name} ${name}, the block list in: ${JSON.stringify(s)}`)
      await shot(page, `${name}-2-list-in`)
      if (name === 'link') {
        // A zoom by hand, then the list growing: the zoom stays.
        await page.evaluate(() => window.__store.setState({ scaleExp: 5 }))
        await page.evaluate(() => window.__hyper.store.setState((s) => ({ indexVersion: s.indexVersion + 1 })))
        await page.waitForTimeout(4000)
        s = await state(page)
        check(s.zoom === 5, `${size.name} ${name}, zoomed by hand: ${JSON.stringify(s)}`)
      }
      check(sent() === 0, `${size.name} ${name}: nothing sent`)
      await ctx.close()
    }

    // The short link, on a first visit: the city, and then the tutorial offered on it.
    {
      const { ctx, page, sent } = await open(size, 'city', true)
      await page.waitForTimeout(3000)
      const start = page.locator('.tutorialtoast__start')
      const offered = await start.waitFor({ timeout: 40_000 }).then(() => true, () => false)
      await page.waitForTimeout(2000)
      const s = await state(page)
      check(isCity(s) && offered, `${size.name} /city on a first visit, the tutorial offered ${offered}: ${JSON.stringify(s)}`)
      await shot(page, 'short-link')
      if (offered) {
        await start.click()
        await page.waitForTimeout(6000)
        // The dev server loads the page again when it first meets a module it had not made ready.
        await page.waitForFunction(() => !!window.__store && !!window.__hyper && !!window.__scene, null, { timeout: 120_000 })
        await page.waitForTimeout(6000)
        const on = await page.evaluate(async () => { const t = (await import('/src/store/useTutorial.ts')).useTutorial.getState(); return t.active && t.script.steps[t.index].id })
        const after = await state(page)
        check(on === 'welcome' && after.viewed === null, `${size.name} /city START: ${on} ${JSON.stringify(after)}`)
        await shot(page, 'short-link-start')
      }
      check(sent() === 0, `${size.name} /city: nothing sent`)
      await ctx.close()
    }
    if (process.env.ONLY === 'city') continue

    const { ctx, page, sent } = await open(size, '')
    await page.waitForTimeout(12_000)
    await listIn(page)
    await page.waitForTimeout(3000)
    // The scrubber and its #, typed as a player types it.
    await page.evaluate(() => window.__hyper.store.getState().setScrubHeight(499_999))
    await page.waitForTimeout(1500)
    await page.locator('.linescrub__hash').dispatchEvent('pointerdown')
    await page.locator('.linescrub__goto-input').fill('500000')
    await page.locator('.linescrub__goto .linescrub__set').click()
    await page.waitForTimeout(9000)
    let s = await state(page)
    check(isCity(s), `${size.name} # 500000: ${JSON.stringify(s)}`)
    await shot(page, 'scrubber')
    await page.locator('.linescrub button[aria-label="Forward one block"]').dispatchEvent('pointerdown')
    await page.locator('.linescrub button[aria-label="Forward one block"]').dispatchEvent('pointerup')
    await page.waitForTimeout(5000)
    s = await state(page)
    check(s.zoom === 34 && s.viewed === 500_001 && Math.abs(s.camera - 26) < 1, `${size.name} the next block, as ever: ${JSON.stringify(s)}`)
    await shot(page, 'next-block')
    await page.evaluate(async () => { window.__hyper.store.getState().setScrubHeight(null); (await import('/src/store/viewToggle.ts')).returnToAvatar() })
    await page.waitForTimeout(3000)

    // The View box.
    const menu = (on) => page.evaluate(async (on) => (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(on), on)
    // Pressed by a made-up click: MAIN may hold a mouse, and a real one would go to the scene (hooks/virtualCursor.ts).
    const box = page.locator('.viewat__find input'), go = page.locator('.viewat__find button[type=submit]')
    const typed = async (words) => { await menu(true); await page.waitForTimeout(1200); await box.scrollIntoViewIfNeeded(); await box.fill(words); await page.waitForTimeout(200); await go.evaluate((e) => e.click()); await page.waitForTimeout(1500) }
    for (const [words, says] of [['95, 20', /Latitude/], ['999999999', /newest block/], ['400000', /still loading/], ['???', /Not a place/]]) {
      await typed(words)
      const note = await page.locator('.viewat .notice').first().textContent({ timeout: 1500 }).catch(() => null)
      check(says.test(note ?? ''), `${size.name} View box "${words}": says ${JSON.stringify(note)}`)
      await shot(page, `box-refuses-${words.replace(/\W+/g, '') || 'marks'}`)
    }
    for (const words of ['500000', '500,000', 'block 500000', 'Cyber City']) {
      await page.evaluate(() => window.__store.getState().clearFocus())
      await typed(words)
      await menu(false)
      await page.waitForTimeout(7000)
      s = await state(page)
      check(isCity(s), `${size.name} View box "${words}": ${JSON.stringify(s)}`)
      await shot(page, `box-${words.replace(/\W+/g, '-').toLowerCase()}`)
    }
    check(sent() === 0, `${size.name}: nothing sent`)
    await ctx.close()
  } catch (e) { bad++; console.log(`BAD  ${size.name} stopped: ${e.stack}`) }
}
await browser.close()
process.exit(bad && TAG !== 'before' ? 1 : 0)
