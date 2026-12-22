/**
 * hud-line-probe.mjs: where MAIN and VIEW say things (owner, 2026-12-05: "the "PLACE THIS IN VIEW" text above the
 * reticle... that's just bad ui design"). One page per screen, a phone held upright with a finger (412 by 915) and a
 * desktop with a mouse (1280 by 800): MAIN with a line said (a refusal, as a tap that cannot place says it), then
 * VIEW opened from MAIN with its own line said (a block slot chosen there). For each it prints the boxes of the line,
 * the cross, the hotbar and the controls, whether the line covers the cross, and its style, and writes a shot.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set
 * before load, and nothing is placed or sent.
 *
 * Usage: start the dev server (npx vite --port 5311), then
 *   node scripts/hud-line-probe.mjs [http://localhost:5311/] [out dir] [label]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/hud-line-probe'
const LABEL = process.argv[4] ?? 'after'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

const touch = (w, h) => ({ name: `${w}x${h}-touch`, viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
const ALL = [touch(412, 915), touch(568, 320), touch(844, 390), touch(360, 800), { name: '1280x800-mouse', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 }]
// PROBE_SCREENS=568x320-touch,844x390-touch picks screens (default: the upright phone and the desktop).
const pick = process.env.PROBE_SCREENS?.split(',')
const SCREENS = pick ? ALL.filter((s) => pick.includes(s.name)) : [ALL[0], ALL[4]]
/** Every case where the drawn words cover a control or come within 60px of the cross (review of #1137). */
const faults = []
const WORDS = 'Survey this chunk first.'

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { console.log(`[${name}] TERRAIN did not open`); await ctx.close(); continue }
  await page.waitForTimeout(3500)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    for (let i = 0; i < 4; i++) { const key = t.surveyTarget(); if (!key) break; await t.useTerrain.getState().survey(key) }
    t.useTerrain.setState({ hint: 3, inventory: { ...t.useTerrain.getState().inventory, hotbar: [...t.useTerrain.getState().inventory.hotbar.map((v, i) => (i === 2 ? 5 : v))], counts: { ...t.useTerrain.getState().inventory.counts, 5: 9 }, slot: 2 } })
  })
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(1500)

  // The drawn words against every control on the screen and the cross (terrain/HudLine.tsx: never on a control; the top
  // edge 60px or more under the middle, or on a short screen as far beside it).
  const check = (mode, expect = {}) => page.evaluate(([mode, expect]) => {
    const line = document.querySelector('.hudline__text:not(.hudline__probe)')
    const shown = (n) => { const c = getComputedStyle(n); const r = n.getBoundingClientRect(); return c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > 0.05 && r.width > 0 && r.height > 0 }
    const deck = [...document.querySelectorAll('.deploybar')].find(shown)
    // Held while the cards are up (no room outside them): nothing drawn, which is right only then.
    if (!line) return { mode, held: true, faults: deck && expect.mayHold ? [] : [`${mode}: no line drawn`] }
    if (expect.held) return { mode, faults: [`${mode}: drawn, not held`] }
    const t = line.getBoundingClientRect()
    const host = line.closest('.hudline')
    // Never within 8px of a control (HUD_LINE_GAP: touching, it reads as that control's tooltip).
    const hit = (r, g = 7.5) => Math.min(t.right, r.right + g) - Math.max(t.left, r.left - g) > 0.5 && Math.min(t.bottom, r.bottom + g) - Math.max(t.top, r.top - g) > 0.5
    const out = []
    for (const n of document.querySelectorAll('button, .terrain-slot, .walkstick-home, .walklook, .terrain-hint > *, .compass-3d, .terrain-hotbar, .scanorbs > *, .scanorbs__terms, .scanvisor, .hosaka-pulse, .instruments :is(.hyperbar, .hudnotice, .hudplate, .chamfered, .statchip), .terrain-held:not(.terrain-held--pod)')) {
      if (host?.contains(n) || !shown(n)) continue
      const r = n.getBoundingClientRect()
      if (hit(r)) out.push(`${mode}: on ${(n.getAttribute('aria-label') || n.textContent || n.className).toString().trim().slice(0, 30)} @${Math.round(r.left)},${Math.round(r.top)}`)
    }
    // Never in or on the cards.
    if (deck && hit(deck.getBoundingClientRect())) out.push(`${mode}: on the cards`)
    const cx = innerWidth / 2, cy = innerHeight / 2
    const under = t.top >= cy + 59.5
    const beside = innerHeight <= 520 && (t.left >= cx + 59.5 || t.right <= cx - 59.5 || (!deck && t.bottom <= cy - 59.5))
    if (!under && !beside) out.push(`${mode}: ${Math.round(t.top - cy)}px from the middle`)
    if (t.left < -0.5 || t.top < -0.5 || t.right > innerWidth + 0.5 || t.bottom > innerHeight + 0.5) out.push(`${mode}: off the screen`)
    // Whole: nothing cut off.
    if (line.scrollHeight > line.clientHeight + 1 || line.scrollWidth > line.clientWidth + 1) out.push(`${mode}: words cut off`)
    if (expect.text && line.textContent !== expect.text) out.push(`${mode}: says "${line.textContent}", not "${expect.text}"`)
    if (expect.compassKept && host?.classList.contains('hudline--yield-compass')) out.push(`${mode}: hides the compass`)
    const stack = [...document.querySelectorAll('.instruments .hyperbar, .instruments .hudnotice')].filter(shown).map((n) => (n.textContent ?? '').trim().slice(0, 18))
    return { mode, text: line.textContent, box: [t.left, t.top, t.right, t.bottom].map(Math.round), cls: host?.className, stack, faults: out }
  }, [mode, expect])
  // The top-left stack's toasts up (review of #1137: at 568x320 in SCAN the line slid under them): a blueprint found,
  // held so it stays, and the tutorial's prompt offered to this identity; HYPERSPACE RETRYING shows on its own here (no relay).
  const stackUp = () => page.evaluate(async () => {
    const t = (await import('/src/store/useToast.ts')).useToast
    t.getState().show({ label: 'BLUEPRINT', meta: 'You found the Compiler blueprint', mark: 'build', held: true })
    const cy = (await import('/src/store/useCyberspace.ts')).useCyberspace
    ;(await import('/src/tutorial/toast.ts')).useTutorialToast.setState({ offer: cy.getState().identity.pubkey })
  })
  const record = async (mode, expect) => { const c = await check(mode, expect); console.log(`[${name}]`, JSON.stringify(c)); for (const f of c.faults) faults.push(`[${name}] ${f}`); return c }
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${LABEL}-${name}-${step}.png`, timeout: 120000 }) }

  await stackUp()
  // Set straight into the store, with no timer: on a loaded machine a shot takes longer than the line's 3.2 seconds.
  await page.evaluate(async (w) => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ message: w }) }, WORDS)
  await page.waitForTimeout(400)
  // A short message never hides the compass on a phone on its side (review of #1137, round 3).
  await record('main', { compassKept: true })
  await shot('line-main')
  // Quiet while nothing moves (review of #1137, round 2: no timer): box reads by the page over 3 seconds with the words up.
  const reads = await page.evaluate(async () => {
    const proto = Element.prototype
    const was = proto.getBoundingClientRect
    let n = 0
    proto.getBoundingClientRect = function (...a) { n++; return was.apply(this, a) }
    await new Promise((ok) => setTimeout(ok, 3000))
    proto.getBoundingClientRect = was
    return n
  })
  console.log(`[${name}] box reads in 3s with the line up and nothing moving: ${reads}`)
  // The first visit's steps over the hotbar, with words said.
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ hint: 0, message: "Nakamura's build. Only you see your changes until Nakamura adds you to their crew." }) })
  await page.waitForTimeout(900)
  await record('steps')
  await shot('line-steps')
  // The placing cards up over MAIN (a shard of your own lined up), with words said.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    t.useTerrain.setState({ hint: 3, message: null })
    const { useWorkshop } = await import('/src/store/useWorkshop.ts')
    const made = useWorkshop.getState().addShard({ unit: 0, extent: 8, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [2, 0, 0], c: [1, 1, 1] }, { p: [0, 2, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 }, 'Probe')
    if (made) await made.saved
    const sh = (await import('/src/store/useShards.ts')).useShards
    // Aimed where the cursor is (the camera may face the ground right at your feet, which is too close to place on).
    const cy = (await import('/src/store/useCyberspace.ts')).useCyberspace
    cy.setState({ placeAim: { ...cy.getState().cursor } })
    sh.getState().startDeployShard(made.id)
    return { made: !!made, pending: sh.getState().pending !== null, said: t.useTerrain.getState().message }
  }).then((r) => console.log(`[${name}] deck`, JSON.stringify(r)))
  await page.waitForTimeout(2500)
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ message: 'Too close to you' }) })
  await page.waitForTimeout(900)
  await record('deck')
  await shot('line-deck')
  // The storage note, then the crew hint (about 80 characters), with the cards up (review of #1137, round 3): each fits
  // outside the cards or is held; the cards close, and the crew hint (the latest held) is said then, whole.
  let heldCrew = false
  const crew = "Nakamura's build. Only you see your changes until Nakamura adds you to their crew."
  for (const [step, words] of [['deck-storage', 'Taken. No storage in this browser: gone when you close the page.'], ['deck-crew', crew]]) {
    await page.evaluate(async (w) => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ message: w }) }, words)
    await page.waitForTimeout(900)
    const c = await record(step, { mayHold: true, ...(step === 'deck-crew' && name.endsWith('-touch') && !name.startsWith('568') && !name.startsWith('844') ? { held: true } : {}) })
    await shot(`line-${step}`)
    heldCrew = step === 'deck-crew' && !!c.held
  }
  // Held: its moment passes while the cards are still up (the store's own 3.2 seconds, shortened here), then they close.
  if (heldCrew) await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ message: null }) })
  await page.waitForTimeout(300)
  await page.evaluate(async () => { (await import('/src/store/useShards.ts')).useShards.getState().cancelDeploy() })
  await page.waitForTimeout(900)
  await record('deck-closed', { text: crew })
  await shot('line-deck-closed')
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ message: null }) })
  await page.waitForTimeout(800)
  // VIEW from MAIN, and something said there: before, a block slot chosen (VIEW's own amber line); after, a block slot
  // goes back to MAIN, so the words are said straight into VIEW's line.
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
  await page.waitForTimeout(2500)
  await page.evaluate(async (label) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    t.setState({ message: null })
    const h = await import('/src/terrain/Hotbar.tsx')
    void h
    t.setState({ message: 'This shard is gone from where it was kept.' })
  }, LABEL)
  await page.waitForTimeout(900)
  await record('view')
  await shot('line-view')
  // SCAN on in VIEW (its controls in the hotbar's band, its line on NUDGE's row, the visor), the pad open, then folded
  // (SCAN's own column): a short message and the crew hint, each clear of SCAN's controls and the visor, whole (review of
  // #1137 against #1132).
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).toggleScanVisor() })
  await page.waitForTimeout(2500)
  const scanOn = await page.evaluate(async () => (await import('/src/store/useScan.ts')).useScan.getState().active)
  if (!scanOn) faults.push(`[${name}] SCAN did not come on`)
  await stackUp()
  for (const pad of ['open', 'folded']) {
    if (pad === 'folded') { await page.evaluate(async () => { (await import('/src/store/usePad.ts')).usePad.getState().setOpen(false) }); await page.waitForTimeout(1500) }
    for (const [step, words] of [['short', 'This shard is gone from where it was kept.'], ['crew', crew]]) {
      await page.evaluate(async (w) => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ message: w }) }, words)
      await page.waitForTimeout(900)
      await record(`view-scan-${pad}-${step}`, { text: words })
      await shot(`line-view-scan-${pad}-${step}`)
    }
  }
  await ctx.close()
}
await browser.close()
console.log(faults.length ? `FAULTS:\n${faults.join('\n')}` : 'CLEAR: the line covers no control and keeps clear of the cross')
process.exitCode = faults.length ? 1 : 0
