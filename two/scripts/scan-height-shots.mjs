/**
 * scan-height-shots.mjs: SCAN's height controls on VIEW's row (owner, 2026-12-05: "scan height adjustment buttons are
 * missing...").
 *
 * At a foldable unfolded (840x1000, a finger), a 412x915 phone and a 1280x800 desktop: a fresh local identity, VIEW
 * from MAIN, SCAN on (the visor's own toggle), the cursor off the avatar. Prints where the height buttons, the height
 * and the SCAN button stand (or that they are not drawn) and saves a screenshot of each size into SHOTS. Nothing
 * reaches a relay: every request off this machine is refused, every socket is answered here, and nothing is published.
 *
 * Usage: start the dev server (node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5391), then
 *   SHOTS=<dir> TAG=<before|after> [STATES=1] [ONLY=412x915-touch,...] node scripts/scan-height-shots.mjs [http://127.0.0.1:5391/]
 * With STATES=1, also a scan running, the top of the range (DEVICE MAX), a HOSAKA height (price and pay terms), and
 * plain VIEW and MAIN with HOSAKA's mark, VIEW's longest line with the mark, and the same with the pad folded. Always
 * SCAN with the pad folded too.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://127.0.0.1:5391/'
const SHOTS = process.env.SHOTS ?? '.'
const TAG = process.env.TAG ?? 'shot'
const SIZES = [
  { name: '840x1000-touch', w: 840, h: 1000, touch: true },
  { name: '412x915-touch', w: 412, h: 915, touch: true },
  { name: '1280x800-mouse', w: 1280, h: 800, touch: false },
  { name: '844x390-touch', w: 844, h: 390, touch: true },
  { name: '360x800-touch', w: 360, h: 800, touch: true },
]
fs.mkdirSync(SHOTS, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES.filter((x) => !process.env.ONLY || process.env.ONLY.split(',').includes(x.name))) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, ...(size.touch ? { isMobile: true, hasTouch: true } : {}) })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    // Never published: an EVENT is only answered, here.
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  page.setDefaultNavigationTimeout(120_000)
  await page.goto(URL, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.touchops__commit', { timeout: 90_000 }).catch(() => {})
  await sleep(4000)
  await page.evaluate(async () => {
    const m = (p) => import(/* @vite-ignore */ p)
    const nc = (await m('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { seen: [] } })
    const vt = await m('/src/store/viewToggle.ts')
    vt.pressView()
    await new Promise((r) => setTimeout(r, 800))
    const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace
    const s = cs.getState()
    cs.setState({ cursor: { ...s.cursor, x: s.cursor.x + 4n } })
  })
  await sleep(1500)
  // Plain VIEW first: NUDGE's row over the hotbar over the row.
  await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-view.png`) })
  await page.evaluate(async () => { (await import(/* @vite-ignore */ '/src/store/viewToggle.ts')).toggleScanVisor() })
  await sleep(2500)
  const found = await page.evaluate(() => {
    const at = (sel) => [...document.querySelectorAll(sel)].map((e) => {
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e)
      return { sel, shown: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0, l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }
    })
    return {
      mode: document.querySelector('.scanvisor.is-on') ? 'SCAN on' : 'SCAN off',
      parts: [...at('.scanorbs__step'), ...at('.scanorbs__value'), ...at('.scanorb'), ...at('.scanvisor'), ...at('.nudgebtn')],
    }
  })
  console.log(`${TAG} ${size.name}: ${found.mode}`)
  for (const p of found.parts) console.log(`  ${p.sel} ${p.shown ? `at ${p.l},${p.t} to ${p.r},${p.b}` : 'NOT SHOWN'}`)
  if (!found.parts.some((p) => p.sel === '.scanorbs__step')) console.log('  .scanorbs__step NOT DRAWN')
  await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}.png`) })
  // SCAN on with the pad folded (a tap on the scene folds it): the controls where v2 stood them.
  await page.evaluate(async () => { (await import(/* @vite-ignore */ '/src/store/usePad.ts')).usePad.getState().setOpen(false) })
  await sleep(900)
  await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-scan-folded.png`) })
  await page.evaluate(async () => { (await import(/* @vite-ignore */ '/src/store/usePad.ts')).usePad.getState().setOpen(true) })
  await sleep(900)
  if (process.env.STATES) {
    // The other faces, set in the stores (nothing is computed or bought): a local scan running, then a height HOSAKA
    // computes with its price and the pay terms, then plain VIEW while HOSAKA computes (its mark at its own place, or over NUDGE's row on a phone).
    const set = async (body) => { await page.evaluate(async (body) => { const m = (p) => import(/* @vite-ignore */ p); await (0, eval)(`(async (m) => { ${body} })`)(m) }, body); await sleep(900) }
    await set(`const sc = (await m('/src/store/useScan.ts')).useScan; const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace
      sc.getState().setHeight(13); sc.setState({ job: { at: cs.getState().cursor, plane: 0, height: 13, route: 'local', startedAt: Date.now() - 4000, estSeconds: 10, asking: false } })`)
    await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-running.png`) })
    await set(`const sc = (await m('/src/store/useScan.ts')).useScan; sc.setState({ job: null, result: null }); sc.getState().setHeight(99)`)
    await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-top.png`) })
    await set(`const sc = (await m('/src/store/useScan.ts')).useScan; const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace
      sc.setState({ job: null, result: null })
      const s = cs.getState()
      cs.setState({ cloud: { ...s.cloud, status: 'idle', job: null, limits: { max_hop_height: 30, max_sidestep_height: 31, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 10000000, invoice_ttl_seconds: 600 }, provider: { version: 1, name: 'HOSAKA', pricing: { hop: [], region_key: [{ max_height: 24, sats: 21, est_time: 'about 1 min', est_seconds: 60 }, { max_height: 30, sats: 900, est_time: 'about 10 min', est_seconds: 600 }] } } }, cloudPrefs: { ...s.cloudPrefs, mode: 'ask' } })
      sc.getState().setHeight(22)`)
    await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-hosaka.png`) })
    await set(`const sc = (await m('/src/store/useScan.ts')).useScan; const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace
      sc.getState().setHeight(13); sc.getState().exit(true); cs.setState({ cloud: { ...cs.getState().cloud, status: 'computing' } })`)
    await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-view-hosaka-mark.png`) })
    const LONG = 'THAT SHARD IS NOT IN YOUR BAG ANY MORE. PICK ANOTHER ONE FROM THE BAG FIRST'
    await set(`const h = await m('/src/terrain/Hotbar.tsx'); h.sayInView(${JSON.stringify(LONG)})`)
    await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-view-line-mark.png`) })
    await set(`const pad = (await m('/src/store/usePad.ts')).usePad; pad.getState().setOpen(false)
      const h = await m('/src/terrain/Hotbar.tsx'); h.sayInView(${JSON.stringify(LONG)})`)
    await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-view-folded-line-mark.png`) })
    await set(`const pad = (await m('/src/store/usePad.ts')).usePad; pad.getState().setOpen(true)
      const h = await m('/src/terrain/Hotbar.tsx'); h.useViewLine.setState({ words: null })`)
    // Back to MAIN (VIEW's lit button), HOSAKA still computing: its mark where v2 puts it.
    await set(`const vt = await m('/src/store/viewToggle.ts'); vt.pressView()`)
    await sleep(1500)
    await page.screenshot({ path: path.join(SHOTS, `${TAG}-${size.name}-main-hosaka-mark.png`) })
  }
  await ctx.close()
}
await browser.close()
