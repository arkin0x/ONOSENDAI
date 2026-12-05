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
 *   SHOTS=<dir> TAG=<before|after> node scripts/scan-height-shots.mjs [http://127.0.0.1:5391/]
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
]
fs.mkdirSync(SHOTS, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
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
    vt.toggleScanVisor()
  })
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
  await ctx.close()
}
await browser.close()
