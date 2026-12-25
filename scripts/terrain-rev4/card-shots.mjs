/**
 * card-shots.mjs: the survey card on a revision 4 chunk (hardness |K - 8|, out
 * of 8) and on a revision 3 chunk (terrain K, out of 16), at 1440x900 and
 * 390x844. A fresh survey writes revision 4 (release 2); the revision 3 chunk
 * is surveyed with the write revision set back to 3 for that one survey, as a
 * chunk first surveyed before the flip.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every
 * socket is answered here (EOSE, OK), and LOCAL is set before load.
 *
 * Usage: start the dev server (npx vite --port 5299), then
 *   node scripts/terrain-rev4/card-shots.mjs [http://localhost:5299/] [out dir]
 * Exit 1 if a step did not happen.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5299/'
const OUT = process.argv[3] ?? '/tmp/rev4-card-shots'
mkdirSync(OUT, { recursive: true })
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

for (const [W, H, mobile] of [[1440, 900, false], [390, 844, true]]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: mobile, hasTouch: mobile })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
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
  const entered = await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  if (!entered) problems.push(`${W}x${H}: TERRAIN did not open`)
  await page.waitForTimeout(4000)
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ hint: 3 }) })
  await page.evaluate(() => { const later = [...document.querySelectorAll('button')].find((b) => /^\s*LATER\s*$/.test(b.textContent ?? '')); later?.click() })
  await page.waitForTimeout(500)

  // Two chunks of the 3 by 3 by 3 nobody has surveyed: the one you stand in at revision 4, its neighbour at revision 3.
  for (const [revision, offs] of [[4, [[0, 0, 0]]], [3, [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]]]]) {
    const got = await page.evaluate(async ({ revision, offs }) => {
      const t = await import('/src/store/useTerrain.ts')
      const gr = await import('/src/lib/terrain/groundRevision.ts')
      const sc = await import('/src/terrain/surveyCardState.ts')
      sc.closeSurveyCard()
      const s = t.terrainSession
      const here = t.offsetOf(s, t.headNow())
      const tried = []
      // The first chunk of these that takes a survey (one past reach, or still waiting for the relay, does not).
      for (const off of offs) {
        const at = [Math.floor(here[0] / 32) + off[0], Math.floor(here[1] / 32) + off[1], Math.floor(here[2] / 32) + off[2]]
        const slot = s.world.slotAt(at[0], at[1], at[2])
        if (!slot || s.revisions.has(slot.key)) { tried.push({ at, none: !slot }); continue }
        gr.setGroundWriteRevisionForTests(revision === 4 ? null : revision)
        try { await t.useTerrain.getState().survey(slot.key) } finally { gr.setGroundWriteRevisionForTests(null) }
        await new Promise((r) => setTimeout(r, 1500))
        if (!s.revisions.has(slot.key)) { tried.push({ at, message: t.useTerrain.getState().message }); continue }
        sc.openSurveyCard(slot.key)
        return { key: slot.key, revision: s.revisions.get(slot.key)?.revision, write: gr.groundWriteRevision(), tried }
      }
      return { error: 'no chunk took a survey', tried }
    }, { revision, offs })
    console.log(`${W}x${H}`, revision, JSON.stringify(got))
    if (got.error || got.revision !== revision) problems.push(`${W}x${H}: the revision ${revision} survey did not happen: ${JSON.stringify(got)}`)
    await page.waitForTimeout(2500)
    const card = await page.evaluate(() => {
      const m = document.querySelector('.survey-card [role="meter"]')
      const foot = [...document.querySelectorAll('.survey-card__foot span')].map((e) => e.textContent).join(' | ')
      return m ? { label: m.getAttribute('aria-label'), cells: m.children.length, foot, sub: document.querySelector('.survey-card__sub')?.textContent } : null
    })
    console.log('  card', JSON.stringify(card))
    const want = revision === 4 ? 8 : 16
    if (!card || card.cells !== want || !card.foot.includes(`Ground revision ${revision}`)) problems.push(`${W}x${H}: revision ${revision} card wrong: ${JSON.stringify(card)}`)
    await page.screenshot({ path: `${OUT}/${W}x${H}-revision-${revision}.png` })
  }
  await ctx.close()
}
await browser.close()
if (problems.length) { console.log('PROBLEMS\n' + problems.join('\n')); process.exit(1) }
console.log('ok')
