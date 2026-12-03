/**
 * terrain-fade-shots.mjs: how far TERRAIN's blocks keep their colour (owner,
 * 2026-12-03: "can we make the fade on blocks be less aggressive? you can see
 * shards way beyond the blocks that are grayed out").
 *
 * Opens TERRAIN, lays a 5 by 5 field of chunks round you (the ring the field
 * holds, store/useTerrain.ts DRAW_RING): a ground of 8 by 8 coloured squares
 * with a pillar every 16 blocks, so how far colour lasts can be read off the
 * picture. Shoots it in WALK's first-person view (TERRAIN), then from HOP's
 * third-person camera at the usual orbit and pulled back. Counts the chunk
 * meshes drawn and how many wear the edge's dithering program. Nothing reaches a relay: every socket is answered here and every
 * other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5251), then
 *   node scripts/terrain-fade-shots.mjs [http://localhost:5251/] [out dir] [label]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5251/'
const OUT = process.argv[3] ?? 'terrain-fade-shots'
const LABEL = process.argv[4] ?? 'shot'
mkdirSync(OUT, { recursive: true })
const SIZE = { w: 1280, h: 800 }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: SIZE.w, height: SIZE.h } })
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error' && /shader|program|GLSL|WebGL/i.test(m.text())) console.log(`console: ${m.text().slice(0, 400)}`) })
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
await page.waitForTimeout(4000)

const laid = await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const s = t.terrainSession
  if (!s) return 'no field'
  const [hx, hy, hz] = t.offsetOf(s, t.headNow())
  const c = [Math.floor(hx / 32), Math.floor(hy / 32), Math.floor(hz / 32)]
  const top = hy - 1
  // Mossveil, Driftsilt, Rustband, Frostshale, Prismite, Cobaltine-ish blue (Tidewater is see-through: left out).
  const squares = [4, 3, 5, 6, 8, 2]
  let n = 0
  for (let cy = c[1] - 1; cy <= c[1]; cy++) for (let cz = c[2] - 2; cz <= c[2] + 2; cz++) for (let cx = c[0] - 2; cx <= c[0] + 2; cx++) {
    const slot = s.world.slotAt(cx, cy, cz, true)
    const b = new Uint8Array(32768)
    for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
      const X = 32 * cx + x, Y = 32 * cy + y, Z = 32 * cz + z
      let id = 0
      if (Y < top) id = 1
      else if (Y === top) id = squares[(((Math.floor((X - hx) / 8) % 6) + 6) % 6 + ((Math.floor((Z - hz) / 8) % 6) + 6) % 6) % 6]
      else if (Y <= top + 6 && (((X - hx) % 16) + 16) % 16 >= 8 && (((X - hx) % 16) + 16) % 16 < 10 && (((Z - hz) % 16) + 16) % 16 >= 8 && (((Z - hz) % 16) + 16) % 16 < 10) id = (Math.floor((X - hx) / 16) + Math.floor((Z - hz) / 16)) % 2 ? 5 : 6
      b[x | (z << 5) | (y << 10)] = id
    }
    s.world.setBlocks(slot.key, b.slice(), b)
    s.surveyedKeys.add(slot.key)
    n++
  }
  s.version++
  return `${n} chunks round ${hx},${hy},${hz}`
})
console.log(`${LABEL}: laid ${laid}`)
await page.waitForTimeout(15000)

/** The chunk meshes drawn and the frame's draw calls. */
const count = () => page.evaluate(() => {
  const meshes = []
  window.__scene?.traverse((o) => { if (o.name?.startsWith('terrain-chunk-') && o.name !== 'terrain-chunk-wall') meshes.push(o) })
  const visible = meshes.filter((m) => m.visible)
  return {
    chunkMeshes: meshes.length,
    drawn: visible.length,
    edgeProgram: visible.filter((m) => m.material?.defines && 'EDGE_FADE' in m.material.defines).length,
    fog: window.__fog ? [Math.round(window.__fog.near), Math.round(window.__fog.far)] : null,
  }
})

const results = {}
const shoot = async (name) => {
  // The panels hidden and the tutorial's nudge put off, so the scene is the whole picture.
  await page.evaluate(() => document.querySelector('.hamburger-menu[aria-label="Hide panels"]')?.click())
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1000 }).catch(() => {})
  await page.waitForTimeout(1500)
  const file = `${OUT}/${LABEL}-${name}.png`
  await page.screenshot({ path: file })
  results[name] = await count()
  console.log(`${LABEL} ${name}: ${JSON.stringify(results[name])} -> ${file}`)
}

// WALK's first-person view in TERRAIN, looking a little down across the field.
await shoot('walk')

// HOP's third-person camera: the usual orbit (26 cells back), then pulled back to 70, each 25 degrees up; then the
// usual orbit zoomed out to 2^2, where a render cell is 4 blocks.
await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.leaveTerrain() })
await page.waitForTimeout(5000)
for (const [name, d, zoom] of [['orbit-usual', 26, 0], ['orbit-back', 70, 0], ['orbit-2e2', 26, 2]]) {
  if (zoom) {
    await page.evaluate(async (z) => { const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); c.adjustScale(z - c.scaleExp) }, zoom)
    await page.waitForTimeout(5000)
  }
  const ok = await page.evaluate((d) => {
    const r = window.__rig?.()
    const cam = window.__camera
    if (!r || !cam) return false
    const [tx, ty, tz] = r.target
    const up = Math.sin(25 * Math.PI / 180) * d, back = Math.cos(25 * Math.PI / 180) * d
    cam.position.set(tx, ty + up, tz + back)
    cam.lookAt(tx, ty, tz)
    return true
  }, d)
  if (!ok) console.log(`${LABEL} ${name}: no rig`)
  await shoot(name)
}
results.zoom = await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().scaleExp)
writeFileSync(`${OUT}/${LABEL}-results.json`, JSON.stringify(results, null, 2))
await ctx.close()
await browser.close()
