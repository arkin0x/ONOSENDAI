/**
 * chatToggleKeys.test.tsx - the CHAT's keys after the owner's test of #1297 (2026-12-16):
 *
 * - "chat button needs the enter key hint (black)": the folded chip prints Enter (↵) past the tour, a keyboard's key
 *   only, and none on the teaching list, where Enter is not the CHAT's;
 * - "pressing ESC while chat is open unlocks the mouse AND closes chat. it should only close chat": the browser's Esc
 *   frees the captured mouse (the page never hears it), the dock folds, and the mouse is taken back: at once where the
 *   browser still holds a press's gesture, else (Firefox) at the next key press;
 * - "pressing ENTER when there is no text in the chat box should close the chat, so ENTER is a toggle switch for it":
 *   Enter in an empty line folds the dock with the mouse kept captured; a held Enter's repeats fold nothing; with text
 *   Enter sends as ever and the dock stays open.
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
})
// Your agents and the people's profiles are read from the relays: none here.
vi.mock('../../hooks/useMyAgents', async (orig) => ({ ...(await orig() as object), useMyAgents: () => ({ agents: [], status: 'ready' }) }))
vi.mock('../../hooks/useProfile', async (orig) => ({ ...(await orig() as object), useProfile: () => undefined }))

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { claimMouseLock, mouseLocked, resetMouseLockForTests } from '../../hooks/useMouseLock'
import { useChat } from '../../store/useChat'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTutorial } from '../../store/useTutorial'
import { useTeachingList } from '../../store/modeOrder'
import { ChatDock } from '../ChatDock'

type Listener = (e: Event) => void
class Bus {
  private on = new Map<string, Set<Listener>>()
  addEventListener(t: string, f: Listener): void { (this.on.get(t) ?? this.on.set(t, new Set()).get(t)!).add(f) }
  removeEventListener(t: string, f: Listener): void { this.on.get(t)?.delete(f) }
  fire(t: string, props: Record<string, unknown> = {}): void { const e = new Event(t); for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v }); for (const f of [...(this.on.get(t) ?? [])]) f(e) }
}

const doc = Object.assign(new Bus(), {
  pointerLockElement: null as unknown,
  visibilityState: 'visible',
  activeElement: null,
  body: { appendChild: () => {} },
  exitPointerLock: () => { if (!doc.pointerLockElement) return; doc.pointerLockElement = null; doc.fire('pointerlockchange') },
  querySelector: (sel: string): unknown => (sel.includes('data-scene') ? canvas : null),
  querySelectorAll: (): unknown[] => [],
  createElement: () => ({ style: {}, setAttribute: () => {} }),
  documentElement: { setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false },
})
/** The browser refuses a capture with no fresh gesture behind it (an Esc is none). */
let refuse = false
const canvas = {
  tagName: 'CANVAS',
  dataset: { scene: 'main' },
  requestPointerLock: vi.fn(() => {
    if (refuse) { doc.fire('pointerlockerror'); return }
    doc.pointerLockElement = canvas
    doc.fire('pointerlockchange')
  }),
}
const win = new Bus()

/** The browser's own Esc while the mouse is captured: it lets the mouse go, and the page never hears the key. */
const browserEsc = (): void => { doc.pointerLockElement = null; doc.fire('pointerlockchange') }
const input = (m: Mounted): Host => m.all().find((h) => h.type === 'input')!
const key = (m: Mounted, k: string, repeat = false): { prevented: boolean } => {
  const out = { prevented: false }
  ;(input(m).props.onKeyDown as (e: unknown) => void)({ key: k, repeat, nativeEvent: { isComposing: false }, preventDefault: () => { out.prevented = true } })
  return out
}

let dock: Mounted | null = null
// The folded chip measures itself against the row (ChatDock's tight check): the test's elements have no box.
const proto = Object.prototype as { getBoundingClientRect?: () => object }
beforeEach(() => {
  refuse = false
  proto.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 })
  doc.pointerLockElement = null
  canvas.requestPointerLock.mockClear()
  vi.stubGlobal('document', doc)
  vi.stubGlobal('Element', class { requestPointerLock(): void {} })
  const w = globalThis as unknown as Record<string, unknown>
  w.matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })
  w.addEventListener = win.addEventListener.bind(win)
  w.removeEventListener = win.removeEventListener.bind(win)
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  resetMouseLockForTests()
  useNewcomer.setState({ record: { seen: [] } })
  useChat.setState({ open: false, draft: '', sendStatus: 'idle', sendError: null })
})
afterEach(async () => {
  await dock?.unmount()
  dock = null
  useChat.setState({ open: false, draft: '' })
  resetMouseLockForTests()
  vi.unstubAllGlobals()
  delete proto.getBoundingClientRect
})

