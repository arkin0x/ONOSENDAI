// How long a page takes to hear that its storage opened when it is busy right after asking, against a shortened limit;
// and whether asking again then works. A page of its own, nothing of the app, no network.
import http from 'node:http'
import * as pw from 'playwright'
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<p>x</p>') }).listen(0, '127.0.0.1')
await new Promise((r) => srv.once('listening', r))
const url = `http://127.0.0.1:${srv.address().port}/`, LIMIT = 1500, N = 6
for (const name of ['webkit', 'firefox', 'chromium']) {
  const b = await pw[name].launch()
  for (const how of ['idle', 'busy']) {
    let gave = 0, again = 0
    for (let i = 0; i < N; i++) {
      const p = await b.newPage(); await p.goto(url)
      const [first, second] = await p.evaluate(async ({ LIMIT, how }) => {
        const db = 'd' + Math.random()
        const ask = (ms, busy) => new Promise((res) => {
          const t = setTimeout(() => res('gave up'), ms), r = indexedDB.open(db, 1)
          r.onupgradeneeded = () => { r.result.createObjectStore('a') }
          r.onsuccess = () => { clearTimeout(t); res('open') }
          if (busy) { const end = performance.now() + LIMIT + 500; while (performance.now() < end); }
        })
        const first = await ask(LIMIT, how === 'busy')
        return [first, await ask(10000, false)]
      }, { LIMIT, how })
      if (first === 'gave up') gave++
      if (second === 'open') again++
      await p.close()
    }
    console.log(`${name} ${b.version()}, ${how}: gave up ${gave} of ${N}; asked again, it opened ${again} of ${N}`)
  }
  await b.close()
}
srv.close()
