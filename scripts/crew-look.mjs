// Throwaway: someone added to the Crew, the app loaded again: is the Crew still there? LOCAL, a throwaway key, every socket answered here.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'
const URL0 = process.argv[2], OUT = process.argv[3] ?? 'shots'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const sk = new Uint8Array(32).fill(9), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { if (LOCAL.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
await ctx.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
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
const one = await open('first')
const crew = (page) => page.evaluate(async () => { const m = await import('/src/store/terrainShare.ts'); return m.useShare.getState().crew })
const add = (page, c) => page.evaluate(async (c) => (await import('/src/store/terrainShare.ts')).addCrew(c.repeat(32)), c)
console.log('added', await add(one, 'ab'), 'crew', JSON.stringify(await crew(one)))
await one.waitForTimeout(3000); await one.screenshot({ path: `${OUT}/crew.png` }); await one.close()
for (let i = 0; i < 4; i++) {
  const again = await open(`load ${i + 1}`)
  await again.waitForTimeout(6000)
  console.log('load', i + 1, 'crew', JSON.stringify(await crew(again)).slice(0, 60))
  await again.close()
}
await browser.close()
