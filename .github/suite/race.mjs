// Scratch: a job that does nothing but end at the same moment as the others, a whole half minute by the clock.
import { mkdirSync, writeFileSync } from 'node:fs'
const n = process.argv[2]
const at = Math.ceil((Date.now() + 25_000) / 30_000) * 30_000
await new Promise((r) => setTimeout(r, at - Date.now()))
mkdirSync('suite-report', { recursive: true })
if (n !== 'typecheck') writeFileSync(`suite-report/shard-${n}.json`, JSON.stringify({ shard: Number(n), of: 4, files: [], retried: [], failed: [], fatal: ['a trial of the summary, no test was run'], seconds: 0 }))
