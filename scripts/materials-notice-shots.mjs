/**
 * materials-notice-shots.mjs: the materials' blueprints as a player gets them. Three earned at one moment, and all eight:
 * the notice as it comes and at rest, turned away with its ✕, then the bag as the player opens it later, every one of
 * them marked NEW. In LOCAL with a throwaway key; every socket is answered here and every other host blocked.
 *
 *   node scripts/materials-notice-shots.mjs http://localhost:5341 <out dir> [tag]     (W=390 one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'materials-notice', TAG = process.argv[4] ?? 'notice'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let wrong = 0
for (const size of [{ w: 390, h: 844, touch: true }, { w: 1440, h: 900, touch: false }].filter((z) => !process.env.W || Number(process.env.W) === z.w)) {
  // Canopy glass and Cobaltine are in three of them; one of each ingredient is all eight.
  for (const [name, want, blocks] of [['three', 3, [14, 41]], ['eight', 8, [1, 40, 2, 41, 7, 42, 14, 8, 6, 10]]]) {
    const s = `${name}-${size.w}x${size.h}`
    const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
    await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => {
      if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
      ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
    })
    // A newer version goes live while the page is open (asked for at the end).
    let newer = false
    await ctx.route(/\/version\.json/, (r) => (newer ? r.fulfill({ json: { build: 'newer', minChainEpoch: 0 } }) : r.fulfill({ status: 404, body: '' })))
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
    // Somebody who plays already: every blueprint from before the materials is held and looked at.
    await page.evaluate(async () => {
      const g = await import('/src/lib/blueprint/gameBlueprint.ts'), { useCyberspace } = await import('/src/store/useCyberspace.ts'), { useItemsSeen } = await import('/src/store/useItemsSeen.ts'), { useBlueprints } = await import('/src/store/useBlueprints.ts')
      const all = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [i, 9]))
      for (const gift of g.GAME_GIFTS) await g.grantGiftIfDue(gift, useCyberspace.getState().identity.pubkey, all)
      const cards = useBlueprints.getState().cards
      useItemsSeen.getState().markKind('blueprints', cards.map((c) => ({ id: c.record.id, at: c.at })))
      ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
    })
    await page.waitForTimeout(2500)
    await page.evaluate(async (blocks) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; for (const id of blocks) t.getState().carry(id, 1) }, blocks)
    await page.locator('.bp-unlock').waitFor()
    await page.waitForTimeout(900)
    await shot('coming')
    await page.waitForTimeout(5000)
    await shot('rest')
    const plate = page.locator('.bp-unlock')
    await plate.screenshot({ path: `${OUT}/${TAG}-plate-${s}.png` })
    console.log(s, 'words', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.bp-unlock__kicker, .bp-unlock__name, .bp-unlock__open')].map((e) => e.getAttribute('aria-label') ?? e.textContent))))
    await page.locator('.bp-unlock__close').click()
    await page.waitForTimeout(800)
    console.log(s, 'notices left', await page.locator('.bp-unlock').count())
    await shot('away')
    await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
    await page.waitForTimeout(1500)
    await shot('bag')
    const read = () => page.evaluate(async () => {
      const cards = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.map((c) => c.rowKey), seen = (await import('/src/store/useItemsSeen.ts')).useItemsSeen.getState().seen, { isNewBlueprint } = await import('/src/lib/itemsSeen.ts')
      return { cards: cards.length, isNew: (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.filter((c) => isNewBlueprint(seen, c)).length }
    })
    const held = await read()
    await page.locator('.terrain-sheet__tab', { hasText: 'BLUEPRINTS' }).first().click({ force: true })
    await page.waitForTimeout(1500)
    if (!(await page.locator('[data-blueprint]').count())) { await page.locator('button', { hasText: /^\s*ALL\b/ }).first().click({ force: true }).catch(() => {}); await page.waitForTimeout(1200) }
    await shot('list')
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-blueprint]')].map((r) => ({ at: r.getAttribute('data-blueprint').split('/').pop(), text: r.textContent.slice(0, 60), isNew: /\bNEW\b/.test(r.textContent) || !!r.querySelector('[class*="new"]') })))
    console.log(s, JSON.stringify(held), JSON.stringify(rows))
    const first = rows.slice(0, want)
    const mine = first.filter((r) => /game:(hullplate|hullplate-bulk|chromeblade|darkglass|strut|coil|thruster|lens)$/.test(r.at))
    if (mine.length !== want || mine.some((r) => !r.isNew)) { wrong++; console.log(s, `WRONG: ${mine.length} of ${want} listed first, ${mine.filter((r) => r.isNew).length} NEW`) }
    await page.evaluate(() => { const r = [...document.querySelectorAll('[data-blueprint]')]; r[r.length - 1]?.scrollIntoView({ block: 'end' }) })
    await page.waitForTimeout(500)
    await shot('list-end')
    if (name === 'three') {
      await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
      newer = true
      const from = Date.now()
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await page.locator('.hyperbar--version').waitFor({ timeout: 30_000 }).then(() => console.log(s, 'an open page, looked at again, is told of the new version after', Date.now() - from, 'ms'), () => { wrong++; console.log(s, 'WRONG: no word of the new version') })
      await page.waitForTimeout(500)
      await shot('newer')
    }
    await ctx.close()
  }
}
await browser.close()
console.log(wrong ? `${wrong} wrong` : 'all listed and NEW')
process.exit(wrong ? 1 : 0)
