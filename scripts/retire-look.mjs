// Throwaway: someone added to the Crew, the app loaded again: is the Crew still there? LOCAL, a throwaway key, every socket answered here.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'
const URL0 = process.argv[2], OUT = process.argv[3] ?? 'shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const sk = new Uint8Array(32).fill(9), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let ctx = null
const fresh = async () => {
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (LOCAL.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  // Every read (none inside a write) of a kept row whose key holds `probe:fail` fails, on that page.
  await ctx.addInitScript(() => {
    let what = null; try { what = localStorage.getItem('probe:fail') } catch { /* no page yet */ }
    if (!what) return
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (k) {
      if (this.transaction.mode === 'readonly' && String(k).includes(what)) { window.__failed = (window.__failed ?? 0) + 1; throw new DOMException('a read that fails', 'UnknownError') }
      return get.call(this, k)
    }
  })
  await ctx.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
}
const open = async (name) => {
  const page = await ctx.newPage()
  page.setDefaultTimeout(240_000)
  page.on('pageerror', (e) => console.log(name, 'page error', e.message))
  await page.goto(URL0, { waitUntil: 'load' }); await page.waitForTimeout(9000)
  for (let i = 0; i < 30; i++) {
    const ok = await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      const t = await import('/src/store/useTerrain.ts')
      if (!t.terrainSession) { (await import('/src/store/padMode.ts')).enterTerrainMode(); (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false) }
      const s = t.terrainSession
      if (!s || s.kept !== 'ready' || !s.world.slots.length) return false
      const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts'), h = t.headNow(), key = chunkKey(chunkOf(h.x, h.y, h.z, s.plane))
      if (!s.world.slotByKey(key)?.surveyed) { await t.useTerrain.getState().survey(key); return false }
      return !!s.world.slotByKey(key)?.blocks
    }).catch((e) => { console.log(name, String(e.message).slice(0, 120)); return false })
    if (ok) return page
    await page.waitForTimeout(3000)
  }
  await page.screenshot({ path: `${OUT}/${name}-not-ready.png` })
  throw new Error(`${name} not ready`)
}


const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } }
for (const [name, size] of Object.entries(SIZES)) {
  await fresh()
  let page = await open('first'); await page.waitForTimeout(3000)
  console.log(name, 'key at first |', await page.evaluate(async () => { const { builderRecord } = await import('/src/lib/terrain/builderKey.ts'); const { useCyberspace } = await import('/src/store/useCyberspace.ts'); return builderRecord(useCyberspace.getState().identity.pubkey)?.current?.slice(0, 8) }))
  await page.evaluate(() => localStorage.setItem('probe:fail', '|builder')); await page.close()
  page = await open('failing'); await page.setViewportSize(size)
  const button = page.locator('.terrain-adv__retire'), box = async () => JSON.stringify(await button.boundingBox())
  for (let i = 0; i < 12 && !(await button.count()); i++) {
    const was = await page.evaluate(async () => {
      const t = (await import('/src/store/useTerrain.ts')).useTerrain, b = (await import('/src/terrain/bagOpen.ts')).useBagOpen
      const now = { sheet: t.getState().sheet, active: t.getState().active, tab: b.getState().tab, seen: [...document.querySelectorAll('[role=dialog], .terrain-sheet')].map((e) => e.className) }
      ;(await import('/src/terrain/openBag.ts')).openBagOn('advanced')
      return now
    })
    console.log(name, 'opening', JSON.stringify(was))
    await page.waitForTimeout(5000)
    await page.screenshot({ path: `${OUT}/${name}-0-opening.png` })
  }
  if (!(await button.count())) { await ctx.close(); continue }
  await button.scrollIntoViewIfNeeded()
  const shot = async (what) => { console.log(name, what, '|', await button.textContent(), '|', await page.locator('.terrain-adv__said').textContent(), '|', await box()); await page.screenshot({ path: `${OUT}/${name}-${what}.png` }) }
  await shot('1-before')
  await button.click(); await button.click(); await page.waitForTimeout(300); await shot('2-waiting')
  await page.waitForFunction(() => document.querySelector('.terrain-adv__said')?.textContent, null, { timeout: 60_000 }).catch(() => console.log(name, 'nothing said in a minute'))
  await shot('3-could-not')
  console.log(name, 'reads failed |', await page.evaluate(() => window.__failed), '|', JSON.stringify(await page.evaluate(async () => {
    const d = await new Promise((r, j) => { const o = indexedDB.open('onosendai:terrain'); o.onsuccess = () => r(o.result); o.onerror = () => j(o.error) })
    const rows = await new Promise((r, j) => { const q = d.transaction(['meta'], 'readonly').objectStore('meta').getAll(); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error) })
    d.close()
    return rows.filter((x) => String(x.key).endsWith('|builder')).map((x) => ({ current: x.value.current.slice(0, 8), keys: x.value.keys.map((k) => [k.pub.slice(0, 8), !!k.retire]) }))
  })))
  await ctx.close()
}
await browser.close()
