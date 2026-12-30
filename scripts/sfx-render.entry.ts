/**
 * sfx-render.entry.ts - the page scripts/sfx-render.mjs opens: each synthesised Mossweave sound (src/lib/sfxMoss.ts) and
 * gravity well sound (src/lib/sfxWell.ts)
 * played into an offline audio context and handed back as 16-bit mono WAV bytes, base64.
 */
import { MOSS_JUMP, MOSS_CATCH, MOSS_LAND, MOSS_LET_GO } from '../src/lib/sfxMoss'
import { WELL_ENTER, WELL_ENTER_WILD, WELL_LAND, WELL_LAND_WILD, WELL_SOUND_S } from '../src/lib/sfxWell'
import type { SfxVoice } from '../src/lib/sfx'

const RATE = 48000
const SOUNDS: Record<string, { voice: SfxVoice; seconds: number; strength: number }> = {
  'mossweave-jump': { voice: MOSS_JUMP, seconds: 0.8, strength: 1 },
  'mossweave-catch': { voice: MOSS_CATCH, seconds: 1.0, strength: 1 },
  'mossweave-let-go': { voice: MOSS_LET_GO, seconds: 0.6, strength: 1 },
  'mossweave-land': { voice: MOSS_LAND, seconds: 0.6, strength: 0.6 },
  'well-enter': { voice: WELL_ENTER, seconds: WELL_SOUND_S.enter + 0.2, strength: 1 },
  'well-enter-wild': { voice: WELL_ENTER_WILD, seconds: WELL_SOUND_S.enterWild + 0.2, strength: 1 },
  'well-land': { voice: WELL_LAND, seconds: WELL_SOUND_S.land + 0.2, strength: 0.6 },
  'well-land-hard': { voice: WELL_LAND, seconds: WELL_SOUND_S.land + 0.2, strength: 1 },
  'well-land-wild': { voice: WELL_LAND_WILD, seconds: WELL_SOUND_S.landWild + 0.2, strength: 0.6 },
}

/** `gain`: the files are made louder than the game plays them (it is quiet on purpose), all by the same amount. */
async function render(name: string, gain: number): Promise<string> {
  const { voice, seconds, strength } = SOUNDS[name]
  const ac = new OfflineAudioContext(1, Math.ceil(RATE * seconds), RATE)
  voice(ac as unknown as AudioContext, 0.05, strength)
  const data = (await ac.startRendering()).getChannelData(0)
  const bytes = new Uint8Array(44 + data.length * 2), v = new DataView(bytes.buffer)
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, data.length * 2, true)
  let peak = 0
  for (let i = 0; i < data.length; i++) { const s = Math.max(-1, Math.min(1, data[i] * gain)); peak = Math.max(peak, Math.abs(data[i])); v.setInt16(44 + i * 2, Math.round(s * 32767), true) }
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return JSON.stringify({ name, peak, wav: btoa(bin) })
}

;(window as unknown as { sfxRender: unknown }).sfxRender = { names: Object.keys(SOUNDS), render }
