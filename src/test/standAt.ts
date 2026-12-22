/**
 * standAt.ts: where a test's player stands, for tests that TAKE and OPEN what
 * someone else hid: both answer only in the h12 of the thing (store/onSite.ts).
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import type { TakenFrom } from '../store/onSite'
import { useCyberspace } from '../store/useCyberspace'

/** Your chain's head stands at `at`. */
export function standAt(at: Position, plane: Plane = 0): void {
  useCyberspace.setState({ position: at, headPlane: plane })
}

/** Out of a chest of your own, which answers from anywhere, whatever identity a test has put on. */
export function fromYours(): TakenFrom {
  const { position, headPlane, identity } = useCyberspace.getState()
  return { id: 'c'.repeat(64), place: { at: position, plane: headPlane, author: identity.pubkey } }
}
