/**
 * provider-mark-shots.mjs: the Cloud panel's provider mark, for HOSAKA and for another provider that serves no logo.
 *
 * Two cases at each screen: HOSAKA (the build's default URL) answering without a logo, and https://compute.invalid
 * answering as "Example Compute" without a logo. Both are answered here. In LOCAL, with a throwaway key; every socket is
 * answered here and an EVENT counts as a failure. EXPECT=after checks the mark each case shows.
 *
 * Usage: start the dev server, then node scripts/provider-mark-shots.mjs [http://localhost:5317/] [out dir] [390x844,1440x900]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5317/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/provider-mark-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
const HOSAKA = 'https://arkin0x--hosaka-api-api-server.modal.run'
const CASES = [
  { id: 'hosaka', apiUrl: HOSAKA, provider: { version: 1, name: 'HOSAKA' }, expect: '/hosaka-mark.png', alt: 'HOSAKA' },
  { id: 'other', apiUrl: 'https://compute.invalid', provider: { version: 1, name: 'Example Compute' }, expect: '/provider-mark.svg', alt: 'Example Compute' },
]
let bad = 0, events = 0

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
{
  const ctx = await browser.newContext()
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) ws.connectToServer(); else ws.onMessage(() => {}) })
  const page = await ctx.newPage()
  await page.addInitScript(() => { try { localStorage.setItem('onosendai:live', '0') } catch { /* no storage */ } })
  await page.goto(URL).catch(() => {})
  await page.waitForTimeout(25000)
  await ctx.close()
}
for (const { name, ...opts } of SCREENS) {
  for (const kase of CASES) {
    const say = (ok, what) => { if (!ok) bad++; console.log(`[${name} ${kase.id}] ${ok ? 'ok  ' : 'BAD '} ${what}`) }
    const ctx = await browser.newContext(opts)
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()) && !u.toString().startsWith(kase.apiUrl), (r) => r.abort())
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    await ctx.route(`${kase.apiUrl}/**`, (r) => {
      const req = r.request(), path = new globalThis.URL(req.url()).pathname
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
      const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
      if (path.endsWith('/limits')) return json({ max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2 })
      if (path.endsWith('/provider')) return json(kase.provider)
      if (path.endsWith('/balance')) return json({ balance_msats: 0, ledger: [] })
      if (path.endsWith('/deposits')) return json({ deposits: [], count: 0 })
      return json({ detail: 'Not Found' }, 404)
    })
    await ctx.routeWebSocket(/.*/, (ws) => {
      if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
      ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { events++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: shots'])) } })
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(90_000)
    page.on('pageerror', (e) => say(false, `page error: ${e.message}`))
    const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ } }, [pk, ns])
    await page.goto(URL)
    await page.waitForTimeout(9000)
    await page.keyboard.press('Escape')
    await page.evaluate(async (apiUrl) => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      const M = window.__m = { cs: (await import('/src/store/useCyberspace.ts')).useCyberspace, menu: await import('/src/hooks/useMenuOpen.ts') }
      M.menu.setMenuOpen(false)
      await (await import('/src/store/fixtures/placeSpawn.ts')).placeSpawn()
      M.cs.setState({ cloudPrefs: { mode: 'auto', autoMaxSats: 100000, apiUrl, profile: 'cost' }, cloud: { ...M.cs.getState().cloud, provider: null, limits: null } })
      await M.cs.getState().fetchCloudLimits()
      await M.cs.getState().refreshCloudPrices?.(true)
    }, kase.apiUrl)
    await page.waitForTimeout(3000)
    await page.evaluate(async () => {
      window.__m.menu.setMenuOpen(true)
      await new Promise((r) => setTimeout(r, 1500))
      const slot = document.querySelector('[data-panel-id="cloud"]')
      if (slot?.classList.contains('slot--collapsed')) slot.querySelector('h2')?.click()
      await new Promise((r) => setTimeout(r, 700))
      slot?.scrollIntoView({ block: 'start' })
    })
    await page.waitForTimeout(1500)
    const seen = await page.evaluate(() => {
      const img = document.querySelector('img.cloud__mark')
      return { src: img ? new globalThis.URL(img.getAttribute('src'), location.href).pathname : null, alt: img?.getAttribute('alt') ?? null, provider: window.__m.cs.getState().cloud.provider?.name ?? null }
    })
    console.log(`[${name} ${kase.id}] ${JSON.stringify(seen)}`)
    await page.screenshot({ path: `${OUT}/${name}-${kase.id}.png`, timeout: 120000 })
    if (process.env.EXPECT === 'after') {
      say(seen.src === kase.expect, `the mark is ${kase.expect}`)
      say(seen.alt === kase.alt, `the mark is named ${kase.alt}`)
    }
    await ctx.close()
  }
}
await browser.close()
console.log(`events at the relays: ${events}`)
if (events > 0) bad++
console.log(bad ? `${bad} BAD` : 'all ok')
process.exit(bad ? 1 : 0)
