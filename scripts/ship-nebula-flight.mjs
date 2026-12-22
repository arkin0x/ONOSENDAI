/**
 * ship-nebula-flight.mjs: the same place as nebula-far-probe.mjs, from the Skiff's cockpit, flown through: 8 frames,
 * 80 gibsons apart (ten seconds of the afterburner), starting D short of the cloud's middle and ending past it.
 * (Software GL draws two frames a second here, so the ship is carried a step at a time and each frame is given time.)
 *
 * nebula-far-probe.mjs: the nebulas as landmarks a long way off
 * (terrain/farTerrain.ts nebulaExtraLevels; owner, 2026-12-21, flying out
 * past surveyed ground). It finds the strongest cloud near block 101 from the
 * coordinates alone (a block of 128 gibsons whose three coarse nibbles of
 * terrain K are all at one end: lib/nebulaField.ts), stands you D blocks from
 * its middle looking at it, with a small patch of surveyed ground under you,
 * and shoots the picture. Run it with FAR=0 and FAR=16 to compare.
 *
 * LOCAL only: a throwaway identity, every non-localhost request refused,
 * every socket answered here.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   FAR=16 D=450 node scripts/nebula-far-probe.mjs http://localhost:5392/ <out dir> <label>
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5392/'
const OUT = process.argv[3] ?? 'far-terrain'
const LABEL = process.argv[4] ?? 'shot'
const PHONE = process.env.PHONE === '1'
const FAR = Number(process.env.FAR ?? 16)
/** How far from the cloud's middle you stand, in blocks. */
const D = Number(process.env.D ?? 450)
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const ctx = await browser.newContext(PHONE
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  let sent = 0
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m
      try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
      else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id, true, ''])) }
    })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${LABEL} page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|program|GLSL|WebGL/i.test(m.text())) console.log(`${LABEL} console: ${m.text().slice(0, 600)}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?far=${FAR}&ship=1`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  const found = await page.evaluate(async (D) => {
    const { coordPlace } = await import('/src/lib/coordRoute.ts')
    const { BLOCK_101_ROOT } = await import('/src/demo/script.ts')
    const { terrainNibble } = await import('/src/lib/nebulaField.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const { position, plane } = coordPlace(BLOCK_101_ROOT)
    // The 512-gibson blocks round block 101, nearest first: one whose 2^11 and 2^9 nibbles are both 4 (red) or both 0
    // (blue), seen from a place D short of its middle along +Z that is in plain space (both of its own nibbles 2), so the
    // cloud stands alone ahead of you and you are not inside one.
    const b0 = [position.x >> 9n, position.y >> 9n, position.z >> 9n]
    let best = null
    const nib = (x, y, z, bits) => terrainNibble(x, y, z, plane, bits)
    for (let r = 0; r <= 60 && !best; r++) {
      for (let dy = -2; dy <= 2 && !best; dy++) for (let dz = -r; dz <= r && !best; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
        const x = (b0[0] + BigInt(dx)) << 9n, y = (b0[1] + BigInt(dy)) << 9n, z = (b0[2] + BigInt(dz)) << 9n
        if (x < 0n || y < 0n || z < 0n) continue
        const a = nib(x, y, z, 11)
        if (a !== 4 && a !== 0) continue
        if (nib(x, y, z, 9) !== a) continue
        const yz = z + 256n - BigInt(D)
        if (yz < 0n || nib(x + 256n, y + 256n, yz, 11) !== 2 || nib(x + 256n, y + 256n, yz, 9) !== 2) continue
        best = { x: x + 192n, y: y + 192n, z: z + 192n, side: a === 4 ? 'red' : 'blue', blocksFrom101: r * 512 }
        break
      }
    }
    if (!best) return { error: 'no cloud found' }
    const mid = { x: best.x + 64n, y: best.y + 64n, z: best.z + 64n }
    // Stand D blocks short of the cloud's middle along +Z, the way the walk looks at first, level with it.
    const p = { x: mid.x, y: mid.y, z: mid.z - BigInt(D) }
    cs.setState({ position: p, cursor: { ...p }, anchor: { ...p }, scaleExp: 0, plane, anchorPlane: plane, headPlane: plane })
    return { side: best.side, blocksFrom101: best.blocksFrom101, cloud: { x: String(mid.x), y: String(mid.y), z: String(mid.z) }, you: { x: String(p.x), y: String(p.y), z: String(p.z) }, plane }
  }, D)
  console.log(`${LABEL}: ${JSON.stringify(found)}`)
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  for (let i = 0; i < 40 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  // A patch of surveyed ground under you: 5 by 5, one layer down.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const s = t.terrainSession
    if (!s) return
    const at = t.headNow()
    const c = chunkOf(at.x, at.y, at.z, cs.plane)
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n, z: c.z + 32n * BigInt(dz), plane: cs.plane })
      s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 })
    }
    s.version++
    await t.syncTerrain()
  })
  // Into the Skiff: its slot's own handler, as a tap does.
  const seated = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const i = t.getState().inventory.hotbar.indexOf(1100)
    if (i < 0) return 'no ship on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  })
  console.log(`${LABEL}: seated ${seated}`)
  await page.waitForTimeout(20000)
  const lines = []
  for (let f = 0; f < 8; f++) {
    if (f > 0) await page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const p = { ...cs.getState().position }
      p.z += 80n
      cs.setState({ position: p, cursor: { ...p }, anchor: { ...p } })
    })
    // What a second and a quarter of flight gives the clouds' workers, and no more.
    await page.waitForTimeout(1250)
    const n = await page.evaluate(async () => { let far = 0, near = 0, top = 0; window.__scene?.traverse((o) => { const l = o.userData?.nebulaLevel; if (typeof l === 'number' && o.isMesh) { top = Math.max(top, l); const c = o.geometry?.instanceCount ?? 0; if (l > 0) far += c; else near += c } }); return { top, far, near, seated: (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null } })
    lines.push(`${D - 80 * f}: near ${n.near} far ${n.far} top ${n.top}${n.seated ? '' : ' NOT SEATED'}`)
    await page.screenshot({ path: `${OUT}/${LABEL}-${f + 1}.png` })
  }
  console.log(`${LABEL}: blocks short of the cloud's middle, and the puffs drawn: ${lines.join(' | ')}`)
} finally {
  await browser.close()
}
