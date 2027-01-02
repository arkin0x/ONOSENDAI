/**
 * noHud.test.ts - Settings > Interface > No HUD at work (hud/noHud.ts;
 * owner, 2026-12-03), and the HUD's filter for avatars hidden in the sector
 * chip (lib/targets.ts withoutHidden, store/avatarHide.ts):
 *
 * - No HUD hides the screen only with the menu closed, and steps aside
 *   wherever hiding would strand the player. On a phone too, away from your
 *   head as at it (owner, 2026-12-10, item #50, ruling B).
 * - A key press shows the menu button for MENU_REVEAL_MS, the time starting
 *   again at each press; a held key's repeats are one press; it puts itself
 *   away after, and at once when No HUD stops applying.
 * - A press on the hidden menu button only brings the whole HUD back for
 *   MENU_REVEAL_MS, the time starting again at each touch of the HUD (not of
 *   the scene); a press on it shown opens the menu. Showing it never opens
 *   the menu by itself. A key shows only the menu button.
 * - A hidden avatar's marker is left out only when it is a presence marker:
 *   a target, Earth, a saved chunk and YOU keep theirs.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MENU_REVEAL_MS, badNoticeUp, chatHeldNext, endMenuReveal, holdHud, menuPressOnlyReveals, noHudApplies, revealHud, revealMenuButton, touchHud, useMenuReveal, watchHudTouches, watchRevealKeys, type NoHudScene } from '../noHud'
import { tapScene, usePad } from '../../store/usePad'
import { chatUnfolds, setQuietUnfold } from '../../store/useChat'
import { withoutHidden, type CyberTarget } from '../../lib/targets'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (...p: string[]): string => readFileSync(join(__dirname, '..', '..', ...p), 'utf8')
const APP = read('App.tsx')
const CSS = read('styles.css')
const CHIPFOLD = read('hud', 'ChipFold.tsx')
const CRASHNOTE = read('hud', 'CrashNote.tsx')
const SCENE = read('scene', 'Scene.tsx')
const MENU_BUTTON = read('hud', 'MenuButton.tsx')
const TOUCH = read('hud', 'TouchControls.tsx')

const PLAY: NoHudScene = { on: true, menuOpen: false, menuReachable: true, guided: false, task: false, elsewhere: false, waiting: false }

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

  it('on a phone too, in TERRAIN, WALK, a VIEW, a stop, a secret region and region mode (owner, 2026-12-10, item #50: ruling B)', () => {
    // It used to step aside away from your head with a finger, which is where a phone spends almost all its time.
    expect((Object.keys(PLAY) as string[]).sort()).toEqual(['elsewhere', 'guided', 'menuOpen', 'menuReachable', 'on', 'task', 'waiting'])
    const app = APP.slice(APP.indexOf('const noHudNow = noHudApplies({'), APP.indexOf('useNoHudKeys(noHudNow)'))
    expect(app).not.toContain('away:')
    expect(app).not.toContain('finger')
    expect(APP).not.toContain('useFingerInput()')
  })
})

describe('what No HUD hides and what it leaves', () => {
  it('the compass and the plane chip are hidden by their own switch, so the compass draws nothing out of sight', () => {
    expect(APP).toContain('hidden={compassHidden || noHudHides}')
    expect(APP).toContain('<PlaneChip hidden={compassHidden || noHudHides} />')
  })

  it('hides while not brought back: the whole HUD back takes .app--nohud off, and the menu button acts as shown', () => {
    expect(APP).toContain('const hudBack = useMenuReveal((s) => s.all)')
    expect(APP).toContain('const noHudHides = noHudNow && !hudBack')
    expect(APP).toContain("${noHudHides ? ' app--nohud' : ''}${noHudHides && menuShown ? ' app--nohud-shown' : ''}")
    expect(APP).toContain('noHudNow={noHudHides}')
    // While back, each touch of the HUD starts its time again.
    expect(APP).toContain('useNoHudTouches(noHudNow && hudBack)')
    // The hidden menu button's first press brings the whole HUD back, not only itself.
    expect(MENU_BUTTON).toContain('if (menuPressOnlyReveals(noHudNow, useMenuReveal.getState().shown)) { revealHud(); return }')
  })

  it('the stick, JUMP and DOWN (GRAVITY) and VIEW\'s fly stay live, unseen, and nothing else in their box takes a touch (ruling B)', () => {
    // The controls' box is left out of the display: none, made unseen as a whole, and only the stick zone and the
    // JUMP and DOWN group keep their touches (noHudLiveControls.test.ts proves it in a browser).
    expect(CSS).toContain('.app--nohud > :not(.scene-view):not(.hamburger-menu):not(.hudpad):not([aria-modal="true"]):not(:has([aria-modal="true"])) {')
    expect(CSS).toContain('.app--nohud > .hudpad { opacity: 0; }')
    expect(CSS).toContain('.app--nohud > .hudpad :not(.walkstick, .walkstick *, .walkside, .walkside *, .flyorbs, .flyorbs *) { pointer-events: none !important; visibility: hidden !important; }')
    expect(APP).toMatch(/<div className="hudpad" hidden=\{modalUp \|\| wellPlacing\}>\s*\{showPad && !offerUp && <TouchControls \/>\}/)
    // The stick zone and JUMP and DOWN are TouchControls' own; DOWN's other face is GRAVITY, the phone's one gravity control.
    expect(TOUCH).toContain('<WalkStickZone terrain={terrainOn}')
    expect(TOUCH).toContain("<div ref={sideGuard} className={`walkside${racerSeat ? ' walkside--racer vslot-under' : ''}`}")
    expect(TOUCH).toContain("sub: 'GRAVITY'")
    // VIEW's fly forward and back are App's, in the same box: how VIEW moves, so live too (owner: "you can still move").
    expect(APP).toMatch(/<div className="hudpad" hidden=\{modalUp \|\| wellPlacing\}>[\s\S]*?<ViewFlyButtons \/>[\s\S]*?<\/div>/)
  })

  it('a tap on the scene never folds the controls while No HUD is on, the HUD back for a moment too (review of #1220)', () => {
    const tap = APP.slice(APP.indexOf('const onSceneTap = useCallback('), APP.indexOf('tapScene(!fingerInput())'))
    // Gated on No HUD being on, not on its hiding now: a tap during the reveal must not fold them either.
    expect(tap).toContain('if (noHudOnRef.current) { tapScene(true); return }')
    expect(APP).toContain('useLayoutEffect(() => { noHudOnRef.current = noHudNow })')
    // tapScene(true) is a mouse's click: it folds the chat where it covers the controls and never the controls.
    usePad.setState({ open: true })
    tapScene(true)
    expect(usePad.getState().open).toBe(true)
  })

  it('with a finger the controls are out whenever No HUD is on: a pad folded before it took over comes back', () => {
    expect(APP).toContain('if (noHudNow && !padOpen && !chatOpen && fingerInput()) usePad.getState().setOpen(true)')
    expect(APP).toContain('}, [noHudNow, padOpen, chatOpen])')
  })

  it('a 3D view that cannot start still says why: its crash note is a dialog, which No HUD never hides', () => {
    // The rule hides every part of the app but the view, the menu button and a dialog, or a part holding one.
    expect(CSS).toContain('.app--nohud > :not(.scene-view):not(.hamburger-menu):not(.hudpad):not([aria-modal="true"]):not(:has([aria-modal="true"])) {')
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
    // MenuButton's onClick, the same two calls.
    const press = (): void => { if (menuPressOnlyReveals(true, useMenuReveal.getState().shown)) revealHud(); else opened++ }
    press()
    expect(opened).toBe(0)
    expect(useMenuReveal.getState().shown).toBe(true)
    press()
    expect(opened).toBe(1)
  })

  it('showing it never opens the menu by itself, however long it is left', () => {
    let opened = 0
    const press = (): void => { if (menuPressOnlyReveals(true, useMenuReveal.getState().shown)) revealHud(); else opened++ }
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

describe('the whole HUD back on a tap in the corner (ruling B)', () => {
  beforeEach(() => { vi.useFakeTimers(); endMenuReveal() })
  afterEach(() => { endMenuReveal(); vi.useRealTimers() })

  it('a press where the hidden menu button sits brings back the whole HUD, the menu button with it, for MENU_REVEAL_MS', () => {
    revealHud()
    expect(useMenuReveal.getState()).toEqual({ shown: true, all: true })
    vi.advanceTimersByTime(MENU_REVEAL_MS - 1)
    expect(useMenuReveal.getState()).toEqual({ shown: true, all: true })
    vi.advanceTimersByTime(1)
    expect(useMenuReveal.getState()).toEqual({ shown: false, all: false })
  })

  it('a key shows the menu button alone, so walking on keys never keeps the whole HUD up', () => {
    revealMenuButton()
    expect(useMenuReveal.getState()).toEqual({ shown: true, all: false })
    // A touch with only the button shown starts nothing.
    touchHud()
    expect(useMenuReveal.getState().all).toBe(false)
    // A key while the whole HUD is back keeps it back, its time started again.
    revealHud()
    vi.advanceTimersByTime(2000)
    revealMenuButton()
    vi.advanceTimersByTime(2000)
    expect(useMenuReveal.getState()).toEqual({ shown: true, all: true })
    vi.advanceTimersByTime(1000)
    expect(useMenuReveal.getState()).toEqual({ shown: false, all: false })
  })

  it('each touch of the HUD while it is back starts the time again; a touch of the scene does not', () => {
    const target = new FakeWindow()
    const stop = watchHudTouches(target)
    // Watched in the capture phase, never stopped.
    expect(target.listeners.filter((l) => l.type === 'pointerdown').map((l) => l.capture)).toEqual([true])
    // A press, its target on the 3D view (inside .scene-view) or on some part of the HUD.
    const touch = (onScene: boolean): Event => {
      const e = new Event('pointerdown', { cancelable: true })
      Object.defineProperty(e, 'target', { value: { closest: (q: string) => (onScene && q === '.scene-view' ? {} : null) } })
      return e
    }
    revealHud()
    vi.advanceTimersByTime(2500)
    const e = touch(false)
    target.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(false)
    vi.advanceTimersByTime(2500)
    expect(useMenuReveal.getState().all).toBe(true)
    // The scene is not the HUD: panning the view does not keep it up.
    target.dispatchEvent(touch(true))
    vi.advanceTimersByTime(500)
    expect(useMenuReveal.getState().all).toBe(false)
    // Hidden again, a touch of the HUD brings nothing back (only the corner does).
    target.dispatchEvent(touch(false))
    expect(useMenuReveal.getState().all).toBe(false)
    stop()
    expect(target.listeners).toEqual([])
  })
})

describe('the HUD held back while in use (review of #1220)', () => {
  let target: FakeWindow
  let stop: () => void
  beforeEach(() => { vi.useFakeTimers(); endMenuReveal(); target = new FakeWindow(); stop = watchHudTouches(target) })
  afterEach(() => { stop(); endMenuReveal(); vi.useRealTimers() })

  /** A pointer event on some part of the HUD (not the 3D view). */
  const press = (type: string, pointerId: number): Event => {
    const e = new Event(type)
    Object.defineProperty(e, 'target', { value: { closest: () => null } })
    Object.defineProperty(e, 'pointerId', { value: pointerId })
    return e
  }

  it('a 6 s hold (SMASH, SURVEY, DEVELOP) is never cut off: the HUD stays back while the finger is down, and goes 3 s after it lifts', () => {
    revealHud()
    vi.advanceTimersByTime(1000)
    target.dispatchEvent(press('pointerdown', 1))
    // Past the reveal's end, and past the time a touch would give: still back under the finger.
    vi.advanceTimersByTime(6000)
    expect(useMenuReveal.getState().all).toBe(true)
    target.dispatchEvent(press('pointerup', 1))
    vi.advanceTimersByTime(MENU_REVEAL_MS - 1)
    expect(useMenuReveal.getState().all).toBe(true)
    vi.advanceTimersByTime(1)
    expect(useMenuReveal.getState().all).toBe(false)
  })

  it('a cancelled pointer lets go as a lift does; a second finger keeps it back until both are up', () => {
    revealHud()
    target.dispatchEvent(press('pointerdown', 1))
    target.dispatchEvent(press('pointerdown', 2))
    vi.advanceTimersByTime(8000)
    target.dispatchEvent(press('pointercancel', 1))
    vi.advanceTimersByTime(MENU_REVEAL_MS + 1000)
    expect(useMenuReveal.getState().all).toBe(true)
    target.dispatchEvent(press('pointerup', 2))
    vi.advanceTimersByTime(MENU_REVEAL_MS)
    expect(useMenuReveal.getState().all).toBe(false)
    // Its listeners: down, up and cancel in the capture phase, and the window's blur.
    expect(target.listeners.map((l) => [l.type, l.capture])).toEqual([['pointerdown', true], ['pointerup', true], ['pointercancel', true], ['blur', false]])
  })

  it('a lost window lets every hold go, so a lift it never heard cannot keep the HUD up', () => {
    revealHud()
    target.dispatchEvent(press('pointerdown', 1))
    target.dispatchEvent(new Event('blur'))
    vi.advanceTimersByTime(MENU_REVEAL_MS)
    expect(useMenuReveal.getState().all).toBe(false)
  })

  it('an open bag or view menu holds the whole HUD back, and it goes 3 s after it closes', () => {
    holdHud(true)
    expect(useMenuReveal.getState()).toEqual({ shown: true, all: true })
    vi.advanceTimersByTime(20_000)
    expect(useMenuReveal.getState().all).toBe(true)
    holdHud(false)
    vi.advanceTimersByTime(MENU_REVEAL_MS - 1)
    expect(useMenuReveal.getState().all).toBe(true)
    vi.advanceTimersByTime(1)
    expect(useMenuReveal.getState().all).toBe(false)
    // App: the bag's sheet, the view menu, and the chat only while it is the player's, while No HUD is on.
    expect(APP).toContain('const hudInUse = sheetOpen || viewMenuOpen || (chatOpen && (chatHeld || chatFocused))')
    expect(APP).toContain('useEffect(() => { if (noHudNow) holdHud(hudInUse) }, [noHudNow, hudInUse])')
  })

  it('a message arriving while hidden never opens the chat, so it never brings the HUD back (re-review of #1220)', () => {
    // App: the chat's own unfold is quiet whenever No HUD is on.
    expect(APP).toContain('setQuietUnfold(() => noHudOnRef.current)')
    try {
      setQuietUnfold(() => true)
      // Someone spoke with the dock folded: it stays folded (the line lands as unread, below).
      expect(chatUnfolds(true, false)).toBe(false)
      // A dock the player already has open stays open.
      expect(chatUnfolds(true, true)).toBe(true)
      setQuietUnfold(() => false)
      // Without No HUD someone speaking unfolds it, as before.
      expect(chatUnfolds(true, false)).toBe(true)
      expect(chatUnfolds(false, false)).toBe(false)
    } finally { setQuietUnfold(() => false) }
    // The line still counts as unread: what is not seen (not open, not unfolded) adds to the dot as ever.
    const CHAT = read('store', 'useChat.ts')
    expect(CHAT).toContain('const unfold = chatUnfolds(fromOthers, get().open)')
    expect(CHAT).toContain('unread: seen ? 0 : get().unread + theirs,')
    // So nothing holds the HUD: a chat open before No HUD took over (an earlier unfold) is not the player's.
    expect(chatHeldNext({ wasOpen: true, open: true, noHudOn: true, held: false })).toBe(false)
  })

  it('a chat the player opens during a reveal holds it, until it folds or No HUD goes off', () => {
    // Opened while No HUD is on (CHAT pressed while the HUD is back): held.
    let held = chatHeldNext({ wasOpen: false, open: true, noHudOn: true, held: false })
    expect(held).toBe(true)
    // Still open on the next render: still held.
    held = chatHeldNext({ wasOpen: true, open: true, noHudOn: true, held })
    expect(held).toBe(true)
    // Folded: let go; No HUD off: let go.
    expect(chatHeldNext({ wasOpen: true, open: false, noHudOn: true, held })).toBe(false)
    expect(chatHeldNext({ wasOpen: true, open: true, noHudOn: false, held })).toBe(false)
    // Held, the HUD stays back past its time and goes 3 s after the chat folds (App: hudInUse into holdHud).
    revealHud()
    holdHud(true)
    vi.advanceTimersByTime(MENU_REVEAL_MS * 4)
    expect(useMenuReveal.getState().all).toBe(true)
    holdHud(false)
    vi.advanceTimersByTime(MENU_REVEAL_MS)
    expect(useMenuReveal.getState().all).toBe(false)
    // A focused chat holds too (App's focus watch on the open dock).
    expect(APP).toContain("setChatFocused(!!(document.activeElement as HTMLElement | null)?.closest?.('.chatdock'))")
  })

  it('No HUD stopping lets go of every hold and of the open sheet', () => {
    holdHud(true)
    target.dispatchEvent(press('pointerdown', 3))
    endMenuReveal()
    expect(useMenuReveal.getState().all).toBe(false)
    // A sheet still open when No HUD comes back holds it again.
    holdHud(true)
    expect(useMenuReveal.getState().all).toBe(true)
  })
})

describe('hidden avatars on the HUD', () => {
  const at = { x: 1n, y: 2n, z: 3n }
  const list: CyberTarget[] = [
    { id: 'b'.repeat(64), label: 'BOB', color: '#fff', at },
    { id: 'c'.repeat(64), label: 'CCCCCCCC…', color: '#fff', at, presence: true },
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
