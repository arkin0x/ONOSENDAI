/**
 * sailfinVoice.ts - the Sailfin's own voice (shipVoice.ts makes it; owner, 2026-12-22: the first ship's feel, "visceral
 * and responsive and spacey", with a flavour of its own for every ship). A small open boat with a cyan Glowcore: a
 * taut sail and a singing hull. Not the Skiff pitched up:
 *   - the core is a D and the G a fourth over it (the Skiff's is a fifth on A), turning quicker, its ring set wider;
 *   - the engine is two hollow reeds well apart, so it beats, and it wavers a little at idle until the throttle
 *     smooths it; the low note under it is kept, so it still has weight;
 *   - where the Skiff's rails ring thin and metal, the Sailfin whistles: a breath with a pitch and the fifth over
 *     it, rising with speed, over more air, which spills when the speed comes down;
 *   - the side thrusters flap like cloth;
 *   - low on what its Glowcore runs on, the engine dips and sags; empty, it sputters and the whistle goes thin;
 *   - a Glowcore put in by hand is a ratchet, a lock, a hiss of steam and the core waking into the engine's note;
 *   - the afterburner catches with a crack, canvas snapping full, burns bright, and lets go in a long soft fall.
 */

import type { ShipVoiceDef } from './shipVoice'

export const SAILFIN_VOICE: ShipVoiceDef = {
  coreHz: 73.42,
  coreInterval: 4 / 3,
  ring: [6, 10.3],
  swirl: [1.3, 9],
  engineHz: 61,
  engineRise: 2.9,
  railHz: 880,
  railRise: 2.5,
  level: 0.5,
  flavor: {
    engineWave: 'square',
    engineSpread: 1.017,
    engineLevel: 0.7,
    engineOpen: 560,
    wobble: { hz: 5.3, depth: 0.7 },
    railQ: 9,
    railLevel: 0.3,
    whistle: 1.5,
    airLevel: 1.15,
    luff: 0.25,
    sideHz: 2300,
    sideFlutter: { hz: 13, depth: 0.8 },
    burnTone: [900, 2600],
    burnFlutterHz: 31,
    burnLevel: 0.14,
    ignite: 'snap',
    starve: { hz: 7.3 },
    refuel: { by: 'strap', metal: 0.5, steam: 0.83, thin: 0.16, hum: 0.07, side: 0.45 },
  },
}
