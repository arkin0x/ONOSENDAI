/**
 * triarch-sound.entry.ts: TRIARCH's engine and PRISM laser as the app builds them (sound/triarchSound.ts,
 * sound/prismSound.ts), on the files the app ships, and the other ships' engines beside them, rendered offline for
 * scripts/triarch-sound.mjs. Never part of the app. Nothing is played and nothing leaves the page.
 */
import { buildShipVoice, type ShipVoiceDef, type VoiceInput } from '../src/lib/ships/sound/shipVoice'
import { SAILFIN_VOICE } from '../src/lib/ships/sound/sailfinVoice'
import { BRAWLER_VOICE } from '../src/lib/ships/sound/brawlerVoice'
import { FIRST_SHIP_VOICE } from '../src/lib/ships/sound/firstShipVoice'
import { buildTriarchVoice, type TriarchBuffers } from '../src/lib/ships/sound/triarchSound'
import { buildPrismVoice, prismClosed, type PrismBuffers } from '../src/lib/ships/sound/prismSound'
import { LOOP_PAD_S, PRISM_ARC_LOOP_S, PRISM_FILES, PRISM_LOOP_S, TRIARCH_AUDIO, TRIARCH_LOOPS, TRIARCH_SHOTS } from '../src/lib/ships/sound/triarchFiles'
import { PRISM_FOCUS_S, PRISM_RATE } from '../src/lib/ships/triarch/prism'
import { GUN_LEVEL, GUN_LOOP_END, GUN_LOOP_START } from '../src/lib/ships/sound/gatlingSound'

const RATE = 48000
const VOICES: Record<string, ShipVoiceDef> = { sailfin: SAILFIN_VOICE, brawler: BRAWLER_VOICE, skiff: FIRST_SHIP_VOICE }
/** [from s, speed asked (gibsons a second), overboost held, slide -1 to 1, lift -1 to 1] */
type Leg = [number, number, boolean, number?, number?]
interface Ask { ship: string; seconds: number; flight: Leg[]; top: number; accel: number; decel: number; ease: number; from?: number; exitAt?: number }

const files = async (ac: BaseAudioContext, names: Record<string, string>, base = TRIARCH_AUDIO): Promise<Record<string, AudioBuffer | null>> =>
  Object.fromEntries(await Promise.all(Object.entries(names).map(async ([k, f]) => [k, await fetch(base + f).then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)).catch(() => null)] as const)))

async function render(ask: Ask): Promise<[Float32Array, Float32Array]> {
  const ac = new OfflineAudioContext(2, RATE * ask.seconds, RATE)
  let voice: { input(v: VoiceInput, t?: number): void; enter(t?: number): void; exit(t?: number): number }
  if (ask.ship === 'triarch') {
    const bufs = await files(ac, { ...Object.fromEntries(Object.entries(TRIARCH_LOOPS).map(([k, l]) => [k, l.file])), ...Object.fromEntries(Object.entries(TRIARCH_SHOTS).map(([k, s]) => [k, s.file])) })
    voice = buildTriarchVoice(ac, bufs as TriarchBuffers, ac.destination)
  } else voice = buildShipVoice(ac, VOICES[ask.ship], ac.destination)
  voice.enter(0)
  const dt = 1 / 30
  let speed = ask.from ?? 0, burn = 0, out = false
  for (let t = 0; t < ask.seconds; t += dt) {
    if (ask.exitAt !== undefined && t >= ask.exitAt) { if (!out) { out = true; voice.exit(t) } continue }
    const [, step, burning, strafe = 0, lift = 0] = [...ask.flight].reverse().find(([from]) => t >= from) ?? [0, 0, false]
    burn += Math.max(-dt / ask.ease, Math.min(dt / ask.ease, (burning ? 1 : 0) - burn))
    const asked = burning ? ask.top : step
    speed += Math.max(-ask.decel * dt, Math.min(ask.accel * dt, asked - speed))
    voice.input({ speed: speed / ask.top, asked: asked / ask.top, burn, turn: 0, strain: 0, strafe, lift }, t)
  }
  const b = await ac.startRendering()
  return [b.getChannelData(0), b.getChannelData(1)]
}

/** The bus every sound effect leaves by (blueprint/smashSound.ts smashOut), by its own numbers. */
function sfxOut(ac: BaseAudioContext): AudioNode {
  const limit = ac.createDynamicsCompressor()
  limit.threshold.value = -6; limit.knee.value = 8; limit.ratio.value = 6; limit.attack.value = 0.002; limit.release.value = 0.18
  const level = ac.createGain()
  level.gain.value = 0.9
  limit.connect(level); level.connect(ac.destination)
  return limit
}

