/**
 * feats-shots.mjs: FEATS, the badges outside the ladder, in the Bag's BADGES (hud/FeatsPanel.tsx), at a
 * narrow phone (320x568), two phones (390x844, 412x915) and a desktop (1440x900), in four states: nothing earned, a few,
 * a mix (not started, part of the way and every tier, side by side) and all. Each state is a new identity
 * whose own records are written on the device before BADGES is opened (MINING's totals and FEATS' record), so the
 * rows, the rank bars, the numbers and the count are the app's own. Also checks what the rows say: no CLAIM, the
 * count in the heading, the rank bar's segments lit and its words, and that not one event was sent.
 *
 * Nothing reaches a relay: every non-localhost request is refused and every socket is answered here; LOCAL is set
 * before load. An EVENT any socket is handed fails the run.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/feats-shots.mjs [http://localhost:5391/] [out dir] [sizes, e.g. 412,1440] [states, e.g. mix,none]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5391/'
const OUT = process.argv[3] ?? '/tmp/feats-shots'
mkdirSync(OUT, { recursive: true })
const only = (arg, all, key) => (arg ? all.filter((x) => arg.split(',').includes(String(x[key]))) : all)
const SIZES = only(process.argv[4], [
  { name: '320x568', w: 320, h: 568, touch: true },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
], 'w')
/** The tiers each feat has (lib/feats/feats.ts FEATS), for the rank's words. */
const OF = { 'clean-sweep': 3, 'double-find': 2, salvo: 4, compiled: 3, 'hot-streak': 2, demolition: 3, hoard: 3, surveyor: 3, 'deep-dig': 3, daily: 3, 'full-band': 1, chain: 3 }
/** Each state: MINING's totals (c), blocks mined by kind (k), days in a row, and FEATS' own numbers (n). */
const STATES = only(process.argv[5], [
  { name: 'none', c: {}, k: {}, days: 0, n: {}, earned: 0, tiers: {} },
  {
    name: 'few', c: { missiles: 1240, compiles: 37, chunks: 212, mined: 8100, smashed: 2600, quarried: 950, charges: 58 }, k: { 193: 3, 194: 1 }, days: 9,
    n: { sweeps: 1, double: 0, run: 1, bestRun: 2, blast0: 40, blasts: 14, hoard: 6200, chain: 431.5 }, begun: true,
    earned: 9, tiers: { 'clean-sweep': 1, 'double-find': 0, salvo: 2, compiled: 1, 'hot-streak': 1, demolition: 1, hoard: 0, surveyor: 1, 'deep-dig': 1, daily: 1, 'full-band': 0, chain: 2 },
  },
  {
    name: 'all', c: { missiles: 104300, compiles: 1512, chunks: 11840, mined: 921000, smashed: 310000, quarried: 88000, charges: 1400 }, k: { 43: 2, 192: 1, 193: 40, 194: 22, 195: 9, 196: 5, 197: 1 }, days: 131,
    n: { sweeps: 27, double: 3, run: 0, bestRun: 3, blast0: 900, blasts: 312, hoard: 1204000, chain: 5120 }, begun: true,
    earned: 12, tiers: { 'clean-sweep': 3, 'double-find': 2, salvo: 4, compiled: 3, 'hot-streak': 2, demolition: 3, hoard: 3, surveyor: 3, 'deep-dig': 3, daily: 3, 'full-band': 1, chain: 3 },
  },
  {
    // Not started, part of the way and every tier, side by side.
    name: 'mix', c: { missiles: 104300, compiles: 37, chunks: 725, mined: 121000, smashed: 30000, quarried: 8172, charges: 300 }, k: { 43: 2, 192: 1, 193: 40, 194: 22, 195: 9, 196: 5, 197: 1 }, days: 15,
    n: { sweeps: 0, double: 0, run: 0, bestRun: 0, blast0: 200, blasts: 43, hoard: 77290, chain: 36441 }, begun: true,
    earned: 9, tiers: { 'clean-sweep': 0, 'double-find': 0, salvo: 4, compiled: 1, 'hot-streak': 0, demolition: 2, hoard: 1, surveyor: 1, 'deep-dig': 2, daily: 1, 'full-band': 1, chain: 3 },
  },
], 'name')
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

