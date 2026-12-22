/**
 * melodySync.ts: your own melodies on your other devices, so a chest locked on
 * a phone can be edited from a desktop, and heard there (plan of 2026-12-21).
 *
 * THE EVENT. NIP-78 app data, exactly as the hidden list, MINING's record and
 * the starred chunks are (lib/hidesRecord.ts): kind 30078, `d` =
 * `onosendai/melodies`, content `1:<wrapped>:<body>`, the body sealed under a
 * random record key and that key sealed from you to you by your signer. Only
 * the `d` tag is public. A record of its own: an older build could drop the
 * melodies if they sat inside one it already writes.
 *
 * WHAT IT HOLDS. Only what you made: each lock's key, salt, notes and rhythm.
 * Never one you played open on somebody else's chest. Grow-only, so two copies
 * merge by taking both.
 *
 * WHAT IT GIVES AWAY. That you have such a record, and when it was written:
 * nothing else. Its text is filled up to one size (RECORD_CHARS), so neither
 * the first melody nor the hundredth shows, nor how long one is. And it is
 * never written near the bag that got the lock, or anyone reading a relay
 * could put the two together: a new lock standing on the relays sets a time,
 * SOONEST_MS to LATEST_MS later at random, kept on this device. The next new
 * lock sets it again, and nothing is written within SOONEST_MS of making a
 * melody. Past due when the app is opened again, it goes within some minutes.
 * So your other device learns a tune hours later.
 *
 * WHEN. Nobody pays for it who has no melody lock on the relays. It is read
 * when one of your own melody chests or doors is looked at here and its notes
 * are not kept (recoverMelodies), and at the time above: read, laid together
 * with what this device keeps, and written when anything of yours is missing
 * from it. The same every day or two after that (CHECK_MS), so a copy that
 * lost something, to two devices writing at once or a relay that was away, is
 * put right by whichever device still has it. Never in LOCAL or during the
 * tutorial, nor while melody locks are off (store/melodySeal.ts
 * melodyGoesOut). Never written over a record that did not open. It is tried
 * again within the hour, RETRY_MS, or at CHECK_MS when it was the signer that
 * would not.
 *
 * A RELAY THAT DOES NOT ANSWER may hold what no other has, so nothing is
 * written until it does, for three days (SILENT_MS) with a failed try on each
 * of three at least (SILENT_DAYS): then it is gone on without, or one dead
 * relay in a list would end this for good. It is sent nothing either: a record
 * goes only to the relays whose own copy was just read, and it keeps what it
 * has. When it answers again, that is laid together with the rest, as every
 * copy any relay has always is, and it is given the result: nothing is
 * replaced by less. While none answers at all, nothing is written and no time
 * is counted.
 *
 * ITS LIMIT. One record holds some two hundred melodies. Past that the newest
 * are in it and the oldest are only on the devices that keep them (recordOf).
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import { normalizeURL } from 'nostr-tools/utils'
import { bytesToHex, hexToBytes, type NostrEvent } from '../lib/events'
import { fromBase64, MAX_SHARD_CHARS, newRecordKey, openShard, sealShard, shardContent, toBase64 } from '../lib/hidesRecord'
import { kvGet, kvSet } from '../lib/kvStore'
import { publishMany, queryEach, relaySet } from '../lib/relay'
import { commitMelodies, keptMelody, melodiesOf, melodiesText, mergeMelodies, readMelodies, type Melodies } from './melodyKept'
import { useCyberspace } from './useCyberspace'
import { isTestTune, melodyGoesOut, melodySealing } from './melodySeal'
import { useShards } from './useShards'
import { tutorialRunFor } from './useTutorial'

export const MELODIES_KIND = 30078
export const MELODIES_D = 'onosendai/melodies'
/** Every record's text is this long, whatever it holds. */
export const RECORD_CHARS = MAX_SHARD_CHARS
const MINUTE = 60_000
/** A read that found nothing new is not made again sooner than this. */
const READ_AGAIN_MS = MINUTE
const READ_WAIT_MS = 20_000
const SIGN_PATIENCE_MS = 120_000
/** After a new lock stands on the relays, its melody goes no sooner than this, and no later while the app is open. */
export const SOONEST_MS = 60 * MINUTE
export const LATEST_MS = 6 * 60 * MINUTE
/** Past due when the app is opened, or LIVE is on again. */
const OVERDUE_MS = [MINUTE / 2, 5 * MINUTE] as const
const RETRY_MS = [10 * MINUTE, 60 * MINUTE] as const
const CHECK_MS = [24 * 60 * MINUTE, 48 * 60 * MINUTE] as const
const DAY = 24 * 60 * MINUTE
/** How long a relay may fail to answer, and on how many different days it was tried at least, before it is gone on without. */
const SILENT_MS = 3 * DAY
const SILENT_DAYS = 3
const within = ([from, to]: readonly [number, number]): number => Math.round(from + Math.random() * (to - from))

