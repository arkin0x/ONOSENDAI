/**
 * marker-survey-scale-shots.mjs - the Region Marker's size survey, each size picked on the place card (owner,
 * 2027-01-01: "at every marker, the glowing grid is larger than the outlined cube"): the glowing grid is the chosen
 * region itself, the very box its outline is drawn from; WALK's nest walls (scene/Rooms.tsx) stand down under it. And
 * the facts under the size row say who reads the name (PUBLIC amber with a globe, SEALED with a lock), the card
 * keeping its height as sizes are tried.
 *
 *   node scripts/marker-survey-scale-shots.mjs <app address> <out folder>
 *   Env: SIZES=412x915,1440x900 (the default)
 *
 * Measured in the scene at each size, in gibsons: the outline's side and the wall's, and their low corners. Nothing
 * reaches a relay: every other host is refused and every socket answered here; LOCAL is on. A throwaway key. On a dev
 * server (window.__scene).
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

  const first = await begin(3, 0)
  note(first === 'open' && (await page.locator('.markerplace').count()) === 1, `${size.name}: the card ${first}`)
  await settle()
  const heights = []
  const NAMES = { 5: 'CHUNK', 8: 'QUARTER', 12: 'GRID', 16: 'STRATA', 20: 'LATTICE', 24: 'NEXUS', 30: 'SECTOR' }
  for (const t of [5, 8, 12, 16, 20, 24, 30]) {
    await pick(t)
    await page.waitForTimeout(1200)
    const m = await page.evaluate(async (t) => {
      const sc = window.__scene
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const sv = window.__markerSurvey.state()
      const e = cs.scaleExp
      const axes = cs.axes()
      const origin = (await import('/src/store/useCyberspace.ts')).alignedOrigin(cs.anchor, e)
      const slots = [axes.right, axes.up, axes.out]
      const measure = (o) => {
        if (!o) return null
        o.updateWorldMatrix(true, false)
        const out = {}
        slots.forEach((a, i) => {
          const c = o.position.getComponent(i) * a.dir, s = o.scale.getComponent(i)
          out[a.axis] = { side: String(BigInt(Math.round(s * 2 ** e))), low: String(origin[a.axis] + BigInt(Math.round((c - s / 2 + 0.5) * 2 ** e))) }
        })
        return out
      }
      const group = sc.getObjectByName(`marker-survey-h${t}`)
      const lines = group?.children.find((c) => c.isLineSegments) ?? null
      const wall = sc.getObjectByName(`marker-survey-wall-h${t}`)
      const rooms = sc.getObjectByName('rooms')
      const roomWalls = rooms ? rooms.children.filter((c) => c.isMesh && c.visible).length : -1
      const otherWalls = [5, 8, 12, 16, 20, 24, 30].filter((h) => h !== t && sc.getObjectByName(`marker-survey-wall-h${h}`)?.visible).length
      const want = {}
      for (const k of ['x', 'y', 'z']) want[k] = { side: String(1n << BigInt(t)), low: String((sv.at[k] >> BigInt(t)) << BigInt(t)) }
      const card = document.querySelector('.markerplace')?.getBoundingClientRect()
      const reach = document.querySelector('.markertiers__reach')
      return {
        tier: sv.tier, scale: e, outline: measure(lines), wall: measure(wall), wallOn: !!wall?.visible, want, roomWalls, otherWalls,
        reach: reach?.textContent ?? null, reachIcon: reach?.querySelector('svg')?.getAttribute('class') ?? null,
        reachColor: reach ? getComputedStyle(reach).color : null, reachOver: reach ? reach.scrollWidth > reach.clientWidth + 1 || reach.getBoundingClientRect().right > (card?.right ?? 1e9) : null,
        cardH: card ? Math.round(card.height) : null,
      }
    }, t)
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    note(m.tier === t, `${size.name}: h${t} surveyed (scale 2^${m.scale})`)
    note(m.wallOn && same(m.wall, m.want), `${size.name}: h${t} the grid is the region: ${JSON.stringify(m.wall?.x)} (want side ${m.want.x.side})`)
    note(same(m.outline, m.want), `${size.name}: h${t} the outline is the region: ${JSON.stringify(m.outline?.x)}`)
    note(m.roomWalls === 0 && m.otherWalls === 0, `${size.name}: h${t} no other grid glows (nest walls ${m.roomWalls}, other tiers ${m.otherWalls})`)
    const pub = t >= 20
    note(m.reach === (pub ? 'PUBLIC · ANYONE, FROM ANYWHERE IN CYBERSPACE' : 'SEALED · ONLY PEOPLE WHO HAVE BEEN INSIDE THE REGION') && /lucide-(globe|lock)/.test(m.reachIcon ?? '') && (pub ? /globe/ : /lock/).test(m.reachIcon ?? ''), `${size.name}: h${t} ${NAMES[t]} reads "${m.reach}" (${m.reachIcon}, ${m.reachColor})`)
    note(m.reachOver === false, `${size.name}: h${t} the line fits the card`)
    heights.push(m.cardH)
    await shot(`h${String(t).padStart(2, '0')}-${NAMES[t].toLowerCase()}`)
  }
  note(new Set(heights).size === 1, `${size.name}: the card keeps its height across sizes: ${heights.join(',')}`)
  if (errors.length) note(false, `${size.name}: page errors: ${errors.join(' | ')}`)
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/checks.txt`, lines.join('\n') + '\n')
console.log(failed ? `${failed} checks FAILED` : 'all ok')
process.exit(failed ? 1 : 0)
