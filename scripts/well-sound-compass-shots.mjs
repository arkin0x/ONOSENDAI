/**
 * well-sound-compass-shots.mjs - the 3D compass inside a gravity well's pull (owner, 2026-12-27: "inside a well's pull the
 * 3D compass changes entirely to a dark gray sphere that looks like a gravity well ... and a dot showing where you are on
 * the well's surface"): the plain compass first, then standing on a placed well's core, then on a wild well's, each as
 * the whole screen and the compass alone, the compass part way into the swap, and the compass as you walk round each. The wild well moves
 * along its orbit from where it is set down, carrying you, as in play. Logs whether each well's sound was let through (lib/sfx.ts) as you came in and landed.
 * LOCAL: a fresh key, every socket answered here, every other host blocked; nothing is signed for a relay or published.
 *
 * Usage: start the dev server, then
 *   node scripts/well-sound-compass-shots.mjs [http://127.0.0.1:5173/] [out dir] [1440|390 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL0 = 'http://127.0.0.1:5173/', OUT = 'well-sound-compass-shots', ...WIDTHS] = process.argv
const URL = URL0 + (URL0.includes('?') ? '&' : '?') + 'wildwells=1'
mkdirSync(OUT, { recursive: true })
let failed = 0
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [390, 1440]) {
  const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
  const browser = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  let sent = 0
  try {
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => { console.log('page error', e.message); failed++ })
    page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|THREE/i.test(m.text())) { console.log('console', m.text().slice(0, 600)); failed++ } })
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    await page.goto(URL, { waitUntil: 'load' })
    await page.waitForTimeout(9000)
    await page.keyboard.press('Escape')
    await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    })
    await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
    await page.waitForTimeout(1000)
    const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
    if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
    await page.evaluate(async () => { (await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false }) })
    // The wild wells' clock held; every sound let through or kept quiet, counted.
    await page.evaluate(async () => {
      const clock = await import('/src/store/wildClock.ts')
      const T = Date.UTC(2026, 11, 28, 12, 0, 0)
      clock.setWildClockForTest(() => T)
      const { sfx } = await import('/src/lib/sfx.ts')
      const play = sfx.play
      window.__sounds = []
      sfx.play = (name, ...rest) => { const ok = play(name, ...rest); if (/^well/.test(name)) window.__sounds.push(`${name}${ok ? '' : ' (kept quiet)'}`); return ok }
      const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; const c = C.getState().cursor
      window.__at = { x: (c.x & ~31n) + 16n, y: (c.y & ~31n) + 16n, z: (c.z & ~31n) + 16n }
      window.__T = T
    })
    const state = () => page.evaluate(async () => {
      const { wellHold, wellWalker } = await import('/src/store/wellHold.ts')
      const p = (await import('/src/store/wellPull.ts')).useWellPull.getState()
      return { held: wellHold.active, onCore: wellWalker.onCore, pulled: p.wells.size, warned: p.warned.size, gravityOn: p.on, sounds: [...window.__sounds] }
    })
    const box = async () => {
      const b = await page.evaluate(() => { const e = [...document.querySelectorAll('.compass-3d:not(.compass-3d--bench)')].find((x) => x.offsetParent !== null); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })
      if (!b) return null
      const pad = 10
      const x = Math.max(0, Math.floor(b[0] - pad)), y = Math.max(0, Math.floor(b[1] - pad))
      return { x, y, width: Math.min(size.w - x, Math.ceil(b[2] + 2 * pad)), height: Math.min(size.h - y, Math.ceil(b[3] + 2 * pad)) }
    }
    const shoot = async (name) => {
      try {
        await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${name}.png` })
        const clip = await box()
        if (clip) await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${name}-compass.png`, clip })
        else console.log('no compass on screen for', name)
      } catch (e) { console.log('shot', name, 'FAILED', e.message.split('\n')[0]); failed++ }
    }
    const walkRound = async (name) => {
      await page.keyboard.down('w')
      for (let n = 0; n < 4; n++) {
        await page.waitForTimeout(700)
        const clip = await box()
        if (clip) await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${name}-walk-${n}-compass.png`, clip })
      }
      await page.keyboard.up('w')
    }

    // 1. The plain compass: WALK with gravity on, no well near.
    await page.evaluate(async () => {
      const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; const at = window.__at
      C.setState({ position: { ...at }, cursor: { ...at } })
      const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(true); w.getState().enter()
    })
    await page.waitForTimeout(6000)
    if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
    console.log(W, 'plain', JSON.stringify(await state()))
    await shoot('1-plain')

    // 2. A placed well of 4 cores (core radius 4, reach 128), you above it off to one side: you fall onto it.
    console.log(W, 'placed set', await page.evaluate(async () => {
      const at = window.__at
      const G = await import('/src/store/useGravityWells.ts')
      const { wellField } = await import('/src/store/wellHold.ts')
      const { wellKey } = await import('/src/lib/gravityWell/wellRules.ts')
      const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const plane = C.getState().plane
      const well = { owner: 'f'.repeat(64), id: '4'.padStart(64, '0'), at: { ...at }, plane, cores: 4, strength: '1', placed: 1, createdAt: 1, out: false }
      G.useGravityWells.setState({ owners: [{ owner: well.owner, wells: [well] }] })
      const keep = () => wellField.set([{ key: wellKey(well), at: well.at, plane, cores: 4, strength: 1 }], performance.now(), true)
      keep(); window.__keep = setInterval(keep, 20)
      const wk = (await import('/src/store/useWalk.ts')).useWalk; wk.getState().setGravity(false)
      const you = { x: at.x + 3n, y: at.y + 7n, z: at.z + 2n }
      C.setState({ position: { ...you }, cursor: { ...you } })
      await new Promise((r) => setTimeout(r, 600))
      wk.getState().setGravity(true)
      return wellKey(well)
    }))
    // Half way into the swap, then settled.
    await page.waitForTimeout(220)
    const mid = await box()
    if (mid) await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-2-placed-easing-compass.png`, clip: mid })
    await page.waitForTimeout(7000)
    console.log(W, 'placed', JSON.stringify(await state()))
    await shoot('2-placed')
    await walkRound('2-placed')
    console.log(W, 'placed walked', JSON.stringify(await state()))

    // 3. Out of the pull, then a real wild well of core 8, moved whole to stand under you, its clock held.
    await page.evaluate(async () => {
      clearInterval(window.__keep)
      const G = await import('/src/store/useGravityWells.ts')
      const { wellField } = await import('/src/store/wellHold.ts')
      G.useGravityWells.setState({ owners: [] })
      wellField.set([], performance.now(), true)
      const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(false)
    })
    await page.waitForTimeout(2500)
    console.log(W, 'out', JSON.stringify(await state()))
    await shoot('3-out')
    console.log(W, 'wild set', await page.evaluate(async () => {
      const at = window.__at
      // The wild well's clock runs on from here, so the well moves along its orbit and carries you, as in play (held,
      // the carry still moved you at the orbit's speed off a core that stood still: a landing every second).
      const clock = await import('/src/store/wildClock.ts')
      const T = window.__T; const t0 = performance.now()
      clock.setWildClockForTest(() => T + (performance.now() - t0))
      const ww = await import('/src/lib/wildWells/wildWells.ts')
      const wild = await import('/src/store/useWildWells.ts')
      const { wellField } = await import('/src/store/wellHold.ts')
      const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const n = BigInt(ww.TIERS[0].n)
      let found = null
      for (let i = 0; i < 40000 && !found; i++) {
        const w = ww.wellOf(0, (900_000n + BigInt(i)) << n, (300n + BigInt(i % 13)) << n, (1_900_000n + BigInt(i % 17)) << n, 0)
        if (w && w.core === 8 && !w.pair) found = w
      }
      if (!found) return 'no wild well of core 8'
      const w = { ...ww.recentred(found, at.x, at.y, at.z, T), plane: C.getState().plane }
      const keep = () => { wild.useWildWells.setState({ wells: [w], blockAt: -Infinity }); wellField.setWild(wild.appliedOf([w]), performance.now()) }
      keep(); window.__keep = setInterval(keep, 200)
      // Above it, to its -X side: you land on the ball's -X face, toward +Y.
      const you = { x: at.x - 8n, y: at.y + 7n, z: at.z + 1n }
      C.setState({ position: { ...you }, cursor: { ...you } })
      const wk = (await import('/src/store/useWalk.ts')).useWalk; wk.getState().setGravity(true)
      return `${w.id} core ${w.core}`
    }))
    await page.waitForTimeout(7000)
    console.log(W, 'wild', JSON.stringify(await state()))
    await shoot('4-wild')
    await walkRound('4-wild')
    console.log(W, 'wild walked', JSON.stringify(await state()))
    await page.evaluate(() => clearInterval(window.__keep))
    console.log('events refused by the stub:', sent)
    if (sent > 0) failed++
  } finally { await browser.close() }
}
process.exit(failed ? 1 : 0)
