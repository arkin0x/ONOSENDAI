/**
 * lmbLaunch.test.ts - the left mouse button held is LAUNCH, as F is (owner, 2026-12-17: "can we make LMB trigger the
 * swarm pod as an alternative activation key besides F? ... As long as there isn't a block near enough to take when
 * you left click, and the swarm pod is your active hotbar slot, holding left mouse button should act like F").
 * terrain/TerrainView.tsx terrainPointer: with the mouse captured and the pod in hand, a left press with no block
 * under the cross in reach starts what F starts (smashRun.ts holdSmash) and its let-go, the pointer let go of or the
 * mouse's capture lost ends it as F's let-go does (cancelSmashHold), the right button held across it too. A block in
 * reach is taken as ever, a prize toy under the cross picked; a press on the HUD, the click that captures the mouse, a
 * click with a modifier and a touch never launch. A launch something else ended (F let go) or started is never ended
 * by the button's later release.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const hand = vi.hoisted(() => ({ pod: true, reach: false, locked: true }))
vi.mock('../../store/useTerrain', async (orig) => ({
  ...(await orig<typeof import('../../store/useTerrain')>()),
  podInHand: () => hand.pod,
  cellInReach: () => hand.reach,
  terrainSession: {},
}))
vi.mock('../../hooks/useMouseLock', async (orig) => ({
  ...(await orig<typeof import('../../hooks/useMouseLock')>()),
  mouseLocked: () => hand.locked,
  lockWanted: () => true,
  recapture: vi.fn(() => true),
}))
// F's press and let-go, as the pod in hand makes them: LAUNCH held (spinning) and let go (idle).
vi.mock('../../lib/blueprint/smashRun', async (orig) => {
  const { useSwarm } = await import('../../store/useSwarm')
  return {
    ...(await orig<typeof import('../../lib/blueprint/smashRun')>()),
    holdSmash: vi.fn(() => { if (useSwarm.getState().phase === 'idle') useSwarm.setState({ phase: 'spinning' }) }),
    cancelSmashHold: vi.fn(() => { useSwarm.setState({ phase: 'idle' }) }),
  }
})

import { useTerrain } from '../../store/useTerrain'
import { recapture, useMouseLock } from '../../hooks/useMouseLock'
import { cancelSmashHold, holdSmash } from '../../lib/blueprint/smashRun'
import { terrainCursor } from '../../scene/TerrainLayer'
import { spots } from '../../scene/toySpots'
import { useSwarm } from '../../store/useSwarm'
import { Vector3 } from 'three'
import { terrainPointer } from '../TerrainView'
import { terrainInput } from '../terrainInput'

/** A stand-in for the scene's canvas: what the handler reads of an event's target. */
class FakeCanvas extends EventTarget {
  tagName = 'CANVAS'
  dataset = { scene: 'main' }
  closest(): null { return null }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } { return { left: 0, top: 0, width: 1440, height: 900 } }
}
/** A HUD button: not the scene. */
class FakeButton extends EventTarget {
  tagName = 'BUTTON'
  dataset = {}
  closest(): null { return null }
}

/** A pointer event on the window (`on`, as the app listens, in capture) whose target is `target`. */
function fire(on: EventTarget, target: EventTarget, type: string, more: Record<string, unknown> = {}): void {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(e, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 720, clientY: 450, movementX: 0, movementY: 0, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...more })
  Object.defineProperty(e, 'target', { value: target })
  on.dispatchEvent(e)
}

const hold = vi.mocked(holdSmash)
const letGo = vi.mocked(cancelSmashHold)

