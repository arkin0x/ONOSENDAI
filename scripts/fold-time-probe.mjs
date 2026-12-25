/**
 * fold-time-probe.mjs (scratch, never to merge): how long folding 2744 stored block changes into a chunk's layer
 * takes in a real Chromium with real IndexedDB, the app's own foldStored on the app's own database. At full speed
 * and with the CPU slowed 4x and 6x (a phone). Nothing reaches a relay: no page of the app is opened, only its two
 * storage modules, on a blank page of the dev server; every socket is closed.
 *
 * Usage: start the dev server, then node scripts/fold-time-probe.mjs <http://localhost:port/> [shots folder]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const URL = process.argv[2] ?? 'http://localhost:5385/'
const OUT = process.argv[3] ?? 'shots'
const N = Number(process.env.N ?? 2744)
const lines = []
const say = (s) => { console.log(s); lines.push(s) }

const browser = await chromium.launch()
say(`chromium ${browser.version()}, ${N} changes`)
for (const rate of [1, 4, 6]) {
  const ctx = await browser.newContext()
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => ws.close())
  await ctx.route(`${URL}fold-blank`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>fold</title>' }))
  const page = await ctx.newPage()
  await page.goto(`${URL}fold-blank`)
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  for (let run = 0; run < 3; run++) {
    const got = await page.evaluate(async ({ n, run }) => {
      const tdb = await import('/src/lib/terrain/terrainDb.ts')
      const cs = await import('/src/lib/terrain/chunkStore.ts')
      const db = await tdb.openTerrainDb()
      const owner = 'f'.repeat(64), chunk = `probe-${run}-${Math.random()}`
      const t = Date.now()
      const put0 = performance.now()
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['ops'], 'readwrite')
        const ops = tx.objectStore('ops')
        for (let i = 0; i < n; i++) { const seq = 1_000_000 * (run + 1) + i; ops.put({ rowKey: tdb.opKey(owner, seq), owner, chunk, seq, cell: i, id: 0, t }) }
        tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error)
      })
      const put = performance.now() - put0
      const ground = new Uint8Array(32 ** 3).fill(1)
      const f0 = performance.now()
      const out = await cs.foldStored(db, owner, chunk, { plane: 0, grounds: new Map([[2, ground]]), revision: 2 }, t)
      const fold = performance.now() - f0
      const left = await new Promise((resolve) => { const r = db.transaction(['ops'], 'readonly').objectStore('ops').index('byOwnerChunk').count([owner, chunk]); r.onsuccess = () => resolve(r.result) })
      db.close()
      return { put: Math.round(put), fold: Math.round(fold), folded: typeof out === 'object' && 'ops' in out ? out.ops.length : String(out), left }
    }, { n: N, run })
    say(`cpu x${rate} run ${run + 1}: write ${got.put} ms, fold ${got.fold} ms (folded ${got.folded}, left ${got.left})`)
  }
  await ctx.close()
}
await browser.close()
mkdirSync(OUT, { recursive: true })
writeFileSync(`${OUT}/fold-time.txt`, lines.join('\n') + '\n')
