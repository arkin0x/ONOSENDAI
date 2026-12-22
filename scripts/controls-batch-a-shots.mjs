// Pictures for #1379: the parts drawn by the app's own components and stylesheet, and the footer test run without its fix.
import { execSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const OUT = process.argv[3] ?? 'shots'
mkdirSync(OUT, { recursive: true })
const HTML = resolve('/tmp/batch-a-html')
let bad = 0
const check = (ok, what) => { console.log(`${ok ? 'ok' : 'WRONG'}: ${what}`); if (!ok) bad++ }
execSync('npx vitest run --maxWorkers=1 src/terrain/__tests__/zzShots.test.tsx', { stdio: 'inherit', env: { ...process.env, SHOT_HTML: HTML } })
const b = await chromium.launch()
const open = async (name, w, h, css) => {
  const touch = w < 500
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 })
  const p = await ctx.newPage()
  await p.route('**/*', (r) => (/^(data|file):/.test(r.request().url()) ? r.continue() : r.abort()))
  await p.goto(`file://${HTML}/${name}.html`)
  if (css) await p.addStyleTag({ content: css })
  return p
}
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round) }, sel)
const recall = {}
for (const [w, h] of [[390, 844], [1440, 900]]) {
  const size = `${w}x${h}`
  for (const n of ['1-view-nudge', '2-view-nudge-shut', '3-place-move', '4-badge-dot', '4-badge-dot-lit', '5-saved-card']) {
    const p = await open(`${n}-${size}`, w, h)
    if (n[0] === '5') await p.evaluate(() => { const e = document.querySelector('.survey-card__body'); e.scrollTop = e.scrollHeight })
    await p.screenshot({ path: `${OUT}/${n}-${size}-after.png` })
    if (n[0] === '1' || n[0] === '2') recall[`${n[0]}-${size}`] = JSON.stringify([await box(p, '.touchops__cancel svg'), await box(p, '.touchops__cancel .touchops__word')])
    if (n[0] === '4') {
      const hits = await p.evaluate(() => [...document.querySelectorAll('.terrain-sheet__tab')].slice(0, 4).map((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 1)) }))
      check(hits.every(Boolean), `${n} ${size}: the worded tabs keep their top edge (${hits})`)
      const d = await box(p, '.terrain-sheet__icondot'); check(!!d, `${n} ${size}: the dot at ${d}`)
    }
    if (n[0] === '3') {
      const m = await p.evaluate(() => { const e = document.querySelector('.deploybar__deploy'); return { words: e.innerText.replace(/\s+/g, ' '), spill: e.scrollWidth - e.clientWidth, zoom: [...document.querySelectorAll('.dmove__zoom')].map((z) => z.innerText.replace(/\s+/g, ' ')) } })
      console.log(`${n} ${size}: ${JSON.stringify(m)}`); check(m.spill <= 0, `HIDE's words fit at ${size}`)
    }
    await p.context().close()
  }
  check(recall[`1-${size}`] === recall[`2-${size}`], `RECALL's icon and word stay put as NUDGE opens, ${size}: ${recall[`2-${size}`]} -> ${recall[`1-${size}`]}`)
}
// The footer at the owner's phone's width: as it was, and now.
for (const [w, h, src] of [[372, 800, '390x844'], [390, 844, '390x844'], [1440, 900, '1440x900']]) for (const [when, css] of [['before', '.survey-card__foot { flex-wrap: nowrap !important; gap: 10px !important; }'], ['after', '']]) {
  const p = await open(`5-saved-card-${src}`, w, h, css)
  await p.evaluate(() => { const e = document.querySelector('.survey-card__body'); e.scrollTop = e.scrollHeight })
  await p.screenshot({ path: `${OUT}/5-foot-${w}x${h}-${when}.png` })
  console.log(`foot ${w} ${when}: ${await p.evaluate(() => JSON.stringify([...document.querySelectorAll('.survey-card__foot span')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round) })))}`)
  await p.context().close()
}
await b.close()
// The footer's test must fail without the fix, and pass with it.
const foot = () => spawnSync('npx', ['vitest', 'run', '--maxWorkers=1', 'src/terrain/__tests__/savedFootLayout.test.tsx'], { encoding: 'utf8' })
const css = readFileSync('src/styles.css', 'utf8')
const withFix = foot()
check(withFix.status === 0, 'the footer test passes with the fix')
writeFileSync('src/styles.css', css.replace(/(\n\.survey-card__foot \{\n  display: flex;\n)  flex-wrap: wrap;\n/, '$1'))
const without = foot()
writeFileSync('src/styles.css', css)
console.log(without.stdout.split('\n').filter((l) => /×|AssertionError|Tests /.test(l)).join('\n'))
check(without.status !== 0, 'the footer test fails without the fix')
process.exit(bad ? 1 : 0)
