/**
 * build-keys-probe.mjs: BUILD's deploy-bar keys in a real browser (owner,
 * 2026-12-03). LOCAL, a fresh key, every socket answered here and every other
 * host blocked: nothing is signed for a relay or published, and the bar's
 * main button is a stand-in that only counts.
 *
 * Checks: a Shift+S flip lights the next card once (no blink back), Shift+D
 * puts the focus ring on the card's first option (shown by :focus-visible),
 * Space presses it without placing, Shift+W flips back and drops the ring,
 * Z turns a quarter about Y, Shift with W A S D leaves the view alone,
 * Ctrl+Enter presses the main button, and none of the keys act in a field.
 *
 * Usage: start the dev server, then
 *   node scripts/build-keys-probe.mjs [http://localhost:5288/] [out dir]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5288/'
const OUT = process.argv[3] ?? 'build-keys-probe'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
await page.waitForTimeout(500)

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`) }

// A small tower, lined up in BUILD; the main button's deploy is a counter.
await page.evaluate(async () => {
  const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
  const quad = (x0, y0, x1, y1, z, col, vs, fs) => { const i = vs.length; vs.push({ p: [x0, y0, z], c: col }, { p: [x1, y0, z], c: col }, { p: [x1, y1, z], c: col }, { p: [x0, y1, z], c: col }); fs.push([i, i + 1, i + 2], [i, i + 2, i + 3]) }
  const tv = [], tf = []
  for (let k = 0; k < 4; k++) { quad(-2, k * 2, 2, k * 2 + 2, 2, [0.1, 0.9, 1], tv, tf); quad(-2, k * 2, 2, k * 2 + 2, -2, [0.2, 1, 0.6], tv, tf) }
  window.__tower = { id: 'tower', name: 'Signal tower', unit: 0, extent: 16, mode: 'solid', vertices: tv, faces: tf, up: false, spin: 0 }
  ws.setState({ shards: [window.__tower, ...ws.getState().shards] })
  const b = (await import('/src/store/useBuilder.ts')).useBuilder
  if (!b.getState().active) b.getState().enter('build')
  const sh = (await import('/src/store/useShards.ts')).useShards
  sh.getState().startDeployShard('tower')
  window.__deploys = 0
  sh.setState({ deploy: async () => { window.__deploys++ } })
})
await page.waitForTimeout(2500)
// Focus on the page, not a control.
await page.mouse.click(640, 200)
await page.waitForTimeout(300)
await page.evaluate(() => { document.activeElement?.blur?.() })

const lit = () => page.evaluate(() => document.querySelector('.dcards__tile.is-on')?.dataset.card ?? null)
const state = () => page.evaluate(async () => {
  const sh = (await import('/src/store/useShards.ts')).useShards.getState()
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const a = document.activeElement
  return { turn: [...sh.deployTurn], unit: sh.deployUnit, pending: !!sh.pending, axes: JSON.stringify(cs.screenAxes ?? cs.axes()), active: a && a !== document.body ? `${a.tagName}.${a.className}|${a.getAttribute('aria-label') ?? a.textContent}` : null, ring: !!a?.matches?.(':focus-visible'), cardI: a?.closest?.('[data-card-i]')?.getAttribute('data-card-i') ?? null, current: document.querySelector('.dcard.is-current')?.getAttribute('data-card-i') ?? null, deploys: window.__deploys }
})

// 1. Shift+S: the lit tile changes once, never back.
const first = await lit()
await page.evaluate(() => {
  window.__lit = []
  const pager = document.querySelector('.dcards__pager')
  const note = () => { const id = document.querySelector('.dcards__tile.is-on')?.dataset.card ?? null; if (window.__lit[window.__lit.length - 1] !== id) window.__lit.push(id) }
  note()
  window.__obs = new MutationObserver(note)
  window.__obs.observe(pager, { subtree: true, attributes: true, attributeFilter: ['class'] })
})
await page.keyboard.press('Shift+KeyS')
await page.waitForTimeout(1500)
const seq = await page.evaluate(() => { window.__obs.disconnect(); return window.__lit })
check('Shift+S lights the next card once', seq.length === 2 && seq[0] === first && seq[1] !== first, seq.join(' -> '))
let s = await state()
check('the card in view is the lit one', String(s.current) === '1', `current ${s.current}`)
check('the axes before', true, s.axes)
const axesBefore = s.axes

// 2. Shift+D: the ring on the card's first option that can be pressed.
await page.keyboard.press('Shift+KeyD')
await page.waitForTimeout(300)
s = await state()
check('Shift+D focuses an option on the card in view', s.cardI === s.current && !!s.active?.startsWith('BUTTON'), `${s.active} in card ${s.cardI}`)
check('the focus ring shows (:focus-visible)', s.ring)
await page.locator('.deploybar').first().screenshot({ path: `${OUT}/ring.png` })
const ringStyle = await page.evaluate(() => getComputedStyle(document.activeElement).getPropertyValue('--border-c').trim())
check('the ring is the house white line', ringStyle === '#fff' || ringStyle === 'rgb(255, 255, 255)', ringStyle)

// 3. Space presses it (SCALE +), and places nothing.
const unitBefore = s.unit
await page.keyboard.press('Space')
await page.waitForTimeout(400)
s = await state()
check('Space presses the focused option, not HIDE', s.deploys === 0 && s.pending && s.unit === unitBefore + 1, `unit ${unitBefore} -> ${s.unit}, deploys ${s.deploys}`)

// 4. Shift+W back, the ring dropped; Shift+A then from the end.
await page.keyboard.press('Shift+KeyW')
await page.waitForTimeout(1200)
s = await state()
check('Shift+W flips back and drops the ring', String(s.current) === '0' && s.active === null, `current ${s.current}, active ${s.active}`)
await page.keyboard.press('Shift+KeyA')
await page.waitForTimeout(200)
s = await state()
check('Shift+A starts at the last option', s.cardI === '0' && !!s.active, s.active)
await page.evaluate(() => { document.activeElement?.blur?.() })

// 5. Z: a quarter about Y.
await page.keyboard.press('KeyZ')
await page.waitForTimeout(300)
s = await state()
check('Z turns a quarter about Y', JSON.stringify(s.turn) === '[0,1,0]', JSON.stringify(s.turn))

// 6. Shift with W A S D never turned the view in BUILD.
for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyS', 'KeyW']) { await page.keyboard.press(`Shift+${k}`); await page.waitForTimeout(150) }
await page.evaluate(() => { document.activeElement?.blur?.() })
await page.waitForTimeout(1000)
s = await state()
check('Shift with W A S D leaves the view alone in BUILD', s.axes === axesBefore, s.axes)

// 7. Ctrl+Enter: the main button. The workshop's own load can land after ours: the tower is put back first.
await page.evaluate(async () => { const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop; if (!ws.getState().shards.some((x) => x.id === 'tower')) ws.setState({ shards: [window.__tower, ...ws.getState().shards] }) })
await page.waitForTimeout(800)
const main = await page.evaluate(() => { const b = document.querySelector('.deploybar__deploy'); return b ? `${b.textContent} disabled=${b.disabled} title=${b.title}` : 'none' })
console.log('main button:', main, await page.evaluate(() => document.activeElement?.tagName + '.' + document.activeElement?.className))
await page.keyboard.press('Control+Enter')
await page.waitForTimeout(300)
s = await state()
check('Ctrl+Enter presses the main button', s.deploys === 1, `deploys ${s.deploys}`)

// 8. Typing in a field: none of them.
const cur = s.current
await page.evaluate(() => { const i = document.createElement('input'); i.id = '__probe_field'; document.body.appendChild(i); i.focus() })
for (const k of ['Shift+KeyS', 'Shift+KeyD', 'Control+Enter', 'KeyZ']) await page.keyboard.press(k)
await page.waitForTimeout(1200)
s = await state()
check('nothing while typing in a field', s.current === cur && s.deploys === 1 && JSON.stringify(s.turn) === '[0,1,0]', `current ${s.current}, deploys ${s.deploys}, turn ${JSON.stringify(s.turn)}`)
await page.evaluate(() => document.getElementById('__probe_field')?.remove())

// 9. A stepper clicked with the mouse keeps no focus: a later Space places, and presses nothing out of sight.
await page.keyboard.press('Shift+KeyW'); await page.waitForTimeout(1200)
await page.locator('.dcards__tile[data-card="scale"]').click(); await page.waitForTimeout(1200)
const beforeClick = await state()
await page.locator('.dcard.is-current button[aria-label="Larger scale"]').click(); await page.waitForTimeout(300)
const afterClick = await state()
await page.keyboard.press('Space'); await page.waitForTimeout(400)
const afterSpace = await state()
check('a mouse click on a stepper leaves no focus; Space then places', afterClick.unit === beforeClick.unit + 1 && afterClick.active === null && afterSpace.unit === afterClick.unit && afterSpace.deploys === afterClick.deploys + 1, `unit ${beforeClick.unit} -> ${afterClick.unit} -> ${afterSpace.unit}, active ${afterClick.active}, deploys ${afterClick.deploys} -> ${afterSpace.deploys}`)

// 10. The printed keys and the COLLISION card.
const head = await page.evaluate(() => document.querySelector('.dcard.is-current .dcard__n')?.textContent ?? '')
check('the card prints SHIFT WASD', head.includes('SHIFT WASD'), head)
const coll = await page.evaluate(() => !!document.querySelector('.dcards__tile[data-card="walk"][aria-label="COLLISION"] .lucide-brick-wall'))
check('the WALK card is COLLISION with a wall', coll)
await page.locator('.dcards__tile[data-card="walk"]').click()
await page.waitForTimeout(1200)
await page.locator('.deploybar').first().screenshot({ path: `${OUT}/collision.png` })

console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`)
await browser.close()
