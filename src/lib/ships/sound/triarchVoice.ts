/**
 * triarchVoice.ts - TRIARCH's engine. TEMPORARY (2027-01-02): its own numbers on the one voice graph every ship shares
 * (sound/shipVoice.ts), made from oscillators and noise only, until its real engine is built from recordings (the
 * owner's standing rule, 2026-12-29: never synth-only finals; onosendai/ships/SOUND.md). Nothing like another ship's:
 * a large, smooth, expensive machine. A deep even core a clean fifth wide, two sine reeds almost in tune (a slow,
 * wide beat, never a growl or a lope), a sub under it all, a high thin rail note that climbs a long way as the speed
 * comes (the turbine), little air, and a low wide overboost that catches with a boom.
 */

import type { ShipVoiceDef } from './shipVoice'

export const TRIARCH_VOICE: ShipVoiceDef = {
  coreHz: 36.7,
  coreInterval: 1.5,
  ring: [3, 6.02],
  swirl: [0.25, 1.6],
  engineHz: 55,
  engineRise: 2.6,
  railHz: 520,
  railRise: 3.2,
  level: 0.5,
  flavor: {
    engineWave: 'sine',
    engineSpread: 1.004,
    engineLevel: 1.1,
    engineOpen: 420,
    sub: { hz: 27.5, level: 0.16 },
    railQ: 26,
    railLevel: 0.3,
    whistle: 1.5,
    airLevel: 0.35,
    luff: 0,
    sideHz: 1100,
    burnTone: [120, 1400],
    burnFlutterHz: 6,
    burnLevel: 0.24,
    ignite: 'boom',
  },
}
