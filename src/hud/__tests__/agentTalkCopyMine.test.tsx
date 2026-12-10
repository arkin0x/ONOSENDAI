/**
 * agentTalkCopyMine.test.tsx: COPY under your own messages in TALK, as under
 * the agent's (arkinox, 2026-12-06: "i need a copy button on my messages to
 * my Agent in TALK, just like the copy button on my agent's messages").
 *
 * Mounted with the conversation stubbed: every message, yours and the
 * agent's, has the one COPY button (same title, same icon); tapping it on
 * yours writes exactly the text you sent (clipboard mocked) and shows
 * COPIED, then COPY again; a missing or refusing clipboard says FAILED, then
 * COPY again; SPEAK stays the agent's alone. COPY, COPIED and FAILED share one
 * cell, so no state changes the button's width.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  // The badge's profile lookup goes out after a pause, which the tests that wait out COPIED outlive.
  askEach: vi.fn(async () => []),
}))

const ME = 'a'.repeat(64)
const AGENT = 'b'.repeat(64)
/** What the player sent, with the edges a careless copy would lose: a leading space, a line break, a trailing newline. */
const MINE = '  REPORT.\nWhere are you?  \n'
const THEIRS = 'At the stop by the market.'
vi.mock('../../hooks/useAgentConversation', () => ({
  useAgentConversation: () => ({
    messages: [
      { id: '1'.repeat(64), from: ME, to: AGENT, text: MINE, at: 1_700_000_000, strategy: false, keepGoing: false },
      { id: '2'.repeat(64), from: AGENT, to: ME, text: THEIRS, at: 1_700_000_060, strategy: false, keepGoing: false },
    ],
    reactions: {},
    historyLoaded: true,
    strategy: null,
    me: ME,
    myInbox: { status: 'ready', relays: ['wss://inbox.example'] },
    agentInbox: { status: 'ready', relays: ['wss://inbox.example'] },
    blocked: null,
    reading: 'done',
    readError: null,
    sending: false,
    sendError: null,
    send: async () => true,
    clear: async () => {},
  }),
}))

import { createElement } from 'react'
import { mount, textOf, settled, type Host } from '../../test/elementRoot'
import { AgentTalk } from '../AgentTalk'

/** A page for the portal to land in, as modalClose.test.tsx makes it. */
const body = Object.defineProperties({ type: 'body', props: {}, children: [] as Array<Host | string> }, { nodeType: { value: 1 } }) as Host
const hadDocument = 'document' in globalThis
const writeText = vi.fn(async (_t: string) => {})
const hadNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
beforeEach(() => {
  body.children.length = 0
  writeText.mockClear()
  if (!hadDocument) (globalThis as { document?: unknown }).document = { body, visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} }
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText } }, configurable: true, writable: true })
})
afterEach(() => {
  if (!hadDocument) delete (globalThis as { document?: unknown }).document
  if (hadNavigator) Object.defineProperty(globalThis, 'navigator', hadNavigator)
  else delete (globalThis as { navigator?: unknown }).navigator
})

function flat(h: Host | string, out: Host[] = []): Host[] {
  if (typeof h === 'string') return out
  out.push(h)
  for (const c of h.children) flat(c, out)
  return out
}
const cls = (h: Host): string[] => String(h.props.className ?? '').split(' ')
/** The message rows, yours first (oldest first). */
const rows = (): Host[] => flat(body).filter((h) => h.type === 'li' && cls(h).includes('talk__msg'))
const buttonsIn = (row: Host): Host[] => flat(row).filter((h) => h.type === 'button')
/** The words a button shows: its label cell's word that is not hidden. */
const shown = (b: Host): string => flat(b).filter((h) => h.type === 'span' && cls(h).includes('talk__act-label'))
  .flatMap((l) => l.children.filter((c): c is Host => typeof c !== 'string' && !cls(c).includes('is-off')).map(textOf)).join('')
