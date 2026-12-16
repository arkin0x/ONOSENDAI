/**
 * useComments: the comments on one hidden item, and posting one.
 *
 * Fetched once per subject from the app's relays (every comment on the
 * bag, threaded to this item), opened with the key that opened the bag: the
 * bag's region key, or in a room the room key (DECK-0006). Every bag this
 * device hid or found holds that key (`bagKeyHex`), so nothing is computed.
 * A subject without it takes a key held here that fits the bag (its lookup
 * id is sha256 of the key: store/bagKeys); only one with none has the region
 * key derived from where the bag is, used only when it fits the bag (a
 * thing in a room never gets the region key around it). Derived in the
 * region worker and never during render (a key at height 20 froze the page
 * for seconds; above 20 cyberspace-core refuses and the card crashed,
 * 2026-11-09), and only up to this machine's limit: above it, or when no key
 * fits, the section says COMMENTS UNAVAILABLE.
 * Posted by sealing the words under that key, signing the kind 1111 with the
 * active signer and publishing it to the same relays. A posted comment is
 * shown at once; a failed publish says so and keeps the text.
 */

import { useSpeakeasySource } from './useSpeakeasySource'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { MAX_COMMENT_LENGTH, commentsFilter, itemParent, openComments, sealedComment, threadComments, type Comment, type CommentParent, type CommentSubject } from '../lib/comments'
import { hexToBytes, type NostrEvent } from '../lib/events'
import { onCanonicalSignIn, publish, queryChecked, type ReadTrouble } from '../lib/relay'
import { regionKeyOffThread } from '../lib/regionKeyOffThread'
import { localKeyCeiling } from '../lib/deployPlan'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { pruneThread } from '../lib/muteList'
import { bagKeyFor } from '../store/bagKeys'
import { composedIn, failWords, mayGoHere, type WrittenIn } from '../lib/speakeasyRoute'
import { toastChipShown } from '../store/useToast'

export interface CommentsState {
  comments: Comment[]
  loading: boolean
  error: string | null
  /** Why the canonical relay gave the last read nothing, if it did not answer (it is not "no comments"). */
  trouble: ReadTrouble | null
  posting: boolean
  /**
   * No key can be had for these comments: the bag's key is not held here and
   * its height is above what this machine computes. Absent for public comments.
   */
  unavailable?: boolean
  /**
   * Post a comment on the item, or a reply to one of its comments. Resolves true when a relay accepted it.
   * `written`: where the text was written (hud/Comments.tsx; lib/speakeasyRoute.ts WrittenIn): signed only there.
   */
  post: (text: string, parent?: CommentParent, written?: WrittenIn) => Promise<boolean>
  refresh: () => void
}

/** Said when the identity changed while a comment was sealed: nothing was signed or posted. */
const COMMENT_SWITCHED = 'You switched identity while this comment was being sealed, so it was not posted. Post it again as the identity signed in now.'

