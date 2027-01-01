/**
 * ItemFace.tsx - the picture a block, a tool or a ship has in its hotbar slot. The hotbar (Hotbar.tsx, SlotStrip.tsx
 * SlotFace) and the icon a blueprint carries of what it makes (PrizeIcon.tsx) both draw from here: one icon, never a
 * copy.
 */

import quarryIcon from '../assets/quarry-charge.png'
import quarryPlusIcon from '../assets/quarry-charge-plus.png'
import auroraIcon from '../assets/aurora.png'
import { markerIconOf } from '../lib/marker/markerIcons'
import { markerSlotSize } from '../lib/marker/markerItems'
import { useCyberspace } from '../store/useCyberspace'
import voidsirenIcon from '../assets/voidsiren.png'
import hammerIcon from '../assets/default-hammer-head.png'
import { compilerArt, podArt } from './salvageArt'
import { QUARRY_PLUS_ID, isAurora, isMarker, isCompiler, isHammer, isPod, isQuarry, isShip, type Inventory } from '../lib/terrain/terrainDb'
import { ShipFace } from './ShipFace'
import { isVoidsiren } from '../lib/voidsiren/item'
import { flareBlockOfSlot, isFlareSlot } from '../lib/flare/flareItem'
import { FlareFace } from '../hud/flare/FlareFace'
import { Swatch } from './Swatch'

/** The face of hotbar entry `id` (never 0): a block's swatch, a tool's or a ship's picture. */
export function ItemFace({ id, inv, size, markerTier }: { id: number; inv: Inventory; size?: number; /** The Region Marker's size to show, not the hotbar's (its blueprint's sizes). */ markerTier?: number }): JSX.Element {
  // The Compiler's head close up, filling the slot inside its line, the handle running down and to the left out of the
  // frame (owner, 2026-12-06): a picture drawn once from its model, as the charges' is (styles.css .terrain-slot__compiler).
  if (isCompiler(id)) return <img className="terrain-slot__compiler" src={compilerArt(inv)} alt="" aria-hidden draggable={false} />
  // The Hammer's head, framed as the Compiler's is: a picture drawn once from its model (assets/default-hammer-head.png).
  if (isHammer(id)) return <img className="terrain-slot__compiler" src={hammerIcon} alt="" aria-hidden draggable={false} />
  if (isQuarry(id)) return <img className="terrain-slot__charge" src={id === QUARRY_PLUS_ID ? quarryPlusIcon : quarryIcon} alt="" aria-hidden draggable={false} />
  // The Hex Hive launcher, drawn once from the pod's model (assets/swarm-pod.png, by scripts/swarm-pod-icon.mjs), as the charges' picture is.
  if (isPod(id)) return <img className="terrain-slot__pod-art" src={podArt(inv)} alt="" aria-hidden draggable={false} />
  if (isShip(id)) return <ShipFace id={id} />
  if (isFlareSlot(id)) return <FlareFace block={flareBlockOfSlot(id)} size={size ?? 34} />
  // The Aurora: the Sky Projector, drawn once from its model (assets/aurora.png, by scripts/aurora-icon.mjs), as the pod's picture is.
  if (isAurora(id)) return <img className="terrain-slot__aurora-art" src={auroraIcon} alt="" aria-hidden draggable={false} />
  // The Region Marker: its designer's render, of the biggest size free (lib/marker/markerIcons.ts, lib/marker/markerItems.ts),
  // or of the size asked for (a size of its blueprint).
  if (isMarker(id)) return <img className="terrain-slot__aurora-art" src={markerIconOf(markerTier ?? markerSlotSize(inv, useCyberspace.getState().identity.pubkey))} alt="" aria-hidden draggable={false} />
  // The Voidsiren, drawn once from its model (assets/voidsiren.png, by scripts/voidsiren-icon.mjs).
  if (isVoidsiren(id)) return <img className="terrain-slot__aurora-art" src={voidsirenIcon} alt="" aria-hidden draggable={false} />
  return <Swatch id={id} />
}

/** The classes a slot wears for what it holds: its own line for a tool, a ship and a flare. */
export function slotKind(id: number): string[] {
  const cls: string[] = []
  if (isCompiler(id)) cls.push('terrain-slot--compiler')
  if (isHammer(id)) cls.push('terrain-slot--hammer')
  if (isQuarry(id) || isPod(id) || isAurora(id) || isMarker(id)) cls.push('terrain-slot--quarry')
  if (isAurora(id) || isMarker(id)) cls.push('terrain-slot--aurora')
  if (isFlareSlot(id)) cls.push('terrain-slot--flare')
  if (isShip(id)) cls.push('terrain-slot--ship')
  return cls
}
