/**
 * craft.ts - APSIS as the shared hovercraft parts take it (hover/craft.ts): its kind, its sizes, its model.
 */

import type { HoverCraft } from '../hover/craft'
import { APSIS } from '../shipDef'
import { apsisModule } from './data'
import { APSIS_LOOK } from './look'

export const APSIS_CRAFT: HoverCraft = { kind: () => APSIS, look: APSIS_LOOK, module: apsisModule }
