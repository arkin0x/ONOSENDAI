/**
 * data.ts - NOCTURNE's model, fetched only when it is wanted (body.ts is its own chunk), as UNDERTOW's is
 * (undertow/data.ts): asked for once the craft is on your bar; until it has come, nothing of it is drawn.
 */

import { bodyLoader } from '../hover/craft'

const loader = bodyLoader(() => import('./body'))

/** Fetch the model (once). */
export const loadNocturne = loader.load
/** The model, or null until it has come. */
export const nocturneModule = loader.module
