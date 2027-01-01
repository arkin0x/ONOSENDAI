/**
 * markerIcons.ts - each Region Marker tier's hotbar picture: the designer's render of its model (lib/marker/
 * markerModel.ts), all seven from the one camera, angle and lighting of the Grid's shipped picture
 * (assets/region-marker.png), 192 px on a clear ground.
 */

import gridIcon from '../../assets/region-marker.png'
import chunkIcon from '../../assets/region-marker-chunk.png'
import quarterIcon from '../../assets/region-marker-quarter.png'
import strataIcon from '../../assets/region-marker-strata.png'
import latticeIcon from '../../assets/region-marker-lattice.png'
import nexusIcon from '../../assets/region-marker-nexus.png'
import sectorIcon from '../../assets/region-marker-sector.png'

const ICONS: Readonly<Record<number, string>> = { 5: chunkIcon, 8: quarterIcon, 12: gridIcon, 16: strataIcon, 20: latticeIcon, 24: nexusIcon, 30: sectorIcon }

/** A tier's hotbar picture (the Grid's with no tier, or one not known). */
export function markerIconOf(tier: number = 12): string {
  return ICONS[tier] ?? gridIcon
}
