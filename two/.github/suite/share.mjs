// Shares the test files out over the shards by the time each takes (times.json, written by times.mjs).
// Every shard works this out for itself from the same list, so each file is in exactly one of them.

/** How long a file takes, in ms. One that is not listed, a new one or a quick one, counts as the average of the quick ones. */
export const weigher = (times) => (file) => times.files[file] ?? times.others

/** `files` in `of` lists: the longest first, each to the shard with the least so far. */
export function share(files, weigh, of) {
  const shards = Array.from({ length: of }, () => ({ ms: 0, files: [] }))
  const order = [...new Set(files)].sort((a, b) => weigh(b) - weigh(a) || (a < b ? -1 : 1))
  for (const file of order) {
    const least = shards.reduce((a, b) => (b.ms < a.ms ? b : a))
    least.ms += weigh(file)
    least.files.push(file)
  }
  return shards.map((s) => s.files)
}
