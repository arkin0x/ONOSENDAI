/**
 * ammoCanSound.ts - the one hook for an Ammo Can opening into the gatling's rounds (lib/ships/ammoCan.ts; store/seatGun.ts
 * calls it): canLoaded().
 *
 * It plays the owner's pick (2026-12-29, "A"): the latch, the belt feeding, the handle's clunk and a ready ping
 * (public/audio/brawler/ammo-loaded.mp3, CREDITS.md). Once per can, never two over each other, never pitched.
 *
 * Through the same gate as every other sound (lib/sfx.ts sfxAllowed): MUTE ALL, Sound effects off, TV and a hidden page
 * all keep it quiet. A failure is silent.
 */

import { audioContext } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { sfxAllowed } from '../../sfx'
import { smashOut } from '../../blueprint/smashSound'
import { BRAWLER_MORE_FILES, preloadSfxFiles, sfxBuffer } from '../../sfxFiles'
import { GUN_LEVEL } from './gatlingSound'

/** How loud a can loading is: 3 dB under the fire loop (the sound designer's notes, 2026-12-29). */
export const CAN_LOADED_LEVEL = GUN_LEVEL * Math.pow(10, -3 / 20)

/** When the load now playing ends, on its context's clock. */
let playing: { ac: AudioContext; until: number } | null = null

/**
 * An Ammo Can opened and its rounds fed to the gun. Whether a sound began: not while the last one still plays. `delay`
 * (s) and `level`: into a reload's break with FIRE held (lib/ships/sound/gatlingSound.ts gunReload: RELOAD_LOAD_AT_S, at
 * the fire loop's own level, as the designer's notes ask, since there it is the thing to be heard).
 */
export function canLoaded(opts: { delay?: number; level?: number } = {}): boolean {
  if (!sfxAllowed()) return false
  try {
    const ac = audioContext()
    if (!ac) return false
    wakeAudio(ac)
    if (ac.state !== 'running') return false
    if (playing && playing.ac === ac && ac.currentTime < playing.until) return false
    const buf = sfxBuffer(BRAWLER_MORE_FILES.canLoaded[0])
    if (!buf) { preloadSfxFiles(Date.now(), 'brawler'); return false }
    const src = ac.createBufferSource(), gain = ac.createGain()
    src.buffer = buf
    const at = ac.currentTime + Math.max(0, opts.delay ?? 0)
    gain.gain.setValueAtTime(opts.level ?? CAN_LOADED_LEVEL, ac.currentTime)
    src.connect(gain); gain.connect(smashOut(ac))
    src.start(at)
    playing = { ac, until: at + buf.duration }
    return true
  } catch { return false }
}
