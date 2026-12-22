/**
 * steadySpawn.ts - for tests: the same spawn every run, in the middle of its region on every axis.
 *
 * With nothing saved the app makes a new key, and the key is the spawn (spec section 8.3), so each run of a test
 * started somewhere else in cyberspace. A step across a line of the 2^12 grid is a hop of its own, a well does not
 * reach past it and a bag covers up to it, so a test that walks or places things near its spawn failed for about one
 * key in a hundred, and passed when run again.
 *
 * Import it first, after a hoisted localStorage and before anything that loads the store:
 *   import '../../test/steadySpawn'
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { nip19 } from 'nostr-tools'

/** Of the seeds tried from 0, the first whose spawn is in plane 0 and near the middle at 2^12 and 2^16 on each axis. */
const SEED = 'onosendai test spawn 1314'
/** The key: for tests only, and worth nothing to anyone. */
export const STEADY_SECRET: Uint8Array = sha256(new TextEncoder().encode(SEED))
/**
 * A key whose spawn stands 2 gibsons from a line of the 2^12 grid on Z, in the middle of its region on X and Y: a walk
 * toward -Z crosses the line on its third step. For the tests of what happens there (walkDrainSigner.test.ts).
 */
export const EDGE_SECRET: Uint8Array = sha256(new TextEncoder().encode('onosendai test spawn 196'))

try { localStorage.setItem('onosendai:nsec', nip19.nsecEncode(STEADY_SECRET)) } catch { /* no localStorage here */ }
