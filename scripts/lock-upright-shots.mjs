/**
 * lock-upright-shots.mjs: LOCK UPRIGHT in RIGHT SHIP's slot (hud/RightShipButton.tsx, store/lockUpright.ts; owner,
 * 2027-01-01), a Sailfin from the preview grant (`?ship=1`), at a desktop's 1440x900 and a phone's 412x915:
 *
 *   01-right-ship      tipped, unlocked: RIGHT SHIP as before
 *   02-lock-off        pressed: righted as before, the button LOCK UPRIGHT, white, LockOpen
 *   03-lock-on         pressed: LOCKED, gold, Lock; the ship flies by the upright look
 *   04-pole-1..6       locked, a drag up, held: the nose climbs to straight up and stops there, no flip, no spin
 *   05-pole-pushed     the drag kept on past it: still short of straight up, the heading kept
 *   06-unlocked-pole   pressed again: unlocked and nothing turned; nose up is off upright, so RIGHT SHIP shows, as ever
 *   *-zoom-*           each state's button close up
 *
 * LOCAL only: a throwaway identity, every other host refused, every socket answered here, nothing published.
 *
 *   node scripts/lock-upright-shots.mjs http://localhost:5300/ <out dir>
 *   SIZES=desktop,phone
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5300/').replace(/\/?$/, '/'), OUT = process.argv[3] ?? 'lock-upright-shots'
const SIZES = (process.env.SIZES ?? 'desktop,phone').split(',')
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`) }
const rest = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const began = Date.now()
const log = (s) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)} s  ${s}`)

async function fly(size) {
  const phone = size === 'phone'
  const ctx = await browser.newContext(phone ? { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: shots'])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000); page.setDefaultNavigationTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`console: ${m.text().slice(0, 400)}`) } })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.clock.install({ time: new Date('2026-12-31T12:00:00Z') })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    // Long flights here: the proofs are worked in this page as ever, but the shots' own clock outruns them.
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ walkLimits: false })
  })
  await page.waitForTimeout(4000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const seat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { SAILFIN } = await import('/src/lib/ships/shipDef.ts')
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(SAILFIN.itemId))
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
  })
  check(`${size}: seated`, seat === 'sailfin', String(seat))

  // Out in the open: this page's own ground cleared, never saved or sent; facing +Z.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (s) { for (const slot of s.world.slots) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768)); s.version++ }
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 })
  })
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
  const run = async (ms) => { for (let left = ms; left > 0; left -= 50) { await page.clock.fastForward(Math.min(50, left)); await rest(4) } }
  await run(2000)
  await page.evaluate(() => { const m = document.querySelector('.hamburger-menu[aria-expanded="true"]'); if (m) m.click() })
  await page.evaluate(async () => { const fv = await import('/src/store/followView.ts'), vt = await import('/src/store/viewToggle.ts'); if (!fv.following()) vt.pressView() })
  await run(1200)
  const state = () => page.evaluate(async () => {
    const at = (await import('/src/store/shipAttitude.ts')).shipAtt
    const f = (await import('/src/lib/walkEye.ts')).walkFacing
    const lock = (await import('/src/store/lockUpright.ts')).useLockUpright.getState()
    const b = document.querySelector('.rightship')
    const r = b?.getBoundingClientRect()
    const cs = b ? getComputedStyle(b) : null
    return {
      att: at.on, up: [...at.up], fwd: [f.forward.x, f.forward.y, f.forward.z], right: [f.right.x, f.right.y, f.right.z], locked: lock.on,
      cls: b?.className ?? '', box: r ? [r.left, r.top, r.right, r.bottom] : null, color: cs?.color ?? '', opacity: cs ? Number(cs.opacity) : 0,
      word: [...(b?.querySelectorAll('.compasschip__word:not(.is-spare)') ?? [])].map((e) => e.textContent).join(''),
      icon: b?.querySelector('svg')?.getAttribute('class') ?? '', key: b?.querySelector('.compasschip__key:not(.is-spare)')?.textContent ?? '',
      keyShown: b?.querySelector('.compasschip__key:not(.is-spare)') ? b.querySelector('.compasschip__key:not(.is-spare)').getBoundingClientRect().width > 0 : false,
      kept: Object.keys(localStorage).filter((k) => k.startsWith('onosendai:lock-upright:')).map((k) => localStorage.getItem(k)).join(','),
    }
  })
  const climb = (f) => Math.asin(Math.max(-1, Math.min(1, f[1]))) * 180 / Math.PI
  const flat = (v) => { const n = Math.hypot(v[0], v[2]) || 1; return [v[0] / n, 0, v[2] / n] }
  const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const shot = async (name, what) => {
    const s = await state()
    log(`${size} ${name}: ${what} (${s.word} ${s.cls}, climb ${climb(s.fwd).toFixed(2)}, attitude ${s.att}, locked ${s.locked})`)
    await page.screenshot({ path: `${OUT}/${size}-${name}.png`, timeout: 180_000 })
    if (s.box) await page.screenshot({ path: `${OUT}/${size}-zoom-${name}.png`, clip: { x: Math.max(0, s.box[0] - 60), y: Math.max(0, s.box[1] - 120), width: Math.min(s.box[2] - s.box[0] + 80, 400), height: s.box[3] - s.box[1] + 140 } })
    return s
  }
  const press = async () => { if (phone) await page.locator('.rightship.is-on').tap(); else await page.locator('.rightship.is-on').click() }

  // 1. Tipped, unlocked: RIGHT SHIP.
  await page.evaluate(async () => (await import('/src/store/shipAttitude.ts')).shipTurn(0, -0.25, 0.9))
  await run(600)
  const a = await shot('01-right-ship', 'tipped: RIGHT SHIP')
  check(`${size}: RIGHT SHIP while tipped`, a.cls.includes('is-right') && a.word === 'RIGHT SHIP' && /ship-wheel/.test(a.icon) && a.opacity > 0.9, a.cls)
  check(`${size}: CTRL printed (desktop) / hidden on touch`, a.key === 'CTRL' && a.keyShown === !phone, String(a.keyShown))
  // 2. Pressed: righted as before, LOCK UPRIGHT white.
  await press()
  await run(1400)
  const b = await shot('02-lock-off', 'righted: LOCK UPRIGHT, unlocked')
  check(`${size}: righted, heading kept`, b.up[1] > 0.999 && dotv(flat(b.fwd), flat(a.fwd)) > 0.99, b.up[1].toFixed(4))
  check(`${size}: LOCK UPRIGHT, white, LockOpen, free attitude`, b.word === 'LOCK UPRIGHT' && !b.cls.includes('is-locked') && /lock-open/.test(b.icon) && b.color === 'rgb(255, 255, 255)' && b.att && !b.locked, `${b.cls} ${b.color}`)
  check(`${size}: same slot, same size`, !!a.box && !!b.box && a.box.every((x, i) => Math.abs(x - b.box[i]) < 0.5), `${JSON.stringify(a.box?.map(Math.round))} ${JSON.stringify(b.box?.map(Math.round))}`)
  // 3. Pressed: locked, gold.
  await press()
  await run(600)
  const c = await shot('03-lock-on', 'LOCKED, gold')
  check(`${size}: locked: LOCKED, gold, Lock, the attitude parked`, c.word === 'LOCKED' && c.locked && c.cls.includes('is-locked') && /lucide-lock(?!-open)/.test(c.icon) && c.color === 'rgb(255, 207, 74)' && !c.att, `${c.cls} ${c.color} att ${c.att}`)
  check(`${size}: same slot locked`, !!c.box && c.box.every((x, i) => Math.abs(x - b.box[i]) < 0.5))
  check(`${size}: kept on this device`, /"on":/.test(c.kept), c.kept)
  if (!phone) {
    await page.keyboard.down('Control'); await page.keyboard.up('Control'); await run(300)
    const k1 = await state()
    await page.keyboard.down('Control'); await page.keyboard.up('Control'); await run(300)
    const k2 = await state()
    check(`${size}: Ctrl tapped alone unlocks, then locks`, !k1.locked && k2.locked, `${k1.locked} ${k2.locked}`)
    await run(300)
  }
  // 4. Locked, a drag up held: to the pole and no further.
  const start = await state()
  // A small drag first, to learn which way is up on this screen.
  let dy = -10
  await page.evaluate(async (d) => (await import('/src/lib/walkLook.ts')).walkLookBy(0, d), dy)
  await run(400)
  if (climb((await state()).fwd) < climb(start.fwd)) dy = -dy
  const strip = []
  const targets = [15, 35, 55, 72, 84, 90]
  for (let i = 1; i <= targets.length; i++) {
    // Small drags until the nose has climbed to this frame's mark (the last one: as far as it goes).
    for (let j = 0; j < 80 && climb((await state()).fwd) < targets[i - 1] - 0.5; j++) {
      await page.evaluate(async (d) => (await import('/src/lib/walkLook.ts')).walkLookBy(0, d / 4), dy)
      await run(40)
      if (i === targets.length && j > 40) break
    }
    await run(300)
    strip.push(await shot(`04-pole-${i}`, 'locked, pitching up'))
  }
  for (let j = 0; j < 30; j++) { await page.evaluate(async (d) => (await import('/src/lib/walkLook.ts')).walkLookBy(0, d), dy); await run(40) }
  await run(500)
  const p = await shot('05-pole-pushed', 'locked, the drag kept on past straight up')
  const climbs = [...strip, p].map((s) => climb(s.fwd))
  check(`${size}: the nose climbs and never drops back`, climbs.every((x, i) => i === 0 || x >= climbs[i - 1] - 0.01), climbs.map((x) => x.toFixed(1)).join(' '))
  check(`${size}: stopped short of straight up (no flip)`, climbs.at(-1) > 85 && climbs.at(-1) < 90, climbs.at(-1).toFixed(3))
  check(`${size}: heading kept all the way (no spin)`, [...strip, p].every((s) => dotv(flat(s.fwd), flat(start.fwd)) > 0.999))
  check(`${size}: wings level all the way`, [...strip, p].every((s) => Math.abs(s.right[1]) < 1e-3))
  check(`${size}: still locked, no attitude`, p.locked && !p.att)
  // 6. Unlocked at the pole: nothing turns.
  await press()
  await run(300)
  const u = await shot('06-unlocked-pole', 'unlocked at the pole')
  // Nose straight up is more than 15 degrees off upright: unlocked, RIGHT SHIP shows there as it always has.
  check(`${size}: unlocked: the attitude back, white, RIGHT SHIP as ever (nose up is off upright)`, !u.locked && u.att && u.cls.includes('is-right') && !u.cls.includes('is-locked') && u.color === 'rgb(255, 255, 255)', `${u.cls} ${u.color}`)
  check(`${size}: unlocking turned nothing`, dotv(u.fwd, p.fwd) > 0.99999 && dotv(u.right, p.right) > 0.99999, `${dotv(u.fwd, p.fwd)}`)
  writeFileSync(`${OUT}/${size}-lock.json`, JSON.stringify({ a, b, c, strip, p, u }, null, 1))
  await ctx.close()
}

try { for (const s of SIZES) await fly(s) } finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
