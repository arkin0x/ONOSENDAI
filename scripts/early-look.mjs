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
  // The first read of a kept row whose key holds `probe:fail` fails, once a page.
  await ctx.addInitScript(() => {
    let what = null; try { what = localStorage.getItem('probe:fail') } catch { /* no page yet */ }
    if (!what) return
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (k) {
      if (what && String(k).includes(what)) { window.__failed = String(k).replace(/^[0-9a-f]+/, 'me').slice(0, 20); what = null; throw new DOMException('a read that fails', 'UnknownError') }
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

const me = pk
// Keys are named by the first six letters of their public half; nothing secret is printed.
const kept = (page) => page.evaluate((me) => new Promise((res, rej) => {
  const o = indexedDB.open('onosendai:terrain')
  o.onerror = () => rej(o.error)
  o.onsuccess = () => {
    const q = o.result.transaction(['meta'], 'readonly').objectStore('meta').getAll()
    q.onsuccess = () => {
      o.result.close()
      const of = (what) => q.result.filter((r) => String(r.key).startsWith(`${me}|${what}`))
      const b = of('builder')[0]?.value
      res({
        builder: b ? { current: b.current.slice(0, 6), keys: b.keys.map((x) => x.pub.slice(0, 6)) } : null,
        share: of('share|').map((r) => ({ explicit: r.value.explicit, carried: r.value.carried })),
        sent: of('layer|').map((r) => r.value.eventId),
        destroyed: of('destroyed|').map((r) => (Array.isArray(r.value) ? r.value : r.value.cells).length),
      })
    }
  }
}), me)
const tell = async (what, page) => console.log(what, '| failed', await page.evaluate(() => window.__failed ?? '-'), '|', JSON.stringify(await kept(page)))
const next = async (page, name, fail) => {
  await page.evaluate((f) => (f ? localStorage.setItem('probe:fail', f) : localStorage.removeItem('probe:fail')), fail)
  await page.close()
  const p = await open(name); await p.waitForTimeout(4000); return p
}
/** One block struck away by a missile, or mined; the first solid cells of the chunk you stand in, `skip` of them passed over. */
const take = (page, how) => page.evaluate(async (how) => {
  const t = await import('/src/store/useTerrain.ts'), { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const s = t.terrainSession, h = t.headNow(), key = chunkKey(chunkOf(h.x, h.y, h.z, s.plane)), o = s.world.origin
  const at = [h.x - o.x, h.y - o.y, h.z - o.z].map(Number), T = t.useTerrain.getState()
  for (let r = 0; r < 12; r++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) for (let x = -r; x <= r; x++) {
    const c = [Math.floor(at[0]) + x, Math.floor(at[1]) + y, Math.floor(at[2]) + z]
    if (s.world.blockCs(...c) <= 0 || s.world.locate(...c).slot?.key !== key) continue
    if (how === 'strike' ? T.strike([{ at: c, loose: false }]).length : T.mine({ cell: c, normal: [0, 1, 0], distance: 1 })) return `${how} ok`
  }
  return `${how}: nothing taken`
}, how)

await fresh()
let page = await open('first'); await page.waitForTimeout(4000)
await tell('1 first visit', page)
page = await next(page, 'load'); await tell('2 loaded again', page)
page = await next(page, 'builder read fails', '|builder'); await tell('3 the builder read fails', page)
page = await next(page, 'load'); await tell('4 loaded again', page)
await ctx.close()

await fresh()
page = await open('first'); await page.waitForTimeout(3000)
console.log(await take(page, 'strike'), await take(page, 'strike'), await take(page, 'strike')); await page.waitForTimeout(3000)
await tell('5 three struck', page)
page = await next(page, 'destroyed read fails', '|destroyed|'); console.log(await take(page, 'strike')); await page.waitForTimeout(3000)
await tell('6 the destroyed read fails, one more struck', page)
await page.evaluate((me) => new Promise((res, rej) => {
  const o = indexedDB.open('onosendai:terrain')
  o.onsuccess = () => {
    const tx = o.result.transaction(['meta'], 'readwrite'), m = tx.objectStore('meta'), q = m.getAll()
    q.onsuccess = () => {
      const row = q.result.find((r) => String(r.key).startsWith(`${me}|share|`))
      if (!row) return
      m.put({ ...row, value: { ...row.value, explicit: [5, 6], carried: [7] } })
      const chunk = row.key.split('|share|')[1]
      m.put({ key: `${me}|layer|${chunk.slice(chunk.indexOf(':') + 1)}`, value: { plaintext: null, eventId: 'sent-before', builder: null, createdAt: 1000 } })
    }
    tx.oncomplete = () => { o.result.close(); res() }; tx.onerror = () => rej(tx.error)
  }
}), me)
await tell('7 chunk row filled in', page)
page = await next(page, 'share read fails', '|share|'); await tell('8 the chunk read fails', page)
console.log(await take(page, 'mine')); await page.waitForTimeout(4000)
await tell('9 one block mined', page)
await page.screenshot({ path: `${OUT}/last.png` })
await browser.close()
