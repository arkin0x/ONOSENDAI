/**
 * ChatDock.tsx — the room you are standing in.
 *
 * Folded, it is a chip at the bottom centre with a count of what came in
 * while it was folded. Unfolded, it is the last lines of talk in this region,
 * newest at the bottom, older ones climbing and fading out above a third of
 * the screen, and a line to type into. It sits between the menu button on
 * the left and the controls on the right, so it never covers either.
 *
 * `/` unfolds it and puts the caret in the line; Escape folds it. A line that
 * arrives from someone else unfolds it on its own, so a room that starts
 * talking is heard.
 *
 * Folded, while the spot at the center of the screen is not your avatar (the
 * cursor moved off it, or the view is elsewhere), the chip is a star instead
 * (StarChip.tsx): you cannot speak from there, and that is where you would
 * want to mark a place. Back on your avatar, CHAT returns. In BUILD mode CHAT
 * stays, since the Builder owns that moment. Unfolded, the dock stays as it
 * is either way.
 *
 * Mentions (arkinox, 2026-10-11): typing "@" in the line opens a short list
 * of who is nearby, your own agents first, filtered as you type; Enter, Tab
 * or a tap puts "@Name" in the line. On send the name goes out as NIP-27
 * nostr:npub and the inner event carries a p tag per person (lib/mentions.ts).
 * Lines show those references as @Name, and a line that mentions you is
 * tinted. A `cyberspace:` or `web+cyberspace:` link in a line is tappable and
 * opens its place, as a /C/ link does (hud/CyberspaceLinkText.tsx).
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { nip19 } from 'nostr-tools'
import { MessageSquare, SendHorizontal, Trash2, Volume2, VolumeX, ChevronDown, Bot, AtSign } from 'lucide-react'
import { linesInPlane, listeningPlane, useChat, sendKey, type ChatLine } from '../store/useChat'
import { useCyberspace } from '../store/useCyberspace'
import { useSecrets } from '../store/useSecrets'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { pressGuard } from './pressGuard'
import { useProfile } from '../hooks/useProfile'
import { formatCellSize } from 'sno-core/scale'
import { MAX_CHAT_LENGTH } from '../lib/hidden'
import { KEEPS_LOOK, useEscape } from '../hooks/useEscape'
import { closeAndRecapture, mouseLocked, onMouseFreedByUser, recaptureOnNextKey } from '../hooks/useMouseLock'
import { useGuard } from '../hooks/useCover'
import { useViewDock } from '../hooks/useViewTouch'
import { bottomChip } from '../lib/starred'
import { StarGoalGroup } from './GoalButton'
import { useRideScreen } from '../store/rideScreen'
import { useMainHistory } from '../store/mainHistory'
import { useBuilder } from '../store/useBuilder'
import { usePresence } from '../store/usePresence'
import { useProfiles, profileLabel } from '../store/useProfiles'
import { useMyAgents } from '../hooks/useMyAgents'
import { activeMention, buildCandidates, filterCandidates, insertMention, mentionsMe, segments, type Candidate } from '../lib/mentions'
import { useMutes } from '../store/useMutes'
import { hidesThing } from '../lib/muteList'
import { CyberspaceLinkText } from './CyberspaceLinkText'
import { customModesApply } from '../store/modeOrder'
import { Key } from '../terrain/TerrainKey'

/** How many lines the unfolded dock shows; the rest are a scroll away. */
const SHOWN = 200

/** Fold the dock away. */
const fold = (): void => useChat.getState().setOpen(false)

