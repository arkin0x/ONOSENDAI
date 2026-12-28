/**
 * brawler-icon.entry.ts - the page side of scripts/brawler-build-shots.mjs: draws the Brawler's hotbar picture
 * (src/lib/ships/brawler/brawler.png) from its own model, seen from outside (brawler/brawlerOutside.ts), a three-quarter
 * view from the front and above, on nothing; and renders two short previews of its engine (sound/brawlerVoice.ts) on an
 * OfflineAudioContext: at idle, and pushed to the afterburner. Served by the dev server; nothing in the app loads it.
 */
import { Box3, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { loadBrawler } from '../src/lib/ships/brawler/data'
import { buildBrawlerOutside } from '../src/lib/ships/brawler/brawlerOutside'
import { buildShipVoice } from '../src/lib/ships/sound/shipVoice'
import { BRAWLER_VOICE } from '../src/lib/ships/sound/brawlerVoice'

const W = window as unknown as { __icon?: string; __idle?: string; __thrust?: string; __err?: string }
const q = new URLSearchParams(location.search)
const SIZE = 192, OVER = 4
const DIR = (q.get('dir') ?? '0.85,0.55,-0.9').split(',').map(Number)

function small(big: HTMLCanvasElement): string {
  let from = big
  for (let s = big.width / 2; s >= SIZE; s /= 2) {
    const c = document.createElement('canvas')
    c.width = c.height = s
    const g = c.getContext('2d')!
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
    g.drawImage(from, 0, 0, s, s)
    from = c
  }
  return from.toDataURL('image/png')
}

async function icon(): Promise<string> {
  await loadBrawler()
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(SIZE * OVER, SIZE * OVER)
  renderer.setClearColor(0x000000, 0)
  document.body.appendChild(renderer.domElement)
  const scene = new Scene()
  const ship = buildBrawlerOutside({ direct: true, quality: 'simple' })
  scene.add(ship.object)
  scene.updateMatrixWorld(true)
  const box = new Box3().setFromObject(ship.object)
  const centre = box.getCenter(new Vector3()), reach = box.getSize(new Vector3()).length() / 2
  const camera = new PerspectiveCamera(30, 1, 0.01, 1000)
  const d = (reach / Math.sin((15 * Math.PI) / 180)) * 0.72
  const l = Math.hypot(DIR[0], DIR[1], DIR[2])
  camera.position.set(centre.x + (d * DIR[0]) / l, centre.y + (d * DIR[1]) / l, centre.z + (d * DIR[2]) / l)
  camera.lookAt(centre)
  for (let i = 0; i < 30; i++) { renderer.render(scene, camera); await new Promise((r) => requestAnimationFrame(r)) }
  return small(renderer.domElement)
}

function wav(buf: AudioBuffer): string {
  const ch = Math.min(2, buf.numberOfChannels), n = buf.length, rate = buf.sampleRate
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2))
  const str = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ')
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, rate, true)
  out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * ch * 2, true)
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c))
  let peak = 0
  for (const d of data) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]))
  const k = peak > 0 ? Math.min(4, 0.89 / peak) : 1
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) out.setInt16(44 + (i * ch + c) * 2, Math.max(-1, Math.min(1, data[c][i] * k)) * 32767, true)
  const bytes = new Uint8Array(out.buffer)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** `push`: 0 sits at idle; 1 opens the throttle at 1 s, the afterburner at 3 s, and lets go at 5 s. */
async function engine(push: number, seconds: number): Promise<string> {
  const rate = 44100
  const ac = new OfflineAudioContext(2, rate * seconds, rate)
  const voice = buildShipVoice(ac, BRAWLER_VOICE, ac.destination)
  voice.enter(0)
  const still = { speed: 0, asked: 0, burn: 0, turn: 0, strain: 0, strafe: 0, lift: 0 }
  for (let t = 0.05; t < seconds; t += 0.05) {
    if (push === 0) voice.input(still, t)
    else {
      const asked = t < 1 ? 0 : 1
      const speed = Math.min(1, Math.max(0, (t - 1) / 2))
      const burn = t >= 3 && t < 5 ? 1 : 0
      voice.input({ ...still, asked: t >= 5 ? 0.35 : asked, speed: t >= 5 ? Math.max(0.35, 1 - (t - 5)) : speed, burn, strain: burn * 0.4 }, t)
    }
  }
  return wav(await ac.startRendering())
}

async function main(): Promise<void> {
  W.__icon = await icon()
  W.__idle = await engine(0, 5)
  W.__thrust = await engine(1, 7)
}
main().catch((e: unknown) => { W.__err = String((e as Error)?.stack ?? e) })
