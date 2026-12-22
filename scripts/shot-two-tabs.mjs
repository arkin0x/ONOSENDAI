// Throwaway: two tabs strike one build at the same moment; what the second is told, on a phone's screen. LOCAL, a throwaway key, every socket answered here.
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
const cells = await one.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), { QUARRY_CHARGE_RECIPE: R } = await import('/src/lib/blueprint/recipes.ts'), { cellIndex } = await import('/src/lib/blueprint/format.ts')
  const T = t.useTerrain.getState, s = t.terrainSession, [hx, hy, hz] = t.offsetOf(s, t.headNow()), cells = [], said = []
  const room = []
  for (let x = -6; x <= 6; x++) for (let y = -4; y <= 5; y++) for (let z = 1; z <= 10; z++) if (s.world.blockCs(hx + x, hy + y, hz + z)) room.push([hx + x, hy + y, hz + z])
  said.push(T().clear(room))
  await new Promise((r) => setTimeout(r, 2000))
  for (let x = 0; x < R.size[0]; x++) for (let y = 0; y < R.size[1]; y++) for (let z = 0; z < R.size[2]; z++) {
    const id = R.cells[cellIndex(R.size, x, y, z)], c = [hx - 1 + x, hy - 1 + y, hz + 5 + z]
    if (!id) continue
    T().carry(id, 1)
    if (!T().inventory.hotbar.includes(id)) T().assignSlot(id, 8)
    T().selectSlot(T().inventory.hotbar.indexOf(id))
    if (!T().place(null, { cell: c, eye: null })) said.push([c, id, T().message])
    cells.push(c)
  }
  await new Promise((r) => setTimeout(r, 2500))
  return { cells, said }
})
console.log('placed', JSON.stringify(cells))
const two = await open('second')
await two.waitForTimeout(4000)
await two.bringToFront()
const at = Date.now() + 2500
const strike = (page) => page.evaluate(async ([cell, at]) => {
  const { strike } = await import('/src/lib/blueprint/smashRun.ts'), { useTerrain } = await import('/src/store/useTerrain.ts'), { useBlueprints } = await import('/src/store/useBlueprints.ts')
  const said = [], stop = useTerrain.subscribe((s, p) => { if (s.message !== p.message && s.message) said.push(s.message) })
  await new Promise((r) => setTimeout(r, at - Date.now()))
  await strike(cell, false)
  stop()
  return { said, prizes: useBlueprints.getState().toys.length }
}, [cells.cells[0], at])
const said = two.waitForFunction(() => document.body.innerText.includes('Another tab changed this.'), null, { timeout: 60_000, polling: 100 }).then(() => two.screenshot({ path: `${OUT}/second-390x844.png` }), () => console.log('never drawn'))
const got = await Promise.all([strike(one), strike(two)])
await said
console.log('first', JSON.stringify(got[0]), 'second', JSON.stringify(got[1]))
await one.bringToFront(); await one.screenshot({ path: `${OUT}/first-390x844.png` })
await browser.close()
process.exit(got[0].prizes + got[1].prizes === 1 ? 0 : 1)
