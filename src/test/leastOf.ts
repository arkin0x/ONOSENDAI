/**
 * leastOf.ts - a measurement of memory taken several times, and the lowest of them, for the tests that hold a frame or a
 * step to making nothing.
 *
 * What is measured only ever comes out too high: V8 may still be putting its own work, the compile of the code just warmed
 * up among it, inside the first measurement, the more so with the machine busy. Sixty fresh runs of two such tests on
 * GitHub's runners: the first measurement of ten thousand substeps was under 3 KB in 58 of them, 31 and 76 KB in two, on
 * a limit of 64, and no later one passed 11. Memory made by the code itself is made every time, so it is in the lowest too.
 */

/** The lowest of up to `times` measurements; no more are taken once one is under `limit`, which settles it. */
export async function leastOf(measure: () => number | Promise<number>, limit = -Infinity, times = 5): Promise<number> {
  let least = Infinity
  for (let n = 0; n < times && !(least < limit); n++) least = Math.min(least, await measure())
  return least
}
