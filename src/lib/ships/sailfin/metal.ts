/**
 * metal.ts - the Sailfin's metal: the Skiff's own (skiff/metal.ts), its core's light the Glowcore's cyan and no rail lights.
 */

import { Vector3 } from 'three'
import { skiffGlass, skiffMetal, type Metal, type MetalOptions } from '../skiff/metal'
import { SAILFIN_CORE, SAILFIN_GLOW } from './model'

/** The metal for a solid mesh of the Sailfin. */
export function sailfinMetal(opts: MetalOptions = {}): Metal {
  const m = skiffMetal({ ...opts, core: SAILFIN_GLOW, rails: false })
  m.uniforms.uCoreAt.value = new Vector3(...SAILFIN_CORE)
  return m
}

/** The canopy's glass, from outside: the Skiff's. */
export const sailfinGlass = (opts: MetalOptions = {}): Metal => skiffGlass(opts)
