/**
 * feats.ts - FEATS: the badges outside the milestone ladder (owner, 2026-12-21 and 2026-12-23's list: lifetime
 * counters, streaks and freak finds), pure. The table, what each counts, its tiers, and the record kept per identity on
 * the device (store/useFeats.ts). They sit in the Bag's BADGES under their own heading, with a violet frame where the
 * ladder's badges have gold (hud/FeatsPanel.tsx).
 *
 * | Feat | Counts | From |
 * |---|---|---|
 * | CLEAN SWEEP | chunks whose surveyed ground you mined out to the last block (a developed chunk never) | this record: `sweeps` |
 * | DOUBLE FIND | the most different rare blocks in the ground of one chunk you surveyed | this record: `double` |
 * | SALVO | missiles launched | MINING: `missiles` |
 * | COMPILED | blueprints compiled | MINING: `compiles` |
 * | HOT STREAK | new chunks surveyed one after another, each holding a rare block: the longest run | this record: `bestRun` |
 * | DEMOLITION | Quarry Charges that went off | this record: `blast0` + `blasts`; MINING's `charges` (placed) until one has gone off here |
 * | HOARD | blocks carried at one time: the most ever | this record: `hoard` |
 * | SURVEYOR | different chunks surveyed | MINING: `chunks` |
 * | DEEP DIG | blocks mined, by hand, smash and blast | MINING: `mined` + `smashed` + `quarried` |
 * | DAY AFTER DAY | the longest run of days with mining | MINING's longest streak |
 * | FULL BAND | how many of the seven rare blocks you have mined | MINING's count by kind |
 * | CHAIN | gibsons along one chain: the most this device has seen | this record: `chain` |
 *
 * A TIER ONCE REACHED STAYS, with the time it was first seen reached, whatever the number does later (blocks spent, a
 * streak broken). Every feat is checked every time, so a player whose lifetime numbers already pass a tier has it at
 * the first check.
 *
 * THIS RECORD'S NUMBERS are kept per identity on this device. Two copies of one identity's record (two tabs) become
 * one by the HIGHER value of each number, never their sum (mergeFeats). MINING's numbers follow the player between
 * devices as they always did (lib/miningRecord.ts).
 *
 * BETWEEN DEVICES the numbers ride in MINING's sealed record (ridersOf), written only when that record is written
 * anyway: the two counts (charges gone off, chunks swept) as this device's own counters there, which only it raises
 * and which add up across devices as MINING's do; the bests (the longest run, the double find, the most carried, the
 * longest chain) among its bests, where the larger stands. Where DEMOLITION starts is per device, beside its counts. A client that does not know
 * these names carries them through untouched (lib/miningRecord.ts: unknown counters and bests are kept and merged by
 * the larger). The run as it stands and which chunks were swept stay on the device.
 *
 * NOT CLAIMABLE YET: nothing here is sent anywhere, and there is no CLAIM. Only CHAIN could be checked by an issuer.
 */

/** This record's own numbers. */
export interface FeatNumbers {
  /** Chunks mined out to the last block of their ground. */
  sweeps: number
  /** The most different rare blocks in one surveyed chunk's ground. */
  double: number
  /** The run of new chunks holding a rare block, as it stands. */
  run: number
  /** The longest such run. */
  bestRun: number
  /** Where DEMOLITION starts on this device: the Quarry Charges placed ON IT before the first one counted going off here. Set once, then. */
  blast0: number
  /** Quarry Charges that went off since. */
  blasts: number
  /** The most blocks carried at one time. */
  hoard: number
  /** The most gibsons along one chain. */
  chain: number
}

export const NO_NUMBERS: FeatNumbers = { sweeps: 0, double: 0, run: 0, bestRun: 0, blast0: 0, blasts: 0, hoard: 0, chain: 0 }

/** What a feat's number is read from: this record's numbers, and what the client holds of the player's (store/useFeats.ts gatherFeatFacts). */
export interface FeatFacts {
  n: FeatNumbers
  /** Whether a Quarry Charge has been counted going off here (FeatProgress `begun`): until then DEMOLITION reads the charges placed. */
  begun: boolean
  /** The Quarry Charges placed on this device: what DEMOLITION reads here until one has gone off. Absent: all the charges placed (`stats`). */
  placedHere?: number
  /** What the player's other devices add to this device's own counts (elsewhereOf). Absent: nothing. */
  elsewhere?: { blasts: number; sweeps: number }
  /** MINING's totals over every device (lib/miningRecord.ts totalsOf `c`). */
  stats: Readonly<Record<string, number>>
  /** MINING's longest run of days. */
  streak: number
  /** How many of the seven rare blocks were ever mined. */
  rareKinds: number
}

