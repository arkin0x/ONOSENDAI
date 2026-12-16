/**
 * Comments.tsx: the comment section under a hidden shard or message.
 *
 * NIP-22 comments, threaded: each answers the item or another comment, and
 * the person answered is `p`-tagged, so their client tells them. The list
 * and a composer; REPLY opens a composer under a comment. The words are
 * sealed to the place like the item (FF-1 derived-key events under the bag's
 * region key): here they read as words, elsewhere as an invitation to come
 * and find them. A comment this client could not open shows the placeholder.
 *
 * ActionComments is the same section for a chain action (social.ts): public
 * words, since the action they answer is public.
 */

import { BackupTrouble, RelayTrouble } from './RelayTrouble'
import { useRef, useState } from 'react'
import { mayGoHere, noteWritten, type WrittenIn } from '../lib/speakeasyRoute'
import { useUntil } from './useHeldNow'
import { BRIEF_TOAST_MS } from '../store/useToast'
import { nip19 } from 'nostr-tools'
import { MAX_COMMENT_LENGTH, commentParent, countComments, type Comment, type CommentParent, type CommentSubject } from '../lib/comments'
import { formatAgo, formatStamp } from '../lib/time'
import { useComments, type CommentsState } from '../hooks/useComments'
import { useActionComments } from '../hooks/useSocial'
import type { SocialTarget } from '../lib/social'
import { useProfile } from '../hooks/useProfile'
import { profileLabel } from '../store/useProfiles'
import { useCyberspace } from '../store/useCyberspace'
import { Explanation } from './Explanation'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { useLandOn } from '../store/useModalFocus'
import { CyberspaceLinkText } from './CyberspaceLinkText'

function Composer({ placeholder, busy, onPost, onCancel }: { placeholder: string; busy: boolean; onPost: (text: string, written: WrittenIn) => Promise<boolean>; onCancel?: () => void }): JSX.Element {
  const [text, setText] = useState('')
  // SPEAKEASY MODE: where the comment was written, taken when typing begins and tied to a speakeasy by any edit made in
  // one (lib/speakeasyRoute.ts noteWritten). ONE WAY (mayGoHere): written inside a speakeasy, it is posted only there,
  // however often POST is pressed; only emptying the box lets it go anywhere else. Written outside and not edited
  // inside, it is held once and may go in on a later POST. The post itself looks again once the comment is sealed,
  // before the signer is asked (hooks/useComments.ts). As the chat's line.
  const room = useRef<WrittenIn>(undefined)
  // Why it was held, said once, in the section's own line (not the toast): a comment section is often under a modal
  // (an action, a key item) that covers the toast chip. POST waits while it is fresh, so a double tap posts nothing.
  const [heldWhy, setHeldWhy] = useState<{ words: string; until: number } | null>(null)
  const held = useUntil(heldWhy?.until ?? 0)
  const type = (next: string): void => {
    room.current = noteWritten(room.current, next)
    setHeldWhy(null)
    setText(next)
  }
  const send = async (): Promise<void> => {
    if (heldWhy && Date.now() < heldWhy.until) return
    const may = mayGoHere(room.current, { toast: false })
    if (!may.go) {
      room.current = may.written
      setHeldWhy({ words: `Not sent. ${may.words}.`, until: Date.now() + BRIEF_TOAST_MS })
      return
    }
    setHeldWhy(null)
    if (await onPost(text, room.current)) { room.current = undefined; setText(''); onCancel?.() }
  }
  return (
    <div className="comments__form">
      <textarea
        className="comments__input"
        value={text}
        maxLength={MAX_COMMENT_LENGTH}
        placeholder={placeholder}
        rows={2}
        disabled={busy}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat) void send() }}
      />
      <div className="comments__row">
        {onCancel && <button className="secret__act" onClick={onCancel} disabled={busy}>CANCEL</button>}
        <button className="secret__act comments__post" onClick={() => void send()} disabled={busy || !text.trim() || held}>{busy ? 'POSTING…' : 'POST'}</button>
      </div>
      {heldWhy && <p className="comments__error">{heldWhy.words}</p>}
    </div>
  )
}

function Author({ pubkey, mine }: { pubkey: string; mine: boolean }): JSX.Element {
  const profile = useProfile(pubkey)
  let npub = pubkey
  try { npub = nip19.npubEncode(pubkey) } catch { /* shown as hex */ }
  return (
    <span className="comment__author">
      <ProfileTap pubkey={pubkey}><ProfilePic pubkey={pubkey} size={18} /></ProfileTap>
      <ProfileTap pubkey={pubkey} className="comment__name">{profileLabel(profile, npub)}{mine ? ' (you)' : ''}</ProfileTap>
    </span>
  )
}

