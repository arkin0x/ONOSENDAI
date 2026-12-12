/**
 * AgentTalk.tsx: the private conversation with one of your agents, opened
 * by TALK on its MY AGENTS row (arkinox, 2026-10-10, operator and agent DMs).
 *
 * Top to bottom: the STRATEGY line (the newest standing orders you sent, set
 * or replaced here), the history, the quick orders, and the composer. The
 * quick orders (COME TO ME, REPORT, HOLD, KEEP GOING) are not commands of any protocol:
 * each only writes a message into the composer, which you read and SEND, so
 * nothing goes out on one stray tap. COME TO ME carries your coordinate.
 * KEEP GOING is the one with a marker (lib/dm.ts CONTINUE_TAG, arkinox
 * 2026-10-11): sent, it renews the agent's spent session budget, read by the
 * agent's server rather than its model, so the work under way resumes.
 *
 * Everything is a NIP-17 DM (lib/dm.ts, store/useAgentDms.ts). Without a DM
 * inbox (kind 10050) on either side the conversation says "NO DM INBOX" with
 * a tooltip on what that is, and nothing is sent. When the one missing is
 * yours, SET UP DM INBOX publishes it, only on that explicit tap and after a
 * confirmation (DmInboxSetup.tsx; arkinox, 2026-10-13, replacing the old
 * rule that this app never publishes your 10050). House rules: no standing
 * paragraphs (the EXPLAIN pill holds the prose), lucide icons, uppercase
 * labels, and a card that fits a phone. Hooks stay above any return (hookOrder.test.ts).
 *
 * Under each message, the reactions to it (arkinox, 2026-10-12: "show the
 * reaction in the agent chat. then I'll know XOR has seen my messages"): a
 * small chip per emoji, 👀 titled "<agent> has seen this" with its time.
 * The history is kept on this device (lib/agentDmDb.ts), so it shows at once
 * when TALK opens; CLEAR HISTORY, behind a confirm, deletes it here.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ClipboardList, Copy, FastForward, Hand, MapPin, Send, Square, Target, Trash2, Volume2 } from 'lucide-react'
import { useAgentConversation, type AgentConversation } from '../hooks/useAgentConversation'
import { useEscape } from '../hooks/useEscape'
import { useProfile } from '../hooks/useProfile'
import type { DmReaction } from '../lib/dm'
import { formatAgo, formatStamp } from '../lib/time'
import { useCyberspace } from '../store/useCyberspace'
import { setTalking, useAgentDms } from '../store/useAgentDms'
import { ConfirmModal } from './ConfirmModal'
import { DmInboxSetup } from './DmInboxSetup'
import { Explanation } from './Explanation'
import { ProfileBadge } from './ProfileBadge'
import { ModalClose } from './ui/ModalClose'
import { CyberspaceLinkText } from './CyberspaceLinkText'

/** What a DM inbox is, for the tooltip on NO DM INBOX. */
export const DM_INBOX_TIP =
  'A DM inbox is a kind 10050 list naming the relays where someone reads private messages (NIP-17). Messages go only to those relays. Without yours, SET UP DM INBOX publishes one, only when you tap it and confirm; on a key made here, it is published for you. Your agent copies yours by itself.'

/** The quick orders: plain messages, written into the composer. */
export function quickOrders(coordHex: string): { label: string; title: string; text: string; keepGoing?: boolean }[] {
  return [
    {
      label: 'COME TO ME',
      title: 'Write an order to come to your coordinate',
      text: `COME TO ME. I am at ${coordHex}. Quote the ride to the stop nearest me, tell me the cost, then ride there and tell me when you arrive.`,
    },
    {
      label: 'REPORT',
      title: 'Write an order to report',
      text: 'REPORT. Tell me where you are, your chain status, your budget left, and what you are doing now.',
    },
    {
      label: 'HOLD',
      title: 'Write an order to hold',
      text: 'HOLD. Stop where you are. Make no move and spend nothing until I say so.',
    },
    {
      label: 'KEEP GOING',
      title: 'Write an order that renews your agent\'s spent compute budget, so the work under way resumes',
      text: 'KEEP GOING. Your budget is renewed: resume the work under way where it stopped.',
      keepGoing: true,
    },
  ]
}

