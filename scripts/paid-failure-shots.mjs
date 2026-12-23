/**
 * paid-failure-shots.mjs: what a player sees when a ride, a HOP HERE or a region key bought from HOSAKA does not happen.
 *
 * The ride, the hop and the key are the app's own, from the press to the failure; HOSAKA is answered here and fails each
 * job. The words are read from the page 2 s and 6 s after, with the chips open and folded, over another toast and beside
 * the blueprint card, and nothing of the HUD may stand on them. In LOCAL, with a throwaway key; every socket is answered
 * here and an EVENT counts as a failure.
 *
 * Usage: start the dev server, then node scripts/paid-failure-shots.mjs [http://localhost:5317/] [out dir] [390x844]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5317/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/paid-failure-shots'
mkdirSync(OUT, { recursive: true })
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, ...phone },
  { name: '412x915', viewport: { width: 412, height: 915 }, ...phone },
  { name: '915x412', viewport: { width: 915, height: 412 }, ...phone },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !process.argv[4] || process.argv[4].split(',').includes(s.name))
let bad = 0, events = 0
const COST = 62000
const CONTROLS = ['.hamburger-menu', '.chatdock__chip', '.terraindock__btn--bag', ':is(.terraindock__btn--view, .touchops__recall)', '[data-hotbar-slot]', '.walkstick-home', '.touchpad__key--jump', '.touchpad__key--down', '.walklook', '.terrain-act', '.terrain-air', '.compass-3d', '.hyperbar--ride', '.chipfold', '.nextchip', '.bpunlock-line > *', '.linescrub__chip']

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const { name, ...opts } of SCREENS) {
  const say = (ok, what) => { if (!ok) bad++; console.log(`[${name}] ${ok ? 'ok  ' : 'BAD '} ${what}`) }
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  // HOSAKA, answered here: every order is charged, every job fails and is refunded.
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  let made = 0
  await ctx.route('https://hosaka.invalid/**', (r) => {
    const req = r.request(), path = new globalThis.URL(req.url()).pathname
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    if (path.endsWith('/limits')) return json({ max_hop_height: 25, max_sidestep_height: 29, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 5e9, invoice_ttl_seconds: 3600, hop_proof_version: 2 })
    if (path.endsWith('/provider')) return json({ name: 'HOSAKA', idempotency: { field: 'idempotency_key' } })
    if (path.endsWith('/quote')) return json({ action: 'hop', cost_msats: COST, within_cap: true, cap: 25, max_height: 13, per_axis_heights: { x: 13, y: 0, z: 0 }, K: 7, tier: 'trivial', est_time: '1 s', est_seconds: 1 })
    if (path.endsWith('/balance')) return json({ balance_msats: COST * 9, ledger: [] })
    if (path.endsWith('/deposits')) return json({ deposits: [], count: 0 })
    if (/\/(hop|sidestep|region_key|ride)$/.test(path)) return json({ id: `job-${++made}`, status: 'computing', cost_msats: COST, poll_token: 't', result: null, error: null, payment_required: false, new_balance_msats: COST * 8, idempotency_key: JSON.parse(req.postData() ?? '{}').idempotency_key }, 201)
    if (/\/jobs\//.test(path)) return json({ id: path.split('/').at(-1), status: 'failed', cost_msats: COST, result: null, error: 'the worker ran out of memory' })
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
      cs: (await import('/src/store/useCyberspace.ts')).useCyberspace, pad: await import('/src/store/padMode.ts'), view: await import('/src/store/viewToggle.ts'),
      cal: (await import('/src/lib/calibration.ts')).useCalibration, toast: (await import('/src/store/useToast.ts')).useToast, menu: await import('/src/hooks/useMenuOpen.ts'),
      panel: await import('/src/hud/HyperspacePanel.tsx'), ter: (await import('/src/store/useTerrain.ts')).useTerrain,
    }
    M.menu.setMenuOpen(false)
    M.cal.setState({ status: 'measured', hopHeight: 12, sidestepHeight: 12 })
    M.cs.setState({ cloudPrefs: { mode: 'auto', autoMaxSats: 1000, apiUrl: 'https://hosaka.invalid', profile: 'cost' } })
    await M.cs.getState().fetchCloudLimits()
    M.pad.enterTerrainMode({ noFall: true })
  })
  await page.waitForTimeout(6000)

  const read = () => page.evaluate((sels) => {
    const seen = (e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > 0.05 && r.width > 0 && r.height > 0 }
    const line = document.querySelector('.failureline .hyperbar')
    if (!line || !seen(line)) return { words: null, over: [], cut: false }
    const a = line.getBoundingClientRect()
    const over = sels.filter((s) => [...document.querySelectorAll(s)].filter(seen).some((e) => { const b = e.getBoundingClientRect(); return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1 }))
    // What a finger would touch in the middle of it: the words themselves, nothing laid over them.
    const top = document.elementFromPoint((a.left + a.right) / 2, (a.top + a.bottom) / 2)
    return { words: line.innerText.replace(/\s+/g, ' '), over, cut: a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight, covered: !line.contains(top), box: [a.left, a.top, a.width, a.height].map(Math.round) }
  }, CONTROLS)
  const shot = async (label, want) => {
    const r = await read()
    await page.screenshot({ path: `${OUT}/${name}-${label}.png`, timeout: 120000 })
    say(want.test(r.words ?? ''), `${label}: "${r.words}" ${JSON.stringify(r.box)}`)
    say(!r.cut && !r.covered && r.over.length === 0, `${label}: whole, and on nothing else ${r.over.join(' ')}${r.cut ? ' cut' : ''}${r.covered ? ' covered' : ''}`)
  }
  /** A ride as RIDE VIA HOSAKA orders it. */
  const ride = () => page.evaluate(async () => {
    const M = window.__m, s = M.cs.getState()
    M.panel.returnToAvatarForRide()
    return s.rideViaHosaka({ previousId: s.prevEventId, fromHeight: 100, toHeight: 105, toCoordHex: s.coordHex(), estSeconds: null })
  })

  const RIDE = /^YOUR RIDE DID NOT HAPPEN.*back on your HOSAKA balance/i
  say((await ride()) === false, 'the ride failed at HOSAKA')
  await page.waitForTimeout(2000); await shot('ride-1-after-2s', RIDE)
  await page.waitForTimeout(4000); await shot('ride-2-after-6s', RIDE)
  await page.evaluate(() => window.__m.toast.getState().show({ label: 'GRAVITY', meta: 'ON', mark: 'walk' }))
  await page.waitForTimeout(600); await shot('ride-3-with-another-toast', RIDE)
  // The blueprint card, as a block in hand earns it, and the chips folded away.
  await page.evaluate(() => { const t = window.__m.ter, inv = t.getState().inventory; t.setState({ inventory: { ...inv, counts: { ...inv.counts, 1: 40 }, hotbar: [1, ...inv.hotbar.slice(1)], slot: 0 } }) })
  await page.waitForTimeout(3500); await shot('ride-4-with-the-blueprint-card', RIDE)
  await page.locator('.chipfold').first().click()
  await ride()
  await page.waitForTimeout(2000); await shot('ride-5-chips-folded', RIDE)
  await page.locator('.chipfold').first().click()
  const fresh = () => page.evaluate(() => { const M = window.__m; M.toast.setState({ toast: null, failure: null }); const c = M.cs.getState(); M.cs.setState({ plan: null, pendingTarget: null, cloud: { ...c.cloud, status: 'idle', job: null, message: null, rideError: null } }) })

  await fresh()
  await page.evaluate(() => { const M = window.__m; M.view.openFreeView(); const s = M.cs.getState(); M.cs.setState({ cursor: { ...s.position, x: s.position.x ^ (1n << 12n) }, plane: s.headPlane }) })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.__m.cs.getState().commit())
  await page.waitForFunction(() => window.__m.toast.getState().failure !== null || window.__m.cs.getState().plan?.status === 'failed', null, { timeout: 30000 }).catch(() => {})
  await page.waitForTimeout(2000); await shot('hop-here', /^YOUR MOVE DID NOT HAPPEN.*back on your HOSAKA balance/i)

  await fresh()
  await page.evaluate(() => { const M = window.__m, s = M.cs.getState(); return s.buyRegionKey({ ...s.position }, s.headPlane, 13).then((r) => r.ok) })
  await page.waitForTimeout(2000); await shot('region-key', /^THE KEY WAS NOT BOUGHT.*back on your HOSAKA balance/i)
  await ctx.close()
}
await browser.close()
console.log(`events at the relays: ${events}`)
if (events > 0) bad++
console.log(bad ? `${bad} BAD` : 'all ok')
process.exit(bad ? 1 : 0)
