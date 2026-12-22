/**
 * blueprint-card-shots.mjs: the NEW BLUEPRINT card (hud/BlueprintUnlockChip.tsx, hud/cardPlace.ts) over the real app,
 * photographed and measured in MAIN and in VIEW, the tutorial's box closed, open, and open with EXPLAIN; with
 * SHIP=1, on a build with ships, seated and seen from behind too. For each: every control's box is read, the card comes
 * up, and it must lie on none of them, stay on the screen, and have moved none. Then the box, and NUDGE's pad, open
 * under a card already up: it must step aside.
 *
 * Nothing reaches a relay: every request but this machine's is refused and every socket is answered here, in LOCAL.
 * Usage: start the dev server, then node scripts/blueprint-card-shots.mjs [address] [folder]
 *   SIZE=844x390[,...]   ONLY=main,view-tutorial   exits 1 when a check fails
 */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [URL_ = 'http://localhost:5400/', OUT = 'shots'] = process.argv.slice(2)
const SIZES = (process.env.SIZE ?? '320x568,360x740,390x844,568x320,640x310,667x331,740x310,844x390,1440x900').split(',')
const only = process.env.ONLY?.split(',')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let bad = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], env: { ...process.env, FONTCONFIG_FILE: fileURLToPath(new URL('../.github/suite/fonts.conf', import.meta.url)) } })

/** In the page: every control and plate that shows, by name, with its box; the card and what is in it left out. */
function boxes() {
  const out = {}
  const n = {}
  for (const e of document.querySelectorAll('button, .terrain-slot, .walkstick-home, .ship-throttle, .ship-speed, .terrain-crosshair, .compass-3d, .demo, .touchpad.is-open, .instruments .chamfered')) {
    if (e.closest('.bpunlock-line') || (e.closest('.demo') && !e.matches('.demo'))) continue
    const r = e.getBoundingClientRect(), c = getComputedStyle(e)
    if (r.width < 1 || r.height < 1 || c.visibility === 'hidden' || Number(c.opacity) < 0.05 || r.width * r.height > 0.6 * innerWidth * innerHeight) continue
    const name = `${e.tagName}.${String(e.getAttribute('class')).split(' ').slice(0, 2).join('.')}`
    n[name] = (n[name] ?? 0) + 1
    out[`${name}#${n[name]}`] = [r.left, r.top, r.right, r.bottom].map(Math.round)
  }
  return out
}

