/**
 * useShipsMade.ts - the ship you sit in as it is seen from outside, made while you sit in it: the light one for a gravity
 * well's reflection and the whole one for VIEW (lib/ships/reflected.ts), each when its hull is ready (lib/ships/ready.ts),
 * and their shaders compiled then, not as each is first drawn in the middle of a flight.
 */

import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { WebGLRenderTarget, type Camera, type Object3D, type Scene, type WebGLRenderer } from 'three'
import { isCut } from '../../lib/ships/cut'
import { useShipReady } from '../../lib/ships/ready'
import { outsideShip, reflectedShip } from '../../lib/ships/reflected'
import { wellMirrorSwitch } from '../wellMirror'

/** The whole ship is made this long after its hull is there (ms), so that it is no part of the frame you sit down in. */
const WHOLE_AFTER_MS = 250

let into: WebGLRenderTarget | null = null
/** Compile what `object` is drawn with in `scene`. The world and a reflection are both drawn into a target, never straight to the screen, which three makes other programs for. */
export function warmShaders(gl: WebGLRenderer, object: Object3D, camera: Camera, scene: Scene): void {
  const was = gl.getRenderTarget()
  try {
    gl.setRenderTarget(into ??= new WebGLRenderTarget(1, 1))
    gl.compile(object, camera, scene)
  } catch { /* compiled as it is drawn, then */ } finally { gl.setRenderTarget(was) }
}

/** `id`: the ship you sit in, or null. */
export function useShipsMade(id: string | null): void {
  const get = useThree((s) => s.get)
  const light = useShipReady(id, 'lite'), whole = useShipReady(id, 'outside')
  useEffect(() => {
    if (!id || !light || !wellMirrorSwitch.on) return
    const ship = reflectedShip(id), { gl, camera, scene } = get()
    if (ship) warmShaders(gl, ship, camera, scene)
  }, [id, light, get])
  useEffect(() => {
    // Only of a hull that is cut: where the page has to cut it itself, that waits until you look.
    if (!id || !whole || !isCut(id, 'outside')) return
    const t = setTimeout(() => {
      const ship = outsideShip(id), { gl, camera, scene } = get()
      if (ship) warmShaders(gl, ship, camera, scene)
    }, WHOLE_AFTER_MS)
    return () => clearTimeout(t)
  }, [id, whole, get])
}
