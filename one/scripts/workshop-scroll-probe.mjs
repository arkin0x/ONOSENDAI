/**
 * workshop-scroll-probe.mjs: a finger's vertical drag on every kind of
 * control in every workshop panel that scrolls, at a 390x844 touch phone,
 * in the real app (owner item #72, 2026-12-11: "in the workshop i cant touch
 * and scroll on most of the shard menu elements, leaving me stuck. every
 * element, even if disabled, should allow me to drag to scroll").
 *
 * LOCAL, a fresh key, every socket answered here and every other host
 * blocked: nothing is signed for a relay or published. A small shard is put
 * in the library and opened; each panel is opened by its own button. For
 * every kind of element in the panel's scrolling part (a button, a disabled
 * button, a slider, a chip, a swatch, a row, a field, a switch), one is
 * brought to the middle of the panel and a real finger (DevTools
 * Input.dispatchTouchEvent) drags 140px up from its centre. The probe reports
 * whether the panel scrolled, whether the drag pressed anything (a click, or
 * the shard changed), whether the bench's canvas heard a press, and the
 * touch-action the browser saw from the element up to the panel.
 *
 * Usage: start the dev server, then
 *   node scripts/workshop-scroll-probe.mjs [http://localhost:5386/] [out.json]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { writeFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'

const URL = process.argv[2] ?? 'http://localhost:5386/'
const OUT = process.argv[3] ?? null
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null
// A kit of 24 one-triangle models, for the import page's list.
const KIT = Buffer.from(zipSync(Object.fromEntries(Array.from({ length: 24 }, (_, k) => [`kit/piece-${k}.obj`, strToU8(`v 0 0 0\nv ${k + 1} 0 0\nv 0 ${k + 1} 0\nf 1 2 3\n`)])))).toString('base64')

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
// A drag that pressed DELETE would ask; the probe says so and answers no.
page.on('dialog', (d) => { console.log(`DIALOG (a drag pressed something): ${d.message()}`); void d.dismiss() })
page.on('console', (m) => { if (m.type() === 'error') console.log(`console: ${m.text().slice(0, 200)}`) })
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
await page.waitForTimeout(500)
const cdp = await ctx.newCDPSession(page)
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })

// A small shard with a motion (so MOTION has its scrubber), every tool in the dock, the guide done.
await page.evaluate(async () => {
  const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
  const beg = (await import('/src/workshop/beginner.ts')).useBeginner
  beg.getState().setTools('all')
  beg.setState({ done: true })
  const vs = []; const fs = []
  const quad = (x0, y0, x1, y1, z, col) => { const i = vs.length; vs.push({ p: [x0, y0, z], c: col }, { p: [x1, y0, z], c: col }, { p: [x1, y1, z], c: col }, { p: [x0, y1, z], c: col }); fs.push([i, i + 1, i + 2], [i, i + 2, i + 3]) }
  for (let k = 0; k < 3; k++) { quad(-2, k * 2, 2, k * 2 + 2, 2, [0.1, 0.9, 1]); quad(-2, k * 2, 2, k * 2 + 2, -2, [0.2, 1, 0.6]) }
  // Open first, so the library has read before the probe's shards go in beside what it holds.
  ws.getState().openWorkshop()
  for (let i = 0; i < 100 && !ws.getState().open; i++) await new Promise((r) => setTimeout(r, 200))
  // Each a copy of the shard the workshop made, so it has every field one has.
  const base = ws.getState().current()
  const many = Array.from({ length: 14 }, (_, k) => ({ ...base, id: `probe-${k}`, name: `Probe ${k}`, vertices: vs.map((v) => ({ ...v })), faces: fs.map((f) => [...f]) }))
  many[0].anim = [['turn', 'y', 1, 20, 0], ['slide', 'y', 15, 1, 4, 0]]
  ws.setState({ shards: [...many, ...ws.getState().shards] })
  ws.getState().select('probe-0')
})
await page.waitForTimeout(4000)
await page.evaluate(async () => { (await import('/src/store/useWorkshop.ts')).useWorkshop.getState().setTool('select') })
console.log('workshop', await page.evaluate(async () => { const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop.getState(); return { open: ws.open, current: ws.currentId, topbar: !!document.querySelector('.ws__topbar') } }))
await page.waitForTimeout(500)

/** A finger's tap on the centre of the first element the selector finds. */
const tapOn = async (sel, text) => {
  const box = await page.evaluate(([sel, text]) => {
    const el = [...document.querySelectorAll(sel)].find((e) => !text || (e.textContent ?? '').includes(text))
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, [sel, text ?? null])
  if (!box) throw new Error(`no ${sel}${text ? ` ${text}` : ''}`)
  await page.touchscreen.tap(box.x, box.y)
}

/** Every panel: how it opens, and the part of it that scrolls. */
const PANELS = [
  { name: 'MENU', open: () => tapOn('.ws__topbtn', 'MENU'), scroller: '.ws__sheet[aria-label] .ws__sheet-body' },
  { name: 'SHARD', open: () => tapOn('.ws__topbtn', 'SHARD'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'GRID', open: () => tapOn('.ws__topbtn', 'GRID'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'AVATAR', open: () => tapOn('.ws__topbtn', 'AVATAR'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'MOTION', open: () => tapOn('.ws__topbtn', 'MOTION'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'MORE', open: () => tapOn('[aria-label="More"]'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'GROUPS', open: () => tapOn('.ws__railbtn--groups'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'PALETTE', open: () => tapOn('[aria-label^="Color "]'), scroller: '.palettes.ws__sheet' },
  { name: 'STAMP', open: async () => { await page.evaluate(async () => { const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop; ws.getState().setTool('stamp'); ws.setState({ stampMode: 'object' }) }); await page.waitForTimeout(400); await tapOn('.ws__slot') }, scroller: '.stamplib__scroll', after: async () => { await page.evaluate(async () => { (await import('/src/store/useWorkshop.ts')).useWorkshop.getState().setTool('select') }) } },
  { name: 'VIEW MENU', open: () => tapOn('.ws__viewball'), scroller: '.ws__viewmenu' },
  {
    name: 'IMPORT',
    open: () => page.evaluate(async (b64) => {
      const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
      const { useShardImport } = await import('/src/store/useShardImport.ts')
      await useShardImport.getState().openZip(new File([u], 'kit.zip', { type: 'application/zip' }))
      for (let i = 0; i < 100 && useShardImport.getState().phase !== 'review'; i++) await new Promise((r) => setTimeout(r, 200))
    }, KIT),
    scroller: '.zipimport__list',
    after: () => page.evaluate(async () => { (await import('/src/store/useShardImport.ts')).useShardImport.getState().close() }),
  },
].filter((p) => !ONLY || ONLY.has(p.name))

/** What kind of control an element is, as the table reads. */
const KIND_JS = `(el) => {
  if (el.matches('[role=slider]')) return 'slider'
  if (el.matches('[role=switch], .ui-switch')) return 'switch'
  if (el.matches('input, textarea, select')) return 'field'
  if (el.matches('.palettes__sw')) return 'swatch'
  if (el.matches('.chip, .workshop__mini, .workshop__mode, .stamplib__form, .ws__groups-icon')) return el.disabled ? 'chip (disabled)' : 'chip'
  if (el.matches('button, [role=button]')) return el.disabled || el.getAttribute('aria-disabled') === 'true' ? 'button (disabled)' : 'button'
  if (el.matches('.workshop__label, .workshop__value, .ws__explain, .workshop__help, h3, p')) return 'text'
  if (el.matches('.workshop__row, li, .ws__railrow')) return 'row'
  return null
}`

const results = []
const show = (r) => {
  if (r.error) { console.log(`${r.panel}: ERROR ${r.error}`); return }
  console.log(`${r.panel.padEnd(9)} ${r.kind.padEnd(36)} ${r.scrolled ? 'SCROLLS ' : 'STUCK   '} moved=${String(r.moved).padStart(5)} pressed=${r.pressed ? 'YES' : 'no '} bench=${r.bench} hit=${r.hitInside ? 'y' : 'N'} "${r.label}" [${r.chain}]`)
}
for (const panel of PANELS) {
  // Esc puts away what is open; with nothing open it would close the workshop.
  for (let i = 0; i < 3 && await page.evaluate(() => !!document.querySelector('.ws__sheet, .ws__viewmenu, .zipimport')); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  console.log(`-- ${panel.name}`)
  try { await panel.open() } catch (e) { results.push({ panel: panel.name, error: `could not open: ${e.message.split('\n')[0]}` }); show(results.at(-1)); continue }
  await page.waitForTimeout(700)
  const ok = await page.evaluate((sel) => !!document.querySelector(sel), panel.scroller)
  if (!ok) { results.push({ panel: panel.name, error: `no ${panel.scroller}` }); show(results.at(-1)); await panel.after?.(); continue }
  // Room to scroll: a spacer at the foot of a panel that fits (the probe's alone, never React's).
  const room = await page.evaluate((sel) => {
    const s = document.querySelector(sel)
    if (s.scrollHeight - s.clientHeight < 300) { const pad = document.createElement('div'); pad.dataset.probePad = '1'; pad.style.cssText = 'height:900px;flex:none'; s.appendChild(pad) }
    return { h: s.clientHeight, sh: s.scrollHeight }
  }, panel.scroller)
  // One element of each kind, the first in the panel that a finger can land on.
  const picks = await page.evaluate(([sel, kindSrc]) => {
    const kind = eval(kindSrc)
    const s = document.querySelector(sel)
    const seen = new Map()
    let n = 0
    for (const el of s.querySelectorAll('*')) {
      if (el.dataset.probePad) continue
      const base = kind(el)
      // One of each kind of control, and of each look it comes in (its first class).
      const k = base && `${base} ${String(el.className).split(' ')[0] || el.tagName.toLowerCase()}`
      if (!k || seen.has(k)) continue
      const r = el.getBoundingClientRect()
      if (r.width < 8 || r.height < 8) continue
      el.dataset.probeId = String(++n)
      seen.set(k, el.dataset.probeId)
    }
    return [...seen.entries()].map(([k, id]) => ({ kind: k, id }))
  }, [panel.scroller, KIND_JS])
  for (const pick of picks) {
    const at = await page.evaluate(([sel, id]) => {
      const s = document.querySelector(sel)
      const el = s.querySelector(`[data-probe-id="${id}"]`)
      // In the middle of the panel, with room to scroll either way.
      const sr = s.getBoundingClientRect()
      const r0 = el.getBoundingClientRect()
      s.scrollTop += r0.top + r0.height / 2 - (sr.top + sr.height / 2)
      const r = el.getBoundingClientRect()
      const x = r.left + Math.min(r.width / 2, 40), y = r.top + r.height / 2
      const hit = document.elementFromPoint(x, y)
      // The touch-action the browser intersects, from the element up to the panel.
      const chain = []
      for (let n = hit; n && n !== s.parentElement; n = n.parentElement) { const t = getComputedStyle(n).touchAction; if (t !== 'auto') chain.push(`${n.tagName.toLowerCase()}.${(n.getAttribute("class") ?? "").split(" ")[0]}: ${t}`) }
      const max = s.scrollHeight - s.clientHeight
      return { x, y, top: s.scrollTop, max, hitInside: !!hit && (hit === el || el.contains(hit)), chain, label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30) }
    }, [panel.scroller, pick.id])
    await page.evaluate(async () => {
      window.__probe = { clicks: 0, canvas: 0 }
      document.addEventListener('click', () => { window.__probe.clicks++ }, { capture: true, once: false })
      for (const c of document.querySelectorAll('.workshop__bench canvas')) c.addEventListener('pointerdown', () => { window.__probe.canvas++ }, { capture: true })
      const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop.getState()
      window.__probe.shard = ws.current()
      window.__probe.past = ws.past.length
    })
    // Up from the element if there is room below, down otherwise.
    const dir = at.top < at.max - 150 ? -1 : 1
    await touch('touchStart', at.x, at.y)
    for (let i = 1; i <= 10; i++) { await touch('touchMove', at.x, at.y + dir * 14 * i); await page.waitForTimeout(16) }
    await touch('touchEnd', at.x, at.y + dir * 140)
    await page.waitForTimeout(450)
    const after = await page.evaluate(async ([sel]) => {
      const s = document.querySelector(sel)
      const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop.getState()
      return { top: s ? s.scrollTop : null, clicks: window.__probe.clicks, canvas: window.__probe.canvas, changed: ws.current() !== window.__probe.shard || ws.past.length !== window.__probe.past, open: !!s }
    }, [panel.scroller])
    const moved = after.top === null ? null : Math.round(after.top - at.top)
    const r = { panel: panel.name, kind: pick.kind, label: at.label, hitInside: at.hitInside, scrolled: moved !== null && Math.abs(moved) >= 20, moved, pressed: after.clicks > 0 || after.changed, bench: after.canvas, chain: at.chain.join(' | ') }
    results.push(r)
    show(r)
    if (!after.open) { try { await panel.open(); await page.waitForTimeout(600) } catch { break } }
  }
  await panel.after?.()
}

if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 2))
await browser.close()
