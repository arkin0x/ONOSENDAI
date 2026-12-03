/**
 * noHud.test.ts - Settings > Interface > No HUD at work (hud/noHud.ts;
 * owner, 2026-12-03), and People pointers' filter (lib/targets.ts
 * withoutPeople):
 *
 * - No HUD hides the screen only with the menu closed, and steps aside
 *   wherever hiding would strand the player.
 * - A key press shows the menu button for MENU_REVEAL_MS, the time starting
 *   again at each press; a held key's repeats are one press; it puts itself
 *   away after, and at once when No HUD stops applying.
 * - A press on the hidden menu button only shows it; a press on it shown
 *   opens the menu. Showing it never opens the menu by itself.
 * - People pointers off leaves out every person and keeps Earth, a saved
 *   chunk and YOU.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MENU_REVEAL_MS, endMenuReveal, menuPressOnlyReveals, noHudApplies, revealMenuButton, useMenuReveal, watchRevealKeys, type NoHudScene } from '../noHud'
import { withoutPeople, type CyberTarget } from '../../lib/targets'

const PLAY: NoHudScene = { on: true, menuOpen: false, menuReachable: true, guided: false, task: false, elsewhere: false }

describe('when No HUD applies', () => {
  it('only with the switch on and the menu closed', () => {
    expect(noHudApplies(PLAY)).toBe(true)
    expect(noHudApplies({ ...PLAY, on: false })).toBe(false)
    // The menu open shows normally, so the switch can be turned off from it.
    expect(noHudApplies({ ...PLAY, menuOpen: true })).toBe(false)
  })

  it('steps aside where hiding would strand you: no way to the menu, a guide, a task with its own bar, another screen', () => {
    expect(noHudApplies({ ...PLAY, menuReachable: false })).toBe(false)
    expect(noHudApplies({ ...PLAY, guided: true })).toBe(false)
    expect(noHudApplies({ ...PLAY, task: true })).toBe(false)
    expect(noHudApplies({ ...PLAY, elsewhere: true })).toBe(false)
  })
})

/** A keydown as the browser sends it, a fresh press or a held key's repeat. */
const key = (repeat = false): Event => Object.assign(new Event('keydown'), { repeat })

/** A window as the key watch sees it: listeners added and removed by type, listener and capture, as the browser keys them. */
class FakeWindow {
  listeners: Array<{ type: string; fn: (e: Event) => void; capture: boolean }> = []
  addEventListener(type: string, fn: EventListenerOrEventListenerObject | null, opt?: boolean | AddEventListenerOptions): void {
    this.listeners.push({ type, fn: fn as (e: Event) => void, capture: opt === true || (typeof opt === 'object' && !!opt?.capture) })
  }
  removeEventListener(type: string, fn: EventListenerOrEventListenerObject | null, opt?: boolean | EventListenerOptions): void {
    const capture = opt === true || (typeof opt === 'object' && !!opt?.capture)
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture))
  }
  dispatchEvent(e: Event): boolean {
    for (const l of this.listeners.filter((x) => x.type === e.type)) l.fn(e)
    return !e.defaultPrevented
  }
}