function whenLabel(at: number, now: number): string {
  const s = Math.max(0, now - at)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

/** A NIP-27 reference in a line, shown as @Name (arkinox, 2026-10-11). */
function MentionName({ pubkey, npub, me }: { pubkey: string; npub: string; me: boolean }): JSX.Element {
  const profile = useProfile(pubkey)
  return <span className={`chat__mention ${me ? 'is-me' : ''}`} title={npub}>{`@${profileLabel(profile, npub)}`}</span>
}

/** A line's words with its nostr:npub references as names. */
/** A box on screen, as getBoundingClientRect gives it. */
interface Box { left: number; right: number; top: number; bottom: number }

/**
 * Whether the CHAT chip, at its full width with its word, would touch (or come
 * within 6px of) anything the bottom row keeps clear of it beside it on the
 * same row: then it shows the bubble alone.
 */
export function chipCrowded(chip: Box, fullWidth: number, avoid: Box[]): boolean {
  const right = chip.left + fullWidth + 6
  return avoid.some((b) => b.right > b.left && chip.top < b.bottom && b.top < chip.bottom && chip.left < b.right && right > b.left)
}

export function LineText({ text, me }: { text: string; me: string }): JSX.Element {
  const parts = useMemo(() => segments(text), [text])
  return (
    <span className="chat__text">
      {parts.map((p, i) => ('pubkey' in p ? <MentionName key={i} pubkey={p.pubkey} npub={p.npub} me={p.pubkey === me} /> : <Fragment key={i}><CyberspaceLinkText text={p.text} /></Fragment>))}
    </span>
  )
}

function Line({ line, now, here, revealed }: { line: ChatLine; now: number; here: boolean; revealed: boolean }): JSX.Element {
  const profile = useProfile(line.from)
  const me = useCyberspace((s) => s.identity.pubkey)
  const name = line.mine ? 'you' : (profile?.name ?? line.from.slice(0, 8))
  const forMe = mentionsMe(line, me)
  return (
    <li data-line={line.id} className={`chat__line ${line.mine ? 'is-mine' : ''} ${here ? '' : 'is-elsewhere'} ${forMe ? 'is-for-me' : ''} ${revealed ? 'is-revealed' : ''}`} title={forMe ? 'Mentions you' : undefined}>
      <ProfileTap pubkey={line.from}><ProfilePic pubkey={line.from} size={22} /></ProfileTap>
      <div className="chat__body">
        <span className="chat__meta">
          <ProfileTap pubkey={line.from} className="chat__who">{name}</ProfileTap>
          <span className="chat__when">{whenLabel(line.at, now)}</span>
        </span>
        <LineText text={line.text} me={me} />
      </div>
    </li>
  )
}

/** One person in the @ list. */
function PickRow({ c, active, onPick }: { c: Candidate; active: boolean; onPick: (c: Candidate) => void }): JSX.Element {
  // Asked for here as well, so a name not yet fetched arrives while the list is open.
  useProfile(c.pubkey)
  return (
    <li role="option" aria-selected={active}>
      <button
        type="button"
        className={`chat__pick ${active ? 'is-active' : ''}`}
        // Keep the caret (and a phone's keyboard) in the line while tapping.
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onPick(c)}
      >
        <ProfilePic pubkey={c.pubkey} size={18} />
        <span className="chat__pickname">{c.label}</span>
        {c.bot && <Bot className="chat__pickbot" size={12} strokeWidth={2.25} aria-label="Agent" />}
        {c.mine && <span className="chat__picktag" title="One of your agents">YOURS</span>}
      </button>
    </li>
  )
}

/** No GOAL on VIEW's row: ROUTE stands in its place over the row (hud/TouchControls.tsx routeButton). */
function NoGoal(): null {
  return null
}

/**
 * Whether the caret goes back into the line after a send (ChatDock sendKeepingCaret): `focus` when the dock is open and
 * the caret is nowhere else (the page itself, or nothing), `wait` while the line is still shut, `leave` otherwise. A
 * click somewhere while the line went out keeps what it took (review of #1278).
 */
export function caretBack(el: Pick<HTMLInputElement, 'disabled'> | null, open: boolean, active: unknown, body: unknown): 'focus' | 'wait' | 'leave' {
  if (!el || !open) return 'leave'
  if (active !== null && active !== undefined && active !== body && active !== el) return 'leave'
  return el.disabled ? 'wait' : 'focus'
}

