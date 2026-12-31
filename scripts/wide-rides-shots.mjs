/**
 * wide-rides-shots.mjs: the ride buttons and the notice on a browser whose BigInt stops at 2^20 bits (Safari, iPhone,
 * Firefox), three ways: "before" (every ride refused), "after" (the trees in WebAssembly) and "off" (WebAssembly off
 * too, as in Lockdown Mode). Chromium stands in: the served proofCapability.ts is changed on its way to force the cap,
 * in the page and its workers. In "after" the page's own rideReadiness runs, in the real verify worker.
 *
 * Nothing reaches a relay or HOSAKA: every other host is refused, every socket is answered here, and an EVENT fails it.
 *   node scripts/wide-rides-shots.mjs [http://localhost:5437/] [out folder]
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL_ = process.argv[2] ?? 'http://localhost:5437/'
const OUT = process.argv[3] ?? '/tmp/wide-rides-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
]
let bad = 0
const say = (ok, words) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${words}`) }
const local = (u) => /^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(String(u))

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const { name, ...opts } of SIZES) for (const state of ['before', 'after', 'off']) {
    const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' })
    await ctx.route((u) => !local(u), (r) => r.abort())
    await ctx.route(/\/src\/lib\/proofCapability\.ts/, async (r) => {
      const res = await r.fetch()
      let body = (await res.text()).replace('let forcedCap = false', 'let forcedCap = true')
      if (state !== 'after') body = body.replace(/typeof WebAssembly === ['"]object['"]/, 'false')
      if (state === 'before') body = body.replace('WebAssembly is off (Lockdown Mode turns it off), so use Chrome', 'use Chrome')
      await r.fulfill({ response: res, body })
    })
    let events = 0
    await ctx.routeWebSocket(/.*/, (ws) => {
      if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
      ws.onMessage((raw) => {
        let m; try { m = JSON.parse(String(raw)) } catch { return }
        if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
        else if (m[0] === 'EVENT') { events++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) }
      })
    })
    const page = await ctx.newPage()
    const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ } }, [pk, ns])
    await page.goto(URL_)
    await page.waitForSelector('.compass-3d', { timeout: 90_000 }).catch(() => {})
    await page.waitForTimeout(6000)
    // The panel alone over the page, with a price as HOSAKA gives one: the line is not synced here, so its own gates stay shut.
    const found = await page.evaluate(async () => {
      // The page's own copies of React, by the address the dev server gave them: a second copy could not draw its hooks.
      const dep = async (file, name) => { const m = (await (await fetch(file)).text()).match(new RegExp(`/node_modules/\\.vite/deps/${name}\\.js\\?v=\\w+`)); return import(m[0]) }
      const [React, dom, panel, cap, cloud] = await Promise.all([dep('/src/hud/HyperspacePanel.tsx', 'react'), dep('/src/boot.tsx', 'react-dom_client').catch(() => dep('/src/main.tsx', 'react-dom_client')), import('/src/hud/HyperspacePanel.tsx'), import('/src/lib/proofCapability.ts'), import('/src/lib/cloudRide.ts')])
      const R = React.default ?? React
      const issue = cap.rideCapabilityIssue()
      const ready = await cloud.rideReadiness()
      const c = { best: issue ? null : 'hosaka', rideIssue: issue, localMs: issue ? null : 5_400_000, offer: { costMsats: 944_000, estSeconds: 571 }, quote: { status: 'ready' }, rideDisabled: issue !== null, hosakaHeld: null, inGame: false, noMove: null, progress: null, zeroRide: null, onLine: true, ready: true, sync: {}, destination: 1, tapPicks: 0, ownChain: true, atStop: false, line: null, rideError: null, hosakaRiding: false, cloud: { rideError: null } }
      const host = document.createElement('div')
      host.id = 'probe'
      host.style.cssText = 'position:fixed;z-index:99999;left:12px;top:80px;width:min(340px,calc(100vw - 24px));padding:12px;background:#05070d'
      document.body.append(host)
      const mount = dom.createRoot ?? dom.default.createRoot
      mount(host).render(R.createElement('div', { className: 'hyper' }, R.createElement('div', { className: 'hyper__choice' }, R.createElement(panel.RideHereButton, { c }), R.createElement(panel.RideHosakaButton, { c })), R.createElement(panel.RideReasons, { c })))
      return { bits: cap.bigintBitLimit(), issue, ready }
    })
    await page.waitForTimeout(1500)
    console.log(name, state, JSON.stringify(found))
    say(found.bits === 2 ** 20, `${name} ${state}: capped`)
    say(state === 'after' ? found.issue === null && found.ready === null : found.issue !== null && found.ready === found.issue, `${name} ${state}: ${state === 'after' ? 'rides are offered and the check is ready' : 'rides are refused, with why'}`)
    say(events === 0, `${name} ${state}: no event left`)
    const over = await page.evaluate(() => { const e = document.querySelector('#probe'); return e ? e.scrollWidth > e.clientWidth : true })
    say(!over, `${name} ${state}: nothing runs over the side`)
    await page.screenshot({ path: `${OUT}/${name}-${state}.png`, timeout: 180_000 })
    await ctx.close()
  }
} finally { await browser.close() }
console.log(bad ? `${bad} BAD` : 'all good')
process.exit(bad ? 1 : 0)
