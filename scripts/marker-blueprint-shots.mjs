/**
 * marker-blueprint-shots.mjs: the Region Marker's EXAMINE blueprint with its seven sizes (owner, 2027-01-01: "The
 * blueprint should show every size, every model for that size, and explain what each yields in detail so people
 * understand it. use the vertical space too"). Opens the blueprint from the bag's BLUEPRINTS, then for each size,
 * smallest first:
 *   <screen>-<n>-<size>        the sheet as it opens on that size (the title panel and, on a wide screen, the drawings)
 *   <screen>-<n>-<size>-yields the sheet moved on to what that size yields and how it looks placed (phones)
 *   <screen>-<n>-<size>-iso    the isometric drawings (the Lattice, and the Sector on phones)
 * plus the layers of the Chunk and of the Sector, and the list row with its SIZES line. Checks that every size
 * switches the sheet and that nothing round the drawings moves between sizes (the layers' and the prize's places).
 * Screens: 1440x900 with a mouse, 412x915 with a finger, and 915x412 (a phone on its side) on one size.
 * In LOCAL with a throwaway key; every socket is answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/marker-blueprint-shots.mjs http://localhost:5341/ <out dir>      SHOT_SCREEN=1440x900 for one screen
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/marker-blueprint-shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const lines = []
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; const l = `[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`; console.log(l); lines.push(l) }

const SIZES = ['chunk', 'quarter', 'grid', 'strata', 'lattice', 'nexus', 'sector']
const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, all: true },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, all: true },
  { name: '915x412', viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, all: false },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, all, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000); page.setDefaultNavigationTimeout(180_000)
  if (opts.hasTouch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (what) => {
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() }).catch(() => {})
    await page.screenshot({ path: `${OUT}/${name}-${what}.png`, timeout: 180000 })
    await page.evaluate(() => { for (const a of document.getAnimations()) a.play() }).catch(() => {})
    console.log(`[${name}] shot ${what}`)
  }
  await page.goto(URL)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    return t.useTerrain.getState().active
  })
  if (!entered) { check(name, 'TERRAIN opened', false); await ctx.close(); continue }
  await page.waitForTimeout(2500)

  // The Marker's blueprint, as the game gives it (its gift), then its row in the bag's BLUEPRINTS.
  const rowKey = await page.evaluate(async () => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const has = () => useBlueprints.getState().cards.find((c) => c.rowKey.endsWith('/game:region-marker'))
    if (has()) return has().rowKey
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const views = await g.MARKER_GIFT.draw()
    useBlueprints.getState().addGame({ lookup: g.MARKER_GIFT.lookup, record: await g.giftRecord(g.MARKER_GIFT, views) })
    return has()?.rowKey ?? null
  })
  await page.evaluate(async () => { const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey))) })
  await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, rowKey)
  await page.waitForTimeout(1500)
  const row = await page.evaluate(async (rowKey) => {
    const sel = `li[data-blueprint="${CSS.escape(rowKey ?? '')}"]`
    for (const word of [/^\s*BLUEPRINTS\s*$/, /^\s*TOOLS/, /^\s*OBTAINED/]) {
      if (document.querySelector(sel)) break
      ;[...document.querySelectorAll('button, [role=tab]')].find((b) => word.test(b.textContent ?? ''))?.click()
      await new Promise((r) => setTimeout(r, 800))
    }
    const li = document.querySelector(sel)
    li?.scrollIntoView({ block: 'center' })
    return li ? li.querySelector('.bp-items__settings')?.textContent ?? '' : null
  }, rowKey)
  check(name, 'the blueprint\'s row gives its sizes', !!row && /SIZES 7, Chunk to Sector/.test(row), JSON.stringify(row))
  await page.waitForTimeout(600)
  if (all) await shot('0-row')
  const opened = await page.evaluate(async (rowKey) => {
    const li = document.querySelector(`li[data-blueprint="${CSS.escape(rowKey ?? '')}"]`)
    if (!li) return false
    let ex = [...li.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
    if (!ex) { [...li.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
    ex?.click()
    return !!ex
  }, rowKey)
  check(name, 'EXAMINE opened', opened)
  await page.waitForTimeout(4000)
  const tiles = await page.locator('.bp-ex__size').allTextContents()
  check(name, 'seven sizes, smallest first', tiles.length === 7 && /^CHUNK/.test(tiles[0]) && /^SECTOR/.test(tiles[6]), JSON.stringify(tiles))

  // Where the things after the drawings stand: the same for every size (nothing moves).
  const places = () => page.evaluate(() => {
    // On the sheet, counted from its start (the strip's scroll added back); the size row is off the sheet, as it stands.
    const w = document.querySelector('.bp-ex__wrap')
    const at = (sel, onSheet = true) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); const dx = onSheet ? (w?.scrollLeft ?? 0) : 0, dy = onSheet ? (w?.scrollTop ?? 0) : 0; return [Math.round(r.left + dx), Math.round(r.top + dy), Math.round(r.width), Math.round(r.height)].join(',') }
    return { iso: at('.bp-ex__panel--iso'), views: at('.bp-ex__panel--views'), layers: at('.bp-ex__panel--layers'), cut: at('.bp-ex__panel--cut'), prize: at('.bp-ex__panel--prize'), tb: at('.bp-ex__panel--tb'), yields: at('.bp-ex__sizebox--yields'), placed: at('.bp-ex__sizebox--placed'), row: at('.bp-ex__sizerow', false) }
  })
  const toPanel = async (sel) => { await page.evaluate((sel) => { const w = document.querySelector('.bp-ex__wrap'); const p = document.querySelector(sel); if (w && p) w.scrollLeft = p.offsetLeft - 10; if (w) w.scrollTop = 0 }, sel); await page.waitForTimeout(900) }
  let first = null
  const sizes = all ? SIZES : ['lattice']
  for (const [i, size] of SIZES.entries()) {
    if (!sizes.includes(size)) continue
    await page.locator('.bp-ex__size').nth(i).click()
    await page.waitForTimeout(3200)
    const state = await page.evaluate(() => ({
      on: document.querySelector('.bp-ex__size.is-on .bp-ex__sizename')?.textContent ?? '',
      total: document.querySelector('.bp-ex__btot')?.textContent ?? '',
      yields: [...document.querySelectorAll('.bp-ex__sizebox--yields > div')].find((d) => d.getAttribute('aria-hidden') !== 'true')?.textContent ?? '',
    }))
    check(name, `${size}: chosen, its build and what it yields`, state.on === size.toUpperCase() && new RegExp(`VOLUME 3 × ${Math.max(5, i + 2)} × 3`).test(state.total) && state.yields.toLowerCase().includes(size), `${state.total} | ${state.yields.slice(0, 80)}`)
    const p = await places()
    if (!first) first = p
    else check(name, `${size}: nothing moved`, JSON.stringify(p) === JSON.stringify(first), JSON.stringify(p))
    await toPanel('.bp-ex__panel--title')
    await shot(`${i + 1}-${size}`)
    if (name !== '1440x900') { await toPanel('.bp-ex__panel--size'); await shot(`${i + 1}-${size}-yields`) }
    if (size === 'lattice' || (name !== '1440x900' && size === 'sector')) { await toPanel('.bp-ex__panel--iso'); await shot(`${i + 1}-${size}-iso`) }
    if (all && (size === 'chunk' || size === 'sector')) { await toPanel('.bp-ex__panel--layers'); await shot(`${i + 1}-${size}-layers`) }
    if (all && size === 'nexus') { await toPanel('.bp-ex__panel--prize'); await shot(`${i + 1}-${size}-prize`) }
    if (all && (size === 'quarter' || size === 'sector')) {
      await toPanel('.bp-ex__panel--views'); await shot(`${i + 1}-${size}-views`)
      await toPanel('.bp-ex__panel--cut'); await page.waitForTimeout(600)
      const cuts = await page.evaluate(() => [...document.querySelectorAll('.bp-ex__panel--cut canvas:not(.bp-ex__compass)')].map((c) => `${c.width}x${c.height}`))
      check(name, `${size}: the cutaways drawn`, cuts.length === 3 && cuts.every((c) => !c.startsWith('0x')), JSON.stringify(cuts))
      await shot(`${i + 1}-${size}-cut`)
    }
  }
  // [ and ] on a keyboard: one step each.
  if (!opts.hasTouch) {
    await toPanel('.bp-ex__panel--title')
    await page.keyboard.press('BracketLeft')
    await page.waitForTimeout(400)
    const on = await page.locator('.bp-ex__size.is-on .bp-ex__sizename').textContent()
    check(name, '[ steps down a size', on === 'NEXUS', on)
    const keys = await page.locator('.bp-ex__keys kbd').allTextContents()
    check(name, '[ and ] printed', keys.join('') === '[]', JSON.stringify(keys))
  }
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/checks.txt`, lines.join('\n') + '\n')
console.log(bad ? `${bad} checks FAILED` : 'all checks ok')
process.exit(bad ? 1 : 0)
