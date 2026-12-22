/**
 * ship-voice-live-probe.mjs: the ship's voice in the real app, its level read from the real audio graph
 * (lib/ships/sound/shipSound.ts meter: an analyser after the voice's gate) at each step of the owner's bug of
 * 2026-12-22: sit, fly, VIEW behind, a drag (the free VIEW: parked), RECALL, GO, three rounds; the sound switched off
 * and on while parked; and getting out while parked, which must leave nothing running.
 *
 * LOCAL only: a throwaway identity, every non-localhost request refused, every socket answered here. Nothing is
 * played to anybody: the page's sound goes nowhere on this machine.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/ship-voice-live-probe.mjs http://localhost:5392/ <out dir>
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5392/'
const OUT = process.argv[3] ?? 'ship-voice-live'
mkdirSync(OUT, { recursive: true })
let bad = 0, sent = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(12000)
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
  check('GO opened', entered)
  await page.waitForTimeout(4000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  // A real tap first, so the browser lets sound out as it would for a person.
  await page.touchscreen.tap(195, 300)
  const seated = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const i = t.getState().inventory.hotbar.indexOf(1100)
    if (i < 0) return 'no ship on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  })
  check('seated in the Skiff', seated === 'skiff', String(seated))

  /** After `ms`: the loudest of a few reads of the level, the nodes alive, the seat, and the audio context's state. */
  const hear = (ms = 1500) => page.evaluate(async (ms) => {
    await new Promise((r) => setTimeout(r, ms))
    const { shipSound } = await import('/src/lib/ships/sound/shipSound.ts')
    const ship = await import('/src/store/useShip.ts')
    const { audioContext } = await import('/src/lib/audioContext.ts')
    let level = 0
    for (let i = 0; i < 6; i++) { level = Math.max(level, shipSound.meter()); await new Promise((r) => setTimeout(r, 60)) }
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    return { level: Math.round(level * 100000) / 100000, nodes: shipSound.nodeCount(), seated: ship.useShip.getState().seated?.id ?? null, parked: ship.shipParked(), step: ship.useShip.getState().step, audio: audioContext()?.state ?? 'none', terrain: (await import('/src/store/useTerrain.ts')).useTerrain.getState().active, viewing: cs.viewing() }
  }, ms)
  const act = (name) => page.evaluate(async (name) => {
    const v = await import('/src/store/viewToggle.ts')
    const fv = await import('/src/store/followView.ts')
    if (name === 'view') { if (!fv.following()) v.pressView(); return fv.following() }
    if (name === 'drag') return v.openFreeView()
    if (name === 'recall') { (await import('/src/store/padMode.ts')).recall(); return true }
    if (name === 'go') { if (fv.following()) v.pressView(); return !fv.following() }
    if (name === 'throttle') { (await import('/src/store/useShip.ts')).setThrottle(2); return true }
    if (name === 'sound-off') { (await import('/src/store/sfxSwitch.ts')).setSfxOn(false); return true }
    if (name === 'sound-on') { (await import('/src/store/sfxSwitch.ts')).setSfxOn(true); return true }
    if (name === 'out') { (await import('/src/store/useShip.ts')).exitShip(); return true }
    return false
  }, name)
  const QUIET = 0.0004
  const step = async (label, name, want) => {
    const did = name ? await act(name) : true
    const h = await hear()
    const ok = want === 'sounding' ? h.level > QUIET && h.seated === 'skiff' : want === 'silent' ? h.level <= QUIET : true
    check(`${label}: ${want}`, ok, JSON.stringify({ did, ...h }))
    return h
  }
  const idle = await step('seated, idle', null, 'sounding')
  if (idle.audio !== 'running') console.log(`NOTE: the audio context is ${idle.audio} on this machine; a level of 0 everywhere means it never ran here, not that the ship is silent`)
  for (let round = 1; round <= 3; round++) {
    const fly = await step(`round ${round}: flying on step 2`, 'throttle', 'sounding')
    await step(`round ${round}: VIEW behind, no drag`, 'view', 'sounding')
    const parked = await step(`round ${round}: a drag, the free VIEW (parked)`, 'drag', 'sounding')
    check(`round ${round}: parked, and quieter than flying`, parked.parked === true && parked.level < fly.level, `${parked.level} against ${fly.level}`)
    if (round === 2) {
      await step('parked, sound switched off', 'sound-off', 'silent')
      await step('parked, sound switched on again', 'sound-on', 'sounding')
    }
    const back = await step(`round ${round}: RECALL`, 'recall', 'sounding')
    check(`round ${round}: at the controls again, one voice`, back.parked === false && back.nodes > 40 && back.nodes <= 75, `${back.nodes} nodes`)
    await step(`round ${round}: GO`, 'go', 'sounding')
  }
  await act('view'); await act('drag')
  const p = await hear(600)
  check('parked once more before getting out', p.parked === true, JSON.stringify(p))
  await act('out')
  const gone = await hear(2600)
  check('out while parked: nothing left running', gone.seated === null && gone.nodes === 0 && gone.level <= QUIET, JSON.stringify(gone))
  await page.screenshot({ path: `${OUT}/after.png` })
  console.log(`events answered at the socket (none reached a relay): ${sent}`)
} finally {
  await browser.close()
}
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
