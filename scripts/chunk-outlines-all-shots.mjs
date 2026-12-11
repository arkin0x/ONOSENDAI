/**
 * chunk-outlines-all-shots.mjs: Settings > Protocol visualization > Chunk
 * outlines hides every chunk outline (owner, item #49b, 2026-12-10: "Even with
 * the new chunk things off, I still see develop chunk outlines, which I should
 * not see, and there's a persistent green chunk outline following me wherever
 * I go"; scene/ChunkOutlines.tsx).
 *
 * Opens TERRAIN, lays a field of chunks round you (as chunk-settings-shots.mjs
 * does) but leaves the chunk ahead of you unsurveyed, so SURVEY's box stands
 * on it, makes the chunk ahead on one side a developed plot (drawn on this device
 * only, terrainShare viewOf at open ground) and saves the one on the other
 * side (the starred list in memory only, never synced). Shoots the scene with
 * Chunk outlines on and off, and reports which outlines are drawn in each:
 * reach boxes, SURVEY box, plot outlines, saved-chunk outlines. Then the
 * Settings group with the two chunk switches. Nothing reaches a relay: every
 * socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5371), then
 *   node scripts/chunk-outlines-all-shots.mjs [http://localhost:5371/] [out dir]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5371/'
const OUT = process.argv[3] ?? 'chunk-outlines-all-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true, scene: true },
  { name: '1024x768', w: 1024, h: 768, touch: true, scene: false },
  { name: '1440x900', w: 1440, h: 900, touch: false, scene: false },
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
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); t.useTerrain.setState({ hint: t.HINT_DONE }) })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})

  if (size.scene) {
    const laid = await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      const share = await import('/src/store/terrainShare.ts')
      const starred = await import('/src/store/starredChunks.ts')
      const coords = await import('/src/lib/terrain/coords.ts')
      const s = t.terrainSession
      if (!s) return null
      const [hx, hy, hz] = t.offsetOf(s, t.headNow())
      const c = [Math.floor(hx / 32), Math.floor(hy / 32), Math.floor(hz / 32)]
      const top = hy - 1
      const squares = [4, 3, 5, 6, 8, 2]
      const fill = (cx, cy, cz) => {
        const b = new Uint8Array(32768)
        for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
          const X = 32 * cx + x, Y = 32 * cy + y, Z = 32 * cz + z
          let id = 0
          if (Y < top) id = 1
          else if (Y === top) id = squares[(((Math.floor((X - hx) / 8) % 6) + 6) % 6 + ((Math.floor((Z - hz) / 8) % 6) + 6) % 6) % 6]
          b[x | (z << 5) | (y << 10)] = id
        }
        return b
      }
      // Ahead (+z, where WALK looks) left unsurveyed: SURVEY's box stands there.
      const ahead = [c[0], c[1], c[2] + 1]
      for (let cy = c[1] - 1; cy <= c[1]; cy++) for (let cz = c[2] - 2; cz <= c[2] + 2; cz++) for (let cx = c[0] - 2; cx <= c[0] + 2; cx++) {
        const slot = s.world.slotAt(cx, cy, cz, true)
        if (cx === ahead[0] && cy === ahead[1] && cz === ahead[2]) continue
        const b = fill(cx, cy, cz)
        s.world.setBlocks(slot.key, b.slice(), b)
        s.surveyedKeys.add(slot.key)
      }
      // Ahead on one side, a developed plot (on this device only); on the other, a saved chunk (in memory only).
      const plot = s.world.slotAt(c[0] - 1, c[1], c[2] + 1, false)
      const ground = new Uint8Array(32768)
      share.viewOf(plot.key, ground, plot.blocks, 0)
      const savedSlot = s.world.slotAt(c[0] + 1, c[1], c[2] + 1, false)
      starred.useStarredChunks.setState({ entries: [{ c: savedSlot.key, n: 'Saved', t: 0 }] })
      s.version++
      return { hx, hy, hz, c, plot: plot.key, plotBase: share.shownRevision(plot.key), saved: savedSlot.key, coordsOk: !!coords.parseChunkKey(savedSlot.key) }
    })
    if (!laid) { console.log(`${size.name}: no field`); bad++; await ctx.close(); continue }
    console.log(`${size.name}: laid ${JSON.stringify(laid)}`)
    await page.waitForTimeout(6000)
    // Back from the chunk's high z face, so the chunk ahead is in sight.
    await page.evaluate(async ({ hz, c }) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const st = cs.getState()
      const p = st.walking ? st.cursor : st.position
      const dz = BigInt(32 * c[2] + 20 - hz)
      const at = { x: p.x, y: p.y, z: p.z + dz }
      cs.setState({ cursor: at, position: at })
    }, laid)
    await page.waitForTimeout(10000)
    await page.evaluate(() => document.querySelector('.hamburger-menu[aria-label="Hide panels"]')?.click())
    await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1000 }).catch(() => {})

    const drawn = () => page.evaluate(async () => {
      const share = await import('/src/store/terrainShare.ts')
      const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true }
      const out = { reach: false, survey: false, plots: 0, saved: 0, beaconOrGlow: null }
      window.__scene?.traverse((o) => {
        if (o.name === 'terrain-reach-boxes') out.reach = shown(o)
        if (o.name === 'terrain-survey-box') out.survey = shown(o)
        if (o.name === 'terrain-plot-outlines') out.plots = o.children.filter((k) => shown(k)).length
        if (o.name === 'starred-chunk-outlines') out.saved = o.children.filter((k) => shown(k)).length
      })
      return out
    })
    const set = (on) => page.evaluate(async (on) => { (await import('/src/store/hudSwitches.ts')).chunkOutlines.set(on) }, on)
    const shoot = async (name, wantOn) => {
      await page.waitForTimeout(1500)
      const file = `${OUT}/${name}-${size.name}.png`
      await page.screenshot({ path: file, timeout: 120000 })
      const got = await drawn()
      const ok = wantOn ? got.reach && got.survey && got.plots > 0 && got.saved > 0 : !got.reach && !got.survey && got.plots === 0 && got.saved === 0
      if (!ok) bad++
      console.log(`${size.name} ${name}: ${JSON.stringify(got)} ${ok ? 'ok' : 'UNEXPECTED'} -> ${file}`)
    }
    await shoot('scene-outlines-on', true)
    await set(false)
    await shoot('scene-outlines-off', false)
    await set(true)
  }

  // Settings, scrolled to the two switches in Protocol visualization.
  await page.evaluate(async () => { (await import('/src/hud/settingsLink.ts')).openSettingAt('view-chunk-outlines') })
  await page.waitForTimeout(2000)
  await page.evaluate(() => { document.activeElement?.blur?.(); document.getElementById('view-chunk-outlines')?.scrollIntoView({ block: 'center' }) })
  await page.waitForTimeout(800)
  await page.locator('#view-group-protocol').locator('xpath=..').screenshot({ path: `${OUT}/settings-group-${size.name}.png`, timeout: 120000 }).catch((e) => console.log(`group shot: ${e.message}`))
  await page.screenshot({ path: `${OUT}/settings-${size.name}.png`, timeout: 120000 })
  const where = await page.evaluate(() => ['view-chunk-outlines', 'view-chunk-walls'].map((id) => document.getElementById(id)?.closest('[aria-labelledby], section, .view__group')?.querySelector('h3')?.textContent ?? document.getElementById('view-group-protocol')?.parentElement?.contains(document.getElementById(id))))
  console.log(`${size.name} settings: ${JSON.stringify(where)} -> ${OUT}/settings-${size.name}.png`)
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
