/**
 * genesis-gold-shots.mjs: the Genesis shard in the hyperspace blocks' polished gold (owner, 2026-12-16: "can you make
 * the gold on the genesis block have the same gold look as the hyperspace blocks?"). Opens TERRAIN, lays a flat
 * Gridstone floor open to the sky round your feet with a wall of Genesis shards ahead, a few on the floor and a Glowcore
 * beside them, and shoots it straight on and from an angle, at a phone's size and a desktop's. Offline: every socket is
 * answered here and every other host is blocked, so nothing reaches a relay.
 *
 * Usage: start the dev server (npx vite --port 5419 --strictPort), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/genesis-gold-shots.mjs [http://localhost:5419/] [out dir]
 * Env: TAG=before|after (shot names).
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5419/'
const OUT = process.argv[3] ?? 'genesis-gold-shots'
const TAG = process.env.TAG ?? 'after'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: 'phone', w: 390, h: 844, touch: true },
  { name: 'desktop', w: 1440, h: 900, touch: false },
]

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) console.log(`${size.name} console: ${m.text().slice(0, 400)}`) })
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
    const GENESIS = 197, GRID = 1, GLOW = 42
    const at = (x, y, z) => {
      if (y < hy) return GRID
      // A wall of Genesis shards ahead (the view looks along +z), 7 wide and 4 high.
      if (z === hz + 7 && x >= hx - 3 && x <= hx + 3 && y <= hy + 3) return GENESIS
      // A few on the floor, and a Glowcore beside them for comparison.
      if (y === hy && ((x === hx + 2 && z === hz + 3) || (x === hx - 2 && z === hz + 4) || (x === hx + 1 && z === hz + 5))) return GENESIS
      if (y === hy && x === hx - 3 && z === hz + 3) return GLOW
      return 0
    }
    let n = 0
    for (const slot of s.world.slots) {
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) b[x | (z << 5) | (y << 10)] = at(32 * slot.off[0] + x, 32 * slot.off[1] + y, 32 * slot.off[2] + z)
      s.world.setBlocks(slot.key, b.slice(), b)
      n++
    }
    s.version++
    return `${n} chunks round ${hx},${hy},${hz}`
  })
  console.log(`${size.name}: laid ${laid}`)
  await page.waitForTimeout(9000)
  await page.screenshot({ path: `${OUT}/genesis-${TAG}-${size.name}-ahead.png` })
  // Turned a little, so the wall's faces catch the sky at another angle.
  if (!size.touch) {
    await page.mouse.move(size.w / 2, size.h / 2)
    await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(350); await page.keyboard.up('ArrowLeft')
    await page.waitForTimeout(2500)
    await page.screenshot({ path: `${OUT}/genesis-${TAG}-${size.name}-angle.png` })
  }
  console.log(`${size.name}: shots in ${OUT}`)
  await ctx.close()
}
await browser.close()
