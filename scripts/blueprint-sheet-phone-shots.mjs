/**
 * blueprint-sheet-phone-shots.mjs: the blueprint sheet (EXAMINE) on a phone, at 390x844 and 320x568, for three
 * blueprints: a ship's (the first of the game's ship blueprints), the game's smallest, and one made here with some
 * blocks hidden (a made-up arrangement, signed with the throwaway key and kept in this browser only).
 * For each it prints where the parts list stands (which panel, under PRIZE and over the stamp), whether the first panel
 * needs scrolling down, whether a part's tile, name or count is cut, the tiles in a row, and what the list says is
 * shown and hidden (numbers left out), and takes a picture. EXPECT=first checks the phone layout with the list in the
 * first panel.
 * In LOCAL with a throwaway key; every socket is answered here.
 *
 * Usage: start the dev server, then node scripts/blueprint-sheet-phone-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/blueprint-sheet-phone-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '320x568', viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 12; i++) { const ok = await page.evaluate(() => import('/src/store/useTutorial.ts').then(() => true, () => false)).catch(() => false); if (ok) break; await page.waitForTimeout(5000) }
  await page.waitForTimeout(2000)
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode()
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  })
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).terrainSession; return !!s && s.kept === 'ready' && s.world.slots.length > 0 })) break
    await page.waitForTimeout(1000)
  }
  // The game's own blueprints with a stand-in for the prize's picture, and one made here with every third block hidden.
  const keys = await page.evaluate(async () => {
    const g = await import('/src/lib/blueprint/gameBlueprint.ts'), me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    const pic = async () => ({ iso: 'data:image/png;base64,iVBORw0KGgo=' })
    for (const gift of [...g.GAME_GIFTS, ...g.SHIP_GIFTS]) await g.grantGiftReward(gift, me, pic)
    const u = (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock
    u.setState({ queue: [] })
    const { makeBlueprint } = await import('/src/lib/blueprint/make.ts'), { blockKind } = await import('/src/lib/terrain/blocks.ts')
    const ids = []; for (let id = 1; id < 60 && ids.length < 5; id++) if (blockKind(id)) ids.push(id)
    const cells = new Uint16Array(18); for (let i = 0; i < 18; i++) cells[i] = ids[i % ids.length]
    const made = await makeBlueprint({ arrangement: { size: [3, 2, 3], cells }, shown: (i) => i % 3 !== 0, title: 'Test piece', prize: { type: 'sno', payload: {} }, reveal: 'hidden', lock: 'standard' }, async (t) => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().signEvent(t)).catch((e) => ({ refused: String(e) }))
    let hiddenKey = null, refused = null
    if ('refused' in made) refused = made.refused
    else hiddenKey = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().addMade({ lookup: made.lookup, record: made.record, prizeKind: 'sno' }).rowKey
    const ship = g.SHIP_GIFTS[0] ? `${me}/${g.SHIP_GIFTS[0].cardId}` : null
    return { ship, game: g.GAME_GIFTS.map((x) => `${me}/${x.cardId}`), hiddenKey, refused }
  }).catch((e) => ({ error: String(e) }))
  if (keys.error || keys.refused) console.log(`[${name}] the made blueprint: ${keys.error ?? keys.refused}`)
  await page.waitForTimeout(1500)

  // The sheet as the pinned blueprint brings it (store/pinnedBlueprint.ts): the same BlueprintExamine every list opens.
  const open = async (rowKey) => { await page.evaluate(async (k) => { const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey; (await import('/src/store/pinnedBlueprint.ts')).usePinnedBlueprint.setState({ owner: me, rowKey: k, open: true, scroll: null, view: 'finder' }) }, rowKey); await page.waitForTimeout(3500) }
  const shut = async () => { await page.evaluate(async () => { (await import('/src/store/pinnedBlueprint.ts')).usePinnedBlueprint.setState({ open: false }) }); await page.waitForTimeout(600) }
  const read = () => page.evaluate(() => {
    const q = (s, r = document) => r.querySelector(s), box = (e) => { const b = e.getBoundingClientRect(); return { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) } }
    const wrap = q('.bp-ex__wrap'); if (!wrap) return null
    const parts = q('.bp-ex__parts'), list = parts?.closest('.bp-ex__box'), panel = list?.closest('.bp-ex__panel')
    const title = q('.bp-ex__panel--title'), stamp = q('.bp-ex__stamps'), prize = [...document.querySelectorAll('.bp-ex__settings dt')].find((d) => d.textContent === 'PRIZE')?.parentElement
    const shown = [...(parts?.querySelectorAll('.bp-ex__part:not(.bp-ex__part--pad)') ?? [])]
    const rows = new Set(shown.map((p) => Math.round(p.getBoundingClientRect().top)))
    const cut = shown.filter((p) => { const b = p.getBoundingClientRect(), l = list.getBoundingClientRect(); return b.left < l.left - 0.5 || b.right > l.right + 0.5 || [...p.children].some((c) => c.scrollWidth > c.clientWidth + 1) }).length
    const w = wrap.getBoundingClientRect()
    return {
      panels: [...document.querySelectorAll('.bp-ex__panel')].map((p) => p.className.replace(/.*bp-ex__panel--/, '')),
      listIn: panel ? panel.className.replace(/.*bp-ex__panel--/, '') : null, head: q('.bp-ex__bh', list)?.textContent.replace(/\d+/g, 'N') ?? null, foot: q('.bp-ex__btot', list)?.textContent ? 'there' : null,
      parts: shown.length, names: shown.map((p) => q('.bp-ex__pname', p)?.textContent === 'Still hidden' ? 'Still hidden' : 'named').filter((n) => n === 'Still hidden').length, perRow: shown.length ? Math.max(...[...rows].map((t) => shown.filter((p) => Math.round(p.getBoundingClientRect().top) === t).length)) : 0, cut,
      meter: !!q('.bp-ex__meter'), materials: [...document.querySelectorAll('.bp-ex__settings dt')].find((d) => d.textContent === 'MATERIALS')?.nextElementSibling?.textContent.replace(/\d+/g, 'N') ?? null,
      wrap: box(wrap), list: list ? box(list) : null, stamp: stamp ? box(stamp) : null, prize: prize ? box(prize) : null, title: title ? box(title) : null,
      scrollsDown: wrap.scrollHeight > wrap.clientHeight + 1, listSeen: !!list && list.getBoundingClientRect().bottom <= w.bottom + 0.5 && list.getBoundingClientRect().right <= w.right + 0.5 && list.getBoundingClientRect().left >= w.left - 0.5,
      gap: (() => { let least = Infinity; for (const a of shown) for (const b of shown) { if (a === b) continue; const x = a.firstElementChild.getBoundingClientRect(), y = b.firstElementChild.getBoundingClientRect(); if (Math.abs(x.top - y.top) < 1 && y.left > x.left) least = Math.min(least, y.left - x.right) } return Number.isFinite(least) ? Math.round(least * 10) / 10 : null })(), heads: [...document.querySelectorAll('.bp-ex__panel--title .bp-ex__meter-l, .bp-ex__panel--title .bp-ex__bh span')].filter((e) => /KNOWN MATERIALS/.test(e.textContent)).length,
      nameSize: shown[0] ? getComputedStyle(q('.bp-ex__pname', shown[0])).fontSize : null, tile: shown[0] ? Math.round(shown[0].firstElementChild.getBoundingClientRect().width) : null,
    }
  })
  const small = keys.game ? await page.evaluate(async (ks) => {
    const cards = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.filter((c) => ks.includes(c.rowKey))
    return cards.length ? cards[0].rowKey : null
  }, keys.game) : null
  for (const [id, rowKey] of [['ship', keys.ship], ['small', small], ['hidden', keys.hiddenKey]]) {
    if (!rowKey) { check(name, `${id}: a blueprint to open`, false); continue }
    await open(rowKey)
    const r = await read()
    await page.screenshot({ path: `${OUT}/${id}-${name}.png`, timeout: 90000 })
    if (!r) { check(name, `${id}: the sheet opened`, false); await shut(); continue }
    console.log(`[${name}] ${id}: ${JSON.stringify(r)}`)
    if (process.env.EXPECT === 'first') {
      check(name, `${id}: the parts list is in the first panel`, r.listIn === 'title')
      check(name, `${id}: under PRIZE and over the stamp`, !!r.list && !!r.prize && !!r.stamp && r.list.top >= r.prize.bottom && r.list.bottom <= r.stamp.top, `${r.prize?.bottom} <= ${r.list?.top}, ${r.list?.bottom} <= ${r.stamp?.top}`)
      check(name, `${id}: three tiles a row`, r.perRow === Math.min(3, r.parts), `${r.perRow}`)
      check(name, `${id}: no part cut off at the sides`, r.cut === 0, `${r.cut}`)
      check(name, `${id}: at least 8 px between two tiles in a row`, r.gap === null || r.gap >= 8, `${r.gap}`)
      check(name, `${id}: KNOWN MATERIALS stands once in the first panel`, r.heads === 1, `${r.heads}`)
      if (name === '390x844' && id !== 'hidden') check(name, `${id}: the whole list on the screen without scrolling`, r.listSeen && !r.scrollsDown)
    }
    await shut()
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
