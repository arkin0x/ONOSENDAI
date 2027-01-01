/**
 * craft.ts - what a hovercraft after UNDERTOW brings of its own to the shared parts (hover/cockpit.ts, hover/outside.ts,
 * hover/item.ts): its body builder, in a chunk of its own, and its sizes and places (its look.ts). The body answers the
 * same `live` as UNDERTOW's (undertow/body.ts UndertowShow), read from the one hover state (undertow/state.ts).
 */

import type { GlowLight } from '../shipGlow'
import type { ShipKind } from '../shipDef'
import type { UndertowBody, UndertowShow } from '../undertow/body'

export type HoverShow = UndertowShow
export type HoverBody = UndertowBody

/** A craft's body module (its body.ts): one builder. */
export interface HoverBodyModule {
  buildBody(opts?: { lite?: boolean; seat?: boolean }): HoverBody
}

/** A craft's sizes and places, at scale 1, craft space: nose -Z, up +Y, the track surface y = 0. */
export interface HoverLook {
  /** The pilot's eye in the craft. */
  eye: readonly [number, number, number]
  /** Drawn at this share of the design's units (its tune's size). */
  scale: number
  /** Nose to tail from the eye; across the widest, and how far behind the eye that is. */
  reach: number
  span: number
  tips: number
  /** The highest edge of its front seen from the seat, from the eye (lib/ships/ground/ride.ts saddleDrop). */
  front: { ahead: number; under: number; most: number }
  /** Where its engines glow, from the eye. */
  engine: readonly [number, number, number]
  /** The violet under the hull, from the eye. */
  glows: readonly GlowLight[]
}

/** A craft as the shared parts take it. */
export interface HoverCraft {
  kind: () => ShipKind
  look: HoverLook
  /** Its body, or null until it has come (its data.ts). */
  module: () => HoverBodyModule | null
}

/** A loader for a body module in a chunk of its own, as UNDERTOW's (undertow/data.ts): the game's fonts first. */
export function bodyLoader(load: () => Promise<HoverBodyModule>): { load: () => Promise<HoverBodyModule>; module: () => HoverBodyModule | null } {
  let mod: HoverBodyModule | null = null
  let loading: Promise<HoverBodyModule> | null = null
  const fonts = async (): Promise<void> => {
    try {
      if (typeof document !== 'undefined' && document.fonts) await Promise.all([document.fonts.load("700 100px 'Monaspace Argon'"), document.fonts.load("400 60px 'Monaspace Krypton'")])
    } catch { /* drawn in the fallback */ }
  }
  return {
    load() {
      if (mod) return Promise.resolve(mod)
      if (!loading) loading = Promise.all([load(), fonts()]).then(([b]) => { mod = b; return b }, (e) => { loading = null; throw e })
      return loading
    },
    module: () => mod,
  }
}
