/**
 * chatTabs.test.tsx - CHAT as a tabbed overlay (owner ruling 2026-12-03, unified-inventory PROPOSAL-v2.1: "CHAT
 * becomes a tabbed overlay: tab 1 (default) region chat; tab 2 Agent chat, supporting several agents; tab 3
 * notifications").
 *
 * - The open dock has three tabs, CHAT first and on show by default; each shows its own body.
 * - NOTIFICATIONS on show is the notifications list open: its new rows keep their dots, and leaving the tab or
 *   folding the dock reads them, as closing the old modal did.
 * - What is unread waits on its tab (and the folded chip): the notifications count, the agents' count.
 * - A notification's VIEW does its action from inside the tab: a card stacks over the dock, which is there again when
 *   it closes; a chat tag goes to its line on CHAT; going out into the world folds the dock.
 * - The toast opens the dock on NOTIFICATIONS (an agent's message: AGENTS, on that agent).
 * - AGENTS with several agents: one button each, the newest unread shown first and kept while it is read.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
// The list's end-of-page watcher: a page that never scrolls.
;(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver ??= class { observe(): void {} disconnect(): void {} }

/** The published shard the relays hold, when a test puts one there. */
const relayHeld = vi.hoisted(() => ({ shard: null as unknown }))
/** The agents this identity has (hooks/useMyAgents), set per test. */
const mine = vi.hoisted(() => ({ agents: [] as string[], status: 'ready' as 'loading' | 'ready' | 'error' }))
/** Which conversations were opened (hooks/useAgentConversation), in order. */
const talks = vi.hoisted(() => ({ opened: [] as string[] }))

