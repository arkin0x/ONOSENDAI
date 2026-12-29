/**
 * ammoCanSound.ts - the one hook for an Ammo Can opening into the gatling's rounds (lib/ships/ammoCan.ts; store/seatGun.ts
 * calls it): canLoaded().
 *
 * PLACEHOLDER (Brawler slice 3, 2026-12-29): a sound designer makes the real "can loaded" sound. Until then this plays
 * one of the owner-approved Brawler recordings already in the game (public/audio/brawler, CREDITS.md), GATHER's
 * docking clunk, a little slowed and heavier, so it is a real recording and never a synthesised final. To put the real
 * one in: add its file to lib/sfxFiles.ts BRAWLER_MORE_FILES as `canLoaded`, credit it in CREDITS.md, and play it here.
 *
 * Through the same gate as every other sound (lib/sfx.ts sfxAllowed): MUTE ALL, Sound effects off, TV and a hidden page
 * all keep it quiet. A failure is silent.
 */

import { audioContext } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { sfxAllowed } from '../../sfx'
import { smashOut } from '../../blueprint/smashSound'
import { preloadSfxFiles, sfxBuffer, type BrawlerMoreFile } from '../../sfxFiles'

/** The stand-in recording, how fast it is played (under 1: lower and heavier) and how loud. */
export const CAN_LOADED_STAND_IN: { file: BrawlerMoreFile; rate: number; level: number } = { file: 'tractor-catch-2', rate: 0.82, level: 0.9 }

/** An Ammo Can opened and its rounds fed to the gun. Whether a sound began. PLACEHOLDER: see above. */
export function canLoaded(): boolean {
  if (!sfxAllowed()) return false
  try {
    const ac = audioContext()
    if (!ac) return false
    wakeAudio(ac)
    if (ac.state !== 'running') return false
    const buf = sfxBuffer(CAN_LOADED_STAND_IN.file)
    if (!buf) { preloadSfxFiles(Date.now(), 'brawler'); return false }
    const src = ac.createBufferSource(), gain = ac.createGain()
    src.buffer = buf
    src.playbackRate.setValueAtTime(CAN_LOADED_STAND_IN.rate, ac.currentTime)
    gain.gain.setValueAtTime(CAN_LOADED_STAND_IN.level, ac.currentTime)
    src.connect(gain); gain.connect(smashOut(ac))
    src.start()
    return true
  } catch { return false }
}
