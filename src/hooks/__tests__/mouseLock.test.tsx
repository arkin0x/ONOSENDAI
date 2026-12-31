/**
 * mouseLock.test.tsx - the captured mouse, shared by TERRAIN and WALK
 * (hooks/useMouseLock.ts; owner, 2026-11-30: "Can we make WALK mode capture
 * the mouse like Terrain mode?", and "no reticle in WALK mode").
 *
 * - a claim on a desktop asks for the lock on the scene's canvas; on touch
 *   it does nothing;
 * - captured, the mouse turns WALK's view as a drag does (lib/walkLook.ts);
 * - a menu, a dialog or a mode's card opening keeps it captured and shows
 *   the yellow triangle (hooks/virtualCursor.ts): the mouse moves the
 *   triangle, never the view, until the card closes, when the look resumes
 *   with no click; Esc frees it; a mode's own reason to free it frees it,
 *   and nothing takes it again until a click on the scene;
 * - the last claim gone frees it a beat later; a claim handed from TERRAIN
 *   to WALK in the same beat keeps it;
 * - WALK (freeOnClick): a click while captured frees the mouse and is
 *   swallowed; a mouse's tap on open scene takes it again, a finger's never;
 * - WalkMouseLock claims while walking, steps aside for TERRAIN, lets go on
 *   leaving WALK, draws no cross and no dot, and shows its calm line;
 * - TERRAIN's claim goes through the same module, and its hint is said once;
 * - the Esc that frees the mouse closes nothing (hooks/useKeyboard.ts);
 * - a key closing the card it opened takes the mouse back with no click
 *   (owner, 2026-12-03) when Esc freed it meanwhile, at once or a moment
 *   later while the card leaves; never with something else open, no mode
 *   wanting it, or on touch;
 * - with a mouse, the root is marked free whenever the scene does not hold the mouse (before the first capture, Esc,
 *   a mode's own reason, no claim at all), so the reticle hides (owner, 2026-12-11); never on touch or after a finger;
 * - the capture and the free start the handoff between the yellow cursor and the reticle (hooks/cursorHandoff.ts).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { create } from 'zustand'

vi.hoisted(() => {
  ;(globalThis as { window?: unknown }).window ??= globalThis
})

// WALK's component reads these stores; small stand-ins keep the test off the app's whole graph.
const stores = vi.hoisted(() => ({}) as Record<string, unknown>)
vi.mock('../../store/useCyberspace', () => ({ useCyberspace: (stores.cs = create(() => ({ walking: false }))) }))
vi.mock('../../store/useTerrain', () => ({ useTerrain: (stores.terrain = create(() => ({ active: false, sheet: false, say: vi.fn() }))) }))
vi.mock('../../store/useTutorial', () => ({ useTutorial: (stores.tutorial = create(() => ({ active: false }))) }))
vi.mock('../../store/useWorkshop', () => ({ useWorkshop: (stores.workshop = create(() => ({ open: false }))) }))
vi.mock('../../store/useGame', () => ({ useGame: (stores.game = create(() => ({ session: null }))) }))

import {
  FREED_HINT, FREE_ATTR, LOCKED_HINT, cardOpen, claimMouseLock, lockBusy, modeCardOpen, closeAndRecapture, escFreedMouse, freeMouse, lockSwallowedPress, lockWanted, mouseLocked,
  lateCaptureAllowed, onMouseFreedByUser, recapture, recaptureOnTap, recaptureSoon, resetMouseLockForTests, useMouseLock, watchMouseFree, PULSE_SHOWS_WHEN_FREE,
} from '../useMouseLock'
import { registerEscape } from '../useEscape'
import { setFingerInput } from '../useFingerInput'
import { HANDOFF_ATTR, MOTION_ATTR } from '../cursorHandoff'
import { CURSOR_HOTSPOT, armVirtualCursor, resetVirtualCursorForTests, virtualCursorAt, virtualCursorOn } from '../virtualCursor'
import { clearWalkLook, takeWalkLook } from '../../lib/walkLook'
import { WalkMouseLock } from '../../hud/WalkMouseLock'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'

type Listener = (e: Event) => void
class Bus {
  private on = new Map<string, Set<Listener>>()
  addEventListener(t: string, f: Listener): void { (this.on.get(t) ?? this.on.set(t, new Set()).get(t)!).add(f) }
  removeEventListener(t: string, f: Listener): void { this.on.get(t)?.delete(f) }
  fire(t: string, props: Record<string, unknown> = {}): void { const e = new Event(t); for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v }); for (const f of [...(this.on.get(t) ?? [])]) f(e) }
  count(t: string): number { return this.on.get(t)?.size ?? 0 }
}

/** An element made by the page: its class, its marks and its style. */
class FakeNode {
  className = ''
  isConnected = true
  style: Record<string, string> = {}
  setAttribute(): void {}
}
/** Every element the page made: the drawn triangle's, then the handoff's copy. */
let drawnNodes: FakeNode[] = []
/** A drop-down list under the drawn triangle, or nothing (the page). */
let underTriangle: unknown = null
let fine = true
let refuse = false
let modal = false
/** MAIN on screen (its reticle drawn), and its bag open. */
let crosshair = false
let bagUp = false
/** Dialogs drawn, for counting (a new one calls a late recapture off). */
let modals = 0
const doc = Object.assign(new Bus(), {
  pointerLockElement: null as unknown,
  exitPointerLock: vi.fn(() => { if (!doc.pointerLockElement) return; doc.pointerLockElement = null; doc.fire('pointerlockchange') }),
  querySelector: (sel: string): unknown => (sel.includes('aria-modal') ? (modal ? {} : null) : sel.includes('data-scene') ? canvas
    // MAIN's reticle (terrain/TerrainView.tsx), and the bag over it: the handoff plays only where the reticle is.
    : sel === '.terrain-crosshair' ? (crosshair ? { classList: { contains: () => false } } : null)
    : sel === '.terrainview.is-bag' ? (bagUp ? {} : null) : null),
  /** What is under the drawn triangle: a drop-down list when a test puts one there, else the page. */
  elementFromPoint: (): unknown => underTriangle,
  querySelectorAll: (sel: string): unknown[] => (sel.includes('aria-modal') ? Array.from({ length: modals }, () => ({})) : []),
  /** Where the drawn triangle and the handoff's yellow copy are put (hooks/virtualCursor.ts, hooks/cursorHandoff.ts). */
  body: { appendChild: (n: FakeNode): void => { drawnNodes.push(n) } },
  createElement: (): FakeNode => new FakeNode(),
  /** The page's root, for the marks the reticle hides by (data-mouse-free, data-vcursor). */
  documentElement: {
    marks: new Set<string>(),
    setAttribute(k: string): void { this.marks.add(k) },
    removeAttribute(k: string): void { this.marks.delete(k) },
    hasAttribute(k: string): boolean { return this.marks.has(k) },
  },
})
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

