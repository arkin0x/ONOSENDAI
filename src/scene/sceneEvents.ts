/**
 * sceneEvents.ts - the scene canvas's pointer events: R3F's own, cast from
 * the screen's centre while the mouse is captured, and no clicks from a
 * two-finger touch.
 */

import { createPointerEvents, type EventManager } from '@react-three/fiber'
import { sceneTouch } from '../lib/viewCamera'
import { viewTap } from '../lib/viewTap'
import { spritePressTook } from './sprites/spritePress'

/**
 * A scene click from a touch that had two fingers on it (lib/viewCamera.ts
 * sceneTouch) is dropped: those fingers were a pan or a pinch, and the one
 * that lifts first must not also open a shard or pick a block under it
 * (arkinox, 2026-12-03: a second finger landing a beat late is a pan, with
 * no side effects). So is the click after a finger that aimed VIEW's tap
 * (lib/viewTap.ts viewTap.aimed): its lift placed the cursor already; and the
 * click of a mouse's press that was on a sprite (sprites/spritePress.ts).
 */
export function guardClick(handler: EventListener): EventListener {
  return (event) => { if (!sceneTouch.multi && !viewTap.aimed && !spritePressTook()) handler(event) }
}

/**
 * R3F's pointer, but at the screen's centre while the mouse is captured
 * (TERRAIN's and WALK's look, hooks/useMouseLock.ts): a captured
 * mouse's events keep the place the pointer stood when it was captured, so
 * a click meant for the cross opened whatever shard stood under that old
 * place instead. At the centre a click is cast along the same ray as the
 * cross TERRAIN mines on (TerrainLayer.tsx Marks).
 */
export function sceneEvents(store: Parameters<typeof createPointerEvents>[0]): EventManager<HTMLElement> {
  const events = createPointerEvents(store)
  const compute = events.compute
  const handlers = events.handlers ? { ...events.handlers, onClick: guardClick(events.handlers.onClick), onDoubleClick: guardClick(events.handlers.onDoubleClick) } : events.handlers
  return {
    ...events,
    handlers,
    compute(event, state, previous) {
      if (typeof document !== 'undefined' && document.pointerLockElement === state.gl.domElement) {
        state.pointer.set(0, 0)
        state.raycaster.setFromCamera(state.pointer, state.camera)
        return
      }
      compute?.(event, state, previous)
    },
  }
}
