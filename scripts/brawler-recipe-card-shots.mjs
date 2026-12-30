/**
 * brawler-recipe-card-shots.mjs: the Brawler's blueprint (lib/ships/brawlerRecipe.ts, 11 wide, 5 high, 12 long; owner,
 * 2026-12-29) on its in-game cards at a phone (390x844) and a desktop (1440x900): the NEW BLUEPRINT card as it comes up,
 * its row in the bag's BLUEPRINTS, and its EXAMINE sheet with the pictures drawn from the recipe. Each card's box is
 * measured: it must stay on the screen.
 *
 * Nothing reaches a relay: every non-localhost request is refused and every socket is answered here; LOCAL is set
 * before load, with a throwaway key. Nothing is published.
 *
 * Usage: start the dev server, then node scripts/brawler-recipe-card-shots.mjs [http://localhost:5343/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5343/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-recipe-card'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ name: '390x844', w: 390, h: 844, touch: true }, { name: '1440x900', w: 1440, h: 900, touch: false }]
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = (name) => page.screenshot({ path: `${OUT}/s1-recipe-v3-card-${name}-${size.name}.png` })
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(9000)
  if (await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().live)) throw new Error('not LOCAL: stopping')
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)

  // The Brawler's card made from its gift (its pictures drawn from the recipe), saved, and raised as found.
  const made = await page.evaluate(async (pk) => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    await useBlueprints.getState().load(pk)
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const gift = g.SHIP_GIFTS.find((x) => x.prize.type === 'tool' && x.prize.ship === 'brawler')
    if (!gift) return { err: 'no Brawler gift' }
    const views = await gift.draw()
    useBlueprints.getState().addGame({ lookup: gift.lookup, record: await g.giftRecord(gift, views) })
    const rowKey = `${pk}/${gift.cardId}`
    const U = await import('/src/store/blueprintUnlock.ts')
    U.raiseBlueprintUnlock({ rowKey, owner: pk, found: gift.found })
    const { readRecord } = await import('/src/lib/blueprint/format.ts')
    const card = useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)
    return { rowKey, size: card ? readRecord(card.record).sheet.arrangement?.size ?? null : null, views: Object.keys(views ?? {}) }
  }, pk)
  console.log(`${size.name} made: ${JSON.stringify(made)}`)
  if (made.err) { problems.push(`${size.name}: ${made.err}`); await ctx.close(); continue }
  await page.waitForTimeout(3000)
  const up = await page.evaluate(() => { const e = document.querySelector('.bp-unlock'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round) })
  console.log(`${size.name} unlock card: ${JSON.stringify(up)}`)
  if (!up) problems.push(`${size.name}: no NEW BLUEPRINT card`)
  else if (up[0] < 0 || up[1] < 0 || up[2] > size.w || up[3] > size.h) problems.push(`${size.name}: card off the screen ${up}`)
  await shot('1-new')
  await page.evaluate(async () => { const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey))) })

  // Its row in the bag's BLUEPRINTS, then its EXAMINE sheet.
  await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, made.rowKey)
  await page.waitForTimeout(1200)
  await page.evaluate(async (rowKey) => {
    const sel = `li[data-blueprint="${CSS.escape(rowKey)}"]`
    const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
    if (!document.querySelector(sel)) tab?.click()
    await new Promise((r) => setTimeout(r, 800))
    const held = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*OBTAINED/.test(b.textContent ?? ''))
    if (!document.querySelector(sel)) held?.click()
    await new Promise((r) => setTimeout(r, 800))
    document.querySelector(sel)?.scrollIntoView({ block: 'center' })
  }, made.rowKey)
  await page.waitForTimeout(1500)
  await shot('2-row')
  const said = await page.evaluate(async (rowKey) => {
    const row = document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)
    if (!row) return { err: 'no row' }
    let ex = [...row.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
    if (!ex) { [...row.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
    if (!ex) return { err: 'no EXAMINE' }
    ex.click()
    return {}
  }, made.rowKey)
  await page.waitForTimeout(2500)
  const sheet = await page.evaluate(() => {
    const pics = [...document.querySelectorAll('.bp-ex__pic')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] })
    return { pics }
  })
  console.log(`${size.name} examine: ${JSON.stringify(said)} ${JSON.stringify(sheet)}`)
  if (said.err) problems.push(`${size.name}: ${said.err}`)
  await shot('3-examine')
  const scrolled = await page.evaluate(() => { const f = document.querySelector('.bp-ex__frames'); if (!f) return false; f.scrollIntoView({ block: 'center' }); return true })
  if (scrolled) { await page.waitForTimeout(600); await shot('4-examine-pictures') }
  await ctx.close()
}
await browser.close()
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'card checks passed')
process.exit(problems.length ? 1 : 0)