export interface Feat {
  /** Kept on the device once a tier is earned: an id never changes meaning. */
  id: string
  title: string
  /** What counts, in a few plain words. */
  goal: string
  /** The number each tier is reached at, rising. One entry: a feat without tiers. */
  tiers: readonly number[]
  /** Its number now. */
  value: (f: FeatFacts) => number
}

const stat = (f: FeatFacts, name: string): number => f.stats[name] ?? 0

/** The feats, in the order BADGES lists them. */
export const FEATS: readonly Feat[] = [
  { id: 'clean-sweep', title: 'CLEAN SWEEP', goal: 'Mine every block out of a chunk.', tiers: [1, 5, 25], value: (f) => f.n.sweeps + (f.elsewhere?.sweeps ?? 0) },
  { id: 'double-find', title: 'DOUBLE FIND', goal: 'Survey a chunk that holds different rare blocks.', tiers: [2, 3], value: (f) => f.n.double },
  { id: 'salvo', title: 'SALVO', goal: 'Launch missiles.', tiers: [100, 1000, 10000, 100000], value: (f) => stat(f, 'missiles') },
  { id: 'compiled', title: 'COMPILED', goal: 'Compile blueprints.', tiers: [10, 100, 1000], value: (f) => stat(f, 'compiles') },
  { id: 'hot-streak', title: 'HOT STREAK', goal: 'Find a rare block in new chunks, one survey after another.', tiers: [2, 3], value: (f) => f.n.bestRun },
  { id: 'demolition', title: 'DEMOLITION', goal: 'Set off Quarry Charges.', tiers: [10, 100, 1000], value: (f) => (f.begun ? f.n.blast0 + f.n.blasts : (f.placedHere ?? stat(f, 'charges'))) + (f.elsewhere?.blasts ?? 0) },
  { id: 'hoard', title: 'HOARD', goal: 'Carry blocks, all at one time.', tiers: [10000, 100000, 1000000], value: (f) => f.n.hoard },
  { id: 'surveyor', title: 'SURVEYOR', goal: 'Survey new chunks.', tiers: [100, 1000, 10000], value: (f) => stat(f, 'chunks') },
  { id: 'deep-dig', title: 'DEEP DIG', goal: 'Mine blocks.', tiers: [10000, 100000, 1000000], value: (f) => stat(f, 'mined') + stat(f, 'smashed') + stat(f, 'quarried') },
  { id: 'daily', title: 'DAY AFTER DAY', goal: 'Mine on days in a row.', tiers: [7, 30, 100], value: (f) => f.streak },
  { id: 'full-band', title: 'FULL BAND', goal: 'Mine one of each rare block.', tiers: [7], value: (f) => f.rareKinds },
  { id: 'chain', title: 'CHAIN', goal: 'Travel gibsons along one chain.', tiers: [20, 200, 2000], value: (f) => Math.floor(f.n.chain) },
]

/** How many of `feat`'s tiers `value` reaches: 0 for none. */
export function tierOf(feat: Feat, value: number): number {
  let t = 0
  for (const min of feat.tiers) if (value >= min) t++; else break
  return t
}

/** A tier's key in the record: `<feat>:<tier>`, tiers from 1. */
export const tierKey = (id: string, tier: number): string => `${id}:${tier}`

/** What one identity holds of the feats, kept on the device. Times are unix seconds. */
export interface FeatProgress {
  n: FeatNumbers
  /** When `run` last changed, ms: of two copies, the later one's run stands. */
  runAt: number
  /** Whether a charge has been counted going off here: DEMOLITION's start (`blast0`) is fixed, and it no longer reads the charges placed. */
  begun: boolean
  /** Chunks already counted as swept, by a short hash of their key: each counts once. */
  swept: readonly string[]
  /**
   * Chunks swept under an earlier device id of this device's (onDevice), by the same hash: counted under that id, which
   * MINING's record still adds as another device's, so never counted again here. Absent when there are none.
   */
  gone?: readonly string[]
  /** Each tier earned, by tierKey, with when it was first seen reached. */
  earned: Readonly<Record<string, number>>
  /** When BADGES was last seen: a tier earned after it puts the dot on the Bag's BADGES button. */
  seen: number
  /**
   * The device id in MINING's record that this device's own counts (`blasts`, `sweeps`, `blast0`, `begun`, `swept`)
   * are written under (ridersOf). Absent until first written. When MINING gives this device a new id, the old id's
   * counts are still in the record and are added from there, so here they start again (onDevice).
   */
  dev?: string
}

