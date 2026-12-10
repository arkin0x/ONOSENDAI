/**
 * plot-merge-shots.mjs: plots that touch share one outline (owner, item #52,
 * 2026-12-10: "only outer edges of outer developed chunks are shown; shared
 * edges between developed chunks are hidden"; scene/PlotOutline.tsx).
 *
 * Opens TERRAIN at a phone upright (390x844), lays a field of chunks round
 * you (as chunk-outlines-all-shots.mjs does), makes a few of them developed
 * plots (drawn on this device only, terrainShare viewOf at open ground) and
 * shoots each scene: a group of five, an L, a stacked pair, and the walls
 * from inside a plot next to another. Reports how many plot outline lines are
 * drawn. Nothing reaches a relay: every socket is answered here and every
 * other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5372), then
 *   node scripts/plot-merge-shots.mjs [http://localhost:5372/] [out dir] [prefix]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5372/'
const OUT = process.argv[3] ?? 'plot-merge-shots'
const PREFIX = process.argv[4] ?? 'after'
mkdirSync(OUT, { recursive: true })
const W = 390, H = 844

// Each scene (looks: about 0.92 degrees a pixel, a positive x turning toward +x): the plots (chunk offsets from yours, [dx, dy, dz], all inside the field round you), where you stand (blocks from your chunk's low corner) and how the look turns.
// `up`: blocks of pillar to stand on, so the plots are seen from above as from a tower.
const SCENES = [
  { name: 'group', plots: [[1, 0, 1], [2, 0, 1], [1, 0, 2], [2, 0, 2], [1, 1, 1]], at: [3, 0, 3], up: 40, look: [49, 20] },
  { name: 'l-shape', plots: [[2, 0, 1], [1, 0, 2], [2, 0, 2]], at: [3, 0, 3], up: 40, look: [49, 20] },
  { name: 'stacked', plots: [[1, 0, 1], [1, 1, 1]], at: [3, 0, 3], up: 20, look: [49, -5] },
  { name: 'inside', plots: [[0, 0, 0], [1, 0, 0], [0, 0, 1]], at: [6, 0, 6], up: 0, look: [49, 0] },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const sc of SCENES) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${sc.name}: page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => {
    const tut = await import('/src/store/useTutorial.ts')
    tut.useTutorial.setState({ active: false, done: true })
    // Two chunks round you held, so a group a little way off is all in the field.
    ;(await import('/src/terrain/fieldRing.ts')).setFieldRing(2)
    const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode()
  })
  await page.waitForTimeout(4000)
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); t.useTerrain.setState({ hint: t.HINT_DONE }) })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const laid = await page.evaluate(async ({ plots, at, up }) => {
    const t = await import('/src/store/useTerrain.ts')
    const share = await import('/src/store/terrainShare.ts')
    const s = t.terrainSession
    if (!s) return null
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const c = [Math.floor(hx / 32), Math.floor(hy / 32), Math.floor(hz / 32)]
    const top = 32 * c[1] + 3
    const squares = [4, 3, 5, 6, 8, 2]
    const fill = (cx, cy, cz) => {
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const X = 32 * cx + x, Y = 32 * cy + y, Z = 32 * cz + z
        let id = 0
        if (Y < top) id = 1
        else if (up && Y < top + up && Math.abs(X - (32 * c[0] + at[0])) <= 1 && Math.abs(Z - (32 * c[2] + at[2])) <= 1) id = 7
        else if (Y === top) id = squares[(((Math.floor((X - hx) / 8) % 6) + 6) % 6 + ((Math.floor((Z - hz) / 8) % 6) + 6) % 6) % 6]
        b[x | (z << 5) | (y << 10)] = id
      }
      return b
    }
    for (let cy = c[1] - 1; cy <= c[1] + 1; cy++) for (let cz = c[2] - 2; cz <= c[2] + 2; cz++) for (let cx = c[0] - 2; cx <= c[0] + 2; cx++) {
      const slot = s.world.slotAt(cx, cy, cz, true)
      const b = fill(cx, cy, cz)
      s.world.setBlocks(slot.key, b.slice(), b)
      s.surveyedKeys.add(slot.key)
    }
    const keys = []
    for (const [dx, dy, dz] of plots) {
      const plot = s.world.slotAt(c[0] + dx, c[1] + dy, c[2] + dz, false)
      share.viewOf(plot.key, new Uint8Array(32768), plot.blocks, 0)
      keys.push(plot.key)
    }
    s.version++
    return { hx, hy, hz, c, keys }
  }, sc)
  if (!laid) { console.log(`${sc.name}: no field`); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  await page.evaluate(async ({ hx, hy, hz, c, at, up }) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const st = cs.getState()
    const p = st.walking ? st.cursor : st.position
    const to = { x: p.x + BigInt(32 * c[0] + at[0] - hx), y: p.y + BigInt(32 * c[1] + 3 + up + 2 - hy), z: p.z + BigInt(32 * c[2] + at[2] - hz) }
    cs.setState({ cursor: to, position: to })
  }, { ...laid, at: sc.at, up: sc.up })
  await page.waitForTimeout(6000)
  const looks = process.env.LOOKS ? JSON.parse(process.env.LOOKS) : [sc.look]
  await page.evaluate(async (look) => { (await import('/src/lib/walkLook.ts')).walkLookBy(look[0], look[1]) }, looks[0])
  await page.evaluate(() => document.querySelector('.hamburger-menu[aria-label="Hide panels"]')?.click())
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1000 }).catch(() => {})
  await page.waitForTimeout(5000)
  const drawn = await page.evaluate(() => {
    const out = { lines: 0, segments: 0, wallTriangles: 0 }
    window.__scene?.traverse((o) => {
      if (o.name !== 'terrain-plot-outlines') return
      o.traverse((k) => {
        if (k.isLineSegments2 && k.visible) { out.lines++; out.segments += k.geometry.attributes.instanceStart?.count ?? 0 }
        if (k.isMesh && !k.isLineSegments2 && k.visible) out.wallTriangles += (k.geometry.index?.count ?? 0) / 3
      })
    })
    return out
  })
  console.log(`${sc.name}: ${JSON.stringify({ plots: laid.keys.length, ...drawn })}`)
  await page.screenshot({ path: `${OUT}/${W}x${H}-${sc.name}-${PREFIX}.png` })
  for (let i = 1; i < looks.length; i++) {
    await page.evaluate(async (look) => { (await import('/src/lib/walkLook.ts')).walkLookBy(look[0], look[1]) }, looks[i])
    await page.waitForTimeout(2500)
    await page.screenshot({ path: `${OUT}/${W}x${H}-${sc.name}-${PREFIX}-look${i}.png` })
  }
  await ctx.close()
}
await browser.close()