const ORDER_ICONS = [MapPin, ClipboardList, Hand, FastForward]

/** How long a tapped COPY says COPIED. */
const COPIED_MS = 1200

/** Whether this browser can speak (Web Speech API); the button is left out where it cannot. */
export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

/**
 * COPY, under every message: the agent's (arkinox, 2026-10-11) and your own
 * (arkinox, 2026-12-06: "i need a copy button on my messages to my Agent in
 * TALK, just like the copy button on my agent's messages"). It copies the
 * message's exact text. With no clipboard, or one that refuses, it says
 * FAILED for as long as COPIED would show (the word, not COULD NOT COPY, so
 * it fits the cell). COPY, COPIED and FAILED share one cell, the unshown
 * words kept hidden, so the button is always as wide as the longest and
 * tapping it never moves anything.
 */
function CopyAction({ text }: { text: string }): JSX.Element {
  const [flash, setFlash] = useState<'copied' | 'failed' | null>(null)
  const show = (f: 'copied' | 'failed'): void => { setFlash(f); window.setTimeout(() => setFlash(null), COPIED_MS) }
  const copy = (): void => {
    let wrote: Promise<void> | undefined
    try { wrote = navigator.clipboard?.writeText(text) } catch { wrote = undefined }
    if (!wrote) { show('failed'); return }
    wrote.then(() => show('copied'), () => show('failed'))
  }
  const word = (w: 'copied' | 'failed' | null, label: string): JSX.Element => (
    <span className={flash === w ? '' : 'is-off'} aria-hidden={flash !== w}>{label}</span>
  )
  return (
    <button className="talk__act" onClick={copy} title="Copy this message">
      <Copy size={10} aria-hidden />
      <span className="talk__act-label">
        {word(null, 'COPY')}
        {word('copied', 'COPIED')}
        {word('failed', 'FAILED')}
      </span>
    </button>
  )
}

/**
 * COPY and SPEAK under one of the agent's messages (arkinox, 2026-10-11).
 * SPEAK reads it aloud with the browser's own voice; tapped again, or when
 * another message starts speaking, it stops. Nothing leaves the device.
 */
function MessageActions({ id, text, speaking, setSpeaking }: { id: string; text: string; speaking: string | null; setSpeaking: (id: string | null) => void }): JSX.Element {
  const on = speaking === id
  const speak = (): void => {
    const synth = window.speechSynthesis
    synth.cancel()
    if (on) { setSpeaking(null); return }
    const u = new SpeechSynthesisUtterance(text)
    u.onend = () => setSpeaking(null)
    u.onerror = () => setSpeaking(null)
    setSpeaking(id)
    synth.speak(u)
  }
  return (
    <span className="talk__acts">
      <CopyAction text={text} />
      {canSpeak() && (
        <button className={`talk__act ${on ? 'is-on' : ''}`} onClick={speak} title={on ? 'Stop reading aloud' : 'Read this message aloud'} aria-pressed={on}>
          {on ? <Square size={10} aria-hidden /> : <Volume2 size={10} aria-hidden />} {on ? 'STOP' : 'SPEAK'}
        </button>
      )}
    </span>
  )
}

/** The emoji the agent sends on seeing a message (arkinox, 2026-10-12). */
export const SEEN_EMOJI = '👀'

/** A reaction's tooltip: "XOR has seen this" for the seen emoji, with the time. */
export function reactionTitle(r: Pick<DmReaction, 'content' | 'at'>, who: string): string {
  const what = r.content === SEEN_EMOJI ? `${who} has seen this` : `${who} reacted ${r.content || '+'}`
  return `${what} · ${formatStamp(r.at)}`
}