export const NO_FEATS: FeatProgress = { n: NO_NUMBERS, runAt: 0, begun: false, swept: [], earned: {}, seen: 0 }

/** The most swept chunks remembered: the newest stay (the count itself is kept apart and never falls). */
export const MAX_SWEPT = 4000

/** The tiers of `feat` earned in `p`: 0 for none. A tier counts only with every tier under it. */
export function earnedTier(feat: Feat, p: FeatProgress): number {
  let t = 0
  while (t < feat.tiers.length && p.earned[tierKey(feat.id, t + 1)] !== undefined) t++
  return t
}

/**
 * `p` with every tier `facts` reach now counted, at `now` (unix seconds), and the keys newly earned in table order.
 * The same object back when nothing is new.
 */
export function evaluateFeats(feats: readonly Feat[], p: FeatProgress, facts: FeatFacts, now: number): { progress: FeatProgress; fresh: string[] } {
  const fresh: string[] = []
  for (const feat of feats) {
    const reached = tierOf(feat, feat.value(facts))
    for (let t = 1; t <= reached; t++) if (p.earned[tierKey(feat.id, t)] === undefined) fresh.push(tierKey(feat.id, t))
  }
  if (fresh.length === 0) return { progress: p, fresh }
  const earned = { ...p.earned }
  for (const k of fresh) earned[k] = now
  return { progress: { ...p, earned }, fresh }
}

/** How many feats have at least their first tier. */
export const featsEarned = (feats: readonly Feat[], p: FeatProgress): number => feats.filter((f) => earnedTier(f, p) > 0).length

/** Whether a tier was earned since BADGES was last seen. */
export function featsUnseen(p: FeatProgress): boolean {
  return Object.values(p.earned).some((at) => at > p.seen)
}

/** When `feat`'s highest earned tier was earned, or undefined. */
export function earnedAt(feat: Feat, p: FeatProgress): number | undefined {
  const t = earnedTier(feat, p)
  return t > 0 ? p.earned[tierKey(feat.id, t)] : undefined
}

// -- the events that move this record's numbers --------------------------------

/** A survey of a chunk with `rare` different rare blocks in its ground; `fresh` when the chunk was never surveyed before. */
export function afterSurvey(p: FeatProgress, rare: number, fresh: boolean, nowMs: number): FeatProgress {
  const double = Math.max(p.n.double, rare >= 2 ? rare : 0)
  // A chunk surveyed before neither feeds the run nor breaks it.
  if (!fresh) return double === p.n.double ? p : { ...p, n: { ...p.n, double } }
  const run = rare > 0 ? p.n.run + 1 : 0
  return { ...p, runAt: Math.max(nowMs, p.runAt + 1), n: { ...p.n, double, run, bestRun: Math.max(p.n.bestRun, run) } }
}

/**
 * A Quarry Charge went off. The first time, the count's start is fixed: the charges ever placed (`placed`, this one
 * included) less this one and less the `burning` ones still to go off, each of which is counted when it does.
 */
export function afterBlast(p: FeatProgress, placed: number, burning = 0): FeatProgress {
  const blast0 = p.begun ? p.n.blast0 : Math.max(placed - 1 - Math.max(0, burning), 0)
  return { ...p, begun: true, n: { ...p.n, blast0, blasts: p.n.blasts + 1 } }
}

/** The chunk named by `hash` was mined out. Counted once. */
export function afterSweep(p: FeatProgress, hash: string): FeatProgress {
  if (!hash || p.swept.includes(hash) || p.gone?.includes(hash)) return p
  return { ...p, swept: [...p.swept, hash].slice(-MAX_SWEPT), n: { ...p.n, sweeps: p.n.sweeps + 1 } }
}

/** What is held now, read into the high marks: blocks carried and gibsons along the chain. */
export function withMarks(p: FeatProgress, now: { carried: number; chain: number }): FeatProgress {
  const hoard = Math.max(p.n.hoard, Math.floor(now.carried) || 0)
  const chain = Math.max(p.n.chain, now.chain || 0)
  if (hoard === p.n.hoard && chain === p.n.chain) return p
  return { ...p, n: { ...p.n, hoard, chain } }
}