/** The dock open, the mouse captured by a mode, as Enter past the tour leaves it. */
async function openLocked(): Promise<Mounted> {
  claimMouseLock()
  expect(mouseLocked()).toBe(true)
  useChat.setState({ open: true, focusOnOpen: true })
  dock = await mount(createElement(ChatDock))
  return dock
}

describe('the CHAT chip prints Enter (owner, 2026-12-16: "chat button needs the enter key hint (black)")', () => {
  it('past the tour: a ↵ key on the chip, a keyboard\'s only; in the tutorial too; on the teaching list none', () => {
    const html = renderToStaticMarkup(createElement(ChatDock))
    expect(html).toMatch(/<button[^>]*chatdock__chip[^>]*>.*<kbd class="terrain-key terrain-key--desktop">↵<\/kbd>/)
    useTutorial.setState({ active: true })
    expect(renderToStaticMarkup(createElement(ChatDock))).toContain('terrain-key')
    useTutorial.setState({ active: false })
    useTeachingList.setState({ on: true })
    try {
      expect(renderToStaticMarkup(createElement(ChatDock))).not.toContain('terrain-key')
    } finally {
      useTeachingList.setState({ on: false })
    }
  })
})

describe('Esc with the CHAT open only folds it (owner, 2026-12-16)', () => {
  it('the browser\'s Esc frees the mouse; the dock folds and the mouse is taken back', async () => {
    const m = await openLocked()
    expect(input(m)).toBeDefined()
    canvas.requestPointerLock.mockClear()
    browserEsc()
    await settled()
    expect(useChat.getState().open).toBe(false)
    expect(canvas.requestPointerLock).toHaveBeenCalled()
    expect(mouseLocked()).toBe(true)
  })

  it('where the browser refuses it with no fresh gesture (Firefox always; Chrome and Safari once a press\'s gesture lapsed), the next key press takes the mouse back; a press of the pointer calls that off', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Firefox/133.0' })
    await openLocked()
    refuse = true
    browserEsc()
    await settled()
    expect(useChat.getState().open).toBe(false)
    expect(mouseLocked()).toBe(false)
    // A key press is a gesture: the browser takes the capture within it.
    refuse = false
    win.fire('keydown', { key: 'w', code: 'KeyW' })
    expect(mouseLocked()).toBe(true)
    // Again, and this time the freed mouse is used first: no key takes it after.
    useChat.setState({ open: true })
    await settled()
    refuse = true
    browserEsc()
    await settled()
    refuse = false
    expect(mouseLocked()).toBe(false)
    win.fire('pointerdown', { pointerType: 'mouse', button: 0 })
    win.fire('keydown', { key: 'w', code: 'KeyW' })
    expect(mouseLocked()).toBe(false)
  })
})

describe('Enter on an empty line folds the CHAT, its toggle (owner, 2026-12-16)', () => {
  it('empty: Enter folds the dock and the mouse stays captured', async () => {
    const m = await openLocked()
    canvas.requestPointerLock.mockClear()
    expect(key(m, 'Enter').prevented).toBe(true)
    await settled()
    expect(useChat.getState().open).toBe(false)
    expect(mouseLocked()).toBe(true)
  })

  it('a held Enter\'s repeats (the one that unfolded it) fold nothing, and send nothing', async () => {
    const m = await openLocked()
    expect(key(m, 'Enter', true).prevented).toBe(true)
    await settled()
    expect(useChat.getState().open).toBe(true)
  })

  it('with text Enter is the line\'s send as ever, and the dock stays open after it', async () => {
    useChat.setState({ draft: 'hello' })
    const m = await openLocked()
    expect(key(m, 'Enter').prevented).toBe(false)
    const form = m.all().find((h) => h.type === 'form')!
    ;(form.props.onSubmit as (e: unknown) => void)({ preventDefault: () => {} })
    await settled()
    expect(useChat.getState().open).toBe(true)
  })
})
