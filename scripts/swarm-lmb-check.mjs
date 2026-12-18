/**
 * swarm-lmb-check.mjs - the left mouse button held is LAUNCH with the swarm pod in hand (owner, 2026-12-17), in the
 * app: TERRAIN at 1440x900 with the preview's swarm (?swarm=1), the pod chosen, the look up at the sky (no block
 * under the cross), the click that captures the mouse (it must not launch), then the left button held: the stick
 * lifts, the lid opens, the warm-up and the salvo play; let go, it ends. A throwaway key, LIVE off, every relay
 * stood in for (nothing is sent). Headless Chromium may refuse the capture; then it is stood in for
 * (document.pointerLockElement), which the run says.
 *
 *   node scripts/swarm-lmb-check.mjs http://localhost:5393/   (SHOTS=dir for the screens)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = (process.argv[2] ?? 'http://localhost:5393/').replace(/\/?$/, '/') + '?swarm=1'
const SHOTS = process.env.SHOTS
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const W = 1440, H = 900
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) })
  })
  const page = await ctx.newPage()
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__terrainBlocks && !!window.__swarm, null, { timeout: 240_000 })
  await page.waitForTimeout(3000)
  for (let i = 0; i < 3; i++) { const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b }); if (!got) break; await page.waitForTimeout(400) }
  await page.waitForFunction(() => !!window.__terrainBlocks.session() && window.__terrainBlocks.state().active, null, { timeout: 120_000 }).catch(() => {})
  if (await page.evaluate(() => [...document.querySelectorAll('*')].some((e) => e.children.length === 0 && /^IDENTITY$/i.test(e.textContent.trim()) && e.getBoundingClientRect().width > 0))) { await page.keyboard.press('KeyM'); await page.waitForTimeout(800) }
  await page.evaluate(() => { const st = window.__terrainBlocks.state(); st.selectSlot(st.inventory.hotbar.findIndex((id) => id === 1002)) })
  // The look up at the sky: nothing under the cross.
  await page.evaluate(async () => { (await import('/src/terrain/terrainInput.ts')).terrainInput.pitch = 1.3 })
  await page.mouse.move(W / 2, H / 2)
  await page.waitForTimeout(2500)
  const phase = () => page.evaluate(() => window.__swarm.useSwarm.getState().phase)
  const toTake = () => page.evaluate(async () => (await import('/src/terrain/TerrainView.tsx')).blockToTake())
  check(await page.evaluate(() => window.__terrainBlocks.state().active), 'TERRAIN is open')
  check(!(await toTake()), 'no block under the cross to take (looking at the sky)')
  // The click that captures the mouse: it must not launch.
  await page.mouse.down(); await page.waitForTimeout(300)
  check(await phase() === 'idle', `the capturing click does not launch (phase ${await phase()})`)
  await page.mouse.up(); await page.waitForTimeout(500)
  let real = await page.evaluate(() => document.pointerLockElement?.tagName === 'CANVAS')
  if (!real) {
    // Headless refuses the capture: stood in for, so the app reads the mouse as captured.
    await page.evaluate(() => { const c = document.querySelector('canvas[data-scene]'); Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => c }) })
  }
  console.log(`mouse captured: ${real ? 'yes (the browser)' : 'stood in for (headless)'}`)
  check(await phase() === 'idle', 'still idle after the capturing click')
  // Held: LAUNCH.
  await page.mouse.down()
  await page.waitForTimeout(1500)
  check(await phase() === 'spinning', `held 1.5 s: spinning up (phase ${await phase()})`)
  const lift = await page.evaluate(() => window.__podSpots?.lift ?? null)
  check(lift !== null && lift > 0.9, `held: the stick is up (lift ${lift})`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lmb-1440x900-held.png` })
  await page.waitForTimeout(2200)
  const p2 = await phase()
  check(p2 === 'firing', `held 3.7 s: the salvo (phase ${p2}, launched ${await page.evaluate(() => window.__swarm.useSwarm.getState().launched)})`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lmb-1440x900-salvo.png` })
  await page.mouse.up(); await page.waitForTimeout(200)
  check(await phase() === 'idle', `let go: it ends (phase ${await phase()})`)
  await page.waitForTimeout(1200)
  // Let go before the salvo: nothing launched.
  await page.mouse.down(); await page.waitForTimeout(1000)
  check(await phase() === 'spinning', 'held again: spinning up')
  await page.mouse.up(); await page.waitForTimeout(200)
  check(await phase() === 'idle' && await page.evaluate(() => window.__swarm.useSwarm.getState().launched) === 0, 'let go in the spin-up: it ends, nothing launched')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lmb-1440x900-let-go.png` })
} finally {
  await browser.close()
}
console.log(fails.length ? `${fails.length} FAILED` : 'all ok')
process.exit(fails.length ? 1 : 0)
