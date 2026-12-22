/**
 * ShipsAhead.tsx - makes the ships in your hotbar ready while you are doing nothing (lib/ships/look/ahead.ts), so that
 * the first sit-down does not stand still. Draws nothing, and does nothing for a player with no ship.
 */

import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import type { Camera, Scene } from 'three'
import { makeAhead } from '../../lib/ships/look/ahead'
import { shipByItem } from '../../lib/ships/shipDef'
import { ownsShip } from '../../lib/terrain/terrainDb'
import { useTerrain } from '../../store/useTerrain'
import { heldNow } from '../../store/walkHold'

/** Nothing touched for this long is a moment of doing nothing, ms. */
export const IDLE_MS = 1500
/** And not in the page's first seconds, when the world itself is still coming in, ms. */
const START_MS = 5000
/** How often it is looked at, ms: also the least time between two pieces. */
const LOOK_MS = 200

const HANDS = ['pointerdown', 'pointermove', 'pointerup', 'touchmove', 'keydown', 'keyup', 'wheel'] as const

/** The kinds of ship in the hotbar that are yours, as one string, so that it changes only when they do. */
export const shipsInHotbar = (): string => {
  const inv = useTerrain.getState().inventory
  return inv.hotbar.map((id) => shipByItem(id)?.id).filter((id): id is string => !!id && ownsShip(inv, id)).join(' ')
}

export function ShipsAhead(): null {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene)
  const ships = useTerrain(shipsInHotbar)
  const ahead = useMemo(() => makeAhead(), [gl]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ships) return
    for (const id of ships.split(' ')) ahead.want(id)
    if (!ahead.busy()) return
    let touched = performance.now() + START_MS - IDLE_MS, idle = 0
    const hands = (): void => { touched = Math.max(touched, performance.now()) }
    for (const e of HANDS) window.addEventListener(e, hands, { capture: true, passive: true })
    const atRenderEnd = (work: (s: Scene, c: Camera) => void): void => {
      const before = scene.onAfterRender
      scene.onAfterRender = function (this: Scene, renderer, s, camera, geometry, material, group) {
        scene.onAfterRender = before
        before.call(this, renderer, s, camera, geometry, material, group)
        work(scene, camera)
      }
    }
    const moving = (): boolean => { const h = heldNow(); return h.fwd !== 0 || h.strafe !== 0 || h.vert !== 0 }
    const step = (): void => { idle = 0; if (!document.hidden && !moving()) ahead.step(gl, atRenderEnd) }
    const timer = window.setInterval(() => {
      if (!ahead.busy()) { stop(); return }
      if (idle || document.hidden || performance.now() - touched < IDLE_MS || moving()) return
      idle = window.requestIdleCallback ? window.requestIdleCallback(step, { timeout: 1000 }) : window.setTimeout(step, 0)
    }, LOOK_MS)
    const stop = (): void => {
      window.clearInterval(timer)
      if (idle) { if (window.cancelIdleCallback) window.cancelIdleCallback(idle); else window.clearTimeout(idle) }
      for (const e of HANDS) window.removeEventListener(e, hands, { capture: true })
    }
    return stop
  }, [ships, ahead, gl, scene])
  return null
}
