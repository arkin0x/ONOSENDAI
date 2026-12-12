/**
 * AgentChat.tsx: the chat's AGENTS tab (owner ruling 2026-12-03, unified-inventory PROPOSAL-v2.1: "tab 2 Agent chat,
 * supporting several agents"; hud/ChatDock.tsx).
 *
 * The private talk with your agents, the same NIP-17 conversation TALK opens (hud/AgentTalk.tsx, store/useAgentDms.ts),
 * laid out as the region chat is: the messages, newest at the bottom, and a line to type into. With more than one
 * agent, a row of buttons acting as tabs picks which (hud/ui/ChipTabs.tsx, the BAG's look), each with how many are
 * unread from it; with one, its name and face. The agent shown is the one picked, else the one with the newest
 * unread message, else the first; once shown it stays until another is picked, so reading its messages (which puts
 * their dot out) never swaps it for another under your finger.
 *
 * STRATEGY, the quick orders and CLEAR HISTORY stay in TALK, a tap away on the icon beside the name: the tab is for
 * talking, and fits a phone. Opening the tab is opening the conversation (its unread goes out), as TALK is.
 */

import { useEffect, useState } from 'react'
import { nip19 } from 'nostr-tools'
import { SendHorizontal, SlidersHorizontal } from 'lucide-react'
import { useAgentConversation } from '../hooks/useAgentConversation'
import { useAgentUnread } from '../hooks/useAgentDmWatch'
import { useMyAgents } from '../hooks/useMyAgents'
import { useProfile } from '../hooks/useProfile'
import { setTalking } from '../store/useAgentDms'
import { useChat } from '../store/useChat'
import { useCyberspace } from '../store/useCyberspace'
import { profileLabel, useProfiles } from '../store/useProfiles'
import { DM_INBOX_TIP, TalkList } from './AgentTalk'
import { DmInboxSetup } from './DmInboxSetup'
import { ProfileBadge } from './ProfileBadge'
import { ChipTabs } from './ui/ChipTabs'

/** Long enough for real orders, short enough to stay one message (as TALK). */
const MAX_DM = 4000

/** The agent AGENTS shows: the one picked while it is still yours, else the newest unread, else the first. */
export function shownAgent(picked: string | null, agents: readonly string[], latestUnread: string | null): string | null {
  if (picked && agents.includes(picked)) return picked
  if (latestUnread && agents.includes(latestUnread)) return latestUnread
  return agents[0] ?? null
}

/** One agent's conversation: its messages and the line to type into. Keyed by the agent, so a switch starts clean. */
function AgentThread({ agent }: { agent: string }): JSX.Element {
  const talk = useAgentConversation(agent)
  const profile = useProfile(agent)
  const agentName = profile?.name || 'Your agent'
  const [draft, setDraft] = useState('')
  // The NO DM INBOX tip, opened by a tap: a title alone never shows on a phone.
  const [tip, setTip] = useState(false)
  const canSend = !talk.blocked && !talk.sending
  const send = (): void => {
    const text = draft.trim()
    if (!text || !canSend) return
    void talk.send(text).then((ok) => { if (ok) setDraft('') })
  }
  const noInbox = talk.blocked !== null && /^No DM inbox/.test(talk.blocked)
  return (
    <>
      {talk.blocked && (
        <p className="chatagents__notice">
          {noInbox
            ? <button className="tag tag--tap" onClick={() => setTip((t) => !t)} title={DM_INBOX_TIP} aria-expanded={tip}>NO DM INBOX</button>
            : talk.blocked}
        </p>
      )}
      {noInbox && tip && <div className="explain__well legend__note chatagents__tip">{DM_INBOX_TIP}</div>}
      {talk.myInbox.status === 'none' && <div className="chatagents__setup"><DmInboxSetup /></div>}
      {talk.reading === 'failed' && <p className="chatagents__notice" title={talk.readError ?? undefined}>Could not read your DM inbox.</p>}
      <TalkList talk={talk} agentName={agentName} className="chatagents__list" />
      <form className="chat__compose" onSubmit={(e) => { e.preventDefault(); send() }}>
        <span className="chat__field chamfered">
          <input
            className="chat__input"
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, MAX_DM))}
            placeholder={`Message ${agentName}`}
            maxLength={MAX_DM}
            disabled={!!talk.blocked}
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="send"
            aria-label={`Private message to ${agentName}`}
          />
        </span>
        <button className="chat__send chamfered" type="submit" disabled={!canSend || draft.trim() === ''} aria-label="Send" title={talk.sending ? 'Sending' : 'Send as a private NIP-17 message (Enter)'}>
          <SendHorizontal size={15} strokeWidth={2.25} aria-hidden />
        </button>
      </form>
      {talk.sendError && <p className="chat__error" role="status">{talk.sendError}</p>}
      {talk.sending && <p className="chat__status">SENDING</p>}
    </>
  )
}

export function AgentChat(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const { agents, status } = useMyAgents(me)
  const unread = useAgentUnread()
  const picked = useChat((s) => s.agent)
  const profiles = useProfiles((s) => s.profiles)
  const agent = shownAgent(picked, agents, unread.latest)
  // Shown is kept: reading its messages puts its unread out, which must not swap it for the next newest.
  useEffect(() => { if (agent && agent !== picked) useChat.setState({ agent }) }, [agent, picked])

  if (!agent) {
    return <p className="chatagents__empty">{status === 'loading' ? 'LOADING' : 'No agents yet.'}</p>
  }
  const label = (pk: string): string => profileLabel(profiles[pk], nip19.npubEncode(pk))
  return (
    <>
      <div className="chatagents__bar">
        {agents.length > 1
          ? (
            <ChipTabs
              className="chatagents__picker"
              label="Your agents"
              value={agent}
              onChange={(id) => useChat.setState({ agent: id })}
              tabs={agents.map((pk) => {
                const fresh = unread.byAgent[pk] ?? 0
                return { id: pk, label: label(pk), ...(fresh > 0 ? { count: fresh, title: `${fresh} new` } : {}) }
              })}
            />
          )
          : <span className="chatagents__who"><ProfileBadge pubkey={agent} tappable /></span>}
        <button className="chatdock__act chatagents__talk" onClick={() => setTalking(agent)} title="Strategy, quick orders and history" aria-label="Open TALK">
          <SlidersHorizontal size={12} strokeWidth={2.25} aria-hidden />
        </button>
      </div>
      <AgentThread key={agent} agent={agent} />
    </>
  )
}
