/**
 * count.ts - how many ships of a kind are yours.
 *
 * Never a number that is kept: it is worked out from names in the synced inventory's tools (lib/inventoryRecord.ts), one
 * for each thing that happened to a ship, each with its date. Two devices' records merge name by name, nothing is ever
 * taken out, and the same event seen twice has the same name, so every device that has read the same record counts the
 * same. An app that does not know a name keeps it and hands it on.
 *
 * | Name | What happened |
 * |---|---|
 * | `ship_<kind>` | the kind is yours: the date of the first one, on any device |
 * | `tank_<kind>_<12 hex>` | one was built (called after the tank of fuel a Glowcore ship's build brings, lib/ships/fuel.ts; every kind has it) |
 * | `left_<kind>_<12 hex>` | one was left somewhere |
 * | `back_<kind>_<12 hex>` | one left was taken back |
 * | `taken_<kind>_<12 hex>` | somebody else's was taken |
 *
 * Yours = built + taken + taken back - left. Nothing writes the last three yet; they are counted, so a version that will
 * write them and this one agree.
 *
 * A SHIP WITH NO NAME OF ITS OWN. `ship_<kind>` alone, or dated well before the first build's name, is one ship more: it
 * was built by a version that wrote no name for it. One that wrote the two a moment apart is one ship: SAME_BUILD_S.
 *
 * A ship a preview build granted has no name here at all, and is never counted.
 *
 * THE VOIDSIREN is counted the same way, under the kind `voidsiren` (owner, 2026-12-25: several, as ships;
 * lib/terrain/terrainDb.ts voidsirensHeld). It is no ship: nothing flies it, and its being yours at all is the tool
 * `voidsiren`, as before.
 */

/** How far apart one build's two names may be dated, seconds. */
export const SAME_BUILD_S = 60

const EVENT = /^(tank|left|back|taken)_([a-z][a-z0-9]*)_[0-9a-f]{12}$/
const KIND = /^ship_([a-z][a-z0-9]*)$/

/** Whether a tool of the record is one of the names above, of whatever kind. */
export const isShipName = (name: string): boolean => EVENT.test(name) || KIND.test(name)

/** The ships' names among a record's tools, or undefined with none. */
export function shipNamesOf(tools: Readonly<Record<string, number>> | undefined): Record<string, number> | undefined {
  let out: Record<string, number> | undefined
  for (const [k, t] of Object.entries(tools ?? {})) if (isShipName(k) && Number.isInteger(t) && t > 0) (out ??= {})[k] = t
  return out
}

/** The name one build goes by: the same build, the same name (`build` is its prize's own row: lib/blueprint/smashRun.ts). */
export function builtName(kind: string, build: string): string {
  // FNV-1a twice, from two starts: a name, not a secret.
  const hash = (seed: number): string => {
    let h = seed
    for (let i = 0; i < build.length; i++) { h ^= build.charCodeAt(i); h = Math.imul(h, 0x01000193) }
    return (h >>> 0).toString(16).padStart(8, '0')
  }
  return `tank_${kind}_${hash(0x811c9dc5)}${hash(0x9747b28c).slice(0, 4)}`
}

/** How many of `kind` were built, by its names. */
export function shipsBuilt(tools: Readonly<Record<string, number>>, kind: string): number {
  let n = 0, first = Infinity
  for (const [name, at] of Object.entries(tools)) {
    const m = EVENT.exec(name)
    if (m && m[1] === 'tank' && m[2] === kind) { n++; first = Math.min(first, at) }
  }
  const yours = tools[`ship_${kind}`]
  return yours !== undefined && yours < first - SAME_BUILD_S ? n + 1 : n
}

/** How many of `kind` are yours, by its names: never below 0. */
export function shipsOf(tools: Readonly<Record<string, number>>, kind: string): number {
  let n = shipsBuilt(tools, kind)
  for (const name of Object.keys(tools)) {
    const m = EVENT.exec(name)
    if (!m || m[2] !== kind) continue
    if (m[1] === 'left') n--; else if (m[1] !== 'tank') n++
  }
  return Math.max(0, n)
}

/** `names` with the build `build` of `kind` in them, at `at` (seconds); the same ones back when it is there already. `had`: one was yours before, of which `names` may have no date. */
export function withBuild(names: Readonly<Record<string, number>> | undefined, kind: string, build: string, at: number, had: boolean): Readonly<Record<string, number>> {
  const name = builtName(kind, build), yours = `ship_${kind}`
  if (names?.[name] !== undefined) return names
  return { ...names, [yours]: names?.[yours] ?? (had ? at - SAME_BUILD_S - 1 : at), [name]: at }
}
