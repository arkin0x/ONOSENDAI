/**
 * chain-trail-setting-shots.mjs: Settings > Protocol visualization > Chain
 * trail and the switch under it, Show only last 1,000 movements (owner,
 * 2026-12-14; store/trailSwitch.ts).
 *
 * For each size: the Settings rows in their three states (the default: trail
 * off, last 1,000 on; both off; the whole trail on, the row under it gone),
 * then the scene drawn on a made-up trail of 3,000 movements ahead of the
 * eye, the last 1,000 of them a tight spiral in the middle, with the last 1,000, with the whole trail and
 * with none, seen from WALK's first person. The trail is laid into the store as positions only: nothing is
 * proved, signed or sent. Every socket is answered here and every other host
 * is blocked. Reports what each state draws (the trail's drawn vertices).
 *
 * Usage: start the dev server (npx vite --port 5347), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/chain-trail-setting-shots.mjs [http://localhost:5347/] [out dir]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5347/'
const OUT = process.argv[3] ?? 'chain-trail-setting-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name}: page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => {
    const tut = await import('/src/store/useTutorial.ts')
    tut.useTutorial.setState({ active: false, done: true })
  })
  await page.waitForTimeout(2000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})

  const mode = (m) => page.evaluate(async (m) => {
    const t = await import('/src/store/trailSwitch.ts')
    t.chainTrail.set(m === 'full')
    t.chainTrailRecent.set(m === 'recent')
    return t.trailMode()
  }, m)
  const drawn = () => page.evaluate(() => {
    let vertices = 0, lines = 0
    window.__scene?.traverse((o) => { if (o.isLineSegments && o.geometry?.drawRange && o.material?.color && o.geometry.attributes.lineDistance === undefined) { const c = Math.min(o.geometry.drawRange.count, o.geometry.attributes.position?.count ?? 0); if (c > 0 && o.parent && o.parent.type === 'Group' && o.material.vertexColors) { vertices += c; lines++ } } })
    return { vertices, lines }
  })

  // Settings, the three states.
  await page.evaluate(async () => { (await import('/src/hud/settingsLink.ts')).openSettingAt('view-chain-trail') })
  await page.waitForTimeout(2000)
  const rows = () => page.evaluate(() => ['view-chain-trail', 'view-chain-trail-recent'].map((id) => document.getElementById(id)?.getAttribute('aria-checked') ?? 'absent'))
  for (const [name, m, want] of [['default', 'recent', ['false', 'true']], ['both-off', 'off', ['false', 'false']], ['full-on', 'full', ['true', 'absent']]]) {
    await mode(m)
    await page.waitForTimeout(600)
    await page.evaluate(() => { document.activeElement?.blur?.(); document.getElementById('view-chain-trail')?.scrollIntoView({ block: 'start' }) })
    await page.waitForTimeout(600)
    const group = page.locator('#view-group-protocol').locator('xpath=..')
    await group.screenshot({ path: `${OUT}/settings-${name}-group-${size.name}.png`, timeout: 120000 })
    await page.screenshot({ path: `${OUT}/settings-${name}-${size.name}.png`, timeout: 120000 })
    const got = await rows()
    const ok = got[0] === want[0] && got[1] === want[1]
    if (!ok) bad++
    console.log(`${size.name} settings ${name}: ${JSON.stringify(got)} ${ok ? 'ok' : `WANTED ${JSON.stringify(want)}`}`)
  }

  // The scene: a made-up trail of 3,000 movements laid out ahead of WALK's first-person eye, square spirals across the
  // view: the first 2,000 wide, the last 1,000 tight round the middle, the head the last position as always (its
  // segment runs back to the eye). Drawn in the plane on show, so it is the trail's own red.
  await mode('full')
  const lay = (sign) => page.evaluate(async (sign) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const st = cs.getState()
    const here = st.position
    const out = []
    let x = 0n, y = 0n
    const spiral = (moves, step) => {
      let leg = 1, dir = 0, done = 0
      while (done < moves) {
        for (let k = 0; k < leg && done < moves; k++, done++) {
          if (dir === 0) x += step; else if (dir === 1) y += step; else if (dir === 2) x -= step; else y -= step
          out.push([x, y])
        }
        dir = (dir + 1) % 4
        if (dir % 2 === 0) leg++
      }
    }
    spiral(2000, 2n)
    x = 0n; y = 0n
    spiral(1000, 1n)
    const ahead = BigInt(sign) * 60n
    const history = [...out.map(([a, b]) => ({ x: here.x + a, y: here.y + b, z: here.z + ahead })), { ...here }]
    cs.setState({ positionHistory: history, anchorPlane: 0, plane: 0, headPlane: 0 })
  }, sign)
  const inFront = () => page.evaluate(() => {
    let line = null
    window.__scene?.traverse((o) => { if (o.isLineSegments && o.material?.vertexColors && o.geometry.drawRange.count > 100) line = o })
    if (!line || !window.__camera) return null
    const p = line.geometry.attributes.position.array
    const v = new line.position.constructor(p[0], p[1], p[2]).applyMatrix4(line.matrixWorld)
    const d = new line.position.constructor(); window.__camera.getWorldDirection(d)
    return v.sub(window.__camera.position).dot(d) > 0
  })
  await page.evaluate(() => document.querySelector('.hamburger-menu[aria-label="Hide panels"]')?.click())
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await lay(1)
  await page.waitForTimeout(2500)
  if ((await inFront()) === false) { await lay(-1); await page.waitForTimeout(2500) }
  console.log(`${size.name} trail in front of the eye: ${await inFront()}`)
  for (const [name, m] of [['recent', 'recent'], ['full', 'full'], ['none', 'off']]) {
    await mode(m)
    await page.waitForTimeout(2500)
    const file = `${OUT}/scene-trail-${name}-${size.name}.png`
    await page.screenshot({ path: file, timeout: 120000 })
    const got = await drawn()
    const want = m === 'recent' ? 2000 : m === 'full' ? 6000 : 0
    const ok = got.vertices === want
    if (!ok) bad++
    console.log(`${size.name} scene ${name}: ${JSON.stringify(got)} ${ok ? 'ok' : `WANTED ${want} vertices`} -> ${file}`)
  }
  await mode('recent')
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