/** Your own, the only ones that travel; the preview's test chest has no other device to go to. */
export function ownMelodies(all: Melodies): Melodies {
  return Object.fromEntries(Object.entries(all).filter(([, m]) => !!m.notes && !isTestTune(m.notes)))
}

const packed = (m: Melodies): string => toBase64(deflateSync(strToU8(melodiesText(m))))
/** These as a record's text, always RECORD_CHARS long, and which of them it holds: all, or the newest that fit. */
export function recordOf(all: Melodies): { text: string; holds: Melodies } {
  const newest = Object.entries(all).sort(([a, x], [b, y]) => y.at - x.at || (a < b ? -1 : 1))
  for (let n = newest.length; ;) {
    const holds = Object.fromEntries(newest.slice(0, n))
    const text = packed(holds)
    if (text.length <= RECORD_CHARS) return { text: text.padEnd(RECORD_CHARS), holds }
    n = Math.min(n - 1, Math.floor((n * RECORD_CHARS) / text.length))
  }
}
/** What a record's text holds. Throws when it cannot be read, a later version's too. */
export function decodeMelodies(text: string): Melodies {
  const all = readMelodies(strFromU8(inflateSync(fromBase64(text.trimEnd()))))
  if (!all) throw new Error('not a record this build reads')
  return ownMelodies(all)
}

/** The record key already unwrapped this visit, by its wrapped text: the signer is asked once, and once is a no. */
const keys = new Map<string, Uint8Array | null>()
const readAt = new Map<string, number>()
let running: Promise<unknown> = Promise.resolve()
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const next = running.then(work, work)
  running = next.catch(() => undefined)
  return next
}

/** The copies among these, each once, the newest first. */
const copiesIn = (events: readonly NostrEvent[], me: string): NostrEvent[] =>
  [...new Map(events.filter((e) => e.pubkey === me && e.kind === MELODIES_KIND && e.tags.some((t) => t[0] === 'd' && t[1] === MELODIES_D)).map((e) => [e.id, e])).values()].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))

const still = (me: string): boolean => useCyberspace.getState().identity.pubkey === me && useCyberspace.getState().live

/** What a read came to: every copy of the record, the newest first; the relays that answered, with the copies each has; and those that did not, one never asked for being hung among them. */
interface Asked { copies: NostrEvent[]; answered: Array<{ url: string; has: string[] }>; silent: string[] }
async function askRecord(me: string): Promise<Asked> {
  const answers = await queryEach({ kinds: [MELODIES_KIND], authors: [me], '#d': [MELODIES_D] }, READ_WAIT_MS, { written: true })
  const heard = new Map(answers.flatMap((a) => (a.outcome === 'answered' ? [[normalizeURL(a.url), a.events.map((e) => e.id)] as const] : [])))
  const relays = relaySet().map((url) => ({ url, has: heard.get(normalizeURL(url)) }))
  return {
    copies: copiesIn(answers.flatMap((a) => a.events), me),
    answered: relays.flatMap(({ url, has }) => (has ? [{ url, has }] : [])),
    silent: relays.filter((r) => !r.has).map((r) => r.url),
  }
}

/** The newest copy as it was signed, to those that answered without it. */
async function passOn(event: NostrEvent, { answered }: Asked): Promise<void> {
  const without = answered.filter((r) => !r.has.includes(event.id)).map((r) => r.url)
  if (without.length > 0) await publishMany(without, event)
}

