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
 * melodyGoesOut). Never written over a record that did not open, nor when any
 * relay it goes to did not answer the read: that one may hold a newer one. It
 * is tried again within the hour, RETRY_MS, or at CHECK_MS when it was the
 * signer that would not.
 *
 * ITS LIMIT. One record holds some two hundred melodies. Past that the newest
 * are in it and the oldest are only on the devices that keep them (recordOf).
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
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

const newest = (events: readonly NostrEvent[], me: string): NostrEvent | null =>
  events.filter((e) => e.pubkey === me && e.kind === MELODIES_KIND && e.tags.some((t) => t[0] === 'd' && t[1] === MELODIES_D)).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))[0] ?? null

const still = (me: string): boolean => useCyberspace.getState().identity.pubkey === me && useCyberspace.getState().live

/** The newest record on the relays, or null; and whether every relay it goes to answered. */
async function askRecord(me: string): Promise<{ event: NostrEvent | null; whole: boolean }> {
  const answers = await queryEach({ kinds: [MELODIES_KIND], authors: [me], '#d': [MELODIES_D] }, READ_WAIT_MS, { written: true })
  return { event: newest(answers.flatMap((a) => a.events), me), whole: answers.length > 0 && answers.every((a) => a.outcome === 'answered') }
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
    const { event } = await askRecord(me)
    const got = event && await openRecord(event, me)
    if (got) await commitMelodies(me, got.melodies)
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
    if (!asked.whole) return 'later'
    if (asked.event && asked.event.id === whole) return { id: whole }
    const got = asked.event && await openRecord(asked.event, me)
    if (asked.event && !got) return 'signer'
    if (got) await commitMelodies(me, got.melodies)
    const { text, holds } = recordOf(ownMelodies(mergeMelodies(got?.melodies ?? {}, melodiesOf(me))))
    if (got && Object.keys(holds).every((lock) => got.melodies[lock])) return { id: got.event.id }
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
    return (await publishMany(relaySet(), event)).ok ? { id: event.id } : 'later'
  }).catch(() => 'later' as const)
}

/** Save now, whatever the time: whether they are all there. The app never asks this by itself (startMelodySync). */
export async function saveMelodies(me: string): Promise<boolean> {
  return typeof await save(me, '', () => true) === 'object'
}

// ---- When --------------------------------------------------------------------

/** Kept on this device: the next time, the locks it was set for, and the record last seen to hold everything. */
interface Plan { due: number; locks: string[]; id: string }
const planKey = (me: string): string => `onosendai:melodies-out:${me}`
export function planOf(me: string): Plan | null {
  try {
    const p = JSON.parse(kvGet(planKey(me)) ?? 'null') as Partial<Plan> | null
    return p && typeof p.due === 'number' && Array.isArray(p.locks) ? { due: p.due, locks: p.locks.filter((l) => typeof l === 'string'), id: typeof p.id === 'string' ? p.id : '' } : null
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
    plan = { due: Date.now() + within([SOONEST_MS, LATEST_MS]), locks, id: '' }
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
