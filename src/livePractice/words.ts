/** words.ts - what the practice page calls each thing its people do. */
import type { Doing } from './course'

export const DOING_WORDS: Readonly<Record<Doing, string>> = {
  standing: 'STANDING',
  walking: 'WALKING',
  'changing tools': 'CHANGING TOOLS',
  running: 'RUNNING',
  'in the air': 'JUMPING',
  'getting in': 'GETTING IN',
  flying: 'FLYING',
  afterburner: 'AFTERBURNER',
  'getting out': 'GETTING OUT',
  'connection paused': 'SIGNAL LOST',
  respawn: 'RESPAWNED',
}