for (const size of SIZES) {
  for (const state of STATES) {
    const tag = `${size.name} ${state.name}`
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    let sent = 0
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => { console.log(`${tag} page error: ${e.message}`); problems.push(`${tag}: page error ${e.message}`) })
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    const shot = (name) => page.screenshot({ path: `${OUT}/${size.w}-${state.name}-${name}.png` })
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

    // This identity's records, as the device keeps them: MINING's totals (already "synced", so nothing waits to be
    // signed) and FEATS' own numbers, told to the page as another tab's write is.
    await page.evaluate(async ([pk, state]) => {
      const ms = await import('/src/store/miningStats.ts')
      const { kvStorage, kvSet } = await import('/src/lib/kvStore.ts')
      const { dayNumber } = await import('/src/lib/miningRecord.ts')
      const { FEATS_PREFIX } = await import('/src/store/useFeats.ts')
      const { NO_FEATS, writeFeats } = await import('/src/lib/feats/feats.ts')
      const local = ms.localFor(pk)
      const today = dayNumber()
      const days = state.days > 0 ? [[today - state.days + 1, today]] : []
      const rec = { ...local.rec, devices: { [local.device]: { c: state.c, k: state.k, u: Math.floor(Date.now() / 1000) } }, days, best: state.days > 0 ? { streak: state.days } : {} }
      kvStorage.setItem(ms.MINING_PREFIX + pk, JSON.stringify({ ...local, rec }))
      ms.useMiningStats.setState((s) => ({ flips: s.flips + 1 }))
      if (Object.keys(state.n).length) {
        kvSet(FEATS_PREFIX + pk, writeFeats({ ...NO_FEATS, n: { ...NO_FEATS.n, ...state.n }, begun: !!state.begun, runAt: Date.now() }))
        window.dispatchEvent(new StorageEvent('storage', { key: FEATS_PREFIX + pk }))
      }
    }, [pk, state])
    await page.waitForTimeout(600)

    await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('badges') })
    await page.waitForTimeout(1500)
    // The Bag may open on the tab it was left on: the Award button on its title line shows BADGES.
    const dot = await page.evaluate(() => !!document.querySelector('.terrain-sheet [data-tab="badges"] .terrain-sheet__icondot'))
    if (!(await page.$('.bagbadges'))) { await page.click('.terrain-sheet [data-tab="badges"]'); await page.waitForTimeout(1200) }
    console.log(`${tag}: the Award button's dot before BADGES was seen: ${dot}`)
    // The switch: both headings on one line, in the heading's height, BADGES shown first.
    const sw = await page.evaluate(() => {
      const head = document.querySelector('.bagbadges__switch'); const tabs = [...document.querySelectorAll('.bagbadges__tab')]
      if (!head || tabs.length !== 2) return null
      const r = tabs.map((t) => t.getBoundingClientRect()); const h = head.getBoundingClientRect()
      return {
        height: Math.round(h.height), top: Math.round(h.top), sameLine: Math.abs(r[0].top - r[1].top) < 1, inside: r[0].left >= h.left - 1 && r[1].right <= h.right + 1 && r[0].right <= r[1].left,
        cut: tabs.some((t) => { const [w, c] = [t.querySelector('.bagbadges__word').getBoundingClientRect(), t.querySelector('.codex__count').getBoundingClientRect()]; const b = t.getBoundingClientRect(); return w.left < b.left - 1 || c.right > b.right + 1 || w.right > c.left - 2 || w.height > 16 || c.height > 16 }), words: tabs.map((t) => t.textContent), on: tabs.map((t) => t.getAttribute('aria-pressed')),
        dot: tabs.map((t) => !!t.querySelector('.bagbadges__dot')), listTop: Math.round(document.querySelector('.bagbadges__scroll').getBoundingClientRect().top),
      }
    })
    console.log(`${tag}: switch ${JSON.stringify(sw)}`)
    if (!sw) { problems.push(`${tag}: no switch`); await ctx.close(); continue }
    if (sw.height !== 22 || !sw.sameLine || !sw.inside || sw.cut) problems.push(`${tag}: the switch does not sit on one line of 22 px: ${JSON.stringify(sw)}`)
    if (sw.on.join() !== 'true,false') problems.push(`${tag}: BADGES is not the list shown first`)
    if (sw.dot[1] !== (state.earned > 0)) problems.push(`${tag}: the FEATS heading's dot is ${sw.dot[1]} with ${state.earned} earned`)
    if (sw.dot[1] !== dot && state.earned > 0) problems.push(`${tag}: the Award button's dot and the FEATS heading's differ`)
    await shot('1-badges')
    // Each list keeps its place: the ladder scrolled, FEATS shown, scrolled, and back.
    await page.evaluate(() => { document.querySelector('.bagbadges__scroll').scrollTop = 140 })
    await page.click('.bagbadges__tab--feats')
    await page.waitForTimeout(700)
    const after = await page.evaluate(() => {
      const head = document.querySelector('.bagbadges__switch').getBoundingClientRect(); const sc = document.querySelector('.bagbadges__scroll')
      return { top: Math.round(head.top), height: Math.round(head.height), listTop: Math.round(sc.getBoundingClientRect().top), at: sc.scrollTop, feats: document.querySelectorAll('li.feats__row').length, rungs: document.querySelectorAll('.badges__goal').length }
    })
    if (after.top !== sw.top || after.height !== sw.height || after.listTop !== sw.listTop) problems.push(`${tag}: the heading or the list moved with the switch: ${JSON.stringify({ sw, after })}`)
    if (after.at !== 0 || after.feats !== 12 || after.rungs !== 0) problems.push(`${tag}: FEATS did not open at its own top, alone: ${JSON.stringify(after)}`)
    await shot('2-feats')
    await page.evaluate(() => { const sc = document.querySelector('.bagbadges__scroll'); sc.scrollTop = sc.scrollHeight })
    await page.waitForTimeout(500)
    await shot('3-feats-end')
    // LOOKS=1: the same list with the bar under the badge's picture, and with the survey card's heat, to compare.
    // Drawn by this script alone (the app has neither): the bar moved in the page, or its colours overridden.
    if (process.env.LOOKS === '1') {
      await page.evaluate(() => { document.querySelector('.bagbadges__scroll').scrollTop = 0 })
      const heat = await page.addStyleTag({ content: '.feats__meter .survey-meter__cell { background: rgba(211, 154, 60, 0.13) !important; } .feats__meter .survey-meter__cell.is-on { background: #c8703a !important; box-shadow: none !important; } .feats__meter .survey-meter__cell.is-on:nth-child(2) { background: #e08a3a !important; } .feats__meter .survey-meter__cell.is-on:nth-child(3) { background: #ffb547 !important; } .feats__meter .survey-meter__cell.is-on:nth-child(4), .feats__row--complete .feats__meter .survey-meter__cell.is-on:last-child { background: #ffd98a !important; box-shadow: 0 0 6px rgba(255, 217, 138, 0.6) !important; }' })
      await page.waitForTimeout(300)
      await shot('4-look-heat')
      await page.evaluate(() => { const sc = document.querySelector('.bagbadges__scroll'); sc.scrollTop = sc.scrollHeight })
      await page.waitForTimeout(300)
      await shot('4-look-heat-end')
      await heat.evaluate((el) => el.remove())
      await page.evaluate(() => {
        for (const r of document.querySelectorAll('li.feats__row')) {
          const col = document.createElement('span'); col.className = 'look-col'
          const medal = r.querySelector('.feats__medal'); medal.before(col); col.append(medal, r.querySelector('.feats__meter'))
        }
        document.querySelector('.bagbadges__scroll').scrollTop = 0
      })
      await page.addStyleTag({ content: '.look-col { flex: none; display: flex; flex-direction: column; align-items: center; gap: 4px; }' })
      await page.waitForTimeout(300)
      await shot('5-look-under-badge')
      await page.evaluate(() => { const sc = document.querySelector('.bagbadges__scroll'); sc.scrollTop = sc.scrollHeight })
      await page.waitForTimeout(300)
      await shot('5-look-under-badge-end')
      await ctx.close()
      continue
    }
    const featsAt = await page.evaluate(() => document.querySelector('.bagbadges__scroll').scrollTop)
    await page.click('.bagbadges__tab--badges')
    await page.waitForTimeout(500)
    const backAt = await page.evaluate(() => document.querySelector('.bagbadges__scroll').scrollTop)
    await page.click('.bagbadges__tab--feats')
    await page.waitForTimeout(500)
    const againAt = await page.evaluate(() => document.querySelector('.bagbadges__scroll').scrollTop)
    console.log(`${tag}: scroll kept: ladder ${backAt} (left at 140), feats ${againAt} (left at ${featsAt})`)
    if (Math.abs(backAt - 140) > 1 || Math.abs(againAt - featsAt) > 1) problems.push(`${tag}: a list lost its place: ladder ${backAt}, feats ${againAt} of ${featsAt}`)
    // Seen for a moment: the dot goes from the heading and from the Award button.
    await page.waitForTimeout(2600)
    const dotsAfter = await page.evaluate(() => ({ head: !!document.querySelector('.bagbadges__dot'), award: !!document.querySelector('.terrain-sheet [data-tab="badges"] .terrain-sheet__icondot') }))
    console.log(`${tag}: dots after FEATS was seen ${JSON.stringify(dotsAfter)}`)
    // The Award button's may stay for a ladder rung not yet seen; the heading's is FEATS' alone.
    if (dotsAfter.head) problems.push(`${tag}: the FEATS heading's dot stayed after FEATS was seen`)

    const said = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('li.feats__row')]
      const heights = [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height)))]
      const sc = document.querySelector('.bagbadges__scroll')
      return {
        count: document.querySelector('.bagbadges__tab--feats .codex__count')?.textContent,
        tiers: Object.fromEntries(rows.map((r) => [r.getAttribute('data-feat'), Number(r.getAttribute('data-tier'))])),
        lit: Object.fromEntries(rows.map((r) => [r.getAttribute('data-feat'), r.querySelectorAll('.feats__meter .survey-meter__cell.is-on').length])),
        segments: Object.fromEntries(rows.map((r) => [r.getAttribute('data-feat'), r.querySelectorAll('.feats__meter .survey-meter__cell').length])),
        ranks: Object.fromEntries(rows.map((r) => [r.getAttribute('data-feat'), r.querySelector('.feats__rankword')?.textContent])),
        // The bar's own look, as drawn: a segment's size, and the colours of a lit and an unlit one.
        bar: (() => { const c = document.querySelector('.feats__meter .survey-meter__cell'); const on = document.querySelector('.feats__meter .survey-meter__cell.is-on'); const b = c?.getBoundingClientRect(); return { w: b && Math.round(b.width), h: b && Math.round(b.height), unlit: [...document.querySelectorAll('.feats__meter .survey-meter__cell:not(.is-on)')].map((x) => getComputedStyle(x).backgroundColor)[0], dim: [...document.querySelectorAll('.feats__meter .survey-meter__cell:not(.is-on)')].map((x) => Number(getComputedStyle(x).opacity))[0], bright: on && Number(getComputedStyle(on).opacity), lit: on && getComputedStyle(on).backgroundColor } })(),
        // The rank stays inside its row, and never lies over the number.
        rankOut: rows.some((r) => { const k = r.querySelector('.feats__rank').getBoundingClientRect(); const b = r.getBoundingClientRect(); const n = r.querySelector('.feats__count').getBoundingClientRect(); return k.right > b.right - 4 || k.bottom > b.bottom || (k.top < n.bottom - 1 && k.left < n.right + 2) }),
        counts: Object.fromEntries(rows.map((r) => [r.getAttribute('data-feat'), r.querySelector('.feats__count')?.textContent])),
        pictures: rows.filter((r) => { const i = r.querySelector('img.badges__art'); return i && i.complete && i.naturalWidth > 0 }).length,
        medal: rows.map((r) => Math.round(r.querySelector('.feats__medal').getBoundingClientRect().width))[0],
        heights,
        wide: rows.some((r) => r.scrollWidth > r.clientWidth + 1) || sc.scrollWidth > sc.clientWidth + 1,
        claim: [...document.querySelectorAll('.bagbadges button, .bagbadges [role=button]')].some((b) => /claim/i.test(b.textContent ?? '')),
        text: document.querySelector('.bagbadges')?.textContent ?? '',
      }
    })
    console.log(`${tag}: ${JSON.stringify({ ...said, text: undefined })} sent ${sent}`)
    if (said.count !== `${state.earned} / 12`) problems.push(`${tag}: heading says ${said.count}`)
    for (const [id, t] of Object.entries(state.tiers)) if (said.tiers[id] !== t) problems.push(`${tag}: ${id} at tier ${said.tiers[id]}, expected ${t}`)
    if (state.name === 'none' && Object.values(said.tiers).some((t) => t !== 0)) problems.push(`${tag}: a tier earned with nothing done`)
    for (const [id, t] of Object.entries(said.tiers)) {
      if (said.lit[id] !== t || said.segments[id] !== OF[id]) problems.push(`${tag}: ${id} shows ${said.lit[id]} of ${said.segments[id]} segments lit at tier ${t} of ${OF[id]}`)
      if (said.ranks[id] !== `RANK ${t} OF ${OF[id]}`) problems.push(`${tag}: ${id} says ${said.ranks[id]}`)
    }
    if (said.bar.w !== 8 || said.bar.h !== 12) problems.push(`${tag}: a segment is ${said.bar.w} by ${said.bar.h} px`)
    if (said.bar.lit && said.bar.lit !== 'rgb(234, 217, 255)') problems.push(`${tag}: a lit segment is ${said.bar.lit}`)
    if (said.bar.unlit && said.bar.unlit !== 'rgb(74, 42, 120)') problems.push(`${tag}: an unlit segment is ${said.bar.unlit}`)
    if ((said.bar.dim !== undefined && said.bar.dim > 0.5) || (said.bar.bright != null && said.bar.bright !== 1)) problems.push(`${tag}: an unlit segment is not dimmer than a lit one: ${said.bar.dim} and ${said.bar.bright}`)
    if (said.rankOut) problems.push(`${tag}: a rank leaves its row or lies over the number`)
    if (said.pictures !== 12) problems.push(`${tag}: ${said.pictures} of 12 pictures drawn`)
    if (said.medal !== 36) problems.push(`${tag}: the medal is ${said.medal} px`)
    if (said.wide) problems.push(`${tag}: a row is wider than its place`)
    if (said.claim || /claim/i.test(said.text)) problems.push(`${tag}: CLAIM is on screen`)
    if (sent > 0) problems.push(`${tag}: ${sent} events were sent`)
    await page.keyboard.press('Escape')
    await ctx.close()
  }
}
await browser.close()
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('feats shots: all as expected')
