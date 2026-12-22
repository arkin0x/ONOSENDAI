/**
 * skiff-look-shots.mjs: the black-metal Skiff alone (scripts/skiff-look.entry.ts), no app round it: every side of the
 * ship, its fire at rest, cruising and on the afterburner, the simple look for a weak phone, the light ship for other
 * people's, the cockpit and its display at a phone's and a desktop's shape, and the hotbar picture (icon.png, 192 by
 * 192, clear behind: the file kept at src/lib/ships/skiff/skiff.png).
 *
 * Nothing is fetched but this machine's dev server, and no socket is opened.
 *
 * Usage: start the dev server, then node scripts/skiff-look-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/skiff-look-shots'
mkdirSync(OUT, { recursive: true })
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><style>@font-face{font-family:"Monaspace Krypton";src:url("/fonts/MonaspaceKrypton-Regular.woff") format("woff")}html,body{margin:0;height:100%;background:#000;overflow:hidden}#view{position:fixed;inset:0;width:100%;height:100%;display:block}</style></head><body><canvas id="view"></canvas><script type="module" src="/scripts/skiff-look.entry.ts"></script></body></html>'
const W = '1440x900', P = '390x844'
const JOBS = [
  ['front', W, 'view=front'], ['rear', W, 'view=rear'], ['side', W, 'view=side'], ['close', W, 'view=close'],
  ['back-rest', W, 'view=back&power=0'], ['back-cruise', W, 'view=back&power=0.75'], ['back-burn', W, 'view=back&power=1&burn=1'], ['back-flash', W, 'view=back&power=1&flash=1'],
  ['backlow-burn', W, 'view=backlow&power=1&burn=1'], ['back-empty', W, 'view=back&off=1'],
  ['chase-phone', P, 'view=chase&power=0.75'],
  ['front-simple', W, 'view=front&simple=1'], ['rear-simple', W, 'view=rear&simple=1'],
  ['front-lite', W, 'view=front&lite=1'], ['rear-lite', W, 'view=rear&lite=1'],
  ['pit-desktop', W, 'view=pit&target=18&head=0.8'], ['pit-phone', P, 'view=pit&target=-12&head=0.8'], ['pit-burn-phone', P, 'view=pit&burn=1&speed=64&head=2.2&target=50'], ['pit-burn-same', P, 'view=pit&burn=1&speed=64&head=0.8&target=-12'],
  ['pit-phone-simple', P, 'view=pit&simple=1&head=0.8'], ['pit-side', '844x390', 'view=pit&head=0.8&target=5'],
  // The hull drawn depth first, against the hull drawn as it was: the very same picture (src/lib/ships/look/hullOnce.ts).
  ...[['', '', 64, 24], ['sailfin-', '&ship=sailfin', 36, 18]].flatMap(([ship, ask, top, mid]) => [
    ...[['phone', P], ['desktop', W], ['side', '844x390']].flatMap(([on, size]) => [['rest', 'speed=0&step=0'], ['cruise', `speed=${mid}&step=2&target=-12`], ['burn', `speed=${top}&step=3&burn=1&turn=1.4&sky=red`], ['bright', `speed=${mid}&step=2&sky=bright&look=-0.3`]].map(([how, state]) => [`once-${ship}${on}-${how}`, size, `view=pit&head=0.8&once=1${ask}&${state}`])),
    [`once-${ship}phone-simple`, P, `view=pit&head=0.8&once=1&simple=1${ask}`],
  ]),
  ['icon', '192x192', 'view=icon'], ['icon-48', '48x48', 'view=icon'],
  // Other people's ships, near and far, at phone size and wide; and the same with faults put in by hand.
  ['fleet-phone', P, 'view=fleet&count=1'], ['fleet-desktop', W, 'view=fleet'], ['fleet-sailfin-phone', P, 'view=fleet&count=1&ship=sailfin'], ['fleet-sailfin-desktop', W, 'view=fleet&ship=sailfin'], ['fleet-sailfin-fade-phone', P, 'view=fleet&wall=1&ship=sailfin'], ['fleet-fade-phone', P, 'view=fleet&wall=1'], ['fleet-fade-desktop', W, 'view=fleet&wall=1'],
  // The fault checks (src/lib/ships/skiff/sound.ts): a texel that is not a number is put into every pixel of the ship
  // by hand. sound-*: as the ship is, none may leave it. fault-kept: the ship's guard holds it. fault-seen: with the
  // guard taken away the check does see them. fault-bloom: and then the world's bloom still refuses to spread them;
  // fault-spread: which, with that guard taken away too, it does (the owner's black rectangle).
  // The bloom's guard, what it costs a frame (software drawing here: the difference is what to read, not the size).
  ['time-guard-a', P, 'view=back&time=1'], ['time-bare-a', P, 'view=back&time=1&bloomguard=0'], ['time-guard-b', P, 'view=back&time=1'], ['time-bare-b', P, 'view=back&time=1&bloomguard=0'],
  ['sound-full', P, 'view=back&burn=1&count=1'], ['sound-simple', P, 'view=back&burn=1&simple=1&count=1'], ['sound-lite', P, 'view=back&burn=1&lite=1&count=1'],
  ['fault-kept', P, 'view=back&burn=1&fault=1&count=1'], ['fault-seen', P, 'view=back&burn=1&fault=open&bloomguard=0&count=1'],
  ['fault-bloom', P, 'view=back&burn=1&fault=open&count=1'], ['fault-spread', P, 'view=back&burn=1&fault=open&bloomguard=0&count=1'],
  // The display (owner, 2026-12-22): stopped, cruising and on the afterburner, over the dark sky, a red nebula and a
  // bright one, at a phone's and a desktop's shape. HUD=1 (or a name in ONLY) asks for them.
  ...['dark', 'red', 'bright'].flatMap((sky) => [['stop', 'speed=0&step=0&head=0.8&target=-12'], ['cruise', 'speed=24&step=2&head=0.8&target=-12'], ['burn', 'speed=64&step=3&burn=1&head=0.8&target=50']].flatMap(([how, state]) => [
    [`hud-${sky}-${how}-phone`, P, `view=pit&sky=${sky}&${state}`, 'hud'], [`hud-${sky}-${how}-desktop`, W, `view=pit&sky=${sky}&${state}`, 'hud'],
  ])),
  // The choices, side by side: the font's cut, how see-through the numbers are, and the target's mark on the tape and off its end.
  ...[200, 300, 400].map((w) => [`cut-${w}`, P, `view=pit&sky=red&speed=0&step=0&head=1.75&hudw=${w}&target=-12`, 'hud']),
  ...[70, 80, 90].flatMap((g) => ['dark', 'red', 'bright'].map((sky) => [`glass-${g}-${sky}`, P, `view=pit&sky=${sky}&speed=24&step=2&head=0.8&glass=${g / 100}&target=-12`, 'hud'])),
  ...['ring', 'bracket'].flatMap((pip) => [[`pip-${pip}-on`, P, `view=pit&sky=red&speed=24&step=2&head=0.8&pip=${pip}&target=14`, 'hud'], [`pip-${pip}-off`, P, `view=pit&sky=red&speed=24&step=2&head=0.8&pip=${pip}&target=-80`, 'hud'], [`pip-${pip}-on-desktop`, W, `view=pit&sky=dark&speed=24&step=2&head=0.8&pip=${pip}&target=14`, 'hud'], [`pip-${pip}-off-desktop`, W, `view=pit&sky=dark&speed=24&step=2&head=0.8&pip=${pip}&target=80`, 'hud']]),
  // The glow's cost: the display with its bloom tag and without (software drawing here: the difference is what to read).
  ['time-hud-glow-a', P, 'view=pit&sky=red&time=1', 'hud'], ['time-hud-plain-a', P, 'view=pit&sky=red&time=1&glow=0', 'hud'], ['time-hud-glow-b', P, 'view=pit&sky=red&time=1', 'hud'], ['time-hud-plain-b', P, 'view=pit&sky=red&time=1&glow=0', 'hud'],
  ['sound-hud', P, 'view=pit&sky=bright&burn=1&speed=64&count=1', 'hud'],
].filter(([name, , , set]) => (process.env.ONLY ? process.env.ONLY.split(',').some((o) => o === name || (o.endsWith('*') && name.startsWith(o.slice(0, -1)))) : process.env.HUD === '1' ? set === 'hud' : set !== 'hud'))
let bad = 0
const counts = {}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const [name, size, query] of JOBS) {
  const [w, h] = size.split('x').map(Number)
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  await ctx.route((u) => !u.toString().startsWith(BASE), (r) => r.abort())
  await ctx.route(`${BASE}__skiff-look**`, (r) => r.fulfill({ contentType: 'text/html', body: PAGE }))
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const said = new Set()
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /shader|WebGL|GLSL|program/i.test(m.text()))) { const t = m.text(); if (!/ReadPixels|favicon/.test(t) && !said.has(t)) { said.add(t); bad++; console.log(`[${name}] console: ${t.slice(0, 1500)}`) } } })
  try {
    await page.goto(`${BASE}__skiff-look?${query}`)
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 150_000 })
    await page.screenshot({ path: `${OUT}/${name}.png`, omitBackground: name.startsWith('icon') })
    const stats = await page.evaluate(() => window.__stats)
    console.log(`[${name}] ${size} ${JSON.stringify(stats)}`)
    counts[name] = stats
    const must = (ok, what) => { if (!ok) { bad++; console.log(`[${name}] FAIL ${what}: ${JSON.stringify({ unsound: stats.unsound, black: stats.black })}`) } }
    if (stats.font === false) { bad++; console.log(`[${name}] FAIL the display's font did not load`) }
    if (/^sound-|^fault-kept$|^fleet-(sailfin-)?phone$/.test(name)) must(stats.unsound === 0, 'the ship left texels that are not numbers')
    if (name.startsWith('once-') && !(stats.once === 1 && stats.differ === 0 && stats.lit > 2000)) { bad++; console.log(`[${name}] FAIL the hull drawn depth first is not the same picture`) }
    if (name === 'fault-seen') must(stats.unsound > 500, 'the check did not see the fault put in by hand')
    if (name === 'fault-bloom' && counts['fault-seen']) must(stats.black <= counts['fault-seen'].unsound * 1.25 + 200, 'the bloom spread what is not a number')
    if (name === 'fault-spread' && counts['fault-bloom']) console.log(`[${name}] black pixels with the bloom unguarded ${stats.black}, guarded ${counts['fault-bloom'].black}`)
  } catch (e) { bad++; console.log(`[${name}] FAIL ${String(e).slice(0, 300)}`) }
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
