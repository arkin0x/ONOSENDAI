/**
 * goldEnv.test.ts - the gold a block not selected is made of (scene/goldEnv.ts; owner, 2026-12-14: "make the Bitcoin
 * block properly metallic golden ... a static image that isn't dynamic ... whatever keeps the perf"; 2026-12-15: this
 * world's own sky, not studio bands): one texture made once and shared; this world's sky in it, the black sun at
 * +Z_cs a dark disc in its purple ring at the radii scene/BlackSun.tsx draws (by the shader, crisp), soft light overhead, a dim horizon glow,
 * the dark below, nothing stripey; gold everywhere but the sun's ring, never white; turned into the view by a
 * matrix set only when the view's axes change; reflected per pixel by one shared shader with fresnel and a gold rim,
 * the sky bound on every compile.
 */
import { describe, expect, it } from 'vitest'
import { EquirectangularReflectionMapping, MeshBasicMaterial, ShaderLib, SRGBColorSpace, UniformsUtils, Vector3, type WebGLProgramParametersWithUniforms } from 'three'
import { GOLD_ENV_H, GOLD_ENV_W, GOLD_DEFINES, GOLD_HOT, GOLD_METAL, GOLD_SKY_FRAME, SUN_INNER, SUN_OUTER, SUN_RING, goldEnv, goldEnvPixels, goldSkyColour, setGoldSkyAxes, skyAt, texelDirection } from '../goldEnv'
import { renderDirection, type ViewAxes } from '../../lib/space'

const deg = Math.PI / 180
/** A unit direction in cyberspace's frame from azimuth (round +Y from +X toward +Z) and elevation, in degrees. */
const dir = (az: number, el: number): [number, number, number] => [Math.cos(el * deg) * Math.cos(az * deg), Math.sin(el * deg), Math.cos(el * deg) * Math.sin(az * deg)]

describe('the gold sky', () => {
  it('is one equirect texture, made once and shared', () => {
    const t = goldEnv()
    expect(goldEnv()).toBe(t)
    expect(t.image.width * t.image.height).toBe(GOLD_ENV_W * GOLD_ENV_H)
    expect(GOLD_ENV_W * GOLD_ENV_H).toBeLessThanOrEqual(512 * 256)
    expect(t.mapping).toBe(EquirectangularReflectionMapping)
    expect(t.colorSpace).toBe(SRGBColorSpace)
    expect(t.generateMipmaps).toBe(false)
  })

  it('the black sun at +Z_cs: a dark disc in its purple ring, at the radii the scene draws it, drawn by the shader', () => {
    expect(SUN_INNER).toBeCloseTo(Math.atan(372 / 4000), 9)
    expect(SUN_OUTER).toBeCloseTo(Math.atan(450 / 4000), 9)
    const s = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: ShaderLib.basic.vertexShader, fragmentShader: ShaderLib.basic.fragmentShader }
    GOLD_METAL.onBeforeCompile(s as unknown as WebGLProgramParametersWithUniforms)
    // Measured from +Z_cs in the reflected ray's own frame, at those radii.
    expect(s.fragmentShader).toContain('float sunA = acos(clamp(gR.z, -1.0, 1.0));')
    expect(s.fragmentShader).toContain(SUN_INNER.toFixed(5))
    expect(s.fragmentShader).toContain(SUN_OUTER.toFixed(5))
    // Dark inside, the ring BLACK_SUN's violet (blue and red over green), after the gold's own clamp.
    expect(s.fragmentShader).toContain('gold *= mix(0.04, 1.0, sunIn);')
    expect(s.fragmentShader).toContain(`vec3(${SUN_RING.map((v) => v.toFixed(3)).join(', ')})`)
    expect(SUN_RING[2]).toBeGreaterThan(SUN_RING[1])
    expect(SUN_RING[0]).toBeGreaterThan(SUN_RING[1])
    expect(Math.max(...SUN_RING)).toBeLessThan(1)
    expect(s.fragmentShader.indexOf('vec3 gold = min(')).toBeLessThan(s.fragmentShader.indexOf('float sunA'))
  })

  it('soft light overhead, a dim horizon glow, the dark below', () => {
    const up = skyAt(0, 1, 0)
    const horizon = skyAt(...dir(-90, 2))
    const down = skyAt(0, -1, 0)
    expect(up).toBeGreaterThan(0.8)
    expect(horizon).toBeGreaterThan(0.15)
    expect(horizon).toBeLessThan(up)
    expect(down).toBeLessThan(0.05)
  })

  it('nothing stripey: from any heading, the light changes smoothly with height', () => {
    for (let az = -180; az < 180; az += 20) {
      for (let el = -80; el < 80; el += 1) {
        const a = skyAt(...dir(az, el))
        const b = skyAt(...dir(az, el + 1))
        expect(Math.abs(a - b)).toBeLessThan(0.05)
      }
    }
  })

  it('every texel is gold, deep bronze to pale gold, and none white', () => {
    const px = goldEnvPixels()
    for (let i = 0; i < px.length; i += 4) {
      expect(px[i]).toBeGreaterThanOrEqual(px[i + 1])
      expect(px[i + 1]).toBeGreaterThan(px[i + 2])
      expect(px[i + 2]).toBeLessThan(200)
      expect(px[i + 3]).toBe(255)
    }
    // Little light is deep bronze (green well under red), not olive; full light gold; past it pale gold, not white.
    const [dr, dg] = goldSkyColour(0.1)
    expect(dg / dr).toBeLessThan(0.5)
    const [r, g, b] = goldSkyColour(3)
    expect(r).toBeLessThanOrEqual(1)
    expect(g).toBeLessThan(0.8)
    expect(b).toBeLessThan(0.5)
  })

  it('texel (x, y) is the direction the shader reads there', () => {
    // The shader: u = atan(z, x) / 2pi + 0.5, v = asin(y) / pi + 0.5.
    for (const [x, y] of [[0, 0], [100, 40], [191, 64], [255, 127]]) {
      const [dx, dy, dz] = texelDirection(x, y)
      expect(Math.atan2(dz, dx) / (2 * Math.PI) + 0.5).toBeCloseTo((x + 0.5) / GOLD_ENV_W, 6)
      expect(Math.asin(dy) / Math.PI + 0.5).toBeCloseTo((y + 0.5) / GOLD_ENV_H, 6)
    }
  })

  it('turned into the view: the render direction of +Z_cs (where scene/BlackSun.tsx draws the sun) reads +Z_cs', () => {
    const frames: ViewAxes[] = [
      { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } },
      { right: { axis: 'x', dir: -1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } },
      { right: { axis: 'z', dir: 1 }, up: { axis: 'x', dir: -1 }, out: { axis: 'y', dir: 1 } },
    ]
    for (const axes of frames) {
      setGoldSkyAxes(axes)
      for (const [axis, want] of [['z', [0, 0, 1]], ['y', [0, 1, 0]], ['x', [1, 0, 0]]] as const) {
        const v = new Vector3(...renderDirection(axes, axis)).applyMatrix3(GOLD_SKY_FRAME)
        expect([v.x + 0, v.y + 0, v.z + 0]).toEqual([...want])
      }
    }
  })
})

