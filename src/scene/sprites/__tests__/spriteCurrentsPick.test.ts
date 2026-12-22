/**
 * spriteCurrentsPick.test.ts - a mouse's click lands on a traveller where it is drawn (review of #1380, 2026-12-22):
 * the DECK-0011 vectors' travellers, moved by the engine's own positions sixty times a second through the field that
 * draws them (spriteField.ts), and clicked with the pick a press uses (spritePick.ts pickSprite) on that same frame.
 */
import { describe, expect, it } from 'vitest'
import { spriteOfId } from '../../../lib/sprites/id'
import { MtpBook, positionAt } from '../../../lib/sprites/motion'
import { rhoOf } from '../../../lib/sprites/resident'
import { hash, spriteVectors as V, time } from '../../../lib/sprites/__tests__/spritesFixture'
import { SpriteField, type FieldFrame, type FieldOut, type FieldView } from '../spriteField'
import { MAX_INSTANCES } from '../spriteLights'
import { newLightPick, PICK_SPEED_MAX, pickSprite, type SpriteLights } from '../spritePick'

const CLOCK = 970600
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const PX = 800
const FPS = 60

/** `seconds` of a traveller about the wall time `t0`, crossing 30 gibsons in front of the eye; every frame's lights kept. */
function pass(id: string, t0: number, seconds = 1): { frames: Float32Array[]; lights: SpriteLights; speed: number } {
  const s = spriteOfId(id)!
  const mtp = new MtpBook(time)
  const at = (ms: number) => positionAt(s, ms, CLOCK, time, hash, undefined, mtp)!.P
  const from = at(t0)
  const field = new SpriteField()
  const out: FieldOut = { head: new Float32Array(MAX_INSTANCES * 3), tail: new Float32Array(MAX_INSTANCES * 4), look: new Float32Array(MAX_INSTANCES * 4), seed: new Float32Array(MAX_INSTANCES * 2) }
  const frame: FieldFrame & { centre: Float64Array; units: Float64Array } = { count: 1, sprites: [s], centre: new Float64Array(3), units: new Float64Array(3), rho: Float32Array.of(rhoOf(s)) }
  const v: FieldView = { cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: IDENTITY, eye: [0, 0, 0], pxPerUnit: PX }
  const frames: Float32Array[] = []
  let n = 0
  for (let i = 0; i <= seconds * FPS; i++) {
    const P = at(Math.round(t0 + (i * 1000) / FPS))
    for (let a = 0; a < 3; a++) { frame.units[a] = P[a]; frame.centre[a] = (P[a] - from[a]) / 65536 + (a === 2 ? -30 : 0) }
    n = field.fill(frame, v, i / FPS, i === 0 ? 0 : 1 / FPS, { reduced: false, tails: true, fadeS: 0 }, out)
    frames.push(out.head.slice(0, n * 3))
  }
  const lights: SpriteLights = { head: out.head, look: out.look, tail: out.tail, n, m: IDENTITY, spriteOf: (k) => field.spriteOf(k), velocityOf: (k, o) => field.velocityOf(k, o) }
  const vel = new Float64Array(3)
  field.velocityOf(0, vel)
  return { frames, lights, speed: Math.hypot(vel[0], vel[1], vel[2]) }
}

/** The pick for a press that points at a place in the world. */
function press(l: SpriteLights, x: number, y: number, z: number) {
  const out = newLightPick(), d = Math.hypot(x, y, z)
  return pickSprite(l, 0, 0, 0, x / d, y / d, z / d, PX, out) ? { ...out, id: (l.spriteOf(out.instance) as { id: string }).id } : null
}

describe('a click on a traveller, as Currents draws it', () => {
  for (const v of V.travellers.filter((t: { class: number }) => t.class >= 10)) {
    it(`${v.class}.${v.lane}: on every light drawn, dead on, and where one was a tenth of a second before`, () => {
      // The middle of a glide, where it is fastest.
      const mid = v.positions[1].t_ms as number
      const { frames, lights, speed } = pass(v.id, mid)
      expect(lights.n).toBeGreaterThan(0)
      const now = frames[frames.length - 1], before = frames[frames.length - 1 - FPS / 10]
      for (let k = 0; k < lights.n; k++) {
        const hit = press(lights, now[k * 3], now[k * 3 + 1], now[k * 3 + 2])
        expect(hit?.id).toBe(v.id)
        expect(hit!.px).toBeLessThan(0.01)
        expect(press(lights, before[k * 3], before[k * 3 + 1], before[k * 3 + 2])?.id).toBe(v.id)
      }
      // Under the most a press counts, so it is followed the whole way back.
      expect(speed).toBeGreaterThan(0)
      expect(speed).toBeLessThan(PICK_SPEED_MAX)
    })
  }

  it('and not where nothing of it is or has just been', () => {
    const v = V.travellers.find((t: { class: number }) => t.class === 15)
    const { lights } = pass(v.id, v.positions[1].t_ms)
    expect(press(lights, 0, 40, -30)).toBe(null)
    expect(press(lights, 0, 0, 30)).toBe(null)
  })
})
