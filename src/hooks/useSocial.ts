/**
 * useSocial: reactions on anything, and public comments on a chain action.
 *
 * Both read from this app's relays plus the author's read relays (inbox.ts),
 * which is where other clients send theirs, and publish to the same union
 * plus everyone tagged, so the author hears about it on whatever client they
 * use. Posting shows at once; a failed publish says so and changes nothing.
 */

import { useSpeakeasySource } from './useSpeakeasySource'
import { useCallback, useEffect, useState } from 'react'
import { threadUnder, type CommentParent } from '../lib/comments'
import type { NostrEvent } from '../lib/events'
import { publishTo, relaysFor } from '../lib/inbox'
import { onCanonicalSignIn, queryAny, queryAnyChecked, type ReadTrouble } from '../lib/relay'
import { actionCommentTemplate, deletedBy, groupReactions, reactionTemplate, unreactTemplate, REACTION_KIND, type ReactionGroup, type SocialTarget } from '../lib/social'
import { COMMENT_KIND } from '../lib/comments'
import { useCyberspace } from '../store/useCyberspace'
import type { CommentsState } from './useComments'
import { useMutes } from '../store/useMutes'
import { pruneThread, withoutMuted } from '../lib/muteList'
import { composedIn, failWords, mayGoHere, type WrittenIn } from '../lib/speakeasyRoute'
import { toastChipShown } from '../store/useToast'

const now = (): number => Math.floor(Date.now() / 1000)

export interface ReactionsState {
  groups: ReactionGroup[]
  loading: boolean
  busy: boolean
  error: string | null
  /** React with `content`, or take it back if you already reacted with it. */
  toggle: (content: string) => Promise<void>
}

/** Reactions to one event. `alsoTell` tags more people than its author (the hider of a shard hidden by reference). */
export function useReactions(target: SocialTarget | null, alsoTell: string[] = []): ReactionsState {
  const [events, setEvents] = useState<NostrEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = target?.id ?? null
  const author = target?.pubkey ?? null
  const address = target?.address ?? null
  // SPEAKEASY MODE: entering one, switching or EXIT reads them again, of the new source.
  const room = useSpeakeasySource()

  useEffect(() => {
    if (!id || !author) { setEvents([]); return }
    let alive = true
    setLoading(true); setError(null); setEvents([])
    void (async () => {
      try {
        const relays = await relaysFor([author])
        // By id, and by address for an addressable target (one tag filter each).
        const [byId, byAddress] = await Promise.all([
          queryAny(relays, { kinds: [REACTION_KIND], '#e': [id], limit: 500 }),
          address ? queryAny(relays, { kinds: [REACTION_KIND], '#a': [address], limit: 500 }) : Promise.resolve([]),
        ])
        const reactions = [...new Map([...byId, ...byAddress].map((r) => [r.id, r])).values()]
        const ids = reactions.map((r) => r.id)
        const deletions = ids.length ? await queryAny(relays, { kinds: [5], '#e': ids, limit: 500 }) : []
        if (alive) setEvents([...reactions, ...deletions])
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [id, author, address, room])

  const authorOf = new Map(events.filter((e) => e.kind === REACTION_KIND).map((e) => [e.id, e.pubkey]))
  // Nobody blocked is counted among who reacted (store/useMutes).
  const muted = useMutes((s) => s.muted)
  const me = useCyberspace((s) => s.identity.pubkey)
  const groups = id ? groupReactions(withoutMuted(events, muted, me), id, deletedBy(events, authorOf), address ?? undefined) : []

  const toggle = useCallback(async (content: string): Promise<void> => {
    if (!target) return
    const me = useCyberspace.getState().identity.pubkey
    setBusy(true); setError(null)
    try {
      const mine = groups.find((g) => g.content === content)?.ids.get(me)
      const template = mine ? unreactTemplate(mine, now()) : reactionTemplate(target, content, now(), alsoTell)
      const room = composedIn()
      const event = await useCyberspace.getState().signEvent(template)
      const result = await publishTo(event, [target.pubkey, ...alsoTell])
      if (!result.ok) { setError(failWords('Not published', result.reason, room)); return }
      setEvents((prev) => [...prev, event])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
    // groups is derived from events, which is in the closure through this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, events, alsoTell.join(',')])

  return { groups, loading, busy, error, toggle }
}

/** The public comments on one chain action, threaded, and posting one. */
export function useActionComments(action: SocialTarget | null): CommentsState {
  const [events, setEvents] = useState<NostrEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [trouble, setTrouble] = useState<ReadTrouble | null>(null)
  const [posting, setPosting] = useState(false)
  const [tick, setTick] = useState(0)
  const id = action?.id ?? null
  const author = action?.pubkey ?? null
  // An addressable thing (a published shard): its thread is its address, across its edits.
  const address = action?.address ?? null
  // SPEAKEASY MODE: entering one, switching or EXIT reads them again, of the new source.
  const room = useSpeakeasySource()

  useEffect(() => {
    if (!id || !author) { setEvents([]); return }
    let alive = true
    setLoading(true); setError(null); setEvents([])
    relaysFor([author])
      .then((relays) => queryAnyChecked(relays, address ? { kinds: [COMMENT_KIND], '#A': [address], limit: 500 } : { kinds: [COMMENT_KIND], '#E': [id], limit: 500 }))
      .then(({ events: found, trouble: why }) => { if (alive) { setEvents(found); setTrouble(why) } })
      .catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : String(err)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [id, author, address, tick, room])

  // Refused for want of AUTH: read again once the relay signs this visit in.
  useEffect(() => (trouble ? onCanonicalSignIn(() => setTick((t) => t + 1)) : undefined), [trouble])

  const post = useCallback(async (text: string, parent?: CommentParent, written?: WrittenIn): Promise<boolean> => {
    if (!action) return false
    setPosting(true); setError(null)
    try {
      // SPEAKEASY MODE: signed only where it was written (lib/speakeasyRoute.ts mayGoHere), looked at as the signer is asked.
      const may = mayGoHere(written)
      // Said by the toast; in the section's own line too when no toast chip is on screen (an item card open).
      if (!may.go) { if (!toastChipShown()) setError(`Not sent. ${may.words}.`); return false }
      const room = composedIn()
      const event = await useCyberspace.getState().signEvent(actionCommentTemplate(action, text, now(), parent))
      const result = await publishTo(event, [action.pubkey, ...(parent ? [parent.pubkey] : [])])
      if (!result.ok) { setError(failWords('Not published', result.reason, room)); return false }
      setEvents((prev) => [...prev, event])
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      setPosting(false)
    }
  }, [action])

  // A comment by someone blocked is not shown, nor others' replies under it; yours stay (store/useMutes).
  const muted = useMutes((s) => s.muted)
  const me = useCyberspace((s) => s.identity.pubkey)
  const comments = id ? pruneThread(address ? threadUnder(events, address, id, address, undefined, undefined, action?.kind) : threadUnder(events, id, id), muted, me) : []
  return { comments, loading, error, trouble, posting, post, refresh: () => setTick((t) => t + 1) }
}
