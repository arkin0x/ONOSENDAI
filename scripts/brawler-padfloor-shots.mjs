/**
 * brawler-padfloor-shots.mjs: the Brawler's WORK PAD fixes of 2026-12-29 (owner: "when i turn on gravity, i fall
 * thorugh the build pad"; "it's supposed to be deployed out the back of the ship"; "the placement cursor is red but i
 * get no error"), on a device with nothing set up but `?ship=1&swarm=1` (preview grants), over a room dug to open air
 * (nothing under the pad but the pad):
 *   padfloor-deploy-behind-0, -30, -60   the ship turned 0, 30 and 60 degrees: the pad out its back (or the side
 *                                        nearest it), the ship outside the guards; seen over your shoulder, facing it
 *   padfloor-gravity                     GRAVITY on, a few seconds, walked about: still standing on the glass
 *   padfloor-cursor-valid                a block in hand, air placing on, the ghost over the pad: the block's colour
 *   padfloor-cursor-red                  the ghost in the ship's room by the pad: red, as PLACE refuses there
 * SHOT_SCREEN picks one screen (390x844 by default here; 1440x900 too). In LOCAL with a throwaway key; every socket is
 * answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-padfloor-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-padfloor-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => (process.env.SHOT_SCREEN ?? '390x844').split(',').includes(x.name))) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('crash', () => { bad++; console.log(`[${name}] the page crashed`) })
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log(`[${name}] navigated: ${f.url()}`) })
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(4000)
  const dismiss = () => page.evaluate(() => {
    for (const b of document.querySelectorAll('.bp-unlock__close')) b.click()
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
    const chips = [...document.querySelectorAll('div, section, aside')].filter((e) => /^NEW BLUEPRINT/i.test((e.textContent ?? '').trim()) && e.querySelector('button'))
    const chip = chips.sort((a, b) => (a.textContent ?? '').length - (b.textContent ?? '').length)[0]
    for (const b of chip?.querySelectorAll('button') ?? []) if (!(b.textContent ?? '').trim()) b.click()
  })
  await dismiss()
  const shot = async (what) => { await dismiss(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/padfloor-${what}-${name}.png`, timeout: 90000 }) }
  const slotOf = () => page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
  })
  const press = (i) => page.evaluate(async (i) => { (await import('/src/terrain/Hotbar.tsx')).pressSlot(i) }, i)
  const state = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), sh = await import('/src/store/useShip.ts'), d = await import('/src/lib/ships/drive.ts')
    const s = t.terrainSession
    return { seated: sh.useShip.getState().seated?.id ?? null, placed: !!w.useWorkPad.getState().placed, pad: !!w.useWorkPad.getState().pad, frozen: d.shipDrive.frozen, at: s ? t.offsetOf(s, t.headNow()) : null, slot: t.useTerrain.getState().inventory.slot, say: t.useTerrain.getState().message ?? null }
  })
  const bi = await slotOf()
  if (bi < 0) { check(name, 'the Brawler on the bar', false); await ctx.close(); continue }

  // A wide room round you dug to open air, down to well under where the pad's floor goes: nothing holds you there but the pad.
  const dug = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    const keys = new Set()
    for (const x of [-28, 0, 28]) for (const y of [-12, 0]) for (const z of [-28, 0, 28]) { const sl = s.world.slotAtCs(at[0] + x, at[1] + y, at[2] + z); if (sl && !sl.own) keys.add(sl.key) }
    for (const k of keys) { try { await t.useTerrain.getState().survey(k, { anyReach: true }) } catch {} }
    await new Promise((r) => setTimeout(r, 4000))
    let n = 0
    for (let x = -28; x <= 28; x++) for (let z = -28; z <= 28; z++) for (let y = -12; y <= 8; y++) if (s.world.setCs(at[0] + x, at[1] + y, at[2] + z, 0)) n++
    s.version++
    t.useTerrain.setState({})
    return n
  })
  console.log(`[${name}] dug ${dug}`)
  // A block in hand for the cursor pictures, kept in the bag the way it records them.
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; t.getState().carry(1, 64) })

  const deg = (d) => ({ x: Math.sin((d * Math.PI) / 180), y: 0, z: -Math.cos((d * Math.PI) / 180) })
  /** Turned `d` degrees in the seat, then the pad set down: where it went, and where you and the ship are. */
  const deployAt = async (d) => {
    await page.evaluate(async (f) => { (await import('/src/lib/walkLook.ts')).faceWalkToward(f) }, deg(d))
    await page.waitForTimeout(1500)
    const ok = await page.evaluate(async () => (await import('/src/store/workPadStore.ts')).toggleWorkPad())
    await page.waitForTimeout(2500)
    return page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), wp = await import('/src/lib/ships/workPad.ts')
      const s = t.terrainSession, p = w.useWorkPad.getState().pad, placed = w.useWorkPad.getState().placed
      if (!p || !placed) return { ok: false, say: t.useTerrain.getState().message }
      const ship = t.offsetOf(s, placed.at), you = t.offsetOf(s, t.headNow())
      return { ok: true, back: wp.padBack(placed.fwd, p.down), fwd: placed.fwd, lo: p.lo, hi: p.hi, ship, you, shipInArea: wp.inPadArea(p, ...ship), youOn: wp.padLocal(p, ...you) }
    }).then((r) => ({ ...r, toggled: ok }))
  }
  /** Over your shoulder, turned to face the ship: the pad in front of the camera, the ship past its guards. */
  const lookAtShip = async (back) => {
    await page.evaluate(async (back) => {
      const f = { x: 0, y: 0, z: 0 }
      f[['x', 'y', 'z'][back.i]] = -back.dir
      ;(await import('/src/lib/walkLook.ts')).faceWalkToward(f)
    }, back)
    await page.waitForTimeout(1200)
    await page.evaluate(async () => { const fv = await import('/src/store/followView.ts'); fv.openFollow(); fv.zoomFollow(1) })
    await page.waitForTimeout(800)
    await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 160 * innerWidth / 1440) })
    await page.waitForTimeout(2500)
  }
  const leaveView = async () => { await page.evaluate(async () => { (await import('/src/store/followView.ts')).closeFollow() }); await page.waitForTimeout(1000) }
  const backInSeat = async () => {
    await press(bi)
    await page.waitForTimeout(3000)
    await page.evaluate(async () => { (await import('/src/store/workPadStore.ts')).stowWorkPad() })
    await page.waitForTimeout(1000)
  }

  await press(bi)
  await page.waitForTimeout(6000)
  await dismiss()
  let st = await state()
  check(name, 'seated in the Brawler', st.seated === 'brawler', JSON.stringify(st))
  for (const d of [0, 30, 60]) {
    const r = await deployAt(d)
    const want = d < 45 ? { i: 2, dir: 1 } : { i: 0, dir: -1 }
    check(name, `turned ${d}: set down`, r.ok && r.toggled, JSON.stringify(r))
    if (!r.ok) { await ctx.close(); break }
    // The heading the ship really had (the view's facing as the seat holds it) decides the way; the picture shows it.
    check(name, `turned ${d}: out the back (or the side nearest it), the ship outside, you on it by the near edge`, !r.shipInArea && !!r.youOn && r.youOn[1] === 0, `back ${JSON.stringify(r.back)} (for a pure ${d} turn: ${JSON.stringify(want)}) fwd ${r.fwd.map((v) => v.toFixed(2))} ship ${r.ship} you ${r.you} pad ${r.lo}..${r.hi}`)
    await lookAtShip(r.back)
    await shot(`deploy-behind-${d}`)
    await leaveView()
    if (d !== 60) await backInSeat()
  }

  // GRAVITY on, standing on the pad over open air: a few seconds, a few steps, still on its floor.
  const g = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), wp = await import('/src/lib/ships/workPad.ts'), wk = await import('/src/store/useWalk.ts')
    const s = t.terrainSession, p = w.useWorkPad.getState().pad
    // From its middle, so the steps below stay on it.
    const mid = wp.padCell(p, 8, 0, 8), o = s.world.origin
    wk.placeWalker({ x: o.x + BigInt(mid[0]), y: o.y + BigInt(mid[1]), z: o.z + BigInt(mid[2]) })
    await new Promise((r) => setTimeout(r, 800))
    wk.useWalk.getState().setGravity(true)
    await new Promise((r) => setTimeout(r, 2500))
    const a = wp.padLocal(p, ...t.offsetOf(s, t.headNow()))
    for (const n of ['left', 'left', 'away', 'away', 'right']) { wk.useWalk.getState().press(n); await new Promise((r) => setTimeout(r, 400)) }
    await new Promise((r) => setTimeout(r, 2500))
    const b = wp.padLocal(p, ...t.offsetOf(s, t.headNow()))
    return { gravity: wk.useWalk.getState().gravity, falling: wk.fallState() !== null, a, b }
  })
  check(name, 'GRAVITY on over open air: standing on the pad, walked about, never falling', g.gravity && !g.falling && g.a?.[1] === 0 && g.b?.[1] === 0, JSON.stringify(g))
  await page.evaluate(async () => { const fv = await import('/src/store/followView.ts'); fv.openFollow(); fv.zoomFollow(0.6) })
  await page.waitForTimeout(800)
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 120 * innerWidth / 1440) })
  await page.waitForTimeout(2500)
  await shot('gravity')
  await leaveView()

  // The cursor: a block in hand, air placing on. Over the pad, facing into it: the block's own colour.
  const ghostAt = async (face, distance) => page.evaluate(async ([face, distance]) => {
    const t = await import('/src/store/useTerrain.ts'), w = await import('/src/store/workPadStore.ts'), wp = await import('/src/lib/ships/workPad.ts')
    const ap = (await import('/src/store/useAirPlace.ts')).useAirPlace, sw = await import('/src/store/airSwitch.ts'), lk = await import('/src/lib/walkLook.ts')
    sw.setAirPlacing(true)
    const inv = t.useTerrain.getState().inventory
    const slot = inv.hotbar.findIndex((h) => h === 1)
    if (slot >= 0) t.useTerrain.getState().selectSlot(slot); else t.useTerrain.getState().assignSlot(1, (inv.slot + 1) % inv.hotbar.length)
    ap.getState().nudge(distance - ap.getState().distance)
    const p = w.useWorkPad.getState().pad, placed = w.useWorkPad.getState().placed
    const back = wp.padBack(placed.fwd, p.down)
    // Stood where the pad set you down: one row in from its edge nearest the ship.
    const s = t.terrainSession, o = s.world.origin
    const spot = wp.padSpot(p, t.offsetOf(s, placed.at), placed.fwd, () => true)
    ;(await import('/src/store/useWalk.ts')).placeWalker({ x: o.x + BigInt(spot[0]), y: o.y + BigInt(spot[1]), z: o.z + BigInt(spot[2]) })
    await new Promise((r) => setTimeout(r, 800))
    const f = { x: 0, y: 0, z: 0 }
    f[['x', 'y', 'z'][back.i]] = face * back.dir
    // Level: whatever the views before left of the look up or down is let go first.
    lk.clearWalkLook()
    lk.faceWalkToward(f)
    await new Promise((r) => setTimeout(r, 2500))
    const { terrainCursor } = await import('/src/lib/terrain/terrainCursor.ts')
    const { walkFacing } = await import('/src/lib/walkEye.ts')
    const cell = terrainCursor.air?.cell ?? null
    return { facing: walkFacing.forward, you: t.offsetOf(t.terrainSession, t.headNow()), ghost: ap.getState().ghost, cell, onPad: cell ? wp.inPadArea(p, ...cell) : null, why: terrainCursor.air ? t.airRefusal(t.terrainSession, terrainCursor.air) : null }
  }, [face, distance])
  let c = await ghostAt(1, 3)
  check(name, 'the ghost over the pad: ok (its colour, not red)', c.ghost === 'ok' && c.onPad === true, JSON.stringify(c))
  await shot('cursor-valid')
  // Turned round to the ship by the pad, the ghost in its room: red, as PLACE refuses there.
  c = await ghostAt(-1, 6)
  check(name, 'the ghost in the ship\'s room: bad (red)', c.ghost === 'bad', JSON.stringify(c))
  await shot('cursor-red')
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
