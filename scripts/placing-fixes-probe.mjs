/**
 * placing-fixes-probe.mjs: the owner's phone test of the one placing layout (2026-12-11), on a phone held upright
 * (412x915, a finger). Each scenario starts with the cards up over MAIN (GO) on a shard in slot 5, the Compiler in slot
 * 1, a block in slot 2 and a second shard in the workshop but not on the bar, then:
 *   - move: the MOVE card as it stands (shot).
 *   - toggle: two nudges in GO, a setting changed on three cards, the cards scrolled to the fourth; GO to VIEW, one more
 *     nudge, VIEW to GO; what each side shows (the nudged offset, the settings, the card in view, the cards' element).
 *   - hotbar: while placing, the slots shot; a tap on the block, the Compiler, the wheel; then a tap on an empty slot.
 *   - bag: BAG over the cards tapped, then the first tile of SHARDS tapped once.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set before
 * load, and nothing is placed (HIDE is never pressed).
 *
 * Usage: start the dev server (npx vite --port 5419), then
 *   node scripts/placing-fixes-probe.mjs [http://127.0.0.1:5419/] [out dir] [label] [scenarios, comma separated] [flow main|view]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://127.0.0.1:5419/'
const OUT = process.argv[3] ?? '/data/Sync/agents/claude/onosendai/shots-2026-12-11-placing-layout-fixes'
const LABEL = process.argv[4] ?? 'after'
const ONLY = (process.argv[5] ?? 'move,toggle,hotbar,bag').split(',')
const FLOW = process.argv[6] ?? 'main'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREEN = { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const big = (_, v) => (typeof v === 'bigint' ? String(v) : v)

async function ready() {
  const ctx = await browser.newContext(SCREEN)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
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
  if (!entered) throw new Error('TERRAIN did not open')
  await page.waitForTimeout(2500)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const { useWorkshop } = await import('/src/store/useWorkshop.ts')
    const { withHeld } = await import('/src/lib/terrain/hotbarSlots.ts')
    const cube = (s) => {
      const v = []
      for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push({ p: [x * s, y * s, z * s], c: [0.4, 0.9, 1] })
      const f = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
      return { unit: 0, extent: s, mode: 'solid', vertices: v, faces: f, up: false, spin: 0 }
    }
    const other = useWorkshop.getState().addShard(cube(2), 'Beacon')
    if (other) await other.saved
    const made = useWorkshop.getState().addShard(cube(4), 'Lantern')
    if (made) await made.saved
    let inv = t.useTerrain.getState().inventory
    // The Compiler in slot 1, a block (id 1) in slot 2, the rest empty, the shard in slot 5.
    inv = { ...inv, hotbar: [1000, 1, 0, 0, 0, 0, 0, 0, 0], counts: { ...inv.counts, 1: 7 }, compiler: 'made', held: new Array(9).fill(null) }
    inv = withHeld(inv, { kind: 'shard', id: made.id, name: 'Lantern' }, 4)
    t.useTerrain.setState({ inventory: { ...inv, slot: 4 }, hint: 3 })
  })
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(800)
  const opened = await page.evaluate(async ([flow]) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const hp = await import('/src/store/hotbarPlace.ts')
    if (flow === 'main') {
      const p = cs.getState().position
      cs.setState({ placeAim: { x: p.x + 3n, y: p.y, z: p.z } })
      // The aim set first (a headless GPU may not draw the world's blocks for the crosshair), so the cards come up as
      // PLACE lines them up.
      if (!(await import('/src/store/useShards.ts')).useShards.getState().pending) {
        const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
        const e = (await import('/src/lib/terrain/hotbarSlots.ts')).heldInHand(t.inventory)
        hp.startHeld(e)
      }
    } else {
      ;(await import('/src/store/viewToggle.ts')).pressView()
      await new Promise((r) => setTimeout(r, 1500))
      const s = cs.getState()
      s.aimView({ x: s.cursor.x + 3n, y: s.cursor.y, z: s.cursor.z }, s.anchorPlane)
      await new Promise((r) => setTimeout(r, 600))
      hp.placeHeldFromView(() => {})
    }
    return !!(await import('/src/store/useShards.ts')).useShards.getState().pending
  }, [FLOW])
  await page.waitForTimeout(2500)
  return { ctx, page, opened }
}

const state = (page) => page.evaluate(async () => {
  const pad = await import('/src/store/padMode.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const sh = (await import('/src/store/useShards.ts')).useShards.getState()
  const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
  const at = cs.placeAim ?? cs.cursor
  const track = document.querySelector('.deploybar .dcards__track')
  const bar = document.querySelector('.deploybar')
  if (bar && !bar.dataset.probe) bar.dataset.probe = String(Math.random())
  const rect = (q) => { const el = document.querySelector(q); if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null }
  return {
    mode: pad.currentPadMode(),
    lined: sh.pending ? `${sh.pending.type}:${sh.pending.shardId ?? ''}` : null,
    fromYou: `${at.x - cs.position.x},${at.y - cs.position.y},${at.z - cs.position.z}`,
    settings: { unit: sh.deployUnit, turn: sh.deployTurn.join(' '), height: sh.deployHeight, auto: sh.deployHeightAuto, constrain: sh.deployConstrain, hints: JSON.stringify(sh.deployBag) },
    card: document.querySelector('.dcards__tile[aria-selected="true"]')?.getAttribute('aria-label') ?? null,
    scrollLeft: track ? Math.round(track.scrollLeft) : null,
    barId: bar?.dataset.probe ?? null,
    placing: !!document.querySelector('.deploybar--placing'),
    slot: t.inventory.slot,
    held: (t.inventory.held ?? []).map((h, i) => (h ? `${i + 1}:${h.name}` : null)).filter(Boolean).join(' '),
    sheet: t.sheet,
    hotbar: rect('.terrain-hotbar'),
    panel: rect('.deploybar'),
  }
})

const tap = async (page, sel) => {
  const b = await page.locator(sel).first().boundingBox({ timeout: 5000 }).catch(() => null)
  if (!b) console.log(`no ${sel}`)
  if (!b) return false
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  return true
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${LABEL}-${FLOW}-${name}.png`, timeout: 120000 })
const log = (k, v) => console.log(`[${FLOW} ${k}] ${JSON.stringify(v, big)}`)

for (const sc of ONLY) {
  const { ctx, page, opened } = await ready()
  log(`${sc} opened`, opened)
  if (sc === 'move') {
    log('move sizes', await page.evaluate(() => Object.fromEntries(['.deploybar', '.dcards', '.dcards__track', '.dcard.dcard--moves', '.dcard--moves > .dcard__controls'].map((q) => { const el = document.querySelector(q); if (!el) return [q, null]; const r = el.getBoundingClientRect(); return [q, `${Math.round(r.width)}x${Math.round(r.height)}`] }))))
    log('move keys', await page.evaluate(() => [...document.querySelectorAll('.deploybar .dmove__key')].map((b) => { const r = b.getBoundingClientRect(); return `${b.dataset.cell ?? b.className.match(/dmove__zoom--(\w+)/)?.[1]}@${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}${getComputedStyle(b.parentElement).visibility === 'hidden' ? ' hidden' : ''}` })))
    await shot(page, 'move')
    await page.locator('.dcard--moves').first().screenshot({ path: `${OUT}/${LABEL}-${FLOW}-move-card.png` }).catch(() => {})
  }
  if (sc === 'toggle') {
    log('toggle way', await page.evaluate(async () => {
      const pt = await import('/src/store/placeToggle.ts')
      const hp = await import('/src/store/hotbarPlace.ts')
      const b = document.querySelector('.deploybar__over .terraindock__btn--view')
      const sh = (await import('/src/store/useShards.ts')).useShards.getState()
      const mp = await import('/src/store/mainPlace.ts')
      const tb = await import('/src/store/tourBuilds.ts')
      return { way: pt.placeToggleWay(), crossing: pt.placeCrossing(), status: sh.deployStatus, tour: tb.tourBuildsNothing(), main: mp.mainPlacing(), held: hp.linedUpHeld(), disabled: b?.disabled ?? 'none' }
    }))
    // Two nudges (right, then FAR), then SCALE +, TURN X, the hints' first switch off, and the cards left on HEIGHT.
    await tap(page, '.dmove__key--right'); await page.waitForTimeout(200)
    await tap(page, '.dmove__key--away'); await page.waitForTimeout(200)
    // A tile tap scrolls the track smoothly: wait until the chosen card stands in the track (slow under load).
    const tile = async (label) => {
      await tap(page, `.dcards__tile[aria-label="${label}"]`)
      await page.waitForFunction(() => {
        const t = document.querySelector('.deploybar .dcards__track')
        const c = t?.querySelector('.dcard.is-current')
        if (!t || !c) return false
        const a = t.getBoundingClientRect(); const b = c.getBoundingClientRect()
        return Math.abs(b.left - a.left) < 16
      }, null, { timeout: 15000 }).catch(() => console.log(`card ${label} never stood in the track`))
      await page.waitForTimeout(500)
    }
    // Settings changed on the cards (through the store the cards' buttons call: a headless tap on a stepper is not a
    // reliable press): SCALE up, TURN a quarter about X, HEIGHT by hand two up, COLLISION off, the CONTENTS hint off.
    await page.evaluate(async () => {
      const sh = (await import('/src/store/useShards.ts')).useShards
      const s = sh.getState()
      s.setDeployUnit(s.deployUnit + 1)
      s.turnDeploy(0)
      sh.setState({ deployHeightAuto: false })
      s.setDeployHeight(s.deployHeight + 2)
      s.setDeployConstrain('off')
      sh.setState({ deployBag: { ...sh.getState().deployBag, contents: false } })
    })
    await tile('HEIGHT')
    await page.waitForTimeout(1200)
    const s0 = await state(page); log('toggle 0 before', s0); await shot(page, 'toggle-0-before')
    await tap(page, '.deploybar__over .terraindock__btn--view'); await page.waitForTimeout(2500)
    const s1 = await state(page); log('toggle 1 across', s1); await shot(page, 'toggle-1-across')
    // One more nudge in VIEW (left), on the MOVE card, then back to HEIGHT before crossing again.
    const cur = () => page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const bc = await import('/src/lib/buildCursor.ts')
      const a = bc.buildAt(cs)
      const k = document.querySelector('.dcard.is-current .dmove__key--left')
      return { at: `${a.x - cs.position.x},${a.y - cs.position.y},${a.z - cs.position.z}`, placeAim: !!cs.placeAim, step: cs.buildStep, left: k ? (k.disabled ? 'disabled' : 'on') : 'none' }
    })
    await tile('MOVE'); log('toggle 1a VIEW cursor', await cur())
    await tap(page, '.dcard.is-current .dmove__key--left'); await page.waitForTimeout(400)
    log('toggle 1a VIEW cursor after left', await cur())
    await tile('HEIGHT')
    const s1b = await state(page); log('toggle 1b nudged in VIEW', s1b); await shot(page, 'toggle-1b-nudged')
    await tap(page, '.deploybar__over .terraindock__btn--view'); await page.waitForTimeout(2500)
    const s2 = await state(page); log('toggle 2 back', s2); await shot(page, 'toggle-2-back')
  }
  if (sc === 'hotbar') {
    await shot(page, 'hotbar-0')
    log('hotbar 0', await state(page))
    log('hotbar slots', await page.evaluate(() => [...document.querySelectorAll('.terrain-hotbar .terrain-slot')].map((b) => b.className.replace(/terrain-slot/g, '').trim() || '-')))
    await tap(page, '[data-hotbar-slot="1"]'); await page.waitForTimeout(600)
    log('hotbar 1 block tapped', await state(page))
    await tap(page, '[data-hotbar-slot="0"]'); await page.waitForTimeout(600)
    log('hotbar 2 compiler tapped', await state(page))
    await page.mouse.move(206, 300)
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(250) }
    log('hotbar 3 wheel', await state(page))
    await tap(page, '[data-hotbar-slot="6"]'); await page.waitForTimeout(1200)
    log('hotbar 4 empty tapped', await state(page))
    await shot(page, 'hotbar-4-empty')
  }
  if (sc === 'bag') {
    await tap(page, '.deploybar__over .terraindock__btn:not(.terraindock__btn--view)'); await page.waitForTimeout(1200)
    log('bag 1 open', await state(page))
    log('bag tab', await page.evaluate(() => document.querySelector('.terrain-sheet [role="tab"][aria-selected="true"], .terrain-sheet .is-on')?.textContent ?? null))
    await shot(page, 'bag-1-open')
    const shardsTab = await page.evaluate(() => { const t = [...document.querySelectorAll('.terrain-sheet button, .terrain-sheet [role="tab"]')].find((b) => /^\s*SHARDS\s*$/i.test(b.textContent ?? '')); if (t) { t.click(); return true } return false })
    await page.waitForTimeout(800)
    log('bag shards tab', shardsTab)
    const tiles = await page.evaluate(() => [...document.querySelectorAll('.bagshard')].map((t) => `${t.dataset.heldId?.slice(0, 6)}:${t.textContent?.trim().slice(0, 20)}`))
    log('bag tiles', tiles)
    await tap(page, '.bagshard:not(.is-on) .bagshard__hit'); await page.waitForTimeout(1200)
    log('bag 2 tile tapped', await state(page))
    await shot(page, 'bag-2-tapped')
  }
  await ctx.close()
}
await browser.close()