vi.mock('../../lib/relay', async (real) => ({
  ...(await real<typeof import('../../lib/relay')>()),
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  publishTo: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async (_relays: string[], filter: { kinds?: number[] }) => (filter.kinds?.includes(33331) && relayHeld.shard ? [relayHeld.shard] : [])),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  askEach: vi.fn(async () => []),
  askRelay: vi.fn(async (url: string) => ({ url, outcome: 'answered', events: [] })),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/inbox', async (real) => ({ ...(await real<typeof import('../../lib/inbox')>()), relaysFor: async () => ['wss://relay.test'] }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../lib/chime', () => ({ chime: vi.fn() }))
// The folded spot on screen on your avatar: CHAT's chip, not the star (lib/starred.ts bottomChip, tested on its own).
vi.mock('../../lib/starred', async (real) => ({ ...(await real<typeof import('../../lib/starred')>()), bottomChip: () => 'chat' }))
// The open chat keeps target markers clear of itself (hooks/useCover useGuard), which listens on a real window.
vi.mock('../../hooks/useCover', async (real) => ({ ...(await real<typeof import('../../hooks/useCover')>()), useGuard: () => () => {} }))
vi.mock('../../hooks/useMyAgents', async (real) => ({
  ...(await real<typeof import('../../hooks/useMyAgents')>()),
  useMyAgents: () => ({ agents: mine.agents, status: mine.status, refresh: () => {} }),
}))
// One agent's conversation, standing in for the NIP-17 machinery (store/useAgentDms.ts, tested on its own): opening it
// reads it, as openConversation's markRead does.
vi.mock('../../hooks/useAgentConversation', async () => {
  const { useEffect } = await import('react')
  const { useAgentDms } = await import('../../store/useAgentDms')
  return {
    useAgentConversation: (agent: string) => {
      useEffect(() => {
        talks.opened.push(agent)
        useAgentDms.setState((s) => ({ unread: { ...s.unread, [agent]: { ids: [], at: 0 } } }))
      }, [agent])
      return {
        messages: [{ id: `m-${agent}`, from: agent, to: 'me', text: `hello from ${agent.slice(0, 4)}`, at: 1_800_000_000, strategy: false }],
        reactions: {}, historyLoaded: true, strategy: null, me: 'me', myInbox: { status: 'ready', relays: [] }, agentInbox: { status: 'ready', relays: [] },
        blocked: null, reading: 'live', readError: null, sending: false, sendError: null, send: async () => true, clear: async () => {},
      }
    },
  }
})

import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { newShard } from 'sno-core/shards'
import { objectFromEvent } from 'sno-core/feed'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useChat } from '../../store/useChat'
import { useNotifications } from '../../store/useNotifications'
import { useCyberspace } from '../../store/useCyberspace'
import { useAgentDms } from '../../store/useAgentDms'
import { useMutes } from '../../store/useMutes'
import { usePublicShard } from '../../store/usePublicShard'
import { useModalFocus } from '../../store/useModalFocus'
import { useProfileView } from '../../store/useProfileView'
import { publicObjectTemplate } from '../../lib/published'
import { escapeTop } from '../../hooks/useEscape'
import { leaveModals, stackedOpen } from '../modalStack'
import { ChatDock, CHAT_TABS, badgeCount } from '../ChatDock'
import { NotificationsToast, view } from '../Notifications'
import { PublicShardModal } from '../SecretModal'
import { shownAgent } from '../AgentChat'
import type { Notification } from '../../lib/notifications'

const mySk = generateSecretKey()
const ME = getPublicKey(mySk)
const THEM = getPublicKey(generateSecretKey())
const AGENT_A = 'a1'.repeat(32)
const AGENT_B = 'b2'.repeat(32)
const T0 = 1_800_000_000

function note(over: Partial<Notification> & Pick<Notification, 'id' | 'createdAt' | 'on' | 'what'>): Notification {
  return { from: THEM, content: '+', sealed: false, ciphertext: null, bag: null, ...over }
}
const ADDRESS = `33331:${ME}:maze-kit/skulls`
const notes: Notification[] = [
  note({ id: 'a'.repeat(64), createdAt: T0 + 30, what: 'reaction', content: '🔥', on: { type: 'item', id: 'f'.repeat(64), address: ADDRESS, kind: 33331 } }),
  note({ id: 'b'.repeat(64), createdAt: T0 + 20, what: 'comment', content: 'nice move', on: { type: 'action', id: 'e'.repeat(64) } }),
  note({ id: '1'.repeat(64), createdAt: T0 + 5, what: 'mention', content: 'hi', on: { type: 'chat', id: '1'.repeat(64) } }),
]

/** The notifications store as a page of `notes` leaves it, seen up to `lastSeen`. */
function seed(lastSeen: number): void {
  useNotifications.setState({ me: ME, items: notes, opened: {}, lastSeen, loading: false, done: true, trouble: null, open: false, shown: null })
}

function publishedShard(): ReturnType<typeof finalizeEvent> {
  const shard = { ...newShard('Skulls'), id: 'maze-kit/skulls', vertices: [{ p: [0, 0, 0], c: [255, 0, 0] }, { p: [1, 0, 0], c: [0, 255, 0] }, { p: [0, 1, 0], c: [0, 0, 255] }], faces: [[0, 1, 2]] } as ReturnType<typeof newShard>
  return finalizeEvent(publicObjectTemplate(shard, T0), mySk)
}

const tabs = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'button' && h.props.role === 'tab' && String(h.props.className).includes('chatdock__tab'))
const tab = (m: Mounted, word: string): Host => tabs(m).find((h) => textOf(h).startsWith(word))!
const press = async (h: Host): Promise<void> => { (h.props.onClick as () => void)(); await settled() }
const rows = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'li' && String(h.props.className ?? '').includes('notif__row'))
const markOn = (h: Host): string | null => {
  const mark = h.children.find((c): c is Host => typeof c !== 'string' && String(c.props.className ?? '').includes('chatdock__tabmark'))
  return mark ? `${String(mark.props.className).split(' ')[0]}:${textOf(mark)}` : null
}

// A server render reads a store's server snapshot, its initial state: copied from the live state first.
const sync = (): void => {
  for (const store of [useChat, useNotifications, useMutes, useAgentDms, useCyberspace] as const) Object.assign(store.getInitialState(), store.getState())
}
const chipHtml = (): string => { sync(); return renderToString(createElement(ChatDock)) }