function CommentRow({ c, me, depth, posting, onPost }: { c: Comment; me: string; depth: number; posting: boolean; onPost: (text: string, parent: CommentParent, written: WrittenIn) => Promise<boolean> }): JSX.Element {
  const [replying, setReplying] = useState(false)
  // VIEW on a notification about this comment lands here, and it glows (store/useModalFocus).
  const { ref, lit } = useLandOn<HTMLDivElement>({ comment: c.id })
  return (
    <li className="comment" style={{ marginLeft: Math.min(depth, 4) * 14 }}>
      <div ref={ref} className={`comment__self${lit ? ' is-landed' : ''}`}>
      <div className="comment__head">
        <Author pubkey={c.pubkey} mine={c.pubkey === me} />
        <span className="comment__when" title={formatStamp(c.createdAt)}>{formatAgo(c.createdAt)}</span>
      </div>
      <p className={`comment__text ${c.sealed ? 'comment__text--sealed' : ''}`}>{c.sealed ? c.text : <CyberspaceLinkText text={c.text} />}</p>
      {!replying && <button className="comment__reply" onClick={() => setReplying(true)}>REPLY</button>}
      </div>
      {replying && <Composer placeholder="Your reply" busy={posting} onPost={(t, w) => onPost(t, commentParent(c), w)} onCancel={() => setReplying(false)} />}
      {c.replies.length > 0 && (
        <ul className="comments__list">
          {c.replies.map((r) => <CommentRow key={r.id} c={r} me={me} depth={depth + 1} posting={posting} onPost={onPost} />)}
        </ul>
      )}
    </li>
  )
}

/** The list, the composer and the note under them: one comment section, whatever it answers. */
function CommentSection({ state, placeholder, note }: { state: CommentsState; placeholder: string; note: string[] }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const signerKind = useCyberspace((s) => s.signerKind)
  const { comments, loading, error, trouble, posting, unavailable, post, refresh } = state
  const n = countComments(comments)
  // No key for them on this device (hooks/useComments): said in one line, no list, no composer.
  if (unavailable) {
    return (
      <section className="comments" aria-label="Comments">
        <div className="comments__head"><span className="secret__label">Comments</span></div>
        <p className="comments__empty">COMMENTS UNAVAILABLE</p>
      </section>
    )
  }
  return (
    <section className="comments" aria-label="Comments">
      <div className="comments__head">
        <span className="secret__label">Comments{n > 0 ? ` (${n})` : ''}</span>
        <button className="comment__reply" onClick={refresh} disabled={loading}>{loading ? 'LOADING…' : 'REFRESH'}</button>
      </div>
      {trouble && !loading && <RelayTrouble trouble={trouble} onRetry={refresh} />}
      {!loading && <BackupTrouble onRetry={refresh} />}
      {comments.length === 0 && !loading && !trouble && <p className="comments__empty">No comments yet.</p>}
      {comments.length > 0 && (
        <ul className="comments__list">
          {comments.map((c) => <CommentRow key={c.id} c={c} me={me} depth={0} posting={posting} onPost={post} />)}
        </ul>
      )}
      <Composer placeholder={placeholder} busy={posting} onPost={(t, w) => post(t, undefined, w)} />
      {error && <p className="comments__error">{error}</p>}
      {/* Background, not status: folded behind EXPLAIN like every panel's
          prose (arkinox, 2026-10-06), so the section ends at its buttons. */}
      <Explanation>
        {note.map((line) => <p key={line}>{line}</p>)}
        <p>
          {signerKind !== 'local'
            ? 'Your signer (a browser extension or a remote bunker) will ask you to approve each comment before it is posted.'
            : 'Your key is on this device, so comments are signed right away.'}
        </p>
      </Explanation>
    </section>
  )
}

export function Comments({ subject }: { subject: CommentSubject }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const state = useComments(subject)
  return (
    <CommentSection
      state={state}
      placeholder={subject.author === me ? 'Add a note under your own' : 'Say something to the author'}
      note={[
        'Comments here are encrypted with the region key of the bag this is hidden in. Anyone who has that region key, by computing it or buying it with Cloud Compute, can read them.',
        'Other nostr clients only see a placeholder that says a comment is hidden somewhere in cyberspace, so a comment does not reveal where this is hidden.',
        'Comments are published as NIP-22 comments (kind 1111) and tag the author, so their client can notify them.',
      ]}
    />
  )
}

/** Public comments on one action in someone's chain. */
export function ActionComments({ action }: { action: SocialTarget }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const state = useActionComments(action)
  return (
    <CommentSection
      state={state}
      placeholder={action.pubkey === me ? 'Add a note under your own move' : 'Say something about this move'}
      note={["A comment on a move is public, because the move itself is public: every movement event in a chain can be read by anyone, so there is nothing for a comment to hide. It is published as a NIP-22 comment (kind 1111) in plain text, so anyone reading this chain, in any client, can read it. The move's author is tagged with a p tag, so their own client tells them a comment arrived."]}
    />
  )
}

/**
 * Public comments on a published shard (arkinox, 2026-11-14): public words,
 * since the shard is public, threaded under its address so they stay with it
 * across its author's edits.
 */
export function PublicComments({ target }: { target: SocialTarget }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const state = useActionComments(target)
  return (
    <CommentSection
      state={state}
      placeholder={target.pubkey === me ? 'Add a note under your own shard' : 'Say something about this shard'}
      note={['A comment on a published shard is public, like the shard: a NIP-22 comment (kind 1111) in plain text, under the shard\'s address, that any client can read. Its author is tagged, so their client tells them.']}
    />
  )
}
