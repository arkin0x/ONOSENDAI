/**
 * terrainTap.test.ts - a tap on the scene in TERRAIN mines, and never folds
 * the controls (owner, 2026-11-24: "tapping still toggle-collapses the
 * controls panel. disable that in terrain mode"); in WALK a tap still folds
 * and unfolds them, as it always has.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { airPlacing, forgetAirSwitch, setAirPlacing } from '../../store/airSwitch'
import { useAirPlace } from '../../store/useAirPlace'
import { useTerrain } from '../../store/useTerrain'
import { tapScene, usePad } from '../../store/usePad'
import { terrainPointer } from '../TerrainView'
import { terrainInput } from '../terrainInput'
import { useCyberspace } from '../../store/useCyberspace'
import { useFollowView } from '../../store/followView'
import { voidsirenPlaying, voidsirenReady } from '../../store/useVoidsiren'
import { VOIDSIREN_ID } from '../../lib/voidsiren/item'

/** A stand-in for the scene's canvas: what the handler reads of an event's target. */
class FakeCanvas extends EventTarget {
  tagName = 'CANVAS'
  dataset = { scene: 'main' }
  closest(): null { return null }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } { return { left: 0, top: 0, width: 400, height: 800 } }
}

function press(on: EventTarget, type: string, x: number, y: number): void {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(e, { pointerId: 1, pointerType: 'touch', button: 0, clientX: x, clientY: y, movementX: 0, movementY: 0 })
  on.dispatchEvent(e)
}

/** A tap as the app hears it: the pointer down and up on the canvas, then the scene tap (App's useCanvasTap). */
function tap(canvas: EventTarget): void {
  press(canvas, 'pointerdown', 200, 400)
  press(canvas, 'pointerup', 200, 400)
  tapScene()
}

beforeEach(() => {
  terrainInput.action = null
  usePad.setState({ open: true })
})

describe('a tap on the scene', () => {
  it('in TERRAIN mines at the point, and the controls stay out', () => {
    useTerrain.setState({ active: true, sheet: false })
    const canvas = new FakeCanvas()
    const stop = terrainPointer(canvas)
    try {
      tap(canvas)
      expect(terrainInput.action?.kind).toBe('mine')
      expect(terrainInput.action?.at?.x).toBeCloseTo(0)
      expect(terrainInput.action?.at?.y).toBeCloseTo(0)
      expect(usePad.getState().open).toBe(true)
      tap(canvas)
      expect(usePad.getState().open).toBe(true)
    } finally {
      stop()
      useTerrain.setState({ active: false })
    }
  })

  it('on the camera\'s way back into your eye from VIEW mines nothing, and once it is home it does (review of #1396)', () => {
    useTerrain.setState({ active: true })
    const canvas = new FakeCanvas()
    const stop = terrainPointer(canvas)
    try {
      terrainInput.action = null
      useFollowView.setState({ away: true })
      tap(canvas)
      expect(terrainInput.action).toBeNull()
      // Down while it is still coming, up when it is home: a press made on the picture from behind is not a mine.
      press(canvas, 'pointerdown', 100, 100)
      useFollowView.setState({ away: false })
      press(canvas, 'pointerup', 100, 100)
      expect(terrainInput.action).toBeNull()
      tap(canvas)
      expect(terrainInput.action).toMatchObject({ kind: 'mine' })
    } finally { terrainInput.action = null; useFollowView.setState({ away: false }); useTerrain.setState({ active: false }); stop() }
  })

  it('with the placing cards up over MAIN does nothing (review of #1135: it mined, and in LIVE a mine publishes)', () => {
    useTerrain.setState({ active: true, sheet: false })
    useCyberspace.setState({ placeAim: { x: 1n, y: 2n, z: 3n } })
    const canvas = new FakeCanvas()
    const stop = terrainPointer(canvas)
    try {
      tap(canvas)
      expect(terrainInput.action).toBeNull()
      // Nor does it open a shard under it (scene/TerrainLayer.tsx tapSwallowed).
      expect(terrainInput.swallowTap).toBe(true)
      expect(usePad.getState().open).toBe(true)
      // The cards gone, a tap mines again.
      useCyberspace.setState({ placeAim: null })
      tap(canvas)
      expect(terrainInput.action?.kind).toBe('mine')
    } finally {
      stop()
      useCyberspace.setState({ placeAim: null })
      useTerrain.setState({ active: false })
    }
  })

  it('a right click with the mouse free places under it; with the Voidsiren in hand it raises that instead, and places nothing', () => {
    const before = useTerrain.getState().inventory, canvas = new FakeCanvas(), stop = terrainPointer(canvas)
    const right = (): void => { const e = new Event('pointerdown', { bubbles: true, cancelable: true }); Object.assign(e, { pointerId: 1, pointerType: 'mouse', button: 2, clientX: 300, clientY: 400, movementX: 0, movementY: 0 }); canvas.dispatchEvent(e) }
    try {
      useTerrain.setState({ active: true, sheet: false })
      right()
      expect(terrainInput.action).toMatchObject({ kind: 'place' })
      expect(terrainInput.action?.at?.x).toBeCloseTo(0.5)
      terrainInput.action = null
      useTerrain.setState({ inventory: { ...before, hotbar: before.hotbar.map((id, i) => (i === before.slot ? VOIDSIREN_ID : id)) } })
      voidsirenReady(true)
      right()
      expect(terrainInput.action).toBeNull()
      expect(voidsirenPlaying()).toBe(true)
    } finally { voidsirenReady(false); useTerrain.setState({ active: false, inventory: before }); stop() }
  })

  it('in WALK still folds the controls, and the next tap brings them back', () => {
    useTerrain.setState({ active: false })
    tapScene()
    expect(usePad.getState().open).toBe(false)
    tapScene()
    expect(usePad.getState().open).toBe(true)
  })
})

