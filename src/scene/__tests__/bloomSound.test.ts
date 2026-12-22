import { describe, expect, it } from 'vitest'
import { LuminanceMaterial } from 'postprocessing'
import { LUMINANCE_READ, LUMINANCE_READ_SOUND } from '../bloomSound'

describe("the world's bloom refuses what is not a number", () => {
  it("the line it replaces is in the bloom's first step, once", () => {
    const shader = new LuminanceMaterial(true).fragmentShader
    expect(shader.split(LUMINANCE_READ).length).toBe(2)
  })
  it('the texel is read as before, then dropped if any channel has every exponent bit set', () => {
    expect(LUMINANCE_READ_SOUND.startsWith(LUMINANCE_READ)).toBe(true)
    expect(LUMINANCE_READ_SOUND).toContain('if(any(equal(floatBitsToUint(texel)&uvec4(0x7f800000u),uvec4(0x7f800000u))))texel=vec4(0.0);')
  })
})
