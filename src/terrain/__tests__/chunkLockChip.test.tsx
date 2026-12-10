/**
 * chunkLockChip.test.tsx - CHUNK LOCK at the top left (owner, 2026-12-02): it
 * shows only while STAY IN THIS CHUNK is on in TERRAIN, UNLOCK lets go, it is
 * brighter while the edge holds you with nothing in it moving, and J lets go
 * from the keyboard, also with the mouse captured, never while typing in a
 * field. J is in TERRAIN's controls list and bound nowhere else.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { useTerrain } from '../../store/useTerrain'
import { useToast } from '../../store/useToast'
import { mouseLocked } from '../../hooks/useMouseLock'
import { UNLOCK_CODE, UNLOCK_KEY, ownerNow, resetCrossings, stayKey } from '../chunkStay'
import { HELD_MS, noteHeldAtEdge, resetStay, setLock, useStayLock } from '../stayLock'
import { CHUNK_LOCK_LABEL, ChunkLockChip, ChunkLockSaid, LOCK_OFF_SAID, LOCK_ON_SAID, UNLOCK_LABEL } from '../ChunkLockChip'
import { terrainKeys } from '../TerrainView'

const SRC = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const wait = (ms = 10): Promise<void> => new Promise((r) => setTimeout(r, ms))
const CHUNK = '0:1234567890abcdef12340:fedcba0987654321fed80:f0f0f0f0f0f0f0f0f0e0'
const lock = (): void => setLock(ownerNow(), CHUNK)

beforeEach(() => {
  resetStay()
  resetCrossings()
  useToast.setState({ toast: null })
  useTerrain.setState({ active: true, sheet: false })
})
afterEach(() => {
  resetStay()
  useToast.setState({ toast: null })
  useTerrain.setState({ active: false, sheet: false })
})

const chip = (m: Awaited<ReturnType<typeof mount>>): Host | undefined => m.all().find((h) => String(h.props.className).split(' ').includes('chunklock'))
const unlock = (m: Awaited<ReturnType<typeof mount>>): Host => m.all().find((h) => h.type === 'button' && String(h.props.className).includes('chunklock__unlock')) as Host
/** What the chip draws, with its own class's state words taken off: the same in every state means nothing in it moves. */
const shape = (h: Host | string): unknown => (typeof h === 'string' ? h : h.type === '#text' ? h.props.text : { type: h.type, cls: String(h.props.className ?? '').replace(/ is-held/, ''), kids: h.children.map(shape) })

