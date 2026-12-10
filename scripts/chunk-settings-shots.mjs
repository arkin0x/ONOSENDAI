/**
 * chunk-settings-shots.mjs: Settings > Interface > Chunk outlines and Chunk
 * walls up close (owner, item #49, 2026-12-10: "we need a setting to turn off
 * the chunk outlines and another setting for chunk walls when you get near
 * them").
 *
 * Opens TERRAIN, lays a 5 by 5 field of chunks round you (as
 * terrain-fade-shots.mjs does), stands you one block from the edge of the
 * chunk you are in, and shoots the scene with both switches on, outlines off,
 * and walls off; then the Settings group with the two switches. Reports
 * whether the reach boxes and the wall are drawn in each. Nothing reaches a
 * relay: every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5311), then
 *   node scripts/chunk-settings-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? 'chunk-settings-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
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
    const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode()
  })
  await page.waitForTimeout(4000)
  // The first-visit hint and the tutorial's nudge put off, so the scene and the HUD are what shows.
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); t.useTerrain.setState({ hint: t.HINT_DONE }) })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})

  const laid = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (!s) return null
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const c = [Math.floor(hx / 32), Math.floor(hy / 32), Math.floor(hz / 32)]
    const top = hy - 1
    const squares = [4, 3, 5, 6, 8, 2]
    for (let cy = c[1] - 1; cy <= c[1]; cy++) for (let cz = c[2] - 2; cz <= c[2] + 2; cz++) for (let cx = c[0] - 2; cx <= c[0] + 2; cx++) {
      const slot = s.world.slotAt(cx, cy, cz, true)
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const X = 32 * cx + x, Y = 32 * cy + y, Z = 32 * cz + z
        let id = 0
        if (Y < top) id = 1
        else if (Y === top) id = squares[(((Math.floor((X - hx) / 8) % 6) + 6) % 6 + ((Math.floor((Z - hz) / 8) % 6) + 6) % 6) % 6]
        b[x | (z << 5) | (y << 10)] = id
      }
      s.world.setBlocks(slot.key, b.slice(), b)
      s.surveyedKeys.add(slot.key)
    }
    s.version++
    return { hx, hy, hz, c }
  })
  if (!laid) { console.log(`${size.name}: no field`); bad++; await ctx.close(); continue }
  await page.waitForTimeout(8000)

  // Two blocks inside the chunk's high z face: the face WALK's first-person view looks toward.
  const stood = await page.evaluate(async ({ hz, c }) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const st = cs.getState()
    const p = st.walking ? st.cursor : st.position
    const dz = BigInt(32 * c[2] + 30 - hz)
    const at = { x: p.x, y: p.y, z: p.z + dz }
    cs.setState({ cursor: at, position: at })
    return { walking: st.walking, dz: Number(dz) }
  }, laid)
  console.log(`${size.name}: laid round ${laid.hx},${laid.hy},${laid.hz}; stood ${JSON.stringify(stood)}`)
  await page.waitForTimeout(10000)
  // The menu shut (a computer opens it at the start), so the scene is what shows.
  await page.evaluate(() => document.querySelector('.hamburger-menu[aria-label="Hide panels"]')?.click())
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1000 }).catch(() => {})

  const drawn = () => page.evaluate(() => {
    let reach = null, wall = null
    window.__scene?.traverse((o) => {
      if (o.name === 'terrain-chunk-outlines') reach = o.visible && (o.children[0]?.visible ?? false)
      if (o.name === 'terrain-chunk-wall') wall = o.visible
    })
    return { reach, wall }
  })
  const set = (which, on) => page.evaluate(async ([which, on]) => {
    const h = await import('/src/store/hudSwitches.ts')
    ;(which === 'outlines' ? h.chunkOutlines : h.chunkWalls).set(on)
  }, [which, on])

  const shoot = async (name, want) => {
    await page.waitForTimeout(1500)
    const file = `${OUT}/${name}-${size.name}.png`
    await page.screenshot({ path: file, timeout: 120000 })
    const got = await drawn()
    const ok = got.reach === want.reach && got.wall === want.wall
    if (!ok) bad++
    console.log(`${size.name} ${name}: ${JSON.stringify(got)} ${ok ? 'ok' : `WANTED ${JSON.stringify(want)}`} -> ${file}`)
  }
  await shoot('scene-both-on', { reach: true, wall: true })
  await set('outlines', false)
  await shoot('scene-outlines-off', { reach: false, wall: true })
  await set('outlines', true)
  await set('walls', false)
  await shoot('scene-walls-off', { reach: true, wall: false })
  await set('walls', true)

  // Settings, scrolled to the two switches.
  await page.evaluate(async () => { (await import('/src/hud/settingsLink.ts')).openSettingAt('view-chunk-walls') })
  await page.waitForTimeout(2000)
  await page.evaluate(() => { document.activeElement?.blur?.(); document.getElementById('view-chunk-walls')?.scrollIntoView({ block: 'center' }) })
  await page.waitForTimeout(800)
  await page.locator('#view-group-interface').locator('xpath=..').screenshot({ path: `${OUT}/settings-group-${size.name}.png`, timeout: 120000 })
  await page.screenshot({ path: `${OUT}/settings-${size.name}.png`, timeout: 120000 })
  const rows = await page.evaluate(() => ['view-chunk-outlines', 'view-chunk-walls'].map((id) => document.getElementById(id)?.getAttribute('aria-checked')))
  console.log(`${size.name} settings: ${JSON.stringify(rows)} -> ${OUT}/settings-${size.name}.png`)
  if (rows.some((r) => r !== 'true')) bad++
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