for (const size of SIZES) {
  const [w, h] = size.split('x').map(Number)
  const touch = w < 1000
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, serviceWorkers: 'block' })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, ''])) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { bad++; console.log(`BAD  ${size} page error: ${e.message.slice(0, 200)}`) })
  const sk = generateSecretKey(), ns = nip19.nsecEncode(sk), pk = getPublicKey(sk)
  // The scene is not what is looked at: its draws are left out, so a slow machine keeps up.
  await ctx.addInitScript(([pk, ns]) => {
    for (const c of [WebGLRenderingContext, WebGL2RenderingContext]) for (const f of ['drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (c.prototype[f]) c.prototype[f] = () => {}
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:menu-open', 'closed'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
  }, [pk, ns])
  await page.goto(process.env.SHIP ? `${URL_}?ship=1` : URL_, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForSelector('.terrain-hotbar, .touchops__commit', { state: 'attached', timeout: 120_000 })
  await page.addStyleTag({ content: '*, *::before, *::after { backdrop-filter: none !important }' })
  await sleep(7000)
  if (await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().live)) throw new Error('not LOCAL: stopping')
  await page.evaluate(async () => {
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    const t = await import('/src/store/useTutorial.ts')
    t.useTutorial.setState({ active: false })
    for (const b of document.querySelectorAll('button')) if (/^\s*LATER\s*$/.test(b.textContent ?? '')) b.click()
  })
  const tutorial = (on, explaining) => page.evaluate(async ([on, explaining]) => {
    const t = (await import('/src/store/useTutorial.ts')).useTutorial
    t.setState({ active: on, index: t.getState().script.steps.findIndex((s) => s.id === 'survey'), minimized: false, explaining, done: false })
  }, [on, explaining])
  const card = (up) => page.evaluate(async (up) => {
    const U = await import('/src/store/blueprintUnlock.ts'), B = (await import('/src/store/useBlueprints.ts')).useBlueprints
    const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    U.dropBlueprintUnlocks(new Set(U.useBlueprintUnlock.getState().queue.map((u) => u.rowKey)))
    if (!up) return
    const { compilerRecord, COMPILER_LOOKUP } = await import('/src/lib/blueprint/gameBlueprint.ts')
    const r = await compilerRecord({}), id = (window.__card = (window.__card ?? 0) + 1).toString(16).padStart(64, 'e'), now = Math.floor(Date.now() / 1000)
    const record = { ...r, id, pubkey: 'c'.repeat(64), tags: r.tags.map((t) => (t[0] === 'title' ? ['title', 'The Quarry Charge'] : t)) }
    B.setState({ cards: [...B.getState().cards.filter((c) => c.rowKey !== `${me}/${id}`), { rowKey: `${me}/${id}`, owner: me, lookup: COMPILER_LOOKUP, record, source: 'found', at: now }] })
    return U.raiseBlueprintUnlock({ rowKey: `${me}/${id}`, owner: me, found: 'The Quarry Charge' })
  }, up)
  const modes = {
    main: async () => { (await import('/src/store/padMode.ts')).enterTerrainMode() },
    view: async () => { const p = await import('/src/store/padMode.ts'); if (p.currentPadMode() === 'terrain') p.leaveTerrain(); (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().viewHere() },
  }
  // On a build with ships: seated, and then seen from behind (VIEW).
  if (process.env.SHIP) {
    modes.ship = async () => {
      const t = await import('/src/store/useTerrain.ts')
      ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
      if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
      await t.syncTerrain()
      ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
      await new Promise((r) => setTimeout(r, 3000))
      ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.useTerrain.getState().inventory.hotbar.indexOf(1100))
      return (await import(/* @vite-ignore */ '/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'NOT SEATED'
    }
    modes['ship-behind'] = async () => { (await import('/src/store/viewToggle.ts')).pressView(); return document.querySelector('.ship-speed') ? 'behind' : 'pressed VIEW' }
  }
  for (const [mode, enter] of Object.entries(modes)) {
    if (only && !only.some((o) => o === mode || o.startsWith(`${mode}-tut`) || o === `${mode}-later`)) continue
    const said = await page.evaluate(enter); await sleep(5000)
    if (said) console.log(`     ${size} ${mode}: ${said}`)
    for (const [part, on, explaining] of [['', false, false], ['-tutorial', true, false], ['-tutorial-explain', true, true]]) {
      const name = `${mode}${part}`
      if (only && !only.includes(mode) && !only.includes(name)) continue
      await card(false); await tutorial(on, explaining); await sleep(1500)
      const was = await page.evaluate(boxes)
      const raised = await card(true); await sleep(2600)
      const now = await page.evaluate(boxes)
      const c = await page.evaluate(() => { const e = document.querySelector('.bp-unlock'); if (!e) return null; const r = e.getBoundingClientRect(); return { box: [r.left, r.top, r.right, r.bottom].map(Math.round), small: e.classList.contains('bp-unlock--small') } })
      await page.screenshot({ path: `${OUT}/${size}-${name}.png`, timeout: 60_000 }).catch(() => console.log(`     ${size}: no picture, too slow here`))
      const wrong = []
      if (!c) wrong.push(!raised ? 'not raised' : await page.evaluate(() => !!document.querySelector('.bpunlock-line')) ? 'waits: no room' : 'no card')
      else {
        const [l, t, r, b] = c.box
        if (l < 0 || t < 0 || r > w || b > h) wrong.push('off the screen')
        for (const [k, o] of Object.entries(now)) if (l < o[2] - 1 && r > o[0] + 1 && t < o[3] - 1 && b > o[1] + 1) wrong.push(`on ${k} ${o}`)
      }
      for (const [k, o] of Object.entries(was)) if (now[k] && String(now[k]) !== String(o)) wrong.push(`moved ${k} ${o} to ${now[k]}`)
      if (wrong.length) { bad++; if (!c) console.log(JSON.stringify(now)) }
      console.log(`${wrong.length ? 'BAD ' : 'ok  '} ${size} ${name}: ${c ? `${c.small ? 'small ' : ''}${c.box}` : ''} ${wrong.join('; ')}`)
    }
    // The card up first, and then the tutorial's box opens with EXPLAIN, and in VIEW NUDGE's pad: it steps aside.
    if (!only || only.includes(`${mode}-later`)) {
      await tutorial(false, false); await card(false); await sleep(800); await card(true); await sleep(2600)
      await tutorial(true, true); await sleep(1500)
      const steps = ['later']
      if (mode === 'view') steps.push('later-nudge')
      for (const step of steps) {
        if (step === 'later-nudge') { await page.evaluate(() => document.querySelector('.nudgebtn:not(.is-on)')?.click()); await sleep(1500) }
        const now = await page.evaluate(boxes), c = await page.evaluate(() => { const r = document.querySelector('.bp-unlock')?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null })
        await page.screenshot({ path: `${OUT}/${size}-${mode}-${step}.png`, timeout: 60_000 }).catch(() => console.log(`     ${size}: no picture, too slow here`))
        const wrong = c ? Object.entries(now).filter(([, o]) => c[0] < o[2] - 1 && c[2] > o[0] + 1 && c[1] < o[3] - 1 && c[3] > o[1] + 1).map(([k, o]) => `on ${k} ${o}`) : []
        const move = Object.entries(now).find(([k]) => k.includes('walkstick-home'))?.[1]
        if (move) for (const [k, o] of Object.entries(now)) if (k.includes('statchip') && o[0] < move[2] && o[2] > move[0] && o[1] < move[3] && o[3] > move[1]) wrong.push(`${k} pushed onto MOVE`)
        if (wrong.length) bad++
        console.log(`${wrong.length ? 'BAD ' : 'ok  '} ${size} ${mode}-${step}: ${c ?? 'waits, no room'} ${wrong.join('; ')}`)
      }
      await page.evaluate(() => document.querySelector('.nudgebtn.is-on')?.click())
    }
    await card(false); await tutorial(false, false)
  }
  await ctx.close()
}
await browser.close()
process.exit(bad ? 1 : 0)