export function ChatDock(): JSX.Element {
  const open = useChat((s) => s.open)
  // A target marker on the screen's edge stands clear of the chat, open or folded to its chip (hooks/useCover useGuard).
  const guardRef = useGuard()
  // VIEW with a finger keeps CHAT on its plate and puts the star and GOAL beside it (styles.css, VIEW on a touch screen).
  const viewDock = useViewDock()
  const starGuard = useGuard()
  const goalGuard = useGuard()
  const partGuards = useMemo(() => ({ star: starGuard, goal: goalGuard }), [starGuard, goalGuard])
  const lines = useChat((s) => s.lines)
  const unread = useChat((s) => s.unread)
  const mentionsUnread = useChat((s) => s.mentionsUnread)
  const revealId = useChat((s) => s.revealId)
  const focusOnOpen = useChat((s) => s.focusOnOpen)
  // The line a tag's notification brought into view, lit for a moment.
  const [flashed, setFlashed] = useState<string | null>(null)
  const muted = useChat((s) => s.muted)
  const draft = useChat((s) => s.draft)
  const sendStatus = useChat((s) => s.sendStatus)
  const sendError = useChat((s) => s.sendError)
  const current = useSecrets((s) => s.current)
  const atHead = useCyberspace((s) => s.atHead())
  // MAIN looking back along your chain (store/mainHistory.ts) keeps MAIN's row as it was: CHAT on its plate, never the
  // lone star the spot on screen being elsewhere would put there (MAIN's own star stays in its column).
  const mainBack = useMainHistory()
  const chip = useCyberspace((s) => (mainBack ? 'chat' : bottomChip(s)))
  // BUILD mode is off your avatar by design, but the star is not what that
  // spot is for while building: the Builder's overlay and its PLACE buttons
  // own the moment, so the plain CHAT chip stays instead (useBuilder).
  const building = useBuilder((s) => s.active)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  // The chip takes only a click whose press began on it (pressGuard.ts).
  const chipPress = useMemo(() => pressGuard(), [])
  const now = Math.floor(Date.now() / 1000)

  // Mentions (arkinox, 2026-10-11): where the caret is, and the "@" whose
  // list was dismissed with Escape, so the list stays shut until a new one.
  const me = useCyberspace((s) => s.identity.pubkey)
  const people = usePresence((s) => s.people)
  const hidden = useMutes((s) => s.muted)
  const blocked = hidden.pubkeys
  const profiles = useProfiles((s) => s.profiles)
  const { agents } = useMyAgents(me)
  const [caret, setCaret] = useState(0)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [highlight, setHighlight] = useState(0)
  const typing = open ? activeMention(draft, caret) : null
  const picking = typing !== null && typing.start !== dismissed
  const candidates = useMemo(
    () => buildCandidates(Object.keys(people).filter((pk) => !blocked.has(pk)), agents, (pk) => profiles[pk], (pk) => profileLabel(profiles[pk], nip19.npubEncode(pk))),
    [people, agents, profiles, blocked],
  )
  const matches = useMemo(() => (picking ? filterCandidates(candidates, typing.query, me) : []), [picking, candidates, typing?.query, me])
  useEffect(() => { setHighlight(0) }, [typing?.query, typing?.start])
  const noMention = typing === null
  useEffect(() => { if (noMention) setDismissed(null) }, [noMention])

  // The arrows keep the lit row in view (arkinox, 2026-10-18). The list shows
  // up to four rows and scrolls the rest, so before this, ArrowDown past the
  // fourth lit a row nobody could see. Only the list's own scroll moves: a
  // scrollIntoView would also pan the page and, with a phone's keyboard up,
  // the visual viewport, and the line being typed in could slide away.
  const picker = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const box = picker.current
    const row = box?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!box || !row) return
    const b = box.getBoundingClientRect()
    const r = row.getBoundingClientRect()
    if (r.top < b.top) box.scrollTop -= b.top - r.top
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom
    // On the lit row or the query changing, not on the list being rebuilt:
    // it is rebuilt whenever anyone nearby moves or a row's picture loads,
    // and a list scrolled by hand on a touch screen snapped back to the lit
    // row each time (review of #374).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlight, picking, typing?.query])

  // The region a line would go to right now: its size is the room's name.
  const key = useMemo(() => sendKey(), [current])
  const room = key ? `2^${key.height} · ${formatCellSize(key.height)}` : 'no region yet'
  // Lines kept from before a block are not shown either (store/useMutes).
  // Only the talk of the plane chat listens in (DECK-0005 §3.2, The plane): a room is shared with its twin in the other plane.
  const plane = useCyberspace((s) => listeningPlane(s))
  const shown = useMemo(() => linesInPlane(lines, plane).filter((l) => !hidesThing(hidden, { authors: [l.from], ids: [l.id] }, me)).slice(-SHOWN), [lines, plane, hidden, me])

  // Unfolding puts the caret in the line, and the newest line in view.
  useEffect(() => {
    if (!open) return
    const el = list.current
    if (el) el.scrollTop = el.scrollHeight
  }, [open, lines.length])

  // Also when already open: CHAT on an avatar card asks for the caret with
  // the dock up, and the caret goes after the tag it put at the start.
  useEffect(() => {
    if (!open || !focusOnOpen) return
    const at = useChat.getState().caretOnOpen
    useChat.setState({ focusOnOpen: false, caretOnOpen: null })
    requestAnimationFrame(() => {
      const el = input.current
      if (!el) return
      el.focus()
      if (at !== null) { el.setSelectionRange(at, at); setCaret(at) }
    })
  }, [open, focusOnOpen])

  // A tag's notification, tapped: that line in view, after the scroll to the
  // newest above has run, and lit briefly so the eye finds it.
  useEffect(() => {
    if (!open || !revealId) return
    useChat.setState({ revealId: null })
    const row = list.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(revealId)}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'center' })
    setFlashed(revealId)
    const t = window.setTimeout(() => setFlashed((f) => (f === revealId ? null : f)), 1600)
    return () => window.clearTimeout(t)
  }, [open, revealId])
  // Unfolded, the dock is a chip on the Escape stack: Escape folds it when the
  // caret is elsewhere. In the line, the line's own Escape folds it first.
  // It keeps the look (owner, 2026-12-14: "When chat opens the cursor becomes unlocked. It should stay locked"): with
  // the mouse captured it is typed into, never a card the triangle works, so the mouse keeps looking
  // (hooks/useEscape.ts KEEPS_LOOK, hooks/useMouseLock.ts cardOpen).
  useEscape('chip', open, () => useChat.getState().setOpen(false), KEEPS_LOOK)
  // The Esc that frees the captured mouse folds it too (owner, 2026-12-14: "Pressing Escape closes chat first"): a
  // desktop browser keeps that Esc from the page (hooks/useMouseLock.ts onMouseFreedByUser), so its line never hears
  // it. The browser frees the mouse with it whatever the page does, and that Esc should only fold the chat (owner,
  // 2026-12-16: "pressing ESC while chat is open unlocks the mouse AND closes chat. it should only close chat"), so the
  // mouse is taken back as the dock folds: at once where the browser still holds an earlier press's gesture (Chrome,
  // Safari: closeAndRecapture, recaptureSoon), else at the next key press (recaptureOnNextKey; Firefox always, since it
  // takes a capture only inside a press's own handler, and an Esc is no gesture in any browser).
  useEffect(() => (open ? onMouseFreedByUser(() => { closeAndRecapture(fold); recaptureOnNextKey() }) : undefined), [open])
  // Whether the mouse was captured as the dock unfolded: Enter on an empty line folds it as Esc does, and takes the
  // mouse back only if it had it (a mouse the player freed before stays free).
  const heldAtOpen = useRef(false)
  useEffect(() => { if (open) heldAtOpen.current = mouseLocked() }, [open])
  // Folded, the chip drops its word to the bubble alone wherever the bottom row has no room for it (owner, 2026-11-24:
  // "at this size, Chat chip should lose 'chat' and just have the conversation bubble"): measured against what the
  // row keeps clear of it ([data-chat-avoid], TERRAIN's hotbar), never a breakpoint.
  const chipRef = useRef<HTMLButtonElement | null>(null)
  const chipAndGuard = useCallback((el: HTMLButtonElement | null) => { chipRef.current = el; guardRef(el) }, [guardRef])
  const fullWidth = useRef(0)
  const [tight, setTight] = useState(false)
  useEffect(() => {
    if (open) return
    const check = (): void => {
      const el = chipRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      if (!tight) fullWidth.current = r.width
      setTight(chipCrowded(r, fullWidth.current, [...document.querySelectorAll('[data-chat-avoid]')].map((o) => o.getBoundingClientRect())))
    }
    check()
    const id = window.setInterval(check, 400)
    window.addEventListener('resize', check)
    return () => { window.clearInterval(id); window.removeEventListener('resize', check) }
  }, [open, tight])

  // The star and GOAL beside it, one centered group (arkinox, 2026-10-14).
  // The ride screen keeps CHAT on its plate: its row has MAIN's own star (SAVED) in the star's column, and GOAL would aim a
  // route the ride cannot take (hud/RideDock.tsx).
  const rideHome = useRideScreen() === 'home'
  const starHere = !open && chip === 'star' && !building && !rideHome
  if (starHere && !viewDock) return <StarGoalGroup guardRef={guardRef} />
  if (!open) {
    const chatChip = (
      <button
        ref={chipAndGuard}
        className={`chip chatdock__chip chamfered${tight ? ' is-tight' : ''}`}
        onPointerDown={(e) => chipPress.press(e.timeStamp)}
        onClick={(e) => { if (chipPress.real(e.detail, e.timeStamp)) useChat.setState({ open: true, unread: 0, mentionsUnread: 0, focusOnOpen: false }) }}
        aria-label={mentionsUnread > 0 ? `Open chat, ${mentionsUnread} ${mentionsUnread === 1 ? 'line tags' : 'lines tag'} you` : unread > 0 ? `Open chat, ${unread} new` : 'Open chat'}
        title={customModesApply() ? 'Chat with whoever is standing here (Enter or /)' : 'Chat with whoever is standing here (/)'}
      >
        <MessageSquare size={11} strokeWidth={2.25} aria-hidden /><span className="chatdock__word"> CHAT</span>
        {/* Enter's key past the tour (owner, 2026-12-16: "chat button needs the enter key hint (black)"), as the row's
            other keys are printed; a keyboard's only, so a touch screen shows none. */}
        {customModesApply() && <Key desktop>↵</Key>}
        {/* A tag outranks a plain line: the @ with how many, in place of the dot. */}
        {mentionsUnread > 0
          ? <span className="chatdock__at" aria-hidden="true">@{mentionsUnread > 1 ? mentionsUnread : ''}</span>
          : unread > 0 && <span className="chatdock__dot" aria-hidden="true" />}
      </button>
    )
    // VIEW (owner: the star sits right of CHAT), a finger or a mouse: CHAT stays, the star stands beside it. GOAL's slot
    // over the row is ROUTE's now (hud/TouchControls.tsx; owner, 2026-12-07, item 18).
    return starHere ? <>{chatChip}<StarGoalGroup partGuards={partGuards} GoalB={NoGoal} /></> : chatChip
  }

  const busy = sendStatus === 'signing' || sendStatus === 'sending'
  // The line is shut while a line goes out, so the caret falls to the page and W would walk you (review of #1278):
  // a caret that was in the line comes back once the send is over, the dock still open.
  const sendKeepingCaret = (): void => {
    const had = typeof document !== 'undefined' && document.activeElement === input.current
    void useChat.getState().send().finally(() => {
      if (!had || !useChat.getState().open) return
      // Once React has drawn the line open again: a frame, and once more a moment later should it still be shut.
      const back = (again: boolean): void => {
        const el = input.current
        const now = caretBack(el, useChat.getState().open, document.activeElement, document.body)
        if (now === 'focus') el!.focus()
        else if (now === 'wait' && again) window.setTimeout(() => back(false), 60)
      }
      requestAnimationFrame(() => back(true))
    })
  }
  const trackCaret = (el: HTMLInputElement): void => setCaret(el.selectionStart ?? el.value.length)
  const pickMention = (c: Candidate): void => {
    if (!typing) return
    const next = insertMention(draft, typing.start, caret, c.label)
    const chat = useChat.getState()
    chat.setDraft(next.text)
    chat.pick({ pubkey: c.pubkey, label: c.label })
    setCaret(next.caret)
    requestAnimationFrame(() => {
      const el = input.current
      if (!el) return
      el.focus()
      el.setSelectionRange(next.caret, next.caret)
    })
  }

  return (
    // is-picking: while the @ list is open the log gives up its height to it,
    // never the list to the log (styles.css, .chatdock.is-picking).
    <section ref={guardRef} className={`chatdock chamfered${picking ? ' is-picking' : ''}`} aria-label="Chat">
      <header className="chatdock__head">
        <span className="chatdock__title">
          <MessageSquare size={12} strokeWidth={2.25} aria-hidden /> CHAT
          <span className="chatdock__room" title="The region a line reaches: everyone whose passive scan covers this cube">{room}</span>
        </span>
        <span className="chatdock__acts">
          <button className="chatdock__act" onClick={() => useChat.getState().toggleMuted()} aria-pressed={muted} title={muted ? 'Sound off. Tap for sound on arrival' : 'Sound on arrival. Tap to mute'}>
            {muted ? <VolumeX size={12} strokeWidth={2.25} aria-hidden /> : <Volume2 size={12} strokeWidth={2.25} aria-hidden />}
          </button>
          <button className="chatdock__act" onClick={() => { if (lines.length === 0 || window.confirm('Forget every line on this device?')) useChat.getState().clear() }} title="Clear the chat on this device" aria-label="Clear chat">
            <Trash2 size={12} strokeWidth={2.25} aria-hidden />
          </button>
          <button className="chatdock__act chatdock__act--fold" onClick={() => useChat.getState().setOpen(false)} title="Fold the chat away (Esc)" aria-label="Collapse chat">
            <ChevronDown size={13} strokeWidth={2.25} aria-hidden />
          </button>
        </span>
      </header>

      <ul className="chat__list" ref={list}>
        {shown.length === 0 && (
          <li className="chat__empty">
            Nothing said here yet. A line reaches everyone standing in the same {key ? `2^${key.height}` : ''} cube, and the relay keeps none of it.
          </li>
        )}
        {shown.map((l, i) => (
          <Fragment key={l.id}>
            {/* The room changed: a rule with the new room's size, so a log
                that spans your walk still says which room each line was in. */}
            {(i === 0 || shown[i - 1].region !== l.region) && shown.length > 0 && (i > 0 || (key && l.region !== key.lookupId)) && (
              <li className="chat__divider" aria-hidden="true"><span>{l.region === key?.lookupId ? 'HERE' : `ANOTHER 2^${l.height}`}</span></li>
            )}
            <Line line={l} now={now} here={!key || l.region === key.lookupId} revealed={l.id === flashed} />
          </Fragment>
        ))}
      </ul>

      {picking && (
        <ul className="chat__picker" ref={picker} role="listbox" aria-label="Mention someone nearby">
          {matches.length === 0 && <li className="chat__pickempty"><AtSign size={11} strokeWidth={2.25} aria-hidden /> NO ONE NEARBY BY THAT NAME</li>}
          {matches.map((c, i) => <PickRow key={c.pubkey} c={c} active={i === highlight} onPick={pickMention} />)}
        </ul>
      )}

      <form
        className="chat__compose"
        onSubmit={(e) => { e.preventDefault(); sendKeepingCaret() }}
      >
        {/* The field's plate (styles.css "hud-style-3"): an input draws no ::before, so the line is its wrapper's. */}
        <span className="chat__field chamfered">
        <input
          ref={input}
          className="chat__input"
          value={draft}
          onChange={(e) => { useChat.getState().setDraft(e.target.value); trackCaret(e.target) }}
          onSelect={(e) => trackCaret(e.currentTarget)}
          onKeyDown={(e) => {
            // With the @ list open, the arrows move through it, Enter or Tab
            // picks, and Escape shuts the list before it folds the dock.
            if (picking) {
              if (e.key === 'Escape') { e.preventDefault(); setDismissed(typing.start); return }
              if (matches.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault()
                const step = e.key === 'ArrowDown' ? 1 : -1
                setHighlight((h) => (h + step + matches.length) % matches.length)
                return
              }
              if (matches.length > 0 && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pickMention(matches[highlight] ?? matches[0]); return }
            }
            // Enter on an empty line folds the dock, so Enter is its toggle (owner, 2026-12-16: "pressing ENTER when there
            // is no text in the chat box should close the chat, so ENTER is a toggle switch for it"), the mouse kept
            // captured as Esc keeps it. A held Enter's repeats (the one that unfolded it) fold nothing. With text,
            // Enter sends as ever and the dock stays open.
            if (e.key === 'Enter' && draft.trim() === '' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (!e.repeat) { if (heldAtOpen.current) closeAndRecapture(fold); else fold() }
              return
            }
            if (e.key === 'Escape') { e.preventDefault(); fold() }
          }}
          placeholder={!atHead ? 'Come back to your head to talk' : key ? 'Say something here, @ to mention' : 'Waiting for the scan of where you stand'}
          maxLength={MAX_CHAT_LENGTH}
          disabled={busy || !atHead}
          autoComplete="off"
          autoCapitalize="sentences"
          enterKeyHint="send"
          aria-label="Chat message"
          aria-expanded={picking}
          aria-autocomplete="list"
        />
        </span>
        <button className="chat__send chamfered" type="submit" disabled={busy || !atHead || draft.trim() === '' || !key} aria-label="Send" title={busy ? 'Sending' : 'Send (Enter)'}>
          <SendHorizontal size={15} strokeWidth={2.25} aria-hidden />
        </button>
      </form>
      {sendStatus === 'error' && sendError && <p className="chat__error">{sendError}</p>}
      {busy && <p className="chat__status">{sendStatus === 'signing' ? 'SIGNING' : 'SENDING'}</p>}
    </section>
  )
}
