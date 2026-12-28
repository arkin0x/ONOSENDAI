/**
 * brawlerVoice.ts - the Brawler's own engine (owner, 2026-12-28: "mean, grumbly, and awesome"), on the one voice graph
 * every ship shares (sound/shipVoice.ts), by its own numbers. A low, driven saw engine clipped hard (growl) and chopped
 * in an uneven lope that limps at idle and closes into a roar as the throttle opens; a sub under it all; a dark core a
 * minor third over its root; a plate's dull ring for rails; a low, heavy afterburner that catches with a boom. Made from
 * oscillators and noise only; no recording.
 */

import type { ShipVoiceDef } from './shipVoice'

export const BRAWLER_VOICE: ShipVoiceDef = {
  coreHz: 41.2,
  coreInterval: 1.189,
  ring: [4.5, 7.9],
  swirl: [0.6, 4],
  engineHz: 34,
  engineRise: 2.1,
  railHz: 310,
  railRise: 1.6,
  level: 0.55,
  flavor: {
    engineWave: 'sawtooth',
    engineSpread: 1.011,
    engineLevel: 1.25,
    engineOpen: 180,
    wobble: { hz: 3.1, depth: 0.9 },
    growl: 0.7,
    lope: { idle: 9, full: 26, depth: 0.8 },
    sub: { hz: 34, level: 0.12 },
    railQ: 14,
    railLevel: 0.35,
    airLevel: 0.6,
    luff: 0.05,
    sideHz: 700,
    burnTone: [180, 900],
    burnFlutterHz: 17,
    burnLevel: 0.2,
    ignite: 'boom',
  },
}