const count = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)

// -- between devices: the names in MINING's record -----------------------------------

/**
 * This device's own counters in MINING's record: a charge gone off, a chunk swept, and where its DEMOLITION starts
 * (`from`: the start plus one, so a start of 0 is still written; set once). Only this device raises them. The start
 * is per device, from that device's own charges, so no order of release or sync lets two devices count one charge.
 */
export const RIDE_COUNTS = { blasts: 'blasts', sweeps: 'sweeps', from: 'blastFrom' } as const
/** The bests in MINING's record, where the larger stands. */
export const RIDE_BESTS = { run: 'featRun', double: 'featDouble', hoard: 'featHoard', chain: 'featChain' } as const

/** What rides in MINING's record for `p`: whole numbers, a zero left out. */
export function ridersOf(p: FeatProgress): { c: Record<string, number>; best: Record<string, number> } {
  const c: Record<string, number> = {}
  const best: Record<string, number> = {}
  const put = (o: Record<string, number>, name: string, n: number): void => { const v = Math.floor(n); if (Number.isSafeInteger(v) && v > 0) o[name] = v }
  put(c, RIDE_COUNTS.blasts, p.n.blasts)
  put(c, RIDE_COUNTS.sweeps, p.n.sweeps)
  put(best, RIDE_BESTS.run, p.n.bestRun)
  put(best, RIDE_BESTS.double, p.n.double)
  put(best, RIDE_BESTS.hoard, p.n.hoard)
  put(best, RIDE_BESTS.chain, p.n.chain)
  if (p.begun) put(c, RIDE_COUNTS.from, p.n.blast0 + 1)
  return { c, best }
}

/**
 * `p` with what MINING's record holds read in, each by the higher value: the bests (from any device), and this
 * device's own two counts as the record has them (`own`), so a device whose FEATS record was lost counts on from what
 * it had written. The same object back when nothing is higher.
 */
export function adoptRiders(p: FeatProgress, best: Readonly<Record<string, number | undefined>>, own: Readonly<Record<string, number | undefined>> = {}): FeatProgress {
  const at = (o: Readonly<Record<string, number | undefined>>, name: string): number => count(o[name])
  const n: FeatNumbers = {
    ...p.n,
    bestRun: Math.max(p.n.bestRun, at(best, RIDE_BESTS.run)),
    double: Math.max(p.n.double, at(best, RIDE_BESTS.double)),
    hoard: Math.max(p.n.hoard, at(best, RIDE_BESTS.hoard)),
    chain: Math.max(p.n.chain, at(best, RIDE_BESTS.chain)),
    blasts: Math.max(p.n.blasts, at(own, RIDE_COUNTS.blasts)),
    sweeps: Math.max(p.n.sweeps, at(own, RIDE_COUNTS.sweeps)),
  }
  const from = at(own, RIDE_COUNTS.from)
  const begun = p.begun || from > 0
  if (from > 0) n.blast0 = p.begun ? Math.max(p.n.blast0, from - 1) : from - 1
  const same = begun === p.begun && (Object.keys(n) as Array<keyof FeatNumbers>).every((k) => n[k] === p.n[k])
  return same ? p : { ...p, begun, n }
}

/**
 * `p` as the record of the device MINING knows as `device`: marked with it the first time; and when it was another
 * id's, this device's own counts start again (the old id's are still in MINING's record and are added from there as
 * another device's, so keeping them here would count them twice, for good). Bests and tiers stay.
 */
export function onDevice(p: FeatProgress, device: string): FeatProgress {
  if (!device || p.dev === device) return p
  if (!p.dev) return { ...p, dev: device }
  // The chunks swept under the old id are kept apart (`gone`): a chunk still counts once, whichever id counted it.
  const gone = [...new Set([...(p.gone ?? []), ...p.swept])].slice(-MAX_SWEPT)
  return { ...p, dev: device, begun: false, swept: [], ...(gone.length ? { gone } : {}), n: { ...p.n, blasts: 0, sweeps: 0, blast0: 0 } }
}

