/**
 * price-cap-shots.mjs: what a player sees when HOSAKA asks more for a paid move than the price they approved.
 *
 * A paid move across an h13 wall with HOSAKA balance to spare, in AUTO with a budget far above the price: HOSAKA
 * quotes 62 sats, then answers the move itself at 90 sats. HOSAKA is answered here as hosaka-api does: told the
 * approved price (max_cost_msats) it refuses with 409 price_above_approved; told nothing, it takes the 90 sats from
 * the balance and starts. Drawn at each screen once the move has its answer. In LOCAL, with a throwaway key; every
 * socket is answered here and an EVENT counts as a failure. Nothing is paid: there is no invoice.
 *
 * Usage: start the dev server, then node scripts/price-cap-shots.mjs [http://localhost:5317/] [out dir] [390x844,1440x900]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5317/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/price-cap-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
const QUOTED = 62000, ASKED = 90000
let bad = 0, events = 0

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
{
  // The dev server compiles on the first visit: done once here, so every screen below starts warm.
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
  for (const mode of ['moved']) {
    const say = (ok, what) => { if (!ok) bad++; console.log(`[${name} ${mode}] ${ok ? 'ok  ' : 'BAD '} ${what}`) }
    const ctx = await browser.newContext(opts)
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    let submitted = 0, capSent = null
    await ctx.route('https://hosaka.invalid/**', (r) => {
      const req = r.request(), path = new globalThis.URL(req.url()).pathname
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
      const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
      const cost = submitted ? ASKED : QUOTED
      if (path.endsWith('/limits')) return json({ max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2 })
      if (path.endsWith('/provider')) return json({ name: 'HOSAKA', idempotency: { field: 'idempotency_key' } })
      if (path.endsWith('/quote')) return json({ action: 'hop', cost_msats: cost, within_cap: true, cap: 25, max_height: 13, per_axis_heights: { x: 13, y: 0, z: 0 }, K: 7, tier: 'trivial', est_time: '1 s', est_seconds: 1 })
      if (path.endsWith('/balance')) return json({ balance_msats: submitted && capSent === null ? 1_000_000 - ASKED : 1_000_000, ledger: [] })
      if (path.endsWith('/deposits')) return json({ deposits: [], count: 0 })
      if (/\/api\/v1\/(hop|sidestep)$/.test(path)) {
        submitted++
        const sent = JSON.parse(req.postData() ?? '{}').max_cost_msats
        capSent = typeof sent === 'number' ? sent : null
        if (capSent !== null && capSent < ASKED) return json({ error: 'price_above_approved', cost_msats: ASKED, max_cost_msats: capSent }, 409)
        return json({ id: 'job-1', status: 'computing', cost_msats: ASKED, poll_token: 'tok', result: null, error: null, balance_debited: true, new_balance_msats: 1_000_000 - ASKED }, 201)
      }
      if (/\/api\/v1\/jobs\//.test(path)) return json({ id: 'job-1', status: 'computing', cost_msats: ASKED, result: null, error: null, progress: null })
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
    await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      const M = window.__m = {
        cs: (await import('/src/store/useCyberspace.ts')).useCyberspace, view: await import('/src/store/viewToggle.ts'),
        cal: (await import('/src/lib/calibration.ts')).useCalibration, toast: (await import('/src/store/useToast.ts')).useToast, menu: await import('/src/hooks/useMenuOpen.ts'),
      }
      M.menu.setMenuOpen(false)
      M.cal.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
      M.cs.setState({ cloudPrefs: { mode: 'auto', autoMaxSats: 100000, apiUrl: 'https://hosaka.invalid', profile: 'cost' } })
      await M.cs.getState().fetchCloudLimits()
      M.view.openFreeView()
      await (await import('/src/store/fixtures/placeSpawn.ts')).placeSpawn()
      // Beside a wall only HOSAKA crosses, as the tests' lineUp: the very next move is a paid one.
      const { hopTemplate } = await import('/src/lib/events.ts')
      const s = M.cs.getState(), from = { ...s.position, x: ((s.position.x >> 13n) << 13n) + 4095n }, last = s.events[s.events.length - 1]
      const ev = await s.signEvent(hopTemplate({ createdAt: last.created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, prevCoordHex: s.coordHex(), to: from, plane: s.headPlane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00' }))
      M.cs.setState({ events: [...M.cs.getState().events, ev], prevEventId: ev.id, published: { ...M.cs.getState().published, [ev.id]: 'ok' }, position: from, cursor: { ...from, x: from.x ^ (1n << 12n) }, plane: s.headPlane })
    })
    await page.waitForTimeout(4000)
    await page.waitForFunction(() => window.__m.cs.getState().cloud.limits !== null, null, { timeout: 30000 }).catch(() => say(false, 'HOSAKA limits never arrived'))
    await page.evaluate(() => { window.__m.cal.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 }); void window.__m.cs.getState().commit() })
    await page.waitForFunction(() => { const c = window.__m.cs.getState().cloud; return c.status === 'confirm' || c.status === 'computing' || c.status === 'error' }, null, { timeout: 45000 }).catch(() => {})
    await page.waitForTimeout(4000)
    const seen = await page.evaluate(() => {
      const c = window.__m.cs.getState().cloud
      const modal = document.querySelector('.modal__card.cloud')
      return {
        status: c.status,
        quote: c.quote?.costMsats ?? null,
        modal: modal ? modal.querySelector('.modal__title')?.textContent : null,
        repriced: modal ? modal.querySelector('.modal__repriced')?.textContent ?? null : null,
        price: modal ? modal.querySelector('.modal__price')?.textContent : null,
        balance: c.balance?.msats ?? null,
        plan: window.__m.cs.getState().plan?.status ?? null,
      }
    })
    console.log(`[${name} ${mode}] submits ${submitted}, cap sent ${capSent} ${JSON.stringify(seen)}`)
    await page.screenshot({ path: `${OUT}/${name}-${mode}.png`, timeout: 120000 })
    if (process.env.EXPECT === 'after') {
      say(capSent === QUOTED, 'the move went with the approved price')
      say(seen.status === 'confirm' && seen.price === '90 sats' && /went up/.test(seen.repriced ?? ''), 'asked again at the new price, though the budget would let it through')
      say(seen.balance === null || seen.balance === 1_000_000, 'nothing was taken at the new price')
    }
    await ctx.close()
  }
}
await browser.close()
console.log(`events at the relays: ${events}`)
if (events > 0) bad++
console.log(bad ? `${bad} BAD` : 'all ok')
process.exit(bad ? 1 : 0)