describe('the gold shader', () => {
  /** What three hands onBeforeCompile for a MeshBasicMaterial: its real basic shader source (ShaderLib.basic). */
  const basic = (): WebGLProgramParametersWithUniforms => ({
    uniforms: UniformsUtils.clone(ShaderLib.basic.uniforms),
    vertexShader: ShaderLib.basic.vertexShader,
    fragmentShader: ShaderLib.basic.fragmentShader,
  }) as unknown as WebGLProgramParametersWithUniforms

  it('goes into three\'s real basic shader: every chunk it hangs on is there (an upgrade that renames one fails here)', () => {
    const s = basic()
    GOLD_METAL.onBeforeCompile(s)
    expect(s.uniforms.goldEnvMap.value).toBe(goldEnv())
    expect(s.uniforms.goldSkyFrame.value).toBe(GOLD_SKY_FRAME)
    expect(s.fragmentShader).toContain('goldSkyFrame * reflect(gI, gN)')
    expect(s.vertexShader).toContain('varying vec3 vGoldPos;')
    expect(s.vertexShader).toMatch(/#include <project_vertex>\s*#ifdef ONOSENDAI_GOLD\s*vGoldPos = \(modelMatrix \* vec4\(transformed, 1\.0\)\)\.xyz;/)
    expect(s.fragmentShader).toContain('uniform sampler2D goldEnvMap;')
    expect(s.fragmentShader).toMatch(/#include <envmap_fragment>\s*#ifdef ONOSENDAI_GOLD/)
    expect(s.fragmentShader).toContain('reflect(gI, gN)')
    expect(s.fragmentShader).toContain('texture2D(goldEnvMap, gUv)')
    expect(s.fragmentShader).toContain('pow(1.0 - clamp(dot(-gI, gN), 0.0, 1.0), 5.0)')
    expect(s.fragmentShader).toContain(`vec3 gold = min(texture2D(goldEnvMap, gUv).rgb, vec3(${GOLD_HOT.map((v) => v.toFixed(3)).join(", ")}));`)
    expect(s.fragmentShader).toContain("outgoingLight = gold * diffuseColor.rgb;")
    // The gold comes after the basic colour and before it is written out.
    expect(s.fragmentShader.indexOf('texture2D(goldEnvMap')).toBeLessThan(s.fragmentShader.indexOf('#include <opaque_fragment>'))
    expect(GOLD_HOT.every((v) => v <= 1) && GOLD_HOT[2] < 0.5).toBe(true)
  })

  it('gold, plain, gold again: the studio is bound in every program (three r169 keeps the LAST compile\'s uniforms on a switch back)', () => {
    // three's getProgram, as far as uniforms go: a program per cache key (defines in it), onBeforeCompile only on a
    // key not yet compiled, and the material's uniforms those of its last compile.
    const m = new MeshBasicMaterial()
    Object.assign(m, GOLD_METAL)
    const programs = new Map<string, true>()
    let uniforms: Record<string, { value: unknown }> | null = null
    const draw = (gold: boolean): void => {
      m.defines = gold ? { ...GOLD_DEFINES } : {}
      const key = `${m.customProgramCacheKey()}|${JSON.stringify(m.defines)}`
      if (!programs.has(key)) {
        const s = basic()
        m.onBeforeCompile(s, undefined as never)
        programs.set(key, true)
        uniforms = s.uniforms
      }
      expect(uniforms!.goldEnvMap?.value).toBe(goldEnv())
      expect(uniforms!.goldSkyFrame?.value).toBe(GOLD_SKY_FRAME)
    }
    for (const gold of [true, false, true, false, true]) draw(gold)
    expect(programs.size).toBe(2)
  })

  it('one program for gold, one for plain', () => {
    expect(GOLD_METAL.customProgramCacheKey()).toBe(GOLD_METAL.customProgramCacheKey())
    expect(GOLD_DEFINES).toEqual({ ONOSENDAI_GOLD: '' })
  })
})
