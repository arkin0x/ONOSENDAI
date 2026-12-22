/**
 * hud-batch-b-shots.mjs: the name over a tapped hotbar slot, SHARDS in the Bag as it was left (closed, and after a
 * reload), STATION in the VIEW panel and "near block" on a saved chunk's card, photographed and measured at 390x844 and
 * 844x390 with a finger and 1440x900 with a mouse. The names are made up, and so are the two blocks on the line.
 *
 * Nothing reaches a relay: every request that is not local is refused, every socket is answered here, LOCAL is set
 * before load. Usage: start the dev server, then
 *   node scripts/hud-batch-b-shots.mjs [http://localhost:5317/] [out dir] [after|before] [390x844,1440x900,844x390,320x568,360x740]
 * `before` photographs a build without the four. Exits 1 when a check fails.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [URL_ = 'http://localhost:5317/', OUT = '/tmp/hud-batch-b', TAG = 'after', only] = process.argv.slice(2)
const after = TAG === 'after'
mkdirSync(OUT, { recursive: true })
let bad = 0, last = null
const say = (ok, w) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} [${TAG}] ${w}`) }
const LONG = 'Basilica of the Drowned Choir, north transept clerestory window with the broken tracery, version 14 final'
const SIZES = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: '320x568', viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, panelOnly: true },
  { name: '360x740', viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, panelOnly: true },
  { name: '844x390', viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
].filter((s) => !only || only.split(',').includes(s.name))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const { name, panelOnly, ...opts } of SIZES) {
    const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: local'])) }) })
    const page = last = await ctx.newPage()
    page.on('pageerror', (e) => say(false, `${name} page error: ${e.message}`))
    const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:tutorial:off', '1'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    const S = (fn, a) => page.evaluate(fn, a)
    const wait = (ms) => page.waitForTimeout(ms)
    const shot = (n) => page.screenshot({ path: `${OUT}/${TAG}-${n}-${name}.png`, timeout: 120000 })
    const press = async (sel) => { const b = await page.locator(sel).first().boundingBox(); if (!b) throw new Error(`nothing at ${sel}`); const x = b.x + b.width / 2, y = b.y + b.height / 2; if (opts.hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y) }
    // With a mouse the app holds the pointer and draws its own cursor, so a click at a place on the page lands wherever
    // that cursor is: there, the element itself is pressed. With a finger, a real tap.
    const push = (sel) => opts.hasTouch ? press(sel) : page.locator(sel).first().evaluate((e) => e.click())
    const ready = async () => {
      await page.waitForFunction(() => !!window.__store && !!window.__hyper, null, { timeout: 120000 })
      await wait(9000)
      await S(async () => {
        const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
        nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
        ;(await import('/src/store/padMode.ts')).enterTerrainMode()
      })
      await wait(4000)
      for (let i = 0; i < 4; i++) { await S(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK|NOT NOW)\s*$/i.test(b.textContent ?? '')) b.click() }); await wait(400) }
      await S(async () => { (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false) })
      await wait(400)
    }
    const bag = async (tab) => {
      // MAIN may still be coming in on a slow machine, which shuts the bag: open it and press the tab until both stand.
      for (let i = 0; i < 12; i++) {
        if (!(await S(async () => { const T = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); if (T.active && !T.loading && !T.sheet) T.setSheet(true); return T.active && !T.loading }))) { await wait(1000); continue }
        await wait(900)
        if (await page.locator(`.terrain-sheet__tab[data-tab="${tab}"]`).count()) await push(`.terrain-sheet__tab[data-tab="${tab}"]`)
        await wait(900)
        if (await S(async (t) => (await import('/src/terrain/bagOpen.ts')).useBagOpen.getState().tab === t && !!document.querySelector(`.bag${t}`), tab)) return
      }
      throw new Error(`the bag never showed ${tab}: ${await S(async () => { const T = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); return JSON.stringify({ active: T.active, loading: T.loading, sheet: T.sheet }) })}`)
    }
    const shut = async () => { await S(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false) }); await wait(500) }
    const line = async (state = 'ready') => S(async (state) => {
      const H = window.__hyper.store
      H.setState({ tipHeight: 928123, sync: { status: state, loaded: state === 'ready' ? 928124 : 415000, total: 928124, error: null, source: 'relay' } })
    }, state)

    await page.goto(URL_)
    await ready()
    // Your own things, made by the app's own functions, so they are kept as yours are.
    const long = await S(async (LONG) => {
      const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
      const fo = (await import('/src/store/useShardFolders.ts')).useShardFolders
      const { needWorkshop } = await import('/src/store/workshopStorage.ts')
      needWorkshop?.(); await new Promise((r) => setTimeout(r, 1500)); await fo.getState().whenLoaded()
      const make = (name) => {
        const id = ws.getState().create()
        const base = ws.getState().shards.find((s) => s.id === id)
        return ws.getState().importShard({ ...base, name, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [0.5, 1, 0.8] }, { p: [4, 0, 0], c: [0.3, 0.8, 1] }, { p: [2, 5, 2], c: [1, 1, 1] }, { p: [2, 0, 4], c: [0.4, 1, 0.7] }], faces: [[0, 1, 2], [1, 3, 2], [3, 0, 2], [0, 3, 1]] })
      }
      const ref = (await import('/src/hud/ShardFolders.tsx')).modelRef
      const file = (names, folder) => { const id = fo.getState().createFolder(folder); for (const n of names) { const s = make(n); fo.getState().assignToFolder(ref(ws.getState().shards.find((x) => x.id === s)), id) } }
      file(['Afterglow arch'], 'afterglow-kit'); file(['Lantern post', 'Snowy lane', 'Pine tree'], 'christmas-village'); file(['Datashard'], 'datashards')
      const l = make(LONG)
      await fo.getState().flush?.()
      const T = (await import('/src/store/useTerrain.ts')).useTerrain
      const inv = T.getState().inventory
      const held = [...(inv.held ?? new Array(9).fill(null))]; while (held.length < 9) held.push(null)
      held[2] = { kind: 'shard', id: l, name: LONG }
      T.setState({ message: null, inventory: { ...inv, hotbar: [inv.hotbar[0] || 5, 5, 0, 0, 0, 0, 0, 0, 0], counts: { ...inv.counts, 5: 12 }, held, slot: 7 } })
      return l
    }, LONG)
    await wait(1500)

    const named = async (what, sel, key) => {
      const seen = after ? page.waitForFunction(() => document.querySelector('.slotname__text')?.textContent, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => null) : null
      if (key && !opts.hasTouch) await page.keyboard.press(key); else await press(sel)
      const text = await seen
      if (after) {
        say(!!text, `${name} ${what}: the tap showed "${text}"`)
        await S(async (text) => { const N = await import('/src/terrain/SlotName.tsx'); N.hideSlotName(); N.useSlotName.setState((s) => ({ name: text, n: s.n + 1 })) }, text); await wait(500)
        await S(() => { for (const a of document.querySelector('.slotname__text').getAnimations()) { a.pause(); a.currentTime = 700 } }); await wait(500)
      } else await wait(500)
      const r = await S(() => {
        const t = document.querySelector('.slotname__text'); if (!t) return null
        const b = t.getBoundingClientRect(); const bar = document.querySelector('.terrain-hotbar').getBoundingClientRect()
        const vis = (e) => { const s = getComputedStyle(e), q = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && q.width > 0 }
        const on = [...document.querySelectorAll('button, .walkstick-home .walkstick__ring, .compass-3d, .hudline__text:not(.hudline__probe):not(.slotname__text)')].filter(vis).filter((e) => { const q = e.getBoundingClientRect(); return Math.min(q.right, b.right) - Math.max(q.left, b.left) > 0.5 && Math.min(q.bottom, b.bottom) - Math.max(q.top, b.top) > 0.5 }).map((e) => e.getAttribute('aria-label') || e.textContent || e.className)
        return { text: t.textContent, seen: getComputedStyle(t.parentElement).visibility, opacity: getComputedStyle(t).opacity, whole: t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1, box: [b.left, b.top, b.right, b.bottom].map(Math.round), bar: [bar.left, bar.top, bar.right, bar.bottom].map(Math.round), gap: Math.round(bar.top - b.bottom), on, taps: getComputedStyle(t.parentElement).pointerEvents }
      })
      if (after) say(!!r && r.seen === 'visible' && r.whole && r.on.length === 0 && r.taps === 'none' && r.box[0] >= 0 && r.box[2] <= opts.viewport.width && (!/a block/.test(what) || r.gap === 8), `${name} ${what}: ${JSON.stringify(r)}`)
      else say(r === null, `${name} ${what}: no name shown`)
    }
    const off = () => S(async () => { (await import('/src/terrain/SlotName.tsx').catch(() => null))?.hideSlotName() })
    // 1. The hotbar.
    if (!panelOnly) {
    await named('MAIN, long shard name', '[data-hotbar-slot="2"]'); await shot('1-main-long-name'); if (after) await off()
    await named('MAIN, a block', '[data-hotbar-slot="1"]', 'Digit2'); await shot('1-main-block')
    if (after) { await off(); await press('[data-hotbar-slot="2"]'); await wait(4000); say(await S(() => !document.querySelector('.slotname')), `${name} MAIN: gone by itself`) }
    await S(async () => { (await import('/src/store/viewToggle.ts')).pressView() }); await wait(3500)
    await named('VIEW, long shard name', '[data-hotbar-slot="2"]'); await shot('1-view-long-name'); if (after) await off()
    await S(async () => { (await import('/src/store/viewToggle.ts')).pressView() }); await wait(3000)

    }

    if (name !== '844x390' && !panelOnly) {
      // 2. SHARDS in the Bag.
      const left = () => S(async () => { const { source, query, folder } = (await import('/src/terrain/bagOpen.ts')).useBagOpen.getState(); return { source, query, folder: !!folder, field: document.querySelector('.bagshards__search input')?.value, chip: document.querySelector('.folderchips__here')?.textContent, tiles: [...document.querySelectorAll('.bagshard__name')].map((e) => e.textContent) } })
      const good = (l) => l.query === 'lan' && l.field === 'lan' && l.chip === 'christmas-village' && l.tiles.length === 2
      await bag('shards')
      await page.waitForFunction(() => [...document.querySelectorAll('.bagshards__chips .bagshards__chip')].some((b) => b.textContent === 'christmas-village'), null, { timeout: 30000 })
      await S(() => [...document.querySelectorAll('.bagshards__chips .bagshards__chip')].find((b) => b.textContent === 'christmas-village').click()); await wait(500)
      await page.locator('.bagshards__search input').fill('lan'); await wait(500)
      await page.keyboard.press('Escape'); await wait(700)
      // With the mouse held by the app, the first Escape only lets it go, on every tab of the bag.
      if (after && !opts.hasTouch && await S(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().sheet)) { await page.keyboard.press('Escape'); await wait(700) }
      say((await S(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().sheet)) === !after, `${name} Esc ${after ? 'closed the bag' : 'cleared the search'}`)
      await shut(); await bag('shards')
      let l = await left(); say(good(l) === after, `${name} closed and reopened: ${JSON.stringify(l)}`); await shot('2-shards-reopened')
      await shut(); await wait(600)
      await page.reload(); await ready(); await bag('shards'); await wait(2500)
      l = await left(); say(good(l) === after, `${name} after a reload: ${JSON.stringify(l)}`); await shot('2-shards-reloaded')
      await shut()
    }
    if (name !== '844x390') {
      // 3. The VIEW panel, over a few blocks filed here.
      await S(async () => {
        const st = await import('/src/lib/hyperspace/station.ts'), { getStopIndex } = await import('/src/store/useHyperspace.ts')
        const place = window.__place = { x: (1n << 84n) + 123456789n, y: (1n << 83n) + 987654321n, z: (1n << 82n) + 55555n }
        const enc = ((x, y, z, p) => { let c = BigInt(p); for (let i = 0n; i < 85n; i++) { c |= ((z >> i) & 1n) << (3n * i + 1n); c |= ((y >> i) & 1n) << (3n * i + 2n); c |= ((x >> i) & 1n) << (3n * i + 3n) } return c })
        const file = (height, x, y, z) => { const c = enc(x, y, z, 1); st.insertStop(getStopIndex(), { height, kind: 'port', merkleRoot: c.toString(16).padStart(64, '0'), blockHash: 'cd'.repeat(32), coordExact: c, coordApprox: c }) }
        file(812345, place.x + 4096n, place.y, place.z); file(700001, 77n, 99n, 1n << 80n)
      })
      const panel = async (dx, what, state) => {
        await S(async (dx) => { const cs = window.__store.getState(); const p = { ...window.__place, x: window.__place.x + BigInt(dx) }; cs.viewAt(p, 0, 'VIEW', 20) }, dx)
        await wait(2500); await line(state)
        await S(async () => { window.__store.setState((s) => ({ cloud: { ...s.cloud, limits: { max_hop_height: 30, max_sidestep_height: 31, hop_min_msats: 1000, deposit_min_msats: 1, deposit_max_msats: 2, invoice_ttl_seconds: 1, hop_proof_version: 2 } } })); (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(true) })
        await wait(1500)
        await S(() => { const s = document.querySelector('[data-panel-id="viewat"]'); if (s?.classList.contains('slot--collapsed')) s.querySelector('h2')?.click(); s?.scrollIntoView({ block: 'start' }) }); await wait(700)
        const read = () => { const e = document.querySelector('.stationline'); if (!e) return null; const w = e.querySelector('.stationline__words'), t = e.querySelector('.stationline__trip'), b = e.getBoundingClientRect(), wb = w.getBoundingClientRect(), tb = t?.getBoundingClientRect(); return { text: w.textContent, trip: t?.textContent, h: b.height, fits: (tb ? tb.right : wb.right) <= b.right + 0.5 && (!tb || wb.right <= tb.left), room: tb ? Math.round(tb.left - wb.right) : null, font: getComputedStyle(w).fontSize, disabled: e.disabled } }
        // The line's own sync has no relay here and puts its state back: set it until the panel says it.
        const right = (r) => !!r && (state === 'syncing' ? /44%/.test(r.text) : r.trip === (what === 'too-far' ? 'TOO FAR' : 'IN REACH'))
        let r = await S(read)
        for (let i = 0; after && i < 12 && !right(r); i++) { await line(state); await wait(400); r = await S(read) }
        if (after) say(!!r && r.h === 28 && r.fits && right(r), `${name} VIEW panel ${what}: ${JSON.stringify(r)}`)
        await shot(`3-view-${what}`)
      }
      await panel(0, 'in-reach', 'ready'); await panel('1180591620717411303424', 'too-far', 'ready'); await panel(0, 'syncing', 'syncing')
      if (after) {
        await line('ready'); await wait(500); await push('.stationline'); await wait(700)
        say((await S(() => window.__hyper.store.getState().destination)) === 812345, `${name} a tap set the destination`)
        await shot('3-view-tapped')
        await S(() => window.__hyper.store.getState().setDestination(null))
      }
      await S(async () => { (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false); window.__store.getState().clearFocus(); (await import('/src/store/padMode.ts')).enterTerrainMode() }); await wait(3500)

      // 4. A saved chunk's card.
      if (!panelOnly) {
      await S(async () => {
        const { chunkKey } = await import('/src/lib/terrain/coords.ts'); const p = window.__place
        const key = window.__chunk = chunkKey({ x: (p.x >> 5n) << 5n, y: (p.y >> 5n) << 5n, z: (p.z >> 5n) << 5n, plane: 0 })
        ;(await import('/src/store/starredChunks.ts')).starChunk(key, { g: 'volcanic', k: 14, m: 11, r: [[42, 2, 0, 1], [7, 40, 3, 0], [1, 9000, 12, 1]], d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 })
        ;(await import('/src/terrain/savedChunksUi.ts')).openSavedChunks(key)
      })
      await line('ready'); await wait(1200); await shot('4-saved-card')
      if (after) {
        say((await S(() => document.querySelector('.saved-near')?.textContent)) === 'near block 812345', `${name} saved card: near block 812345`)
        const before = await S(() => document.querySelector('.saved-near').getBoundingClientRect().top - [...document.querySelectorAll('.survey-card__section')][0].getBoundingClientRect().bottom)
        console.log(`     ${name} gap under WHERE IT IS ${before}`)
        await push('.saved-near'); await wait(1200)
        const r = await S(() => ({ saved: !!document.querySelector('.saved-modal'), scrub: window.__hyper.store.getState().scrubHeight, body: document.querySelector('.linescrub .explorer__body')?.innerText ?? null }))
        say(!r.saved && r.scrub === 812345 && !!r.body?.includes('BLOCK 812345'), `${name} the chip is open on it: ${JSON.stringify(r)}`)
        await shot('4-chip-open')
      }
      }
    }
    await ctx.close()
  }
} catch (e) { say(false, `stopped: ${e.stack}`); await last?.screenshot({ path: `${OUT}/${TAG}-stopped.png` }).catch(() => {}) } finally { await browser.close() }
process.exit(bad ? 1 : 0)
