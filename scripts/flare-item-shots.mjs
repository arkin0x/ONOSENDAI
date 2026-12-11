/**
 * flare-item-shots.mjs: the beacon flare as an object, the slim stick
 * (owner, 2026-12-11): on the hotbar, in your hand in TERRAIN, and placed in
 * the world (your own at its fuse, and someone's lit, its plume rising from
 * the tip), at 1440x900 and 390x844, in LOCAL with a throwaway key; nothing
 * reaches a relay. Someone's flares are made here at 8 bits and fed to the
 * page.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/flare-item-shots.mjs http://localhost:5317 <out dir>
 */
import { chromium } from 'playwright'
import { finalizeEvent, generateSecretKey, getEventHash, getPublicKey, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5317'
const OUT = process.argv[3] ?? 'flare-item-shots'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const SIZES = [{ name: 'phone', w: 390, h: 844, touch: true }, { name: 'desktop', w: 1440, h: 900, touch: false }].filter((s) => !process.env.SIZE || s.name === process.env.SIZE)
const BITS = 8
const lz = (hex) => { let n = 0; for (const c of hex) { const v = parseInt(c, 16); if (v === 0) { n += 4; continue } n += Math.clz32(v) - 28; break } return n }
function mined(t, sk) {
  const pubkey = getPublicKey(sk)
  for (let n = 0; ; n++) {
    const e = { ...t, pubkey, tags: [...t.tags, ['nonce', String(n), String(BITS)]] }
    if (lz(getEventHash(e)) >= BITS) return finalizeEvent({ kind: e.kind, created_at: e.created_at, content: e.content, tags: e.tags }, sk)
  }
}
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
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).leaveTerrain())
  await page.waitForTimeout(1500)

  // Placed: your own at its fuse (a miner that never finishes), and someone's lit, seen from a few gibsons.
  const mine = await page.evaluate(async () => {
    const fl = await import('/src/store/useFlares.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    fl.setFlareMiner(() => ({ done: new Promise(() => {}), cancel: () => {} }))
    const a = cs.anchor
    const at = { x: a.x + 40n, y: a.y, z: a.z }
    const why = fl.lightFlare(42, at, cs.anchorPlane)
    return why ? { why } : { at: { x: String(at.x), y: String(at.y), z: String(at.z) }, plane: cs.anchorPlane }
  })
  const shots = []
  if (mine.why) problems.push(`${s}: own flare refused: ${mine.why}`)
  else shots.push(['placed-fuse-42', mine.at, mine.plane])
  for (const block of [42, 197]) {
    const sk = generateSecretKey()
    const t = await page.evaluate(async ([block, dx]) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const fe = await import('/src/lib/flare/flareEvent.ts')
      const a = cs.anchor
      return fe.flareTemplate({ at: { x: a.x + BigInt(dx), y: a.y, z: a.z }, plane: cs.anchorPlane, block, chainId: 'c'.repeat(64), createdAt: Math.floor(Date.now() / 1000) - 5 })
    }, [block, block === 42 ? 400 : 800])
    const ev = mined(t, sk)
    await page.evaluate(async (ev) => (await import('/src/store/useFlares.ts')).takeFlareEvent(ev), ev)
    const f = await page.evaluate(async (pub) => { const x = (await import('/src/store/useFlares.ts')).useFlares.getState().live.find((l) => l.pubkey === pub); return x && { at: { x: String(x.at.x), y: String(x.at.y), z: String(x.at.z) }, plane: x.plane } }, ev.pubkey)
    if (!f) problems.push(`${s}: someone's ${block} flare not taken`)
    else shots.push([`placed-lit-${block}`, f.at, f.plane])
  }
  for (const [name, at, plane] of shots) {
    await page.evaluate(async ([at, plane]) => {
      const m = await import('/src/store/useCyberspace.ts')
      m.useCyberspace.getState().viewAt({ x: BigInt(at.x) - 3n, y: BigInt(at.y) + 1n, z: BigInt(at.z) + 2n }, plane, 'FLARE', 0)
      const q = m.useCyberspace.getState().view.clone().setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.2)
      m.useCyberspace.setState({ view: q })
    }, [at, plane])
    await page.waitForTimeout(4000)
    await page.screenshot({ path: `${OUT}/${name}-${s}.png` })
  }
  await page.evaluate(async () => { (await import('/src/store/useFlares.ts')).putOutFlare() })
  await ctx.close()
}
await browser.close()
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'ALL GOOD')
process.exit(problems.length ? 1 : 0)
