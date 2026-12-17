/**
 * toy-depth-shots.mjs - a spinning Swarm Pod prize toy far off (review of #1327: its depth squeezed into a sliver of
 * the range may z-fight at 20 to 40 gibsons). TERRAIN at 1440x900, a throwaway key, LIVE off, every relay stood in
 * for; a pod toy put down DIST gibsons along the look (useBlueprints' toys, this page only, never stored or sent);
 * the toy cropped from several frames as it turns, and its pixels counted that flip from one frame to the next
 * where its outline does not move (speckle).
 *
 *   node scripts/toy-depth-shots.mjs http://localhost:5394/ OUTDIR TAG   (DISTS=20,30)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = (process.argv[2] ?? 'http://localhost:5394/').replace(/\/?$/, '/') + '?swarm=1'
const OUT = process.argv[3] ?? '/tmp/toy-depth'
const TAG = process.argv[4] ?? 'shot'
const DISTS = (process.env.DISTS ?? '20,30').split(',').map(Number)
mkdirSync(OUT, { recursive: true })
const W = 1440, H = 900

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) })
  })
  const page = await ctx.newPage()
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__terrainBlocks, null, { timeout: 240_000 })
  await page.waitForTimeout(3000)
  for (let i = 0; i < 3; i++) { const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b }); if (!got) break; await page.waitForTimeout(400) }
  await page.waitForFunction(() => !!window.__terrainBlocks.session() && window.__terrainBlocks.state().active, null, { timeout: 120_000 }).catch(() => {})
  if (await page.evaluate(() => [...document.querySelectorAll('*')].some((e) => e.children.length === 0 && /^IDENTITY$/i.test(e.textContent.trim()) && e.getBoundingClientRect().width > 0))) { await page.keyboard.press('KeyM'); await page.waitForTimeout(800) }
  // Level, looking out over the ground.
  await page.evaluate(async () => { (await import('/src/terrain/terrainInput.ts')).terrainInput.pitch = -0.12 })
  await page.waitForTimeout(1500)
  for (const dist of DISTS) {
    const at = await page.evaluate(async (dist) => {
      const t = await import('/src/store/useTerrain.ts')
      const c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor
      const b = await import('/src/store/useBlueprints.ts')
      const plane = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().plane
      const s = t.terrainSession
      const head = t.headNow()
      const off = t.offsetOf(s, head)
      const e = c.eye, l = c.look
      // Off to the right of the cross (clear of the reticle's ring), a quarter of the way out.
      const r = [-l[2], 0, l[0]], rl = Math.hypot(r[0], r[2]) || 1
      const cell = [0, 1, 2].map((i) => Math.round(e[i] + l[i] * dist + (r[i] / rl) * dist * 0.25 - off[i]))
      const me = b.useBlueprints.getState().owner
      const row = { rowKey: `probe-pod-${dist}`, owner: me, prize: { type: 'tool', tool: 'swarm-pod' }, name: 'Swarm Pod', maker: 'game', lookup: 'probe', at: { x: String(head.x + BigInt(cell[0])), y: String(head.y + BigInt(cell[1])), z: String(head.z + BigInt(cell[2])), plane }, made: Date.now() - 60_000 }
      b.useBlueprints.setState({ toys: [row] })
      return { cell, plane: row.at.plane }
    }, dist)
    await page.waitForTimeout(4000)
    // Where the toy is on the screen (PrizeToys' projector).
    const box = await page.evaluate(async (key) => {
      const spots = (await import('/src/scene/toySpots.ts')).spots
      return { has: spots.has(key) }
    }, `probe-pod-${dist}`)
    console.log(`${TAG} dist ${dist}: ${JSON.stringify(at)} spot ${JSON.stringify(box)}`)
    for (let i = 0; i < 4; i++) {
      await page.screenshot({ path: `${OUT}/${TAG}-pod-${dist}-${i}.png` })
      await page.waitForTimeout(120)
    }
  }
} finally {
  await browser.close()
}
