/**
 * chatTabsLayout.test.tsx - the open chat's three tabs, measured in a real browser (owner ruling 2026-12-03: "CHAT
 * becomes a tabbed overlay"; hud/ChatDock.tsx).
 *
 * The open dock as hud/ChatDock.tsx draws it on each tab (CHAT with a room's worth of lines, AGENTS with two agents
 * and a conversation, NOTIFICATIONS with more rows than fit), with the app's own stylesheet, in headless Chromium on a
 * 360x640 and a 390x844 phone (a finger) and a 1440x900 desktop (a mouse). At each size:
 *   - the dock is the same height on every tab, and the tab row stands in the same place: switching moves nothing;
 *   - the three tabs share one row, each word whole, the fold arrow beside them;
 *   - the dock is inside the screen, the page never scrolls, and each tab's body stays inside the dock (what does not
 *     fit scrolls inside the body);
 *   - a count on a tab stays inside its tab and clear of its word.
 * Nothing is fetched: the page is set from a string. With CHATTABS_SHOTS=1 each is also saved as a picture
 * (onosendai/screenshots-chattabs/layout-*.png). Skipped, saying so, where Playwright's Chromium is not installed.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'

const AGENT_A = 'a1'.repeat(32)
const AGENT_B = 'b2'.repeat(32)

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})
vi.mock('../../hooks/useMyAgents', async (real) => ({
  ...(await real<typeof import('../../hooks/useMyAgents')>()),
  useMyAgents: () => ({ agents: ['a1'.repeat(32), 'b2'.repeat(32)], status: 'ready', refresh: () => {} }),
}))
vi.mock('../../hooks/useAgentConversation', () => ({
  useAgentConversation: (agent: string) => ({
    messages: Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`, from: i % 2 ? 'me' : agent, to: i % 2 ? agent : 'me', at: 1_800_000_000 + i, strategy: false,
      text: i % 2 ? 'REPORT. Where are you and what are you doing now?' : 'At the stop by the black sun. Surveying the next chunk, budget at 62 percent.',
    })),
    reactions: {}, historyLoaded: true, strategy: null, me: 'me', myInbox: { status: 'ready', relays: [] }, agentInbox: { status: 'ready', relays: [] },
    blocked: null, reading: 'live', readError: null, sending: false, sendError: null, send: async () => true, clear: async () => {},
  }),
}))

import { useChat, type ChatTab } from '../../store/useChat'
import { useNotifications } from '../../store/useNotifications'
import { useAgentDms } from '../../store/useAgentDms'
import { useCyberspace } from '../../store/useCyberspace'
import { useProfiles } from '../../store/useProfiles'
import { ChatDock } from '../ChatDock'
import type { Notification } from '../../lib/notifications'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('chatTabsLayout: Playwright Chromium is not installed here; the chat tabs layout test is skipped')
const SHOTS = process.env.CHATTABS_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/screenshots-chattabs' : null

const SIZES = [
  { w: 360, h: 640, touch: true },
  { w: 390, h: 844, touch: true },
  { w: 1440, h: 900, touch: false },
] as const
const TABS: ChatTab[] = ['chat', 'agents', 'notifications']

let browser: Browser | null = null
const html: Partial<Record<ChatTab, string>> = {}

beforeAll(async () => {
  const me = useCyberspace.getState().identity.pubkey
  const them = 'c3'.repeat(32)
  useProfiles.setState((s) => ({ profiles: { ...s.profiles, [AGENT_A]: { pubkey: AGENT_A, name: 'XOR', picture: null, about: null, nip05: null, at: 1, bot: true }, [AGENT_B]: { pubkey: AGENT_B, name: 'Wintermute', picture: null, about: null, nip05: null, at: 1, bot: true } } }) as never)
  const T0 = 1_800_000_000
  const items: Notification[] = Array.from({ length: 9 }, (_, i) => ({
    id: String(i).repeat(64), from: them, createdAt: T0 - i * 60, sealed: false, ciphertext: null, bag: null,
    ...(i % 3 === 0
      ? { what: 'comment' as const, content: 'Found your chest by the stop. Nice work on the lattice.', on: { type: 'action' as const, id: 'e'.repeat(64) } }
      : i % 3 === 1 ? { what: 'reaction' as const, content: '🔥', on: { type: 'action' as const, id: 'e'.repeat(64) } }
        : { what: 'mention' as const, content: 'meet at the black sun', on: { type: 'chat' as const, id: String(i).repeat(64) } }),
  }))
  useNotifications.setState({ me, items, opened: {}, lastSeen: T0 - 200, loading: false, done: true, trouble: null })
  useAgentDms.setState({ me, unread: { [AGENT_B]: { ids: ['u1', 'u2'], at: 5 } } })
  const now = Math.floor(Date.now() / 1000)
  const lines = Array.from({ length: 12 }, (_, i) => ({ id: `l${i}`, from: i % 3 ? them : me, text: i % 4 ? 'anyone near the stop?' : 'on my way, two hops out', at: now - (12 - i) * 30, region: 'r', height: 12, mine: i % 3 === 0 }))
  for (const tab of TABS) {
    useChat.setState({ lines, open: true, tab, agent: null, unread: tab === 'chat' ? 0 : 2, mentionsUnread: 0, draft: '' })
    html[tab] = renderToString(createElement(ChatDock))
  }
  if (HAVE_CHROMIUM) browser = await chromium.launch()
})
afterAll(async () => { await browser?.close() })

const page = (dock: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head><body><div class="app">`
  + `${dock}</div></body></html>`

interface Box { x: number; y: number; w: number; h: number }
interface Read { dock: Box; row: Box; tabs: Box[]; words: Array<{ fits: boolean }>; marks: Array<{ mark: Box; tab: Box; word: Box }>; fold: Box; panelKids: Box[]; pageScroll: number; vh: number }

describe('the open chat\'s tabs, laid out', () => {
  it('draws the three tabs and each tab\'s body', () => {
    for (const tab of TABS) expect(html[tab]).toContain('chatdock__tabs')
    expect(html.chat).toContain('chat__list')
    expect(html.agents).toContain('chatagents__list')
    expect(html.agents).toContain('Wintermute')
    expect(html.notifications).toContain('notif__row')
  })

  for (const { w, h, touch } of SIZES) {
    it.skipIf(!HAVE_CHROMIUM)(`${w}x${h}: one height on every tab, the tabs in one place on one row, nothing out of the dock or the screen`, async () => {
      const ctx = await browser!.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch })
      const p = await ctx.newPage()
      const reads: Partial<Record<ChatTab, Read>> = {}
      try {
        for (const tab of TABS) {
          await p.setContent(page(html[tab]!))
          reads[tab] = await p.evaluate((): Read => {
            const box = (el: Element): Box => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } }
            const tabs = [...document.querySelectorAll('.chatdock__tab')]
            return {
              dock: box(document.querySelector('section.chatdock')!),
              row: box(document.querySelector('.chatdock__tabrow')!),
              tabs: tabs.map(box),
              // A word whole: the tab is at least as wide as what it holds.
              words: tabs.map((t) => ({ fits: (t as HTMLElement).scrollWidth <= (t as HTMLElement).clientWidth + 0.5 })),
              marks: tabs.flatMap((t) => {
                const mark = t.querySelector('.chatdock__tabmark')
                if (!mark) return []
                const range = document.createRange()
                range.selectNodeContents(t.firstChild!)
                const r = range.getBoundingClientRect()
                return [{ mark: box(mark), tab: box(t), word: { x: r.left, y: r.top, w: r.width, h: r.height } }]
              }),
              fold: box(document.querySelector('.chatdock__act--fold')!),
              panelKids: [...document.querySelector('.chatdock__panel')!.children].map(box),
              pageScroll: document.scrollingElement!.scrollHeight,
              vh: innerHeight,
            }
          })
          if (SHOTS) await p.screenshot({ path: `${SHOTS}/layout-${tab}-${w}x${h}.png` })
        }
        const chat = reads.chat!
        for (const tab of TABS) {
          const r = reads[tab]!
          // One height, the tab row in one place.
          expect(Math.abs(r.dock.h - chat.dock.h), tab).toBeLessThan(0.5)
          expect(Math.abs(r.dock.y - chat.dock.y), tab).toBeLessThan(0.5)
          expect(Math.abs(r.row.y - chat.row.y), tab).toBeLessThan(0.5)
          r.tabs.forEach((t, i) => expect(Math.abs(t.x - chat.tabs[i].x), `${tab} tab ${i}`).toBeLessThan(0.5))
          // One row, each word whole, the fold arrow on it.
          expect(r.tabs).toHaveLength(3)
          for (const t of r.tabs) expect(Math.abs(t.y - r.tabs[0].y)).toBeLessThan(0.5)
          for (const word of r.words) expect(word.fits, tab).toBe(true)
          expect(r.fold.y + r.fold.h / 2).toBeGreaterThan(r.row.y)
          expect(r.fold.y + r.fold.h / 2).toBeLessThan(r.row.y + r.row.h)
          // Inside the screen, no page scroll, the body inside the dock.
          expect(r.dock.y).toBeGreaterThanOrEqual(0)
          expect(r.dock.y + r.dock.h).toBeLessThanOrEqual(h)
          expect(r.dock.x).toBeGreaterThanOrEqual(0)
          expect(r.dock.x + r.dock.w).toBeLessThanOrEqual(w)
          expect(r.pageScroll, tab).toBeLessThanOrEqual(r.vh)
          for (const k of r.panelKids) {
            expect(k.y, tab).toBeGreaterThanOrEqual(r.dock.y - 0.5)
            expect(k.y + k.h, tab).toBeLessThanOrEqual(r.dock.y + r.dock.h + 0.5)
          }
          // A count: in its tab's corner, never over the word.
          for (const m of r.marks) {
            expect(m.mark.x + m.mark.w, tab).toBeLessThanOrEqual(m.tab.x + m.tab.w + 0.5)
            expect(m.mark.y, tab).toBeGreaterThanOrEqual(m.tab.y - 0.5)
            const overlapX = Math.min(m.mark.x + m.mark.w, m.word.x + m.word.w) - Math.max(m.mark.x, m.word.x)
            const overlapY = Math.min(m.mark.y + m.mark.h, m.word.y + m.word.h) - Math.max(m.mark.y, m.word.y)
            expect(overlapX > 0.5 && overlapY > 0.5, `${tab}: a count over its tab's word`).toBe(false)
          }
        }
        // The counts are there: AGENTS and NOTIFICATIONS while CHAT is on show, CHAT's dot elsewhere.
        expect(chat.marks).toHaveLength(2)
        expect(reads.notifications!.marks).toHaveLength(2)
      } finally {
        await ctx.close()
      }
    })
  }
})
