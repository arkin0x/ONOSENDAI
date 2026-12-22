/**
 * plane-letter-layout.mjs: the plane is a letter inside the compass in every mode (owner, 2026-12-05: "agree, yes" to
 * the I-SPACE plate under the compass going in VIEW too, after "that probably shouldn't happen" of it showing under the
 * small compass).
 *
 * In the whole app at 412x915, 360x800 and 390x844 upright and 844x390 and 740x360 on its side with a finger, and
 * 1280x800 with a mouse, in MAIN, in VIEW, in VIEW after a pan (RECENTER up) and in VIEW with the view menu open:
 *   - no plane plate under the compass (.planechip outside the view menu), ever;
 *   - the plane letter, D or I, inside the compass's box;
 *   - RECENTER and the view menu start 6px under the compass, in the box the plate held (RECENTER on the compass's
 *     edges, on a phone on its side too), and neither meets the compass or any control on screen;
 *   - the view menu carries the plane, first, in VIEW too.
 * Nothing reaches a relay: every socket is answered here, and no EVENT goes out. With SHOTS=<dir>, a screenshot of the
 * top right corner in each state is saved there (TAG=<word> names them, default "after"). With NOCHECK=1 only the shots.
 *
 * Usage: start the dev server (npx vite --port 5437), then
 *   node scripts/plane-letter-layout.mjs [http://localhost:5437/]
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

function measure() {
  const box = (e) => {
    if (!e) return null
    const cs = getComputedStyle(e)
    if (cs.display === 'none' || cs.visibility === 'hidden') return null
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null
  }
  const plates = [...document.querySelectorAll('.planechip')].filter((e) => !e.closest('.viewmenu')).map(box).filter(Boolean)
  const menu = document.querySelector('.viewmenu')
  // Every control on screen outside the column under the compass, to meet nothing.
  const controls = [...document.querySelectorAll('button, .touchpad, .walkside > *, .terrain-tools > *, .terrain-hotbar, .instruments .hudplate')]
    .filter((e) => !e.closest('.viewmenu, .recentre, .compassdock'))
    .map((e) => ({ cls: String(e.className).split(' ')[0] || e.tagName, box: box(e) }))
    .filter((c) => c.box)
  return {
    compass: box(document.querySelector('.compass-3d')),
    letter: box(document.querySelector('.planeletter')),
    letterText: document.querySelector('.planeletter')?.textContent ?? null,
    plates,
    recentre: box(document.querySelector('.recentre')),
    menu: box(menu),
    menuPlane: menu ? !!menu.querySelector('.viewmenu__plane') : null,
    menuFirst: menu ? String(menu.firstElementChild?.className ?? '') : null,
    controls,
    landscape: innerHeight <= 520,
  }
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const fail = (m) => { bad++; console.log(`FAIL ${m}`) }
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol
const f = (b) => (b ? `${b.l.toFixed(0)},${b.t.toFixed(0)} ${(b.r - b.l).toFixed(0)}x${(b.b - b.t).toFixed(0)}` : 'none')
const meet = (a, b) => a && b && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5
const inside = (a, b) => a && b && a.l >= b.l - 0.5 && a.r <= b.r + 0.5 && a.t >= b.t - 0.5 && a.b <= b.b + 0.5
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch
    ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
    : { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 2 })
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
  const shoot = async (what) => {
    if (!SHOTS) return
    const x = Math.max(0, size.w - 300)
    await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}-${what}.png`, clip: { x, y: 0, width: size.w - x, height: Math.min(size.h, 420) }, timeout: 180000 })
  }
  const check = (label, r, want) => {
    console.log(`${label}: compass ${f(r.compass)} letter ${r.letterText ?? '-'} ${f(r.letter)} plates ${r.plates.length} recentre ${f(r.recentre)} menu ${f(r.menu)}${r.menu ? ` (plane ${r.menuPlane}, first ${r.menuFirst})` : ''}`)
    if (!CHECK) return
    if (r.plates.length) fail(`${label}: a plane plate under the compass ${r.plates.map(f).join(', ')}`)
    if (!r.letter) fail(`${label}: no plane letter`)
    else if (!inside(r.letter, r.compass)) fail(`${label}: the letter ${f(r.letter)} outside the compass ${f(r.compass)}`)
    if (want.recentre) {
      if (!r.recentre) fail(`${label}: no RECENTER after a pan`)
      else {
        if (meet(r.recentre, r.compass)) fail(`${label}: RECENTER meets the compass`)
        if (!near(r.recentre.t, r.compass.b + 6) || !near(r.recentre.r, r.compass.r) || !near(r.recentre.l, r.compass.l)) fail(`${label}: RECENTER ${f(r.recentre)} not right under the compass ${f(r.compass)}`)
        for (const c of r.controls) if (meet(r.recentre, c.box)) fail(`${label}: RECENTER meets ${c.cls} ${f(c.box)}`)
      }
    }
    if (want.menu) {
      if (!r.menu) fail(`${label}: the view menu did not open`)
      else {
        if (!near(r.menu.t, r.compass.b + 6)) fail(`${label}: the view menu's top ${r.menu.t.toFixed(1)}, not 6px under the compass ${r.compass.b.toFixed(1)}`)
        if (meet(r.menu, r.compass)) fail(`${label}: the view menu meets the compass`)
        if (!r.menuPlane || !/viewmenu__plane/.test(r.menuFirst)) fail(`${label}: the view menu does not carry the plane first`)
      }
    }
  }
  const pan = async () => {
    if (size.touch) {
      await page.evaluate(async () => {
        const { panGesture } = await import('/src/scene/ViewFly.ts')
        panGesture.down(91, 100, 300, 0); panGesture.down(92, 260, 300, 600)
        for (let i = 1; i <= 10; i++) { panGesture.move(91, 100 + i * 8, 300); panGesture.move(92, 260 + i * 8, 300) }
        await new Promise((res) => setTimeout(res, 300))
        panGesture.up(91); panGesture.up(92)
      })
    } else {
      await page.mouse.move(size.w / 2, size.h / 2)
      await page.mouse.down({ button: 'right' })
      for (let i = 1; i <= 10; i++) await page.mouse.move(size.w / 2 + i * 12, size.h / 2)
      await page.mouse.up({ button: 'right' })
    }
    await page.waitForTimeout(800)
  }
  const menu = async () => {
    const c = await page.evaluate(() => { const r = document.querySelector('.compass-3d').getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 } })
    if (size.touch) await page.touchscreen.tap(c.x, c.y); else await page.mouse.click(c.x, c.y)
    await page.waitForTimeout(800)
  }

  check(`${size.name} MAIN`, await page.evaluate(`(${measure.toString()})()`), {})
  await shoot('main')
  await menu()
  check(`${size.name} MAIN menu`, await page.evaluate(`(${measure.toString()})()`), { menu: true })
  await shoot('main-menu')
  await menu() // the compass's tap again closes it
  await page.evaluate(async () => { const v = await import('/src/store/viewToggle.ts'); v.pressView() })
  await page.waitForTimeout(4000)
  check(`${size.name} VIEW`, await page.evaluate(`(${measure.toString()})()`), {})
  await shoot('view')
  await pan()
  check(`${size.name} VIEW panned`, await page.evaluate(`(${measure.toString()})()`), { recentre: true })
  await shoot('view-panned')
  await menu()
  check(`${size.name} VIEW menu`, await page.evaluate(`(${measure.toString()})()`), { menu: true })
  await shoot('view-menu')
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} failure(s)` : 'all good')
process.exit(bad ? 1 : 0)