let mounted: Mounted | null = null
beforeEach(() => {
  localStorage.clear()
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: ME } })
  useChat.setState({ lines: [], open: true, tab: 'chat', agent: null, unread: 0, mentionsUnread: 0, revealId: null, muted: true, draft: '' })
  useAgentDms.setState({ me: ME, unread: {}, talking: null })
  mine.agents = []
  mine.status = 'ready'
  talks.opened = []
  relayHeld.shard = null
  seed(T0 + 100)
})
afterEach(async () => {
  await mounted?.unmount()
  mounted = null
  leaveModals()
  useChat.setState({ open: false, tab: 'chat' })
  usePublicShard.setState({ object: null })
  useProfileView.setState({ pubkey: null, editing: false })
  useModalFocus.setState({ target: null, at: 0 })
})

describe('the tabs', () => {
  it('are CHAT, AGENTS and NOTIFICATIONS, in that order, CHAT on show by default with the region\'s talk', async () => {
    expect(CHAT_TABS.map((t) => t.word)).toEqual(['CHAT', 'AGENTS', 'NOTIFICATIONS'])
    useChat.getState().setOpen(false)
    useChat.getState().setOpen(true)
    mounted = await mount(<ChatDock />)
    expect(tabs(mounted).map(textOf)).toEqual(['CHAT', 'AGENTS', 'NOTIFICATIONS'])
    expect(tabs(mounted).map((h) => h.props['aria-selected'])).toEqual([true, false, false])
    // The BAG's tab look (styles.css .terrain-sheet__tab).
    for (const h of tabs(mounted)) expect(String(h.props.className)).toContain('terrain-sheet__tab')
    expect(mounted.all().some((h) => h.type === 'ul' && h.props.className === 'chat__list')).toBe(true)
    expect(mounted.all().some((h) => h.type === 'input' && h.props['aria-label'] === 'Chat message')).toBe(true)
  })

  it('each tab shows its own body, and only one at a time', async () => {
    mounted = await mount(<ChatDock />)
    await press(tab(mounted, 'NOTIFICATIONS'))
    expect(useChat.getState().tab).toBe('notifications')
    expect(rows(mounted)).toHaveLength(3)
    expect(mounted.all().some((h) => h.props.className === 'chat__list')).toBe(false)
    await press(tab(mounted, 'AGENTS'))
    expect(useChat.getState().tab).toBe('agents')
    expect(rows(mounted)).toHaveLength(0)
    expect(mounted.says('No agents yet.')).toBe(true)
    await press(tab(mounted, 'CHAT'))
    expect(mounted.all().some((h) => h.props.className === 'chat__list')).toBe(true)
  })

  it('unfolding by the chip, `/`, a tag or a line arriving opens on CHAT, whatever was on show before', () => {
    useChat.getState().openTab('notifications')
    useChat.getState().setOpen(false)
    useChat.getState().setOpen(true)
    expect(useChat.getState().tab).toBe('chat')
    useChat.getState().openTab('agents')
    useChat.getState().reveal('x')
    expect(useChat.getState().tab).toBe('chat')
  })

  it('NOTIFICATIONS on show is the list open; leaving the tab reads what it showed, and so does folding', async () => {
    seed(T0 + 15)
    mounted = await mount(<ChatDock />)
    await press(tab(mounted, 'NOTIFICATIONS'))
    expect(useNotifications.getState().open).toBe(true)
    // New ones keep the dot and the lit row while the tab is up.
    expect(rows(mounted).map((r) => String(r.props.className).includes('is-new'))).toEqual([true, true, false])
    expect(useNotifications.getState().lastSeen).toBe(T0 + 15)
    await press(tab(mounted, 'CHAT'))
    expect(useNotifications.getState().open).toBe(false)
    expect(useNotifications.getState().lastSeen).toBe(T0 + 30)
    // Folding from the tab reads it too.
    useNotifications.setState({ items: [note({ id: '9'.repeat(64), createdAt: T0 + 50, what: 'reaction', on: { type: 'action', id: 'e'.repeat(64) } }), ...notes] })
    useChat.getState().openTab('notifications')
    await settled()
    expect(useNotifications.getState().open).toBe(true)
    escapeTop()
    await settled()
    expect(useChat.getState().open).toBe(false)
    expect(useNotifications.getState().lastSeen).toBe(T0 + 50)
  })
})