describe('the CHUNK LOCK chip', () => {
  it('shows only while the lock is on, in TERRAIN', async () => {
    const m = await mount(createElement(ChunkLockChip))
    try {
      expect(chip(m)).toBeUndefined()
      lock()
      await wait()
      expect(chip(m)).toBeTruthy()
      expect(textOf(chip(m)!)).toContain(CHUNK_LOCK_LABEL)
      expect(textOf(unlock(m))).toContain(UNLOCK_LABEL)
      // Someone else's lock (another identity on this device) is not yours.
      resetStay()
      setLock('someone-else', CHUNK)
      await wait()
      expect(chip(m)).toBeUndefined()
      // Out of TERRAIN: never shown, whatever the store says.
      lock()
      useTerrain.setState({ active: false })
      await wait()
      expect(chip(m)).toBeUndefined()
    } finally {
      await m.unmount()
    }
  })

  it('UNLOCK lets go of the lock, and the chip goes', async () => {
    lock()
    const m = await mount(createElement(ChunkLockChip))
    try {
      expect(chip(m)).toBeTruthy()
      ;(unlock(m).props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
      expect(stayKey()).toBeNull()
      await wait()
      expect(chip(m)).toBeUndefined()
    } finally {
      await m.unmount()
    }
  })

  it('UNLOCK carries its key, J, printed the pad\'s way (shown with a mouse only)', async () => {
    lock()
    const m = await mount(createElement(ChunkLockChip))
    try {
      const b = unlock(m)
      expect(b.props['aria-keyshortcuts']).toBe(UNLOCK_KEY)
      const hint = b.children.find((c): c is Host => typeof c !== 'string' && String(c.props.className).includes('chunklock__key'))!
      expect(textOf(hint)).toBe('J')
      expect(String(hint.props.className)).toContain('touchpad__keyhint')
    } finally {
      await m.unmount()
    }
  })

  it('brighter while the edge holds you (its wall stopped a step lately), with nothing in it changing shape', async () => {
    lock()
    const m = await mount(createElement(ChunkLockChip))
    try {
      expect(String(chip(m)!.props.className)).not.toContain('is-held')
      const before = shape(chip(m)!)
      noteHeldAtEdge()
      await wait()
      expect(String(chip(m)!.props.className)).toContain('is-held')
      expect(shape(chip(m)!)).toEqual(before)
      // Any toast, the WALL line's included, has nothing to do with it.
      useToast.getState().show({ label: 'WALL', meta: 'Hedge', mark: 'walk' })
      await wait()
      expect(String(chip(m)!.props.className)).toContain('is-held')
      // UNLOCK while held: the lock and the held look go together.
      resetStay()
      expect(useStayLock.getState().held).toBe(false)
    } finally {
      await m.unmount()
    }
  })

  it('held stays on, steady, while you keep pushing, and goes HELD_MS after the last stop; only a change of state re-renders', () => {
    vi.useFakeTimers()
    try {
      lock()
      let changes = 0
      const off = useStayLock.subscribe((st, prev) => { if (st.held !== prev.held) changes++ })
      // Pushing: a stop every 250 ms (a held key's steps) for three seconds, then fluid's once a second.
      for (let t = 0; t < 3000; t += 250) { noteHeldAtEdge(); vi.advanceTimersByTime(250); expect(useStayLock.getState().held).toBe(true) }
      for (let n = 0; n < 3; n++) { noteHeldAtEdge(); vi.advanceTimersByTime(1000); expect(useStayLock.getState().held).toBe(true) }
      expect(changes).toBe(1)
      // Let go of the key: it goes HELD_MS after the last stop.
      vi.advanceTimersByTime(HELD_MS - 1000 - 1)
      expect(useStayLock.getState().held).toBe(true)
      vi.advanceTimersByTime(2)
      expect(useStayLock.getState().held).toBe(false)
      expect(changes).toBe(2)
      off()
    } finally {
      vi.useRealTimers()
    }
  })

  it('UNLOCK\'s accessible name starts with the word you see, and the lock on and off is said politely', async () => {
    lock()
    const m = await mount(createElement(ChunkLockChip))
    try {
      expect(String(unlock(m).props['aria-label'])).toMatch(/^UNLOCK\b/)
      expect(String(unlock(m).props['aria-label'])).toContain('(J)')
    } finally {
      await m.unmount()
    }
    resetStay()
    const said = await mount(createElement(ChunkLockSaid))
    const live = (): Host => said.all().find((h) => String(h.props.className).includes('chunklock-said')) as Host
    try {
      expect(live().props['aria-live']).toBe('polite')
      expect(textOf(live())).toBe('')
      lock()
      await wait()
      expect(textOf(live())).toBe(LOCK_ON_SAID)
      resetStay()
      await wait()
      expect(textOf(live())).toBe(LOCK_OFF_SAID)
    } finally {
      await said.unmount()
    }
  })

  it('no layout jump: holding at the wall changes only colours and the glow (no size, spacing, line or font)', () => {
    const css = SRC('../../styles.css')
    const held = [...css.matchAll(/\.chunklock\.is-held[^{]*\{([^}]*)\}/g)].map((m) => m[1])
    expect(held.length).toBeGreaterThan(0)
    const breath = /@keyframes chunklock-breath \{([\s\S]*?)\n\}/.exec(css)![1]
    const props = [...held, breath].join(';').split(';').map((d) => d.split(':')[0].replace(/^[^a-z-]*/, '').trim()).filter((p) => p && !p.includes('%'))
    const layout = /^(width|height|min-|max-|padding|margin|font|line-height|letter-spacing|gap|border-width|--border-w|--chamfer|display|position|top|left|right|bottom|inset|transform|flex|grid)/
    expect(props.filter((p) => layout.test(p))).toEqual([])
    // Its height is set once, as the ROOM chip beside it: one line, one height.
    expect(/\.chunklock \{[^}]*min-height: 40px/.test(css)).toBe(true)
    expect(/\.chunklock__label \{[^}]*white-space: nowrap/.test(css)).toBe(true)
  })
})

/** A keydown on `on`, as TERRAIN's keys hear it, from `target`. */
function key(on: EventTarget, code: string, opts: { repeat?: boolean; target?: unknown } = {}): Event {
  const e = new Event('keydown', { cancelable: true })
  Object.assign(e, { code, repeat: !!opts.repeat, metaKey: false, ctrlKey: false, altKey: false })
  if (opts.target) Object.defineProperty(e, 'target', { value: opts.target })
  on.dispatchEvent(e)
  return e
}
/** A field being typed in, as `closest` finds it. */
const field = (sel: string): unknown => ({ closest: (q: string) => (q.split(',').map((s) => s.trim()).includes(sel) ? {} : null) })

describe('J: UNLOCK from the keyboard', () => {
  let on: EventTarget
  let stop: () => void
  let passed: string[]
  let was: unknown
  beforeEach(() => {
    on = new EventTarget()
    stop = terrainKeys(on)
    passed = []
    on.addEventListener('keydown', (e) => { passed.push((e as KeyboardEvent).code) })
    was = (globalThis as { document?: unknown }).document
  })
  afterEach(() => {
    stop()
    ;(globalThis as { document?: unknown }).document = was
  })

  it('lets go with the mouse captured for looking, and nothing else hears it', () => {
    ;(globalThis as { document?: unknown }).document = { pointerLockElement: { tagName: 'CANVAS' }, querySelector: () => null }
    expect(mouseLocked()).toBe(true)
    lock()
    const e = key(on, UNLOCK_CODE)
    expect(e.defaultPrevented).toBe(true)
    expect(passed).toEqual([])
    expect(stayKey()).toBeNull()
  })

  it('lets go with the bag open too, and a held J is still taken (not passed on)', () => {
    lock()
    useTerrain.setState({ sheet: true })
    expect(key(on, UNLOCK_CODE, { repeat: true }).defaultPrevented).toBe(true)
    // A repeat alone never lets go: only the press.
    expect(stayKey()).toBe(CHUNK)
    expect(key(on, UNLOCK_CODE).defaultPrevented).toBe(true)
    expect(stayKey()).toBeNull()
  })

  it('is ignored while typing in a field (input, textarea, an editable box)', () => {
    lock()
    for (const sel of ['input', 'textarea', '[contenteditable="true"]']) {
      const e = key(on, UNLOCK_CODE, { target: field(sel) })
      expect(e.defaultPrevented).toBe(false)
      expect(stayKey()).toBe(CHUNK)
    }
  })

  it('with the lock off it is left alone, for whatever else hears it', () => {
    const e = key(on, UNLOCK_CODE)
    expect(e.defaultPrevented).toBe(false)
    expect(passed).toEqual([UNLOCK_CODE])
  })

  it('a modifier (Ctrl+J, the browser\'s downloads) is the browser\'s', () => {
    lock()
    const e = new Event('keydown', { cancelable: true })
    Object.assign(e, { code: UNLOCK_CODE, repeat: false, metaKey: false, ctrlKey: true, altKey: false })
    on.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(false)
    expect(stayKey()).toBe(CHUNK)
  })
})

describe('J in the controls list, and nowhere else', () => {
  it('TERRAIN\'s controls list says what J does', () => {
    expect(/\['J', '[^']*unlock[^']*'\]|\['J', 'unlock/.test(SRC('../../hud/Hud.tsx'))).toBe(true)
  })

  it('no other key handler answers J', () => {
    for (const rel of ['../../hooks/useKeyboard.ts', '../../workshop/Bench.tsx', '../../game/GameView.tsx', '../../terrain/terrainInput.ts', '../../store/padMode.ts', '../../terrain/PrizePanel.tsx']) {
      expect(SRC(rel)).not.toMatch(/KeyJ/)
    }
  })
})
