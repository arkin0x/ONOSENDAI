/**
 * noHud.test.ts - Settings > Interface > No HUD at work (hud/noHud.ts;
 * owner, 2026-12-03), and the HUD's filter for avatars hidden in the sector
 * chip (lib/targets.ts withoutHidden, store/avatarHide.ts):
 *
 * - No HUD hides the screen only with the menu closed, and steps aside
 *   wherever hiding would strand the player.
 * - A key press shows the menu button for MENU_REVEAL_MS, the time starting
 *   again at each press; a held key's repeats are one press; it puts itself
 *   away after, and at once when No HUD stops applying.
 * - A press on the hidden menu button only shows it; a press on it shown
 *   opens the menu. Showing it never opens the menu by itself.
 * - A hidden avatar's marker is left out only when it is a presence marker:
 *   a target, Earth, a saved chunk and YOU keep theirs.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MENU_REVEAL_MS, badNoticeUp, endMenuReveal, menuPressOnlyReveals, noHudApplies, revealMenuButton, useMenuReveal, watchRevealKeys, type NoHudScene } from '../noHud'
import { withoutHidden, type CyberTarget } from '../../lib/targets'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (...p: string[]): string => readFileSync(join(__dirname, '..', '..', ...p), 'utf8')
const APP = read('App.tsx')
const CSS = read('styles.css')
const CHIPFOLD = read('hud', 'ChipFold.tsx')
const CRASHNOTE = read('hud', 'CrashNote.tsx')
const SCENE = read('scene', 'Scene.tsx')

const PLAY: NoHudScene = { on: true, menuOpen: false, menuReachable: true, guided: false, task: false, elsewhere: false, waiting: false, away: false, finger: false }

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

  it('steps aside while a chip that stops you or a notice waits: on a phone the open menu covers them, so hidden they would never show', () => {
    expect(noHudApplies({ ...PLAY, waiting: true })).toBe(false)
    expect(noHudApplies({ ...PLAY, waiting: true, finger: true })).toBe(false)
    // App: RELOAD TO MOVE, a broken chain, a stalled signer, a game left open and CHUNK LOCK (useChipStops), a red notice
    // on the line, or the OPEN chip a tap on a shard shows (hud/ShardOfferChip.tsx).
    expect(APP).toContain('waiting: chipStops || noticeUp || shardOffered,')
    expect(APP).toContain('const chipStops = useChipStops()')
    expect(APP).toContain('const noticeUp = useNotices((s) => badNoticeUp(s.items))')
    // The fold's pip and No HUD read the same list of stops.
    expect(CHIPFOLD).toMatch(/export function useChipStops\(\): boolean \{[\s\S]*return broken \|\| blocked \|\| stuck \|\| inGame \|\| locked\n\}/)
    expect(CHIPFOLD).toContain('const waiting = folded && (unread > 0 || stops)')
  })

  it('a red notice counts; amber and plain ones (loading, moves kept here, HYPERSPACE RETRYING) pass by themselves and do not', () => {
    expect(badNoticeUp({})).toBe(false)
    expect(badNoticeUp({ chain: { tone: 'warn' }, hyperspace: { tone: 'warn' }, ready: { tone: 'info' } })).toBe(false)
    expect(badNoticeUp({ chain: { tone: 'bad' }, hyperspace: { tone: 'warn' } })).toBe(true)
  })

  it('away from your head with the way back on the HUD: off with a finger, on with a keyboard (Escape leaves)', () => {
    expect(noHudApplies({ ...PLAY, away: true, finger: true })).toBe(false)
    expect(noHudApplies({ ...PLAY, away: true, finger: false })).toBe(true)
    // At your head a finger keeps it: nothing to leave.
    expect(noHudApplies({ ...PLAY, away: false, finger: true })).toBe(true)
    // App: a VIEW (driven or not), a hyperspace stop, a secret region, region mode, TERRAIN; the finger is the last input used.
    expect(APP).toContain('away: viewing || driving || stationView || viewingSecret || regionOn || terrainOn,')
    expect(APP).toContain('const finger = useFingerInput()')
  })
})

describe('what No HUD hides and what it leaves', () => {
  it('the compass and the plane chip are hidden by their own switch, so the compass draws nothing out of sight', () => {
    expect(APP).toContain('hidden={compassHidden || noHudNow}')
    expect(APP).toContain('<PlaneChip hidden={compassHidden || noHudNow} />')
  })

  it('a 3D view that cannot start still says why: its crash note is a dialog, which No HUD never hides', () => {
    // The rule hides every part of the app but the view, the menu button and a dialog, or a part holding one.
    expect(CSS).toContain('.app--nohud > :not(.scene-view):not(.hamburger-menu):not([aria-modal="true"]):not(:has([aria-modal="true"])) {')
    // The scene's boundary stands straight in the app, and its note (the WebGL hint among it) is that dialog.
    expect(APP).toMatch(/function SceneGuard\(\): JSX\.Element \{\s*return <Guard where="the 3D view" closable=\{false\}><Scene \/><\/Guard>/)
    expect(CRASHNOTE).toMatch(/return \(\s*<div className="modal" role="alertdialog" aria-modal="true"/)
    expect(CRASHNOTE).toContain('isWebglRefused(error) &&')
    // The view itself carries the name the rule leaves alone.
    expect(SCENE).toContain('className="scene-view"')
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

describe('hidden avatars on the HUD', () => {
  const at = { x: 1n, y: 2n, z: 3n }
  const list: CyberTarget[] = [
    { id: 'b'.repeat(64), label: 'BOB', color: '#fff', at, person: true },
    { id: 'c'.repeat(64), label: 'CCCCCCCC…', color: '#fff', at, presence: true, person: true },
    { id: 'you', label: 'YOU', color: '#f00', at },
    { id: 'starred-chunk', label: 'SAVED CHUNK', color: '#fc0', at },
    { id: 'earth', label: 'EARTH', color: '#00f', at, radius: 10n },
  ]

  it('leaves out a hidden nearby avatar and keeps a hidden target, Earth, a saved chunk and YOU (owner, 2026-12-09)', () => {
    expect(withoutHidden(list, () => true).map((t) => t.id)).toEqual(['b'.repeat(64), 'you', 'starred-chunk', 'earth'])
  })

  it('keeps a nearby avatar nobody hid', () => {
    expect(withoutHidden(list, (pk) => pk === 'd'.repeat(64)).map((t) => t.id)).toEqual(list.map((t) => t.id))
  })

  it('with nobody hidden, keeps the list exactly as it was', () => {
    expect(withoutHidden(list, () => true, false)).toBe(list)
  })
})
