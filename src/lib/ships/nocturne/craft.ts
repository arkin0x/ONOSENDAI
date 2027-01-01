/**
 * craft.ts - NOCTURNE as the shared hovercraft parts take it (hover/craft.ts): its kind, its sizes, its model.
 */

import type { HoverCraft } from '../hover/craft'
import { NOCTURNE } from '../shipDef'
import { nocturneModule } from './data'
import { NOCTURNE_LOOK } from './look'

export const NOCTURNE_CRAFT: HoverCraft = { kind: () => NOCTURNE, look: NOCTURNE_LOOK, module: nocturneModule }
