/**
 * chunk-lock-shots.mjs: CHUNK LOCK's look at a phone's 412x915, for comparing a change before and after (owner,
 * 2026-12-27, the lock's cost with many chunks surveyed: what you see must stay the same).
 *
 * Opens TERRAIN, lays a 5 by 5 field of flat chunks round you (as chunk-settings-shots.mjs does), stands you two
 * blocks inside the high z face of the chunk you are in, looking at it, and shoots it with the lock off (the glow wall
 * up close) and on (the lock wall, solid with its locks, and the CHUNK LOCK chip). Reports whether the wall is drawn
 * and locked in each.
 *
 * LOCAL only: a throwaway identity, every non-localhost request refused, every socket but the dev server's answered
 * here, so nothing reaches a relay.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/chunk-lock-shots.mjs http://localhost:5437/ <out dir> [label]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5437/'
const OUT = process.argv[3] ?? 'chunk-lock-shots'
const LABEL = process.argv[4] ?? 'shot'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (new globalThis.URL(ws.url()).port === new globalThis.URL(URL).port) { ws.connectToServer(); return }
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
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  for (let i = 0; i < 40 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})

  const laid = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (!s) return null
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const c = [Math.floor(hx / 32), Math.floor(hy / 32), Math.floor(hz / 32)]
    const top = hy - 1
    const squares = [4, 3, 5, 6, 8, 2]
    for (let cy = c[1] - 1; cy <= c[1]; cy++) for (let cz = c[2] - 2; cz <= c[2] + 2; cz++) for (let cx = c[0] - 2; cx <= c[0] + 2; cx++) {
      const slot = s.world.slotAt(cx, cy, cz, true)
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const X = 32 * cx + x, Y = 32 * cy + y, Z = 32 * cz + z
        let id = 0
        if (Y < top) id = 1
        else if (Y === top) id = squares[(((Math.floor((X - hx) / 8) % 6) + 6) % 6 + ((Math.floor((Z - hz) / 8) % 6) + 6) % 6) % 6]
        b[x | (z << 5) | (y << 10)] = id
      }
      s.world.setBlocks(slot.key, b.slice(), b)
      s.surveyedKeys.add(slot.key)
    }
    s.version++
    return { hx, hy, hz, c }
  })
  if (!laid) throw new Error('no field')
  await page.waitForTimeout(6000)
  // Two blocks inside the chunk's high z face, looking along it.
  await page.evaluate(async ({ hz, c }) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const st = cs.getState()
    const p = st.walking ? st.cursor : st.position
    const at = { x: p.x, y: p.y, z: p.z + BigInt(32 * c[2] + 30 - hz) }
    cs.setState({ cursor: at, position: at })
    const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput
    ti.pitch = -0.2
  }, laid)
  await page.waitForTimeout(8000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1000 }).catch(() => {})

  const drawn = () => page.evaluate(() => {
    let wall = null, locked = null
    window.__scene?.traverse((o) => { if (o.name === 'terrain-chunk-wall') { wall = o.visible; locked = o.material?.uniforms?.uLock?.value === 1 } })
    return { wall, locked }
  })
  const lock = (on) => page.evaluate(async (on) => {
    const c = await import('/src/terrain/chunkStay.ts')
    if (on) return c.stayIn(c.chunkHere())
    c.leaveStay()
    return c.stayKey() === null
  }, on)
  const shoot = async (name, want) => {
    await page.waitForTimeout(2500)
    const file = `${OUT}/${LABEL}-${name}.png`
    await page.screenshot({ path: file })
    const got = await drawn()
    const ok = got.wall === want.wall && got.locked === want.locked
    if (!ok) bad++
    console.log(`${LABEL} ${name}: ${JSON.stringify(got)} ${ok ? 'ok' : `WANTED ${JSON.stringify(want)}`} -> ${file}`)
  }
  await shoot('lock-off', { wall: true, locked: false })
  if (!(await lock(true))) { console.log('PROBLEM: the lock did not go on'); bad++ }
  await shoot('lock-on', { wall: true, locked: true })
  console.log(`events answered at the socket (none reached a relay): ${sent}`)
} finally {
  await browser.close()
}
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
