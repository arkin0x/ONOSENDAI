/**
 * blueprint-buttons-shots.mjs: a blueprint row's buttons in the BAG (owner, 2026-12-25: "the ACTIONS button on
 * blueprints. i dont like it. id rather have proper buttons always shown for what is available. i like the buttons on
 * saved chunks and places"), at 412x915, 1440x900 and 915x412: OBTAINED with the game's own, MY DESIGNS with one made
 * here, ARCHIVED with one filed away, and at a phone's width an ACTIONS button opened where there is one. Then SAVED's
 * PLACES with two places, for its TARGET, GLYPH and VIEW. For each row it prints its buttons' words, whether every button
 * stands in one line, whether a word is cut, and the row's height before and after PIN, so nothing moves.
 * In LOCAL with a throwaway key; every socket is answered here, and nothing is sent anywhere.
 *
 * Usage: start the dev server, then node scripts/blueprint-buttons-shots.mjs [http://localhost:5311/] [out dir]
 * ONLY=412x915 for one size; PART=rows,line,saved for some of it.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/blueprint-buttons-shots'
const PARTS = (process.env.PART ?? 'rows,line,saved').split(',')
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '915x412', viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '740x360', viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '320x640', viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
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
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 12; i++) { const ok = await page.evaluate(() => import('/src/store/useTutorial.ts').then(() => true, () => false)).catch(() => false); if (ok) break; await page.waitForTimeout(5000) }
  await page.waitForTimeout(2000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  })
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).terrainSession; return !!s && s.kept === 'ready' && s.world.slots.length > 0 })) break
    await page.waitForTimeout(1000)
  }
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  // The game's own tools (no ship), one made here, and one made here and filed away.
  const keys = await page.evaluate(async () => {
    const g = await import('/src/lib/blueprint/gameBlueprint.ts'), me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    const pic = async () => ({ iso: 'data:image/png;base64,iVBORw0KGgo=' })
    for (const gift of g.GAME_GIFTS) await g.grantGiftReward(gift, me, pic)
    ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
    const { makeBlueprint } = await import('/src/lib/blueprint/make.ts'), { blockKind } = await import('/src/lib/terrain/blocks.ts')
    const B = (await import('/src/store/useBlueprints.ts')).useBlueprints
    const ids = []; for (let id = 1; id < 60 && ids.length < 5; id++) if (blockKind(id)) ids.push(id)
    const one = async (title, shift) => {
      const cells = new Uint16Array(18); for (let i = 0; i < 18; i++) cells[i] = ids[(i + shift) % ids.length]
      const made = await makeBlueprint({ arrangement: { size: [3, 2, 3], cells }, shown: () => true, title, prize: { type: 'sno', payload: {} }, reveal: 'hidden', lock: 'standard' }, async (t) => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().signEvent(t))
      return B.getState().addMade({ lookup: made.lookup, record: made.record, prizeKind: 'sno' }).rowKey
    }
    const mine = await one('Sky Shrine', 0), filed = await one('Low Gate', 2)
    B.getState().archive(filed, true)
    return { mine, filed }
  }).catch((e) => ({ error: String(e) }))
  if (keys.error) { check(name, 'blueprints set up', false, keys.error); await ctx.close(); continue }
  await page.waitForTimeout(1500)
  const shot = async (id) => page.screenshot({ path: `${OUT}/${name}-${id}.png`, timeout: 90000 })
  const list = async (which) => { await page.evaluate(async (which) => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ sheet: true }); (await import('/src/terrain/bagOpen.ts')).useBagOpen.setState({ tab: 'blueprints', blueprintsList: which }) }, which); await page.waitForTimeout(1500) }
  /** Each blueprint row: its buttons' words, whether they stand in one line, any word cut, the row's height and where its buttons are. */
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.bp-row')].map((li) => {
    const bs = [...li.querySelectorAll('button')].filter((b) => b.offsetParent !== null)
    const tops = new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top)))
    const cut = bs.filter((b) => b.scrollWidth > b.clientWidth + 1 || [...b.querySelectorAll('span')].some((s) => s.scrollWidth > s.clientWidth + 1)).map((b) => b.textContent)
    const r = li.getBoundingClientRect()
    return { name: li.querySelector('.item__name')?.textContent, buttons: bs.map((b) => b.textContent.trim()), oneLine: tops.size <= 1, cut, h: Math.round(r.height), w: Math.round(r.width), sizes: bs.map((b) => `${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`) }
  }))
  if (PARTS.includes('rows')) {
  for (const [which, id] of [['held', '1-obtained'], ['mine', '2-my-designs'], ['archived', '3-archived']]) {
    await list(which)
    const r = await rows()
    console.log(`[${name}] ${which}: ${JSON.stringify(r)}`)
    await shot(id)
    check(name, `${which}: no word cut on a button`, r.every((x) => !x.cut.length), JSON.stringify(r.filter((x) => x.cut.length)))
  }
  // An ACTIONS button opened, where there is one (today's phone).
  await list('mine')
  const toggle = page.locator('.bp-row [id$=-toggle]').first()
  if (await toggle.count()) { await toggle.click(); await page.waitForTimeout(700); console.log(`[${name}] actions open: ${JSON.stringify(await rows())}`); await shot('4-actions-open') }
  // PIN and UNPIN on the made one: the row keeps its height and its buttons stay where they were.
  const pinBtn = page.locator('.bp-row', { hasText: 'Sky Shrine' }).locator('button', { hasText: /^\s*PIN\s*$/ }).first()
  if (await pinBtn.count()) {
    const before = (await rows()).find((x) => x.name === 'Sky Shrine')
    await pinBtn.click(); await page.waitForTimeout(700)
    const after = (await rows()).find((x) => x.name === 'Sky Shrine')
    await shot('5-pinned')
    check(name, 'PIN: the row keeps its height and its buttons their sizes', !!before && !!after && before.h === after.h && before.sizes.join() === after.sizes.join(), JSON.stringify({ before, after }))
    await page.locator('.bp-row', { hasText: 'Sky Shrine' }).locator('button', { hasText: /UNPIN/ }).first().click().catch(() => {})
    await page.waitForTimeout(500)
  }
  }
  if (PARTS.includes('line')) {
  // EQUIP and PLACE over each tab's list: nothing picked, then a row picked. The list's first row must not move.
  await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), me = cs.identity.pubkey
    const { messageInnerTemplate } = await import('/src/lib/hidden.ts')
    const inv = (await import('/src/store/useInventory.ts')).useInventory
    const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4 }
    const items = {}
    for (const [i, text] of ['Meet me at the old gate', 'The key is under the third stone'].entries()) {
      const ev = await cs.signEvent(messageInnerTemplate(text, { x: 1n, y: 2n, z: 3n }, 0, 1766000000 + i))
      items[ev.id] = { rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type: 'message', name: text, event: ev, author: me, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Crate' }, at: 1766000000 + i, text }
    }
    inv.setState({ items: { ...inv.getState().items, ...items } })
  }).catch((e) => console.log(`[${name}] items: ${e}`))
  const firstRowTop = () => page.evaluate(() => { const r = document.querySelector('.terrain-sheet__body li'); return r ? Math.round(r.getBoundingClientRect().top) : null })
  const line = () => page.evaluate(() => [...document.querySelectorAll('.bagpick button')].map((b) => `${b.textContent}${b.disabled ? ' (off)' : ''}`))
  for (const [tab, extra, id, rowSel] of [['blueprints', { blueprintsList: 'mine' }, '7-blueprints', '.bp-row'], ['items', { itemsChip: 'loot' }, '8-items', '.held__row'], ['shards', { source: 'mine' }, '9-shards', '.bagshard__hit:not([disabled])']]) {
    await page.evaluate(async ([tab, extra]) => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ sheet: true }); const b = (await import('/src/terrain/bagOpen.ts')).useBagOpen; b.setState({ tab, pick: null, ...extra }) }, [tab, extra])
    await page.waitForTimeout(1500)
    // Three shards in the workshop once SHARDS has read it (it reads the library when shown), so it has tiles to pick.
    if (tab === 'shards') {
      await page.evaluate(async () => {
        const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
        // A real model to draw: the Quarry Charge's, under three names.
        const model = await (await import('/src/lib/blueprint/quarryModel.ts')).quarryModel()
        if (model) ws.setState({ shards: [...ws.getState().shards, ...['Lantern', 'Torch', 'Silver Key'].map((n, i) => ({ ...model, id: `shot-${i}`, name: n, updatedAt: Date.now() - i }))] })
      })
      await page.waitForTimeout(1200)
    }
    const t0 = await firstRowTop(), l0 = await line()
    await shot(`${id}-nothing-picked`)
    const row = page.locator(`.terrain-sheet__body ${rowSel}`).first()
    if (await row.count()) {
      await row.click({ position: { x: 6, y: 6 } }).catch((e) => console.log(`[${name}] ${tab} tap: ${e.message.split('\n')[0]}`))
      await page.waitForTimeout(900)
      // A shard's tap equips it and may close the bag: opened again on SHARDS, the shard still picked for PLACE.
      if (!(await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().sheet))) {
        await page.evaluate(async ([tab, extra]) => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ sheet: true }); (await import('/src/terrain/bagOpen.ts')).useBagOpen.setState({ tab, ...extra }) }, [tab, extra])
        await page.waitForTimeout(1500)
      }
    }
    const t1 = await firstRowTop(), l1 = await line()
    console.log(`[${name}] ${tab}: nothing picked ${JSON.stringify(l0)}, picked ${JSON.stringify(l1)}, first row ${t0} -> ${t1}`)
    await shot(`${id}-picked`)
    check(name, `${tab}: the list does not move when a row is picked`, t0 === t1, `${t0} -> ${t1}`)
    await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).useBagOpen.setState({ pick: null }))
  }
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.setState({ sheet: false }))
  await page.waitForTimeout(600)
  }
  if (PARTS.includes('saved')) {
  // SAVED's PLACES: two places, the buttons the owner likes.
  await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const st = (await import('/src/store/useStarred.ts')).useStarred
    for (const [dx, dz, nick] of [[900n, 2600n, 'THE WELL'], [-4000n, 700n, 'NORTH GATE']]) {
      const p = { x: cs.position.x + dx, y: cs.position.y, z: cs.position.z + dz }, input = `${p.x}, ${p.y}, ${p.z}`
      st.getState().add({ position: p, plane: cs.headPlane, label: input, input }, 0)
      const made = st.getState().places.find((q) => q.input === input)
      if (made) st.getState().rename(made, nick)
    }
    ;(await import('/src/terrain/savedChunksUi.ts')).openSaved('places')
  })
  await page.waitForTimeout(1800)
  console.log(`[${name}] places: ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.saved-item')].map((li) => [...li.querySelectorAll('.saved-acts > button')].map((b) => `${b.textContent} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`))))}`)
  await shot('6-saved-places')
  }
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} problem(s)` : 'no problems')
process.exit(bad ? 1 : 0)