/** The reaction chips under one message: one per emoji per person, the earliest of each. */
function Reactions({ list, me, agentName }: { list: DmReaction[]; me: string; agentName: string }): JSX.Element {
  const shown = new Map<string, DmReaction>()
  for (const r of list) { const k = `${r.from}:${r.content}`; if (!shown.has(k)) shown.set(k, r) }
  return (
    <span className="talk__reacts">
      {[...shown.values()].map((r) => (
        <span key={r.id} className="talk__react" title={reactionTitle(r, r.from === me ? 'You' : agentName)} aria-label={reactionTitle(r, r.from === me ? 'You' : agentName)}>{r.content || '+'}</span>
      ))}
    </span>
  )
}

/** Within this many pixels of the bottom, the list follows new messages. */
const STICK_PX = 48

/** The first message at least partly in view, and its offset from the list's top edge. */
function topVisible(list: HTMLElement): { id: string; offset: number } | null {
  const top = list.getBoundingClientRect().top
  for (const item of list.querySelectorAll<HTMLElement>('[data-msg]')) {
    const r = item.getBoundingClientRect()
    if (r.bottom > top) return { id: item.dataset.msg!, offset: r.top - top }
  }
  return null
}

/** Long enough for real orders, short enough to stay one message. */
const MAX_DM = 4000

/**
 * The messages of one conversation, oldest at the top, with their reactions, COPY and SPEAK: the TALK modal's history
 * and the chat's AGENTS tab (hud/AgentChat.tsx) draw the same list.
 */
export function TalkList({ talk, agentName, className }: { talk: AgentConversation; agentName: string; className?: string }): JSX.Element {
  // The message being read aloud, if any; speech stops when the list goes.
  const [speaking, setSpeaking] = useState<string | null>(null)
  useEffect(() => () => { if (canSpeak()) window.speechSynthesis.cancel() }, [])
  const listRef = useRef<HTMLOListElement>(null)
  // Where the reader is (arkinox, 2026-10-11: "the conversation box keeps
  // resetting and shifting as messages are decrypted in the history"). The
  // history decrypts a message at a time and sorts each one in by time, so
  // older messages land above what is being read. The list follows the
  // newest message only while the reader is at the bottom; otherwise the
  // message at the top of the view stays exactly where it was.
  const stick = useRef(true)
  const anchor = useRef<{ id: string; offset: number } | null>(null)
  const onListScroll = (): void => {
    const el = listRef.current
    if (!el) return
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX
    anchor.current = topVisible(el)
  }
  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    if (stick.current) { el.scrollTop = el.scrollHeight; return }
    const a = anchor.current
    const item = a ? el.querySelector<HTMLElement>(`[data-msg="${a.id}"]`) : null
    if (a && item) el.scrollTop += (item.getBoundingClientRect().top - el.getBoundingClientRect().top) - a.offset
    anchor.current = topVisible(el)
    // Reactions grow a message too, and the history kept on this device lands
    // in one batch before the relays answer: both go through the same anchor.
  }, [talk.messages, talk.reactions])

  return (
    <ol className={`talk__list${className ? ` ${className}` : ''}`} ref={listRef} aria-label="Messages" onScroll={onListScroll}>
      {talk.messages.map((m) => {
        const mine = m.from === talk.me
        return (
          <li key={m.id} data-msg={m.id} className={`talk__msg ${mine ? 'talk__msg--mine' : ''}`}>
            <span className="talk__meta" title={formatStamp(m.at)}>
              {mine ? 'YOU' : 'AGENT'}{m.strategy ? ' · STRATEGY' : ''}{m.keepGoing ? ' · KEEP GOING' : ''} · {formatAgo(m.at)}
            </span>
            <span className="talk__text"><CyberspaceLinkText text={m.text} /></span>
            {talk.reactions[m.id] && <Reactions list={talk.reactions[m.id]} me={talk.me} agentName={agentName} />}
            {mine
              ? <span className="talk__acts"><CopyAction text={m.text} /></span>
              : <MessageActions id={m.id} text={m.text} speaking={speaking} setSpeaking={setSpeaking} />}
          </li>
        )
      })}
      {talk.messages.length === 0 && (
        <li className="avatars__empty">{!talk.historyLoaded ? 'Loading history…' : talk.myInbox.status === 'loading' ? 'Reading your DM inbox…' : talk.myInbox.status === 'ready' ? 'No messages yet.' : 'No messages to show.'}</li>
      )}
    </ol>
  )
}

