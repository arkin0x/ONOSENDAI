/**
 * firstShipVoice.ts - the first ship's own voice (shipVoice.ts makes it). Its signature is its Singularity core: a
 * low A and the E a fifth over it, swirling from ear to ear like the ring on the block's face, under a glassy ring of
 * two bands that never quite agree (8 and 12.7 times the note). The Magmaflow engine sits an octave under the core;
 * the Rustband rails sing from the A above middle C upward once the ship moves.
 */

import type { ShipVoiceDef } from './shipVoice'

export const FIRST_SHIP_VOICE: ShipVoiceDef = {
  coreHz: 55,
  coreInterval: 1.5,
  ring: [8, 12.7],
  swirl: [0.7, 6.5],
  engineHz: 36,
  engineRise: 2.6,
  railHz: 440,
  railRise: 3,
  level: 0.5,
}
