/**
 * marker-tier-shots.mjs - the Region Marker's sizes on screen (regions/HANDOFF-TIER-PICKER-2026-12-31.md; ?marker=3, a
 * preview or localhost only): the picker on the place card, a Marker of each sealed size placed side by side, a
 * Lattice named through its proof of work (the chip's progress, the sheet's bar), the sheet's address smallest to
 * largest, and a relay that refuses the Lattice's record: the Marker still standing and the plain words in the sheet.
 *
 *   node scripts/marker-tier-shots.mjs <app address> <out folder>
 *   Env: SIZES=412x915,1440x900 (the default)   REAL_PROOF=1440x900 (the sizes whose Lattice proof is the real one;
 *   the others fake it, so a phone's frames do not wait minutes)
 *
 * Each step checks what it shows, and the run fails if one does not. Nothing reaches a relay: every other host is
 * refused and every socket is answered here; the record's send is answered in the page (refused on purpose), and
 * LOCAL is on, so nothing is published. A throwaway key.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?marker=3'
const OUT = process.argv[3] ?? '/tmp/marker-tier-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = (process.env.SIZES ? process.env.SIZES.split(',') : ['412x915', '1440x900'])
  .map((n) => { const [w, h] = n.split('x').map(Number); return { name: n, w, h, touch: !(w >= 1200 && h >= 700) } })
const REAL = new Set((process.env.REAL_PROOF ?? '1440x900').split(',').filter(Boolean))
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const lines = []
let failed = 0
const note = (ok, line) => { if (!ok) failed++; const l = `${ok ? 'ok  ' : 'FAIL'} ${line}`; console.log(l); lines.push(l) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const errors = []
  page.on('pageerror', (e) => { errors.push(e.message); console.log(`${size.name} page error: ${e.message}`) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (name) => {
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() }).catch(() => {})
    await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, timeout: 180_000 })
    await page.evaluate(() => { for (const a of document.getAnimations()) a.play() }).catch(() => {})
  }
  await page.goto(URL)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    return t.useTerrain.getState().active
  })
  if (!entered) { note(false, `${size.name}: TERRAIN did not open`); await ctx.close(); continue }
  await page.waitForTimeout(4000)

  // The Marker slot in hand; the bag's tiles, one per size (the grant gives 3 of each).
  const slot = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const inv = t.useTerrain.getState().inventory
    const at = inv.hotbar.indexOf(db.MARKER_ID)
    if (at >= 0) t.useTerrain.getState().selectSlot(at)
    return { at, sizes: db.MARKER_ITEM_TIERS.map((s) => db.markersOfTier(inv, s)) }
  })
  note(slot.at >= 0 && slot.sizes.every((n) => n === 3), `${size.name}: the slot ${slot.at}, held by size ${slot.sizes}`)
  await page.waitForTimeout(3000)
  await shot('01-held')

  /** PLACE `ahead` cells in front and `side` to the right, on the floor: the card opens (store/useMarkers.ts beginMarkerPlacing). */
  const begin = (ahead, side) => page.evaluate(async ([ahead, side]) => {
    const t = await import('/src/store/useTerrain.ts')
    const m = await import('/src/store/useMarkers.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const s = t.terrainSession
    const w = t.offsetOf(s, t.headNow())
    const f = walkLookDirection().forward
    const len = Math.hypot(f.x, f.z) || 1
    const fx = len > 0.05 ? f.x / len : 1, fz = len > 0.05 ? f.z / len : 0
    const x = Math.round(w[0] + fx * ahead - fz * side), y = w[1] - 1, z = Math.round(w[2] + fz * ahead + fx * side)
    const o = s.world.origin
    return m.beginMarkerPlacing({ x: o.x + BigInt(x), y: o.y + BigInt(y), z: o.z + BigInt(z) }, s.plane, t.headNow(), t.useTerrain.getState().inventory) ?? 'open'
  }, [ahead, side])
  const settle = () => page.waitForFunction(() => !window.__markerSurvey || window.__markerSurvey.state().settled, null, { timeout: 12_000 }).catch(() => {})
  const pick = async (tier) => {
    await page.locator('.markertier').nth([5, 8, 12, 16, 20, 24, 30].indexOf(tier)).click().catch(() => {})
    await page.waitForTimeout(300)
    await settle()
    await page.waitForTimeout(500)
  }
  const placeWith = async (title) => {
    await page.locator('.markerform__title').fill(title).catch(() => {})
    await page.waitForTimeout(200)
    // PLACE waits on the room being read at that size (the card's own gate); a click on a greyed button is lost.
    const ready = await page.waitForFunction(() => { const b = document.querySelector('.markerform__go'); return !!b && !b.disabled }, null, { timeout: 15_000 }).then(() => true, () => false)
    if (!ready) note(false, `${size.name}: PLACE stayed grey for "${title}": ${await page.evaluate(() => document.querySelector('.markertiers__facts')?.textContent ?? 'no card')}`)
    await page.locator('.markerform__go').click({ timeout: 5_000 }).catch(() => {})
  }
  const waitHere = (tier, title, ms = 20_000) => page.evaluate(async ([tier, title, ms]) => {
    const m = await import('/src/store/useMarkers.ts')
    for (let i = 0; i < ms / 100 && m.useMarkers.getState().here[tier]?.title !== title; i++) await new Promise((r) => setTimeout(r, 100))
    const s = m.useMarkers.getState()
    return { title: s.here[tier]?.title ?? null, drawn: s.drawn.length, card: !!document.querySelector('.markerplace') }
  }, [tier, title, ms])
  const homeCam = () => page.waitForFunction(() => !window.__markerSurvey || !window.__markerSurvey.state().active, null, { timeout: 12_000 }).catch(() => {})

  // 1. The picker: Grid first; then each size, the camera out to it, its facts under the row.
  const first = await begin(3, 0)
  note(first === 'open' && (await page.locator('.markerplace').count()) === 1, `${size.name}: the card ${first}`)
  await settle()
  const grid = await page.evaluate(() => document.querySelector('.markertier.is-on .markertier__name')?.textContent)
  note(grid === 'GRID', `${size.name}: the card opens on ${grid}`)
  await shot('02-picker-grid')
  for (const t of [5, 16, 20, 30]) {
    await pick(t)
    const on = await page.evaluate(() => ({ name: document.querySelector('.markertier.is-on .markertier__name')?.textContent, facts: document.querySelector('.markertiers__facts')?.textContent, go: !document.querySelector('.markerform__go')?.disabled }))
    note(!!on.name && !!on.facts, `${size.name}: picked ${on.name}: ${on.facts}`)
    await shot(`03-picker-${t}`)
  }
  const sector = await page.evaluate(() => document.querySelector('.markertiers__facts')?.textContent ?? '')
  note(/DESKTOP ONLY/.test(sector), `${size.name}: a Sector says desktop only: ${sector}`)
  await page.locator('.markerplace .modalclose, .markerplace [title="Close (Esc)"]').first().click().catch(() => {})
  await homeCam()

  // 2. A Marker of each sealed size, side by side, each its own model.
  const sealed = [[5, 'Nook', -3], [8, 'Quiet Quarter', -1], [12, 'Quiet Stacks', 1], [16, 'Deep Strata', 3]]
  for (const [tier, title, side] of sealed) {
    const b = await begin(4, side)
    if (b !== 'open') { note(false, `${size.name}: the card for ${tier}: ${b}`); continue }
    await settle()
    await pick(tier)
    await placeWith(title)
    await homeCam()
    const h = await waitHere(tier, title)
    note(h.title === title && !h.card, `${size.name}: h${tier} placed ${JSON.stringify(h)}`)
  }
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 18) })
  await page.waitForTimeout(3500)
  const drawn = await page.evaluate(async () => (await import('/src/store/useMarkers.ts')).useMarkers.getState().drawn.map((d) => d.tier))
  note([5, 8, 12, 16].every((t) => drawn.includes(t)), `${size.name}: drawn ${JSON.stringify(drawn)}`)
  const chip = await page.evaluate(() => document.querySelector('.statchip--marker')?.textContent ?? null)
  note(chip === 'NOOK', `${size.name}: the chip names the smallest: ${JSON.stringify(chip)}`)
  await shot('04-sealed-placed')

  // 3. A Lattice: its proof's progress in the chip and the sheet; the relay refusing its record's kind.
  const real = REAL.has(size.name)
  await page.evaluate(async (real) => {
    const m = await import('/src/store/useMarkers.ts')
    const off = await import('/src/lib/marker/nameProofOffThread.ts')
    m.setMarkerDeps({
      publish: async () => ({ ok: false, reason: 'blocked: kind 33346 is not accepted here', refused: true }),
      ...(real ? {} : {
        proveName: async (claim, o) => {
          // A stand-in for a phone's frames, as long as it takes to see the bar move; the real one runs at 1440x900.
          for (const f of [0.08, 0.21, 0.42]) { o.onProgress?.(f); await new Promise((r) => setTimeout(r, 1500)) }
          await new Promise((r) => setTimeout(r, 4000))
          o.onProgress?.(1)
          void off
          return { proof: '0'.repeat(64), mn: '0', mp: '' }
        },
      }),
    })
  }, real)
  const lb = await begin(4, 5)
  note(lb === 'open', `${size.name}: the card for the Lattice: ${lb}`)
  await settle()
  await pick(20)
  await placeWith('Neon Lattice')
  await homeCam()
  const started = Date.now()
  const halfway = await page.evaluate(async () => {
    const m = await import('/src/store/useMarkers.ts')
    for (let i = 0; i < 600 && !((m.useMarkers.getState().proof?.fraction ?? 0) > 0.15); i++) await new Promise((r) => setTimeout(r, 100))
    return m.useMarkers.getState().proof
  })
  note(!!halfway && halfway.state === 'proving', `${size.name}: proving ${JSON.stringify(halfway && { state: halfway.state, fraction: halfway.fraction })}`)
  await shot('05-lattice-proving-chip')
  await page.locator('.statchip--proving').click().catch(() => {})
  await page.waitForTimeout(600)
  await shot('06-lattice-proving-sheet')
  await page.keyboard.press('Escape')
  const done = await waitHere(20, 'Neon Lattice', real ? 20 * 60_000 : 60_000)
  note(done.title === 'Neon Lattice', `${size.name}: the Lattice named in ${Math.round((Date.now() - started) / 1000)} s (${real ? 'real proof' : 'stand-in'}) ${JSON.stringify(done)}`)
  const row = await page.evaluate(async () => {
    const own = await import('/src/store/markerOwn.ts')
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const rows = Object.values(own.ownMarkers(useCyberspace.getState().identity.pubkey))
    const r = rows.find((x) => x.record)
    return r ? { sent: r.recordSent, words: r.recordRefused ?? null, standing: !r.entry.tags.some((t) => t[0] === 'status') } : null
  })
  note(!!row && row.sent === false && row.standing && row.words === 'Saved on this device. The relay does not take Lattice names yet.', `${size.name}: refused, kept: ${JSON.stringify(row)}`)
  await page.waitForTimeout(1500)
  await shot('07-lattice-placed')

  // 4. The sheet: the whole address, smallest to largest; the Lattice's row with the refusal said plainly.
  await page.locator('.statchip--marker').first().click().catch(() => {})
  await page.waitForTimeout(700)
  const address = await page.evaluate(() => [...document.querySelectorAll('.markeraddress__tier')].map((e) => e.textContent))
  note(JSON.stringify(address) === JSON.stringify(['CHUNK', 'QUARTER', 'GRID', 'STRATA', 'LATTICE']), `${size.name}: the address ${JSON.stringify(address)}`)
  await shot('08-sheet-address')
  await page.locator('.markeraddress__row').filter({ hasText: 'LATTICE' }).click().catch(() => {})
  await page.waitForTimeout(500)
  const unsent = await page.evaluate(() => document.querySelector('.markersheet__unsent')?.textContent ?? null)
  note(unsent === 'Saved on this device. The relay does not take Lattice names yet.', `${size.name}: the sheet says ${JSON.stringify(unsent)}`)
  await shot('09-sheet-lattice-refused')
  await page.keyboard.press('Escape')

  if (errors.length) note(false, `${size.name}: page errors: ${[...new Set(errors)].join('; ')}`)
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/checks.txt`, lines.join('\n') + '\n')
console.log(failed ? `${failed} checks FAILED` : 'all checks ok')
process.exit(failed ? 1 : 0)