/** The laser: each hold [down, up] s; `hits` the stretches a ray is landing on something. */
async function prism(ask: { seconds: number; holds: Array<[number, number]>; hits: Array<[number, number]> }): Promise<[Float32Array, Float32Array]> {
  const ac = new OfflineAudioContext(2, RATE * ask.seconds, RATE)
  const bufs = await files(ac, PRISM_FILES) as PrismBuffers
  const out = sfxOut(ac)
  for (const [down, up] of ask.holds) {
    const v = buildPrismVoice(ac, bufs, out, down)
    let n = 0, owed = 0
    for (let t = down; t < up; t += 0.04) {
      const held = t - down
      v.set(prismClosed(held), Math.max(0, held - PRISM_FOCUS_S), ask.hits.some(([a, z]) => t >= a && t < z), t)
      owed += 0.04 * PRISM_RATE
      if (owed >= 1) { owed -= 1; if (held >= 0.12) v.pulse(prismClosed(held), n++, t) }
    }
    v.release(prismClosed(up - down), up - down, up)
  }
  const b = await ac.startRendering()
  return [b.getChannelData(0), b.getChannelData(1)]
}

/** The Brawler's chain gun held, as the app plays it: what the laser is levelled against. */
async function gun(seconds: number): Promise<[Float32Array, Float32Array]> {
  const ac = new OfflineAudioContext(2, RATE * seconds, RATE)
  const { loop } = await files(ac, { loop: 'gun-fire-loop.mp3' }, '/audio/brawler/')
  const src = ac.createBufferSource(), g = ac.createGain()
  src.buffer = loop; src.loop = true; src.loopStart = GUN_LOOP_START; src.loopEnd = GUN_LOOP_END
  g.gain.value = GUN_LEVEL
  src.connect(g); g.connect(sfxOut(ac))
  src.start(0, GUN_LOOP_START)
  const b = await ac.startRendering()
  return [b.getChannelData(0), b.getChannelData(1)]
}

/**
 * Every loop as the browser decodes its file: how big the step is where the loop closes beside the biggest step inside it, and
 * how alike the second before the loop is to the loop's last second, and the second after it to its first (the file
 * is the loop written round, so they are the same sound).
 */
async function seams(): Promise<Array<{ name: string; s: number; step: number; before: number; after: number }>> {
  const ac = new OfflineAudioContext(1, RATE, RATE)
  const loops: Array<[string, string, number]> = [...Object.values(TRIARCH_LOOPS).map((l) => [l.file, l.file, l.s] as [string, string, number]), [PRISM_FILES.glass, PRISM_FILES.glass, PRISM_LOOP_S], [PRISM_FILES.hum, PRISM_FILES.hum, PRISM_LOOP_S], [PRISM_FILES.arc, PRISM_FILES.arc, PRISM_ARC_LOOP_S]]
  const out = []
  for (const [name, file, len] of loops) {
    const buf = (await files(ac, { f: file })).f!, x = buf.getChannelData(0), r = buf.sampleRate
    const a = Math.round(LOOP_PAD_S * r), z = Math.round((LOOP_PAD_S + len) * r)
    let most = 0
    for (let i = a + 1; i < z; i++) most = Math.max(most, Math.abs(x[i] - x[i - 1]))
    const alike = (p: number, q: number, n: number): number => { let pq = 0, pp = 0, qq = 0; for (let i = 0; i < n; i++) { pq += x[p + i] * x[q + i]; pp += x[p + i] ** 2; qq += x[q + i] ** 2 } return pq / Math.sqrt(pp * qq + 1e-12) }
    const n = Math.round(0.9 * r)
    out.push({ name, s: buf.duration, step: Math.abs(x[a] - x[z - 1]) / (most + 1e-9), before: alike(a - n, z - n, n), after: alike(a, z, n) })
  }
  return out
}

const b64 = (f: Float32Array): string => { const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
const w = window as unknown as Record<string, unknown>
w.__render = async (ask: Ask) => (await render(ask)).map(b64)
w.__prism = async (ask: Parameters<typeof prism>[0]) => (await prism(ask)).map(b64)
w.__gun = async (seconds: number) => (await gun(seconds)).map(b64)
w.__seams = seams
w.__ready = true
