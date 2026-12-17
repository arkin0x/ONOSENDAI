/**
 * swarm-panel-layout.mjs: the swarm pod's held launch panel is whole on the screen and clear of every control at every
 * common size (owner, 2026-12-17: "the control panel for the swarm pod was hidden on desktop too"; review of #1301:
 * landscape phones too). Desktop 1280x720, 1366x768, 1440x900, 1536x864, 1920x1080, 2560x1440 and a short 1280x600
 * window with a mouse; 390x844, 412x915, 844x390, 932x430, the foldable unfolded (884x925, 925x884) and a tablet
 * (768x1024, 1024x768) with a finger. On a dev server with ?swarm=1 (the preview grant),
 * the pod chosen, it reads the panel's box (.terrain-held--pod) and the room it needs (the open cover's rise over it
 * and 8px round, lib/swarm/panelPlace.ts room) and checks that room is on the screen, at least PANEL_MIN across, and
 * meets none of the controls (HudLine.tsx HUD_LINE_UNDER: every button, the hotbar's slots, GO, the mode buttons, the
 * minimap, the chips) nor the cross. Then it holds LAUNCH (on a held clock) and checks again mid-barrage. With SHOTS=<dir>, the screen mid-barrage
 * is saved there (swarm-panel-<size>.png).
 *
 * With a finger the panel is held where the Compiler is (owner, 2026-12-17, on his foldable: "here is how the compiler
 * looks and this is fine"), partly behind JUMP and DOWN as the hammer is, so there the check is another: the Compiler
 * is chosen first and the hammer's drawn pixels measured (every other layer hidden), and the panel's middle must be
 * within HELD_NEAR of the hammer's, and at least HELD_ON of its plate on the screen. With SHOTS the Compiler's screen is
 * saved too (swarm-held-compiler-<size>.png, swarm-held-pod-<size>.png), for a side by side. ONLY=<size> runs one size. Nothing reaches a relay: every socket is
 * answered here. Exit 1 on any overlap; with SHOTS, exit 3 when a spawn's targets were too close to show the missiles.
 *
 * Usage: start the dev server (npx vite --port 5385), then node scripts/swarm-panel-layout.mjs [http://localhost:5385/]
 */
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
const URL = (process.argv[2] ?? 'http://localhost:5385/').replace(/\/?$/, '/') + '?swarm=1'
const SHOTS = process.env.SHOTS
const desk = [[1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 1080], [2560, 1440], [1280, 600]].map(([w, h]) => ({ name: `${w}x${h}`, w, h, touch: false }))
const touch = [[390, 844], [412, 915], [844, 390], [932, 430], [884, 925], [925, 884], [768, 1024], [1024, 768]].map(([w, h]) => ({ name: `${w}x${h}`, w, h, touch: true }))
const sizes = [...desk, ...touch].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
// The same list as terrain/HudLine.tsx HUD_LINE_UNDER without the held things (terrain/HeldLaunchPanel.tsx PANEL_AVOID).
const AVOID = 'button, .routeov, .terrain-slot, .walkstick-home, .walklook, .terrain-hint > *, .compass-3d:not(.compass-3d--hidden), .scanorbs > *, .scanorbs__terms, .scanvisor, .hosaka-pulse, .instruments :is(.hyperbar, .hudnotice, .hudplate, .chamfered, .statchip)'
const PANEL_MIN = 96, COVER_RISE = 0.25, GAP = 8, CROSS = 56
// With a finger: the panel's middle this near the held Compiler's, px, and this share of its plate on the screen.
const HELD_NEAR = 120, HELD_ON = 0.6
const fails = []
// With SHOTS: a spawn whose targets were too close to show the missiles (exit 3, so a runner can try another spawn).
let near = false
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }

function measure([avoid, rise, gap, cross]) {
  const p = document.querySelector('.terrain-held--pod')
  if (!p) return null
  const b = p.getBoundingClientRect()
  const side = b.height
  const room = { left: b.left - gap, top: b.top - side * rise - gap, right: b.right + gap, bottom: b.bottom + gap }
  const drawn = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null; const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.05) return null; return r }
  const meets = (a, c) => a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom
  const hits = []
  for (const e of document.querySelectorAll(avoid)) {
    if (e.closest('.terrain-held')) continue
    const r = drawn(e)
    if (r && meets(room, r)) hits.push(`${e.tagName.toLowerCase()}.${String(e.className).split(' ').slice(0, 2).join('.')} "${(e.textContent || '').trim().slice(0, 16)}" ${r.left | 0},${r.top | 0} ${r.width | 0}x${r.height | 0}`)
  }
  const cx = innerWidth / 2, cy = innerHeight / 2
  if (meets(room, { left: cx - cross, top: cy - cross, right: cx + cross, bottom: cy + cross })) hits.push('the cross')
  return { box: [b.left | 0, b.top | 0, b.width | 0, b.height | 0], side, on: room.left >= 0 && room.top >= 0 && room.right <= innerWidth && room.bottom <= innerHeight, hidden: getComputedStyle(p).visibility === 'hidden', hits }
}

