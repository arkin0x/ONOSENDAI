/**
 * hide-cards-probe.mjs: the placing cards (the HIDE / PLACE overlay) in MAIN and in VIEW, at a phone held upright
 * (412x915, 360x800, 390x844 with a finger), phones on their side (844x390, 740x360, 667x375) and a desktop (1280x800
 * with a mouse).
 *
 * For each screen and each flow (MAIN: PLACE with a shard in hand, over MAIN; VIEW: PLACE HERE in a VIEW opened from
 * MAIN) it opens the cards, then prints and shoots:
 *   1. the cards up: whether SCAN, NUDGE and the return button show, the gap between the cards' foot and the HUD
 *      under them, and the MOVE card's six moves;
 *   2. VIEW only: each of the MOVE card's six moves pressed once, the ghost's move set beside NUDGE's pad's move for the
 *      same key (NUDGE pressed first where it still shows);
 *   3. the return button pressed (where it shows): whether the same cards and layout stay;
 *   4. CANCEL: VIEW stays at the cursor, its hotbar up (owner, 2026-12-09); MAIN as it was.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set before
 * load, and nothing is placed (CANCEL only).
 *
 * Usage: start the dev server (npx vite --port 5317), then
 *   node scripts/hide-cards-probe.mjs [http://localhost:5317/] [out dir] [label] [screen names, comma separated]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5317/'
const OUT = process.argv[3] ?? '/tmp/hide-cards-probe'
const LABEL = process.argv[4] ?? 'after'
const ONLY = process.argv[5] ? process.argv[5].split(',') : null
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

const TOUCH = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const SCREENS = [
  { name: '412x915-touch', viewport: { width: 412, height: 915 }, ...TOUCH },
  // A foldable open (the owner's phone, 2026-12-09 shots: about 688 by 800).
  { name: '688x800-touch', viewport: { width: 688, height: 800 }, ...TOUCH },
  { name: '360x800-touch', viewport: { width: 360, height: 800 }, ...TOUCH },
  { name: '390x844-touch', viewport: { width: 390, height: 844 }, ...TOUCH },
  { name: '844x390-touch', viewport: { width: 844, height: 390 }, ...TOUCH },
  { name: '740x360-touch', viewport: { width: 740, height: 360 }, ...TOUCH },
  { name: '667x375-touch', viewport: { width: 667, height: 375 }, ...TOUCH },
  { name: '1280x800-mouse', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !ONLY || ONLY.includes(s.name))

const results = []

for (const screen of SCREENS) {
  for (const flow of (process.env.FLOWS ?? 'main,view').split(',')) {
    const { name, ...opts } = screen
    const tag = `${name}-${flow}`
    const ctx = await browser.newContext(opts)
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => console.log(`[${tag}] page error: ${e.message}`))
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
    if (!entered) { console.log(`[${tag}] TERRAIN did not open`); await ctx.close(); continue }
    await page.waitForTimeout(2500)
    // A shard of your own make (a small cube) on slot 5, chosen; the first-visit steps done.
    const shardId = await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      const { useWorkshop } = await import('/src/store/useWorkshop.ts')
      const { withHeld } = await import('/src/lib/terrain/hotbarSlots.ts')
      const v = []
      for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push({ p: [x * 4, y * 4, z * 4], c: [0.4, 0.9, 1] })
      const f = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
      const made = useWorkshop.getState().addShard({ unit: 0, extent: 4, mode: 'solid', vertices: v, faces: f, up: false, spin: 0 }, 'Lantern')
      if (made) await made.saved
      const inv = withHeld(t.useTerrain.getState().inventory, { kind: 'shard', id: made.id, name: 'Lantern' }, 4)
      t.useTerrain.setState({ inventory: { ...inv, slot: 4 }, hint: 3 })
      return made.id
    })
    await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
    await page.waitForTimeout(800)

    // Open the cards: MAIN aims three cells ahead of you (the world's blocks may not have loaded in a headless GPU),
    // then lines the shard up as PLACE does; VIEW opens from MAIN, then PLACE HERE.
    const opened = await page.evaluate(async ([flow]) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const hp = await import('/src/store/hotbarPlace.ts')
      if (flow === 'main') {
        const p = cs.getState().position
        cs.setState({ placeAim: { x: p.x + 3n, y: p.y, z: p.z } })
        hp.placeHeldFromMain()
        if (!(await import('/src/store/useShards.ts')).useShards.getState().pending) {
          const e = (await import('/src/lib/terrain/hotbarSlots.ts')).heldInHand((await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory)
          hp.startHeld(e)
        }
      } else {
        const vt = await import('/src/store/viewToggle.ts')
        vt.pressView()
        await new Promise((r) => setTimeout(r, 1500))
        // The view's cursor three cells off you, as a tap would put it.
        const s = cs.getState()
        s.aimView({ x: s.cursor.x + 3n, y: s.cursor.y, z: s.cursor.z }, s.anchorPlane)
        await new Promise((r) => setTimeout(r, 600))
        // NUDGE's pad first, the cards down: each of its six arrows once, from the same spot (the camera unmoved).
        const nudge = await import('/src/store/nudge.ts')
        nudge.useNudge.setState({ open: true })
        await new Promise((r) => setTimeout(r, 400))
        const out = {}
        for (const cell of ['away', 'up', 'toward', 'left', 'down', 'right']) {
          const b = document.querySelector(`.touchpad--nudge.is-open .touchpad__key--${cell}`)
          if (!b) { out[cell] = 'no key'; continue }
          const start = { ...cs.getState().cursor }
          b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, isPrimary: true }))
          b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, isPrimary: true }))
          await new Promise((r) => setTimeout(r, 120))
          const now = cs.getState().cursor
          out[cell] = `${now.x - start.x},${now.y - start.y},${now.z - start.z}`
          cs.getState().aimView(start, cs.getState().anchorPlane)
          await new Promise((r) => setTimeout(r, 60))
        }
        window.__padMoves = out
        nudge.useNudge.setState({ open: false })
        await new Promise((r) => setTimeout(r, 300))
        hp.placeHeldFromView(() => {})
      }
      return !!(await import('/src/store/useShards.ts')).useShards.getState().pending
    }, [flow])
    const padMoves = flow === 'view' ? await page.evaluate(() => window.__padMoves) : null
    await page.waitForTimeout(2500)

    const state = () => page.evaluate(async () => {
      const pad = await import('/src/store/padMode.ts')
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const sh = (await import('/src/store/useShards.ts')).useShards.getState()
      const shown = (sel) => { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); const st = getComputedStyle(el); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' }
      const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 ? { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) } : null }
      const bar = rect('.deploybar')
      // The HUD under the cards: the nearest top of any shown control below the cards' foot (hotbar, NUDGE, SCAN, the row).
      let below = null
      if (bar) {
        for (const el of document.querySelectorAll('.terrain-hotbar, .nudgebtn, .scanvisor, .terraindock__btn, .terraindock__plate, .touchops button, .viewstar, .hamburger-menu, .chatdock, .terrain-hotbar-slot')) {
          const r = el.getBoundingClientRect(); const st = getComputedStyle(el)
          if (r.width === 0 || st.visibility === 'hidden' || st.display === 'none') continue
          if (r.top >= bar.b - 1 && r.right > bar.l && r.left < bar.r && (below === null || r.top < below.t)) below = { t: Math.round(r.top), cls: String(el.className).split(' ')[0] }
        }
      }
      const moveCard = document.querySelector('.dcard--reach, [data-card="reach"]')
      const moves = [...document.querySelectorAll('.deploybar .dmove__key')].map((b) => ({ label: b.getAttribute('aria-label'), hint: b.querySelector('.touchpad__keyhint, .dmove__keyhint')?.textContent ?? null }))
      const hp = cs.placeAim ?? cs.cursor
      return {
        mode: pad.currentPadMode(),
        viewing: cs.viewing(),
        viewHotbar: shown('.terrain-viewbar .terrain-hotbar'),
        cursor: `${cs.cursor.x - cs.position.x},${cs.cursor.y - cs.position.y},${cs.cursor.z - cs.position.z}`,
        viewDock: !!document.querySelector('.terraindock--view'),
        oldPad: !!document.querySelector('.touchpad') && !document.querySelector('.touchpad--nudge'),
        lined: sh.pending ? sh.pending.type : null,
        cards: bar,
        mainCards: !!document.querySelector('.deploybar--main'),
        below,
        gap: bar && below ? below.t - bar.b : null,
        scan: shown('.scanvisor'),
        nudge: shown('.nudgebtn'),
        recall: shown('.touchops__cancel'),
        recallIcon: document.querySelector('.touchops__cancel svg')?.getAttribute('class') ?? null,
        moveCard: !!moveCard,
        moves,
        ghostFromYou: `${hp.x - cs.position.x},${hp.y - cs.position.y},${hp.z - cs.position.z}`,
        tab: document.querySelector('.dcards__tile.is-on, .dcards__tile[aria-current="true"], .dcards__tile[aria-selected="true"]')?.getAttribute('aria-label') ?? null,
      }
    })
    const shot = async (step) => { await page.screenshot({ path: `${OUT}/${LABEL}-${tag}-${step}.png`, timeout: 120000 }) }
    const tap = async (loc) => {
      const b = await loc.boundingBox()
      if (!b) return false
      if (opts.hasTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
      else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
      return true
    }

    const s1 = await state()
    console.log(`[${tag}] 1 cards (opened ${opened})`, JSON.stringify(s1))
    await shot('1-cards')
    if (process.env.SIZES) {
      const sizes = await page.evaluate(() => Object.fromEntries(['.deploybar', '.dcards', '.dcards__track', '.dcard.dcard--moves', '.dcard--moves > .dcard__controls', '.deploybar__actions'].map((q) => {
        const el = document.querySelector(q); if (!el) return [q, null]
        const r = el.getBoundingClientRect(); return [q, `${Math.round(r.width)}x${Math.round(r.height)}`]
      })))
      console.log(`[${tag}] sizes`, JSON.stringify(sizes))
    }
    const row = { tag, opened, cards: s1 }

    // The GO/VIEW toggle over the cards, tapped as a finger taps it: across and back, the piece lined up each time.
    if (process.env.TOGGLE) {
      const tg = page.locator('.deploybar__over .terraindock__btn--view')
      for (const step of ['t1', 't2']) {
        if (!(await tg.count())) { console.log(`[${tag}] ${step} no toggle`); break }
        await tap(tg)
        await page.waitForTimeout(2500)
        const st = await state()
        console.log(`[${tag}] ${step} toggled`, JSON.stringify({ mode: st.mode, viewing: st.viewing, lined: st.lined, placing: !!(await page.locator('.deploybar--placing').count()), toggle: await tg.count(), viewHotbar: st.viewHotbar }))
        await shot(`${step}-toggled`)
      }
    }

    // The six moves on the MOVE card, each against NUDGE's pad's move for the same key, from the same spot.
    if (s1.moves.length > 0) {
      const cmp = await page.evaluate(async () => {
        const csm = (await import('/src/store/useCyberspace.ts')).useCyberspace
        const at = () => { const s = csm.getState(); const p = s.placeAim ?? s.cursor; return { x: p.x, y: p.y, z: p.z } }
        const put = (p) => { const s = csm.getState(); if (s.placeAim) csm.setState({ placeAim: p }); else s.aimView(p, s.anchorPlane) }
        const d = (a, b) => `${b.x - a.x},${b.y - a.y},${b.z - a.z}`
        const out = []
        for (const b of document.querySelectorAll('.deploybar .dmove__key')) {
          const start = at()
          b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9, isPrimary: true }))
          b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 9, isPrimary: true }))
          await new Promise((r) => setTimeout(r, 120))
          out.push({ cell: b.dataset.cell, label: b.getAttribute('aria-label'), moved: d(start, at()) })
          put(start)
          await new Promise((r) => setTimeout(r, 60))
        }
        return out
      })
      console.log(`[${tag}] 2 moves`, JSON.stringify(cmp))
      row.moves = cmp
      if (padMoves) {
        row.padMoves = padMoves
        row.sameAsNudge = cmp.every((m) => padMoves[m.cell] === m.moved)
        console.log(`[${tag}] 2 NUDGE's pad`, JSON.stringify(padMoves), 'same:', row.sameAsNudge)
      }
    }

    // Each tool tab once, measuring that the cards keep their box.
    const tabs = page.locator('.deploybar .dcards__tile')
    const nTabs = Math.min(await tabs.count(), 6)
    const boxes = []
    for (let i = 0; i < nTabs; i++) {
      await tabs.nth(i).click({ force: true }).catch(() => {})
      await page.waitForTimeout(250)
      boxes.push((await state()).cards)
    }
    row.tabBoxes = boxes
    if (nTabs) { await tabs.nth(0).click({ force: true }).catch(() => {}); await page.waitForTimeout(300) }

    // The return button, where it shows.
    const back = page.locator('.touchops__cancel')
    if (s1.recall && !process.env.SKIP_RETURN && await back.count()) {
      await tap(back)
      await page.waitForTimeout(1500)
      const s3 = await state()
      console.log(`[${tag}] 3 return`, JSON.stringify(s3))
      await shot('3-return')
      row.afterReturn = s3
    }
    const cancel = page.locator('.deploybar__cancel')
    if (await cancel.count()) {
      row.beforeCancel = (await state()).cursor
      await tap(cancel)
      await page.waitForTimeout(1500)
      const s4 = await state()
      console.log(`[${tag}] 4 cancel`, JSON.stringify({ mode: s4.mode, viewing: s4.viewing, viewHotbar: s4.viewHotbar, cursor: s4.cursor, cursorBefore: row.beforeCancel, lined: s4.lined, cards: s4.cards, scan: s4.scan, nudge: s4.nudge }))
      await shot('4-cancel')
      row.afterCancel = s4
    }
    results.push(row)
    await ctx.close()
  }
}
await browser.close()
console.log('RESULTS ' + JSON.stringify(results, (_, v) => (typeof v === 'bigint' ? String(v) : v)))
