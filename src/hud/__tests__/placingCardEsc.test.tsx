/**
 * placingCardEsc.test.tsx - the placing card's CANCEL and its key (owner, 2026-12-17: "CANCEL needs a key, probably
 * ESC, with a keycap hint in white"), and PLACE's arrow ("PLACE doesn't need a right arrow"):
 *
 * - Esc cancels the placement, the CANCEL button's own end of it (hooks/useKeyboard.ts escapeKey, the bar's useEscape);
 * - never with the caret in the CHAT's line: that Esc folds the CHAT, and the placement stays lined up; the next Esc,
 *   outside it, cancels the placement;
 * - one Esc closes one thing: the CHAT unfolded after the cards folds first, the placement stays;
 * - CANCEL prints ESC (a keyboard's key only), PLACE CHEST its E, and neither PLACE CHEST nor PLACE DOOR an arrow.
 *
 * Mounted for real (test/elementRoot.ts); the relay is a mock. No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
  ;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
  ;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame ??= (f: () => void) => setTimeout(f, 0)
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame ??= (id: number) => clearTimeout(id)
  ;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 }, querySelector: () => null, querySelectorAll: () => [] }
})
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
  onAuthChange: () => () => {},
  signInFailed: () => false,
}))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig() as object), useCover: () => () => undefined }))
vi.mock('../ui/Switch', () => ({ Field: () => null, Switch: () => null }))
vi.mock('../../hooks/useMyAgents', async (orig) => ({ ...(await orig() as object), useMyAgents: () => ({ agents: [], status: 'ready' }) }))
vi.mock('../../hooks/useProfile', async (orig) => ({ ...(await orig() as object), useProfile: () => undefined }))

import { act, createElement } from 'react'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { escapeKey } from '../../hooks/useKeyboard'
import { useShards } from '../../store/useShards'
import { useCyberspace } from '../../store/useCyberspace'
import { useChat } from '../../store/useChat'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { DeployBar } from '../DeployBar'
import { ChatDock } from '../ChatDock'

/** One keydown of Escape as the browser hands it on: whoever handles it first marks it (preventDefault). */
function escEvent(): { code: string; key: string; repeat: boolean; defaultPrevented: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean; nativeEvent: { isComposing: boolean }; preventDefault: () => void } {
  const e = { code: 'Escape', key: 'Escape', repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, nativeEvent: { isComposing: false }, preventDefault: () => { e.defaultPrevented = true } }
  return e
}

/** Esc pressed outside any field: the window's keydown (hooks/useKeyboard.ts). */
async function escOutside(): Promise<void> {
  await act(async () => { escapeKey(escEvent()) })
}

/** Esc pressed with the caret in the CHAT's line: the line hears it first (React's handler), then the window's keydown. */
async function escInChat(chat: Mounted): Promise<void> {
  const line = chat.all().find((h) => h.type === 'input')!
  const e = escEvent()
  await act(async () => {
    ;(line.props.onKeyDown as (ev: unknown) => void)(e)
    escapeKey(e)
  })
}

const S = () => useShards.getState()
let mounted: Mounted[] = []
const keep = (m: Mounted): Mounted => { mounted.push(m); return m }

/** HIDE CHEST over MAIN, as the bag's MAKE lines it up (the owner's screenshot). */
function chestOverMain(door = false): void {
  const p = useCyberspace.getState().position
  useCyberspace.setState({ placeAim: { x: p.x + 3n, y: p.y, z: p.z } })
  if (door) S().startPlaceDoor()
  else S().startPlaceChest(null)
}

const buttonOf = (m: Mounted, cls: string): Host => m.all().find((h) => h.type === 'button' && String(h.props.className).split(' ').includes(cls))!
const keysIn = (h: Host): string[] => {
  const out: string[] = []
  const walk = (n: Host | string): void => {
    if (typeof n === 'string') return
    if (n.type === 'kbd') out.push(`${n.props.className}:${textOf(n)}`)
    for (const c of n.children ?? []) walk(c as Host | string)
  }
  walk(h)
  return out
}
const hasArrow = (h: Host): boolean => {
  let found = false
  const walk = (n: Host | string): void => {
    if (typeof n === 'string') return
    if (n.type === 'svg' && String(n.props.className).includes('go-arrow')) found = true
    for (const c of n.children ?? []) walk(c as Host | string)
  }
  walk(h)
  return found
}

// The folded CHAT chip measures itself against the row (ChatDock's tight check): the test's elements have no box.
const proto = Object.prototype as { getBoundingClientRect?: () => object }
beforeEach(() => {
  proto.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 })
  S().cancelDeploy?.()
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', deployMining: false })
  useChat.setState({ open: false, draft: '', sendStatus: 'idle', sendError: null })
  useNewcomer.setState({ record: { seen: [] } })
})
afterEach(async () => {
  for (const m of mounted) await m.unmount()
  mounted = []
  S().cancelDeploy?.()
  useCyberspace.setState({ placeAim: null })
  useChat.setState({ open: false, draft: '' })
  delete proto.getBoundingClientRect
})

describe('PLACE CHEST and PLACE DOOR: no arrow, E on PLACE and ESC on CANCEL, a keyboard\'s keys', () => {
  for (const door of [false, true]) {
    it(door ? 'PLACE DOOR' : 'PLACE CHEST', async () => {
      chestOverMain(door)
      const bar = keep(await mount(createElement(DeployBar)))
      const place = buttonOf(bar, 'deploybar__deploy')
      expect(textOf(place)).toBe(door ? 'PLACE DOORE' : 'PLACE CHESTE')
      expect(hasArrow(place), 'no arrow under PLACE').toBe(false)
      expect(keysIn(place)).toEqual(['terrain-key terrain-key--desktop:E'])
      const cancel = buttonOf(bar, 'deploybar__cancel')
      expect(keysIn(cancel)).toEqual(['terrain-key terrain-key--desktop:ESC'])
      expect(cancel.props['aria-keyshortcuts']).toBe('Escape')
    })
  }
})

describe('Esc is CANCEL (owner, 2026-12-17: "CANCEL needs a key, probably ESC")', () => {
  it('Esc cancels the placement', async () => {
    chestOverMain()
    keep(await mount(createElement(DeployBar)))
    expect(S().pending?.type).toBe('chest')
    await escOutside()
    expect(S().pending).toBeNull()
  })

  it('with the caret in the CHAT\'s line, Esc folds the CHAT and the placement stays; the next Esc cancels it', async () => {
    useChat.setState({ open: true })
    const chat = keep(await mount(createElement(ChatDock)))
    chestOverMain()
    keep(await mount(createElement(DeployBar)))
    await escInChat(chat)
    expect(useChat.getState().open).toBe(false)
    expect(S().pending?.type, 'the placement stays lined up').toBe('chest')
    await escOutside()
    expect(S().pending).toBeNull()
  })

  it('one Esc closes one thing: the CHAT unfolded after the cards folds first, the placement stays', async () => {
    chestOverMain()
    keep(await mount(createElement(DeployBar)))
    const chat = keep(await mount(createElement(ChatDock)))
    await act(async () => { useChat.setState({ open: true }) })
    expect(chat).toBeDefined()
    await escOutside()
    expect(useChat.getState().open).toBe(false)
    expect(S().pending?.type).toBe('chest')
    await escOutside()
    expect(S().pending).toBeNull()
  })
})