const browser = await chromium.launch({ headless: false, args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of sizes) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) }) })
  const page = await ctx.newPage()
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__terrainBlocks && !!window.__swarm, null, { timeout: 240_000 })
  await page.waitForTimeout(4000)
  for (let i = 0; i < 3; i++) { const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b }); if (!got) break; await page.waitForTimeout(400) }
  if (!size.touch) { await page.keyboard.press('KeyM'); await page.waitForTimeout(800) }
  await page.waitForFunction(() => !!window.__terrainBlocks.session() && window.__terrainBlocks.state().active, null, { timeout: 120_000 }).catch(() => {})
  await page.evaluate(() => { const st = window.__terrainBlocks.state(); st.selectSlot(st.inventory.hotbar.findIndex((id) => id === 1002)) })
  await page.waitForTimeout(1500)
  const args = [AVOID, COVER_RISE, GAP, CROSS]
  let hammer = null
  if (size.touch) {
    // The Compiler in hand: its screen, then the hammer alone (every other layer hidden), its drawn pixels' box.
    await page.evaluate(() => { const st = window.__terrainBlocks.state(); st.selectSlot(st.inventory.hotbar.findIndex((id) => id === 1000)) })
    await page.waitForTimeout(2500)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/swarm-held-compiler-${size.name}.png`, timeout: 180_000 })
    await page.addStyleTag({ content: 'html, body, body * { visibility: hidden !important; background: transparent !important; } .terrain-compiler, .terrain-compiler * { visibility: visible !important; }' }).then((h) => h.evaluate((e) => e.setAttribute('id', 'probe-only-hammer')))
    await page.waitForTimeout(300)
    const png = PNG.sync.read(await page.screenshot({ omitBackground: true, timeout: 180_000 }))
    await page.evaluate(() => document.getElementById('probe-only-hammer')?.remove())
    let l = Infinity, t = Infinity, r = -1, b = -1
    for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) if (png.data[(y * png.width + x) * 4 + 3] > 60) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y }
    hammer = r < 0 ? null : { left: l, top: t, right: r + 1, bottom: b + 1 }
    console.log(`${size.name} compiler ${hammer ? `${l},${t} ${r + 1 - l}x${b + 1 - t}` : 'not drawn'}`)
    await page.evaluate(() => { const st = window.__terrainBlocks.state(); st.selectSlot(st.inventory.hotbar.findIndex((id) => id === 1002)) })
    await page.waitForTimeout(2500)
  }
  const idle = await page.evaluate(measure, args)
  if (!idle) { check(false, `${size.name}: no launch panel`); await ctx.close(); continue }
  console.log(`${size.name} idle panel ${idle.box.join(',')}${idle.hits.length ? ` hits ${idle.hits.join(' | ')}` : ''}`)
  check(!idle.hidden, `${size.name}: the panel shown`)
  check(idle.side >= PANEL_MIN, `${size.name}: the panel at least ${PANEL_MIN}px (${idle.side | 0})`)
  if (size.touch) {
    const [x, y, bw, bh] = idle.box
    const onW = Math.max(0, Math.min(x + bw, size.w) - Math.max(x, 0)), onH = Math.max(0, Math.min(y + bh, size.h) - Math.max(y, 0))
    check(onW * onH >= HELD_ON * bw * bh, `${size.name}: at least ${HELD_ON * 100}% of the panel on the screen (${Math.round((100 * onW * onH) / (bw * bh))}%)`)
    const far = hammer ? Math.hypot(x + bw / 2 - (hammer.left + hammer.right) / 2, y + bh / 2 - (hammer.top + hammer.bottom) / 2) : Infinity
    check(far <= HELD_NEAR, `${size.name}: held where the Compiler is (${far | 0}px from its middle)`)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/swarm-held-pod-${size.name}.png`, timeout: 180_000 })
  } else {
    check(idle.on, `${size.name}: the panel whole on the screen`)
    check(idle.hits.length === 0, `${size.name}: clear of every control (${idle.hits.length})`)
  }
  // A barrage: the chunks round you surveyed, a wall to aim at, LAUNCH held, measured again mid-barrage (the hold ring
  // and the chips change).
  await page.evaluate(async () => {
    const s = window.__terrainBlocks.session()
    const st = window.__terrainBlocks.state()
    for (const k of s.world.slots.map((sl) => sl.key).filter(Boolean).slice(0, 27)) { try { await st.survey(k) } catch {} }
  })
  await page.waitForTimeout(1500)
  await page.evaluate(() => window.__terrainBlocks.state().testWall(14))
  await page.waitForTimeout(1500)
  // On a held clock, so a slow (software) renderer still fires on every beat: the spin-up, then 700 ms of barrage in
  // steps under a beat, each beat's timer firing as the clock passes it.
  await page.clock.install()
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000)
  const frame = async () => { await page.clock.runFor(17); await page.waitForTimeout(800) }
  await frame()
  await page.evaluate(() => window.__swarm.holdLaunch())
  await page.clock.fastForward(1400); await frame()
  await page.clock.fastForward(1600); await frame()
  for (let left = 700; left > 0; left -= 25) await page.clock.fastForward(25)
  await frame()
  const firing = await page.evaluate(measure, args)
  console.log(`${size.name} firing panel ${firing.box.join(',')}${firing.hits.length ? ` hits ${firing.hits.join(' | ')}` : ''}`)
  if (!size.touch) check(firing.on && firing.hits.length === 0, `${size.name}: clear mid-barrage too (${firing.hits.length})`)
  else check(firing.box.join() === idle.box.join(), `${size.name}: held still mid-barrage`)
  // How far the missiles fly (launcher to target): a wall a few cells off hides them (a dart shows from its second cell).
  const reach = await page.evaluate(() => { const { paths, flights } = window.__swarm.swarmPool; let far = 0; flights.forEach((f, i) => { if (!f.live) return; const o = i * 20; far = Math.max(far, Math.hypot(paths[o + 12] - paths[o], paths[o + 13] - paths[o + 1], paths[o + 14] - paths[o + 2])) }); return far })
  console.log(`${size.name} reach ${reach.toFixed(1)} cells`)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/swarm-panel-${size.name}.png`, timeout: 180_000 })
  if (SHOTS && reach < 8) near = true
  await page.evaluate(() => window.__swarm.releaseLaunch())
  await ctx.close()
}
await browser.close()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok')
process.exit(fails.length ? 1 : near ? 3 : 0)
