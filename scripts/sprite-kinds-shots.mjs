/**
 * sprite-kinds-shots.mjs: the CODEX's SPRITES with KINDS, before anything is seen and after a drifter and a visitor
 * are; then a visitor's card. A kind not seen must say nothing of itself. LOCAL, a throwaway key; every socket is
 * answered here, and nothing is sent anywhere.
 *
 *   node scripts/sprite-kinds-shots.mjs http://localhost:5341 <out dir> [tag]     (W=412 or W=1440 for one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'sprite-kinds', TAG = process.argv[4] ?? 'kinds'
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
  await openSprites()
  await shot('none')
  let said = await read()
  console.log(s, 'none', JSON.stringify(said))
  if (said.found.length !== 0 || said.dark.some((t) => t.trim() !== '')) { wrong++; console.log(s, 'WRONG: before anything is seen') }

  // A drifter and a visitor seen: the drifter is the DECK's vector resident, the visitor the first of this season found along a row.
  // BEFORE=1 (a branch without visitors): the drifter alone.
  const visitor = await page.evaluate(async () => {
    const { noteSpritesSeen } = await import('/src/store/spriteWatch.ts')
    let v = null
    try {
      const { visitorOf, seasonAt } = await import('/src/lib/sprites/visitor.ts')
      const p = seasonAt(980000)
      for (let i = 0; i < 400000 && !v; i++) v = visitorOf(0, p, 1152921504606852480n + BigInt(i) * 128n, 2305843009213698944n, 1729382256910270464n, 0)
    } catch { v = null }
    noteSpritesSeen(['0000000000000000000000000000000000000000000000000824104920108000:3', ...(v ? [v.id] : [])], Math.floor(Date.now() / 1000))
    return v ? v.id : null
  })
  const before = visitor === null
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
  await page.waitForTimeout(800)
  await openSprites()
  await shot('two')
  said = await read()
  console.log(s, 'two', JSON.stringify(said))
  // KINDS lists only families of two kinds or more: with none yet there is no section and no tile.
  if (!said.head && said.found.length + said.dark.length > 0) { wrong++; console.log(s, 'WRONG: kind tiles with no KINDS') }
  if (!before && said.head && said.found.length !== 2) { wrong++; console.log(s, `WRONG: ${said.found.length} kinds lit, not 2`) }
  await page.evaluate(() => [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('VISITORS'))?.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(600)
  await shot('visitors')
  if (before) { await ctx.close(); continue }
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
  await page.waitForTimeout(600)
  await page.evaluate(async (id) => (await import('/src/hud/spriteOffer.ts')).openSpriteCard(id), visitor)
  await page.waitForTimeout(1500)
  await shot('card')
  const card = await page.evaluate(() => document.querySelector('.spritecard')?.textContent ?? '')
  if (!/Visitor/.test(card) || !/Season/.test(card)) { wrong++; console.log(s, 'WRONG: the card does not say visitor and season') }
  await page.evaluate(() => { const d = document.querySelector('.spritecard__made'); if (d) d.open = true; document.querySelector('.spritecard__made')?.scrollIntoView({ block: 'start' }) })
  await page.waitForTimeout(600)
  await shot('card-made')
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} wrong` : 'kinds shown as found, and nothing said of what is not')
process.exit(wrong ? 1 : 0)
