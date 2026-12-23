/**
 * ship-refuel-sound.entry.ts: the Sailfin's refuel over its own engine, rendered offline and measured
 * (scripts/ship-refuel-sound.mjs). Never part of the app. Nothing is played and nothing
 * leaves the page.
 */
import { buildShipVoice, type ShipVoiceDef, type ShipVoiceFlavor, type VoiceInput } from '../src/lib/ships/sound/shipVoice'
import { SAILFIN_VOICE } from '../src/lib/ships/sound/sailfinVoice'

type Refuel = NonNullable<ShipVoiceFlavor['refuel']>
interface Ask { seconds: number; /** [from, speed in gibsons a second, burning] */ flight: Array<[number, number, boolean]>; taps: Array<[number, number]>; refuel?: Partial<Refuel>; stopAt?: number; rate?: number }
const TOP = 36, ACCEL = 60, DECEL = 72, EASE = 0.5
const def = (r?: Partial<Refuel>): ShipVoiceDef => ({ ...SAILFIN_VOICE, flavor: { ...SAILFIN_VOICE.flavor, refuel: { ...SAILFIN_VOICE.flavor!.refuel!, ...r } } })

async function render(ask: Ask, build = buildShipVoice): Promise<[Float32Array, Float32Array]> {
  const rate = ask.rate ?? 44100
  const ac = new OfflineAudioContext(2, rate * ask.seconds, rate)
  const voice = build(ac, def(ask.refuel), ac.destination)
  voice.enter(0)
  const taps = [...ask.taps], dt = 1 / 30
  let speed = 0, burn = 0
  for (let t = 0; t < ask.seconds; t += dt) {
    const [, step, burning] = [...ask.flight].reverse().find(([from]) => t >= from) ?? [0, 0, false]
    burn += Math.max(-dt / EASE, Math.min(dt / EASE, (burning ? 1 : 0) - burn))
    const asked = burning ? TOP : step
    speed += Math.max(-DECEL * dt, Math.min(ACCEL * dt, asked - speed))
    voice.input({ speed: speed / TOP, asked: asked / TOP, burn, turn: 0, strain: 0, strafe: 0, lift: 0 } satisfies VoiceInput, t)
    while (taps.length && taps[0][0] < t + dt) { const [at, seed] = taps.shift()!; voice.refuel(at, seed)?.seated() }
  }
  const b = await ac.startRendering()
  return [b.getChannelData(0), b.getChannelData(1)]
}
const b64 = (f: Float32Array): string => { const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
const w = window as unknown as Record<string, unknown>
w.__render = async (ask: Ask) => (await render(ask)).map(b64)
/** How long the metal takes to make, ms: what a tap costs the page. */
w.__cost = (): number[] => {
  const ac = new OfflineAudioContext(2, 48000, 48000), v = buildShipVoice(ac, def(), ac.destination)
  v.enter(0)
  return Array.from({ length: 12 }, (_, i) => { const t = performance.now(); v.refuel(0, i)?.seated(); return performance.now() - t })
}
/** The same flight in the voice as it was, for what must not have changed. */
w.__renderOld = async (ask: Ask, path: string) => { const m = await import(/* @vite-ignore */ path) as { buildShipVoice: typeof buildShipVoice }; return (await render({ ...ask, taps: [] }, ((...a: Parameters<typeof buildShipVoice>) => Object.assign(m.buildShipVoice(...a), { refuel: () => undefined })) as typeof buildShipVoice)).map(b64) }
w.__ready = true
