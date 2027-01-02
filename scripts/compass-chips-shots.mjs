/**
 * compass-chips-shots.mjs: the chips under the compass (hud/CompassChip.tsx: RIGHT SHIP / LOCK UPRIGHT / LOCKED and
 * RECENTER; owner, 2027-01-02: "lock upright and recenter buttons overlapping and different sizes. in cursor mode we
 * probably dont need the lock upright button to show at all"), in every mode that shows either, a Sailfin from the
 * preview grant (`?ship=1`), at 412x915 and 915x412 with a finger and 1440x900 with a mouse:
 *
 *   01-foot-go             on foot, GO: neither chip
 *   02-foot-cursor-panned  on foot, a free VIEW (the cursor's) after a pan: RECENTER
 *   03-ship-go             seated, GO: LOCK UPRIGHT
 *   04-ship-behind         seated, VIEW behind the ship: LOCK UPRIGHT
 *   05-ship-cursor         seated, a free VIEW (the camera off you, the ship parked): no LOCK UPRIGHT
 *   06-ship-cursor-panned  seated, a free VIEW after a pan: RECENTER alone (the owner's screenshot had both, one on the other)
 *   *-zoom-*               the top right corner close up
 *
 * Every frame: the chips shown never meet each other or the compass, both sit on the compass's right edge, and a
 * chip's box holds still between frames where it stays. LOCAL only: a throwaway identity, every other host refused,
 * every socket answered here, nothing published.
 *
 *   node scripts/compass-chips-shots.mjs http://localhost:5300/ <out dir>
 *   SIZES=phone,side,desktop
 *   SHIP=triarch   seat TRIARCH instead (a branch that has it: `?ship=1&triarch=1`)
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5300/').replace(/\/?$/, '/'), OUT = process.argv[3] ?? 'compass-chips-shots'
const ALL = { phone: { w: 412, h: 915, touch: true }, side: { w: 915, h: 412, touch: true }, desktop: { w: 1440, h: 900, touch: false } }
const SIZES = (process.env.SIZES ?? 'phone,side,desktop').split(',')
const SHIP = process.env.SHIP ?? 'sailfin'
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`) }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const began = Date.now()
const log = (s) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)} s  ${s}`)

async function run(size) {
  const { w, h, touch } = ALL[size]
  const ctx = await browser.newContext(touch ? { viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: shots'])) })
  })
  const page = await ctx.newPage()
  if (touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] })
  page.setDefaultTimeout(180_000); page.setDefaultNavigationTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1${SHIP === 'triarch' ? '&triarch=1' : ''}`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  const go = () => page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ walkLimits: false })
  })
  await go()
  await page.waitForTimeout(4000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.evaluate(() => { const m = document.querySelector('.hamburger-menu[aria-expanded="true"]'); if (m) m.click() })

  const state = () => page.evaluate(() => {
    const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const seen = (e) => { if (!e) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05 && e.getBoundingClientRect().width > 0 }
    const text = (e) => e ? [...e.querySelectorAll('span, kbd')].filter((s) => !s.children.length && getComputedStyle(s).visibility !== 'hidden' && s.getBoundingClientRect().width > 0).map((s) => s.textContent.trim()) : []
    const compass = document.querySelector('.compassdock .compass-3d')
    const rs = document.querySelector('.rightship'), rc = document.querySelector('.recentre')
    return {
      compass: seen(compass) ? box(compass) : null,
      rightship: seen(rs) ? { box: box(rs), text: text(rs), cls: rs.className } : null,
      recentre: seen(rc) ? { box: box(rc), text: text(rc) } : null,
    }
  })
  const meet = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5
  const frames = {}
  const shot = async (name, want) => {
    await page.waitForTimeout(900)
    const s = await state()
    frames[name] = s
    const f = (b) => b ? `${Math.round(b.l)},${Math.round(b.t)} ${Math.round(b.r - b.l)}x${Math.round(b.b - b.t)}` : '-'
    log(`${size} ${name}: compass ${f(s.compass)} | ${s.rightship ? s.rightship.text.join(' ') : '-'} ${f(s.rightship?.box)} | ${s.recentre ? s.recentre.text.join(' ') : '-'} ${f(s.recentre?.box)}`)
    await page.screenshot({ path: `${OUT}/${size}-${name}.png`, timeout: 180_000 })
    const cw = Math.min(w, 360), ch = Math.min(h, 240)
    await page.screenshot({ path: `${OUT}/${size}-zoom-${name}.png`, clip: { x: w - cw, y: 0, width: cw, height: ch } })
    check(`${size} ${name}: LOCK UPRIGHT ${want.rightship ? 'shown' : 'not shown'}`, !!s.rightship === want.rightship)
    check(`${size} ${name}: RECENTER ${want.recentre ? 'shown' : 'not shown'}`, !!s.recentre === want.recentre)
    const chips = [s.rightship?.box, s.recentre?.box].filter(Boolean)
    if (chips.length === 2) check(`${size} ${name}: the chips never meet`, !meet(chips[0], chips[1]), `${f(chips[0])} ${f(chips[1])}`)
    for (const c of chips) {
      if (s.compass) {
        check(`${size} ${name}: a chip clear of the compass, on its right edge`, !meet(c, s.compass) && Math.abs(c.r - s.compass.r) <= 1, `${f(c)} compass ${f(s.compass)}`)
      }
      check(`${size} ${name}: a chip on the screen`, c.l >= 0 && c.r <= w && c.t >= 0)
    }
    const keys = [...(s.rightship?.text ?? []), ...(s.recentre?.text ?? [])].filter((t) => t === 'CTRL' || t === '0')
    if (chips.length) check(`${size} ${name}: keys ${touch ? 'not printed on a finger' : 'printed with a mouse'}`, touch ? keys.length === 0 : keys.length === chips.length, keys.join(' '))
    return s
  }
  const pan = async () => {
    if (touch) {
      await page.evaluate(async () => {
        const { panGesture } = await import('/src/scene/ViewFly.ts')
        panGesture.down(91, 100, 300, 0); panGesture.down(92, 260, 300, 600)
        for (let i = 1; i <= 10; i++) { panGesture.move(91, 100 + i * 8, 300); panGesture.move(92, 260 + i * 8, 300) }
        await new Promise((res) => setTimeout(res, 300))
        panGesture.up(91); panGesture.up(92)
      })
    } else {
      await page.mouse.move(w / 2, h / 2)
      await page.mouse.down({ button: 'right' })
      for (let i = 1; i <= 10; i++) await page.mouse.move(w / 2 + i * 12, h / 2)
      await page.mouse.up({ button: 'right' })
    }
    await page.waitForTimeout(800)
  }
  const freeView = () => page.evaluate(async () => (await import('/src/store/viewToggle.ts')).openFreeView())

  await shot('01-foot-go', { rightship: false, recentre: false })
  log(`${size}: free view: ${await freeView()}`)
  await page.waitForTimeout(2500)
  await pan()
  await shot('02-foot-cursor-panned', { rightship: false, recentre: true })
  // Back to GO on foot, the view recentred.
  await page.evaluate(async () => { (await import('/src/hud/RecentreButton.tsx')).recentreView() })
  await go()
  await page.waitForTimeout(3000)
  const seat = await page.evaluate(async (id) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain, { SHIP_KINDS } = await import('/src/lib/ships/shipDef.ts')
    const kind = SHIP_KINDS.find((k) => k.id === id)
    if (!kind) return `no kind ${id}`
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(kind.itemId))
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
  }, SHIP)
  check(`${size}: seated in ${SHIP}`, seat === SHIP, String(seat))
  await page.evaluate(async () => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 }))
  const a = await shot('03-ship-go', { rightship: true, recentre: false })
  await page.evaluate(async () => { const fv = await import('/src/store/followView.ts'), vt = await import('/src/store/viewToggle.ts'); if (!fv.following()) vt.pressView() })
  await page.waitForTimeout(1500)
  const b = await shot('04-ship-behind', { rightship: true, recentre: false })
  if (a.rightship && b.rightship) check(`${size}: LOCK UPRIGHT holds still from GO to VIEW behind`, ['l', 't', 'r', 'b'].every((k) => Math.abs(a.rightship.box[k] - b.rightship.box[k]) < 0.5))
  log(`${size}: free view: ${await freeView()}`)
  await page.waitForTimeout(2500)
  const seated = await page.evaluate(async () => (await import('/src/store/useShip.ts')).useShip.getState().seated?.id)
  check(`${size}: still seated in the free view (parked)`, seated === SHIP, String(seated))
  await shot('05-ship-cursor', { rightship: false, recentre: false })
  await pan()
  await shot('06-ship-cursor-panned', { rightship: false, recentre: true })
  writeFileSync(`${OUT}/${size}-chips.json`, JSON.stringify(frames, null, 1))
  await ctx.close()
}

try { for (const s of SIZES) await run(s) } finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