describe('the unread counts', () => {
  it('NOTIFICATIONS carries how many are unread while another tab is on show, and none while it is', async () => {
    seed(T0 + 15)
    mounted = await mount(<ChatDock />)
    expect(markOn(tab(mounted, 'NOTIFICATIONS'))).toBe('chatdock__count:2')
    expect(tab(mounted, 'NOTIFICATIONS').props['aria-label']).toBe('NOTIFICATIONS, 2 unread')
    await press(tab(mounted, 'NOTIFICATIONS'))
    expect(markOn(tab(mounted, 'NOTIFICATIONS'))).toBeNull()
    // Read on leaving: no count after.
    await press(tab(mounted, 'CHAT'))
    expect(markOn(tab(mounted, 'NOTIFICATIONS'))).toBeNull()
  })

  it('a muted one or a quiet one is not counted', async () => {
    seed(T0 + 15)
    useNotifications.setState({ items: notes.map((n, i) => (i === 0 ? { ...n, quiet: true } : n)) })
    mounted = await mount(<ChatDock />)
    expect(markOn(tab(mounted, 'NOTIFICATIONS'))).toBe('chatdock__count:1')
  })

  it('AGENTS carries how many messages from your agents are unopened; CHAT the dot, or the @ for a tag', async () => {
    mine.agents = [AGENT_A, AGENT_B]
    useAgentDms.setState({ unread: { [AGENT_A]: { ids: ['x', 'y'], at: 5 }, [AGENT_B]: { ids: ['z'], at: 9 } } })
    useChat.getState().openTab('notifications')
    useChat.setState({ unread: 3, mentionsUnread: 0 })
    mounted = await mount(<ChatDock />)
    expect(markOn(tab(mounted, 'AGENTS'))).toBe('chatdock__count:3')
    expect(markOn(tab(mounted, 'CHAT'))).toBe('chatdock__dot:')
    useChat.setState({ mentionsUnread: 2 })
    await settled()
    expect(markOn(tab(mounted, 'CHAT'))).toBe('chatdock__at:@2')
    // CHAT on show reads its lines.
    await press(tab(mounted, 'CHAT'))
    expect(useChat.getState().unread).toBe(0)
    expect(useChat.getState().mentionsUnread).toBe(0)
  })

  it('a line arriving while another tab is on show is counted on CHAT and never switches the tab', async () => {
    useChat.getState().openTab('notifications')
    const { chatInnerTemplate, bagTemplate, CHAT_BAG_KIND } = await import('../../lib/hidden')
    const { useSecrets } = await import('../../store/useSecrets')
    const key = new Uint8Array(32).map((_, i) => (i * 7 + 3) & 0xff)
    const region = 'ab'.repeat(32)
    useSecrets.setState({ current: { [region]: { keyHex: Array.from(key, (x) => x.toString(16).padStart(2, '0')).join(''), height: 12 } } })
    useCyberspace.setState({ anchorPlane: 0, headPlane: 0 })
    const sk = generateSecretKey()
    const inner = finalizeEvent(chatInnerTemplate('hey', { x: 1n, y: 2n, z: 3n }, 0, Math.floor(Date.now() / 1000), region), sk)
    await useChat.getState().receive(finalizeEvent(await bagTemplate([inner], key, region, 12, Math.floor(Date.now() / 1000), CHAT_BAG_KIND), sk))
    expect(useChat.getState().tab).toBe('notifications')
    expect(useChat.getState().open).toBe(true)
    expect(useChat.getState().unread).toBe(1)
  })

  it('the folded chip shows the count of notifications and agent messages waiting, the @ before it, the dot after', () => {
    useChat.setState({ open: false })
    seed(T0 + 15)
    let html = chipHtml()
    expect(html).toContain('chatdock__count')
    expect(html).toContain('>2</span>')
    expect(html).toContain('Open chat, 2 unread')
    useChat.setState({ mentionsUnread: 1 })
    html = chipHtml()
    expect(html).toContain('chatdock__at')
    expect(html).not.toContain('chatdock__count')
    useChat.setState({ mentionsUnread: 0, unread: 4 })
    seed(T0 + 100)
    html = chipHtml()
    expect(html).toContain('chatdock__dot')
    expect(html).not.toContain('chatdock__count')
    expect(badgeCount(7)).toBe('7')
    expect(badgeCount(140)).toBe('99+')
  })
})

