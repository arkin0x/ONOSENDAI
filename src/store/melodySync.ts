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
 * WHEN. Nobody pays for it who has no melody lock. It is read when one of your
 * own melody chests or doors is looked at here and its notes are not kept
 * (recoverMelodies), and read then written after you make one (saveMelodies).
 * Never in LOCAL. Never written over a record that did not open, or when the
 * relays could not say whether there is one. Not written at all until melody
 * locks may go to the relays (store/melodySeal.ts melodyGoesOut).
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import { bytesToHex, hexToBytes, type NostrEvent } from '../lib/events'
import { fromBase64, MAX_SHARD_CHARS, newRecordKey, openShard, sealShard, shardContent, toBase64 } from '../lib/hidesRecord'
import { publishMany, queryChecked, relaySet } from '../lib/relay'
import { commitMelodies, melodiesOf, mergeMelodies, parseMelodies, type Melodies } from './melodyKept'
import { useCyberspace } from './useCyberspace'
import { melodyGoesOut, melodySealing } from './melodySeal'
import { tutorialRunFor } from './useTutorial'

export const MELODIES_KIND = 30078
export const MELODIES_D = 'onosendai/melodies'
/** A read that found nothing new is not made again sooner than this. */
const READ_AGAIN_MS = 60_000
const SIGN_PATIENCE_MS = 120_000

/** Your own, the only ones that travel. */
export function ownMelodies(all: Melodies): Melodies {
  return Object.fromEntries(Object.entries(all).filter(([, m]) => !!m.notes))
}

export const encodeMelodies = (m: Melodies): string => toBase64(deflateSync(strToU8(JSON.stringify({ v: 1, m }))))
export const decodeMelodies = (text: string): Melodies => ownMelodies(parseMelodies(strFromU8(inflateSync(fromBase64(text)))))

/** The record key already unwrapped this visit, by its wrapped text: the signer is asked once. */
const keys = new Map<string, Uint8Array>()
const readAt = new Map<string, number>()
let running: Promise<void> = Promise.resolve()
const inTurn = (work: () => Promise<void>): Promise<void> => (running = running.then(work, work))

const newest = (events: readonly NostrEvent[], me: string): NostrEvent | null =>
  events.filter((e) => e.pubkey === me && e.kind === MELODIES_KIND && e.tags.some((t) => t[0] === 'd' && t[1] === MELODIES_D)).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))[0] ?? null

const still = (me: string): boolean => useCyberspace.getState().identity.pubkey === me && useCyberspace.getState().live

/** What the relays hold: the record opened, null when there is none, and `unread` when nobody can say. */
async function readRecord(me: string): Promise<{ event: NostrEvent; wrapped: string; key: Uint8Array; melodies: Melodies } | null | 'unread'> {
  const r = await queryChecked({ kinds: [MELODIES_KIND], authors: [me], '#d': [MELODIES_D] })
  const event = newest(r.events, me)
  if (!event) return r.trouble ? 'unread' : null
  const parts = shardContent(event.content)
  const open = useCyberspace.getState().selfCrypto().nip44Decrypt
  if (!parts || !open || !still(me)) return 'unread'
  try {
    let key = keys.get(parts.wrapped)
    if (!key) { key = hexToBytes(await open(parts.wrapped)); keys.set(parts.wrapped, key) }
    return { event, wrapped: parts.wrapped, key, melodies: decodeMelodies(openShard(parts.body, key)) }
  } catch {
    return 'unread'
  }
}

/** Your melodies from your other devices, kept here too. Quiet when there are none, or nobody answers. */
export function recoverMelodies(me: string): Promise<void> {
  return inTurn(async () => {
    if (!still(me) || Date.now() - (readAt.get(me) ?? 0) < READ_AGAIN_MS) return
    readAt.set(me, Date.now())
    const got = await readRecord(me).catch(() => 'unread' as const)
    if (got && got !== 'unread') await commitMelodies(me, got.melodies)
  }).catch(() => undefined)
}

/** Your melodies to your other devices, whatever they hold already kept. Whether they are there now. */
export function saveMelodies(me: string): Promise<boolean> {
  let saved = false
  return inTurn(async () => {
    if (!still(me) || !melodySealing() || !melodyGoesOut() || tutorialRunFor(me)) return
    const got = await readRecord(me)
    if (got === 'unread') return
    if (got) await commitMelodies(me, got.melodies)
    const all = ownMelodies(mergeMelodies(got?.melodies ?? {}, melodiesOf(me)))
    if (got && Object.keys(all).every((lock) => got.melodies[lock])) { saved = true; return }
    const text = encodeMelodies(all)
    const wrap = useCyberspace.getState().selfCrypto().nip44Encrypt
    if (text.length > MAX_SHARD_CHARS || (!got && !wrap)) return
    const key = got?.key ?? newRecordKey()
    const wrapped = got?.wrapped ?? await wrap!(bytesToHex(key))
    if (!still(me)) return
    keys.set(wrapped, key)
    const event = await useCyberspace.getState().signEvent({ kind: MELODIES_KIND, created_at: Math.max(Math.floor(Date.now() / 1000), (got?.event.created_at ?? 0) + 1), tags: [['d', MELODIES_D]], content: sealShard(text, key, wrapped) }, SIGN_PATIENCE_MS)
    if (event.pubkey !== me || !still(me)) return
    saved = (await publishMany(relaySet(), event)).ok
  }).then(() => saved, () => false)
}

/** For tests. */
export function resetMelodySync(): void { keys.clear(); readAt.clear(); running = Promise.resolve() }
