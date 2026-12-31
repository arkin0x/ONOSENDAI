/**
 * job-provider-shots.mjs: a paid HOSAKA job kept by an earlier build, with another HOSAKA set in the Cloud panel now.
 *
 * The kept job names no HOSAKA (as every one saved before this change). HOSAKA is set to https://hosaka.invalid, which
 * is answered here and counts every question about the kept job. RESUME is pressed as the app does at startup, and the
 * Cloud panel is drawn at each screen. In LOCAL, with a throwaway key; every socket is answered here and an EVENT counts
 * as a failure.
 *
 * Usage: start the dev server, then node scripts/job-provider-shots.mjs [http://localhost:5317/] [out dir] [390x844,1440x900]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5317/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/job-provider-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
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
  const say = (ok, what) => { if (!ok) bad++; console.log(`[${name}] ${ok ? 'ok  ' : 'BAD '} ${what}`) }
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const asked = []
  await ctx.route('https://hosaka.invalid/**', (r) => {
    const req = r.request(), path = new globalThis.URL(req.url()).pathname
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    if (/kept-job/.test(req.url())) { asked.push(`${req.method()} ${path}`); return json({ detail: 'Job not found' }, 404) }
    if (path.endsWith('/limits')) return json({ max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2 })
    if (path.endsWith('/provider')) return json({ name: 'HOSAKA', idempotency: { field: 'idempotency_key' } })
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
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    const M = window.__m = { cs: (await import('/src/store/useCyberspace.ts')).useCyberspace, cloud: await import('/src/lib/cloud.ts'), menu: await import('/src/hooks/useMenuOpen.ts') }
    M.menu.setMenuOpen(false)
    await (await import('/src/store/fixtures/placeSpawn.ts')).placeSpawn()
    M.cs.setState({ cloudPrefs: { mode: 'auto', autoMaxSats: 100000, apiUrl: 'https://hosaka.invalid', profile: 'cost' } })
    await M.cs.getState().fetchCloudLimits()
    // A paid hop bound to this head, as a build before this change kept it: it names no HOSAKA.
    const s = M.cs.getState(), wire = (p) => ({ x: String(p.x), y: String(p.y), z: String(p.z) })
    M.cloud.saveCloudJob({
      version: 1, jobId: 'kept-job', pollToken: 'kept-token', action: 'hop', pubkey: s.identity.pubkey, from: wire(s.position), to: wire({ ...s.position, x: s.position.x + 1n }),
      plane: s.headPlane, prevEventId: s.prevEventId, costMsats: 62000, createdAt: Date.now() - 120000, stage: 'computing', deposit: null,
    })
    await M.cs.getState().resumeCloudJob(true)
  })
  await page.waitForTimeout(6000)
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
    const slot = document.querySelector('[data-panel-id="cloud"]')
    return { message: window.__m.cs.getState().cloud.message, status: window.__m.cs.getState().cloud.status, kept: window.__m.cloud.loadCloudJob(window.__m.cs.getState().identity.pubkey)?.jobId ?? null, panel: slot ? slot.innerText.replace(/\s+/g, ' ').slice(0, 400) : null }
  })
  console.log(`[${name}] ${JSON.stringify({ ...seen, asked })}`)
  await page.screenshot({ path: `${OUT}/${name}-cloud.png`, timeout: 120000 })
  if (process.env.EXPECT === 'after') {
    say(asked.length === 0, 'the kept job is not asked about at the HOSAKA set now')
    say(seen.kept === 'kept-job' && /bought from the default HOSAKA/.test(seen.message ?? ''), 'the job is kept and the panel says why')
  }
  await ctx.close()
}
await browser.close()
console.log(`events at the relays: ${events}`)
if (events > 0) bad++
console.log(bad ? `${bad} BAD` : 'all ok')
process.exit(bad ? 1 : 0)
