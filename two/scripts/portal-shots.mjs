/**
 * portal-shots.mjs: PORTALS (store/usePortals.ts, scene/PortalWindow.tsx,
 * scene/PortalMirrors.tsx, hud/PortalChip.tsx, hud/deploy/portalCards.tsx).
 *
 * Builds a pair of portals in this browser only (a frame placing a window
 * marked PORTAL, found as if discovered), with a few pillars by the far end,
 * and shoots at phone sizes and a desktop's: the workshop's PORTAL switch,
 * the deploy bar's PORTAL and PORTAL NAME cards (hud/DeployBar.tsx: after
 * TURN, SCALE, HEIGHT, STEP and ROOM when the deck opens with them), a portal
 * on approach (its name and the live view of the far end), and ENTER once you
 * step in. LOCAL, a fresh key, every socket answered here and every other
 * host blocked: nothing is signed for a relay or published.
 *
 * Usage: start the dev server (npx vite --port 5251), then
 *   node scripts/portal-shots.mjs [http://localhost:5251/] [out dir]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5251/'
const OUT = process.argv[3] ?? 'portal-shots'
mkdirSync(OUT, { recursive: true })
// The owner's phone, an iPhone 12-15, a small Android, the iPhone SE, and a laptop.
const SIZES = [
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '360x800', w: 360, h: 800, touch: true },
  { name: '375x667', w: 375, h: 667, touch: true },
  { name: '1280x800', w: 1280, h: 800, touch: false },
]
// The deck's order for a shard build (hud/DeployBar.tsx): the four, ROOM when
// it has one, then PORTAL and PORTAL NAME when the build opens as a portal.
const LEAD = ['turn', 'scale', 'height', 'step', 'room']

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES.filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.waitForTimeout(500)

  // The world: portal A, its pair B 40 gibsons on, pillars past B.
  const where = await page.evaluate(async (pk) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const sh = (await import('/src/store/useShards.ts')).useShards
    const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
    const ev = await import('/src/lib/events.ts')
    const head = cs.getState().position
    const plane = cs.getState().headPlane
    const base = { x: (head.x >> 12n) << 12n, y: (head.y >> 12n) << 12n, z: (head.z >> 12n) << 12n }
    const A = { x: base.x + 2048n, y: base.y + 2048n, z: base.z + 2048n }
    const B = { x: A.x, y: A.y, z: A.z - 40n }
    // Look along -Z, away from the black sun: B is ahead of A.
    cs.getState().rotate('left'); cs.getState().rotate('left')
    const hex = (p) => ev.positionHex(p, plane)
    const quad = (x0, y0, x1, y1, z, col, vs, fs) => { const i = vs.length; vs.push({ p: [x0, y0, z], c: col }, { p: [x1, y0, z], c: col }, { p: [x1, y1, z], c: col }, { p: [x0, y1, z], c: col }); fs.push([i, i + 1, i + 2], [i, i + 2, i + 3]) }
    // The window: a 6 x 6 square, marked PORTAL.
    const wv = [], wf = []
    quad(-3, 1, 3, 7, 0, [1, 1, 1], wv, wf)
    const win = { id: 'portal-window', name: 'Portal window', unit: 0, extent: 8, mode: 'solid', vertices: wv, faces: wf, up: false, spin: 0, extra: { portal: true }, author: pk }
    const winPayload = { v: 2, name: 'Portal window', unit: 0, mode: 'solid', vertices: wv.map((v) => v.p), colors: wv.map(() => 15), faces: wf, portal: true }
    // The frame: four bars round it, solid magenta, placing the window.
    const fv = [], ff = [], mag = [1, 0.2, 0.75]
    quad(-4, 0, -3, 8, 0, mag, fv, ff); quad(3, 0, 4, 8, 0, mag, fv, ff); quad(-3, 0, 3, 1, 0, mag, fv, ff); quad(-3, 7, 3, 8, 0, mag, fv, ff)
    const addr = `33331:${pk}:portal-window`
    const frame = { id: 'portal-frame', name: 'Portal frame', unit: 0, extent: 8, mode: 'solid', vertices: fv, faces: ff, up: false, spin: 0, refs: [['a', addr]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }], objects: { [addr]: winPayload }, author: pk }
    // Pillars past B, so its view has something to show.
    const pv = [], pf = []
    const cols = [[0.1, 1, 0.5], [1, 0.8, 0.1], [0.3, 0.6, 1], [1, 0.3, 0.2]]
    ;[[-6, -10], [6, -14], [-2, -22], [3, -30]].forEach(([x, z], k) => { quad(x - 1, 0, x + 1, 9, z, cols[k], pv, pf) })
    const pillars = { id: 'pillars', name: 'Pillars', unit: 0, extent: 32, mode: 'solid', vertices: pv, faces: pf, up: false, spin: 0, author: pk }
    const item = (id, at, shard, tags) => ({ eventId: id, type: 'shard', at, plane, height: 12, author: pk, shard, bagId: 'bag-' + id, lookupId: 'look-' + id, createdAt: 1, inner: { id, pubkey: pk, kind: 3330, created_at: 1, content: '', tags: [['C', hex(at)], ...tags, ['-']] } })
    sh.setState({ discovered: {
      a: item('a', A, frame, [['portal', hex(B), 'Upper deck']]),
      b: item('b', B, frame, [['portal', hex(A), 'Start']]),
      p: item('p', B, pillars, []),
    } })
    // The workshop's copies, for the PORTAL switch and the deploy bar's row.
    const { objects: _o, ...wsFrame } = frame
    void _o
    window.__portalWs = [win, { ...wsFrame, author: undefined }]
    ws.setState({ shards: [...window.__portalWs, ...ws.getState().shards] })
    return { A: [String(A.x), String(A.y), String(A.z)], plane, B: hex(B) }
  }, pk)
  console.log(size.name, 'portal A at', where.A.join(','))

  const land = async (dx, dy, dz, scale = 0) => {
    await page.evaluate(async ([dx, dy, dz, scale, A, PL]) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const p = { x: BigInt(A[0]) + BigInt(dx), y: BigInt(A[1]) + BigInt(dy), z: BigInt(A[2]) + BigInt(dz) }
      cs.setState({ position: p, cursor: { ...p }, anchor: { ...p }, scaleExp: scale, plane: PL, anchorPlane: PL, headPlane: PL })
    }, [dx, dy, dz, scale, where.A, where.plane])
    await page.waitForTimeout(3500)
    await page.getByRole('button', { name: 'LATER' }).click({ timeout: 800 }).catch(() => {})
    await page.waitForTimeout(400)
  }

  // On approach: 10 gibsons in front of A. The tutorial's toast can arrive late, after the first LATER.
  await land(-5, 2, 14, 0)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2500 }).catch(() => {})
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}/approach-${size.name}.png` })
  // The live view, closer.
  await land(-2, 3, 9, 0)
  await page.screenshot({ path: `${OUT}/mirror-${size.name}.png` })
  // Stepped in: ENTER.
  await land(-6, 3, 4, 0)
  await land(0, 3, 0, 0)
  await page.screenshot({ path: `${OUT}/enter-${size.name}.png` })
  const state = await page.evaluate(async () => {
    const m = await import('/src/store/usePortals.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const sh = (await import('/src/store/useShards.ts')).useShards.getState()
    const w = m.walkerNow()
    const items = sh.worldItems()
    const around = w ? await m.portalsAround(items, w.at, w.plane) : []
    const before = m.usePortals.getState().portals.length
    await m.indexPortals(true)
    const p = m.usePortals.getState()
    return { before, walker: !!w, atHead: cs.atHead(), viewing: cs.viewing(), spectate: !!cs.spectate, explore: cs.exploreIndex, transit: !!cs.transit, items: items.length, tagged: items.filter((i) => i.event?.tags?.some((t) => t[0] === 'portal')).length, around: around.length, boxes: around.map((x) => x.boxes.length), portals: p.portals.length, near: !!p.near, offer: p.offer?.to.label ?? null }
  })
  console.log(size.name, 'portals state', JSON.stringify(state))

  // Placing: the frame (which places the window) lined up in BUILD, on SELECT (the default).
  await page.keyboard.press('Escape')
  await land(0, 3, 14, 1)
  await page.evaluate(async () => {
    const b = (await import('/src/store/useBuilder.ts')).useBuilder
    const sh = (await import('/src/store/useShards.ts')).useShards
    // The workshop's own load can land after ours and drop the two shards: put them back first.
    const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
    const have = new Set(ws.getState().shards.map((x) => x.id))
    const missing = window.__portalWs.filter((x) => !have.has(x.id))
    if (missing.length) ws.setState({ shards: [...missing, ...ws.getState().shards] })
    b.getState().enter('build')
    sh.getState().startDeployShard('portal-frame')
  })
  await page.waitForTimeout(1500)
  // The cards are a deck with a pager of tiles (hud/deploy/DeployCards.tsx), one card in view.
  const tiles = async () => page.evaluate(() => [...document.querySelectorAll('.dcards__tile')].map((t) => t.getAttribute('data-card')))
  const order = await tiles()
  const lead = order.filter((id) => LEAD.includes(id))
  const at = order.indexOf('portal')
  const orderOk = at === lead.length && order[at + 1] === 'portalname' && lead.every((id, i) => order[i] === id)
  console.log(size.name, 'cards', order.join(' '), orderOk ? 'order ok' : 'ORDER NOT AS DeployBar.tsx')
  const flipTo = async (card) => {
    await page.locator(`.dcards__tile[data-card="${card}"]`).click({ timeout: 3000 }).catch((e) => console.log('no tile', card, e.message))
    // The deck scrolls to the card; on a desktop it is still on its way at 700 ms.
    await page.waitForTimeout(1500)
  }
  // The card in view: nothing on it covers its controls, and the bar's size (a card that changes it would move the buttons).
  const shoot = async (name) => {
    const bar = page.locator('.deploybar').first()
    const box = await bar.boundingBox().catch(() => null)
    const fit = await page.evaluate(() => {
      const card = document.querySelector('.dcard.is-current')
      if (!card) return 'no card'
      const r = (q) => card.querySelector(q)?.getBoundingClientRect()
      const cardBox = card.getBoundingClientRect()
      const c = r('.dcard__controls') ?? { top: cardBox.bottom, bottom: cardBox.bottom }
      const above = ['.dcard__head', '.dcard__value', '.dcard__foot', '.dcard__art'].map(r).filter(Boolean)
      return above.some((b) => b.bottom > c.top + 0.5) ? 'OVERLAP' : c.bottom > cardBox.bottom + 0.5 ? 'CLIPPED' : 'ok'
    })
    console.log(size.name, name, 'bar', box ? `${Math.round(box.width)} x ${Math.round(box.height)}` : 'none', 'card', fit)
    await page.screenshot({ path: `${OUT}/${name}-${size.name}.png` })
    if (box) await bar.screenshot({ path: `${OUT}/bar-${name}-${size.name}.png` })
  }
  await shoot('turn-card')
  await flipTo('portal')
  await shoot('select-ready')
  // HIDE holds the portal; the cursor goes off to the endpoint, the arrow following it.
  await page.locator('.deploybar__deploy').click({ timeout: 3000 }).catch((e) => console.log('no HIDE', e.message))
  await page.waitForTimeout(600)
  await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const c = cs.getState().cursor
    cs.setState({ cursor: { x: c.x + 10n, y: c.y + 4n, z: c.z - 22n } })
  })
  await page.waitForTimeout(1500)
  console.log(size.name, 'cards while selecting', (await tiles()).join(' '))
  await shoot('select-arrow')
  const sel = await page.evaluate(async () => { const d = (await import('/src/store/portalDraft.ts')).usePortalDraft.getState(); return { source: d.source, selecting: !!d.selecting } })
  console.log(size.name, 'select state', JSON.stringify(sel))
  // CANCEL: back to aiming. PASTE's field on the PORTAL card, then the PORTAL NAME card.
  await page.locator('.deploybar__cancel').click({ timeout: 3000 }).catch((e) => console.log('no CANCEL', e.message))
  await page.waitForTimeout(500)
  await flipTo('portal')
  await page.getByRole('button', { name: 'PASTE' }).click({ timeout: 3000 }).catch((e) => console.log('no PASTE', e.message))
  await page.getByRole('textbox', { name: 'Destination coordinate' }).fill(where.B).catch((e) => console.log('no paste field', e.message))
  await page.waitForTimeout(600)
  await shoot('paste')
  await page.getByRole('button', { name: 'Back to the choices' }).click({ timeout: 3000 }).catch((e) => console.log('no BACK', e.message))
  await page.waitForTimeout(500)
  await shoot('pasted')
  await flipTo('portalname')
  await page.getByRole('textbox', { name: 'Portal name' }).fill('Upper deck').catch((e) => console.log('no name field', e.message))
  await page.waitForTimeout(600)
  await shoot('name')
  await page.locator('.dcards').first().screenshot({ path: `${OUT}/deck-${size.name}.png` }).catch(() => {})
  await page.evaluate(async () => {
    const sh = (await import('/src/store/useShards.ts')).useShards
    const b = (await import('/src/store/useBuilder.ts')).useBuilder
    sh.getState().cancelDeploy?.()
    b.getState().exit()
  })
  await page.waitForTimeout(800)

  // The workshop's PORTAL switch on the window shard.
  await page.evaluate(async () => { (await import('/src/store/useWorkshop.ts')).useWorkshop.getState().openWorkshop() })
  await page.waitForTimeout(3000)
  // The shard on the bench becomes the window: a 6 x 6 square, then PORTAL ON.
  await page.evaluate(async () => {
    const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
    const wv = [[-3, 1], [3, 1], [3, 7], [-3, 7]].map(([x, y]) => ({ p: [x, y, 0], c: [1, 1, 1] }))
    const id = ws.getState().currentId
    ws.setState({ shards: ws.getState().shards.map((s) => (s.id === id ? { ...s, name: 'Portal window', mode: 'solid', vertices: wv, faces: [[0, 1, 2], [0, 2, 3]] } : s)) })
    ws.getState().setPortal(true)
  })
  await page.waitForTimeout(3000)
  await page.getByRole('button', { name: /^SHARD$/ }).first().click({ timeout: 3000 }).catch((e) => console.log('no SHARD area', e.message))
  await page.waitForTimeout(1000)
  await page.getByRole('group', { name: 'Portal' }).scrollIntoViewIfNeeded().catch((e) => console.log('no Portal row', e.message))
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${OUT}/create-workshop-${size.name}.png` })
  await ctx.close()
}
await browser.close()
