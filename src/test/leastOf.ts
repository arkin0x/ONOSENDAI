/**
 * leastOf.ts - measurements of memory taken again, for the tests that hold a frame or a step to making nothing.
 *
 * The first measurement in a process can come out too high: V8 may still be putting its own work, most likely the compile
 * of the code just warmed up, inside it, the more so with the machine busy. Sixty fresh runs of two such tests on GitHub's
 * runners: the first measurement of ten thousand substeps was under 3 KB in 58 of them, 31 and 76 KB in two, on a limit of
 * 64, and no later one passed 11.
 *
 * So a first one over the limit is not the answer, but every one after it is. Not the lowest of them: a list or a Map that
 * only grows makes memory when it doubles and none in between, so some of its measurements are 0. One that doubles in the
 * first measurement and in none of the next four still passes.
 *
 * So these tests do not catch every growing list. Two are weaker still: the nebula's (terrainNebula) takes the least of
 * five, since its later measurements jump as well, and one entry a call added to a Map stays under the sight line's limit
 * (sightLineDense), as it mostly did when it was measured once.
 */

/** The first measurement when it is under `limit`; or else the highest of the `again` after it, all of which must be. */
export async function afterFirst(measure: () => number | Promise<number>, limit: number, again = 4): Promise<number> {
  const first = await measure()
  if (first < limit) return first
  let most = -Infinity
  for (let n = 0; n < again && !(most >= limit); n++) most = Math.max(most, await measure())
  return most
}

/** The lowest of `times` measurements: for one with no limit of its own, or whose later ones jump as the first does. A list that only grows can hide in it. */
export async function leastOf(measure: () => number | Promise<number>, times = 5): Promise<number> {
  let least = Infinity
  for (let n = 0; n < times; n++) least = Math.min(least, await measure())
  return least
}
