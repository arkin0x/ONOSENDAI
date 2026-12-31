/**
 * provider-name-shots.mjs: the paid hop bar and the invoice title name the provider doing the work.
 *
 * https://compute.invalid answers as "Example Compute", with no logo. The hop bar is put in its paid, holding state
 * and the invoice is opened from the store, with a made-up invoice; nothing is paid or asked. In LOCAL, with a
 * throwaway key; every socket is answered here and an EVENT counts as a failure. EXPECT=after checks the words.
 *
 * Usage: start the dev server, then node scripts/provider-name-shots.mjs [http://localhost:5317/] [out dir] [390x844,1440x900]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5317/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/provider-name-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
const API = 'https://compute.invalid'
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
  const say = (ok, what) => { if (!ok) bad++; console.log(`[${name}] ${ok ? 'ok  ' : 'BAD '} ${what}`) }
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()) && !u.toString().startsWith(API), (r) => r.abort())
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  await ctx.route(`${API}/**`, (r) => {
    const req = r.request(), path = new globalThis.URL(req.url()).pathname
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    if (path.endsWith('/limits')) return json({ max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2 })
    if (path.endsWith('/provider')) return json({ version: 1, name: 'Example Compute' })
    if (path.endsWith('/balance')) return json({ balance_msats: 0, ledger: [] })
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
    const M = window.__m = { cs: (await import('/src/store/useCyberspace.ts')).useCyberspace, menu: await import('/src/hooks/useMenuOpen.ts'), hold: (await import('/src/store/hopHold.ts')).useHopHold, bolt: (await import('/src/store/fixtures/fakeBolt11.ts')).fakeBolt11 }
    M.menu.setMenuOpen(false)
    await (await import('/src/store/fixtures/placeSpawn.ts')).placeSpawn()
    M.cs.setState({ cloudPrefs: { ...M.cs.getState().cloudPrefs, mode: 'ask', apiUrl }, cloud: { ...M.cs.getState().cloud, provider: null, limits: null } })
    await M.cs.getState().fetchCloudLimits()
  }, API)
  await page.waitForTimeout(2500)
  // The paid hop bar, part way full.
  await page.evaluate(() => { window.__m.hold.setState({ phase: 'holding', route: 'paid', startedAt: Date.now() - 500, refusal: null, message: null, via: 'pointer' }) })
  await page.waitForTimeout(400)
  const bar = await page.evaluate(() => document.body.innerText.match(/HOP HERE WITH [^\n]*/)?.[0] ?? null)
  const opens = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').match(/A FULL BAR OPENS (.*?) ·/)?.[1] ?? null)
  console.log(`[${name}] bar: ${bar}; opens: ${opens}`)
  await page.screenshot({ path: `${OUT}/${name}-hopbar.png`, timeout: 120000 })
  await page.evaluate(() => { window.__m.hold.setState({ phase: null, route: null }) })
  // The invoice.
  await page.evaluate(() => {
    const M = window.__m, exp = Math.floor(Date.now() / 1000) + 600
    M.cs.setState({ cloud: { ...M.cs.getState().cloud, status: 'awaiting_payment', invoiceOpen: true, invoice: { depositId: 'd1', paymentHash: 'ab'.repeat(32), amountMsats: 21000, bolt11: M.bolt(21000, exp), expiresAt: exp } } })
  })
  await page.waitForTimeout(1500)
  const title = await page.evaluate(() => document.querySelector('.modal__title')?.textContent ?? null)
  console.log(`[${name}] invoice: ${title}`)
  await page.screenshot({ path: `${OUT}/${name}-invoice.png`, timeout: 120000 })
  if (process.env.EXPECT === 'after') {
    say(bar === 'HOP HERE WITH EXAMPLE COMPUTE', 'the bar names Example Compute')
    say(title === 'Example Compute Offload for 21 sats', 'the invoice names Example Compute')
    say(opens === 'EXAMPLE COMPUTE', 'a full bar opens Example Compute')
  }
  await ctx.close()
}
await browser.close()
console.log(`events at the relays: ${events}`)
if (events > 0) bad++
console.log(bad ? `${bad} BAD` : 'all ok')
process.exit(bad ? 1 : 0)
