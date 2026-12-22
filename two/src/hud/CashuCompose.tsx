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
 * shared with every other place the token shows). What the mint says is shown in the cashu card's look: the amount in
 * the token's own unit, the mint, and one status word, which the sentence beside it repeats. A token that will not
 * read, one drawing on more than one mint (only the first would be asked), or one the mint calls spent or being spent
 * cannot be placed, and why is said in the card, never in a toast. A mint that cannot be reached is a warning, not a
 * stop, as in MESSAGE (useCashu composeVerdict). The mint's "unspent" is only that: it is said as what the mint says.
 *
 * PLACE asks the mint once more before anything is lined up (useCashu recheckCashu), the boxes locked meanwhile: a
 * token spent since the box last asked is refused in the card. A mint that cannot be reached then, or does not answer
 * within RECHECK_LIMIT_MS, is the same warning, and PLACE goes.
 *
 * The window fits the part of the screen that shows, above a phone's keyboard (StashModals Shell `fitKeyboard`,
 * hooks/useVisualViewport): the boxes scroll between the window's head and the CANCEL / PLACE row, which stays in
 * sight. The card keeps its place and height while the token changes (no layout jumps; styles.css .cashucompose).
 *
 * The draft is this composer's own (useBuilder `cashuDraft`), apart from MESSAGE's: a coin whose placement ended under
 * it (the view moved, the identity switched) comes back as its text, filed per identity in this tab's memory only,
 * nothing stored. It is taken back only in this composer's own form (`cashuDraftOf`): anything else is left alone.
 */

import { useEffect, useRef, useState } from 'react'
import { cashuLabel, cashuTokensAsWritten, findCashuToken, mintHost, textWithoutToken, type CashuState } from '../lib/cashu'
import { MAX_MESSAGE_LENGTH } from '../lib/hidden'
import { mainRefusal } from '../store/mainPlace'
import { useBuilder } from '../store/useBuilder'
import { useShards } from '../store/useShards'
import { ItemIcon } from './ItemIcon'
import { SETTLE_MS, recheckCashu, useCashu, type CashuView } from './useCashu'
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

/**
 * A draft this composer takes back: only text in its own form (cashuMessageText), a token alone or a note of one line
 * and at most CASHU_NOTE_MAX characters, a blank line, then the token. Anything else (a letter with a token in it) is
 * not this composer's to cut down: null, and it is left where it is (review of #1158).
 */
export function cashuDraftOf(text: string | null): { token: string; note: string } | null {
  if (!text) return null
  const whole = (t: string): boolean => { const found = cashuTokensAsWritten(t); return found.length === 1 && found[0] === t }
  if (whole(text)) return { token: text, note: '' }
  const at = text.lastIndexOf('\n\n')
  if (at < 0) return null
  const note = text.slice(0, at)
  const token = text.slice(at + 2)
  if (!whole(token)) return null
  if (!note || note !== note.trim() || note.includes('\n') || note.length > CASHU_NOTE_MAX) return null
  if (cashuTokensAsWritten(note).length > 0) return null
  return { token, note }
}

export interface CashuCheck {
  /** The one token in the box, as written, or null. */
  token: string | null
  /** PLACE may go. */
  ready: boolean
  /** The status chip's word; the line says the same word. */
  status: string
  /** The chip's colour: `cashucard__status--<tone>`. */
  tone: 'empty' | 'checking' | 'unclaimed' | 'redeemed' | 'pending' | 'unknown' | 'unreadable'
  /** One plain sentence: what the token is, or why it cannot be placed. */
  line: string
  /** "21 sats" or "$1.00", once the token reads. */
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
  if (!text) return { ...none, status: 'NO TOKEN', tone: 'empty', line: 'No token yet. Paste one from your cashu wallet to see what it holds.' }
  if (!settled) return { ...none, status: 'READING', tone: 'checking', line: 'Reading the token…' }
  const tokens = cashuTokensAsWritten(text)
  if (tokens.length === 0) return { ...none, status: 'NOT A TOKEN', tone: 'unreadable', line: 'This is not a token. A cashu token starts with cashuA or cashuB.' }
  if (tokens.length > 1) return { ...none, status: 'TWO TOKENS', tone: 'unreadable', line: 'There are two tokens here. Paste one token at a time.' }
  if (textWithoutToken(text)) return { ...none, status: 'NOT JUST A TOKEN', tone: 'unreadable', line: 'There are words here, not just a token. Put words in the note.' }
  if (!view.token) return { ...none, status: 'UNREADABLE', tone: 'unreadable', line: 'This token is unreadable. It may be cut short: copy it again.' }
  if ((view.token.mints?.length ?? 1) > 1) return { ...none, status: 'MIXED MINTS', tone: 'unreadable', line: 'This token has mixed mints, and only the first could be checked. Paste one mint\'s token.' }
  const amount = cashuLabel(view.token)
  const base = { token: tokens[0], amount, mint: mintHost(view.token.mint) }
  switch (view.state) {
    case 'checking': return { ...base, ready: false, status: 'CHECKING', tone: 'checking', line: 'Checking with the mint whether this token is spent.' }
    case 'unclaimed': return { ...base, ready: true, status: 'UNCLAIMED', tone: 'unclaimed', line: `The mint says this is unclaimed so far. Whoever finds it can claim the ${amount}.` }
    case 'redeemed': return { ...base, ready: false, status: 'SPENT', tone: 'redeemed', line: 'The mint says this token is spent. Nothing is left to claim, so it cannot be placed.' }
    case 'pending': return { ...base, ready: false, status: 'BEING SPENT', tone: 'pending', line: 'The mint says this token is being spent right now. Wait, or paste another.' }
    default: return { ...base, ready: true, status: 'NOT CHECKED', tone: 'unknown', line: 'The mint could not be reached, so it is not checked. You can still place it.' }
  }
}

