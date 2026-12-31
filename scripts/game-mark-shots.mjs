/**
 * game-mark-shots.mjs: who made a blueprint, where it says so. The game's own cards wear the game's logo, a player's
 * say "by" and their name in words, even a player who calls themselves ONOSENDAI (owner, 2026-12-25). Photographed
 * on the BLUEPRINT tool's first page, in the bag's BLUEPRINTS, and on EXAMINE's title block, for the game's Compiler
 * and for a found blueprint whose maker's name is ONOSENDAI.
 *   landing, list-game, list-player, examine-game, examine-player   (and a close crop of each byline: *-crop)
 * Checks: the logo has loaded, stands on the byline's line (the game's byline as tall as the player's), and is
 * drawn from a picture at least as sharp as the screen; a player named ONOSENDAI shows the words and no logo.
 *
 * The pictures show the Compiler's recipe: keep them private.
 * Nothing reaches a relay: every request but this machine's is refused, every socket is answered here, LOCAL is set.
 *
 * Usage: start the dev server, then node scripts/game-mark-shots.mjs [http://localhost:5347/] [out dir]   ONLY=412x915,1440x900
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5347/'
const OUT = process.argv[3] ?? '/tmp/game-mark-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const local = /^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/, localWs = /^wss?:\/\/(localhost|127\.0\.0\.1)/
const PLAYER = 'c'.repeat(64)
let bad = 0

for (const s of SCREENS) {
  const { name, ...opts } = s
  const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`[${name}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' })
  await ctx.route((u) => !local.test(u.toString()), (r) => r.abort())
  let sent = 0
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (localWs.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) } })
  })
  const page = await ctx.newPage()
  const ev = async (fn, arg) => { for (let i = 0; ; i++) try { return await page.evaluate(fn, arg) } catch (e) { if (i > 2 || !/garbage collected/.test(e.message)) throw e; await sleep(1500) } }
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { timeout: 120_000 })
  await sleep(12_000)
  await ev(async () => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const keys = await ev(async (player) => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    // A found blueprint whose maker calls themselves ONOSENDAI: that name, held here, never asked of a relay.
    const P = (await import('/src/store/useProfiles.ts')).useProfiles
    P.setState({ request: () => {}, profiles: { ...P.getState().profiles, [player]: { name: 'ONOSENDAI' } } })
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const { compilerRecord, COMPILER_LOOKUP } = await import('/src/lib/blueprint/gameBlueprint.ts')
    const record = await compilerRecord({})
    // What this device holds is read first, so it does not land over the two cards put here.
    await useBlueprints.getState().load()
    await new Promise((r) => setTimeout(r, 1500))
    const owner = useBlueprints.getState().owner || (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    const found = { ...record, id: 'e'.repeat(64), pubkey: player, tags: record.tags.map((t) => (t[0] === 'title' ? ['title', 'Sky Shrine'] : t)) }
    const game = `${owner}/game:compiler`, theirs = `${owner}/${found.id}`
    useBlueprints.setState({ owner, cards: [
      { rowKey: game, owner, lookup: COMPILER_LOOKUP, record, source: 'game', at: Math.floor(Date.now() / 1000) - 7200, prizeKind: 'tool' },
      { rowKey: theirs, owner, lookup: COMPILER_LOOKUP, record: found, source: 'found', at: Math.floor(Date.now() / 1000) - 3600, prizeKind: 'tool' },
    ] })
    ;(await import('/src/store/useBlueprintTool.ts')).useBlueprintTool.getState().openTool()
    return { game, theirs }
  }, PLAYER)
  await page.waitForSelector('.bp-land__tile', { timeout: 30_000 }).catch(() => {})
  console.log(`[${name}] cards ${JSON.stringify(await ev(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.map((c) => [c.source, c.record.pubkey.slice(0, 8)])))}`)
  await sleep(1500)

  /** The byline in `scope`: its box, its words, and the logo in it as drawn and as loaded. */
  const byline = (sel) => ev((sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const b = el.getBoundingClientRect(), img = el.querySelector('img.bp-gamemark'), ib = img?.getBoundingClientRect()
    return { box: [b.left, b.top, b.right, b.bottom].map(Math.round), h: +b.height.toFixed(1), words: el.textContent.trim(), dpr: devicePixelRatio,
      logo: img ? { alt: img.alt, loaded: img.complete && img.naturalWidth > 0, natural: [img.naturalWidth, img.naturalHeight], drawn: [+ib.width.toFixed(1), +ib.height.toFixed(1)], top: +(ib.top - b.top).toFixed(1), bottom: +(b.bottom - ib.bottom).toFixed(1) } : null }
  }, sel)
  const crop = async (sel, what) => { const loc = page.locator(sel).first(); await loc.scrollIntoViewIfNeeded().catch(() => {}); await loc.screenshot({ path: `${OUT}/${what}-crop-${name}.png` }).catch((e) => console.log(`[${name}] no crop ${what}: ${e.message.split('\n')[0]}`)) }
  const shot = (what) => page.screenshot({ path: `${OUT}/${what}-${name}.png` }).catch((e) => console.log(`[${name}] no picture ${what}: ${e.message.split('\n')[0]}`))
  const sharp = (l) => !!l && l.loaded && l.natural[1] >= l.drawn[1] * 2

  // The BLUEPRINT tool's first page.
  const tile = (key) => `.bp-land__tile[data-landing-tile="${key}"]`
  await shot('landing')
  const lg = await byline(`${tile(keys.game)} .bp-land__by`), lp = await byline(`${tile(keys.theirs)} .bp-land__by`)
  console.log(`[${name}] landing ${JSON.stringify({ game: lg, player: lp })}`)
  await crop(tile(keys.game), 'landing-game'); await crop(tile(keys.theirs), 'landing-player')
  if (lg?.logo || lp) {
    check('landing: the game\'s card wears the logo, loaded and sharp', !!lg?.logo && lg.logo.alt === 'ONOSENDAI' && sharp(lg.logo) && !/by ONOSENDAI/.test(lg.words), JSON.stringify(lg))
    check('landing: the logo stands within its line, the line as tall as a name', !!lg?.logo && lg.logo.top >= -0.5 && lg.logo.bottom >= -0.5 && Math.abs(lg.h - lp.h) <= 0.5, JSON.stringify([lg?.h, lp?.h]))
  }
  check('landing: a player named ONOSENDAI reads "by ONOSENDAI" in words', !!lp && lp.words === 'by ONOSENDAI' && !lp.logo, JSON.stringify(lp))

  // EXAMINE's title block, the game's and the player's.
  for (const [who, key] of [['game', keys.game], ['player', keys.theirs]]) {
    await page.locator(`${tile(key)} .bp-land__pic`).click()
    await page.waitForSelector('.bp-ex__tblock', { timeout: 20_000 }).catch(() => {})
    await sleep(1200)
    await page.locator('.bp-ex__tblock').scrollIntoViewIfNeeded().catch(() => {})
    await sleep(600)
    await shot(`examine-${who}`)
    await crop('.bp-ex__tblock', `examine-${who}`)
    const drawn = await ev(() => {
      const cell = [...document.querySelectorAll('.bp-ex__tbgrid > div')].find((d) => d.firstElementChild?.textContent === 'DRAWN BY')
      if (!cell) return null
      cell.setAttribute('data-probe', 'drawn')
      return true
    })
    const d = drawn ? await byline('[data-probe="drawn"]') : null
    const other = await byline('.bp-ex__tbgrid > div:nth-child(2)')
    console.log(`[${name}] examine-${who} ${JSON.stringify({ drawnBy: d, date: other })}`)
    if (who === 'game') check('EXAMINE: DRAWN BY wears the logo, loaded and sharp, its cell as tall as DATE beside it', !!d?.logo && sharp(d.logo) && Math.abs(d.h - other.h) <= 0.5, JSON.stringify([d, other?.h]))
    else check('EXAMINE: a player named ONOSENDAI is DRAWN BY ONOSENDAI in words', !!d && d.words === 'DRAWN BYONOSENDAI' && !d.logo, JSON.stringify(d))
    await page.keyboard.press('Escape'); await sleep(800)
    if (await ev(() => !!document.querySelector('.bp-ex'))) { await ev(() => document.querySelector('.bp-ex .modal__close, .bp-ex [aria-label="Close"]')?.click()); await sleep(800) }
  }

  // The bag's BLUEPRINTS, each card in its tab.
  await ev(async () => (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool.setState({ open: false }))
  for (const [who, key] of [['game', keys.game], ['player', keys.theirs]]) {
    await ev(async (key) => (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: key }), key)
    await sleep(2500)
    // The bag can come up on the tab it had: BLUEPRINTS again, on the card.
    if (!await ev((key) => [...document.querySelectorAll('.bp-row')].some((r) => r.dataset.blueprint === key), key)) {
      await ev(async (key) => (await import('/src/terrain/bagOpen.ts')).useBagOpen.setState({ tab: 'blueprints', focus: key, blueprintsList: null }), key)
      await sleep(2500)
    }
    // A found card stands under OBTAINED.
    if (!await ev((key) => [...document.querySelectorAll('.bp-row')].some((r) => r.dataset.blueprint === key), key)) {
      await ev(() => [...document.querySelectorAll('button')].find((b) => /^\s*OBTAINED/.test(b.textContent ?? ''))?.click())
      await sleep(2000)
    }
    await shot(`list-${who}`)
    const rowSel = await ev(({ key }) => {
      const row = [...document.querySelectorAll('.bp-row')].find((r) => r.dataset.blueprint === key)
      if (!row) return null
      row.setAttribute('data-probe', 'row')
      row.querySelector('.held__src')?.setAttribute('data-probe-src', 'src')
      return true
    }, { key })
    const r = rowSel ? await byline('[data-probe-src="src"]') : null
    console.log(`[${name}] list-${who} ${JSON.stringify(r)}`)
    if (rowSel) await crop('[data-probe="row"]', `list-${who}`)
    if (who === 'game') check('BLUEPRINTS: the game\'s row wears the logo, loaded and sharp, within its line', !!r?.logo && sharp(r.logo) && r.logo.top >= -0.5 && r.logo.bottom >= -0.5 && !/by ONOSENDAI/.test(r.words), JSON.stringify(r))
    else check('BLUEPRINTS: a player named ONOSENDAI reads "by ONOSENDAI" in words', !!r && /by ONOSENDAI/.test(r.words) && !r.logo, JSON.stringify(r))
    await ev(() => { document.querySelectorAll('[data-probe],[data-probe-src]').forEach((e) => { e.removeAttribute('data-probe'); e.removeAttribute('data-probe-src') }) })
    await page.keyboard.press('Escape'); await sleep(800)
  }
  check('nothing was sent to a relay', sent === 0, String(sent))
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all checks passed')
process.exit(bad ? 1 : 0)
