/**
 * CashuCompose.tsx - hiding a Cashu token where you aim (owner, 2026-12-05, from a screenshot of MAKE: "lets add cashu
 * as a final option here (similar interface to message but not literally the same - appropriate text.)").
 *
 * The CASHU tile on the BAG's MAKE (hud/BagMake.tsx) opens this over the bag (hud/StashModals.tsx). A token is pasted
 * into one box, an optional note into another, and PLACE lines up exactly the message MESSAGE would line up for the
 * same words and token (useShards `startDeployMessage`; `cashuMessageText` below): the same kind, the same text, so a
 * finder sees the coin and claims it as every coin is claimed today (CashuCard). Nothing new is published.
 *
 * The token is read, and its mint asked, as MESSAGE asks it: once the box has held still for SETTLE_MS (useCashu,
 * shared with every other place the token shows). What the mint says is shown in the cashu card's look: the amount,
 * the mint, and whether it is still unclaimed. A token that will not read, or one already spent or being spent, cannot
 * be placed, and why is said in the card, never in a toast. A mint that cannot be reached is a warning, not a stop, as
 * in MESSAGE (useCashu composeVerdict).
 *
 * The card keeps its place and its height while the token changes (no layout jumps): its line is held to four lines
 * (styles.css .cashucompose).
 *
 * The draft is MESSAGE's draft (useBuilder `messageDraft`): a coin whose placement ended under it (the view moved, the
 * identity switched) comes back as its text, filed per identity in this tab's memory only, nothing stored. This
 * composer takes it back when it holds exactly one token, split into the token and the note; any other draft is left
 * for MESSAGE.
 */

import { useEffect, useState } from 'react'
import { cashuTokensAsWritten, mintHost, textWithoutToken } from '../lib/cashu'
import { MAX_MESSAGE_LENGTH } from '../lib/hidden'
import { mainRefusal } from '../store/mainPlace'
import { useBuilder } from '../store/useBuilder'
import { useShards } from '../store/useShards'
import { cashuCardModel } from './cashuCardModel'
import { ItemIcon } from './ItemIcon'
import { SETTLE_MS, useCashu, type CashuView } from './useCashu'
import { useSettled } from './useSettled'
import { GoArrow } from './ui/GoArrow'

/** How long the note may be: a line, not a letter (MESSAGE is for letters). */
export const CASHU_NOTE_MAX = 200

/** The token box's cap: whatever the note leaves of a message's length, with the blank line between them. */
const TOKEN_MAX = MAX_MESSAGE_LENGTH - CASHU_NOTE_MAX - 2

/** The line over the boxes: what placing a token does. */
export const CASHU_INTRO = 'Paste a cashu token, then aim it. Whoever finds it can claim the sats. The mint may keep a small mint fee when they do.'

/**
 * The text a MESSAGE carrying this token publishes: the note, a blank line, the token; the token alone with no note.
 * The token as written, without a `cashu:` link prefix, padding kept (lib/cashu cashuTokensAsWritten), as COPY TOKEN
 * hands it over.
 */
export function cashuMessageText(token: string, note: string): string {
  const n = note.trim()
  return n ? `${n}\n\n${token}` : token
}

/** A draft this composer takes back: a message with exactly one token in it, as the token and the note around it. */
export function cashuDraftOf(text: string | null): { token: string; note: string } | null {
  if (!text) return null
  const tokens = cashuTokensAsWritten(text)
  if (tokens.length !== 1) return null
  return { token: tokens[0], note: textWithoutToken(text).slice(0, CASHU_NOTE_MAX) }
}

export interface CashuCheck {
  /** The one token in the box, as written, or null. */
  token: string | null
  /** PLACE may go. */
  ready: boolean
  /** The status chip's word. */
  status: string
  /** The chip's colour: `cashucard__status--<tone>`. */
  tone: CashuView['state'] | 'empty'
  /** One plain sentence: what the token is, or why it cannot be placed. */
  line: string
  /** "21 sats", once the token reads. */
  amount: string | null
  /** The mint's host, once the token reads. */
  mint: string | null
}

/**
 * What the composer says about the box, and whether PLACE may go. `field` is the token box as typed, `settled` whether
 * it has held still for SETTLE_MS, `view` useCashu's answer for it.
 */