describe('a notification\'s VIEW from inside the tab', () => {
  it('opens its card over the dock, which stays on NOTIFICATIONS; Escape on the card comes back to the tab', async () => {
    relayHeld.shard = publishedShard()
    useChat.getState().openTab('notifications')
    mounted = await mount(<><ChatDock /><PublicShardModal /></>)
    await mounted.press(/^VIEW$/)
    await settled()
    expect(usePublicShard.getState().object?.address).toBe(ADDRESS)
    expect(useChat.getState().open).toBe(true)
    expect(useChat.getState().tab).toBe('notifications')
    expect(useNotifications.getState().open).toBe(true)
    expect(stackedOpen()).toBeGreaterThanOrEqual(1)
    expect(escapeTop()).toBe(true)
    await settled()
    expect(usePublicShard.getState().object).toBeNull()
    expect(useChat.getState().open).toBe(true)
    expect(useChat.getState().tab).toBe('notifications')
    expect(rows(mounted)).toHaveLength(3)
    // Escape again folds the dock.
    expect(escapeTop()).toBe(true)
    await settled()
    expect(useChat.getState().open).toBe(false)
  })

  it('a tag goes to its line on CHAT', async () => {
    // The stores only: the test renderer has no page for the line to be scrolled into view on.
    useChat.getState().openTab('notifications')
    await settled()
    expect(useNotifications.getState().open).toBe(true)
    expect(await view(notes[2])).toBeNull()
    await settled()
    expect(useChat.getState().open).toBe(true)
    expect(useChat.getState().tab).toBe('chat')
    expect(useChat.getState().revealId).toBe(notes[2].id)
    expect(useNotifications.getState().open).toBe(false)
  })

  it('going out into the world folds the dock, as it closed the modal', async () => {
    useChat.getState().openTab('notifications')
    mounted = await mount(<ChatDock />)
    leaveModals()
    await settled()
    expect(useChat.getState().open).toBe(false)
    expect(useNotifications.getState().open).toBe(false)
  })

  it('an avatar in a row opens the profile over the dock', async () => {
    useChat.getState().openTab('notifications')
    mounted = await mount(<ChatDock />)
    const taps = mounted.all().filter((h) => h.type === 'button' && String(h.props.className ?? '').includes('profile-tap'))
    expect(taps.length).toBeGreaterThanOrEqual(6)
    ;(taps[0].props.onClick as (e: unknown) => void)({ stopPropagation: () => {}, preventDefault: () => {} })
    await settled()
    expect(useProfileView.getState().pubkey).toBe(THEM)
    expect(useChat.getState().tab).toBe('notifications')
  })

  it('a VIEW answered after the tab was left opens nothing', async () => {
    relayHeld.shard = publishedShard()
    useChat.getState().openTab('notifications')
    await settled()
    const pending = view(notes[0])
    useChat.getState().openTab('chat')
    expect(await pending).toBeNull()
    expect(usePublicShard.getState().object).toBeNull()
  })

  it('the shard card opened from a VIEW is the published card', async () => {
    usePublicShard.getState().open(objectFromEvent(publishedShard())!)
    mounted = await mount(<PublicShardModal />)
    expect(mounted.says('PUBLIC')).toBe(true)
  })
})

