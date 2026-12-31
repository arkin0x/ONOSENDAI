/**
 * invoice-check-shots.mjs: what a player sees when HOSAKA's invoice does, and does not, match what it said.
 *
 * A paid move across an h13 wall with an empty HOSAKA balance: the route asks HOSAKA for one invoice. HOSAKA is
 * answered here; in HONEST the invoice is for what HOSAKA says it is, in LYING it says 62 sats while the invoice
 * itself asks for 62,000. Drawn at each screen once the invoice (or the refusal) is up. In LOCAL, with a throwaway
 * key; every socket is answered here and an EVENT counts as a failure. The invoices are made here and carry a zero
 * signature: no wallet would pay one.
 *
 * Usage: start the dev server, then node scripts/invoice-check-shots.mjs [http://localhost:5317/] [out dir] [390x844,1440x900]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5317/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/invoice-check-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
const COST = 62000
let bad = 0, events = 0

/** BOLT11 with a valid checksum, a zero payment hash and a zero signature (as src/store/fixtures/fakeBolt11.ts). */
function fakeBolt11(msats, expiresAt, expiry = 3600) {
  const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'
  const polymod = (values) => {
    const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
    let chk = 1
    for (const v of values) { const top = chk >>> 25; chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0; for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ gen[i]) >>> 0 }
    return chk
  }
  const words = (n, width = 0) => { const out = []; let v = Math.floor(n); while (v > 0) { out.unshift(v % 32); v = Math.floor(v / 32) } if (!out.length) out.push(0); while (out.length < width) out.unshift(0); return out }
  const amount = msats % 100_000_000 === 0 ? `${msats / 100_000_000}m` : msats % 100_000 === 0 ? `${msats / 100_000}u` : msats % 100 === 0 ? `${msats / 100}n` : `${msats * 10}p`
  const hrp = `lnbc${amount}`
  const ew = words(expiry)
  const data = [...words(expiresAt - expiry, 7), 1, 1, 20, ...new Array(52).fill(0), 6, Math.floor(ew.length / 32), ew.length % 32, ...ew, ...new Array(104).fill(0)]
  const expand = [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)]
  const poly = (polymod([...expand, ...data, 0, 0, 0, 0, 0, 0]) ^ 1) >>> 0
  return `${hrp}1${[...data, ...[0, 1, 2, 3, 4, 5].map((i) => (poly >>> (5 * (5 - i))) & 31)].map((d) => CHARSET[d]).join('')}`
}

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
  for (const mode of ['honest', 'lying']) {
    const say = (ok, what) => { if (!ok) bad++; console.log(`[${name} ${mode}] ${ok ? 'ok  ' : 'BAD '} ${what}`) }
    const ctx = await browser.newContext(opts)
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    let made = 0
    await ctx.route('https://hosaka.invalid/**', (r) => {
      const req = r.request(), path = new globalThis.URL(req.url()).pathname
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
      const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
      const expires = Math.floor(Date.now() / 1000) + 3600
      if (path.endsWith('/limits')) return json({ max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2 })
      if (path.endsWith('/provider')) return json({ name: 'HOSAKA', idempotency: { field: 'idempotency_key' } })
      if (path.endsWith('/quote')) return json({ action: 'hop', cost_msats: COST, within_cap: true, cap: 25, max_height: 13, per_axis_heights: { x: 13, y: 0, z: 0 }, K: 7, tier: 'trivial', est_time: '1 s', est_seconds: 1 })
      if (path.endsWith('/balance')) return json({ balance_msats: 0, ledger: [] })
      if (path.endsWith('/deposits')) return json({ deposits: [], count: 0 })
      if (path.endsWith('/deposit')) {
        const asked = JSON.parse(req.postData() ?? '{}').amount_msats
        const bolt11 = fakeBolt11(mode === 'lying' ? asked * 1000 : asked, expires)
        return json({ deposit_id: `dep-${++made}`, status: 'pending', amount_msats: asked, bolt11, payment_hash: 'ab'.repeat(32), created_at: expires - 3600, expires_at: expires, settled_at: null, settled_msats: null, preimage: null }, 201)
      }
      if (/\/claim$/.test(path)) return json({ deposit_id: path.split('/').at(-2), status: 'pending', amount_msats: COST, bolt11: '', payment_hash: 'ab'.repeat(32), created_at: expires - 3600, expires_at: expires, settled_at: null, settled_msats: null, preimage: null, balance_msats: 0 })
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
    await page.waitForFunction(() => { const c = window.__m.cs.getState().cloud; return c.invoice !== null || c.status === 'error' }, null, { timeout: 45000 }).catch(() => {})
    await page.waitForTimeout(4000)
    const seen = await page.evaluate(() => {
      const c = window.__m.cs.getState().cloud
      const modal = document.querySelector('.modal__card.invoice')
      const card = document.querySelector('.failurecard')
      return {
        status: c.status,
        message: c.message,
        modal: modal ? modal.querySelector('.modal__title')?.textContent : null,
        amount: modal ? modal.querySelector('.invoice__amount')?.textContent : null,
        card: card ? card.innerText.replace(/\s+/g, ' ') : null,
        plan: window.__m.cs.getState().plan?.status ?? null,
        proof: window.__m.cs.getState().proof.status,
      }
    })
    console.log(`[${name} ${mode}] ${JSON.stringify(seen)}`)
    await page.screenshot({ path: `${OUT}/${name}-${mode}.png`, timeout: 120000 })
    if (process.env.EXPECT === 'after') {
      if (mode === 'honest') say(seen.amount === '62 sats' && seen.card === null, 'the invoice is shown for what it asks')
      else say(seen.modal === null && /more than you approved/.test(seen.card ?? ''), 'the lying invoice is never shown, and the card says why')
    }
    await ctx.close()
  }
}
await browser.close()
console.log(`events at the relays: ${events}`)
if (events > 0) bad++
console.log(bad ? `${bad} BAD` : 'all ok')
process.exit(bad ? 1 : 0)
