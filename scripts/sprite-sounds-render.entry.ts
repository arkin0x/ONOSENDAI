/**
 * sprite-sounds-render.entry.ts - the page scripts/sprite-sounds-render.mjs opens: each sprite kind's sound
 * (src/lib/sprites/spriteVoices.ts) played into an offline audio context as the game plays it touching the sprite
 * (hearGain 1, its SOUND_LEVEL), handed back as 16-bit stereo WAV bytes, base64, with its level in the game. `walk`
 * renders one going past you instead: a sprite of body radius `rho` at `speed` gibsons a second, `closest` gibsons
 * from your avatar at the middle of the render, heard over its hearing radius (lib/sprites/spriteSound.ts hearRadius).
 * `salt` makes it another sprite of the kind (its pitch and notes a little apart).
 */
import { KINDS } from '../src/lib/sprites/kinds'
import { HEAR_GIBSONS, SOUND_OF, hearGain, hearRadius } from '../src/lib/sprites/spriteSound'
import { SOUND_LEVEL, SOUND_VOICES, varyOf } from '../src/lib/sprites/spriteVoices'

const RATE = 48000

/** `gain`: the files are made louder than the game plays them (it is quiet on purpose), all by the same amount. `unit`: at level 1, to measure. */
/** `still`: the sprite holds still and you walk past it at `speed` (its radius is its size alone). */
interface Walk { rho: number; speed: number; closest: number; still?: boolean }

async function render(kindId: string, seconds: number, gain: number, unit: boolean, walk: Walk | null, salt = ''): Promise<string> {
  const sound = SOUND_OF[kindId]
  const ac = new OfflineAudioContext(2, Math.ceil(RATE * seconds), RATE)
  const level = ac.createGain()
  const top = unit ? 1 : SOUND_LEVEL[sound]
  level.gain.setValueAtTime(0, 0)
  if (walk) {
    // Going past at a steady speed, the level set as the bank sets it, ten times a second.
    const r = hearRadius(walk.rho, walk.still ? 0 : walk.speed)
    for (let t = 0; t <= seconds; t += 0.1) {
      const d = Math.max(0, Math.hypot(walk.closest, walk.speed * (t - seconds / 2)) - walk.rho)
      level.gain.setTargetAtTime(top * hearGain(d, r), t, 0.1)
    }
  } else {
    level.gain.setTargetAtTime(top, 0.02, 0.1)
    level.gain.setTargetAtTime(0, seconds - 0.4, 0.08)
  }
  level.connect(ac.destination)
  const voice = SOUND_VOICES[sound](ac, level, 0.02, varyOf(`render-${kindId}${salt}`))
  for (let t = 0; t < seconds; t += 0.1) voice.tick(t)
  voice.stop(seconds)
  const buf = await ac.startRendering()
  const L = buf.getChannelData(0), R = buf.getChannelData(1)
  const n = L.length
  const bytes = new Uint8Array(44 + n * 4), v = new DataView(bytes.buffer)
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true)
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 4, true)
  let peak = 0, sum = 0, counted = 0
  for (let i = 0; i < n; i++) {
    for (const [c, d] of [[0, L], [1, R]] as const) {
      const x = d[i]
      peak = Math.max(peak, Math.abs(x))
      // The level is measured past the fade in and before the fade out.
      if (i > RATE * 0.6 && i < n - RATE * 0.5) { sum += x * x; counted++ }
      v.setInt16(44 + i * 4 + c * 2, Math.round(Math.max(-1, Math.min(1, x * gain)) * 32767), true)
    }
  }
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return JSON.stringify({ kindId, sound, peak, rms: Math.sqrt(sum / Math.max(1, counted)), wav: btoa(bin) })
}

;(window as unknown as { spriteSounds: unknown }).spriteSounds = { kinds: KINDS.map((k) => ({ id: k.id, name: k.name })), render, hear: HEAR_GIBSONS, radius: hearRadius }
