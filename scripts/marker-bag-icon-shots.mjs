// Bag panel with a Region Marker: DISCOVERED row icon + the bag's record. Local dev server, every socket faked.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?marker=3'
const OUT = process.argv[3]
mkdirSync(OUT, { recursive: true })
const SIZES = [{ name: '1440x900', w: 1440, h: 900, touch: false }, { name: '412x915', w: 412, h: 915, touch: true }]
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
let failed = 0
const note = (ok, l) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${l}`) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: size.touch ? 2 : 1, serviceWorkers: 'block' })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (/vite|reload/i.test(m.text())) console.log(`     page: ${m.text().slice(0, 160)}`) })
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log(`     ${size.name}: page loaded ${f.url().replace(/^https?:\/\/[^/]+/, '')}`) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  // The scene is not what is looked at: its draws are left out, so a slow runner keeps up (blueprint-card-shots.mjs).
  await page.addInitScript(([pk, ns]) => { for (const c of [WebGLRenderingContext, WebGL2RenderingContext]) for (const f of ['drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (c.prototype[f]) c.prototype[f] = () => {}
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })); localStorage.setItem('onosendai:menu-open', 'open') } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForSelector('.terrain-hotbar, .touchops__commit', { state: 'attached', timeout: 120_000 })
  await page.addStyleTag({ content: '*, *::before, *::after { backdrop-filter: none !important }' })
  await page.waitForTimeout(7000)
  if (await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().live)) throw new Error('not LOCAL: stopping')
  // A cold dev server reloads the page once it has bundled a module first asked for here: ask for them all, then wait
  // until a page stays put, so what is made below is not lost to that reload.
  for (let tries = 0; tries < 4; tries++) {
    await page.evaluate(async () => {
      window.__stay = 1
      for (const m of ['/src/lib/hidden.ts', '/src/lib/shardCrypto.ts', '/src/lib/marker/markerEntry.ts', '/src/lib/loot.ts', '/src/hooks/useLoot.ts', '/src/store/useShards.ts', '/src/store/useLootView.ts', '/src/hooks/useMenuOpen.ts', '/src/store/usePanelLayout.ts', '/src/store/useTutorial.ts', '/src/newcomer/useNewcomer.ts']) await import(m)
      await import('/node_modules/.vite/deps/nostr-tools_pure.js').catch(() => null)
    }).catch(() => {})
    await page.waitForTimeout(10_000)
    const stayed = await page.evaluate(() => window.__stay === 1).catch(() => false)
    console.log(`     ${size.name}: page stayed after warming: ${stayed}`)
    if (stayed) break
    await page.waitForSelector('.terrain-hotbar, .touchops__commit', { state: 'attached', timeout: 120_000 })
    await page.waitForTimeout(5000)
  }
  if (await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().live)) throw new Error('not LOCAL: stopping')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  // A stranger's h12 bag: a message, a shard-less letter with a coin-free note, and their Region Marker.
  const makeBag = async () => {
    let finalizeEvent, generateSecretKey
    try { ({ finalizeEvent, generateSecretKey } = await import('/node_modules/.vite/deps/nostr-tools_pure.js')) } catch { finalizeEvent = null }
    const h = await import('/src/lib/hidden.ts')
    const { regionKeyAt } = await import('/src/lib/shardCrypto.ts')
    const mk = await import('/src/lib/marker/markerEntry.ts')
    const { summarizeBag } = await import('/src/lib/loot.ts')
    const { useLootStore } = await import('/src/hooks/useLoot.ts')
    const { useShards } = await import('/src/store/useShards.ts')
    const { useLootView } = await import('/src/store/useLootView.ts')
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const sk = finalizeEvent ? generateSecretKey() : null
    const sign = finalizeEvent ? async (t) => finalizeEvent(t, sk) : async (t) => useCyberspace.getState().signEvent(t)
    const at = { x: (1n << 80n) + 0x123n, y: (1n << 70n) + 0x456n, z: (1n << 82n) + 0x789n }
    const rk = regionKeyAt(at, 12, 20)
    const now = Math.floor(Date.now() / 1000)
    const msg = await sign(h.messageInnerTemplate('Old servers, kept warm.', at, 1, 2))
    const marker = await sign(mk.markerTemplate(mk.placingFields({ ...at, x: at.x + 3n }, 0, 'Quiet Stacks', 'Old servers, kept warm.', now - 120)))
    const outer = await sign(await h.bagTemplate([msg, marker], rk.key, rk.lookupId, 12, now))
    const found = await h.unbag(outer, rk.key)
    const item = summarizeBag(outer)
    const discovered = { ...useShards.getState().discovered }
    for (const f of found) discovered[f.eventId] = f
    useShards.setState({ discovered })
    useLootStore.setState((s) => ({ items: [item, ...s.items.filter((i) => i.bagId !== item.bagId)], status: 'ready' }))
    window.__markerBag = item
    window.__markerFound = found
    return { stranger: !!finalizeEvent, found: found.length, reading: JSON.stringify(h.bagReading(outer.id)), bagId: outer.id, item: !!item }
  }
  // The Escapes above fold the menu: open it again, and unfold DISCOVERED BAGS.
  const openMenu = async () => {
    (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(true)
    const pl = (await import('/src/store/usePanelLayout.ts')).usePanelLayout
    const { discovered: _d, ...rest } = pl.getState().collapsed
    pl.setState({ collapsed: rest })
  }
  // A cold dev server reloads the page once it has bundled a module first asked for here, which loses what was made:
  // make the bag and open the menu until a page stays put for 10 s after.
  let made = null
  for (let tries = 0; tries < 4; tries++) {
    made = await page.evaluate(async ([mk, om]) => {
      window.__stay = 1
      const made = await (0, eval)(`(${mk})`)()
      await (0, eval)(`(${om})`)()
      return made
    }, [makeBag.toString(), openMenu.toString()]).catch((e) => ({ error: e.message }))
    await page.waitForTimeout(10_000)
    const stayed = await page.evaluate(() => window.__stay === 1).catch(() => false)
    console.log(`     ${size.name}: page stayed after making the bag: ${stayed}`)
    if (stayed && !made.error) break
    await page.waitForSelector('.terrain-hotbar, .touchops__commit', { state: 'attached', timeout: 120_000 })
    await page.waitForTimeout(5000)
  }
  note(made.found === 1 && made.reading.includes('Quiet Stacks'), `${size.name}: bag made ${JSON.stringify(made)}`)
  await page.waitForTimeout(1500)
  // Put the bag back if a relay read dropped it meanwhile.
  const keep = () => page.evaluate(async () => {
    const { useLootStore } = await import('/src/hooks/useLoot.ts')
    const { useShards } = await import('/src/store/useShards.ts')
    const { bagReading } = await import('/src/lib/hidden.ts')
    const item = window.__markerBag
    const hadItem = !!item && useLootStore.getState().items.some((i) => i.bagId === item.bagId)
    if (item && !hadItem) useLootStore.setState((s) => ({ items: [item, ...s.items], status: 'ready' }))
    const missing = (window.__markerFound ?? []).filter((f) => !useShards.getState().discovered[f.eventId])
    if (missing.length) { const discovered = { ...useShards.getState().discovered }; for (const f of missing) discovered[f.eventId] = f; useShards.setState({ discovered }) }
    return { hadItem, missingFound: missing.length, reading: !!(item && bagReading(item.bagId)), panels: [...document.querySelectorAll('section.panel h2')].map((h) => h.textContent).join('|'), rows: document.querySelectorAll('.loot__row').length, signposts: document.querySelectorAll('.lucide-signpost').length }
  })
  console.log(`     ${size.name}: before the row ${JSON.stringify(await keep())}`)
  await page.waitForTimeout(1500)
  console.log(`     ${size.name}: after keep ${JSON.stringify(await keep())}`)
  const row = page.locator('.loot__row', { has: page.locator('.lucide-signpost') }).first()
  note((await row.count()) === 1, `${size.name}: a DISCOVERED row wears the signpost`)
  await row.scrollIntoViewIfNeeded().catch(() => {})
  await page.waitForTimeout(500)
  const panel = row.locator('xpath=ancestor::section[contains(@class,"panel--loot")][1]')
  await page.screenshot({ path: `${OUT}/${size.name}-1-discovered-screen.png` })
  if (await panel.count()) await panel.screenshot({ path: `${OUT}/${size.name}-2-discovered-panel.png` }).catch((e) => console.log('panel shot', e.message))
  await keep()
  await row.locator('.loot__open').dispatchEvent('click', {}, { timeout: 15_000 })
  await page.waitForTimeout(1200)
  const rec = page.locator('.lootd')
  const recText = await rec.textContent().catch(() => '')
  note(/Quiet Stacks/.test(recText) && /GRID/.test(recText) && !/cannot be read/.test(recText), `${size.name}: the record lists the Marker`)
  await page.screenshot({ path: `${OUT}/${size.name}-3-record.png` })
  await rec.screenshot({ path: `${OUT}/${size.name}-4-record-card.png` }).catch(() => {})
  if (errors.length) note(false, `${size.name}: page errors ${[...new Set(errors)].join('; ')}`)
  await ctx.close()
}
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all ok')
process.exit(failed ? 1 : 0)
