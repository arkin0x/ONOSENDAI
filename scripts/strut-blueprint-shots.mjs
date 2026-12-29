/**
 * strut-blueprint-shots.mjs: how a Strut (67) reads on a blueprint's EXAMINE sheet, on the two cards that use it: the
 * Ammo Can's (a Strut handle on a Hullplate) and the Sailfin's. At a phone (390x844) and a desktop (1440x900): the
 * whole screen with the isometric drawings in view, the isometric panel close, and the six views close.
 *
 * Nothing reaches a relay: every non-localhost request is refused and every socket is answered here; LOCAL is set
 * before load, with a throwaway key. Nothing is published.
 *
 * Usage: start the dev server, then node scripts/strut-blueprint-shots.mjs [http://localhost:5367/] [out dir] [tag]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5367/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/strut-blueprint'
const TAG = process.argv[4] ?? 'now'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ name: '390x844', w: 390, h: 844, touch: true }, { name: '1440x900', w: 1440, h: 900, touch: false }]
const CARDS = ['ammo-can', 'sailfin']
const problems = []
let sent = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: size.touch ? 2 : 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1`)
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

  for (const which of CARDS) {
    const made = await page.evaluate(async ([pk, which]) => {
      const { useBlueprints } = await import('/src/store/useBlueprints.ts')
      await useBlueprints.getState().load(pk)
      const g = await import('/src/lib/blueprint/gameBlueprint.ts')
      const gift = which === 'ammo-can' ? g.AMMO_CAN_GIFT : g.SHIP_GIFTS.find((x) => x.prize.type === 'tool' && x.prize.ship === which)
      if (!gift) return { err: `no ${which} gift` }
      const rowKey = `${pk}/${gift.cardId}`
      if (!useBlueprints.getState().cards.some((c) => c.rowKey === rowKey)) {
        const views = await gift.draw()
        useBlueprints.getState().addGame({ lookup: gift.lookup, record: await g.giftRecord(gift, views) })
      }
      const U = await import('/src/store/blueprintUnlock.ts')
      U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey)))
      return { rowKey }
    }, [pk, which])
    if (made.err) { problems.push(`${size.name}: ${made.err}`); continue }
    await page.waitForTimeout(1500)
    await page.evaluate(async () => { const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey))) })
    await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, made.rowKey)
    await page.waitForTimeout(1200)
    const said = await page.evaluate(async (rowKey) => {
      const sel = `li[data-blueprint="${CSS.escape(rowKey)}"]`
      const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
      if (!document.querySelector(sel)) tab?.click()
      await new Promise((r) => setTimeout(r, 800))
      const held = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*OBTAINED/.test(b.textContent ?? ''))
      if (!document.querySelector(sel)) held?.click()
      await new Promise((r) => setTimeout(r, 800))
      const row = document.querySelector(sel)
      if (!row) return { err: 'no row' }
      row.scrollIntoView({ block: 'center' })
      let ex = [...row.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
      if (!ex) { [...row.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
      if (!ex) return { err: 'no EXAMINE' }
      ex.click()
      return {}
    }, made.rowKey)
    if (said.err) { problems.push(`${size.name} ${which}: ${said.err}`); continue }
    await page.waitForTimeout(1500)
    // The MAKER view: every block shown, as the owner's screenshot.
    await page.evaluate(() => { [...document.querySelectorAll('.bp-ex__asbtn')].find((b) => /MAKER/.test(b.textContent ?? ''))?.click() })
    await page.waitForTimeout(600)
    await page.evaluate(() => document.querySelector('.bp-ex__panel--iso')?.scrollIntoView({ block: 'center', inline: 'center' }))
    await page.waitForTimeout(5000)
    const name = (part) => `${OUT}/${TAG}-${which}-${part}-${size.name}.png`
    await page.screenshot({ path: name('screen') })
    // The drawings themselves, read off their canvases at full size: the isometric view, the one from the opposite
    // corner, and the first of the six views.
    const pics = await page.evaluate(() => [
      ...[...document.querySelectorAll('.bp-ex__panel--iso canvas')].slice(0, 2),
      ...[...document.querySelectorAll('.bp-ex__panel--views canvas')].slice(0, 1),
    ].map((c) => c.toDataURL('image/png')))
    if (pics.length < 3) problems.push(`${size.name} ${which}: ${pics.length} drawings`)
    pics.forEach((url, i) => writeFileSync(name(['iso', 'iso-back', 'view-sun'][i]), Buffer.from(url.split(',')[1], 'base64')))
    console.log(`${size.name} ${which} done`)
    await page.keyboard.press('Escape'); await page.waitForTimeout(500)
    await page.keyboard.press('Escape'); await page.waitForTimeout(500)
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered here: ${sent}`)
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'shots done')
process.exit(problems.length ? 1 : 0)
