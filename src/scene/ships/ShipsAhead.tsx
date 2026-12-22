/**
 * ShipsAhead.tsx - makes the ships in your hotbar ready while you are truly still (scene/ships/still.ts), so that the
 * first sit-down does not freeze (lib/ships/look/ahead.ts). Draws nothing, and does nothing for a player with no ship.
 *
 * ONLY where the browser builds shaders in the background (KHR_parallel_shader_compile: Chrome on Android has it). Anywhere
 * else a shader built ahead holds up a frame, up to 1.7 s on a slow machine, and one that lands on somebody just setting
 * off is worse than the wait it saves: there nothing is done ahead, and the first sit-down is as it always was.
 *
 * Still is asked again right before each piece, and right before each shader is handed to the browser, so a touch ends
 * the work at once: at most the one shader already handed over is still being built, and no frame waits for it.
 */

import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import type { Camera, Scene, WebGLRenderer } from 'three'
import { makeAhead } from '../../lib/ships/look/ahead'
import { shipByItem } from '../../lib/ships/shipDef'
import { ownsShip } from '../../lib/terrain/terrainDb'
import { useTerrain } from '../../store/useTerrain'
import { makeStillness } from './still'

/** Not in the page's first seconds, when the world itself is still coming in, ms. */
const START_MS = 5000
/** How often it is looked at, ms: also the least time between two pieces. */
const LOOK_MS = 200

const HANDS = ['pointermove', 'touchmove', 'keydown', 'keyup', 'wheel'] as const

/** The kinds of ship in the hotbar that are yours, as one string, so that it changes only when they do. */
export const shipsInHotbar = (): string => {
  const inv = useTerrain.getState().inventory
  return inv.hotbar.map((id) => shipByItem(id)?.id).filter((id): id is string => !!id && ownsShip(inv, id)).join(' ')
}

export function ShipsAhead(): JSX.Element | null {
  const ships = useTerrain(shipsInHotbar)
  return ships ? <Ahead ships={ships} /> : null
}

/** The browser builds shaders in the background, and says when one is done without being waited for. */
export const buildsInBackground = (gl: Pick<WebGLRenderer, 'extensions'>): boolean => gl.extensions.has('KHR_parallel_shader_compile')

function Ahead({ ships }: { ships: string }): null {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene)
  const ahead = useMemo(() => makeAhead(), [gl]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!buildsInBackground(gl)) return
    for (const id of ships.split(' ')) ahead.want(id)
    if (!ahead.busy()) return
    const you = makeStillness(), from = performance.now() + START_MS
    let idle = 0
    const down = (e: PointerEvent): void => you.down(e.pointerId), up = (e: PointerEvent): void => you.up(e.pointerId)
    const how = { capture: true, passive: true } as const
    for (const e of HANDS) window.addEventListener(e, you.touch, how)
    window.addEventListener('pointerdown', down, how); window.addEventListener('pointerup', up, how); window.addEventListener('pointercancel', up, how)
    const atRenderEnd = (work: (s: Scene, c: Camera) => void): void => {
      const before = scene.onAfterRender
      scene.onAfterRender = function (this: Scene, renderer, s, camera, geometry, material, group) {
        scene.onAfterRender = before
        before.call(this, renderer, s, camera, geometry, material, group)
        work(scene, camera)
      }
    }
    const step = (): void => { idle = 0; if (you.still()) ahead.step(gl, atRenderEnd, you.still) }
    const timer = window.setInterval(() => {
      if (!ahead.busy()) { stop(); return }
      if (!you.still() || idle || performance.now() < from) return
      idle = window.requestIdleCallback ? window.requestIdleCallback(step, { timeout: 1000 }) : window.setTimeout(step, 0)
    }, LOOK_MS)
    const stop = (): void => {
      window.clearInterval(timer)
      if (idle) { if (window.cancelIdleCallback) window.cancelIdleCallback(idle); else window.clearTimeout(idle) }
      for (const e of HANDS) window.removeEventListener(e, you.touch, how)
      window.removeEventListener('pointerdown', down, how); window.removeEventListener('pointerup', up, how); window.removeEventListener('pointercancel', up, how)
    }
    return stop
  }, [ships, ahead, gl, scene])
  return null
}
