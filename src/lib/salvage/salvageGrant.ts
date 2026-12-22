/**
 * salvageGrant.ts - a Salvage tier to try on preview builds only (lib/blueprint/devGrant.ts previewHost), as the
 * Compiler's and the pod's grants are: each costs a Gibsonite, so nobody could try one on a preview otherwise.
 * `?salvage=1`, `2` or `3` puts that tier on the Compiler and the Swarm Pod for this visit. Nothing is made, fitted,
 * kept or synced by it, and what it brings back counts toward no recipe.
 */

import { previewHost } from '../blueprint/devGrant'
import { isSalvageTier, type SalvageTier } from './salvage'

/** The tier this page's address asks for, or null (always null in production). */
export function salvageGranted(): SalvageTier | null {
  if (!previewHost()) return null
  try {
    const t = Number(new URLSearchParams(location.search).get('salvage'))
    return isSalvageTier(t) ? t : null
  } catch { return null }
}
