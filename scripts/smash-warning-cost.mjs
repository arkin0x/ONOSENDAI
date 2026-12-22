/**
 * smash-warning-cost.mjs: how long the warning before a wasted smash takes a player, with the materials on and the
 * processor slowed four times: once as the aim comes to rest on a block (smashPreview) and once on the press (smashAsk).
 * Every recipe built right and turned over, every two of them touching, rows of one, and walls of plain blocks, from
 * blocks all over each. No app is started, only the warning's own code; nothing is sent anywhere.
 *
 *   node scripts/smash-warning-cost.mjs http://localhost:5341/ [out dir]     (SLOW=1)
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5341/', OUT = process.argv[3] ?? '/tmp/warning-cost', SLOW = Number(process.env.SLOW ?? 4)
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const ctx = await browser.newContext()
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.route('**/blank-page', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }))
const page = await ctx.newPage()
await page.goto(`${URL}blank-page?materials=1`)
const cdp = await ctx.newCDPSession(page)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW })
const rows = await page.evaluate(async () => {
  const { gameBuilds } = await import('/src/lib/blueprint/knownBuilds.ts')
  const { smashAsk } = await import('/src/lib/blueprint/smashConfirm.ts')
  const { smashPreview } = await import('/src/lib/blueprint/smashPreview.ts')
  const { cellAt } = await import('/src/lib/blueprint/format.ts')
  const blocks = (a) => [...a.cells].flatMap((id, i) => (id ? [[...cellAt(a.size, i), id]] : []))
  const move = (b, axis, by) => b.map((c) => { const at = [...c]; at[axis] += by; return at })
  const touch = (a, b) => a.some((p) => b.some((q) => [0, 1, 2].every((i) => Math.abs(p[i] - q[i]) <= 1)))
  const builds = gameBuilds(), cases = []
  for (const b of builds) {
    const own = blocks(b.arrangement)
    cases.push([`${b.name}, right`, own], [`${b.name}, turned over`, own.map(([x, y, z, id]) => [x, b.arrangement.size[1] - 1 - y, z, id])])
    cases.push([`eight ${b.name}`, Array.from({ length: 8 }, (_, k) => move(own, 0, k * b.arrangement.size[0])).flat()])
    cases.push([`nine ${b.name}`, Array.from({ length: 9 }, (_, k) => move(own, 0, k * b.arrangement.size[0])).flat()])
  }
  builds.forEach((a, i) => builds.slice(i + 1).forEach((b) => {
    for (const axis of [0, 1, 2]) { const p = blocks(a.arrangement), q = move(blocks(b.arrangement), axis, a.arrangement.size[axis]); if (touch(p, q)) { cases.push([`${a.name} against ${b.name}`, [...p, ...q]]); return } }
  }))
  for (const id of [1, 2, 6, 7, 40]) for (const [x, y, z] of [[8, 3, 1], [12, 6, 1], [6, 6, 6]]) cases.push([`a wall of ${id}, ${x} by ${y} by ${z}`, Array.from({ length: x * y * z }, (_, i) => [i % x, Math.floor(i / x) % y, Math.floor(i / (x * y)), id])])
  // The first call of all makes the recipes ready.
  const out = []
  for (const [name, b] of cases) {
    const at = new Map(b.map(([x, y, z, id]) => [`${x},${y},${z}`, id]))
    for (const floor of [false, true]) {
      const read = (x, y, z) => at.get(`${x},${y},${z}`) ?? (floor && y < 0 ? 1 : 0), natural = (x, y, z) => floor && y < 0
      let press = 0, aim = 0
      for (const h of b.filter((_, i) => i % Math.ceil(b.length / 5) === 0)) {
        const hit = [h[0], h[1], h[2]]
        let t = performance.now(); smashAsk(read, hit, false, natural, []); press = Math.max(press, performance.now() - t)
        t = performance.now(); smashPreview(read, hit, false, natural, []); aim = Math.max(aim, performance.now() - t)
      }
      out.push({ name: `${name}${floor ? ', on the ground' : ''}`, blocks: b.length, press, aim })
    }
  }
  return { out, first: out[0], recipes: builds.length }
})
await browser.close()
const top = (k) => [...rows.out.slice(1)].sort((a, b) => b[k] - a[k]).slice(0, 12)
const mid = (k) => rows.out.map((r) => r[k]).sort((a, b) => a - b)[rows.out.length >> 1]
const lines = [`${rows.recipes} recipes, ${rows.out.length} cases, processor slowed ${SLOW} times`, `the very first: press ${rows.first.press.toFixed(1)} ms`,
  ...['press', 'aim'].flatMap((k) => [`${k}: middle ${mid(k).toFixed(1)} ms, longest:`, ...top(k).map((r) => `  ${r[k].toFixed(1)} ms  ${r.name} (${r.blocks} blocks)`)])]
console.log(lines.join('\n'))
writeFileSync(`${OUT}/cost.txt`, `${lines.join('\n')}\n`)
process.exit(rows.recipes > 8 ? 0 : 1)
