/**
 * landfall-swarm-shots.mjs: a landfall swarm in the scene (its sprite drawn where the view looks, as the engine would
 * near its landfall), its tile under SWARMS in the CODEX, and its card. LOCAL, a throwaway key; every socket is
 * answered here, and nothing is sent anywhere. With no relays there is no clock: the card says what it cannot know.
 *
 *   node scripts/landfall-swarm-shots.mjs http://localhost:5341 <out dir> [tag]     (W=412 or W=1440 for one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'landfall-swarm', TAG = process.argv[4] ?? 'swarm'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let wrong = 0
for (const size of [{ w: 412, h: 915, touch: true }, { w: 1440, h: 900, touch: false }].filter((z) => !process.env.W || Number(process.env.W) === z.w)) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (n) => { await page.screenshot({ path: `${OUT}/${TAG}-${n}-${s}.png` }); console.log(s, n) }
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(6000)
  const openSprites = async () => {
    await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
    await page.waitForTimeout(1500)
    await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
    await page.waitForTimeout(1200)
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'SPRITES')?.click())
    await page.waitForTimeout(1200)
    await page.evaluate(() => [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('KINDS'))?.scrollIntoView({ block: 'start' }))
    await page.waitForTimeout(800)
  }
  const read = () => page.evaluate(() => {
    const head = [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('KINDS'))
    const tiles = [...document.querySelectorAll('.codex__tile--kind')]
    return { head: head?.textContent, found: tiles.filter((t) => !t.classList.contains('is-dark')).map((t) => t.textContent), dark: tiles.filter((t) => t.classList.contains('is-dark')).map((t) => t.textContent) }
  })
  const H = '0000000000000000000141f15457e748a34aefc732f7ee674c7ef89b04d00de9'
  const id = await page.evaluate(async (H) => {
    const { landfallCoord } = await import('/src/lib/hyperspace/landfall.ts')
    const { swarmOf } = await import('/src/lib/sprites/landfallSwarm.ts')
    const { rhoOf } = await import('/src/lib/sprites/resident.ts')
    const s = swarmOf(landfallCoord(H), 975256)
    // The swarm's own sprite, held 40 cells ahead of the camera, as the engine's frame would hold it near its landfall.
    const frame = { state: 'glide', block: 1, count: 1, sprites: [s], centre: new Float64Array(3), units: new Float64Array(3), rho: new Float32Array([rhoOf(s)]), cls: new Uint8Array([s.n]), show: new Uint8Array([1]) }
    const A = { x: 0, y: 1, z: 2 }
    let W = null
    window.__sprites.source = () => {
      const mesh = window.__scene.getObjectByName('sprite-lights'), c = window.__camera
      if (!mesh || !c) { frame.count = 0; return frame }
      frame.count = 1
      c.updateMatrixWorld()
      const m = c.matrixWorld.elements
      if (!W) W = [0, 1, 2].map((i) => m[12 + i] - m[8 + i] * 40)
      const st = window.__store.getState(), axes = st.axes(), cell = 2 ** st.scaleExp
      mesh.updateWorldMatrix(true, false)
      const inv = mesh.matrixWorld.clone().invert().elements
      const l = [0, 1, 2].map((r) => inv[r] * W[0] + inv[4 + r] * W[1] + inv[8 + r] * W[2] + inv[12 + r])
      ;[axes.right, axes.up, axes.out].forEach((a, i) => { frame.centre[A[a.axis]] = (l[i] * a.dir + 0.5) * cell; frame.units[A[a.axis]] = 0 })
      return frame
    }
    return s.id
  }, H)
  await page.waitForTimeout(3000)
  await shot('scene')
  await page.evaluate(async (id) => { (await import('/src/store/spriteWatch.ts')).noteSpritesSeen([id], Math.floor(Date.now() / 1000)) }, id)
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
  await page.waitForTimeout(1500)
  await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
  await page.waitForTimeout(1200)
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'SPRITES')?.click())
  await page.waitForTimeout(1200)
  await page.evaluate(() => [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('SWARMS'))?.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(800)
  await shot('codex')
  const tile = await page.evaluate(() => { const h = [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('SWARMS')); return h?.parentElement?.querySelector('.codex__tile')?.textContent ?? null })
  console.log(s, 'tile', tile)
  if (!tile || !/Block 975,256/.test(tile)) { wrong++; console.log(s, 'WRONG: no SWARMS tile named by its block') }
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
  await page.waitForTimeout(600)
  await page.evaluate(async (id) => (await import('/src/hud/spriteOffer.ts')).openSpriteCard(id), id)
  await page.waitForTimeout(1500)
  await shot('card')
  const card = await page.evaluate(() => document.querySelector('.spritecard')?.textContent ?? '')
  if (!/Landfall swarm/.test(card) || !/landfall of block 975,256/.test(card)) { wrong++; console.log(s, 'WRONG: the card does not say its landfall') }
  if (/WATCH/.test(card)) { wrong++; console.log(s, 'WRONG: a swarm offers WATCH') }
  if (!/VIEW LANDFALL/.test(card)) { wrong++; console.log(s, 'WRONG: no VIEW LANDFALL') }
  await page.evaluate(() => { const d = document.querySelector('.spritecard__made'); if (d) d.open = true; document.querySelector('.spritecard__made')?.scrollIntoView({ block: 'start' }) })
  await page.waitForTimeout(600)
  await shot('card-made')
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} wrong` : 'the swarm drawn, listed and carded')
process.exit(wrong ? 1 : 0)