export function useComments(subject: CommentSubject | null): CommentsState {
  const [events, setEvents] = useState<NostrEvent[]>([])
  const [opened, setOpened] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [trouble, setTrouble] = useState<ReadTrouble | null>(null)
  const [posting, setPosting] = useState(false)
  const [tick, setTick] = useState(0)
  const key = subject ? `${subject.author}:${subject.lookupId}:${subject.itemId}` : null
  // The key that opened the bag, held by every bag hidden or found here
  // (the region key, or in a room the room key): read, never computed. A
  // subject that does not carry it (a key item in ITEMS, a thing out of a
  // chest) looks for one held here that fits the bag (store/bagKeys).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // Looked for again on REFRESH, so a key that came after the card opened is picked up.
  const looked = useMemo(() => (subject && !subject.bagKeyHex ? bagKeyFor(subject.lookupId) : undefined), [key, subject?.bagKeyHex, tick])
  const heldHex = subject?.bagKeyHex ?? looked
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const held = useMemo(() => (heldHex ? hexToBytes(heldHex) : null), [key, heldHex])
  // Not held, and above what this machine computes: no key to be had. Cheap to
  // tell, so it is told in render; the key itself never is.
  const unavailable = !!subject && !held && subject.height > Math.min(MAX_COMPUTE_HEIGHT, localKeyCeiling())
  // Not held but within reach: derived in the region worker, once per subject.
  const [derived, setDerived] = useState<{ key: string; regionKey: Uint8Array | null } | null>(null)
  useEffect(() => {
    if (!subject || held || unavailable) return
    let alive = true
    // A refusal thrown before the promise (no Worker, computed inline) reads as a rejection.
    Promise.resolve()
      .then(() => regionKeyOffThread(subject.at, subject.height, MAX_COMPUTE_HEIGHT))
      // Only a key that fits the bag (its lookup id is sha256 of the key): a
      // thing in a room is sealed to the room key, and the region key around
      // it must never seal or open its comments (DECK-0006). No fit, no key.
      .then((rk) => { if (alive) setDerived({ key: key!, regionKey: rk.key && rk.lookupId?.toLowerCase() === subject.lookupId.toLowerCase() ? rk.key : null }) })
      .catch(() => { if (alive) setDerived({ key: key!, regionKey: null }) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, held, unavailable])
  const regionKey = held ?? (derived && derived.key === key ? derived.regionKey : null)
  // Derived and still refused (the worker failed): no key, as above the limit.
  const failed = !held && !!derived && derived.key === key && !derived.regionKey
  const waiting = !!subject && !regionKey && !unavailable && !failed
  const room = useSpeakeasySource()

  useEffect(() => {
    if (!subject || !regionKey) return
    let alive = true
    setLoading(true); setError(null); setEvents([]); setOpened(new Map())
    queryChecked(commentsFilter(subject))
      .then(async ({ events: found, trouble: why }) => { const words = await openComments(found, regionKey); if (alive) { setEvents(found); setOpened(words); setTrouble(why) } })
      .catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : String(err)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // SPEAKEASY MODE: entering one, switching or EXIT reads the thread again, of the new source.
  }, [key, tick, regionKey, room])

  // Refused for want of AUTH: read again once the relay signs this visit in.
  useEffect(() => (trouble ? onCanonicalSignIn(() => setTick((t) => t + 1)) : undefined), [trouble])

  const post = useCallback(async (text: string, parent?: CommentParent, written?: WrittenIn): Promise<boolean> => {
    if (!subject || !regionKey) return false
    setPosting(true); setError(null)
    // Who wrote it. Sealing takes a moment, and the comment is signed by
    // whoever is signed in once it is sealed: a switch meanwhile signed and
    // published as the new identity what was written as the old one. Looked
    // at before the signer is asked (identity-switch audit, 2026-11-19).
    const author = useCyberspace.getState().identity.pubkey
    try {
      const body = text.trim().slice(0, MAX_COMMENT_LENGTH)
      const template = await sealedComment(subject, parent ?? itemParent(subject), body, Math.floor(Date.now() / 1000), regionKey)
      if (useCyberspace.getState().identity.pubkey !== author) { setError(COMMENT_SWITCHED); return false }
      // SPEAKEASY MODE: where it was written (the box's, taken when typing began), looked at again once it is sealed,
      // before the signer is asked: a quiet return or a switch while it was sealed sends nothing (mayGoHere).
      const may = mayGoHere(written)
      // Said by the toast; in the section's own line too when no toast chip is on screen (an item card open).
      if (!may.go) { if (!toastChipShown()) setError(`Not sent. ${may.words}.`); return false }
      const room = composedIn()
      const event = await useCyberspace.getState().signEvent(template)
      // And once the signature is back: an extension or a bunker can answer
      // for the old identity after the switch, and published then, the old
      // identity's comment went out over relays signed in as the new one.
      if (useCyberspace.getState().identity.pubkey !== author) { setError(COMMENT_SWITCHED); return false }
      const result = await publish(event)
      if (!result.ok) { setError(failWords('Not published', result.reason, room)); return false }
      setEvents((prev) => [...prev, event])
      setOpened((prev) => new Map(prev).set(event.id, body))
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      setPosting(false)
    }
  }, [subject, regionKey])

  // A comment by someone blocked is not shown, nor others' replies under it; yours stay (store/useMutes).
  const muted = useMutes((s) => s.muted)
  const me = useCyberspace((s) => s.identity.pubkey)
  const comments = subject ? pruneThread(threadComments(events, subject, opened), muted, me) : []
  return { comments, loading: loading || waiting, error, trouble, posting, unavailable: unavailable || failed, post, refresh: () => setTick((t) => t + 1) }
}