/** Whether enough of them answered to write: all, or all but those silent for SILENT_MS by now. Keeps count of the silent ones. */
function heardEnough(me: string, { answered, silent }: Asked): boolean {
  if (answered.length === 0) return false
  const plan = planOf(me)
  const now = Date.now()
  const today = Math.floor(now / DAY)
  const count = Object.fromEntries(silent.map((url): [string, Silence] => {
    const was = plan?.silent[url]
    return [url, { since: was?.since ?? now, days: (was?.days ?? 0) + (was?.last === today ? 0 : 1), last: today }]
  }))
  if (plan) keepPlan(me, { ...plan, silent: count })
  return Object.values(count).every((s) => s.days >= SILENT_DAYS && now - s.since >= SILENT_MS)
}

interface OpenRecord { event: NostrEvent; wrapped: string; key: Uint8Array; melodies: Melodies }
/** A record opened, or null when it does not open here. */
async function openRecord(event: NostrEvent, me: string): Promise<OpenRecord | null> {
  const parts = shardContent(event.content)
  const open = useCyberspace.getState().selfCrypto().nip44Decrypt
  if (!parts || !open || !still(me)) return null
  try {
    if (!keys.has(parts.wrapped)) {
      keys.set(parts.wrapped, null)
      keys.set(parts.wrapped, hexToBytes(await open(parts.wrapped)))
    }
    const key = keys.get(parts.wrapped)
    return key ? { event, wrapped: parts.wrapped, key, melodies: decodeMelodies(openShard(parts.body, key)) } : null
  } catch {
    return null
  }
}

/** Your melodies from your other devices, kept here too. Quiet when there are none, or nobody answers. */
export function recoverMelodies(me: string): Promise<void> {
  return inTurn(async () => {
    if (!still(me) || Date.now() - (readAt.get(me) ?? 0) < READ_AGAIN_MS) return
    readAt.set(me, Date.now())
    for (const copy of (await askRecord(me)).copies) {
      const got = await openRecord(copy, me)
      if (got) await commitMelodies(me, got.melodies)
    }
  }).catch(() => undefined)
}

/** What a save came to: the record that holds everything of yours, or why there is none. */
type Saved = { id: string } | 'later' | 'signer'

/**
 * Your melodies to your other devices, whatever they hold already kept here.
 * `whole` is the record last seen to hold all of them: found again, nothing is
 * opened. `may` is asked before it begins and again before anything is sent.
 */
function save(me: string, whole: string, may: () => boolean): Promise<Saved> {
  return inTurn(async (): Promise<Saved> => {
    const ready = (): boolean => still(me) && melodySealing() && melodyGoesOut() && !tutorialRunFor(me) && may()
    if (!ready()) return 'later'
    const asked = await askRecord(me)
    if (!heardEnough(me, asked)) return 'later'
    if (asked.copies.length === 1 && asked.copies[0].id === whole) {
      await passOn(asked.copies[0], asked)
      return { id: whole }
    }
    const opened: OpenRecord[] = []
    for (const copy of asked.copies) {
      const one = await openRecord(copy, me)
      if (!one) return 'signer'
      opened.push(one)
    }
    const got = opened[0]
    const there = opened.reduce<Melodies>((all, one) => mergeMelodies(all, one.melodies), {})
    await commitMelodies(me, there)
    const { text, holds } = recordOf(ownMelodies(mergeMelodies(there, melodiesOf(me))))
    if (got && Object.keys(holds).every((lock) => got.melodies[lock])) {
      if (ready()) await passOn(got.event, asked)
      return { id: got.event.id }
    }
    if (Object.keys(holds).length === 0) return 'later'
    let event: NostrEvent
    try {
      // A signer without NIP-44 cannot make a first one: as one that refuses.
      const wrap = useCyberspace.getState().selfCrypto().nip44Encrypt
      const key = got?.key ?? newRecordKey()
      const wrapped = got?.wrapped ?? await wrap!(bytesToHex(key))
      if (!ready()) return 'later'
      keys.set(wrapped, key)
      event = await useCyberspace.getState().signEvent({ kind: MELODIES_KIND, created_at: Math.max(Math.floor(Date.now() / 1000), (got?.event.created_at ?? 0) + 1), tags: [['d', MELODIES_D]], content: sealShard(text, key, wrapped) }, SIGN_PATIENCE_MS)
    } catch {
      return 'signer'
    }
    if (event.pubkey !== me || !ready()) return 'later'
    return (await publishMany(asked.answered.map((r) => r.url), event)).ok ? { id: event.id } : 'later'
  }).catch(() => 'later' as const)
}

/** Save now, whatever the time: whether they are all there. The app never asks this by itself (startMelodySync). */
export async function saveMelodies(me: string): Promise<boolean> {
  return typeof await save(me, '', () => true) === 'object'
}

