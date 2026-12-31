/**
 * mossweave-walls-shots.mjs: Mossweave catches you on walls and ceilings (on for everyone, nothing asked in the address), in a page
 * opened as a player opens it. A rock floor, a Mossweave wall ahead with a one-block Mossweave step on it and rock
 * beside it, and a Mossweave ceiling. With the switch off the wall is only a wall. On: walking into the wall, it has
 * you, the view comes round so the wall is under your feet and the button reads CAUGHT; you walk up it, over the step,
 * still caught; a tap on CAUGHT lets go, the view comes upright and the world's gravity has you; walked sideways to where
 * its Mossweave ends and rock carries on, you stop on the last Mossweave block, still caught, and a tap lets go; a jump into the ceiling has you, upside down; with GRAVITY off nothing does.
 * At 412x915 and 1440x900, in LOCAL with a throwaway key; every socket is answered here and every other host blocked,
 * so nothing reaches a relay.
 *
 *   node scripts/mossweave-walls-shots.mjs http://localhost:5341 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'mossweave-walls-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ w: 1440, h: 900, touch: false }, { w: 412, h: 915, touch: true }].filter((s) => !process.env.W || Number(process.env.W) === s.w)
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
const bad = []
const check = (s, what, ok, got) => { console.log(`${s} ${ok ? 'ok' : 'WRONG'}: ${what}${got === undefined ? '' : ` (${JSON.stringify(got)})`}`); if (!ok) bad.push(`${s} ${what}`) }
for (const size of SIZES) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => { console.log(`${s} page error: ${e.message}`); bad.push(`${s} page error`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { console.log(`${s} console: ${m.text().slice(0, 600)}`); bad.push(`${s} shader error`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}-${s}.png` }); console.log(`${s} ${name}`) }
  await page.goto(`${BASE}/`)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  // Asked until the terrain is there: a slow machine takes its time to open.
  for (let i = 0; i < 30; i++) {
    // Already in the mode with no terrain yet (its opening gave up on a slow start): the terrain's own opening, asked again.
    await page.evaluate(async (again) => { if (again) await (await import('/src/store/useTerrain.ts')).useTerrain.getState().enter().catch(() => undefined); else (await import('/src/store/padMode.ts')).enterTerrainMode() }, i > 0)
    await page.waitForTimeout(4000)
    if (await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).terrainSession !== null)) break
    console.log(`${s} waiting for the terrain (${i + 1})`)
  }
  await page.waitForTimeout(3000)
  // Open air all round, yours to build in.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const w = t.terrainSession.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    t.terrainSession.version++
  })
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; for (const [id, n] of (await import('/src/lib/materials/materialGrant.ts')).KIT) t.getState().carry(id, n) })
  await page.waitForTimeout(6000)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(4, 60); (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }) })
  const place = (blocks) => page.evaluate(async (blocks) => {
    const t = await import('/src/store/useTerrain.ts')
    const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    const st = () => t.useTerrain.getState()
    let n = 0
    for (const [x, y, z, id] of blocks) {
      if (!st().inventory.hotbar.includes(id)) st().assignSlot(id, 8)
      st().selectSlot(st().inventory.hotbar.indexOf(id))
      if (st().place(null, { cell: [hx + x, hy + y, hz + z], eye: null })) n++
    }
    return n
  }, blocks)
  // Turn the view as a drag on the scene does, by CSS pixels, and wait for it to settle.
  const drag = async (dx, dy) => { await page.evaluate(async ([dx, dy]) => (await import('/src/lib/walkLook.ts')).walkLookBy(dx, dy), [dx, dy]); await page.waitForTimeout(1500) }
  // In degrees, the same turn on every screen: a drag across the whole width is a full turn (lib/walkLook.ts).
  const look = (right, down) => drag((right * size.w) / 360, (down * size.w) / 360)
  const quiet = () => page.evaluate(async () => (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }))


  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(71, 600); t.carry(1, 1200) })
  const scene = []
  // A rock floor. Nothing on it is Mossweave: only the wall and the ceiling can have you.
  for (let z = -6; z <= 6; z++) for (let x = -8; x <= 14; x++) scene.push([x, -1, z, 1])
  // The wall ahead, seventeen high: Mossweave from x -3 to 3, rock beside it. High on it, a Mossweave step one block proud, five long: a slow machine's walk does not pass over it between two looks.
  for (let y = 0; y <= 16; y++) for (let x = -3; x <= 6; x++) scene.push([x, y, 4, x <= 3 ? 71 : 1])
  // The step leaves the wall's last two columns clear, so that let go there you come down to the floor, not onto it.
  for (let x = -3; x <= 1; x++) for (let y = 7; y <= 11; y++) scene.push([x, y, 3, 71])
  // The ceiling, four over the floor, well clear of the wall.
  for (let z = -5; z <= -2; z++) for (let x = 4; x <= 9; x++) scene.push([x, 4, z, 71])
  check(s, 'the scene was built', (await place(scene)) === scene.length)
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const inv = t.useTerrain.getState().inventory; t.useTerrain.getState().selectSlot(Math.max(0, inv.hotbar.indexOf(1000))) })
  await page.waitForTimeout(5000)
  await quiet()
  const state = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const at = t.offsetOf(t.terrainSession, t.headNow()).map(Number)
    const shown = (el) => el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length > 0
    const pad = document.querySelector('.walkside .touchpad__key--down'), chip = document.querySelector('.terrain-gravity')
    const face = shown(pad) ? pad.querySelector('.touchpad__sub')?.textContent ?? null : shown(chip) ? chip.querySelector('.terrain-gravity__word')?.textContent ?? null : null
    const w = await import('/src/store/useWalk.ts'), f = w.fallState()
    const d = w.walkDown()
    const up = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().axes().up
    return { caught: (await import('/src/store/mossCaught.ts')).useMossCaught.getState().caught, gravity: w.useWalk.getState().gravity, face, at, air: f !== null || w.useWalk.getState().falling, down: `${d.dir > 0 ? '+' : '-'}${d.axis}`, up: `${up.dir > 0 ? '+' : '-'}${up.axis}` }
  })
  const start = (await state()).at
  const rel = (st) => [st.at[0] - start[0], st.at[1] - start[1], st.at[2] - start[2]]
  const walk = async (key, done, most = 90) => { let st = await state(); for (let i = 0; i < most && !done(st); i++) { await page.keyboard.down(key); await page.waitForTimeout(90); await page.keyboard.up(key); await page.waitForTimeout(260); st = await state() } return st }
  const until = async (done, ms = 10000) => { let x = await state(); for (let t = 0; t < ms && !done(x); t += 50) { await page.waitForTimeout(50); x = await state() } return x }
  const landed = async () => { await until((x) => !x.air); await page.waitForTimeout(1200); return state() }
  // Let go and brought down: the let-go seen, the fall seen to begin (a slow machine takes a moment), then the landing.
  const broughtDown = async () => { await until((x) => !x.caught && x.up === '+y', 5000); await until((x) => x.air, 3000); return landed() }
  const walls = (on) => page.evaluate(async (on) => (await import('/src/lib/materials/mossWalls.ts')).setMossWallsForTest(on), on)
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true); (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false }) })
  await page.waitForTimeout(2500)
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})

  // 0. The page was opened with the switch.
  check(s, 'opened with nothing asked, Mossweave walls are on', await page.evaluate(async () => (await import('/src/lib/materials/mossWalls.ts')).mossWallsOn()))
  let st = await state()
  check(s, 'on the rock floor nothing has you', !st.caught && st.gravity && st.down === '-y' && st.up === '+y', st)

  // 1. Without the switch the wall is only a wall.
  await walls(false)
  st = await walk('KeyW', (x) => rel(x)[2] >= 3, 40)
  for (let i = 0; i < 4; i++) { await page.keyboard.down('KeyW'); await page.waitForTimeout(200); await page.keyboard.up('KeyW'); await page.waitForTimeout(200) }
  st = await state()
  check(s, 'without the switch, a Mossweave wall walked into is only a wall', rel(st)[2] === 3 && !st.caught && st.up === '+y' && st.down === '-y', { ...st, at: rel(st) })
  await shot('1-switch-off-only-a-wall')

  // 2. With it: walked into, the wall has you, and the view comes round.
  await walls(true)
  await walk('KeyS', (x) => rel(x)[2] <= 1, 30)
  // Short presses, never a held key: on a slow machine a held key has you far up the wall before it is let go.
  const taken = await walk('KeyW', (x) => x.caught, 40)
  await shot('2-coming-round')
  await page.waitForTimeout(1200)
  st = await state()
  check(s, 'walked into, the wall has you: down is into it, the view has come round, and the button reads CAUGHT', taken.caught && st.caught && st.down === '+z' && st.up === '-z' && st.face === 'CAUGHT' && rel(st)[2] === 3, { ...st, at: rel(st) })
  await shot('2-on-the-wall')

  // 3. A little way up the wall, a tap on CAUGHT lets go: upright again, and the world's gravity has you.
  st = await walk('KeyW', (x) => rel(x)[1] >= 2 || !x.caught, 30)
  check(s, 'you walk up the wall, still caught', st.caught && rel(st)[1] >= 2 && rel(st)[1] <= 6 && rel(st)[2] === 3, { at: rel(st), caught: st.caught })
  await shot('3-up-the-wall')
  if (size.touch) await page.locator('.walkside .touchpad__key--down').first().tap({ force: true })
  else await page.locator('.terrain-gravity').first().click()
  st = await broughtDown()
  check(s, 'a tap on CAUGHT lets go: the view is upright, gravity is still on, and you come down to the floor', !st.caught && st.gravity && st.up === '+y' && st.down === '-y' && rel(st)[1] === 0 && st.face === 'GRAVITY', { ...st, at: rel(st) })
  await shot('3-let-go-on-the-floor')

  // 4. Caught again, and up over the wall's one-block step, still caught.
  await walk('KeyS', (x) => rel(x)[2] <= 1, 30)
  await walk('KeyW', (x) => x.caught, 40)
  await page.waitForTimeout(1200)
  st = await state()
  check(s, 'the wall takes you again', st.caught && st.down === '+z', { ...st, at: rel(st) })
  st = await walk('KeyW', (x) => rel(x)[2] === 2 || rel(x)[1] >= 12 || !x.caught, 60)
  check(s, 'you walk up the wall and onto its step of one block, still caught', st.caught && rel(st)[1] >= 7 && rel(st)[1] <= 11 && rel(st)[2] === 2, { at: rel(st), caught: st.caught })
  await shot('4-on-the-step')
  st = await walk('KeyW', (x) => rel(x)[1] >= 13 || !x.caught, 60)
  check(s, 'and down off the step again, still caught', st.caught && rel(st)[1] >= 12 && rel(st)[2] === 3, { at: rel(st), caught: st.caught })
  await shot('4-high-on-the-wall')

  // 5. Sideways to where its Mossweave ends and the wall carries on in rock (x 4): you stop on the last Mossweave
  // block, still caught (the owner, 2026-12-25), and a tap on CAUGHT lets go.
  const side = rel(st)[0]
  st = await walk('KeyD', (x) => !x.caught || rel(x)[0] !== side, 20)
  // Which of D and A is +x, seen here once: the floor's walk below goes by it.
  const dPlus = rel(st)[0] > side
  const plus = dPlus ? 'KeyD' : 'KeyA'
  st = await walk(plus, (x) => !x.caught || rel(x)[0] >= 3, 60)
  // Pushed on at the rock: it does not move you, and it does not let go.
  st = await walk(plus, () => false, 6)
  check(s, 'walked sideways to where its Mossweave ends and rock carries on, you stop on the last Mossweave block, still caught', st.caught && st.down === '+z' && rel(st)[0] === 3 && rel(st)[2] === 3 && rel(st)[1] >= 12, { ...st, at: rel(st), side })
  await shot('5-stopped-where-the-moss-ends')
  if (size.touch) await page.locator('.walkside .touchpad__key--down').first().tap({ force: true })
  else await page.locator('.terrain-gravity').first().click({ force: true })
  st = await broughtDown()
  check(s, 'a tap on CAUGHT there lets go: upright, and down to the floor', !st.caught && st.gravity && st.up === '+y' && rel(st)[1] === 0 && rel(st)[0] === 3, { ...st, at: rel(st), side })
  await shot('5-off-the-moss')

  // 6. The ceiling: a jump up into it and it has you, upside down. Z lets go.
  // Level keys on the floor: S is -z, and D is +x or -x as seen on the wall. Short presses: a held key runs on.
  const goTo = async (lo, hi, tz) => {
    let x = await state()
    const inside = (q) => rel(q)[0] >= lo && rel(q)[0] <= hi
    const row = (q) => rel(q)[2] <= tz && rel(q)[2] >= tz - 1
    const legs = [rel(x)]
    // The keys go by the view, which need not lie square to the floor: a walk along one way may drift along the
    // other. So each way is put right in turn until both are, and every leg is written down.
    for (let round = 0; round < 4 && !(inside(x) && row(x)); round++) {
      if (rel(x)[2] > tz) x = await walk('KeyS', (q) => rel(q)[2] <= tz, 60)
      else if (rel(x)[2] < tz - 1) x = await walk('KeyW', (q) => rel(q)[2] >= tz - 1, 60)
      legs.push(rel(x))
      if (!inside(x)) x = await walk((rel(x)[0] < lo) === dPlus ? 'KeyD' : 'KeyA', inside, 80)
      legs.push(rel(x))
    }
    console.log(`${s} walked to x ${lo}..${hi}, z ${tz - 1}..${tz}: ${JSON.stringify(legs)}`)
    await page.waitForTimeout(1200)
    return state()
  }
  st = await goTo(5, 8, -3)
  check(s, 'under the ceiling, on rock, nothing has you', !st.caught && rel(st)[0] >= 4 && rel(st)[0] <= 9 && rel(st)[2] <= -2 && rel(st)[2] >= -5 && rel(st)[1] === 0, { ...st, at: rel(st) })
  await page.keyboard.press('Space')
  st = await until((x) => x.caught, 8000)
  await page.waitForTimeout(1500)
  st = await state()
  check(s, 'a jump up into the ceiling and it has you: down is up into it, the view is turned over, the button reads CAUGHT', st.caught && st.down === '+y' && st.up === '-y' && (rel(st)[1] === 2 || rel(st)[1] === 3) && st.face === 'CAUGHT', { ...st, at: rel(st) })
  await shot('6-on-the-ceiling')
  await page.keyboard.press('KeyZ')
  st = await broughtDown()
  check(s, 'Z lets go of the ceiling: upright, gravity on, down on the floor', !st.caught && st.gravity && st.up === '+y' && rel(st)[1] === 0, { ...st, at: rel(st) })
  await shot('6-let-go-of-the-ceiling')

  // 7. With GRAVITY off, neither has you.
  await page.keyboard.press('KeyZ')
  await page.waitForTimeout(800)
  st = await state()
  check(s, 'GRAVITY is off', !st.gravity, st)
  await goTo(-2, 2, -3)
  await page.keyboard.down('KeyW')
  st = await until((x) => rel(x)[2] >= 3 || x.caught, 20000)
  await page.waitForTimeout(1500)
  await page.keyboard.up('KeyW')
  st = await state()
  check(s, 'with GRAVITY off, the wall walked into does not have you and the view stays', !st.caught && !st.gravity && st.up === '+y' && rel(st)[2] === 3, { ...st, at: rel(st) })
  await shot('7-gravity-off')
  await ctx.close()
}
await browser.close()
check('all', 'nothing was sent to a relay', sent === 0, sent)
console.log(bad.length ? `NOT GOOD: ${bad.join('; ')}` : 'ALL GOOD')
process.exit(bad.length ? 1 : 0)
