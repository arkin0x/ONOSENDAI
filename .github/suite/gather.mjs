// node .github/suite/gather.mjs <dir of the parts> <shard count>: run when a job has uploaded its part and downloaded
// the others', before summary.mjs adds them up.
// GitHub lists a part a moment after its upload, not at once: on 2026-12-22 the last job of a run did not find even its
// own, uploaded 0.4 s before, so nobody added the parts up. So a job's own part is taken from its disk, and a part
// whose job is done with its work but which is not here yet is looked for again, for a minute at most. While a missing
// part's job is still at work there is nothing to wait for: that job ends later, and adds them up.
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const EVERY_MS = 5_000, LOOK_MS = 60_000
/** The step after a job's work, by its name in suite.yml: begun, its part is on its way. */
const PART_STEP = 'Keep this part'

const [dir, count] = process.argv.slice(2)
const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run } = process.env
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const gh = (...args) => spawnSync('gh', args, { encoding: 'utf8', timeout: 30_000 })

mkdirSync(dir, { recursive: true })
if (existsSync('suite-report')) for (const f of readdirSync('suite-report')) if (/^(typecheck|shard-\d+)\.json$/.test(f)) copyFileSync(`suite-report/${f}`, `${dir}/${f}`)

/** Each part and the job that makes it. */
const parts = [{ part: 'typecheck', job: 'typecheck' }, ...Array.from({ length: Number(count) }, (_, i) => ({ part: `shard-${i + 1}`, job: `tests (${i + 1})` }))]
const missing = () => parts.filter((p) => !existsSync(`${dir}/${p.part}.json`))

/** Which of these parts' jobs are still at work; all of them when GitHub does not say. */
function atWork(list) {
  const r = gh('api', `repos/${repo}/actions/runs/${run}/jobs?per_page=100`)
  if (r.status !== 0) { console.log(`GitHub did not say which jobs are at work: ${r.stderr.trim()}`); return list }
  const { jobs } = JSON.parse(r.stdout)
  return list.filter((p) => {
    const j = jobs.find((x) => x.name === p.job)
    return j?.status !== 'completed' && !j?.steps?.some((s) => s.name === PART_STEP && s.status !== 'queued' && s.status !== 'pending')
  })
}

function fetchPart(part) {
  const to = mkdtempSync(join(tmpdir(), 'part-'))
  const r = gh('run', 'download', run, '-R', repo, '-n', `part-${part}`, '-D', to)
  if (r.status === 0) cpSync(to, dir, { recursive: true })
}

const names = (list) => list.map((p) => p.part).join(', ')
const start = Date.now()
// Seen at work twice, a look apart: GitHub also says a moment late that a job has got further.
let working = 0
for (let left = missing(); left.length; left = missing()) {
  const busy = atWork(left)
  working = busy.length ? working + 1 : 0
  if (working > 1) { console.log(`Not here: ${names(left)}. Still at work: ${names(busy)}, so a later job adds them up.`); break }
  if (Date.now() - start > LOOK_MS) { console.log(`Not here after a minute, though their jobs are done: ${names(left)}.`); break }
  await wait(EVERY_MS)
  for (const p of left) fetchPart(p.part)
}
if (!missing().length) console.log(`Every part is here, after ${Math.round((Date.now() - start) / 1000)} s.`)
