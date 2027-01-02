/**
 * my-designs-sync-shots.mjs: MY DESIGNS with a design made on another device (owner, 2027-01-01: "I have 3 blueprints I
 * designed, but I designed them on another device I think, but they don't show up under 'My Designs' even though the
 * author is 'by you'"), at 412x915 and 1440x900.
 *
 * A throwaway key in LOCAL. Two designs are sealed with it: "Sky Shrine" kept here as made on this device, and
 * "Snowman" signed and NOT kept, as if made on another device. The relay's answer to store/designsSync.ts
 * readOwnDesigns is stubbed with both records and one signed by a stranger: MY DESIGNS must list Snowman and Sky Shrine
 * once each, both "by you", and never the stranger's. The bag is opened as a person does: I on a wide screen, the menu's
 * ITEMS › BLUEPRINTS on a phone; then the BLUEPRINTS tab's MY DESIGNS. Every socket is answered here; nothing is sent.
 *
 * Usage: start the dev server, then node scripts/my-designs-sync-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { finalizeEvent, generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/my-designs-sync-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(180_000)
  page.on('pageerror', (e) => { console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  // A stranger's signature, made here in Node: their record must never be listed as yours.
  const strangerKey = generateSecretKey()
  await page.exposeFunction('strangerSign', (t) => finalizeEvent(t, strangerKey))
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 12; i++) { const ok = await page.evaluate(() => import('/src/store/useTutorial.ts').then(() => true, () => false)).catch(() => false); if (ok) break; await page.waitForTimeout(5000) }
  await page.waitForTimeout(2000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  })
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(async () => { const B = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState(); return !!B.loadedFor })) break
    await page.waitForTimeout(1000)
  }
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  // The designs: one made here, one made "elsewhere" (signed by this key, never kept), one by a stranger. The relay's answer stubbed.
  const setUp = await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const me = cs.getState().identity.pubkey
    const { makeBlueprint, makerSecret } = await import('/src/lib/blueprint/make.ts'), { blockKind } = await import('/src/lib/terrain/blocks.ts')
    const B = (await import('/src/store/useBlueprints.ts')).useBlueprints
    const ids = []; for (let id = 1; id < 60 && ids.length < 5; id++) if (blockKind(id)) ids.push(id)
    const seal = async (title, shift, sign) => {
      const cells = new Uint16Array(18); for (let i = 0; i < 18; i++) cells[i] = ids[(i + shift) % ids.length]
      const arrangement = { size: [3, 2, 3], cells }
      const made = await makeBlueprint({ arrangement, shown: (i) => i % 3 !== 0, title, prize: { type: 'sno', payload: {} }, reveal: 'hidden', lock: 'standard' }, sign)
      return { ...made, arrangement }
    }
    const mySign = (t) => cs.getState().signEvent(t)
    const here = await seal('Sky Shrine', 0, mySign)
    B.getState().addMade({ lookup: here.lookup, record: here.record, secret: makerSecret(here.arrangement, here.key), prizeKind: 'sno', published: true })
    const elsewhere = await seal('Snowman', 2, mySign)
    const stranger = await seal('Not Yours', 4, (t) => window.strangerSign(t))
    const d = await import('/src/store/designsSync.ts')
    d.setDesignsDeps({ live: () => true, query: async () => [here.record, elsewhere.record, stranger.record] })
    const changed = await d.readOwnDesigns(me, true)
    d.setDesignsDeps({ live: () => cs.getState().live, query: async () => [] })
    return { changed, held: B.getState().cards.filter((c) => c.source !== 'game').map((c) => ({ title: c.record.tags.find((t) => t[0] === 'title')?.[1], source: c.source, mine: c.record.pubkey === me })) }
  }).catch((e) => ({ error: String(e) }))
  console.log(`[${name}] set up: ${JSON.stringify(setUp)}`)
  if (setUp.error) { check(name, 'designs set up', false, setUp.error); await ctx.close(); continue }
  check(name, 'the relay\'s answer added one card: Snowman, made elsewhere', setUp.changed === 1)
  await page.waitForTimeout(1200)
  const shot = async (id) => page.screenshot({ path: `${OUT}/${name}-${id}.png`, timeout: 90000 })

  // Into the bag as a person: I on a wide screen; on a phone the menu (Show panels), then ITEMS' BLUEPRINTS button.
  const clicked = []
  if (name === '1440x900') {
    await page.keyboard.press('KeyI')
    clicked.push('I')
    await page.waitForTimeout(1200)
  } else {
    const menu = page.getByRole('button', { name: 'Show panels' }).first()
    if (await menu.count()) { await menu.click(); clicked.push('Show panels'); await page.waitForTimeout(1200) }
    const bp = page.locator('button', { hasText: /^\s*BLUEPRINTS · \d+\s*$/ }).first()
    if (await bp.count()) { await bp.scrollIntoViewIfNeeded().catch(() => {}); await shot('0-menu-items'); await bp.click(); clicked.push(await bp.textContent().catch(() => 'BLUEPRINTS')); await page.waitForTimeout(1500) }
  }
  let open = await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().sheet)
  check(name, `the bag opened by hand (${clicked.join(' > ')})`, open)
  if (!open) { await page.evaluate(async () => (await import('/src/terrain/openBag.ts')).openBagOn('blueprints')); await page.waitForTimeout(1200) }
  // A desktop page may hold the mouse (its clicks go to the drawn cursor, hooks/virtualCursor.ts): freed as the browser's Esc does.
  console.log(`[${name}] pointer lock: ${await page.evaluate(() => !!document.pointerLockElement)}`)
  await page.evaluate(() => { try { document.exitPointerLock() } catch { /* none */ } })
  await page.waitForTimeout(300)
  await shot('0-bag-open')
  const sheet = await page.evaluate(() => ({ sheets: document.querySelectorAll('.terrain-sheet').length, tabs: [...document.querySelectorAll('.terrain-sheet__tab')].map((b) => `${b.getAttribute('data-tab')}:${(b.textContent ?? '').trim()}:${b.getAttribute('aria-selected')}`) }))
  console.log(`[${name}] bag: ${JSON.stringify(sheet)}`)
  const tab = page.locator('.terrain-sheet__tab[data-tab=blueprints]').first()
  if (await tab.count()) {
    const over = await tab.boundingBox().then((b) => (b ? page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${String(e.className).slice(0, 50)}` : 'nothing' }, [b.x + b.width / 2, b.y + b.height / 2]) : 'no box'))
    console.log(`[${name}] on top of the BLUEPRINTS tab: ${over}`)
    await tab.click({ timeout: 15_000 }).then(() => clicked.push('BLUEPRINTS tab'), (e) => console.log(`[${name}] BLUEPRINTS tab not clicked: ${e.message.split('\n').slice(0, 4).join(' | ')}`))
    await page.waitForTimeout(1000)
  }
  const words = await page.evaluate(() => [...document.querySelectorAll('.terrain-sheet button')].map((b) => (b.textContent ?? '').trim()).filter((t) => /^(TOOLS|VEHICLES|MATERIALS|SHARDS|OBTAINED|MY DESIGNS|BUILT|ARCHIVED) \d+$/.test(t)))
  console.log(`[${name}] list tabs: ${JSON.stringify(words)}`)
  const mineTab = page.locator('.terrain-sheet button', { hasText: /^\s*MY DESIGNS \d+\s*$/ }).first()
  const mineWords = ((await mineTab.textContent().catch(() => '')) ?? '').trim()
  check(name, 'MY DESIGNS counts both, once each', mineWords === 'MY DESIGNS 2', mineWords)
  if (!mineWords) { check(name, 'MY DESIGNS tab found', false); await shot('1-my-designs'); await ctx.close(); continue }
  await mineTab.click({ timeout: 15_000 }); clicked.push(mineWords)
  await page.waitForTimeout(1500)
  const rows = await page.evaluate(() => [...document.querySelectorAll('.bp-row')].filter((li) => li.offsetParent !== null).map((li) => ({ name: li.querySelector('.item__name')?.textContent, by: li.querySelector('.held__src')?.textContent })))
  console.log(`[${name}] MY DESIGNS rows: ${JSON.stringify(rows)}`)
  check(name, 'Snowman (made elsewhere) and Sky Shrine, both by you, nothing else', rows.length === 2 && rows.some((r) => r.name === 'Snowman') && rows.some((r) => r.name === 'Sky Shrine') && rows.every((r) => /by you/.test(r.by ?? '')), JSON.stringify(rows))
  console.log(`[${name}] clicked: ${clicked.join(' > ')}`)
  await shot('1-my-designs')
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} problem(s)` : 'no problems')
process.exit(bad ? 1 : 0)