describe('the left mouse button with the swarm pod in hand', () => {
  let win: EventTarget
  let canvas: FakeCanvas
  let stop: () => void
  beforeEach(() => {
    hand.pod = true; hand.reach = false; hand.locked = true
    hold.mockClear(); letGo.mockClear(); vi.mocked(recapture).mockClear()
    terrainInput.action = null
    terrainCursor.hit = { cell: [1, 2, 3] } as typeof terrainCursor.hit
    // The cross looks along +x from the field's origin; no toy anywhere.
    terrainCursor.eye = [-0.5, -0.5, -0.5]
    terrainCursor.look = [1, 0, 0]
    spots.clear()
    useSwarm.setState({ phase: 'idle' })
    // useMouseLock's record of the capture (hooks/useMouseLock.ts keeps it from the browser's pointerlockchange).
    useMouseLock.setState({ wanted: true, locked: true })
    useTerrain.setState({ active: true, sheet: false })
    win = new EventTarget()
    canvas = new FakeCanvas()
    stop = terrainPointer(win)
  })
  afterEach(() => {
    stop()
    spots.clear()
    useSwarm.setState({ phase: 'idle' })
    useTerrain.setState({ active: false })
    useMouseLock.setState({ wanted: false, locked: false })
  })

  it('held with no block in reach, is LAUNCH; let go, it ends, as F', () => {
    fire(win, canvas, 'pointerdown')
    expect(hold).toHaveBeenCalledTimes(1)
    expect(terrainInput.action).toBeNull()
    expect(letGo).not.toHaveBeenCalled()
    fire(win, canvas, 'pointerup')
    expect(letGo).toHaveBeenCalledTimes(1)
    expect(terrainInput.action).toBeNull()
  })

  it('let go off the scene (over the HUD, outside the window) ends it too', () => {
    fire(win, canvas, 'pointerdown')
    fire(win, new FakeButton(), 'pointerup')
    expect(letGo).toHaveBeenCalledTimes(1)
  })

  it('with nothing under the cross at all, is LAUNCH', () => {
    terrainCursor.hit = null
    hand.reach = true
    fire(win, canvas, 'pointerdown')
    expect(hold).toHaveBeenCalledTimes(1)
  })

  it('with a block in reach under the cross, takes it and does not launch', () => {
    hand.reach = true
    fire(win, canvas, 'pointerdown')
    expect(hold).not.toHaveBeenCalled()
    expect(terrainInput.action).toEqual({ kind: 'mine', at: null })
    fire(win, canvas, 'pointerup')
    expect(letGo).not.toHaveBeenCalled()
  })

  it('another slot in hand: a click takes as ever', () => {
    hand.pod = false
    fire(win, canvas, 'pointerdown')
    expect(hold).not.toHaveBeenCalled()
    expect(terrainInput.action).toEqual({ kind: 'mine', at: null })
  })

  it('a click on the HUD does not launch', () => {
    fire(win, new FakeButton(), 'pointerdown')
    expect(hold).not.toHaveBeenCalled()
    expect(terrainInput.action).toBeNull()
  })

  it('the click that captures the mouse does not launch', () => {
    hand.locked = false
    fire(win, canvas, 'pointerdown')
    expect(recapture).toHaveBeenCalledTimes(1)
    expect(hold).not.toHaveBeenCalled()
    // Its release comes with the mouse captured: still nothing.
    hand.locked = true
    fire(win, canvas, 'pointerup')
    expect(hold).not.toHaveBeenCalled()
    expect(letGo).not.toHaveBeenCalled()
  })

  it('a click with a modifier does not launch', () => {
    for (const k of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
      terrainInput.action = null
      fire(win, canvas, 'pointerdown', { [k]: true })
      fire(win, canvas, 'pointerup', { [k]: true })
    }
    expect(hold).not.toHaveBeenCalled()
  })

  it('the right button still places', () => {
    fire(win, canvas, 'pointerdown', { button: 2 })
    expect(hold).not.toHaveBeenCalled()
    expect(terrainInput.action).toEqual({ kind: 'place', at: null })
  })

  it('the mouse let go of (Esc) mid-hold ends it, as F let go', () => {
    fire(win, canvas, 'pointerdown')
    hand.locked = false
    useMouseLock.setState({ locked: false })
    expect(letGo).toHaveBeenCalledTimes(1)
    // The button's own release later does nothing more.
    fire(win, canvas, 'pointerup')
    expect(letGo).toHaveBeenCalledTimes(1)
  })

  it('a cancelled pointer ends it', () => {
    fire(win, canvas, 'pointerdown')
    fire(win, canvas, 'pointercancel')
    expect(letGo).toHaveBeenCalledTimes(1)
  })

  it('leaving TERRAIN mid-hold ends it', () => {
    fire(win, canvas, 'pointerdown')
    stop()
    expect(letGo).toHaveBeenCalledTimes(1)
    stop = () => {}
  })

  it('the right button held across it: the left let go (a move without it), LAUNCH ends; the right let go, nothing more', () => {
    fire(win, canvas, 'pointerdown', { buttons: 1 })
    expect(hold).toHaveBeenCalledTimes(1)
    // The right pressed too: a move (both down); then the left let go: a move with only the right.
    fire(win, canvas, 'pointermove', { buttons: 3 })
    expect(letGo).not.toHaveBeenCalled()
    fire(win, canvas, 'pointermove', { buttons: 2 })
    expect(letGo).toHaveBeenCalledTimes(1)
    fire(win, canvas, 'pointerup', { button: 2, buttons: 0 })
    expect(letGo).toHaveBeenCalledTimes(1)
  })

  it('the right button held across it: no move for the left let go, the right one\'s release ends it', () => {
    fire(win, canvas, 'pointerdown', { buttons: 1 })
    fire(win, canvas, 'pointermove', { buttons: 3 })
    fire(win, canvas, 'pointerup', { button: 2, buttons: 0 })
    expect(letGo).toHaveBeenCalledTimes(1)
    expect(useSwarm.getState().phase).toBe('idle')
  })

  it('looking round while held (moves with the left down) does not end it', () => {
    fire(win, canvas, 'pointerdown', { buttons: 1 })
    for (let i = 0; i < 5; i++) fire(win, canvas, 'pointermove', { buttons: 1, movementX: 4 })
    expect(letGo).not.toHaveBeenCalled()
  })

  it('ended by something else (F let go), its later release ends nothing F started since', () => {
    fire(win, canvas, 'pointerdown')
    // F pressed and let go: LAUNCH ends (smashRun.ts cancelSmashHold from F's keyup).
    useSwarm.setState({ phase: 'idle' })
    // F pressed again: a hold of F's own.
    useSwarm.setState({ phase: 'spinning' })
    fire(win, canvas, 'pointerup')
    expect(letGo).not.toHaveBeenCalled()
    expect(useSwarm.getState().phase).toBe('spinning')
  })

  it('pressed while F already holds LAUNCH, its release leaves F\'s hold alone', () => {
    useSwarm.setState({ phase: 'spinning' })
    fire(win, canvas, 'pointerdown')
    fire(win, canvas, 'pointerup')
    expect(letGo).not.toHaveBeenCalled()
    expect(useSwarm.getState().phase).toBe('spinning')
  })

  it('a prize toy under the cross: the click picks it, never launches', () => {
    // A toy 3 cells along the look (scene/toySpots.ts, as PrizeToys writes it): crossToy, the press's own pick, finds it.
    terrainCursor.hit = { cell: [9, 0, 0], distance: 9 } as unknown as typeof terrainCursor.hit
    spots.set('toy', new Vector3(3, 0, 0))
    fire(win, canvas, 'pointerdown')
    expect(hold).not.toHaveBeenCalled()
    expect(terrainInput.action).toEqual({ kind: 'mine', at: null })
    // A toy off to the side of the look: LAUNCH.
    spots.set('toy', new Vector3(3, 2, 0))
    terrainInput.action = null
    fire(win, canvas, 'pointerdown')
    expect(hold).toHaveBeenCalledTimes(1)
  })

  it('touch is as it was: a tap takes, never launches', () => {
    hand.locked = false
    fire(win, canvas, 'pointerdown', { pointerType: 'touch' })
    fire(win, canvas, 'pointerup', { pointerType: 'touch' })
    expect(hold).not.toHaveBeenCalled()
    expect(terrainInput.action?.kind).toBe('mine')
  })
})
