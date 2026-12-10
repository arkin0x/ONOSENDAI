// phone-dpr-shots.mjs: the main view with 3 and then 4 surveyed chunks drawn, at the ratio it draws at
// (scene/renderBudget.ts SOFT_AT_CHUNKS, SOFT_DPR). LOCAL only: every outside request is aborted and every socket
// answered here, so nothing leaves the page. Never sends an EVENT anywhere.
// Usage: node scripts/phone-dpr-shots.mjs <url> <out dir> [phone|tablet|desktop]
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.argv[2], OUT = process.argv[3], DEVICE = process.argv[4] ?? 'phone'
const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
}
// The chunk under you, then +x, +z, then +x+z: the 4th completes a 2 by 2 square of ground in view.
const ORDER = [[0, -1, 0], [1, -1, 0], [0, -1, 1], [1, -1, 1]]
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext(DEVICES[DEVICE])
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (!Array.isArray(m)) return; if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, true, ''])) }) })
const page = await ctx.newPage()
page.setDefaultTimeout(120_000)
page.on('pageerror', (e) => console.log(`page error: ${e.message.slice(0, 200)}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
}, [pk, ns])
await page.goto(`${URL}?diag=1`)
await page.waitForTimeout(10000)
await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
})
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
// The head two gibsons above its chunk's floor, so the surveyed layer below is the ground.
await page.evaluate(async () => {
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
  const p0 = cs.getState().position
  const p = { x: p0.x, y: (p0.y & ~31n) + 2n, z: p0.z }
  cs.setState({ position: p, cursor: { ...p }, anchor: { ...p }, scaleExp: 0 })
})
await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
for (let i = 0; i < 30 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
for (let i = 0; i < 60 && !(await page.evaluate(() => !!window.__gl)); i++) await page.waitForTimeout(1000)
const keys = await page.evaluate(async (order) => {
  const t = await import('/src/store/useTerrain.ts')
  const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const at = t.headNow(); const c = chunkOf(at.x, at.y, at.z, cs.plane)
  return order.map(([dx, dy, dz]) => chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y + 32n * BigInt(dy), z: c.z + 32n * BigInt(dz), plane: cs.plane }))
}, ORDER)
const drawn = () => page.evaluate(() => {
  let n = 0
  window.__scene?.getObjectByName('terrain-chunks')?.children.forEach((o) => { if (o.visible && o.renderOrder === 0) n++ })
  const gl = window.__gl
  return { chunks: n, dpr: gl.getPixelRatio(), canvas: `${gl.domElement.width}x${gl.domElement.height}` }
})
async function settle(want) {
  for (let i = 0; i < 120; i++) {
    const d = await drawn()
    if (d.chunks >= want) return d
    await page.waitForTimeout(1000)
  }
  return drawn()
}
const rows = []
for (let n = 1; n <= ORDER.length; n++) {
  await page.evaluate(async (k) => { const t = await import('/src/store/useTerrain.ts'); const s = t.terrainSession; s.surveyedKeys.add(k); s.version++; await t.syncTerrain() }, keys[n - 1])
  await settle(n)
  if (n < 3) continue
  // Past SOFT_ON_MS, with time for the light and a nudge so the view draws a full-rate frame.
  await page.waitForTimeout(2500)
  await page.mouse.move(5, 5)
  await page.waitForTimeout(1000)
  const d = await drawn()
  const file = `${OUT}/${DEVICE}-${n}-chunks.png`
  await page.screenshot({ path: file, timeout: 300_000 })
  rows.push({ device: DEVICE, ...d, file })
  console.log(JSON.stringify(rows.at(-1)))
}
writeFileSync(`${OUT}/${DEVICE}.json`, JSON.stringify(rows, null, 1))
await browser.close()
