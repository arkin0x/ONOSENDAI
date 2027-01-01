/**
 * kind.ts - a hovercraft's kind of ship (shipDef.ts ShipKind) made from UNDERTOW's and the craft's own profile
 * (hover/profile.ts): the same controls, rails and camera as UNDERTOW's, every number its tune sets taken from its tune,
 * its own name, item, eye and colors. APSIS and NOCTURNE (shipDef.ts) are made here.
 */

import type { ShipKind } from '../shipDef'
import type { PadKeyTheme } from '../padKeys'
import type { HoverTune } from './profile'

export interface HoverKindOf {
  id: string
  name: string
  itemId: number
  cardId: string
  about: string
  tune: HoverTune
  /** The pilot's eye over the track, gibsons, as drawn (its look.ts). */
  eye: number
  /** Its seat buttons and touch keys: the main color, the deeper one. */
  colors: { main: string; sub: string }
  padKeys: () => PadKeyTheme
  /** The camera behind it: how far back and up against UNDERTOW's (1 the same). */
  chaseScale?: number
  /** Its printed controls. Left out, UNDERTOW's. */
  keys?: ShipKind['keys']
}

/** A hovercraft's kind, on UNDERTOW's (`base`). */
export function hoverKind(base: ShipKind, o: HoverKindOf): ShipKind {
  const g = base.ground!
  const t = o.tune
  const c = o.chaseScale ?? 1
  return {
    ...base,
    id: o.id,
    name: o.name,
    itemId: o.itemId,
    cardId: o.cardId,
    about: o.about,
    steps: [...t.steps],
    burn: t.top,
    accel: t.stageAccel,
    decel: t.coast.decel,
    seatButtons: { ...(base.seatButtons ?? { bg: 'rgba(5, 6, 8, 0.88)' }), main: o.colors.main, sub: o.colors.sub },
    padKeys: o.padKeys,
    keys: o.keys ?? base.keys,
    ground: {
      ...g,
      accel: { from: t.climb.from, to: t.climb.to, rampS: t.climb.rampS },
      ease: t.coast.ease,
      steer: { ...g.steer, degS: t.steer.degS, halfAt: t.steer.halfAt, floor: t.steer.floor },
      lean: { ...g.lean, maxDeg: t.bank.maxDeg, tau: t.bank.tau },
      camRoll: t.bank.camShare,
      seat: g.seat ? { ...g.seat, back: t.seat.back, down: t.seat.down, roll: t.bank.camShare } : g.seat,
      fansFull: t.top,
      view: { horizon: t.seat.horizon, crown: t.seat.crown },
      chase: g.chase ? { ...g.chase, near: (g.chase.near ?? 1) * c, nearest: (g.chase.nearest ?? 4) * c, rise: g.chase.rise * c } : g.chase,
      eye: o.eye,
      hover: true,
    },
  }
}
