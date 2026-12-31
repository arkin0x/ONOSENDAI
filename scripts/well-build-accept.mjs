/**
 * well-build-accept.mjs - the owner's acceptance list for shards on a gravity well (`?wellbuild=1`), through the real
 * UI: keys, mouse clicks and taps on the page's own buttons. Store calls only set things up (the shards in the
 * workshop, a feed object, where the well is) and read what happened; every placing step is a real press.
 *
 * Frames go to <out>/<size>-<scene>-<nn>-<step>.png, a log line per frame with what the page says it did.
 *
 * Usage: start the dev server, then
 *   ONLY=offwell,onwell node scripts/well-build-accept.mjs http://127.0.0.1:5391/ <out dir> 1440x900 412x915
 * LOCAL: a fresh key, every socket answered here, every other host blocked; the stub counts any event sent.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL0 = 'http://127.0.0.1:5173/', OUT = 'well-build-accept', ...SIZES] = process.argv
const URL = URL0 + (URL0.includes('?') ? '&' : '?') + 'wellbuild=1' + (process.env.WELLCORE ? `&wellcore=${process.env.WELLCORE}` : '')
mkdirSync(OUT, { recursive: true })
const ONLY = (process.env.ONLY ?? 'explore').split(',')
const T0 = Date.now()
const SOURCES = (process.env.SOURCES ?? 'hand,bag,workshop,feed').split(',')
const VIEWS = (process.env.VIEWS ?? '1p,3p').split(',')
let sent = 0

for (const S of SIZES.length ? SIZES : ['1440x900']) {
  const [w, h] = S.split('x').map(Number)
  const touch = w < 1000
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  try {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1 })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: accept'])) } }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => console.log('page error', e.message))
    page.on('console', (m) => { if ((m.type() === 'error') && (process.env.DEBUG || /shader|GLSL|THREE|WebGL|program|wellbuild|WellBuild/i.test(m.text()))) console.log('console', m.type(), m.text().slice(0, 600)) })
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(() => {
      try { performance.setResourceTimingBufferSize(100000) } catch {}
      window.__imp = (p) => {
        const seen = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => { try { return new URL(n).pathname === p } catch { return false } })
        return import(seen.length ? seen[seen.length - 1] : p)
      }
    })
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])

    // Where the page's own code is when it stops answering: the debugger's stack (STACKS=1).
    const dbg = await page.context().newCDPSession(page)
    let dbgOn = false
    const stackNow = async (why) => {
      if (!dbgOn) { dbgOn = true; await Promise.race([dbg.send('Debugger.enable'), new Promise((r) => setTimeout(r, 20000))]) }
      const paused = new Promise((r) => dbg.once("Debugger.paused", r))
      await dbg.send("Debugger.pause")
      const ev = await Promise.race([paused, new Promise((r) => setTimeout(() => r(null), 20000))])
      console.log('  stack', why, ev ? '' : '(no pause)')
      if (ev) for (const f of ev.callFrames.slice(0, 25)) console.log('    at', f.functionName || '(anon)', (f.url || '').replace(/^.*\/src\//, 'src/').replace(/\?.*$/, ''), f.location.lineNumber + 1)
      if (ev) await dbg.send("Debugger.resume")
    }
    // A page that stops answering: every 45 s, if the page cannot say 1 + 1 within 20 s, where its code is.
    const hangWatch = setInterval(async () => {
      const ok = await Promise.race([page.evaluate(() => 2).then(() => true).catch(() => true), new Promise((r) => setTimeout(() => r(false), 20000))])
      if (!ok) await stackNow('page not answering')
    }, 45000)
    page.on('close', () => clearInterval(hangWatch))
    const boot = async (tries = 3) => {
      await page.goto(URL, { waitUntil: 'load' })
      await page.waitForTimeout(9000)
      // Vite may re-optimize its dependencies on the first load and reload the page under us: load it again.
      const up = await page.evaluate(async () => { try { await window.__imp('/src/store/useTutorial.ts'); return true } catch { return false } }).catch(() => false)
      if (!up && tries > 1) { console.log('  the page reloaded under us: loading it again'); return boot(tries - 1) }
      await page.keyboard.press('Escape')
      await page.evaluate(async () => {
        const tu = (await window.__imp('/src/store/useTutorial.ts')).useTutorial
        if (tu.getState().active) tu.getState().end('skipped')
        const nc = (await window.__imp('/src/newcomer/useNewcomer.ts')).useNewcomer
        nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      })
      await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
      await page.waitForTimeout(800)
      if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
      await page.evaluate(async () => { (await window.__imp('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false }) })
      await page.evaluate(async () => (await window.__imp('/src/store/padMode.ts')).enterTerrainMode())
      await page.waitForTimeout(4000)
    }
    const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
    await boot()

    // Setup only: the signpost in the workshop (and so in the bag's MINE), in hotbar slot 6, blocks in 1-4.
    // A signpost, to read a shard's turn by: a blue post up its +Y, an orange flag out along its +Z (its facing), a red
    // knob out along its +X. Seen from behind its facing, the knob is on your right.
    const setUpHand = () => page.evaluate(async () => {
      const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
      const W = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop
      const B = [0.15, 0.45, 1], O = [1, 0.55, 0.1], R = [1, 0.15, 0.2]
      // Whole ticks, about four gibsons tall at its own size (a model unit is a gibson at unit 0).
      const sv = [
        [[-1, 0, -1], B], [[1, 0, -1], B], [[1, 0, 1], B], [[-1, 0, 1], B], [[0, 4, 0], B],
        [[0, 4, 0], O], [[0, 3, 0], O], [[0, 4, 3], O], [[1, 4, 0], O],
        [[1, 2, 0], R], [[1, 1, 0], R], [[3, 1, 0], R], [[1, 1, 1], R],
      ].map(([q, col]) => ({ p: q, c: col }))
      const tet = (a) => [[a, a + 1, a + 2], [a, a + 2, a + 3], [a, a + 3, a + 1], [a + 1, a + 3, a + 2]]
      const sign = { id: 'wellbuild-sign', name: 'Signpost', unit: 0, extent: 16, mode: 'solid', vertices: sv, faces: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2], ...tet(5), ...tet(9)], up: false, spin: 0 }
      if (!W.getState().shards.some((x) => x.id === sign.id)) W.getState().addShard(sign, sign.name, sign.id)
      const inv = T.getState().inventory
      const hotbar = [...inv.hotbar]; hotbar[0] = 1; hotbar[1] = 4; hotbar[2] = 10; hotbar[3] = 8
      T.setState({ inventory: { ...inv, counts: { ...inv.counts, 1: 64, 4: 64, 10: 64, 8: 64 }, hotbar, slot: 0, held: inv.held ? inv.held.map(() => null) : inv.held } })
      T.getState().toSlot({ kind: 'shard', id: 'wellbuild-sign' }, 5)
      return W.getState().shards.map((s) => s.id)
    })
    // Setup only: one object in the shard feed (someone else's), as a relay would have sent it.
    const setUpFeed = () => page.evaluate(async () => {
      const F = (await window.__imp('/src/store/useFeed.ts')).useFeed
      const W = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop
      const base = W.getState().shards.find((x) => x.id === 'wellbuild-sign')
      // Green, so the feed copy is told from the workshop's signpost at a glance.
      const shard = { ...base, id: 'feed-sign', name: 'Feed signpost', vertices: base.vertices.map((v) => ({ ...v, c: v.c[2] > 0.9 ? [0.2, 0.9, 0.4] : v.c })) }
      const pubkey = 'ab'.repeat(32)
      const d = 'feed-sign'
      const event = { id: 'cd'.repeat(32), pubkey, created_at: Math.floor(Date.now() / 1000) - 60, kind: 33331, tags: [['d', d]], content: '', sig: 'ef'.repeat(64) }
      const object = { id: event.id, pubkey, createdAt: event.created_at, d, address: `33331:${pubkey}:${d}`, shard, event }
      F.setState({ objects: [object], loading: false, exhausted: true })
      return F.getState().objects.length
    })

    /** Plant the sandbox well with its surface `lift` gibsons under your feet along `dir` from its centre. */
    const plantAt = (dir, lift) => page.evaluate(async ([dir, lift]) => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const C = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const h = C.position
      const l = Math.hypot(...dir), u = dir.map((x) => x / l)
      const R = wb.SANDBOX_CORES + lift
      const at = { x: h.x - BigInt(Math.round(u[0] * R)), y: h.y - BigInt(Math.round(u[1] * R)), z: h.z - BigInt(Math.round(u[2] * R)) }
      const well = wb.placedWell(at, C.plane)
      localStorage.setItem(`onosendai:well-build:cells:${well.id}`, JSON.stringify({ v: 1, blocks: {}, shards: {} }))
      localStorage.setItem('onosendai:well-build:placed', JSON.stringify({ x: at.x.toString(), y: at.y.toString(), z: at.z.toString(), plane: C.plane }))
      wb.resetWellBuildForTest()
      wb.startWellBuild()
      // The sandbox keeps its well inside your room: how far its centre ended up from you.
      const w = wb.useWellBuilds.getState().wells.find((x) => !x.wild)
      return { id: w?.id ?? well.id, away: w ? Math.hypot(Number(w.at.x - h.x), Number(w.at.y - h.y), Number(w.at.z - h.z)) : 0 }
    }, [dir, lift])
    const float = () => page.evaluate(async () => { const w = (await window.__imp('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(false); w.getState().enter() })
    const fall = () => page.evaluate(async () => { (await window.__imp('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })

    // What the page says: what is lined up, the cards' main button, where a shard went.
    const state = () => page.evaluate(async () => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const sh = (await window.__imp('/src/store/useShards.ts')).useShards.getState()
      const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain.getState()
      const t = await window.__imp('/src/store/wellShardTurn.ts')
      const cs = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const pm = (await window.__imp('/src/store/padMode.ts')).currentPadMode()
      const wells = wb.useWellBuilds.getState().wells.filter((x) => !x.wild)
      const onWell = wells.map((x) => [...wb.buildsOf(x.id).shards.entries()].map(([k, id]) => `${k}=${id}@${wb.buildsOf(x.id).spins.get(k) ?? 0}`)).flat()
      const btn = document.querySelector('.deploybar__deploy')
      const a = wb.wellShardAim()
      const world = sh.worldItems().filter((i) => i.type === 'shard').length
      return {
        mode: pm, view: pm === 'view' ? 'free' : (await window.__imp('/src/store/followView.ts')).useFollowView.getState().on ? '3p' : '1p',
        pending: sh.pending ? `${sh.pending.type}:${sh.pending.shardId ?? ''}${sh.pending.object ? ' (feed copy)' : ''}${sh.pending.from ? ` from ${sh.pending.from}` : ''}` : null,
        status: sh.deployStatus, placed: sh.placedLast?.count ?? 0, button: btn ? `${btn.textContent.trim()}${btn.disabled ? ' (disabled)' : ''}` : null,
        turn: sh.deployTurn, message: T.message, takes: t.wellTakesPlacing(), aim: a?.target ? `${a.target.f}:${a.target.i}:${a.target.j}:${a.target.k}${a.air ? ' air' : ''} spin ${wb.aimSpin(a, t.wellQuarters())}` : null,
        onWell, worldShards: world,
      }
    })
    let n = 0
    const frame = async (scene, step) => {
      n++
      if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
      const name = `${S}${process.env.WELLCORE ? `-r${process.env.WELLCORE}` : ''}-${scene}-${String(n).padStart(2, '0')}-${step}`
      await page.screenshot({ timeout: 600000, path: `${OUT}/${name}.png` })
      console.log(name, JSON.stringify(await state()), `${Math.round((Date.now() - T0) / 1000)}s`)
    }
    // Real input.
    const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(1200) }
    /**
     * A press where the element is drawn: the mouse's click or a finger's tap at the middle of its box, as a person
     * presses what they see. (After a placement in VIEW, Playwright's own click on the workshop's PLACE kept reporting
     * the bottom strip in the way, though the button's drawn middle was free and a mouse click there placed.) What is
     * on top there is checked first, and anything else in the way is logged.
     */
    let mouseAt = { x: 0, y: 0 }
    const pressAt = async (el, label) => {
      await el.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {})
      // A page that stops answering is caught here: where its code is, then the run goes on.
      let answered = false
      const watch = setTimeout(() => { if (!answered) void stackNow(`page not answering before ${label}`) }, 30000)
      const at = await el.evaluate((b) => {
        const r = b.getBoundingClientRect()
        const x = r.x + r.width / 2, y = r.y + r.height / 2
        const t = document.elementFromPoint(x, y)
        const name = (e) => e ? `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''}` : 'nothing'
        return { x, y, on: t === b || b.contains(t), top: name(t), disabled: !!b.disabled }
      }).catch(() => null)
      answered = true; clearTimeout(watch)
      if (!at) { console.log('  gone', label); return false }
      if (!at.on) console.log('  covered', label, 'by', at.top)
      if (at.disabled) console.log('  disabled', label)
      if (process.env.PROBE_PRESS) await page.evaluate(() => {
        window.__pressLog = []
        const caps = [...document.querySelectorAll('*')].filter((e) => { try { return e.hasPointerCapture(1) } catch { return false } }).map((e) => e.className || e.tagName)
        window.__pressLog.push('captures ' + JSON.stringify(caps) + ' lock ' + (document.pointerLockElement ? (document.pointerLockElement.className || document.pointerLockElement.tagName) : 'none') + ' active ' + (document.activeElement?.className || document.activeElement?.tagName))
        for (const t of ['pointerdown', 'mousedown', 'pointerup', 'click']) window.addEventListener(t, (e) => window.__pressLog.push(`${t} -> ${e.target.className || e.target.tagName} ${e.defaultPrevented ? 'prevented' : ''}`), { capture: true, once: true })
      })
      if (touch) await page.touchscreen.tap(at.x, at.y)
      // As a hand does: onto the button, a moment, then the click (a click at once, with no time over the button, lost
      // the first press on TURN's Y: the card's hover redraw takes the button from under the press).
      else {
        // With the mouse captured (it looks round the scene; behind you, V takes it), a person presses Esc to have the
        // pointer back, as browsers require, and presses the button with it. (The triangle, hooks/virtualCursor.ts, can
        // not be driven from here: a test's mouse moves are absolute, and a captured mouse's are only movementX/Y.)
        const freed = await page.evaluate(() => { if (!document.pointerLockElement) return false; document.exitPointerLock(); return true })
        if (freed) { if (process.env.PROBE_PRESS) console.log('  Esc: the captured mouse freed for', label); await page.waitForTimeout(400) }
        await page.mouse.move(at.x, at.y, { steps: 4 })
        mouseAt = { x: at.x, y: at.y }
        await page.waitForTimeout(300); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up()
      }
      await page.waitForTimeout(1200)
      if (process.env.PROBE_PRESS) console.log('  press', label, JSON.stringify(await page.evaluate(() => window.__pressLog)))
      return true
    }
    const tapSel = async (sel, label) => {
      const el = page.locator(sel).filter({ visible: true }).first()
      if (!(await el.count())) { console.log('  missing', label ?? sel); return false }
      return pressAt(el, label ?? sel)
    }
    const tapLoc = async (loc, label) => {
      const el = loc.filter({ visible: true }).first()
      if (!(await el.count())) { console.log('  missing', label); return false }
      return pressAt(el, label)
    }
    const tapText = (text) => tapLoc(page.getByText(text, { exact: true }), text)
    const ui = () => page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent !== null).map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 28)).filter(Boolean).join(' | '))

    // PLACE: E on a keyboard, the pad's PLACE on touch.
    const place = async () => {
      if (!touch) return key('e')
      // The pad's own PLACE (a bare [aria-label^="Place"] also meets the tools' group, "Place, smash and survey", whose middle is SURVEY).
      // With the cards up the pad's PLACE is gone: the cards' main button (HIDE, the key E on a keyboard) places.
      if (!(await page.locator('button.terrain-act--place').filter({ visible: true }).count()) && await page.locator('.deploybar__deploy').filter({ visible: true }).count()) return tapSel('.deploybar__deploy', 'cards HIDE')
      const ok = await tapSel('button.terrain-act--place', 'touch PLACE')
      if (!ok) console.log('  touch ui:', await ui())
    }
    const hide = () => tapSel('.deploybar__deploy', 'HIDE')
    const turnY = async () => {
      if (!(await page.locator('button[aria-label^="Turn a quarter about Y"]').filter({ visible: true }).count())) await tapLoc(page.getByRole('button', { name: 'TURN', exact: true }), 'TURN card')
      const before = await page.evaluate(async () => (await window.__imp('/src/store/useShards.ts')).useShards.getState().deployTurn[1])
      for (let i = 0; i < 3; i++) {
        await page.waitForTimeout(800)
        await tapSel('button[aria-label^="Turn a quarter about Y"]', 'TURN Y')
        const now = await page.evaluate(async () => (await window.__imp('/src/store/useShards.ts')).useShards.getState().deployTurn[1])
        if (now !== before) return
        console.log('  TURN Y press', i + 1, 'did not turn')
      }
    }
    const done = async () => { if (!(await tapText('DONE'))) await tapSel('.deploybar__cancel', 'CANCEL/DONE') }
    // The views: '1p' MAIN (first person), '3p' VIEW behind you (store/followView.ts: V, or VIEW, while walking), 'free'
    // VIEW's own camera, off you (a drag on the scene in VIEW behind you lets go of you; RECALL brings it back).
    const viewNow = () => page.evaluate(async () => {
      if ((await window.__imp('/src/store/padMode.ts')).currentPadMode() === 'view') return 'free'
      return (await window.__imp('/src/store/followView.ts')).useFollowView.getState().on ? '3p' : '1p'
    })
    const vKey = async () => {
      // The dock's GO / VIEW button, else VIEW's own in the pad; never one slid away (aria-hidden), whose middle is the scene.
      if (touch) { if (!(await tapSel('.terraindock__btn--view:not([aria-hidden="true"]), button.touchops__commit.is-view:not([aria-hidden="true"]), button[aria-label^="RECALL"]:not([aria-hidden="true"]), button[aria-label^="Recall"]:not([aria-hidden="true"])', 'VIEW'))) console.log('  touch ui:', await ui()) }
      else await key('v')
      await page.waitForTimeout(2500)
    }
    const toView = async (v) => {
      for (let i = 0; i < 4 && (await viewNow()) !== v; i++) {
        const now = await viewNow()
        if (v === 'free' && now === '3p') { await drag(Math.round(40 * w / 390)); await page.waitForTimeout(1500); continue }
        await vKey()
      }
      if ((await viewNow()) !== v) console.log('  view is', await viewNow(), 'not', v)
    }
    /** Turn yourself by a drag of `dx`, `dy` CSS pixels over the scene: the mouse's left button, or a finger. */
    const cdp = touch ? await ctx.newCDPSession(page) : null
    const drag = async (dx, dy = 0) => {
      const x0 = Math.round(w * 0.5), y0 = Math.round(h * 0.3)
      const steps = 12
      if (!touch) {
        await page.mouse.move(x0, y0); await page.mouse.down()
        for (let i = 1; i <= steps; i++) { await page.mouse.move(x0 + (dx * i) / steps, y0 + (dy * i) / steps); await page.waitForTimeout(30) }
        await page.mouse.up(); mouseAt = { x: x0 + dx, y: y0 + dy }
      } else {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] })
        for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (dx * i) / steps, y: y0 + (dy * i) / steps, id: 1 }] }); await page.waitForTimeout(30) }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await page.waitForTimeout(1200)
    }
    const slot6 = async () => {
      if (!touch) return key('6')
      await tapSel('[aria-label^="Signpost, slot 6"]', 'slot 6')
    }

    /** Line up the signpost from `source`, the real way. */
    const lineUp = async (source, scene) => {
      if (source === 'hand') { await slot6(); await place(); return }
      if (source === 'bag' || source === 'feed') {
        if (touch) await tapSel('[aria-label^="Open the inventory"]', 'BAG'); else await key('i')
        await tapSel('[role="tab"][data-tab="shards"]', 'SHARDS tab')
        await tapText(source === 'feed' ? 'FEED' : 'MINE')
        if (source === 'feed') { await setUpFeed(); await page.waitForTimeout(800); await frame(scene, 'feed-tab'); await tapSel('button.feed__act:has-text("PLACE A COPY")', 'PLACE A COPY'); return }
        await frame(scene, 'bag-mine')
        await tapSel('.bagshard[data-held-id="wellbuild-sign"] .bagshard__hit', 'Signpost tile')
        await tapSel('.bagpick__place', 'bag PLACE')
        return
      }
      if (source === 'workshop') {
        console.log('  workshop', JSON.stringify(await page.evaluate(async () => {
          const W = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop
          W.getState().openWorkshop('wellbuild-sign')
          await new Promise((r) => setTimeout(r, 3000))
          if (W.getState().currentId !== 'wellbuild-sign') W.getState().select('wellbuild-sign')
          await new Promise((r) => setTimeout(r, 1000))
          const g = W.getState()
          return { open: g.open, currentId: g.currentId, current: g.current()?.id ?? null, verts: g.current()?.vertices.length ?? null, has: g.shards.some((x) => x.id === 'wellbuild-sign') }
        })))
        if (await page.getByText('SKIP', { exact: true }).filter({ visible: true }).count()) await tapText('SKIP')
        await frame(scene, 'workshop')
        await tapSel('.ws__topbtn--deploy', 'workshop PLACE')
      }
    }

    const look = (dx, dy) => page.evaluate(async ([dx, dy]) => { (await window.__imp('/src/lib/walkLook.ts')).walkLookBy(Math.round(dx * innerWidth / 390), Math.round(dy * innerWidth / 390)) }, [dx, dy])
    // The look straight up (clamped a third of a degree short), then down to the horizon and `down` (in 390ths of a
    // turn, about 0.92 degrees each) past it: the same pitch wherever you stand, never added to the last.
    const levelLook = async (down) => { await look(0, -300); await page.waitForTimeout(900); await look(0, 97.1 + down); await page.waitForTimeout(900) }
    const clearWell = () => page.evaluate(async () => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      for (const ww of wb.useWellBuilds.getState().wells) { wb.buildsOf(ww.id).blocks.clear(); wb.buildsOf(ww.id).shards.clear(); wb.buildsOf(ww.id).spins.clear() }
    })
    const cancelAll = async () => {
      for (let i = 0; i < 3; i++) {
        const p = await page.evaluate(async () => (await window.__imp('/src/store/useShards.ts')).useShards.getState().pending !== null)
        if (!p) break
        await done()
      }
      await page.keyboard.press('Escape'); await page.waitForTimeout(600)
      // A workshop left open by a step that failed is closed, so the next flow starts in the world.
      await page.evaluate(async () => { const W = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop.getState(); if (W.open) (W.closeWorkshop ?? W.close)?.() })
      await page.waitForTimeout(600)
    }
    /** Stand at `where`: 'off' floating far from any sandbox well, 'top' on the well's top with gravity. */
    const standAt = async (where) => {
      await float(); await page.waitForTimeout(1500)
      if (where === 'off') {
        // Far from the well whichever way the room has space for it.
        for (const d of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) { const p = await plantAt(d, 400); console.log('  off: the well', Math.round(p.away), 'away'); if (p.away > 300) break }
        await page.waitForTimeout(2000); await levelLook(Number(process.env.LOOK_DOWN ?? 14)); return }
      const dir = { top: [0, 1, 0], side: [1, 0.05, 0.05], under: [0.05, -1, 0.05], seam: [1, 1, 0.08], corner: [1, 1, 1] }[where]
      await plantAt(dir, 2)
      await page.waitForTimeout(1000)
      await fall()
      await page.waitForTimeout(where === 'corner' || where === 'seam' ? 9000 : 6000)
      await levelLook(Number(process.env.LOOK_DOWN ?? 14))
      await page.waitForTimeout(800)
    }
    /** One flow: stand, view, line up from `source`, the ghost, TURN Y, the ghost turned, HIDE, placed, DONE. */
    const flow = async (where, view, source) => {
      const scene = `${where}-${view}-${source}`
      await clearWell()
      await toView(view)
      await lineUp(source, scene)
      await page.waitForTimeout(1500)
      await frame(scene, 'lined-up')
      await turnY()
      await page.waitForTimeout(1200)
      await frame(scene, 'turn-y')
      await hide()
      await page.waitForTimeout(2500)
      await frame(scene, 'hidden')
      await cancelAll()
      await toView('1p')
    }

    if (ONLY.includes('compare')) {
      await setUpHand()
      for (const where of (process.env.WHERE ?? 'off,top').split(',')) {
        await standAt(where)
        await clearWell()
        for (const view of VIEWS) for (const source of SOURCES) await flow(where, view, source)
      }
    }

    /**
     * The shards the scene draws on the well (the ghost not counted): each one's up against the well's local up at it
     * (1 = standing gravity-up), whether it is drawn, and whether it is on the screen, in front of the camera.
     */
    const drawn = () => page.evaluate(() => {
      const out = []
      const cam = window.__camera
      window.__scene?.traverse?.((o) => {
        if (o.name !== 'well-builds') return
        const f = o.matrixWorld.elements
        o.traverse((m) => {
          if (m.name !== 'shard-faces') return
          let ghost = false, shown = true
          for (let q = m; q && q !== o; q = q.parent) { if (q.userData?.wellGhost) ghost = true; if (!q.visible) shown = false }
          if (ghost) return
          const e = m.matrixWorld.elements
          const up = [e[4], e[5], e[6]], l = Math.hypot(...up)
          const r = [e[12] - f[12], e[13] - f[13], e[14] - f[14]], l2 = Math.hypot(...r)
          const p = m.getWorldPosition(m.position.clone()).project(cam)
          out.push({ up: +((up[0] * r[0] + up[1] * r[1] + up[2] * r[2]) / l / l2).toFixed(3), shown, onScreen: p.z < 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 })
        })
      })
      return out
    })
    const report = async (scene, label) => console.log(`${S}-${scene} ${label}`, JSON.stringify(await drawn()))
    // Air placing's own NEARER and FARTHER (shown with a block in hand): the distance a shard in the air goes at too.
    const airBy = async (n) => {
      if (!n) return
      if (touch) await tapSel('[aria-label^="Gridstone"]', 'slot 1'); else await key('1')
      for (let i = 0; i < Math.abs(n); i++) await tapSel(n > 0 ? '[aria-label^="Farther"]' : '[aria-label^="Nearer"]', n > 0 ? 'Farther' : 'Nearer')
    }
    const pressPlaceTwice = async () => { await slot6(); await place(); await page.waitForTimeout(1500) }

    if (ONLY.includes('gravity')) {
      // Item 3: a signpost placed through the real presses (PLACE lines it up, PLACE puts it there) at every kind of spot.
      await setUpHand()
      for (const where of (process.env.GRAVITY_WHERE ?? 'top,side,under,seam,corner').split(',')) {
        await standAt(where)
        await clearWell()
        await pressPlaceTwice()
        await frame(`gravity-${where}`, 'ghost')
        await place()
        await page.waitForTimeout(2000)
        await frame(`gravity-${where}`, 'placed')
        await report(`gravity-${where}`, 'drawn')
        // VIEW never opens over the cards: DONE first, as anywhere.
        await cancelAll()
        await toView('3p')
        await frame(`gravity-${where}`, 'placed-3p')
        await toView('1p')
      }
    }

    if (ONLY.includes('rotate')) {
      // Item 4: the ghost turns to face you as you turn (a drag on the scene, mouse or finger), and TURN's Y adds on top.
      await setUpHand()
      await standAt('top')
      await clearWell()
      for (const view of (process.env.ROTATE_VIEWS ?? '1p,free').split(',')) {
        const scene = `rotate-${view}`
        await toView(view)
        await pressPlaceTwice()
        await frame(scene, 'ghost')
        // In first person a quarter turn of yourself is a quarter of the screen's width at the mouse's rate
        // (lib/walkLook.ts walkLookBy, what a drag and a captured mouse call): a test's drag over a captured mouse turns
        // by no set amount. In VIEW the drag orbits the camera round the cursor, as a hand's does.
        const turn = async (q) => { if (view === '1p') { await look(97.5 * q, 0); await page.waitForTimeout(1200) } else await drag(Math.round(90 * q * w / 390)) }
        for (const dx of [90, 90, 90]) { await turn(1); await frame(scene, `turned-${dx}`) }
        await turnY()
        await frame(scene, 'turn-y-90')
        await turn(-1)
        await frame(scene, 'turned-back-with-turn-y')
        await hide()
        await page.waitForTimeout(2000)
        await frame(scene, 'placed')
        await cancelAll()
        await toView('1p')
      }
    }

    if (ONLY.includes('air')) {
      // Item 5: in the air inside the well's height, touching nothing (two heights); then above the height, the world's own placing.
      await setUpHand()
      await standAt('top')
      await clearWell()
      const farther = (n) => airBy(n)
      const nearer = (n) => airBy(-n)
      const shot = async (up, more, name) => {
        await cancelAll()
        await levelLook(-up)
        await farther(more)
        await pressPlaceTwice()
        await frame('air', `${name}-ghost`)
        // E (the key HIDE shows; on a phone the PLACE button): the mouse stays put, so the ghost is placed where it was seen.
        console.log(`  air ${name} aim before the press`, JSON.stringify((await state()).aim))
        await place(); await page.waitForTimeout(2500)
        await frame('air', `${name}-placed`)
        if (more) await nearer(more)
      }
      await shot(30, 0, 'low')
      await shot(35, 2, 'high')
      await report('air', 'drawn')
      await shot(70, 6, 'above-the-height')
      await cancelAll()
      await levelLook(-20)
      await frame('air', 'all-1p')
      await toView('3p')
      await frame('air', 'all-3p')
      await toView('1p')
    }

    if (ONLY.includes('persist')) {
      // Item 2: placed shards are there after placing, after walking away and back, and after a reload.
      await setUpHand()
      await standAt(process.env.PERSIST_WHERE ?? 'top')
      await clearWell()
      await pressPlaceTwice(); await place(); await page.waitForTimeout(1500)
      await cancelAll()
      await drag(Math.round(60 * w / 390))
      await lineUp('feed', 'persist'); await page.waitForTimeout(1500); await hide(); await page.waitForTimeout(1500)
      await cancelAll()
      await drag(Math.round(-30 * w / 390))
      await frame('persist', 'placed')
      await report('persist', 'placed')
      await page.keyboard.down('s'); await page.waitForTimeout(4000); await page.keyboard.up('s')
      await page.waitForTimeout(1000)
      await frame('persist', 'walked-back-from-them')
      await report('persist', 'away')
      await page.keyboard.down('w'); await page.waitForTimeout(3000); await page.keyboard.up('w')
      await page.waitForTimeout(1000)
      await frame('persist', 'walked-to-them-again')
      await report('persist', 'back')
      // Where you stood, to stand there again after the reload: the page starts you at your chain's head, elsewhere on the well.
      const stood = await page.evaluate(async () => { const p = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState().position; return [p.x.toString(), p.y.toString(), p.z.toString()] })
      await boot()
      await page.waitForTimeout(3000)
      await frame('persist', 'after-reload-where-it-starts-you')
      await page.evaluate(async (q) => { (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.setState({ position: { x: BigInt(q[0]), y: BigInt(q[1]), z: BigInt(q[2]) } }) }, stood)
      await page.waitForTimeout(4000)
      await levelLook(Number(process.env.LOOK_DOWN ?? 14))
      await page.waitForTimeout(1500)
      // The reload faces you a set way: turn a quarter at a time till the two are in sight, as a person looks round.
      for (let i = 0; i < 4; i++) {
        if ((await drawn()).some((d) => d.onScreen)) break
        await look(97.5, 0); await page.waitForTimeout(1500)
      }
      await frame('persist', 'after-reload')
      await report('persist', 'after-reload')
      await toView('3p')
      await frame('persist', 'after-reload-3p')
      await report('persist', 'after-reload-3p')
    }

    /**
     * The aim's cell now and how it moved from `prev`, in the well face's frame where it was: along the camera's right
     * and forward as they lie on the face, and along the well's own up there (lib/wellGrid/wellStep.ts).
     */
    const aimMove = (prev) => page.evaluate(async (prev) => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const gm = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
      const ws = await window.__imp('/src/lib/wellGrid/wellStep.ts')
      const a = wb.wellShardAim()
      if (!a?.target) return { cell: null }
      const t = a.target
      const cell = `${t.f}:${t.i}:${t.j}:${t.k}`
      if (!prev) return { cell }
      const [f, i, j, k] = prev.split(':').map(Number)
      const from = { f, i, j, k }
      const g = a.well.grid
      const p0 = gm.cellCentre(g, from), p1 = gm.cellCentre(g, t)
      const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]
      const { up } = ws.cellAxes(g, from)
      const flat = (v) => { const q = v[0] * up[0] + v[1] * up[1] + v[2] * up[2]; const w = [v[0] - q * up[0], v[1] - q * up[1], v[2] - q * up[2]]; const l = Math.hypot(...w) || 1; return w.map((x) => x / l) }
      const dot = (u, v) => +(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]).toFixed(2)
      const L = wb.wellLook
      return { cell, right: dot(d, flat(L.right)), forward: dot(d, flat(L.forward)), up: dot(d, up), worldY: +d[1].toFixed(2) }
    }, prev)

    if (ONLY.includes('nudge')) {
      // The placing cursor's arrows on a well's side (the NUDGE pad's six, real taps or clicks): one cell each, in the well
      // face's own frame (right and forward as you see them on the face, up out of the well), never the world's Y.
      await setUpHand()
      for (const where of (process.env.NUDGE_WHERE ?? 'side').split(',')) {
        for (const view of (process.env.NUDGE_VIEWS ?? '1p,free').split(',')) {
          const scene = `nudge-${where}-${view}`
          await standAt(where)
          await clearWell()
          await toView('1p')
          await pressPlaceTwice()
          // VIEW over the cards: their own GO / VIEW button, the shard staying where it was lined up.
          if (view === 'free') { await tapSel('.deploybar__over .terraindock__btn--view', 'cards VIEW'); await page.waitForTimeout(2500) }
          await frame(scene, 'ghost')
          if (!(await tapSel('.nudgebtn', 'NUDGE'))) console.log('  touch ui:', await ui())
          let prev = (await aimMove(null)).cell
          for (const m of ['away', 'right', 'up', 'toward', 'left', 'down']) {
            await tapSel(`.touchpad--nudge .touchpad__key--${m}, .touchpad.is-open .touchpad__key--${m}`, `nudge ${m}`)
            await page.waitForTimeout(900)
            const mv = await aimMove(prev)
            console.log(`${S}-${scene} arrow ${m}`, JSON.stringify(mv))
            await frame(scene, `after-${m}`)
            prev = mv.cell
          }
          await tapSel('.touchpad--nudge .touchpad__key--up, .touchpad.is-open .touchpad__key--up', 'nudge up')
          await page.waitForTimeout(900)
          console.log(`${S}-${scene} arrow up (to place)`, JSON.stringify(await aimMove(prev)))
          await hide()
          await page.waitForTimeout(2000)
          await frame(scene, 'placed')
          await report(scene, 'drawn')
          await cancelAll()
          await toView('1p')
        }
      }
    }

    /** Every drawn shard's size along its own three axes, in the scene's units: on a well or in the world. */
    const sizes = () => page.evaluate(() => {
      const out = []
      window.__scene?.traverse?.((m) => {
        if (m.name !== 'shard-faces' || !m.geometry) return
        let well = false, ghost = false, shown = true
        for (let q = m; q; q = q.parent) { if (q.name === 'well-builds') well = true; if (q.userData?.wellGhost) ghost = true; if (!q.visible) shown = false }
        if (!shown) return
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
        const b = m.geometry.boundingBox, e = m.matrixWorld.elements
        const col = (i) => Math.hypot(e[4 * i], e[4 * i + 1], e[4 * i + 2])
        out.push({ where: well ? 'well' : 'world', ghost, size: [0, 1, 2].map((i) => +((b.max.getComponent(i) - b.min.getComponent(i)) * col(i)).toFixed(3)) })
      })
      return out
    })

    if (ONLY.includes('size')) {
      // The same signpost on the well and in the world: every drawn shard's size along its own axes, measured in the scene
      // (a shard is rigid, at the world's size, never fitted to a cell or bent), with the frames of one placed on the well
      // and, from the same stance off the well, the ones placed in the world by the compare scene.
      await setUpHand()
      await toView('1p')
      await standAt('top')
      await clearWell()
      await pressPlaceTwice()
      await frame('size', 'on-well-ghost')
      await place(); await page.waitForTimeout(2000)
      await cancelAll()
      await levelLook(Number(process.env.LOOK_DOWN ?? 14))
      await frame('size', 'on-well-placed')
      console.log(`${S}-size sizes`, JSON.stringify(await sizes()))
      await toView('3p')
      await frame('size', 'on-well-placed-3p')
      await toView('1p')
    }

    if (ONLY.includes('explore')) {
      await setUpHand()
      await float(); await page.waitForTimeout(2000)
      await frame('explore', 'start')
      console.log('ui:', await ui())
      await lineUp('hand', 'explore')
      await frame('explore', 'lined')
      console.log('ui:', await ui())
    }
    console.log('events refused by the stub:', sent)
  } finally { await browser.close() }
}