beforeEach(() => {
  vi.useFakeTimers()
  fine = true
  refuse = false
  modal = false
  modals = 0
  crosshair = false
  bagUp = false
  drawnNodes = []
  underTriangle = null
  doc.pointerLockElement = null
  doc.documentElement.marks.clear()
  doc.exitPointerLock.mockClear()
  canvas.requestPointerLock.mockClear()
  vi.stubGlobal('document', doc)
  vi.stubGlobal('Element', class { requestPointerLock(): void {} })
  // The window: this realm's timers, with its own listeners and a desktop's (or a phone's) pointer.
  const w = globalThis as unknown as Record<string, unknown>
  w.matchMedia = () => ({ matches: fine })
  w.innerWidth = 1280
  w.innerHeight = 800
  w.addEventListener = win.addEventListener.bind(win)
  w.removeEventListener = win.removeEventListener.bind(win)
  resetMouseLockForTests()
  resetVirtualCursorForTests()
  // The triangle hears the window first, as boot.tsx arms it (once: it stays).
  armVirtualCursor()
  clearWalkLook()
  ;(stores.cs as { setState: (s: object) => void }).setState({ walking: false })
  ;(stores.terrain as { setState: (s: object) => void }).setState({ active: false, sheet: false })
  ;(stores.tutorial as { setState: (s: object) => void }).setState({ active: false })
})
afterEach(() => {
  resetMouseLockForTests()
  resetVirtualCursorForTests()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const beat = (): Promise<void> => Promise.resolve()
/** A press on the scene's canvas (where a captured mouse's events all land). */
const press = (pointerType = 'mouse', button = 0): void => win.fire('pointerdown', { pointerType, button, target: canvas })

describe('a claim', () => {
  it('captures the mouse on the scene canvas on a desktop, and says so once', () => {
    const onLocked = vi.fn()
    claimMouseLock({ onLocked })
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1)
    expect(mouseLocked()).toBe(true)
    expect(useMouseLock.getState()).toEqual({ wanted: true, locked: true })
    expect(onLocked).toHaveBeenCalledWith(true)
    doc.exitPointerLock()
    recapture()
    expect(onLocked).toHaveBeenLastCalledWith(false)
  })

  it('does nothing on touch: the pad and LOOK stay as they are', () => {
    fine = false
    const release = claimMouseLock()
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    expect(lockWanted()).toBe(false)
    release()
  })

  it('a refused capture leaves the mouse free and still wanted, and is no loss for Esc', () => {
    refuse = true
    claimMouseLock()
    expect(mouseLocked()).toBe(false)
    expect(useMouseLock.getState()).toEqual({ wanted: true, locked: false })
    expect(escFreedMouse()).toBe(false)
  })

  it('captured, the mouse turns the view as a drag on the scene does', () => {
    claimMouseLock()
    doc.fire('pointermove', { pointerType: 'mouse', movementX: 30, movementY: -6 })
    const [dx, dy] = takeWalkLook(10)
    expect(dx).toBeCloseTo(30)
    expect(dy).toBeCloseTo(-6)
    // Freed, a bare mouse turns nothing.
    doc.exitPointerLock()
    doc.fire('pointermove', { pointerType: 'mouse', movementX: 30, movementY: 0 })
    expect(takeWalkLook(10)).toEqual([0, 0])
  })

  it('captured, a lone impossible jump in a steady turn is not turned (lib/lookSpike.ts; owner, 2026-12-04)', () => {
    claimMouseLock()
    let t = 5000
    const move = (x: number): void => { t += 16; doc.fire('pointermove', { pointerType: 'mouse', movementX: x, movementY: 0, timeStamp: t }) }
    for (let i = 0; i < 10; i++) move(12)
    move(-1200)
    for (let i = 0; i < 10; i++) move(12)
    expect(takeWalkLook(10)[0]).toBeCloseTo(240)
    doc.exitPointerLock()
  })

  it('a menu, a dialog or the mode\'s card opening keeps the mouse captured and shows the triangle, within a frame', () => {
    let sheet = false
    claimMouseLock({ card: () => sheet })
    const off = registerEscape('menu', () => {})
    vi.advanceTimersByTime(20)
    expect(mouseLocked()).toBe(true)
    expect(virtualCursorOn()).toBe(true)
    expect(doc.exitPointerLock).not.toHaveBeenCalled()
    off()
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(false)
    expect(mouseLocked()).toBe(true)
    // A dialog over everything.
    modal = true
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(true)
    modal = false
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(false)
    // The mode's card (TERRAIN's bag).
    sheet = true
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(true)
    sheet = false
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(false)
    expect(mouseLocked()).toBe(true)
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1)
    expect(doc.exitPointerLock).not.toHaveBeenCalled()
  })

  it("the shard's OPEN chip keeps the look (owner, 2026-12-14: clicking a shard must not unlock the cursor): no triangle, the mouse turns the view, Esc's stack still holds it", () => {
    claimMouseLock()
    const close = vi.fn()
    const off = registerEscape('chip', close, undefined, { keepsLook: true })
    vi.advanceTimersByTime(20)
    expect(mouseLocked()).toBe(true)
    expect(virtualCursorOn()).toBe(false)
    expect(cardOpen()).toBe(false)
    expect(lockBusy()).toBe(false)
    doc.fire('pointermove', { pointerType: 'mouse', movementX: 30, movementY: 0 })
    expect(takeWalkLook(10)[0]).toBeCloseTo(30)
    // Any other chip, menu or dialog with it is a card as ever: the triangle comes, the look stops.
    const other = registerEscape('chip', () => {})
    vi.advanceTimersByTime(20)
    expect(cardOpen()).toBe(true)
    expect(virtualCursorOn()).toBe(true)
    other()
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(false)
    modal = true
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(true)
    modal = false
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(false)
    expect(doc.exitPointerLock).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    off()
  })

  it('the CHAT unfolded and the OPEN chip are the chips that keep the look; every other chip is a card as ever (owner, 2026-12-14)', () => {
    const src = (f: string): string => readFileSync(resolve(__dirname, '../../hud', f), 'utf8')
    expect(src('ChatDock.tsx')).toMatch(/useEscape\('chip', open, \(\) => useChat\.getState\(\)\.setOpen\(false\), KEEPS_LOOK\)/)
    expect(src('ShardOfferChip.tsx')).toMatch(/useEscape\('chip', offer !== null && !gone, clearShardOffer, KEEPS_LOOK\)/)
    for (const f of ['NowPlaying.tsx', 'PresenceChip.tsx', 'LiveSwitch.tsx', 'ChainExplorer.tsx']) expect(src(f), f).not.toMatch(/KEEPS_LOOK/)
  })

  it("the player's Esc freeing the mouse is heard (the CHAT folds on it: the browser keeps that Esc from the page); the page's own letting go, WALK's click and a switch away are not", () => {
    const heard = vi.fn()
    const stop = onMouseFreedByUser(heard)
    claimMouseLock()
    doc.exitPointerLock()
    expect(heard).toHaveBeenCalledTimes(1)
    // The page lets go (MAIN's placing cards).
    recapture()
    freeMouse()
    expect(mouseLocked()).toBe(false)
    expect(heard).toHaveBeenCalledTimes(1)
    // Another window took the focus.
    recapture()
    const w = doc as unknown as { hasFocus?: () => boolean }
    w.hasFocus = () => false
    doc.exitPointerLock()
    delete w.hasFocus
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
    recapture()
    doc.exitPointerLock()
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it("WALK's click that frees the mouse is no Esc: nothing hears it as one", () => {
    const heard = vi.fn()
    const stop = onMouseFreedByUser(heard)
    claimMouseLock({ freeOnClick: true })
    press()
    expect(mouseLocked()).toBe(false)
    expect(heard).not.toHaveBeenCalled()
    stop()
  })

  it("a mode's own card or reason to free the mouse is the mode's whatever the Escape stack holds (the chip's Y stands aside for it)", () => {
    let sheet = false
    let placing = false
    claimMouseLock({ card: () => sheet, busy: () => placing })
    const chip = registerEscape('chip', () => {})
    expect(modeCardOpen()).toBe(false)
    sheet = true
    expect(modeCardOpen()).toBe(true)
    sheet = false
    placing = true
    expect(modeCardOpen()).toBe(true)
    chip()
  })

  it('freed with Esc while the OPEN chip shows, a click on the scene captures again: the chip is no card that holds the mouse free', () => {
    claimMouseLock()
    const off = registerEscape('chip', () => {}, undefined, { keepsLook: true })
    doc.exitPointerLock()
    expect(mouseLocked()).toBe(false)
    expect(recapture()).toBe(true)
    expect(mouseLocked()).toBe(true)
    off()
  })

  it('while the triangle shows the mouse moves it, never the view; the card closed, the mouse looks again with no click', () => {
    claimMouseLock()
    modal = true
    vi.advanceTimersByTime(20)
    const before = virtualCursorAt()
    // The triangle's own listener is on the window; the look's is on the document. Both hear the same move here.
    win.fire('pointermove', { pointerType: 'mouse', movementX: 40, movementY: 12, target: canvas })
    doc.fire('pointermove', { pointerType: 'mouse', movementX: 40, movementY: 12 })
    expect(takeWalkLook(10)).toEqual([0, 0])
    expect(virtualCursorAt()).toEqual({ x: before.x + 40, y: before.y + 12 })
    // A move in the moment a card opens, before the frame shows the triangle, does not turn the view either.
    modal = false
    vi.advanceTimersByTime(20)
    modal = true
    doc.fire('pointermove', { pointerType: 'mouse', movementX: 25, movementY: 0 })
    expect(takeWalkLook(10)).toEqual([0, 0])
    modal = false
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(false)
    doc.fire('pointermove', { pointerType: 'mouse', movementX: 30, movementY: 0 })
    expect(takeWalkLook(10)[0]).toBeCloseTo(30)
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1)
  })

  it('Esc frees the real pointer over a card: the triangle goes, the card stays, and that Esc closes nothing', () => {
    claimMouseLock()
    const close = vi.fn()
    const off = registerEscape('modal', close)
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(true)
    // The browser frees the mouse on Esc.
    doc.exitPointerLock()
    expect(virtualCursorOn()).toBe(false)
    expect(escFreedMouse()).toBe(true)
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(false)
    expect(close).not.toHaveBeenCalled()
    off()
  })

  it('before the page\'s first capture (refused at load) the root is marked free: the reticle hides, the cursor is the one triangle (owner, 2026-12-11)', () => {
    setFingerInput(false)
    refuse = true
    claimMouseLock()
    vi.advanceTimersByTime(20)
    expect(mouseLocked()).toBe(false)
    expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(true)
    // Captured: unmarked, the reticle aims.
    refuse = false
    recapture()
    expect(mouseLocked()).toBe(true)
    expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(false)
    doc.exitPointerLock()
    expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(true)
  })

  it('a picker under the triangle frees the mouse as the page does: no Esc window, so the next Esc is heard', () => {
    claimMouseLock()
    expect(mouseLocked()).toBe(true)
    // What the triangle calls for a picker is the lock's own freeMouse (no Esc freed it).
    freeMouse()
    expect(mouseLocked()).toBe(false)
    expect(escFreedMouse()).toBe(false)
  })

  it('free with a mouse, whatever the reason (Esc, a card after Esc, a mode\'s own reason, no claim at all), the root is marked so the reticle hides; captured, or a finger used last, it is not (2026-12-11)', () => {
    setFingerInput(false)
    const free = (): boolean => doc.documentElement.hasAttribute(FREE_ATTR)
    let busy = false
    const release = claimMouseLock({ busy: () => busy })
    vi.advanceTimersByTime(20)
    expect(mouseLocked()).toBe(true)
    expect(free()).toBe(false)
    // Esc: the browser frees the mouse.
    doc.exitPointerLock()
    expect(free()).toBe(true)
    // A card up after Esc: still free, still marked.
    modal = true
    vi.advanceTimersByTime(20)
    expect(free()).toBe(true)
    modal = false
    // A finger used last (a touch-screen laptop): the reticle shows, as on touch, at once (no frame needed).
    setFingerInput(true)
    expect(free()).toBe(false)
    setFingerInput(false)
    expect(free()).toBe(true)
    // Taken again: unmarked.
    recapture()
    expect(mouseLocked()).toBe(true)
    expect(free()).toBe(false)
    // A mode's own reason frees it (MAIN's placing cards, looking back along the chain): marked, the mouse is free.
    busy = true
    vi.advanceTimersByTime(20)
    expect(mouseLocked()).toBe(false)
    expect(free()).toBe(true)
    busy = false
    vi.advanceTimersByTime(20)
    expect(free()).toBe(true)
    // The claim gone, the mouse still free: still marked (no syncCursor runs now; the mark does not go stale).
    release()
    return beat().then(() => {
      expect(free()).toBe(true)
      // Captured by no claim at all, then freed: the watch alone keeps the mark.
      canvas.requestPointerLock()
      expect(free()).toBe(false)
      doc.exitPointerLock()
      expect(free()).toBe(true)
      setFingerInput(true)
      expect(free()).toBe(false)
    })
  })

  it('the capture and the free hand over between the yellow cursor and the reticle (hooks/cursorHandoff.ts), on every change, in MAIN; reduced motion, none', () => {
    setFingerInput(false)
    crosshair = true
    const w = globalThis as unknown as Record<string, unknown>
    let reduce = false
    w.matchMedia = (q: string) => ({ matches: q.includes('reduced-motion') ? reduce : fine })
    const motion = (): string | null => (doc.documentElement.hasAttribute(MOTION_ATTR) ? 'on' : null)
    claimMouseLock()
    expect(mouseLocked()).toBe(true)
    expect(motion()).toBe('on')
    vi.advanceTimersByTime(400)
    expect(motion()).toBe(null)
    doc.exitPointerLock()
    expect(motion()).toBe('on')
    // Still drawn while it lets go, though the mouse is marked free (styles.css).
    expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(true)
    vi.advanceTimersByTime(400)
    expect(motion()).toBe(null)
    reduce = true
    recapture()
    expect(mouseLocked()).toBe(true)
    expect(motion()).toBe(null)
  })

  it('the tutorial\'s pulse hides with the reticle while free (the yellow cursor the only triangle), unless kept by its switch', () => {
    expect(PULSE_SHOWS_WHEN_FREE).toBe(false)
    setFingerInput(false)
    watchMouseFree()
    expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(true)
  })

  it('PLACE from a bag tile with the mouse captured: the yellow copy leaves from the drawn triangle, and the reticle neither flashes nor fades (review of #1239)', () => {
    setFingerInput(false)
    const w = globalThis as unknown as Record<string, unknown>
    w.matchMedia = (q: string) => ({ matches: q.includes('reduced-motion') ? false : fine })
    crosshair = true
    let bag = false
    let placing = false
    // The free mouse where it stood before the click that captures it.
    watchMouseFree()
    win.fire('pointermove', { pointerType: 'mouse', clientX: 980, clientY: 520 })
    claimMouseLock({ card: () => bag, busy: () => placing })
    expect(mouseLocked()).toBe(true)
    vi.advanceTimersByTime(400)
    // I: the bag opens over the capture; the drawn triangle works it, moved to a tile.
    bag = true
    bagUp = true
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(true)
    win.fire('pointerdown', { pointerType: 'mouse', button: 0, target: canvas })
    win.fire('pointermove', { pointerType: 'mouse', movementX: -200, movementY: 90, target: canvas })
    const tile = virtualCursorAt()
    // The browser says the mouse is free a moment later, not at once.
    const exitAtOnce = doc.exitPointerLock
    doc.exitPointerLock = vi.fn(() => { setTimeout(() => { if (!doc.pointerLockElement) return; doc.pointerLockElement = null; doc.fire('pointerlockchange') }, 30) })
    try {
      // PLACE on the tile: MAIN's placing frees the mouse twice in the one press (store/mainPlace.ts, for the aim and
      // again for what is lined up, store/placeSession.ts), the browser not answering yet; the bag closes and the
      // placing cards are up by the next frame.
      freeMouse()
      bag = false
      bagUp = false
      placing = true
      freeMouse()
      expect(doc.exitPointerLock).toHaveBeenCalledTimes(2)
      vi.advanceTimersByTime(17)
      // The drawn triangle is down and the browser has not answered: the reticle is held hidden, never flashing.
      expect(virtualCursorOn()).toBe(false)
      expect(mouseLocked()).toBe(true)
      expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(true)
      expect(doc.documentElement.hasAttribute(MOTION_ATTR)).toBe(false)
      // The browser answers the first ask, 30 ms after it.
      vi.advanceTimersByTime(13)
      expect(mouseLocked()).toBe(false)
      // The copy leaves from the drawn triangle's tile, the real cursor none meanwhile; nothing of the reticle fades.
      const copy = drawnNodes.find((n) => n.className === 'cursor-ghost')!
      expect(copy.style.display).toBe('block')
      expect(copy.style.transform).toBe(`translate3d(${tile.x - CURSOR_HOTSPOT.x}px, ${tile.y - CURSOR_HOTSPOT.y}px, 0)`)
      expect(doc.documentElement.hasAttribute(HANDOFF_ATTR)).toBe(true)
      expect(doc.documentElement.hasAttribute(MOTION_ATTR)).toBe(false)
      expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(true)
    } finally {
      doc.exitPointerLock = exitAtOnce
    }
  })

  it('a picker under the drawn triangle: the yellow copy leaves from the triangle, never the centre (review of #1239)', () => {
    setFingerInput(false)
    const w = globalThis as unknown as Record<string, unknown>
    w.matchMedia = (q: string) => ({ matches: q.includes('reduced-motion') ? false : fine })
    crosshair = true
    watchMouseFree()
    win.fire('pointermove', { pointerType: 'mouse', clientX: 980, clientY: 520 })
    claimMouseLock()
    vi.advanceTimersByTime(400)
    modal = true
    vi.advanceTimersByTime(20)
    win.fire('pointerdown', { pointerType: 'mouse', button: 0, target: canvas })
    win.fire('pointermove', { pointerType: 'mouse', movementX: 150, movementY: -60, target: canvas })
    const at = virtualCursorAt()
    // A drop-down list there: its press is the triangle's own (hooks/virtualCursor.ts), which frees the mouse.
    const showPicker = vi.fn()
    const select = { tagName: 'SELECT', disabled: false, parentElement: null, showPicker, closest: () => select, setAttribute(): void {}, removeAttribute(): void {} }
    underTriangle = select
    win.fire('pointerdown', { pointerType: 'mouse', button: 0, target: canvas })
    expect(showPicker).toHaveBeenCalledTimes(1)
    expect(mouseLocked()).toBe(false)
    expect(virtualCursorOn()).toBe(false)
    const copy = drawnNodes.find((n) => n.className === 'cursor-ghost')!
    expect(copy.style.transform).toBe(`translate3d(${at.x - CURSOR_HOTSPOT.x}px, ${at.y - CURSOR_HOTSPOT.y}px, 0)`)
    expect(doc.documentElement.hasAttribute(MOTION_ATTR)).toBe(false)
  })

  it('E or a right click PLACE in MAIN, freed from the reticle by the page: the reticle plays its own fade (review of #1239)', () => {
    setFingerInput(false)
    const w = globalThis as unknown as Record<string, unknown>
    w.matchMedia = (q: string) => ({ matches: q.includes('reduced-motion') ? false : fine })
    crosshair = true
    claimMouseLock()
    vi.advanceTimersByTime(400)
    const exitAtOnce = doc.exitPointerLock
    doc.exitPointerLock = vi.fn(() => { setTimeout(() => { if (!doc.pointerLockElement) return; doc.pointerLockElement = null; doc.fire('pointerlockchange') }, 30) })
    try {
      freeMouse()
      // Nothing drawn was taken down: the reticle is not held hidden while the browser answers.
      expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(false)
      vi.advanceTimersByTime(30)
      expect(mouseLocked()).toBe(false)
      // The reticle lets go (its release, the fake root keeps no values) and the mouse is marked free.
      expect(doc.documentElement.hasAttribute(MOTION_ATTR)).toBe(true)
      expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(true)
    } finally {
      doc.exitPointerLock = exitAtOnce
    }
  })

  it('WALK has no reticle: its capture and free stay instant, no handoff at all (review of #1239)', () => {
    setFingerInput(false)
    const w = globalThis as unknown as Record<string, unknown>
    w.matchMedia = (q: string) => ({ matches: q.includes('reduced-motion') ? false : fine })
    crosshair = false
    claimMouseLock({ freeOnClick: true })
    expect(mouseLocked()).toBe(true)
    expect(doc.documentElement.hasAttribute(MOTION_ATTR)).toBe(false)
    doc.exitPointerLock()
    expect(doc.documentElement.hasAttribute(MOTION_ATTR)).toBe(false)
    expect(doc.documentElement.hasAttribute(HANDOFF_ATTR)).toBe(false)
    // MAIN's bag open over a capture: the reticle is hidden, nothing of it settles in.
    crosshair = true
    bagUp = true
    recapture()
    expect(mouseLocked()).toBe(true)
    expect(doc.documentElement.hasAttribute(MOTION_ATTR)).toBe(false)
  })

  it('the watch alone, with no claim (MAIN on a mouse whose capture is not offered): free is marked; touch never is', () => {
    setFingerInput(false)
    watchMouseFree()
    expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(true)
    resetMouseLockForTests()
    doc.documentElement.marks.clear()
    // A phone: no fine pointer, never marked, captured or not.
    fine = false
    watchMouseFree()
    expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(false)
    setFingerInput(true)
    setFingerInput(false)
    expect(doc.documentElement.hasAttribute(FREE_ATTR)).toBe(false)
  })

  it('a mode\'s own reason to free the mouse (WALK\'s tutorial run, workshop, game world) still frees it, and nothing takes it again by itself', () => {
    let busy = false
    claimMouseLock({ busy: () => busy })
    busy = true
    vi.advanceTimersByTime(20)
    expect(mouseLocked()).toBe(false)
    expect(virtualCursorOn()).toBe(false)
    busy = false
    vi.advanceTimersByTime(1000)
    expect(mouseLocked()).toBe(false)
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1)
    // A dialog over everything, the mouse free: a click on the scene does not take it.
    modal = true
    expect(recapture()).toBe(false)
  })

  it('lets go a beat after the last claim goes, and a claim handed over in the same beat keeps the lock', async () => {
    const terrain = claimMouseLock()
    terrain()
    const walk = claimMouseLock()
    await beat()
    expect(mouseLocked()).toBe(true)
    expect(doc.exitPointerLock).not.toHaveBeenCalled()
    walk()
    expect(mouseLocked()).toBe(true)
    await beat()
    expect(mouseLocked()).toBe(false)
    expect(lockWanted()).toBe(false)
    expect(useMouseLock.getState()).toEqual({ wanted: false, locked: false })
    // Every listener is gone with it, but the triangle's on the window, armed once for the page (boot.tsx), and the free
    // mark's watch (watchMouseFree) with the last input's (hooks/useFingerInput.ts) and the handoff's pointer
    // (hooks/cursorHandoff.ts), once for the page too, so the reticle's mark never goes stale.
    expect(doc.count('pointerlockchange')).toBe(1)
    expect(doc.count('pointermove')).toBe(0)
    expect(win.count('pointerdown')).toBe(3)
  })

  it('remembers the Esc that just freed the mouse, briefly', () => {
    claimMouseLock()
    expect(escFreedMouse()).toBe(false)
    doc.exitPointerLock()
    expect(escFreedMouse()).toBe(true)
    expect(escFreedMouse(performance.now() + 1000)).toBe(false)
  })

  it('a mouse the page lets go itself (MAIN\'s placing cards) is no Esc: the Esc right after is heard (review of #1135)', () => {
    claimMouseLock()
    expect(mouseLocked()).toBe(true)
    freeMouse()
    expect(mouseLocked()).toBe(false)
    expect(escFreedMouse()).toBe(false)
    // A real Esc afterwards is still remembered.
    canvas.requestPointerLock()
    doc.exitPointerLock()
    expect(escFreedMouse()).toBe(true)
  })
})

