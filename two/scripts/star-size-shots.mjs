/**
 * star-size-shots.mjs: Starred Places in the scene at a size in the world
 * (owner, 2026-12-10: "stars should not be the same size regardless of
 * distance ... this star is about 25nm away and it shouldnt even be visible
 * at this distance").
 *
 * Opens the app in LOCAL (nothing is synced), enters WALK at 2^0 and stars
 * three places straight ahead of the walker, about 1 nm, 5 nm and 25 nm off
 * (a gibson is 2^-33 m, so 1 nm is about 8.6 gibsons), each named by its
 * distance. Shoots WALK, then VIEW with the orbit pulled all the way back,
 * then VIEW zoomed out to 2^4 and 2^6, where the cursor is larger and the
 * same places stand fewer cells off. Prints, for each star, how far it is
 * from the camera in render cells and whether its tap target is live.
 *
 * Nothing reaches a relay: every socket is answered here and every other host
 * is blocked; no EVENT is ever sent.
 *
 * Usage: start the dev server (npx vite --port 5301), then
 *   node scripts/star-size-shots.mjs [http://localhost:5301/] [out dir] [tag]
 * Env: SIZES=390x844,1024x768 to shoot only those.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const URL = process.argv[2] ?? 'http://localhost:5301/'
const OUT = process.argv[3] ?? 'star-size-shots'
const TAG = process.argv[4] ?? 'shot'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '1024x768', w: 1024, h: 768, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]
/** Gibsons in a nanometre: 2^33 gibsons a metre. */
const NM = 2 ** 33 / 1e9
const STARS = [
  { name: '1 nm', d: 1 * NM, side: 0, up: 0.3 },
  { name: '5 nm', d: 5 * NM, side: -0.18, up: 0.06 },
  { name: '25 nm', d: 25 * NM, side: 0.12, up: 0.03 },
]

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES.filter((z) => !process.env.SIZES || process.env.SIZES.split(',').includes(z.name))) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log(`${size.name} navigated ${f.url()}`) })
  page.on('crash', () => console.log(`${size.name} page crashed`))
  await page.addInitScript(() => { try { localStorage.setItem('onosendai:live', '0') } catch {} })
  await page.goto(URL)
  await page.waitForFunction(() => !!window.__camera && !!window.__store, null, { timeout: 120000 }).catch(() => {})
  await page.waitForTimeout(4000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => {
    const tut = await import('/src/store/useTutorial.ts')
    if (tut.tutorialRunFor()) tut.useTutorial.setState({ active: false })
    ;(await import('/src/store/padMode.ts')).enterWalk({ noFall: true })
  })
  await page.waitForTimeout(5000)

  // Three places straight ahead of the eye, each its distance off, a little apart across the view.
  const seeded = await page.evaluate(async (stars) => {
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const { useStarred } = await import('/src/store/useStarred.ts')
    const s = useCyberspace.getState()
    const axes = s.axes()
    const cam = window.__camera
    cam.updateMatrixWorld()
    const e = cam.matrixWorld.elements
    const f = [-e[8], 0, -e[10]]
    const fl = Math.hypot(f[0], f[2]) || 1
    f[0] /= fl; f[2] /= fl
    const right = [-f[2], 0, f[0]]
    const eye = [e[12], e[13], e[14]]
    const origin = s.anchor
    const places = stars.map((st, i) => {
      const r = [0, 1, 2].map((k) => eye[k] + f[k] * st.d + right[k] * st.side * st.d + (k === 1 ? st.up * st.d : 0))
      const p = { ...origin }
      ;[axes.right, axes.up, axes.out].forEach((a, k) => { p[a.axis] = origin[a.axis] + BigInt(Math.round(a.dir * r[k])) })
      const input = `${p.x}, ${p.y}, ${p.z}`
      return { input, label: st.name, nickname: st.name, plane: s.anchorPlane, at: Date.now() - i }
    })
    useStarred.setState({ places })
    return { scaleExp: s.scaleExp, walking: s.walking, places: places.map((p) => p.input) }
  }, STARS)
  console.log(`${size.name}: ${JSON.stringify(seeded)}`)
  await page.waitForTimeout(2500)

  const report = async (label) => page.evaluate((label) => {
    const cam = window.__camera
    const out = []
    window.__scene.traverse((o) => { if (o.userData?.starMark) out.push(o) })
    return { label, scaleExp: window.__store?.getState().scaleExp, stars: out.map((o) => { const p = o.getWorldPosition(o.position.clone()); return { depth: Math.round(cam.position.distanceTo(p) * 10) / 10, shown: o.visible, share: o.userData.starShare ?? null } }) }
  }, label)
  const shoot = async (name) => {
    await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1000 }).catch(() => {})
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${OUT}/${TAG}-${name}-${size.name}.png`, timeout: 120000 })
    console.log(JSON.stringify(await report(name)))
  }
  await shoot('walk')

  // VIEW, the orbit pulled all the way back.
  await page.evaluate(async () => { (await import('/src/store/padMode.ts')).switchMode('view') })
  await page.waitForTimeout(2500)
  await page.mouse.move(size.w / 2, size.h / 2)
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(120) }
  await page.waitForTimeout(2000)
  await shoot('view-far')
  for (const exp of [4, 6]) {
    await page.evaluate(async (exp) => { const { useCyberspace } = await import('/src/store/useCyberspace.ts'); useCyberspace.setState({ scaleExp: exp }) }, exp)
    await page.waitForTimeout(2500)
    await shoot(`view-2e${exp}`)
  }
  await ctx.close()
}
await browser.close()
