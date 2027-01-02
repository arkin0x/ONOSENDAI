/**
 * blueprint-icons-shots.mjs: every one of the game's blueprints as BAG > BLUEPRINTS shows it, and what its EXAMINE sheet
 * shows of its materials, plus the list's category buttons and blocks taken floating to you (owner, 2027-01-01: "review
 * all blueprints and make sure they are all using the NEW material icons", "the outside pic and the inside of the
 * blueprint too", ALL and icons on the category buttons, "the block that pops out is the small version of the material
 * block model"). The same clicks on any build, so a run on v2 and one on the branch compare:
 *
 *   <LABEL>-<size>-row-<card>.png             each card's row in the list (its thumbnail, its words)
 *   <LABEL>-<size>-ex-<card>-<panel>.png      its EXAMINE sheet: parts (the materials list), iso, views, layers, cut, prize
 *   <LABEL>-<size>-tabs.png                   the category buttons (and <LABEL>-360x800-tabs.png on the phone run)
 *   <LABEL>-<size>-drops-near.png (and -zoom), -drops-close.png, -drops-fly-<n>.png: blocks taken floating near you, close by, and flying in:
 *                                             Gridstone, Glowcore, a rare band, and placed materials
 *
 * The owner's way there, clicked as he would: the BAG button in the bottom row, the BLUEPRINTS tab, a category
 * button, the card's EXAMINE. Every card is granted as the game grants it (its own pictures drawn), in LOCAL with a
 * throwaway key; every socket is answered here, nothing reaches a relay.
 *
 * Usage: start the dev server, then LABEL=after SIZES=412x915,1440x900 PARTS=cards,tabs,drops node scripts/blueprint-icons-shots.mjs [address] [out dir]
 * ONLY=compiler,ship- takes only the cards whose id holds one of those (a run on GitHub has 25 minutes: about a dozen cards).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/blueprint-icons'
const LABEL = process.env.LABEL ?? 'after'
const PARTS = (process.env.PARTS ?? 'cards,tabs,drops').split(',')
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null
mkdirSync(OUT, { recursive: true })
const SCREENS = {
  '412x915': { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  '1440x900': { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
}
const PANELS = ['parts', 'iso', 'views', 'layers', 'cut', 'prize']
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
const slug = (rowKey) => rowKey.slice(rowKey.indexOf('/') + 1).replace(/[^a-z0-9]+/gi, '-')

for (const name of (process.env.SIZES ?? '412x915,1440x900').split(',')) {
  const ctx = await browser.newContext(SCREENS[name])
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1&marker=1&wells=1`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(9000)
  if (await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().live)) throw new Error('not LOCAL: stopping')
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  check(name, 'GO opened', entered)
  await page.waitForTimeout(3000)
  // NEW BLUEPRINT cards and notices out of the way as they come.
  await page.evaluate(() => { new MutationObserver(() => document.querySelector('.bp-unlock__close')?.click()).observe(document.body, { childList: true, subtree: true }) })
  const dismiss = () => page.evaluate(async () => {
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
    const U = await import('/src/store/blueprintUnlock.ts'); U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey)))
  })

  // Every game blueprint, granted as the game grants it, its own pictures drawn.
  const cards = await page.evaluate(async (pk) => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    await useBlueprints.getState().load(pk)
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const out = []
    for (const gift of g.gameGifts()) {
      const rowKey = `${pk}/${gift.cardId}`
      if (!useBlueprints.getState().cards.some((c) => c.rowKey === rowKey)) {
        const views = await gift.draw()
        useBlueprints.getState().addGame({ prizeKind: gift.prize.type, lookup: gift.lookup, record: await g.giftRecord(gift, views) })
      }
      out.push(rowKey)
    }
    return out
  }, pk)
  check(name, 'every game blueprint granted', cards.length >= 30, `${cards.length}`)
  await page.waitForTimeout(2000); await dismiss()

  // The owner's way in: BAG in the bottom row, then BLUEPRINTS.
  const openBlueprints = async () => {
    if (!(await page.locator('.bagitems--blueprints').count())) {
      if (!(await page.locator('.terrain-sheet').count())) await page.locator('.terraindock__btn--bag').first().click()
      await page.waitForTimeout(800)
      await page.locator('button, [role=tab]', { hasText: /^\s*BLUEPRINTS\s*$/ }).first().click()
      await page.waitForTimeout(1200)
    }
    return (await page.locator('.bagitems--blueprints').count()) > 0
  }
  check(name, 'BAG > BLUEPRINTS open', await openBlueprints())

  if (PARTS.includes('cards')) {
    for (const tab of ['tools', 'vehicles', 'materials']) {
      await page.locator(`#bp-lists-tab-${tab}`).click()
      await page.waitForTimeout(1000)
      const keys = await page.evaluate(() => [...document.querySelectorAll('#bp-lists-panel li[data-blueprint]')].map((li) => li.getAttribute('data-blueprint')))
      for (const key of keys) {
        const s = slug(key)
        if (ONLY && !ONLY.some((o) => s.includes(o))) continue
        const row = page.locator(`li[data-blueprint="${key}"]`)
        await row.scrollIntoViewIfNeeded()
        await page.waitForTimeout(700)
        await row.screenshot({ path: `${OUT}/${LABEL}-${name}-row-${s}.png`, timeout: 90_000 })
        await row.locator('button', { hasText: /^\s*EXAMINE\s*$/ }).first().click()
        await page.waitForTimeout(1500)
        const panels = []
        for (const p of PANELS) {
          const sel = p === 'parts' ? '.bp-ex__parts' : `.bp-ex__panel--${p}`
          const el = page.locator(sel).first()
          if (!(await el.count())) continue
          // Swiped to its left edge, as the owner swipes the sheet to it; the materials list alone, the panels as the screen shows them.
          await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'nearest', inline: 'start' }), sel)
          await page.waitForTimeout(p === 'iso' || p === 'prize' ? 900 : 300)
          if (p === 'parts') await el.screenshot({ path: `${OUT}/${LABEL}-${name}-ex-${s}-${p}.png`, timeout: 90_000 })
          else await page.screenshot({ path: `${OUT}/${LABEL}-${name}-ex-${s}-${p}.png`, timeout: 90_000 })
          panels.push(p)
        }
        check(name, `${s}: row and EXAMINE`, panels.includes('parts') && panels.includes('iso'), panels.join(' '))
        await page.keyboard.press('Escape'); await page.waitForTimeout(700)
        if (!(await page.locator('.bagitems--blueprints').count())) await openBlueprints()
        await page.locator(`#bp-lists-tab-${tab}`).click().catch(() => undefined)
        await page.waitForTimeout(400)
      }
    }
  }

  if (PARTS.includes('tabs')) {
    // One card archived, so ARCHIVED shows beside the others, and ALL (OBTAINED before) chosen.
    await page.evaluate(async (key) => { (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().archive(key, true) }, cards[cards.length - 1])
    await page.waitForTimeout(600)
    await page.locator('#bp-lists-tab-held').click()
    await page.waitForTimeout(1200)
    const shotTabs = async (label) => {
      const box = await page.evaluate(() => {
        const a = document.querySelector('.bp-lists')?.getBoundingClientRect(), b = document.querySelector('.bagpick')?.getBoundingClientRect() ?? a
        const top = Math.min(a.top, b.top) - 12, bottom = Math.max(a.bottom, b.bottom) + 12
        return { x: Math.max(0, a.left - 12), y: Math.max(0, top), width: Math.min(innerWidth, a.width + 24), height: bottom - top + 120 }
      })
      await page.screenshot({ path: `${OUT}/${LABEL}-${label}-tabs.png`, clip: box, timeout: 90_000 })
      // Words clipped anywhere: a button narrower than what it holds.
      const clipped = await page.evaluate(() => [...document.querySelectorAll('.bp-lists__tab')].filter((b) => b.scrollWidth > b.clientWidth + 1 || [...b.children].some((c) => c.getBoundingClientRect().right > b.getBoundingClientRect().right + 0.5)).map((b) => b.textContent))
      check(label, 'category buttons: nothing clipped', clipped.length === 0, clipped.join(', '))
    }
    await shotTabs(name)
    if (SCREENS[name].isMobile) {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.waitForTimeout(1500)
      await shotTabs('360x800')
      await page.setViewportSize(SCREENS[name].viewport)
      await page.waitForTimeout(1000)
    }
  }

  if (PARTS.includes('drops')) {
    await page.keyboard.press('Escape'); await page.waitForTimeout(600)
    if (await page.locator('.terrain-sheet').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(600) }
    const base = await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts'), c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor, s = t.terrainSession
      const at = t.offsetOf(s, t.headNow())
      const here = s.world.locate(at[0], at[1], at[2])
      if (here?.slot && !here.slot.surveyed) { await t.useTerrain.getState().survey(here.slot.key); await new Promise((r) => setTimeout(r, 1500)) }
      const l = c.look ?? [0, 0, -1]
      const ax = Math.abs(l[0]) >= Math.abs(l[2]) ? 0 : 2
      return { at, ax, sg: l[ax] >= 0 ? 1 : -1, eye: c.eye ? [...c.eye] : null, look: [...l] }
    })
    console.log(`[${name}] walker ${base.at.map((v) => v.toFixed(1))} eye ${base.eye?.map((v) => v.toFixed(1))} look ${base.look.map((v) => v.toFixed(2))}`)
    // Gridstone (common), Glowcore, a rare band's block, then placed materials: Hullplate, Darkglass, Strut, Coil, Lens.
    const KINDS = [1, 42, 197, 64, 66, 67, 68, 70]
    const scene = (f0, u) => page.evaluate(async ({ base, f0, u, kinds }) => {
      const t = await import('/src/store/useTerrain.ts'), q = await import('/src/store/useQuarry.ts'), Q = await import('/src/lib/terrain/quarry.ts'), B = await import('/src/lib/terrain/blocks.ts')
      const s = t.terrainSession
      const { at, ax, sg } = base
      const side = ax === 0 ? 2 : 0
      // The open: every block from your feet up cleared, so the sky lights them and nothing hides them.
      for (const slot of s.world.slots) {
        const b = new Uint8Array(32768).fill(1)
        for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (32 * slot.off[1] + y - at[1] > -3) b[x | (z << 5) | (y << 10)] = 0
        s.world.setBlocks(slot.key, b.slice(), b)
      }
      s.version++
      t.useTerrain.setState({})
      q.useQuarry.setState({ drops: [], version: q.useQuarry.getState().version + 1 })
      const o = s.world.origin, now = Date.now(), ids = kinds.filter((k) => B.blockKind(k))
      // 'close': two rows across the look, 2 and 3 cells out at your height, inside the reach, so they are big on
      // screen and set off for you at once. Otherwise a row across, f0 cells out along the look's axis.
      const made = ids.map((k, i) => {
        const c = [at[0], at[1], at[2]]
        if (u === 'close') { c[ax] += sg * (2 + (i % 2)); c[side] += (i >> 1) - 2 } else { c[ax] += sg * (f0 + (i % 2)); c[side] += i - (ids.length >> 1) }
        return Q.makeDrop(o.x + BigInt(c[0]), o.y + BigInt(c[1]), o.z + BigInt(c[2]), s.plane, k, now)
      })
      // Held while a picture is taken close up: homing waits while pickups wait for storage (store/quarryHoming.ts),
      // so one stand-in drop far off "landing" keeps them floating where they are until it is let go.
      if (u === 'close') q.useQuarry.setState({ landing: [Q.makeDrop(o.x + BigInt(at[0]), o.y + BigInt(at[1] + 200), o.z + BigInt(at[2]), s.plane, 1, now)] })
      q.useQuarry.getState().addLoose(s.owner, made)
      return { ids, where: made.map((d) => [d.x, d.y, d.z].map(String).join(',')).join(' ') }
    }, { base, f0, u, kinds: KINDS })
    // The view is from your eye: a drop at your height sits on the middle line of the screen.
    const zoom = async (path, k = 3) => { const v = page.viewportSize(); await page.screenshot({ path, clip: { x: v.width / 2 - v.width / (2 * k) * 1.5, y: v.height / 2 - v.height / (2 * k), width: (v.width / k) * 1.5, height: v.height / k }, timeout: 90_000 }) }
    // Near you, floating: 8 cells off, just outside the reach that pulls them in (HOME_RADIUS 7). Small at that distance.
    const near = await scene(8, 0)
    console.log(`[${name}] near at ${near.where}`)
    await page.waitForTimeout(6000); await dismiss()
    await page.screenshot({ path: `${OUT}/${LABEL}-${name}-drops-near.png`, timeout: 90_000 })
    await zoom(`${OUT}/${LABEL}-${name}-drops-near-zoom.png`, 4)
    check(name, 'drops floating near', near.ids.length >= 7, near.ids.join(' '))
    // Close, 2 and 3 cells out, inside the reach, held a moment so their shapes show; then let go, they set off for
    // you, a burst of pictures as they come (each sets off after a short wait of its own, the nearer first).
    const fly = await scene(3, 'close')
    console.log(`[${name}] close, then in flight, from ${fly.where}`)
    await page.waitForTimeout(2500)
    await zoom(`${OUT}/${LABEL}-${name}-drops-close.png`, 2)
    await page.evaluate(async () => { const q = await import('/src/store/useQuarry.ts'); q.useQuarry.setState({ landing: [], version: q.useQuarry.getState().version + 1 }) })
    for (let n = 0; n < 6; n++) await zoom(`${OUT}/${LABEL}-${name}-drops-fly-${n}.png`, 2)
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
