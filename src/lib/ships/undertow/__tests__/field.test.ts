import { describe, expect, it } from 'vitest'
import { Color, type Mesh, type ShaderMaterial } from 'three'
import { buildField, speedMaterial, type FieldPad } from '../field'

const PADS: FieldPad[] = [[2.05, -4.4, 0.27, 1.26], [-2.05, -4.4, 0.27, 1.26], [3, 3.6, 0.42, 1.93], [-3, 3.6, 0.42, 1.93]]
const part = (f: ReturnType<typeof buildField>, name: string): Mesh => f.group.children.find((c) => c.name === name) as Mesh
const uni = (m: Mesh): ShaderMaterial['uniforms'] => (m.material as ShaderMaterial).uniforms
const at = { gap: 0.55, rest: 0.55, squeeze: 0, turn: 0, air: 0, clock: 1 }

describe('UNDERTOW field', () => {
  it('keeps its foot on the track while the hull rises and squats, and dips under it when the hull is low', () => {
    const f = buildField(PADS, '#9e4dff')
    f.set(at)
    const skirt = uni(part(f, 'fieldSkirt'))
    expect(skirt.uTop.value).toBeCloseTo(0.55)
    expect(skirt.uBot.value).toBeCloseTo(0)
    f.set({ ...at, gap: 1.2 })
    expect(skirt.uTop.value).toBeCloseTo(1.2)
    expect(skirt.uBot.value).toBeCloseTo(0)
    f.set({ ...at, gap: 0 })
    expect(skirt.uBot.value).toBeLessThan(-0.2)
    expect(skirt.uTop.value).toBeGreaterThan(skirt.uBot.value)
    expect(uni(part(f, 'fieldPool')).uDip.value).toBeCloseTo(1)
    expect(uni(part(f, 'fieldPool')).uGap.value).toBeCloseTo(0)
    f.dispose()
  })

  it('sends the waves out on the outside of the turn, and none going straight', () => {
    const f = buildField(PADS, '#9e4dff')
    const waves = part(f, 'fieldWaves')
    f.set(at)
    expect(waves.visible).toBe(false)
    f.set({ ...at, turn: -1 })
    expect(waves.visible).toBe(true)
    expect(waves.scale.x).toBe(1) // turning left: out to the right (+x)
    expect(uni(waves).uTurn.value).toBe(1)
    f.set({ ...at, turn: 0.5 })
    expect(waves.scale.x).toBe(-1)
    expect(uni(waves).uTurn.value).toBe(0.5)
    f.dispose()
  })

  it('never passes a wild number on', () => {
    const f = buildField(PADS, '#9e4dff')
    f.set({ gap: NaN, rest: NaN, squeeze: NaN, turn: NaN, air: NaN, clock: NaN })
    f.set({ gap: Infinity, rest: 0, squeeze: -Infinity, turn: Infinity, air: Infinity, clock: Infinity })
    for (const name of ['fieldSkirt', 'fieldPool', 'fieldWaves']) for (const u of Object.values(uni(part(f, name)))) if (typeof u.value === 'number') expect(Number.isFinite(u.value)).toBe(true)
    expect(part(f, 'fieldWaves').visible).toBe(false)
    f.dispose()
  })

  it('builds the speed light with its three colors', () => {
    const m = speedMaterial(new Color(0.1, 0.05, 0), new Color(1, 0.6, 0), new Color(2, 2, 1.6))
    expect(m.uniforms.uFill.value).toBe(0)
    expect(m.uniforms.uMax.value.r).toBe(2)
    m.dispose()
  })
})