// ---- When --------------------------------------------------------------------

/** A relay that does not answer: when that began, unix ms; on how many different days it was tried since, and the last of them. */
interface Silence { since: number; days: number; last: number }
/** Kept on this device: the next time, the locks it was set for, the record last seen to hold everything, and the relays that do not answer. */
interface Plan { due: number; locks: string[]; id: string; silent: Record<string, Silence> }
const planKey = (me: string): string => `onosendai:melodies-out:${me}`
const silences = (raw: unknown): Record<string, Silence> => Object.fromEntries(Object.entries((raw ?? {}) as Record<string, Partial<Silence>>).flatMap(([url, s]) => (typeof s?.since === 'number' && typeof s.days === 'number' && typeof s.last === 'number' ? [[url, { since: s.since, days: s.days, last: s.last }]] : [])))
export function planOf(me: string): Plan | null {
  try {
    const p = JSON.parse(kvGet(planKey(me)) ?? 'null') as Partial<Plan> | null
    return p && typeof p.due === 'number' && Array.isArray(p.locks) ? { due: p.due, locks: p.locks.filter((l) => typeof l === 'string'), id: typeof p.id === 'string' ? p.id : '', silent: silences(p.silent) } : null
  } catch { return null }
}
const keepPlan = (me: string, plan: Plan): void => { try { kvSet(planKey(me), JSON.stringify(plan)) } catch { /* set again next time */ } }

/** Your melody locks standing on the relays whose notes are kept here. However one came to be there, its row says so. */
const standing = (me: string): string[] => useShards.getState().mine.flatMap((d) => (d.published && d.inner.pubkey === me && d.chest?.melody && keptMelody(me, d.chest.lockPubkey)?.notes ? [d.chest.lockPubkey] : []))
/** Whether a melody of yours was made a moment ago: its bag may be on its way out now. */
const justMade = (me: string): boolean => Object.values(ownMelodies(melodiesOf(me))).some((m) => m.at * 1000 > Date.now() - SOONEST_MS && m.at * 1000 <= Date.now() + MINUTE)

let timer: { me: string; due: number; stop: ReturnType<typeof setTimeout> } | null = null
const halt = (): void => { if (timer) clearTimeout(timer.stop); timer = null }

/** Set the time for what is new on the relays, and wait for it. */
function look(): void {
  const { identity: { pubkey: me }, live } = useCyberspace.getState()
  const locks = live && melodyGoesOut() ? standing(me) : []
  if (locks.length === 0) { halt(); return }
  let plan = planOf(me)
  if (!plan || locks.some((l) => !plan!.locks.includes(l))) {
    plan = { due: Date.now() + within([SOONEST_MS, LATEST_MS]), locks, id: '', silent: plan?.silent ?? {} }
    keepPlan(me, plan)
  }
  if (timer?.me === me && timer.due === plan.due) return
  halt()
  const left = plan.due - Date.now()
  timer = { me, due: plan.due, stop: setTimeout(() => { timer = null; void go(me) }, left > 0 ? left : within(OVERDUE_MS)) }
}

async function go(me: string): Promise<void> {
  const plan = planOf(me)
  // Put off by a new lock, or done by another tab.
  if (!still(me) || !plan || plan.due > Date.now()) { look(); return }
  const saved = await save(me, plan.id, () => !justMade(me) && (planOf(me)?.due ?? Infinity) <= Date.now())
  const now = planOf(me)
  // In LOCAL or as somebody else by now, it is still owed as it was.
  if (now && now.due === plan.due && still(me)) keepPlan(me, { ...now, due: Date.now() + within(saved === 'later' ? RETRY_MS : CHECK_MS), id: typeof saved === 'object' ? saved.id : now.id })
  look()
}

/** Keep the record while the app is open (App). Returns what stops it. */
export function startMelodySync(): () => void {
  const offs = [
    useShards.subscribe((s, was) => { if (s.mine !== was.mine) look() }),
    useCyberspace.subscribe((s, was) => { if (s.live !== was.live || s.identity.pubkey !== was.identity.pubkey) look() }),
  ]
  look()
  return () => { for (const off of offs) off(); halt() }
}

/** For tests. */
export function resetMelodySync(): void { keys.clear(); readAt.clear(); running = Promise.resolve(); halt() }
