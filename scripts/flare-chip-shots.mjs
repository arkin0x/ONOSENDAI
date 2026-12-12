/**
 * flare-chip-shots.mjs: the flare chip with its countdown, opened to list
 * every flare burning (2 and 3 flares), the notifications with each flare's
 * time left, and the hotbar's spinning arc while your flare's work runs;
 * at 1440x900 and 390x844, in LOCAL with a throwaway key. Nothing reaches a
 * relay: every other host is aborted and every socket answered here with
 * EOSE. Other people's flares are made with throwaway keys at 8 bits of work
 * (setFlareBitsForTest) and fed to the page; your own is lit with a miner
 * that never finishes, so its work runs for the shot.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/flare-chip-shots.mjs http://localhost:5317 <out dir>
 * (REDUCED=1 shoots the spinner under reduced motion too.)
 */
import { chromium } from 'playwright'
import { finalizeEvent, generateSecretKey, getEventHash, getPublicKey, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5317'
const OUT = process.argv[3] ?? 'flare-chip-shots'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const SIZES = [
  { name: 'phone', w: 390, h: 844, touch: true },
  { name: 'desktop', w: 1440, h: 900, touch: false },
].filter((s) => !process.env.SIZE || s.name === process.env.SIZE)
const BITS = 8
const lz = (hex) => { let n = 0; for (const c of hex) { const v = parseInt(c, 16); if (v === 0) { n += 4; continue } n += Math.clz32(v) - 28; break } return n }
function mined(t, sk) {
  const pubkey = getPublicKey(sk)
  for (let n = 0; ; n++) {
    const e = { ...t, pubkey, tags: [...t.tags, ['nonce', String(n), String(BITS)]] }
    if (lz(getEventHash(e)) >= BITS) return finalizeEvent({ kind: e.kind, created_at: e.created_at, content: e.content, tags: e.tags }, sk)
  }
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const problems = []

async function context(size, reduced) {
  const ctx = await browser.newContext({ ...(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } }), reducedMotion: reduced ? 'reduce' : 'no-preference' })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    })
  })
  const page = await ctx.newPage()
  page.setDefaultNavigationTimeout(120_000)
  // A loaded machine draws slowly in software GL: a shot may take a while.
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  return { ctx, page, pk }
}

/** Someone's flare of `block`, lit `ago` seconds back, far off (so only the chip and a marker line show), fed to the page. */
async function theirFlare(page, block, ago, dx) {
  const sk = generateSecretKey()
  const t = await page.evaluate(async ([block, ago, dx]) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const fe = await import('/src/lib/flare/flareEvent.ts')
    const a = cs.anchor
    return fe.flareTemplate({ at: { x: a.x + BigInt(dx), y: a.y, z: a.z + 9000n }, plane: cs.anchorPlane, block, chainId: 'c'.repeat(64), createdAt: Math.floor(Date.now() / 1000) - ago })
  }, [block, ago, dx])
  const ev = mined(t, sk)
  const r = await page.evaluate(async (ev) => (await import('/src/store/useFlares.ts')).takeFlareEvent(ev), ev)
  if (r !== 'lit') problems.push(`flare ${block} not taken: ${r}`)
  // A name for one of them, as a profile the client already holds would give.
  return ev.pubkey
}

async function settle(page) {
  await page.goto(`${BASE}/?flare=all`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.evaluate(async (bits) => { (await import('/src/store/useFlares.ts')).setFlareBitsForTest(bits) }, BITS)
  await page.waitForTimeout(800)
}

for (const size of SIZES) {
  const { ctx, page } = await context(size, false)
  await settle(page)
  const s = `${size.w}x${size.h}`
  const named = await theirFlare(page, 42, 125, 900000)
  await page.evaluate(async (pk) => {
    const p = (await import('/src/store/useProfiles.ts')).useProfiles
    p.setState({ profiles: { ...p.getState().profiles, [pk]: { name: 'cassandra' } } })
  }, named)
  await theirFlare(page, 197, 20, -900000)
  await page.waitForTimeout(2500)
  await page.screenshot({ path: `${OUT}/chip-countdown-${s}.png` })
  const chip = page.locator('.statchip--flare')
  if (!(await chip.count())) problems.push(`${s}: no flare chip`)
  await chip.first().click()
  await page.waitForTimeout(1200)
  const rows2 = await page.locator('.flarelist__row').count()
  if (rows2 !== 2) problems.push(`${s}: ${rows2} rows with 2 flares`)
  await page.screenshot({ path: `${OUT}/chip-open-2-${s}.png` })
  await theirFlare(page, 193, 5, 0)
  await page.waitForTimeout(1500)
  const rows3 = await page.locator('.flarelist__row').count()
  if (rows3 !== 3) problems.push(`${s}: ${rows3} rows with 3 flares`)
  await page.screenshot({ path: `${OUT}/chip-open-3-${s}.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)

  // The notifications, each flare still burning with its time left.
  await page.evaluate(async () => { (await import('/src/store/useNotifications.ts')).useNotifications.getState().setOpen(true) })
  await page.waitForTimeout(1500)
  const clocks = await page.locator('.notif__clock').count()
  if (clocks < 3) problems.push(`${s}: ${clocks} clocks in the notifications`)
  await page.screenshot({ path: `${OUT}/notifications-countdown-${s}.png` })
  await page.evaluate(async () => { (await import('/src/store/useNotifications.ts')).useNotifications.getState().setOpen(false) })
  await ctx.close()
}

// The hotbar while your flare's work runs: TERRAIN, a flare in hand, placed with a miner that never finishes.
for (const reduced of process.env.REDUCED === '1' ? [false, true] : [false]) {
  for (const size of SIZES) {
    const { ctx, page } = await context(size, reduced)
    await settle(page)
    const s = `${size.w}x${size.h}${reduced ? '-reduced' : ''}`
    const entered = await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
    if (!entered) problems.push(`${s}: TERRAIN did not open`)
    await page.waitForTimeout(3500)
    const lit = await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      const fl = await import('/src/store/useFlares.ts')
      const fi = await import('/src/lib/flare/flareItem.ts')
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      t.useTerrain.getState().gainFlare(42)
      const inv = t.useTerrain.getState().inventory
      t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(fi.flareSlotOf(42)) } })
      fl.setFlareMiner(() => ({ done: new Promise(() => {}), cancel: () => {} }))
      const a = cs.anchor
      return fl.lightFlare(42, { x: a.x, y: a.y, z: a.z + 3n }, cs.anchorPlane)
    })
    if (lit) problems.push(`${s}: light refused: ${lit}`)
    await page.waitForTimeout(1500)
    if (!(await page.locator('.flare-work').count())) problems.push(`${s}: no spinner while the work runs`)
    const box = await page.locator('.terrain-hotbar').first().boundingBox()
    await page.screenshot({ path: `${OUT}/hotbar-working-${s}.png` })
    if (box) await page.screenshot({ path: `${OUT}/hotbar-working-close-${s}.png`, clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: Math.min(size.w, box.width + 16), height: box.height + 16 } })
    await page.evaluate(async () => { (await import('/src/store/useFlares.ts')).putOutFlare() })
    await page.waitForTimeout(800)
    if (await page.locator('.flare-work').count()) problems.push(`${s}: the spinner stayed after the flare was put out`)
    await ctx.close()
  }
}

await browser.close()
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'ALL GOOD')
process.exit(problems.length ? 1 : 0)
