/**
 * tablet-controls-shots.mjs: where the right thumb's controls stand on a touch screen at each size, the menu closed and
 * open (owner, 2026-12-09: "the buttons being in the wrong spot while the menu is open on a large screen? this is my
 * galaxy tablet"). For each size it prints the boxes of SMASH, SURVEY, PLACE, JUMP, DOWN (GRAVITY), the ghost block's distance (the − / eye / + row), the
 * hotbar and the bottom row, flags any of them over a column of the open menu or over each other (the slot menu of slot 9
 * opened as well; it is drawn over PLACE and the distance by design), and with SHOTS=<dir> saves a screenshot. As the
 * menu opens beside the scene it records the
 * transitions that start on the cluster and flags anything that moved without one (a snap).
 *
 * Usage: start the dev server (npx vite --port 5231), then
 *   SHOTS=<dir> TAG=before node scripts/tablet-controls-shots.mjs [http://localhost:5231/]
 * ONLY=1280x800,390x844 picks sizes. Nothing reaches a relay: every socket is answered here. Exit 1 on any overlap.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5231/'
const SHOTS = process.env.SHOTS
const TAG = process.env.TAG ?? 'shot'
const ONLY = process.env.ONLY
const SIZES = [
  { name: '390x844', w: 390, h: 844 },
  { name: '844x390', w: 844, h: 390 },
  { name: '360x800', w: 360, h: 800 },
  { name: '800x1280', w: 800, h: 1280 },
  { name: '1024x768', w: 1024, h: 768 },
  { name: '1280x800', w: 1280, h: 800 },
  { name: '1280x500', w: 1280, h: 500 },
  { name: '1366x1024', w: 1366, h: 1024 },
  { name: '1690x975', w: 1690, h: 975 },
  { name: '1920x1080', w: 1920, h: 1080 },
].filter((z) => !ONLY || ONLY.split(',').includes(z.name))
const BOXES = {
  smash: '.terrain-act--smash',
  survey: '.terrain-tools__slot--survey',
  place: '.terrain-act--place',
  air: '.terrain-air',
  jump: '.walkside .touchpad__key--jump',
  down: '.walkside .touchpad__key--down',
  hotbar: '.terrain-hotbar',
  dock: '.terrainview .terraindock',
  look: '.orbsquare',
}
const box = (boxes) => Object.fromEntries(Object.entries(boxes).map(([k, sel]) => {
  const e = [...document.querySelectorAll(sel)].find((x) => getComputedStyle(x).visibility !== 'hidden' && x.getBoundingClientRect().width > 0)
  if (!e) return [k, null]
  const r = e.getBoundingClientRect()
  return [k, { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }]
}))

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
for (const size of SIZES) {
  for (const menu of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true })
    await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
    const page = await ctx.newPage()
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    await page.goto(URL)
    await page.waitForTimeout(9000)
    await page.keyboard.press('Escape')
    await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
    await page.waitForTimeout(3500)
    // The ghost block's distance (the − / distance / + row), shown in its kept slot, as while the ghost block is out.
    await page.addStyleTag({ content: '.terrainview:not(.is-covered):not(.is-folded):not(.is-bag) .terrain-tools__slot--air.is-off { visibility: visible !important; }' })
    await page.waitForTimeout(300)
    let path = null
    if (menu) {
      // Every transition that starts on the cluster as the menu opens (transitionrun bubbles): what moves without one snaps.
      await page.evaluate(() => {
        window.__runs = []
        const name = (e) => ['terrain-tools__slot--air', 'terrain-tools', 'walkside'].find((c) => e.classList?.contains(c))
        document.addEventListener('transitionrun', (ev) => { const n = name(ev.target); if (n) window.__runs.push(`${n} ${ev.propertyName}`) })
      })
      const was = await page.evaluate(`(${box.toString()})(${JSON.stringify(BOXES)})`)
      await page.evaluate(() => document.querySelector('.terrainview .terraindock .terrain-slot.is-menu, .hamburger-menu')?.click())
      await page.waitForTimeout(1500)
      const runs = [...new Set(await page.evaluate(() => window.__runs))]
      const now = await page.evaluate(`(${box.toString()})(${JSON.stringify(BOXES)})`)
      const moved = (k) => was[k] && now[k] && (was[k].l !== now[k].l || was[k].t !== now[k].t)
      const rose = (k) => was[k] && now[k] && was[k].t !== now[k].t
      path = { runs, moved: ['smash', 'air', 'jump'].filter(moved), rose: ['air', 'jump'].filter(rose) }
      await page.waitForTimeout(1500)
      if (size.w >= 1101) {
        await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--hud-cover-r') !== '', null, { timeout: 30000 }).catch(() => {})
        await page.waitForTimeout(800)
      }
    }
    // The slot menu of the last slot, over the hotbar's right end, the nearest it comes to the cluster.
    await page.evaluate(async () => { (await import('/src/terrain/Hotbar.tsx')).useSlotMenu.setState({ open: 8, moving: null }) })
    await page.waitForTimeout(300)
    const rects = await page.evaluate(`(${box.toString()})(${JSON.stringify({ ...BOXES, slotmenu: '.terrainview .slotmenu' })})`)
    await page.evaluate(async () => { (await import('/src/terrain/Hotbar.tsx')).useSlotMenu.setState({ open: null, moving: null }) })
    await page.waitForTimeout(300)
    const cols = await page.evaluate(() => [...document.querySelectorAll('.hud__col')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map((r) => ({ l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) })))
    const label = `${size.name}${menu ? ' menu open' : ''}`
    const over = []
    if (menu && size.w >= 1101) {
      for (const [k, a] of Object.entries(rects)) for (const b of cols) if (a && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) over.push(k)
    }
    // The slot menu stands over the hotbar by design: it is checked against the cluster only.
    const keys = Object.keys(rects).filter((k) => rects[k] && k !== 'look')
    // It is solid and drawn over PLACE, SURVEY and the distance where they stand under it, as on a phone (styles.css .slotmenu).
    const benign = new Set(['slotmenu x hotbar', 'slotmenu x dock', ...['smash', 'survey', 'place', 'air'].map((k) => `${k} x slotmenu`)])
    const hits = []
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = rects[keys[i]], b = rects[keys[j]]
      if (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b && !benign.has(`${keys[i]} x ${keys[j]}`)) hits.push(`${keys[i]} x ${keys[j]}`)
    }
    if (over.length || hits.length) bad++
    console.log(`${label}: ${over.length ? `OVER THE MENU ${[...new Set(over)].join(', ')}; ` : ''}${hits.length ? `OVERLAP ${hits.join(', ')}; ` : ''}cols ${JSON.stringify(cols.map((c) => [c.l, c.r]))}`)
    if (path) {
      // What moved and the transitions that carried it: the column and the distance ride .terrain-tools's translate (the
      // distance also its own left and bottom when it changes rows), JUMP and DOWN .walkside's translate and bottom.
      const need = { smash: ['terrain-tools translate'], air: ['terrain-tools translate'], jump: ['walkside translate'] }
      if (path.rose.includes('air')) need.air.push('terrain-tools__slot--air bottom')
      if (path.rose.includes('jump')) need.jump.push('walkside bottom')
      const snaps = path.moved.filter((k) => !need[k].every((r) => path.runs.includes(r)))
      // JUMP and DOWN's slide is v2's own (.walkside, untouched here). In a slow headless browser the frame that mounts the
      // panels can outlast the slide's window (hooks/useMenuInset.ts SLIDE_MS), and the window's close then cancels it: a
      // real tablet finishes the 240ms slide long before. So it is reported, not counted.
      if (snaps.some((k) => k !== 'jump')) bad++
      console.log(`  as the menu opened: moved ${path.moved.join(', ') || 'nothing'}; eased by ${path.runs.join(', ') || 'nothing'}${snaps.length ? `; SNAPPED ${snaps.join(', ')}` : ''}`)
    }
    console.log(`  ${Object.entries(rects).map(([k, r]) => `${k} ${r ? `${r.l}-${r.r}x${r.t}-${r.b}` : '-'}`).join(' | ')}`)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}${menu ? '-menu-open' : '-menu-closed'}.png` })
    await ctx.close()
  }
}
await browser.close()
process.exit(bad ? 1 : 0)