const copyIn = (row: Host): Host => {
  const b = buttonsIn(row).filter((h) => h.props.title === 'Copy this message')
  expect(b).toHaveLength(1)
  return b[0]
}

describe('COPY under my own messages in TALK (arkinox, 2026-12-06)', () => {
  it('my message has the same COPY button as the agent\'s, and SPEAK stays the agent\'s', async () => {
    const m = await mount(createElement(AgentTalk, { agent: AGENT, onClose: () => {} }))
    const [mine, theirs] = rows()
    expect(cls(mine)).toContain('talk__msg--mine')
    expect(cls(theirs)).not.toContain('talk__msg--mine')
    const a = copyIn(mine)
    const b = copyIn(theirs)
    expect(cls(a)).toEqual(cls(b))
    expect(shown(a)).toBe('COPY')
    expect(shown(b)).toBe('COPY')
    // The same lucide icon, one svg each, no emoji.
    expect(flat(a).filter((h) => h.type === 'svg')).toHaveLength(1)
    expect(textOf(a)).not.toMatch(/\p{Extended_Pictographic}/u)
    // Mine has COPY alone: SPEAK was never asked for there.
    expect(buttonsIn(mine)).toHaveLength(1)
    await m.unmount()
  })

  it('tapping it copies exactly the text I sent and shows COPIED, in the same cell', async () => {
    const m = await mount(createElement(AgentTalk, { agent: AGENT, onClose: () => {} }))
    const [mine] = rows()
    ;(copyIn(mine).props.onClick as () => void)()
    await settled()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(MINE)
    const after = copyIn(rows()[0])
    expect(shown(after)).toBe('COPIED')
    // Both words stay in the cell, only one shown: the button keeps COPIED's width either way.
    const label = flat(after).find((h) => cls(h).includes('talk__act-label'))!
    expect(label.children.map(textOf)).toEqual(['COPY', 'COPIED', 'FAILED'])
    expect(label.children.map((c) => (c as Host).props['aria-hidden'])).toEqual([true, false, true])
    await m.unmount()
  })

  it('the agent\'s COPY still copies the agent\'s text', async () => {
    const m = await mount(createElement(AgentTalk, { agent: AGENT, onClose: () => {} }))
    ;(copyIn(rows()[1]).props.onClick as () => void)()
    await settled()
    expect(writeText).toHaveBeenCalledWith(THEIRS)
    await m.unmount()
  })

  it('COPIED goes back to COPY', async () => {
    const m = await mount(createElement(AgentTalk, { agent: AGENT, onClose: () => {} }))
    ;(copyIn(rows()[0]).props.onClick as () => void)()
    await settled()
    expect(shown(copyIn(rows()[0]))).toBe('COPIED')
    await new Promise((r) => setTimeout(r, 1300))
    await settled()
    expect(shown(copyIn(rows()[0]))).toBe('COPY')
    await m.unmount()
  })

  it('a refused clipboard says FAILED, then COPY again', async () => {
    writeText.mockImplementationOnce(async () => { throw new Error('denied') })
    const m = await mount(createElement(AgentTalk, { agent: AGENT, onClose: () => {} }))
    ;(copyIn(rows()[0]).props.onClick as () => void)()
    await settled()
    expect(writeText).toHaveBeenCalledWith(MINE)
    expect(shown(copyIn(rows()[0]))).toBe('FAILED')
    await new Promise((r) => setTimeout(r, 1300))
    await settled()
    expect(shown(copyIn(rows()[0]))).toBe('COPY')
    await m.unmount()
  })

  it('no clipboard at all says FAILED too', async () => {
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true })
    const m = await mount(createElement(AgentTalk, { agent: AGENT, onClose: () => {} }))
    ;(copyIn(rows()[0]).props.onClick as () => void)()
    await settled()
    expect(shown(copyIn(rows()[0]))).toBe('FAILED')
    await m.unmount()
  })
})
