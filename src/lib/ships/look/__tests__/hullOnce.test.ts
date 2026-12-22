/** A ship's hull drawn depth first, so its metal is shaded once a pixel (look/hullOnce.ts). The picture itself is compared in scripts/skiff-look-shots.mjs (once-*). */
import { describe, expect, it, vi } from 'vitest'
import { BoxGeometry, DoubleSide, Mesh, ShaderMaterial, type WebGLRenderer } from 'three'
import { hullOnce } from '../hullOnce'
import { COCKPIT_ORDER } from '../cockpit'
import { buildSailfinCockpit } from '../../sailfin/sailfinCockpit'
import { buildSkiffCockpit } from '../../skiff/skiffCockpit'

const metal = (name = 'a'): ShaderMaterial => new ShaderMaterial({ vertexShader: `// ${name}\nvoid main() { gl_Position = vec4(position, 1.0); }`, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }', uniforms: { uLit: { value: 1 } }, defines: { RIG: '' }, side: DoubleSide, transparent: true })

describe('hullOnce', () => {
  it('draws the depth just before the hull, in the same place, with no colour, and clears the world first', () => {
    const hull = new Mesh(new BoxGeometry(), metal())
    hull.renderOrder = 100; hull.frustumCulled = false; hull.matrixAutoUpdate = false
    const { depth } = hullOnce(hull)
    const d = depth.material as ShaderMaterial, m = hull.material as ShaderMaterial
    expect(depth.geometry).toBe(hull.geometry)
    expect(depth.renderOrder).toBeLessThan(hull.renderOrder)
    expect([depth.frustumCulled, depth.matrixAutoUpdate]).toEqual([false, false])
    expect([d.colorWrite, d.depthWrite, d.transparent, d.side]).toEqual([false, true, m.transparent, m.side])
    expect(d.vertexShader).toBe(m.vertexShader)
    expect(d.vertexShader.startsWith('invariant gl_Position;')).toBe(true)
    expect(d.uniforms).toBe(m.uniforms)
    expect(d.defines).toEqual(m.defines)
    const said: string[] = []
    const gl = { state: { buffers: { depth: { setMask: (on: boolean) => said.push(`mask ${on}`) } } }, clearDepth: () => said.push('clear') } as unknown as WebGLRenderer
    ;(depth.onBeforeRender as (r: WebGLRenderer) => void)(gl)
    expect(said).toEqual(['mask true', 'clear'])
  })
  it('follows the hull into another material, and out of sight', () => {
    const hull = new Mesh(new BoxGeometry(), metal())
    const once = hullOnce(hull), old = once.depth.material as ShaderMaterial, gone = vi.spyOn(old, 'dispose')
    const next = metal('b')
    once.wear(next)
    expect(hull.material).toBe(next)
    expect((once.depth.material as ShaderMaterial).uniforms).toBe(next.uniforms)
    expect(gone).toHaveBeenCalled()
    once.show(false)
    expect([hull.visible, once.depth.visible]).toEqual([false, false])
  })
  for (const [ship, build] of [['Skiff', buildSkiffCockpit], ['Sailfin', buildSailfinCockpit]] as const) it(`the ${ship} flies with it: under everything else of the cockpit, over all of the world`, () => {
    const c = build({ quality: 'simple' })
    const orders = c.group.children.map((o) => [o.name, o.renderOrder] as const).sort((a, b) => a[1] - b[1])
    expect(orders[0][0]).toBe('hull-depth')
    expect(orders[0][1]).toBeGreaterThan(COCKPIT_ORDER - 1)
    expect(c.stats().draws).toBe(c.group.children.length)
    c.dispose()
  })
})