describe('a key closing its card (owner, 2026-12-03: "pressing G to close the Field Survey card should recapture the mouse")', () => {
  it('the mouse kept over the card: the key only closes it, the triangle goes, and the mouse looks again', () => {
    claimMouseLock()
    modal = true
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(true)
    const close = vi.fn(() => { modal = false })
    expect(closeAndRecapture(close)).toBe(false)
    expect(close).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(20)
    expect(virtualCursorOn()).toBe(false)
    expect(mouseLocked()).toBe(true)
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1)
    expect(doc.exitPointerLock).not.toHaveBeenCalled()
  })

  it('takes the mouse back within the key press, once the card is gone', () => {
    claimMouseLock()
    // The card opened, and Esc freed the mouse over it.
    modal = true
    vi.advanceTimersByTime(20)
    doc.exitPointerLock()
    expect(mouseLocked()).toBe(false)
    canvas.requestPointerLock.mockClear()
    const close = vi.fn(() => { modal = false })
    expect(closeAndRecapture(close)).toBe(true)
    expect(close).toHaveBeenCalledTimes(1)
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1)
    expect(mouseLocked()).toBe(true)
  })

  it('a card still on its way out of the page: a moment later', () => {
    claimMouseLock()
    doc.exitPointerLock()
    modal = true
    expect(closeAndRecapture(() => {})).toBe(false)
    expect(mouseLocked()).toBe(false)
    modal = false
    vi.advanceTimersByTime(50)
    expect(mouseLocked()).toBe(true)
  })

  it('something else still open (a menu): it gives up after a few tries and never takes the mouse', () => {
    claimMouseLock()
    doc.exitPointerLock()
    const off = registerEscape('menu', () => {})
    canvas.requestPointerLock.mockClear()
    closeAndRecapture(() => {})
    vi.advanceTimersByTime(5000)
    expect(mouseLocked()).toBe(false)
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    off()
    vi.advanceTimersByTime(5000)
    expect(mouseLocked()).toBe(false)
  })

  it('called off by what the player does meanwhile: another key (Esc), the page hidden, a dialog opening', () => {
    claimMouseLock()
    const busy = registerEscape('menu', () => {})
    for (const stopIt of [() => win.fire('keydown', { code: 'Escape' }), () => doc.fire('visibilitychange'), () => { modals = 1 }]) {
      doc.exitPointerLock()
      modals = 0
      expect(recaptureSoon()).toBe(true)
      stopIt()
      busy()
      vi.advanceTimersByTime(1000)
      expect(mouseLocked()).toBe(false)
    }
    // Nothing done meanwhile: it takes the mouse once the way is clear.
    modals = 0
    expect(recaptureSoon()).toBe(true)
    vi.advanceTimersByTime(100)
    expect(mouseLocked()).toBe(true)
    // Every listener it added is gone (the one left is the page's own: the handoff's visibilitychange,
    // hooks/cursorHandoff.ts; the last input, hooks/useFingerInput.ts, hears no keys).
    expect(win.count('keydown')).toBe(0)
    expect(doc.count('visibilitychange')).toBe(1)
  })

  it('never tried late where the browser refuses a capture outside the press (Firefox)', () => {
    expect(lateCaptureAllowed({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0' })).toBe(false)
    expect(lateCaptureAllowed({ userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', userActivation: { isActive: true } })).toBe(true)
    expect(lateCaptureAllowed({ userAgent: 'Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15' })).toBe(true)
    // The gesture already spent: no late try either.
    expect(lateCaptureAllowed({ userAgent: 'Chrome/131.0', userActivation: { isActive: false } })).toBe(false)
    expect(lateCaptureAllowed(null)).toBe(false)
    const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Firefox/133.0' }, configurable: true })
    try {
      claimMouseLock()
      doc.exitPointerLock()
      modal = true
      canvas.requestPointerLock.mockClear()
      expect(closeAndRecapture(() => {})).toBe(false)
      modal = false
      vi.advanceTimersByTime(1000)
      expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    } finally { if (real) Object.defineProperty(globalThis, 'navigator', real) }
  })

  it('no mode wanting the mouse, the mouse already captured, or touch: it only closes', () => {
    const close = vi.fn()
    expect(closeAndRecapture(close)).toBe(false)
    recaptureSoon()
    vi.advanceTimersByTime(1000)
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    const release = claimMouseLock()
    expect(mouseLocked()).toBe(true)
    canvas.requestPointerLock.mockClear()
    expect(closeAndRecapture(close)).toBe(false)
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    release()
    resetMouseLockForTests()
    doc.pointerLockElement = null
    fine = false
    claimMouseLock()
    expect(closeAndRecapture(close)).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(3)
  })
})

describe("WALK's click (no cross to aim with)", () => {
  it('a click while captured frees the mouse and is swallowed; the next mouse tap on open scene takes it again', () => {
    claimMouseLock({ freeOnClick: true })
    expect(mouseLocked()).toBe(true)
    press()
    expect(mouseLocked()).toBe(false)
    expect(lockSwallowedPress()).toBe(true)
    // That same click's tap means nothing else: it neither folds the controls nor captures again.
    expect(recaptureOnTap()).toBe(true)
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1)
    // The next press, free: the scene's targets have it first; a tap on open scene captures.
    press()
    expect(lockSwallowedPress()).toBe(false)
    expect(recaptureOnTap()).toBe(true)
    expect(mouseLocked()).toBe(true)
  })

  it('a finger never captures, and a right click while captured does not free', () => {
    claimMouseLock({ freeOnClick: true })
    press('mouse', 2)
    expect(mouseLocked()).toBe(true)
    doc.exitPointerLock()
    press('touch')
    expect(recaptureOnTap()).toBe(false)
    expect(mouseLocked()).toBe(false)
  })

  it("TERRAIN's claim is not WALK's: its clicks are its own (mine and place) and a tap does not capture through WALK's path", () => {
    claimMouseLock({})
    press()
    expect(mouseLocked()).toBe(true)
    expect(lockSwallowedPress()).toBe(false)
    doc.exitPointerLock()
    press()
    expect(recaptureOnTap()).toBe(false)
  })
})

/** The hint line on screen, if any. */
function hintOf(m: Mounted): Host | null {
  return m.all().find((h) => String(h.props.className ?? '').split(' ').includes('walklock__hint')) ?? null
}
/** Let React run what it scheduled, on the fake clock (elementRoot's settled waits on real timeouts). */
const settled = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(20) }
async function run<T>(p: Promise<T>): Promise<T> { await vi.advanceTimersByTimeAsync(50); return p }

describe('WalkMouseLock', () => {
  const set = (store: unknown, s: object): void => (store as { setState: (s: object) => void }).setState(s)

  it('claims the mouse while walking, steps aside for TERRAIN, and lets go on leaving WALK', async () => {
    const m = await run(mount(createElement(WalkMouseLock)))
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    set(stores.cs, { walking: true })
    await settled()
    expect(mouseLocked()).toBe(true)
    expect(lockWanted()).toBe(true)
    // TERRAIN on: WALK's claim steps aside (TERRAIN's own takes over in the app); here none is left, so it lets go.
    set(stores.terrain, { active: true })
    await settled()
    expect(lockWanted()).toBe(false)
    expect(mouseLocked()).toBe(false)
    set(stores.terrain, { active: false })
    await settled()
    expect(lockWanted()).toBe(true)
    set(stores.cs, { walking: false })
    await settled()
    expect(lockWanted()).toBe(false)
    expect(mouseLocked()).toBe(false)
    await run(m.unmount())
  })

  it('draws no cross and no dot: only the calm line, which fades', async () => {
    set(stores.cs, { walking: true })
    const m = await run(mount(createElement(WalkMouseLock)))
    await settled()
    const hint = hintOf(m)!
    expect(hint).toBeTruthy()
    expect(textOf(hint)).toContain(LOCKED_HINT)
    expect(hint.props.className).toContain('is-shown')
    expect(m.all().map((h) => String(h.props.className ?? '')).join(' ')).not.toMatch(/crosshair|reticle|dot/i)
    vi.advanceTimersByTime(4000)
    await settled()
    expect(hintOf(m)!.props.className).not.toContain('is-shown')
    // Freed with Esc: how to look again, for a moment.
    doc.exitPointerLock()
    await settled()
    vi.advanceTimersByTime(300)
    await settled()
    expect(textOf(hintOf(m)!)).toContain(FREED_HINT)
    expect(hintOf(m)!.props.className).toContain('is-shown')
    await run(m.unmount())
  })

  it('leaves the mouse free while the tutorial runs', async () => {
    set(stores.tutorial, { active: true })
    set(stores.cs, { walking: true })
    const m = await run(mount(createElement(WalkMouseLock)))
    await settled()
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    expect(recaptureOnTap()).toBe(false)
    await run(m.unmount())
  })
})

describe('both modes share it', () => {
  const src = (p: string): string => readFileSync(resolve(__dirname, p), 'utf8')
  it('TERRAIN and WALK claim through useMouseLock, and nothing else asks for the lock', () => {
    expect(src('../../terrain/TerrainView.tsx')).toMatch(/claimMouseLock\(/)
    expect(src('../../hud/WalkMouseLock.tsx')).toMatch(/useMouseLockClaim\(/)
    expect(src('../../terrain/TerrainView.tsx')).not.toMatch(/requestPointerLock|pointerlockchange/)
    expect(src('../../hud/WalkMouseLock.tsx')).not.toMatch(/requestPointerLock|pointerlockchange/)
  })
  it('the copy is terse, with no em dash', () => {
    for (const s of [LOCKED_HINT, FREED_HINT]) {
      expect(s).not.toMatch(/—/)
      expect(s).not.toMatch(/\bstand(s|ing)?\b/i)
      expect(s.split(' ').length).toBeLessThanOrEqual(5)
    }
  })
})
