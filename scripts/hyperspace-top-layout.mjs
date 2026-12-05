/**
 * hyperspace-top-layout.mjs: the HYPERSPACE chip and its overlay at the top of the screen while open (owner,
 * 2026-12-05: "When I open hyperspace from the overlay from the 3D compass, I feel like this could be moved up closer
 * to the top of the screen. There's a lot of wasted space. If the hyperspace overlay covers the 3D compass while it's
 * open, that's fine. We should still see the hyperspace button at the very top and the overlay just below it.").
 *
 * In the whole app, in MAIN and in VIEW, at 412x915, 360x800 and 390x844 upright and 844x390 and 740x360 on its side
 * with a finger, and 1280x800 with a mouse: the line made ready here (no block is fetched), the scrubber opened as the
 * view menu's HYPERSPACE opens it, then closed. Open:
 *   - the chip's top is the status row's top (the first chip's place while the chips show);
 *   - the overlay starts right under the chip and fits on screen or scrolls inside;
 *   - the compass is at its small size (VIEW's) and the overlay ends short of it; closed, the compass is back to its size;
 *   - in MAIN the plane is the letter inside the compass, never a plate of its own;
 *   - the overlay stays clear of the reticle (the screen's middle) upright, and on its side stops short of it;
 * Closed again, every chip in the stack is back in the box it had before it opened. And with the compass's ease slowed
 * so a sample lands mid-way, the X, Y and Z labels stay inside the compass's box as it eases small and back.
 * Nothing reaches a relay: every socket is answered here, and no EVENT goes out. With SHOTS=<dir>, a screenshot of the
 * whole screen in each state is saved there (TAG=<word> names them, default "after"). With NOCHECK=1 only the shots.
 *
 * Usage: start the dev server (npx vite --port 5437), then
 *   node scripts/hyperspace-top-layout.mjs [http://localhost:5437/]
 * Exit 1 on any failure.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5437/'
const SHOTS = process.env.SHOTS
const TAG = process.env.TAG ?? 'after'
const ONLY = process.env.ONLY
const CHECK = process.env.NOCHECK !== '1'
const SIZES = [
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '360x800', w: 360, h: 800, touch: true },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '844x390', w: 844, h: 390, touch: true },
  { name: '740x360', w: 740, h: 360, touch: true },
  { name: '1280x800', w: 1280, h: 800, touch: false },
].filter((s) => !ONLY || ONLY.split(',').includes(s.name))

/** The stack's boxes, the chip's, the overlay's and the compass's, read in the page. */
function measure() {
  const box = (e) => {
    if (!e) return null
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null
  }
  const stack = document.querySelector('.instruments')
  const kids = stack ? [...stack.querySelectorAll('.instruments__group > *, .instruments > .chipfold')].filter((e) => !e.matches('.linescrub')) : []
  const body = document.querySelector('.linescrub .explorer__body')
  return {
    stack: box(stack),
    row: box(document.querySelector('.instruments .statusrow')),
    kids: kids.map((e) => ({ cls: String(e.className).split(' ')[0], box: box(e) })),
    chip: box(document.querySelector('.linescrub__chip')),
    body: box(body),
    scrolls: body ? body.scrollHeight > body.clientHeight + 1 && getComputedStyle(body).overflowY === 'auto' : false,
    compass: box(document.querySelector('.compass-3d')),
    plate: box(document.querySelector('.planechip')),
    letter: box(document.querySelector('.planeletter')),
    small: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--compass-size')),
    mode: document.querySelector('.terrainview') ? 'MAIN' : 'VIEW',
    vw: innerWidth,
    vh: innerHeight,
  }
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const fail = (m) => { bad++; console.log(`FAIL ${m}`) }
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol
const f = (b) => (b ? `${b.l.toFixed(0)},${b.t.toFixed(0)} ${(b.r - b.l).toFixed(0)}x${(b.b - b.t).toFixed(0)}` : 'none')
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch
    ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
    : { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 2 })
  // Block the network: only this machine's dev server answers; every relay socket is answered here, EVENTs never leave.
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForSelector('.compass-3d', { timeout: 90000 }).catch(() => {})
  await page.waitForTimeout(5000)
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); if (pm.currentPadMode() !== 'terrain') pm.enterTerrainMode() })
  await page.waitForTimeout(3000)
  // The line made ready here, as a finished sync leaves it (no block fetched), past its few seconds of HYPERSPACE READY.
  await page.evaluate(async () => {
    const h = await import('/src/store/useHyperspace.ts')
    h.useHyperspace.setState((s) => ({ sync: { ...s.sync, status: 'ready', loaded: 978896, total: 978896 }, tipHeight: 978895 }))
  })
  await page.waitForTimeout(7000)
  const shoot = async (what) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}-${what}.png`, timeout: 180000 }) }
  // The line held ready before each press: with the network blocked its own sync fails and would turn it to RETRYING.
  const toggle = async () => {
    await page.evaluate(async () => {
      const h = await import('/src/store/useHyperspace.ts')
      h.useHyperspace.setState((s) => ({ sync: { ...s.sync, status: 'ready', loaded: 978896, total: 978896, error: null }, tipHeight: 978895 }))
      const l = await import('/src/hud/LineScrubber.tsx'); l.toggleScrubber()
    })
    // Past the compass's ease (240ms) and R3F's measure after it, on a slow software-drawn page.
    await page.waitForTimeout(2500)
  }

  // MAIN's compass easing small and back as the CHAIN chip's panel opens and closes, the ease slowed to 3s so a sample
  // lands in the middle of it: the X, Y and Z labels stay on the drawing, inside the compass's box, all the way.
  {
    const ease = await page.addStyleTag({ content: ':root { --compass-ease: --compass-size 3s linear !important; }' })
    const labels = () => page.evaluate(() => {
      const c = document.querySelector('.compass-3d')?.getBoundingClientRect()
      const ls = [...document.querySelectorAll('.compass-3d .compass-label')].map((e) => { const r = e.getBoundingClientRect(); return { axis: e.textContent, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 } })
      return { c: c ? { l: c.left, t: c.top, r: c.right, b: c.bottom } : null, ls }
    })
    // Each label's place as a share of the compass's box: the same at any size while the view holds still.
    const share = (m, l) => ({ x: (l.x - m.c.l) / (m.c.r - m.c.l), y: (l.y - m.c.t) / (m.c.b - m.c.t) })
    const settled = await labels()
    const check = (what, m) => {
      if (!m.c) { fail(`${size.name} ${what}: no compass`); return }
      if (!m.ls.length) fail(`${size.name} ${what}: no axis labels`)
      for (const l of m.ls) {
        if (l.x < m.c.l - 1 || l.x > m.c.r + 1 || l.y < m.c.t - 1 || l.y > m.c.b + 1) fail(`${size.name} ${what}: label ${l.axis} at ${l.x.toFixed(0)},${l.y.toFixed(0)} outside the compass ${f(m.c)}`)
        // On the drawing: where it sits on the settled compass, scaled to the box as it is now.
        const was = settled.ls.find((k) => k.axis === l.axis)
        if (!was || !settled.c) continue
        const a = share(m, l), b = share(settled, was)
        if (Math.abs(a.x - b.x) > 0.05 || Math.abs(a.y - b.y) > 0.05) fail(`${size.name} ${what}: label ${l.axis} at ${a.x.toFixed(2)},${a.y.toFixed(2)} of the box, ${b.x.toFixed(2)},${b.y.toFixed(2)} settled`)
      }
      console.log(`${size.name} ${what}: compass ${f(m.c)}, labels ${m.ls.map((l) => `${l.axis}@${l.x.toFixed(0)},${l.y.toFixed(0)}`).join(' ')}`)
    }
    const chain = (open) => page.evaluate(async (open) => { const u = await import('/src/store/useChainUi.ts'); u.useChainUi.setState({ explorerOpen: open }) }, open)
    await chain(true); await page.waitForTimeout(1500); if (CHECK) check('mid-ease small', await labels())
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}-compass-mid-small.png`, clip: { x: Math.max(0, size.w - 220), y: 0, width: Math.min(220, size.w), height: 200 } })
    await page.waitForTimeout(3500)
    await chain(false); await page.waitForTimeout(1500); if (CHECK) check('mid-ease full', await labels())
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}-compass-mid-full.png`, clip: { x: Math.max(0, size.w - 220), y: 0, width: Math.min(220, size.w), height: 200 } })
    await page.waitForTimeout(3500)
    await ease.evaluate((e) => e.remove())
  }

  for (const mode of ['MAIN', 'VIEW']) {
    if (mode === 'VIEW') {
      await page.evaluate(async () => { const v = await import('/src/store/viewToggle.ts'); v.pressView() })
      await page.waitForTimeout(5000)
    }
    const label = `${size.name} ${mode}`
    const closed = await page.evaluate(`(${measure.toString()})()`)
    await shoot(`${mode.toLowerCase()}-closed`)
    await toggle()
    const open = await page.evaluate(`(${measure.toString()})()`)
    await shoot(`${mode.toLowerCase()}-open`)
    await toggle()
    const again = await page.evaluate(`(${measure.toString()})()`)
    console.log(`${label} (${open.mode}): row ${f(closed.row)}; open chip ${f(open.chip)} overlay ${f(open.body)}${open.scrolls ? ' (scrolls)' : ''}; compass ${f(open.compass)}`)
    if (!CHECK) continue
    if (!open.chip || !open.body) { fail(`${label}: the scrubber did not open`); continue }
    const top = closed.row ?? closed.stack
    if (top && !near(open.chip.t, top.t, 0.5)) fail(`${label}: chip top ${open.chip.t.toFixed(1)}, the row's ${top.t.toFixed(1)}`)
    if (!near(open.body.t, open.chip.b + 6, 1)) fail(`${label}: overlay top ${open.body.t.toFixed(1)}, not right under the chip (${open.chip.b.toFixed(1)})`)
    if (open.body.r > open.vw + 0.5 || open.body.l < -0.5) fail(`${label}: overlay ${f(open.body)} off the screen's sides`)
    if (open.body.b > open.vh + 0.5) fail(`${label}: overlay foot ${open.body.b.toFixed(1)} below the screen (${open.vh})`)
    const mx = open.vw / 2, my = open.vh / 2
    const overReticle = open.body.l < mx + 12 && open.body.r > mx - 12 && open.body.t < my + 12 && open.body.b > my - 12
    if (overReticle) fail(`${label}: overlay ${f(open.body)} over the reticle at ${mx},${my}`)
    if (again.chip) fail(`${label}: the chip stayed after closing (no destination set)`)
    // Any chip open: the compass at its small size (VIEW's), the overlay short of it; closed, back to its size.
    const wd = (b) => (b ? b.r - b.l : 0)
    if (!near(wd(open.compass), open.small, 0.5)) fail(`${label}: compass ${wd(open.compass).toFixed(1)} open, not the small ${open.small}`)
    if (open.compass && open.body.r > open.compass.l - 4) fail(`${label}: overlay right ${open.body.r.toFixed(1)} reaches the compass (${open.compass.l.toFixed(1)})`)
    if (!near(wd(again.compass), wd(closed.compass), 0.5)) fail(`${label}: compass ${wd(again.compass).toFixed(1)} after closing, ${wd(closed.compass).toFixed(1)} before`)
    // In MAIN the plane is the letter inside the compass, open or closed, never a plate.
    if (open.mode === 'MAIN') for (const [k, s] of [['closed', closed], ['open', open], ['again', again]]) {
      if (s.plate) fail(`${label} ${k}: a plane plate ${f(s.plate)} under the compass`)
      if (s.letter && s.compass && !(s.letter.l >= s.compass.l && s.letter.r <= s.compass.r && s.letter.t >= s.compass.t && s.letter.b <= s.compass.b)) fail(`${label} ${k}: the plane letter ${f(s.letter)} outside the compass ${f(s.compass)}`)
    }
    // The live page's own notices may come or go meanwhile (the line's sync failing with the network blocked): the
    // boxes are compared only when the same chips are drawn before and after.
    const same = closed.kids.map((k) => k.cls).join() === again.kids.map((k) => k.cls).join()
    if (!same) console.log(`${label}: the stack's chips changed meanwhile (${closed.kids.map((k) => k.cls).join(' ')} -> ${again.kids.map((k) => k.cls).join(' ')}), boxes not compared`)
    else for (let i = 0; i < closed.kids.length; i++) {
      const a = closed.kids[i], b = again.kids[i]
      if (a.box && (!b.box || !near(a.box.t, b.box.t, 0.5) || !near(a.box.l, b.box.l, 0.5))) fail(`${label}: ${a.cls} moved ${f(a.box)} -> ${f(b.box)}`)
    }
  }
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} failure(s)` : 'all good')
process.exit(bad ? 1 : 0)
