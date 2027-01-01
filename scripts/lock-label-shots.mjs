/**
 * lock-label-shots.mjs: the words and icon of RIGHT SHIP / LOCK UPRIGHT / LOCKED in the middle of their button by what
 * the eye sees (hud/RightShipButton.tsx; owner, 2027-01-01: "the text should be centered vertically, maybe a little bit
 * bigger"), at a desktop's 1440x900 and phones 412x915 and 360x780, a Sailfin from the preview grant (`?ship=1`):
 *
 *   <size>-1-right-ship, -2-lock-upright, -3-locked       each state close up (and the whole screen, -full)
 *
 * Measured from the pixels at twice the size: the space between the button's line and the top of the ink of the word
 * (and of the icon) against the space below it, the width of the button in each state, and that it stays on screen
 * and clear of the compass.
 *
 * LOCAL only: a throwaway identity, every other host refused, every socket answered here, nothing published.
 *
 *   node scripts/lock-label-shots.mjs http://localhost:5300/ <out dir>
 *   SIZES=desktop,phone,phone360
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5300/').replace(/\/?$/, '/'), OUT = process.argv[3] ?? 'lock-label-shots'
const SIZES = (process.env.SIZES ?? 'desktop,phone,phone360').split(',')
mkdirSync(OUT, { recursive: true })
let bad = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`) }
const rest = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const began = Date.now()
const log = (s) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)} s  ${s}`)

async function fly(size) {
  const phone = size.startsWith('phone')
  const vp = size === 'phone360' ? { width: 360, height: 780 } : phone ? { width: 412, height: 915 } : { width: 1440, height: 900 }
  // Twice the pixels, so the label's ink is measured to half a CSS pixel.
  const ctx = await browser.newContext(phone ? { viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: vp, deviceScaleFactor: 2 })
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
  await run(1200)
  const dpr = 2
  // The ink of the word and the icon inside the button's line, from the pixels: rows (CSS px) with bright ink.
  const measure = async (name) => {
    const m = await page.evaluate(() => {
      const b = document.querySelector('.rightship')
      const w = b.querySelector('.rightship__word:not(.is-spare)'), ic = b.querySelector('svg'), k = b.querySelector('.rightship__key')
      const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
      const c = document.querySelector('.compass-3d:not(.compass-3d--bench)') ?? document.querySelector('.compassdock')
      return { btn: box(b), word: box(w), icon: box(ic), key: k && getComputedStyle(k).display !== 'none' ? box(k) : null, compass: c ? box(c) : null, text: w.textContent, fs: getComputedStyle(b).fontSize, vw: innerWidth }
    })
    const [l, t, r, btm] = m.btn
    const clip = { x: Math.max(0, l - 70), y: Math.max(0, t - 110), width: Math.min(r - l + 90, m.vw - Math.max(0, l - 70)), height: btm - t + 130 }
    const png = PNG.sync.read(await page.screenshot({ clip }))
    await page.screenshot({ path: `${OUT}/${size}-${name}.png`, clip })
    await page.screenshot({ path: `${OUT}/${size}-${name}-full.png`, scale: 'css' })
    // Inside the line (1px each side), over one element's columns: the first and last rows with ink brighter than the plate.
    const ink = (x0, x1) => {
      const rows = []
      for (let y = Math.ceil((t + 1.5 - clip.y) * dpr); y < Math.floor((btm - 1.5 - clip.y) * dpr); y++) {
        let on = false
        for (let x = Math.ceil((x0 - clip.x) * dpr); x < Math.floor((x1 - clip.x) * dpr) && !on; x++) {
          const i = (y * png.width + x) * 4
          if (Math.max(png.data[i], png.data[i + 1]) > 140) on = true
        }
        if (on) rows.push(y)
      }
      if (!rows.length) return null
      const top = rows[0] / dpr + clip.y, bottom = (rows.at(-1) + 1) / dpr + clip.y
      return { above: +(top - (t + 1)).toFixed(2), below: +((btm - 1) - bottom).toFixed(2), height: +(bottom - top).toFixed(2) }
    }
    const word = ink(m.word[0], m.word[2]), icon = ink(m.icon[0], m.icon[2])
    return { ...m, inkWord: word, inkIcon: icon }
  }
  const press = async () => { if (phone) await page.locator('.rightship.is-on').tap(); else await page.locator('.rightship.is-on').click() }
  await page.evaluate(async () => (await import('/src/store/shipAttitude.ts')).shipTurn(0, -0.25, 0.9))
  await run(700)
  const a = await measure('1-right-ship')
  await press(); await run(1400)
  const b = await measure('2-lock-upright')
  await press(); await run(700)
  const c = await measure('3-locked')
  const all = [a, b, c]
  for (const s of all) {
    log(`${size} ${s.text}: font ${s.fs}, button ${JSON.stringify(s.btn.map((x) => +x.toFixed(1)))}, word ink above ${s.inkWord?.above} below ${s.inkWord?.below} (${s.inkWord?.height} tall), icon ink above ${s.inkIcon?.above} below ${s.inkIcon?.below}`)
    check(`${size} ${s.text}: the word in the middle by its ink (within 0.5 px)`, !!s.inkWord && Math.abs(s.inkWord.above - s.inkWord.below) <= 0.5, JSON.stringify(s.inkWord))
    check(`${size} ${s.text}: the icon in the middle by its ink (within 0.5 px)`, !!s.inkIcon && Math.abs(s.inkIcon.above - s.inkIcon.below) <= 0.5, JSON.stringify(s.inkIcon))
    check(`${size} ${s.text}: on screen`, s.btn[0] >= 0 && s.btn[2] <= s.vw)
    check(`${size} ${s.text}: clear of the compass`, !s.compass || s.btn[1] >= s.compass[3] || s.btn[3] <= s.compass[1] || s.btn[0] >= s.compass[2] || s.btn[2] <= s.compass[0], JSON.stringify(s.compass?.map(Math.round)))
  }
  check(`${size}: the same box in all three states`, all.every((s) => s.btn.every((x, i) => Math.abs(x - a.btn[i]) < 0.5)), all.map((s) => JSON.stringify(s.btn.map(Math.round))).join(' '))
  check(`${size}: the words read RIGHT SHIP, LOCK UPRIGHT, LOCKED`, a.text === 'RIGHT SHIP' && b.text === 'LOCK UPRIGHT' && c.text === 'LOCKED', all.map((s) => s.text).join(','))
  writeFileSync(`${OUT}/${size}-label.json`, JSON.stringify(all, null, 1))
  await ctx.close()
}

try { for (const s of SIZES) await fly(s) } finally { await browser.close() }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