describe('the toast', () => {
  it('opens the dock on NOTIFICATIONS, and steps aside while that tab is on show', async () => {
    useChat.setState({ open: false })
    seed(T0 + 15)
    mounted = await mount(<NotificationsToast />)
    await mounted.press(/more/)
    expect(useChat.getState().open).toBe(true)
    expect(useChat.getState().tab).toBe('notifications')
    expect(useNotifications.getState().open).toBe(true)
    await settled()
    expect(mounted.all()).toHaveLength(0)
  })

  it('a single tag goes straight to its line on CHAT', async () => {
    useChat.setState({ open: false })
    useNotifications.setState({ items: [notes[2]], lastSeen: T0 })
    mounted = await mount(<NotificationsToast />)
    await mounted.press(/tagged you/)
    expect(useChat.getState().tab).toBe('chat')
    expect(useChat.getState().revealId).toBe(notes[2].id)
  })

  it('an agent\'s message opens AGENTS on that agent', async () => {
    useChat.setState({ open: false })
    mine.agents = [AGENT_A, AGENT_B]
    useAgentDms.setState({ unread: { [AGENT_B]: { ids: ['z'], at: 9 } } })
    mounted = await mount(<NotificationsToast />)
    await mounted.press(/messaged you/)
    expect(useChat.getState().open).toBe(true)
    expect(useChat.getState().tab).toBe('agents')
    expect(useChat.getState().agent).toBe(AGENT_B)
    expect(useAgentDms.getState().talking).toBeNull()
  })
})

describe('AGENTS with several agents', () => {
  it('one button each; the newest unread shown, kept once read, and a tap switches', async () => {
    mine.agents = [AGENT_A, AGENT_B]
    useAgentDms.setState({ unread: { [AGENT_A]: { ids: ['x'], at: 5 }, [AGENT_B]: { ids: ['z'], at: 9 } } })
    useChat.getState().openTab('agents')
    mounted = await mount(<ChatDock />)
    const picker = mounted.all().filter((h) => h.type === 'button' && String(h.props.className ?? '').includes('chiptabs__tab'))
    expect(picker).toHaveLength(2)
    expect(talks.opened).toEqual([AGENT_B])
    expect(useChat.getState().agent).toBe(AGENT_B)
    expect(mounted.says(`hello from ${AGENT_B.slice(0, 4)}`)).toBe(true)
    // B is read now; A still has one: B stays.
    await settled()
    expect(useChat.getState().agent).toBe(AGENT_B)
    await press(picker[0])
    expect(useChat.getState().agent).toBe(AGENT_A)
    expect(mounted.says(`hello from ${AGENT_A.slice(0, 4)}`)).toBe(true)
    // TALK's full card, a tap away.
    const full = mounted.all().find((h) => h.type === 'button' && h.props['aria-label'] === 'Open TALK')!
    await press(full)
    expect(useAgentDms.getState().talking).toBe(AGENT_A)
  })

  it('one agent: its name, no buttons to pick', async () => {
    mine.agents = [AGENT_A]
    useChat.getState().openTab('agents')
    mounted = await mount(<ChatDock />)
    expect(mounted.all().filter((h) => h.type === 'button' && String(h.props.className ?? '').includes('chiptabs__tab'))).toHaveLength(0)
    expect(talks.opened).toEqual([AGENT_A])
  })

  it('picks the agent shown: the one picked while still yours, else the newest unread, else the first', () => {
    expect(shownAgent(AGENT_B, [AGENT_A, AGENT_B], AGENT_A)).toBe(AGENT_B)
    expect(shownAgent('gone', [AGENT_A, AGENT_B], AGENT_B)).toBe(AGENT_B)
    expect(shownAgent(null, [AGENT_A, AGENT_B], null)).toBe(AGENT_A)
    expect(shownAgent(null, [], null)).toBeNull()
  })
})
