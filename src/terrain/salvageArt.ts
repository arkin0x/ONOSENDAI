/**
 * salvageArt.ts - the pictures of Salvage and of the tools that wear it, all drawn by scripts/salvage-icons.mjs from the
 * app's own models: a Salvage of each tier, and the Compiler's and the Swarm Pod's hotbar pictures with a ring for each
 * tier fitted. The pod's own Salvage I is its plain picture.
 */

import compilerHead from '../assets/compiler-head.png'
import compiler1 from '../assets/compiler-head-salvage-1.png'
import compiler2 from '../assets/compiler-head-salvage-2.png'
import compiler3 from '../assets/compiler-head-salvage-3.png'
import pod from '../assets/swarm-pod.png'
import pod2 from '../assets/swarm-pod-salvage-2.png'
import pod3 from '../assets/swarm-pod-salvage-3.png'
import salvage1 from '../assets/salvage-1.png'
import salvage2 from '../assets/salvage-2.png'
import salvage3 from '../assets/salvage-3.png'
import { salvageTierNow } from '../store/useTerrain'
import type { SalvageTier } from '../lib/salvage/salvage'
import type { Inventory } from '../lib/terrain/terrainDb'

const COMPILER = [compilerHead, compiler1, compiler2, compiler3] as const
const POD = [pod, pod, pod2, pod3] as const
const SALVAGE = ['', salvage1, salvage2, salvage3] as const

/** The Compiler's picture as it is fitted now. */
export const compilerArt = (inv: Inventory): string => COMPILER[salvageTierNow('compiler', inv)]
/** The Swarm Pod's. */
export const podArt = (inv: Inventory): string => POD[salvageTierNow('pod', inv)]
/** A Salvage's own. */
export const salvageArt = (tier: SalvageTier): string => SALVAGE[tier]
