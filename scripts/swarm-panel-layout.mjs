/**
 * swarm-panel-layout.mjs: the swarm pod's held remote is held as the hammer is (owner, 2026-12-17: "a default
 * consistent position, but when you hold launch, the pad move upward and tilts to face the user more directly"; "make
 * sure the light and switch aren't covered by buttons"). At each size, with the pod chosen, it reads where the remote's
 * light and switch land on the screen (window.__podSpots, written by a dev build's PodHold, terrain/HeldLaunchPanel.tsx)
 * at rest and with LAUNCH held, once the lift has settled, and checks that neither is under JUMP, DOWN or LAUNCH (nor
 * within GAP px of them), that both are on the screen, and that the lifted remote is higher than the resting one and
 * clear of the cross. Sizes: a phone (390x844, 412x915; on its side, 844x390) and the foldable unfolded (884x925) with a finger, a laptop
 * (1440x900) with a mouse and a touch screen, as the owner's is (with a mouse alone there are no thumb buttons to be
 * under: TerrainDock.tsx touchCapable). SIZES=390x844t,1440x900 picks others (t: with a finger). With SHOTS=<dir>, each state's
 * screen is saved there (swarm-remote-<size>-<rest|lifted>.png). Nothing reaches a relay: every socket is answered here.
 * Exit 1 on any failure.
 *
 * Usage: start the dev server (npx vite --port 5385), then node scripts/swarm-panel-layout.mjs [http://localhost:5385/]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = (process.argv[2] ?? 'http://localhost:5385/').replace(/\/?$/, '/') + '?swarm=1'
const SHOTS = process.env.SHOTS
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const SIZES = (process.env.SIZES ?? '390x844t,412x915t,844x390t,884x925t,1440x900').split(',').map((s) => {
  const touch = s.endsWith('t')
  const [w, h] = s.replace(/t$/, '').split('x').map(Number)
  return { name: `${w}x${h}`, w, h, touch }
})
/** Room kept between the light or the switch and a button, px; and round the cross. */
const GAP = 6, CROSS = 56
/** What must show: the stick's warning light and its switch (HeldJoystick.tsx JOYSTICK_SPOTS). */
const MUST_SHOW = ['light', 'switch']
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }

/** JUMP, DOWN and LAUNCH as drawn now (a button by its words, shown, not faded out). */
const buttons = () => {
  const shown = (e) => { const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 }
  const out = {}
  for (const [name, re] of [['JUMP', /^JUMP/], ['DOWN', /^DOWN/], ['LAUNCH', /^LAUNCH/]]) {
    const e = [...document.querySelectorAll('button')].filter(shown).find((b) => re.test(b.textContent.trim()))
    if (e) { const b = e.getBoundingClientRect(); out[name] = [b.left, b.top, b.right, b.bottom] }
  }
  return out
}

const browser = await chromium.launch({ headless: false, args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1, hasTouch: true })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) })
  })
  const page = await ctx.newPage()
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__terrainBlocks && !!window.__swarm, null, { timeout: 240_000 })
  await page.waitForTimeout(3000)
  for (let i = 0; i < 3; i++) { const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b }); if (!got) break; await page.waitForTimeout(400) }
  await page.waitForFunction(() => !!window.__terrainBlocks.session() && window.__terrainBlocks.state().active, null, { timeout: 120_000 }).catch(() => {})
  // With a mouse the menu starts open over the HUD: M shuts it.
  if (!size.touch && await page.evaluate(() => [...document.querySelectorAll('*')].some((e) => e.children.length === 0 && /^IDENTITY$/i.test(e.textContent.trim()) && e.getBoundingClientRect().width > 0))) { await page.keyboard.press('KeyM'); await page.waitForTimeout(800) }
  await page.evaluate(() => { const st = window.__terrainBlocks.state(); st.selectSlot(st.inventory.hotbar.findIndex((id) => id === 1002)) })
  await page.mouse.move(size.w / 2, size.h / 2)
  await page.waitForTimeout(2500)
  const seen = {}
  for (const state of ['rest', 'lifted']) {
    // Lifted: settled past its overshoot (to about 1.1 and back), within 0.01 of 1 and still for 3 frames in a row.
    if (state === 'lifted') {
      await page.evaluate(() => { window.__liftSeen = []; window.__swarm.holdLaunch() })
      await page.waitForFunction(() => {
        const seen = window.__liftSeen
        seen.push(window.__podSpots?.lift ?? 0)
        if (seen.length > 3) seen.shift()
        return seen.length === 3 && seen.every((l) => Math.abs(l - 1) < 0.01) && Math.max(...seen) - Math.min(...seen) < 0.002
      }, null, { timeout: 20_000, polling: 'raf' }).catch(() => {})
    }
    await page.waitForFunction(() => !!window.__podSpots, null, { timeout: 20_000 }).catch(() => {})
    const spots = await page.evaluate(() => window.__podSpots ?? null)
    const ctl = await page.evaluate(buttons)
    seen[state] = spots
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/swarm-remote-${size.name}-${state}.png` })
    check(!!spots, `${size.name} ${state}: the remote reports where it is`)
    if (!spots) continue
    check(state === 'rest' ? spots.lift === 0 : Math.abs(spots.lift - 1) < 0.02, `${size.name} ${state}: settled (lift ${Number(spots.lift).toFixed(2)})`)
    check(['JUMP', 'DOWN', 'LAUNCH'].every((k) => ctl[k]), `${size.name} ${state}: JUMP, DOWN and LAUNCH found (${Object.keys(ctl).join(', ')})`)
    for (const name of MUST_SHOW) {
      const [x, y] = spots[name]
      const under = Object.entries(ctl).filter(([, r]) => x > r[0] - GAP && x < r[2] + GAP && y > r[1] - GAP && y < r[3] + GAP).map(([k]) => k)
      check(under.length === 0, `${size.name} ${state}: the ${name} at ${Math.round(x)},${Math.round(y)} is under no button${under.length ? ` (under ${under.join(', ')})` : ''}`)
      check(x >= 0 && x <= size.w && y >= 0 && y <= size.h, `${size.name} ${state}: the ${name} is on the screen`)
      const cx = size.w / 2, cy = size.h / 2
      check(Math.abs(x - cx) > CROSS || Math.abs(y - cy) > CROSS, `${size.name} ${state}: the ${name} is clear of the cross`)
    }
  }
  if (seen.rest && seen.lifted) check(seen.lifted.light[1] < seen.rest.light[1] - 10, `${size.name}: lifted while LAUNCH is held (light ${Math.round(seen.rest.light[1])} -> ${Math.round(seen.lifted.light[1])})`)
  await page.evaluate(() => window.__swarm.releaseLaunch())
  await ctx.close()
}
await browser.close()
console.log(fails.length ? `\n${fails.length} failed` : '\nall ok')
process.exit(fails.length ? 1 : 0)