describe('the menu button shown by a key', () => {
  let target: FakeWindow
  let stop: () => void
  beforeEach(() => {
    vi.useFakeTimers()
    endMenuReveal()
    target = new FakeWindow()
    stop = watchRevealKeys(target)
  })
  afterEach(() => {
    stop()
    vi.useRealTimers()
  })

  it('shows for a few seconds after a key, then hides again', () => {
    expect(useMenuReveal.getState().shown).toBe(false)
    target.dispatchEvent(key())
    expect(useMenuReveal.getState().shown).toBe(true)
    vi.advanceTimersByTime(MENU_REVEAL_MS - 1)
    expect(useMenuReveal.getState().shown).toBe(true)
    vi.advanceTimersByTime(1)
    expect(useMenuReveal.getState().shown).toBe(false)
    expect(MENU_REVEAL_MS).toBe(3000)
  })

  it('each new key starts the time again', () => {
    target.dispatchEvent(key())
    vi.advanceTimersByTime(2000)
    target.dispatchEvent(key())
    vi.advanceTimersByTime(2000)
    expect(useMenuReveal.getState().shown).toBe(true)
    vi.advanceTimersByTime(1000)
    expect(useMenuReveal.getState().shown).toBe(false)
  })

  it('a held key is one press: its repeats do not keep the button up', () => {
    target.dispatchEvent(key())
    vi.advanceTimersByTime(2000)
    target.dispatchEvent(key(true))
    vi.advanceTimersByTime(1000)
    expect(useMenuReveal.getState().shown).toBe(false)
  })

  it('the key is only watched: never stopped or prevented, so it does what it always did', () => {
    const e = Object.assign(new Event('keydown', { cancelable: true }), { repeat: false })
    let reached = false
    target.addEventListener('keydown', () => { reached = true })
    target.dispatchEvent(e)
    expect(reached).toBe(true)
    expect(e.defaultPrevented).toBe(false)
  })

  it('put away at once when No HUD stops applying, and keys no longer show it', () => {
    target.dispatchEvent(key())
    // It watches in the capture phase, before any handler that might stop the key.
    expect(target.listeners.map((l) => [l.type, l.capture])).toEqual([['keydown', true]])
    stop()
    expect(target.listeners).toEqual([])
    expect(useMenuReveal.getState().shown).toBe(false)
    target.dispatchEvent(key())
    expect(useMenuReveal.getState().shown).toBe(false)
    stop = watchRevealKeys(target)
  })
})

describe('a press on the menu button under No HUD', () => {
  beforeEach(() => { vi.useFakeTimers(); endMenuReveal() })
  afterEach(() => { endMenuReveal(); vi.useRealTimers() })

  it('hidden, the first press only shows it; shown, the next press opens the menu', () => {
    let opened = 0
    // App's onClick on the menu button, the same two calls.
    const press = (): void => { if (menuPressOnlyReveals(true, useMenuReveal.getState().shown)) revealMenuButton(); else opened++ }
    press()
    expect(opened).toBe(0)
    expect(useMenuReveal.getState().shown).toBe(true)
    press()
    expect(opened).toBe(1)
  })

  it('showing it never opens the menu by itself, however long it is left', () => {
    let opened = 0
    const press = (): void => { if (menuPressOnlyReveals(true, useMenuReveal.getState().shown)) revealMenuButton(); else opened++ }
    press()
    vi.advanceTimersByTime(MENU_REVEAL_MS * 3)
    expect(opened).toBe(0)
    expect(useMenuReveal.getState().shown).toBe(false)
    // Hidden again, the next press only shows it again.
    press()
    expect(opened).toBe(0)
  })

  it('without No HUD, every press opens and shuts the menu as before', () => {
    expect(menuPressOnlyReveals(false, false)).toBe(false)
    expect(menuPressOnlyReveals(false, true)).toBe(false)
    expect(menuPressOnlyReveals(true, true)).toBe(false)
  })
})

describe('People pointers off', () => {
  const at = { x: 1n, y: 2n, z: 3n }
  const list: CyberTarget[] = [
    { id: 'b'.repeat(64), label: 'BOB', color: '#fff', at, person: true },
    { id: 'c'.repeat(64), label: 'CCCCCCCC…', color: '#fff', at, presence: true, person: true },
    { id: 'you', label: 'YOU', color: '#f00', at },
    { id: 'starred-chunk', label: 'SAVED CHUNK', color: '#fc0', at },
    { id: 'earth', label: 'EARTH', color: '#00f', at, radius: 10n },
  ]

  it('leaves out every person, targeted or nearby, and keeps Earth, a saved chunk and YOU', () => {
    expect(withoutPeople(list, false).map((t) => t.id)).toEqual(['you', 'starred-chunk', 'earth'])
  })

  it('on, keeps the list exactly as it was', () => {
    expect(withoutPeople(list, true)).toBe(list)
  })
})
