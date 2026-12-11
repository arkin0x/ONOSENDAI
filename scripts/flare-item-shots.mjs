/**
 * flare-item-shots.mjs: the beacon flare as an object, the slim stick
 * (owner, 2026-12-11): on the hotbar, in your hand in TERRAIN, and placed in
 * the world as TERRAIN sees it (your own at its fuse, and lit, its plume
 * rising from the tip), at 1440x900 and 390x844, in LOCAL with a throwaway
 * key, its work at 8 bits; nothing reaches a relay.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/flare-item-shots.mjs http://localhost:5317 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5317'
const OUT = process.argv[3] ?? 'flare-item-shots'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const SIZES = [{ name: 'phone', w: 390, h: 844, touch: true }, { name: 'desktop', w: 1440, h: 900, touch: false }].filter((s) => !process.env.SIZE || s.name === process.env.SIZE)
const BITS = 8
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])); else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }])) })
  })
  const page = await ctx.newPage()
  page.setDefaultNavigationTimeout(120_000)
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  const sk0 = generateSecretKey(); const pk = getPublicKey(sk0); const ns = nip19.nsecEncode(sk0)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${BASE}/`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
  })
  await page.evaluate(async (bits) => { (await import('/src/store/useFlares.ts')).setFlareBitsForTest(bits) }, BITS)

  // The hotbar and the hand: TERRAIN, three colours carried, Glowcore's chosen.
  const entered = await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  if (!entered) problems.push(`${s}: TERRAIN did not open`)
  await page.waitForTimeout(3500)
  for (const block of [42, 197]) {
    await page.evaluate(async (block) => {
      const t = await import('/src/store/useTerrain.ts')
      const fi = await import('/src/lib/flare/flareItem.ts')
      for (const b of [42, 197, 40]) if (!t.useTerrain.getState().inventory.hotbar.includes(fi.flareSlotOf(b))) t.useTerrain.getState().gainFlare(b)
      const inv = t.useTerrain.getState().inventory
      t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(fi.flareSlotOf(block)) } })
    }, block)
    await page.waitForTimeout(3000)
    if (!(await page.locator('.terrain-held--flare').count())) problems.push(`${s}: no flare in hand`)
    await page.screenshot({ path: `${OUT}/hand-${block}-${s}.png` })
    const box = await page.locator('.terrain-hotbar').first().boundingBox()
    if (box) await page.screenshot({ path: `${OUT}/hotbar-${block}-${s}.png`, clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: Math.min(size.w, box.width + 16), height: box.height + 16 } })
  }
  // Placed, as you see it in TERRAIN: PLACE at the cross, looking a little down. At its fuse first (a miner that never
  // finishes: the stick alone, its slot's arc turning), then put out and placed again with the work let finish (lit).
  for (const [name, block, finish] of [['placed-fuse', 42, false], ['placed-lit', 197, true]]) {
    await page.evaluate(async ([block, finish]) => {
      const t = await import('/src/store/useTerrain.ts')
      const fl = await import('/src/store/useFlares.ts')
      const fi = await import('/src/lib/flare/flareItem.ts')
      const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput
      fl.putOutFlare()
      fl.setFlareMiner(finish ? null : () => ({ done: new Promise(() => {}), cancel: () => {} }))
      const inv = t.useTerrain.getState().inventory
      t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(fi.flareSlotOf(block)) } })
      ti.yaw = 0
      ti.pitch = -0.32
    }, [block, finish])
    await page.waitForTimeout(1500)
    await page.evaluate(async () => { (await import('/src/terrain/terrainInput.ts')).terrainInput.action = { kind: 'place', at: null } })
    await page.waitForTimeout(finish ? 8000 : 2500)
    const own = await page.evaluate(async () => (await import('/src/store/useFlares.ts')).useFlares.getState().own?.phase ?? null)
    if (own !== (finish ? 'lit' : 'mining')) problems.push(`${s}: ${name}: own flare ${own}`)
    await page.screenshot({ path: `${OUT}/${name}-${block}-${s}.png` })
  }
  await page.evaluate(async () => { (await import('/src/store/useFlares.ts')).putOutFlare() })
  await ctx.close()
}
await browser.close()
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'ALL GOOD')
process.exit(problems.length ? 1 : 0)