export function cashuCheck(field: string, settled: boolean, view: CashuView): CashuCheck {
  const none = { token: null, ready: false, amount: null, mint: null }
  const text = field.trim()
  if (!text) return { ...none, status: 'NO TOKEN', tone: 'empty', line: 'Paste a token from your cashu wallet to see how much it holds and where it was minted.' }
  if (!settled) return { ...none, status: 'READING', tone: 'checking', line: 'Reading the token…' }
  const tokens = cashuTokensAsWritten(text)
  if (tokens.length === 0) return { ...none, status: 'NOT A TOKEN', tone: 'unreadable', line: 'This is not a cashu token. A token starts with cashuA or cashuB: copy it again from your wallet.' }
  if (tokens.length > 1) return { ...none, status: 'TWO TOKENS', tone: 'unreadable', line: 'Paste one token at a time. Each one is found and claimed on its own.' }
  if (textWithoutToken(text)) return { ...none, status: 'MORE THAN A TOKEN', tone: 'unreadable', line: 'Only the token goes in this box. Put any words in the note below.' }
  const card = cashuCardModel(view)
  if (!view.token) return { ...none, status: card.status, tone: 'unreadable', line: 'This token will not read. It may be cut short: copy it again from your wallet.' }
  const host = mintHost(view.token.mint)
  const amount = card.amount
  const base = { token: tokens[0], amount, mint: host, status: card.status, tone: view.state }
  switch (view.state) {
    case 'checking': return { ...base, ready: false, line: `Asking ${host} whether this token is still good.` }
    case 'unclaimed': return { ...base, ready: true, line: `Still good. Whoever finds it can claim the ${amount} into their own cashu wallet.` }
    case 'redeemed': return { ...base, ready: false, line: `Already spent at ${host}. There is nothing left in it to claim, so it cannot be placed.` }
    case 'pending': return { ...base, ready: false, line: `${host} says this token is being spent right now, so it cannot be placed. Wait, or paste another.` }
    default: return { ...base, ready: true, line: `${host} could not be reached to check it. You can still place it, and a finder's wallet will say whether it is spent.` }
  }
}

/** `onDone` runs on CANCEL and once the token has been lined up. */
export function CashuCompose({ onDone }: { onDone: () => void }): JSX.Element {
  // A coin whose placement ended under it comes back here (useBuilder `messageDraft`): read in the initializer and
  // taken in an effect, as MESSAGE does, since React may run an initializer twice in development.
  const [draft] = useState(() => cashuDraftOf(useBuilder.getState().messageDraft))
  const [field, setField] = useState(draft?.token ?? '')
  const [note, setNote] = useState(draft?.note ?? '')
  useEffect(() => { if (draft) useBuilder.getState().takeMessageDraft() }, [draft])
  const settled = useSettled(field, SETTLE_MS) === field
  const cashu = useCashu(settled ? field : null)
  const check = cashuCheck(field, settled, cashu)
  // A token in the note would be a second coin nobody sees coming.
  const noteToken = cashuTokensAsWritten(note).length > 0

  // Why PLACE was refused (in MAIN, a crosshair on your own body): said here, with the token kept, until it changes.
  const [refused, setRefused] = useState<string | null>(null)
  const ready = check.ready && !noteToken && check.token !== null
  const place = (): void => {
    if (!ready || !check.token) return
    const why = mainRefusal()
    if (why) { setRefused(why); return }
    useShards.getState().startDeployMessage(cashuMessageText(check.token, note))
    setField('')
    setNote('')
    onDone()
  }

  return (
    <div className="shards__compose cashucompose">
      <textarea
        className="shards__textarea cashucompose__token"
        value={field}
        onChange={(e) => { setField(e.target.value.slice(0, TOKEN_MAX)); setRefused(null) }}
        placeholder="Paste a cashu token"
        aria-label="Cashu token"
        rows={3}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoFocus
      />
      <section className={`cashucard cashucompose__card cashucard--${check.tone}`} aria-label="The token">
        <div className="cashucard__head">
          <span className="cashucard__title"><ItemIcon type="message" coin size={14} /> CASHU</span>
          {check.amount && <span className="cashucard__amount">{check.amount}</span>}
        </div>
        <div className="cashucard__state" aria-live="polite">
          <span className={`cashucard__status cashucard__status--${check.tone}`}>{check.status}</span>
          <p className="cashucard__line">{check.line}</p>
        </div>
        <dl className="cashucard__facts">
          <div><dt>Mint</dt><dd className={check.mint ? undefined : 'cashucompose__none'}>{check.mint ?? 'none yet'}</dd></div>
        </dl>
      </section>
      <input
        className="avatars__input cashucompose__note"
        value={note}
        onChange={(e) => { setNote(e.target.value.slice(0, CASHU_NOTE_MAX)); setRefused(null) }}
        placeholder="Add a note (optional)"
        aria-label="Note"
        maxLength={CASHU_NOTE_MAX}
      />
      {/* One line, its height kept: why PLACE is refused, or a token in the note. */}
      <span className={`shards__compose-note cashucompose__say${refused || noteToken ? ' shards__compose-note--warn' : ''}`} role="status">
        {refused ?? (noteToken ? 'The note cannot hold a token. Paste the token in the box above.' : '')}
      </span>
      <div className="shards__actions">
        <button className="avatars__go" onClick={() => { setField(''); setNote(''); onDone() }}>CANCEL</button>
        <button className="avatars__go" disabled={!ready} onClick={place}>{ready && check.amount ? `PLACE ${check.amount.toUpperCase()}` : 'PLACE CASHU'}<GoArrow /></button>
      </div>
    </div>
  )
}
