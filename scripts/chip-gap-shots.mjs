/**
 * chip-gap-shots.mjs - the top chip row's place from the top of the screen (owner, 2027-01-01: "chips have a gap
 * between the top row and top of screen. make it what it was before"), in TERRAIN walking, in flight (MAIN, out of
 * TERRAIN) and in a ship's seat, at the owner's size (832x1000), 412x915 and 1440x900.
 *
 *   node scripts/chip-gap-shots.mjs <app address> <out folder> [tag]
 *   Env: SIZES=832x1000,412x915,1440x900 (the default); NAMED=1 also places a Region Marker and measures with its name
 *   shown (only where the Marker exists).
 *
 * Writes <tag>-<size>-<view>.png and top.txt: the CHAIN chip's top, the stack's top, and whether the Marker's line is
 * drawn. Nothing reaches a relay: every other host is refused and every socket is answered here. A throwaway key.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const BASE = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/chip-gap-shots'
const TAG = process.argv[4] ?? 'x'
const NAMED = process.env.NAMED === '1'
mkdirSync(OUT, { recursive: true })
const SIZES = (process.env.SIZES ? process.env.SIZES.split(',') : ['832x1000', '412x915', '1440x900'])
  .map((n) => { const [w, h] = n.split('x').map(Number); return { name: n, w, h, touch: !(w >= 1200 && h >= 700) } })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const lines = []
const say = (l) => { console.log(l); lines.push(l) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click(); for (let i = 0; i < 6; i++) document.querySelector('.bp-unlock__close')?.click() }).catch(() => {})
  const measure = async (view) => {
    await dismiss()
    await page.waitForTimeout(1500)
    const m = await page.evaluate(() => {
      const top = (q) => { const e = document.querySelector(q); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().top * 10) / 10 : null }
      const line = document.querySelector('.markerline')
      return { chain: top('.instruments .explorer__toggle'), stack: top('.instruments'), markerLine: line ? Math.round(line.getBoundingClientRect().height) : null, name: document.querySelector('.statchip--marker')?.textContent ?? null }
    })
    say(`${TAG} ${size.name} ${view}: CHAIN top ${m.chain}, stack top ${m.stack}, marker line ${m.markerLine === null ? 'none' : `${m.markerLine}px`}${m.name ? ` (${m.name})` : ''}`)
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() }).catch(() => {})
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-${view}.png`, timeout: 180_000 })
    await page.evaluate(() => { for (const a of document.getAnimations()) a.play() }).catch(() => {})
  }
  await page.goto(`${BASE}?ship=1${NAMED ? '&marker=3' : ''}`)
  await page.waitForTimeout(12000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(1500)
  // Flight: MAIN, out of TERRAIN.
  await measure('flight')
  // TERRAIN, walking.
  await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
  })
  await page.waitForTimeout(5000)
  await measure('walk')
  if (NAMED) {
    const placed = await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      const m = await import('/src/store/useMarkers.ts')
      const db = await import('/src/lib/terrain/terrainDb.ts')
      const s = t.terrainSession
      const w = t.offsetOf(s, t.headNow())
      const o = s.world.origin
      const r = m.beginMarkerPlacing({ x: o.x + BigInt(Math.round(w[0]) + 2), y: o.y + BigInt(w[1] - 1), z: o.z + BigInt(Math.round(w[2])) }, s.plane, t.headNow(), db.markersHeld(t.useTerrain.getState().inventory))
      return r ?? 'open'
    }).catch((e) => `no Marker: ${e.message}`)
    if (placed === 'open') {
      await page.locator('.markerform__title').fill('Quiet Stacks').catch(() => {})
      await page.locator('.markerform__go').click().catch(() => {})
      await page.evaluate(async () => {
        const m = await import('/src/store/useMarkers.ts')
        for (let i = 0; i < 600 && !m.useMarkers.getState().seen; i++) await new Promise((r) => setTimeout(r, 100))
      })
      await page.waitForTimeout(3000)
      await measure('walk-named')
    } else say(`${TAG} ${size.name}: ${placed}`)
  }
  // A ship's seat: the Brawler (?ship=1 on a preview or localhost).
  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    const s = (await import('/src/store/useShip.ts')).useShip
    const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
    if (i < 0) return 'no Brawler on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 9000))
    return s.getState().seated?.id ?? 'not seated'
  }).catch((e) => `no seat: ${e.message}`)
  say(`${TAG} ${size.name} seat: ${sat}`)
  await measure('seat')
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/top-${TAG}.txt`, lines.join('\n') + '\n')