/** Another canvas on the page: a blueprint's drawing in a menu or the examine sheet. */
class SchematicCanvas extends EventTarget {
  tagName = 'CANVAS'
  dataset = {}
  closest(): null { return null }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } { return { left: 0, top: 0, width: 120, height: 120 } }
}

describe('a tap on a schematic in a menu (owner, 2026-11-28: "a block is missing ... when I\'m going to menus")', () => {
  it('never mines the block behind it in TERRAIN; the scene still does', () => {
    useTerrain.setState({ active: true, sheet: false })
    const schematic = new SchematicCanvas()
    const stopA = terrainPointer(schematic)
    try {
      tap(schematic)
      expect(terrainInput.action).toBeNull()
    } finally { stopA() }
    const canvas = new FakeCanvas()
    const stopB = terrainPointer(canvas)
    try {
      tap(canvas)
      expect(terrainInput.action?.kind).toBe('mine')
    } finally {
      stopB()
      useTerrain.setState({ active: false })
    }
  })
})

describe('a wheel click on the scene (air placement)', () => {
  const click = (on: EventTarget, type: string, button: number, pointerType = 'mouse'): Event => {
    const e = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(e, { pointerId: 1, pointerType, button, clientX: 200, clientY: 400, movementX: 0, movementY: 0 })
    on.dispatchEvent(e)
    return e
  }
  beforeEach(() => { setAirPlacing(true); useAirPlace.setState({ ghost: 'off' }); useTerrain.setState({ sheet: false, message: null } as never) })
  afterEach(() => { setAirPlacing(true); forgetAirSwitch(); useTerrain.setState({ active: false }) })

  it('in TERRAIN flips air placing, never autoscrolls, and mines nothing', () => {
    useTerrain.setState({ active: true })
    const canvas = new FakeCanvas()
    const stop = terrainPointer(canvas)
    try {
      expect(click(canvas, 'mousedown', 1).defaultPrevented).toBe(true)
      click(canvas, 'pointerdown', 1)
      expect(airPlacing()).toBe(false)
      click(canvas, 'pointerdown', 1)
      expect(airPlacing()).toBe(true)
      expect(terrainInput.action).toBeNull()
    } finally { stop() }
  })

  it('does nothing for touch, the other buttons, or a scroll', () => {
    useTerrain.setState({ active: true })
    const canvas = new FakeCanvas()
    const stop = terrainPointer(canvas)
    try {
      click(canvas, 'pointerdown', 1, 'touch')
      click(canvas, 'pointerdown', 2)
      canvas.dispatchEvent(new Event('wheel', { bubbles: true, cancelable: true }))
      expect(airPlacing()).toBe(true)
    } finally { stop() }
  })
})