export function AgentTalk({ agent, onClose }: { agent: string; onClose: () => void }): JSX.Element {
  const talk = useAgentConversation(agent)
  const agentProfile = useProfile(agent)
  const agentName = agentProfile?.name || 'Your agent'
  // CLEAR HISTORY asks first: it deletes what this device keeps.
  const [confirmClear, setConfirmClear] = useState(false)
  const coordHex = useCyberspace((s) => s.coordHex())
  const [draft, setDraft] = useState('')
  // Set by KEEP GOING: the draft goes out with the marker. Cleared when the
  // draft empties or another order replaces it.
  const [keepGoing, setKeepGoing] = useState(false)
  // null while the STRATEGY line only shows; text while it is being set.
  const [strategyDraft, setStrategyDraft] = useState<string | null>(null)
  // The NO DM INBOX tip, opened by a tap: a title alone never shows on a phone.
  const [tip, setTip] = useState(false)
  useEscape('modal', true, onClose)

  const canSend = !talk.blocked && !talk.sending
  const send = (): void => {
    const text = draft.trim()
    if (!text || !canSend) return
    void talk.send(text, false, keepGoing).then((ok) => { if (ok) { setDraft(''); setKeepGoing(false) } })
  }
  const sendStrategy = (): void => {
    const text = strategyDraft?.trim()
    if (!text || !canSend) return
    void talk.send(text, true).then((ok) => { if (ok) setStrategyDraft(null) })
  }
  const noInbox = talk.blocked !== null && /^No DM inbox/.test(talk.blocked)
  // A stray tap outside must not throw away an order being written: with a
  // draft the backdrop does nothing, and the close button or Escape still close.
  const backdrop = (): void => { if (!draft.trim() && !strategyDraft?.trim()) onClose() }

  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label="Talk to your agent" onPointerDown={backdrop}>
      <div className="modal__card login talk" onPointerDown={(e) => e.stopPropagation()}>
        <div className="login__head">
          <h2 className="modal__title talk__title">TALK <ProfileBadge pubkey={agent} tappable /></h2>
          <button className="avatars__go talk__clear" onClick={() => setConfirmClear(true)} disabled={talk.messages.length === 0} title="Delete this conversation's messages kept on this device">
            <Trash2 size={10} aria-hidden /> CLEAR HISTORY
          </button>
          <ModalClose onClose={onClose} />
        </div>

        {talk.blocked && (
          <p className="notice talk__notice">
            {noInbox ? (
              <>
                <button className="tag tag--tap" onClick={() => setTip((t) => !t)} title={DM_INBOX_TIP} aria-expanded={tip}>NO DM INBOX</button>
                {' '}{talk.blocked.replace(/^No DM inbox: /, '')}
              </>
            ) : talk.blocked}
          </p>
        )}
        {noInbox && tip && <div className="explain__well legend__note">{DM_INBOX_TIP}</div>}
        {talk.myInbox.status === 'none' && <div className="talk__setup"><DmInboxSetup /></div>}
        {talk.reading === 'failed' && <p className="notice talk__notice" title={talk.readError ?? undefined}>Could not read your DM inbox.</p>}
        {talk.reading !== 'failed' && talk.readError && <p className="notice talk__notice">{talk.readError}</p>}

        <div className="talk__strategy" title="Standing orders: your agent keeps the newest STRATEGY and rereads it every turn.">
          <span className="legend__label">Strategy</span>
          {strategyDraft === null ? (
            <>
              <span className={`talk__strategy-text ${talk.strategy ? '' : 'is-empty'}`}>{talk.strategy?.text ?? 'NONE SET'}</span>
              <button className="avatars__go" onClick={() => setStrategyDraft(talk.strategy?.text ?? '')} disabled={!!talk.blocked}>
                <Target size={10} /> {talk.strategy ? 'REPLACE' : 'SET'}
              </button>
            </>
          ) : (
            <div className="talk__strategy-edit">
              <textarea
                className="shards__textarea"
                value={strategyDraft}
                onChange={(e) => setStrategyDraft(e.target.value.slice(0, MAX_DM))}
                placeholder="Standing orders for your agent"
                rows={3}
                autoFocus
              />
              <div className="shards__actions">
                <button className="avatars__go" onClick={() => setStrategyDraft(null)}>CANCEL</button>
                <button className="avatars__go" onClick={sendStrategy} disabled={!canSend || !strategyDraft.trim()}>
                  {talk.sending ? 'SENDING' : 'SEND STRATEGY'}
                </button>
              </div>
            </div>
          )}
        </div>

        <TalkList talk={talk} agentName={agentName} />

        <div className="talk__orders">
          {quickOrders(coordHex).map((o, i) => {
            const Icon = ORDER_ICONS[i]
            return (
              <button key={o.label} className="avatars__go" title={o.title} onClick={() => { setDraft(o.text); setKeepGoing(!!o.keepGoing) }} disabled={!!talk.blocked}>
                <Icon size={10} /> {o.label}
              </button>
            )
          })}
        </div>

        <div className="talk__compose">
          <textarea
            className="shards__textarea"
            value={draft}
            onChange={(e) => { const v = e.target.value.slice(0, MAX_DM); setDraft(v); if (!v.trim()) setKeepGoing(false) }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send() }}
            placeholder="A private message to your agent"
            rows={2}
            disabled={!!talk.blocked}
          />
          <button className="avatars__go talk__send" onClick={send} disabled={!canSend || !draft.trim()} title="Send as a private NIP-17 message">
            <Send size={10} /> {talk.sending ? 'SENDING' : keepGoing ? 'SEND KEEP GOING' : 'SEND'}
          </button>
        </div>
        {talk.sendError && <p className="notice talk__notice" role="status">{talk.sendError}</p>}

        <Explanation>
          Everything here is a private NIP-17 message between you and your
          agent, sent only to its DM inbox, with a copy to yours. Its
          server&apos;s waker starts your AI when a message arrives, and a 👀
          under your message means the agent has seen it. STRATEGY is standing
          orders, reread every turn. The quick orders only write a message for
          you to send; KEEP GOING also renews a spent compute budget once.
          No DM inbox? SET UP DM INBOX publishes yours after you confirm.
          Messages are kept decrypted on this device so they open at once;
          CLEAR HISTORY deletes them here.
        </Explanation>
        {confirmClear && (
          <ConfirmModal
            title="CLEAR HISTORY"
            body="Delete this conversation's messages kept on this device. They stay on the relays and on your other devices, and are not decrypted here again."
            confirmLabel="CLEAR HISTORY"
            onConfirm={() => { setConfirmClear(false); void talk.clear() }}
            onCancel={() => setConfirmClear(false)}
          />
        )}
      </div>
    </div>,
    document.body,
  )
}

/**
 * The TALK modal, wherever it was asked for: TALK on an agent's row, or the
 * icon beside the agent's name on the chat's AGENTS tab (hud/AgentChat.tsx).
 * Mounted once, from App, so it does not depend on the AGENTS panel being on
 * screen.
 */
export function AgentTalkHost(): JSX.Element | null {
  const talking = useAgentDms((s) => s.talking)
  if (!talking) return null
  return <AgentTalk key={talking} agent={talking} onClose={() => setTalking(null)} />
}
