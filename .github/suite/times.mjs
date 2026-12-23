// node .github/suite/times.mjs <summary.json>: writes times.json from a run's own times, for share.mjs.
//   gh run download <run id> -n summary-<attempt> -D /tmp/run && node .github/suite/times.mjs /tmp/run/summary.json
// Worth doing when the shards of a run end more than a minute apart. An old list only makes them less even: no test is lost.
import { readFileSync, writeFileSync } from 'node:fs'

/** Files quicker than this are not listed: they share one average. */
const LISTED_FROM_MS = 2_000

const { files } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const ms = files.map((f) => [f.file, Math.round((f.ms + (f.importMs ?? 0)) / 100) * 100])
const listed = ms.filter(([, t]) => t >= LISTED_FROM_MS).sort(([a], [b]) => (a < b ? -1 : 1))
const quick = ms.filter(([, t]) => t < LISTED_FROM_MS)
const others = Math.round(quick.reduce((a, [, t]) => a + t, 0) / Math.max(quick.length, 1))
writeFileSync(new URL('./times.json', import.meta.url), `${JSON.stringify({ others, files: Object.fromEntries(listed) }, null, 1)}\n`)
console.log(`${listed.length} files listed, ${quick.length} others at ${others} ms`)
