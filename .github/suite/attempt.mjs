// Which parts of a run count, when it was run again. GitHub keeps the parts of an earlier attempt: after "Re-run failed
// jobs" those of the jobs it left alone are as good as new, after "Re-run all jobs" none is, and an old one must not
// speak for a job that hangs this time. A part says which attempt made it, and GitHub says whether its job ran since.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run } = process.env
/** This attempt, from 1. */
export const now = Number(process.env.GITHUB_RUN_ATTEMPT)

export const gh = (...args) => spawnSync('gh', args, { encoding: 'utf8', timeout: 30_000 })

/** Each part and the job that makes it, by its name in suite.yml. */
export const partsOf = (count) => [{ part: 'typecheck', job: 'typecheck' }, ...Array.from({ length: Number(count) }, (_, i) => ({ part: `shard-${i + 1}`, job: `tests (${i + 1})` }))]

export function readPart(dir, part) {
  const file = `${dir}/${part}.json`
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

/** The jobs of an attempt as GitHub has them now, or null when it does not say. One it left alone is among them, with the times it had. */
export function jobsOf(attempt) {
  const r = gh('api', `repos/${repo}/actions/runs/${run}/attempts/${attempt}/jobs?per_page=100`)
  if (r.status === 0) try { return JSON.parse(r.stdout).jobs } catch { /* not an answer */ }
  console.log(`GitHub did not say which jobs attempt ${attempt} has: ${(r.stderr ?? '').trim()}`)
  return null
}

/**
 * How each part stands: 'here' (made by this attempt, or by the last one that ran its job), 'missing', 'old' (its job was
 * run again since), or 'unsure'. GitHub is asked only when a part is from an earlier attempt.
 */
export function standing(dir, count) {
  const asked = new Map()
  const job = (attempt, name) => {
    if (!asked.has(attempt)) asked.set(attempt, jobsOf(attempt))
    return asked.get(attempt)?.find((j) => j.name === name)
  }
  return partsOf(count).map((p) => {
    const made = readPart(dir, p.part)
    if (!made) return { ...p, is: 'missing' }
    if (made.attempt === now) return { ...p, made, is: 'here' }
    if (!Number.isInteger(made.attempt) || made.attempt < 1 || made.attempt > now) return { ...p, made, is: 'unsure' }
    const then = job(made.attempt, p.job), last = job(now, p.job)
    if (!then?.started_at || !last?.started_at) return { ...p, made, is: 'unsure' }
    if (then.started_at !== last.started_at) return { ...p, made, is: 'old' }
    // Left alone: it counts if it came to its end.
    return { ...p, made, is: last.status === 'completed' && ['success', 'failure'].includes(last.conclusion) ? 'here' : 'unsure' }
  })
}