/** `onDone` runs on CANCEL and once the token has been lined up. */
export function CashuCompose({ onDone }: { onDone: () => void }): JSX.Element {
  // A coin whose placement ended under it comes back here (useBuilder `cashuDraft`): read in the initializer and
  // taken in an effect, as MESSAGE does, since React may run an initializer twice in development.
  const [draft] = useState(() => cashuDraftOf(useBuilder.getState().cashuDraft))
  const [field, setField] = useState(draft?.token ?? '')
  const [note, setNote] = useState(draft?.note ?? '')
  useEffect(() => { if (draft) useBuilder.getState().takeCashuDraft() }, [draft])
  const settled = useSettled(field, SETTLE_MS) === field
  const cashu = useCashu(settled ? field : null)
  // What the mint said when PLACE asked again, for the token it was asked about: it stands over the box's answer.
  const [fresh, setFresh] = useState<{ token: string; state: CashuState } | null>(null)
  const asked = cashuCheck(field, settled, cashu)
  const check = fresh && fresh.token === asked.token ? cashuCheck(field, settled, { ...cashu, state: fresh.state }) : asked
  // A token in the note would be a second coin nobody sees coming.
  const noteToken = cashuTokensAsWritten(note).length > 0

  // Why PLACE was refused (in MAIN, a crosshair on your own body): said here, with the token kept, until it changes.
  const [refused, setRefused] = useState<string | null>(null)
  const [placing, setPlacing] = useState(false)
  const alive = useRef(true)
  // Set in the body as well as cleared: StrictMode (boot.tsx) runs a mount's effect, its cleanup, then the effect again
  // in development, and a flag only ever cleared left PLACE on CHECKING… for good (review of #1158).
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  const ready = check.ready && !noteToken && check.token !== null && !placing
  const place = async (): Promise<void> => {
    if (!ready || !check.token || !cashu.token) return
    const token = check.token
    const before = mainRefusal()
    if (before) { setRefused(before); return }
    setPlacing(true)
    const now = await recheckCashu(findCashuToken(token) ?? token, cashu.token)
    if (!alive.current) return
    setPlacing(false)
    if (now === 'redeemed' || now === 'pending') { setFresh({ token, state: now }); return }
    const why = mainRefusal()
    if (why) { setRefused(why); return }
    useShards.getState().startDeployMessage(cashuMessageText(token, note), 'cashu')
    setField('')
    setNote('')
    onDone()
  }

  return (
    <div className="shards__compose cashucompose">
      {/* What scrolls when the window is short (a phone on its side, the keyboard up): the row under it stays. */}
      <div className="cashucompose__body">
        <p className="login__note cashucompose__intro">{CASHU_INTRO}</p>
        <textarea
          className="shards__textarea cashucompose__token"
          value={field}
          onChange={(e) => { setField(e.target.value.slice(0, TOKEN_MAX)); setRefused(null); setFresh(null) }}
          placeholder="Paste a cashu token"
          aria-label="Cashu token"
          rows={3}
          readOnly={placing}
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
          readOnly={placing}
          maxLength={CASHU_NOTE_MAX}
        />
        {/* One line, its height kept: why PLACE is refused, or a token in the note. */}
        <span className={`shards__compose-note cashucompose__say${refused || noteToken ? ' shards__compose-note--warn' : ''}`} role="status">
          {refused ?? (noteToken ? 'The note cannot hold a token. Paste the token in the box above.' : '')}
        </span>
      </div>
      <div className="shards__actions cashucompose__acts">
        <button className="avatars__go" onClick={() => { setField(''); setNote(''); onDone() }}>CANCEL</button>
        <button className="avatars__go" disabled={!ready} onClick={() => { void place() }}>
          {placing ? 'CHECKING…' : check.ready && !noteToken && check.amount ? `PLACE ${check.amount.toUpperCase()}` : 'PLACE CASHU'}<GoArrow />
        </button>
      </div>
    </div>
  )
}