/** What the player's other devices counted: every device's two counts in MINING's record but `ownId`'s. */
export function elsewhereOf(devices: Readonly<Record<string, { c: Readonly<Record<string, number | undefined>> }>>, ownId: string): { blasts: number; sweeps: number } {
  let blasts = 0
  let sweeps = 0
  for (const [id, d] of Object.entries(devices)) {
    if (id === ownId) continue
    // A device that counts its own: its start and what went off since. One that does not yet: the charges it placed.
    const from = count(d.c[RIDE_COUNTS.from])
    blasts += from > 0 ? from - 1 + count(d.c[RIDE_COUNTS.blasts]) : count(d.c.charges)
    sweeps += count(d.c[RIDE_COUNTS.sweeps])
  }
  return { blasts, sweeps }
}

// -- kept, read back, merged -----------------------------------------------------

/** A stored record read back: anything not in its shape is read as nothing, and unknown fields are dropped. */
export function readFeats(raw: string | null): FeatProgress {
  if (!raw) return NO_FEATS
  let v: unknown
  try { v = JSON.parse(raw) } catch { return NO_FEATS }
  if (!v || typeof v !== 'object') return NO_FEATS
  const o = v as Record<string, unknown>
  const src = (o.n && typeof o.n === 'object' ? o.n : {}) as Record<string, unknown>
  const n: FeatNumbers = { ...NO_NUMBERS }
  for (const k of Object.keys(NO_NUMBERS) as Array<keyof FeatNumbers>) n[k] = k === 'chain' ? count(src[k]) : Math.floor(count(src[k]))
  const earned: Record<string, number> = {}
  if (o.earned && typeof o.earned === 'object') for (const [k, t] of Object.entries(o.earned as Record<string, unknown>)) if (count(t) > 0) earned[k] = Math.floor(count(t))
  const hashes = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 64))].slice(-MAX_SWEPT) : [])
  const swept = hashes(o.swept)
  const gone = hashes(o.gone)
  const dev = typeof o.dev === 'string' && /^[0-9a-f]{16}$/.test(o.dev) ? { dev: o.dev } : {}
  return { n, runAt: count(o.runAt), begun: o.begun === true, swept, ...(gone.length ? { gone } : {}), earned, seen: Math.floor(count(o.seen)), ...dev }
}

/** A record as it is stored. */
export function writeFeats(p: FeatProgress): string {
  return JSON.stringify({ v: 1, n: p.n, runAt: p.runAt, begun: p.begun, swept: p.swept, ...(p.gone?.length ? { gone: p.gone } : {}), earned: p.earned, seen: p.seen, ...(p.dev ? { dev: p.dev } : {}) })
}

/**
 * Two records of one identity as one (another tab wrote while this one was open): each number by the higher value,
 * never the sum; the run as it stands from whichever changed it last; every swept chunk of either; every tier earned in
 * either, at the earlier time; the later panel view.
 */
export function mergeFeats(a: FeatProgress, b: FeatProgress, own = ''): FeatProgress {
  // Two copies written under different device ids: this device's own counts are not one number seen twice. Those of
  // the copy under this device's id now (`own`) stand, or the first's; everything else merges as ever.
  if (a.dev && b.dev && a.dev !== b.dev) {
    const [mine, other] = b.dev === own ? [b, a] : [a, b]
    return mergeFeats(mine, onDevice(other, mine.dev!), own)
  }
  const dev = a.dev ?? b.dev
  const n: FeatNumbers = { ...NO_NUMBERS }
  for (const k of Object.keys(NO_NUMBERS) as Array<keyof FeatNumbers>) n[k] = Math.max(a.n[k], b.n[k])
  n.run = a.runAt >= b.runAt ? a.n.run : b.n.run
  const swept = [...new Set([...a.swept, ...b.swept])].slice(-MAX_SWEPT)
  const gone = [...new Set([...(a.gone ?? []), ...(b.gone ?? [])])].slice(-MAX_SWEPT)
  // Each chunk known was counted once, so the count is never under how many are known.
  n.sweeps = Math.max(n.sweeps, swept.length)
  const earned: Record<string, number> = { ...a.earned }
  for (const [k, t] of Object.entries(b.earned)) earned[k] = earned[k] === undefined ? t : Math.min(earned[k], t)
  return { n, runAt: Math.max(a.runAt, b.runAt), begun: a.begun || b.begun, swept, ...(gone.length ? { gone } : {}), earned, seen: Math.max(a.seen, b.seen), ...(dev ? { dev } : {}) }
}
