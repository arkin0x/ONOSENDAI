/**
 * colour.ts - which colour the Cyber Hornet you ride is (palette.ts). A rare block sets it when the bike is made; how it
 * is made is not ruled yet (2026-12-29), so until then every bike is the default yellow, and a preview build (or
 * localhost) may try any rare colour with `?hornet=` and a block's name or id (`?hornet=voidpearl`, `?hornet=193`).
 * Read once a page.
 */

import { previewHost } from '../../blueprint/devGrant'
import { HORNET_YELLOW, hornetBlockNamed, hornetColour, type HornetColour } from './palette'

let chosen: HornetColour | null = null

/** The colour the bike is drawn in. */
export function hornetColourNow(): HornetColour {
  if (chosen) return chosen
  let c = HORNET_YELLOW
  try {
    if (typeof location !== 'undefined' && previewHost()) {
      const asked = new URLSearchParams(location.search).get('hornet')
      if (asked) c = hornetColour(hornetBlockNamed(asked))
    }
  } catch { /* the default */ }
  chosen = c
  return c
}

/** The colour of the Hornet painted with `block` (shipDef.ts ShipKind paint): its own; with none, the yellow one's as above. */
export function hornetColourOf(block: number | null | undefined): HornetColour {
  return block ? hornetColour(block) : hornetColourNow()
}
