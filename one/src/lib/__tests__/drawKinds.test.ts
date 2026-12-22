/**
 * drawKinds.test.ts - one render of the scene counted by what drew
 * (lib/drawKinds.ts), and the renderer handed back as it was.
 */
import { describe, expect, it } from 'vitest'
import { countNextRender, drawLabel, type RendererLike } from '../drawKinds'

function fakeScene() {
  const scene: { children: unknown[]; name: string; type: string; parent: null } = { children: [], name: '', type: 'Scene', parent: null }
  const group = { name: '', type: 'Group', parent: scene }
  const marks = { name: 'terrain-marks', type: 'Group', parent: scene }
  scene.children.push(group, marks)
  const chunkA = { name: 'terrain-chunk-0:aa', type: 'Mesh', parent: group }
  const chunkB = { name: 'terrain-chunk-0:bb', type: 'Mesh', parent: group }
  const line = { name: '', type: 'LineSegments', parent: marks }
  const loose = { name: '', type: 'Mesh', parent: group }
  return { scene, objects: [chunkA, chunkB, line, loose] }
}

describe('draws by kind', () => {
  it('labels a draw by its nearest name, else the scene child it hangs under', () => {
    const { scene, objects: [chunk, , line, loose] } = fakeScene()
    expect(drawLabel(chunk, { type: 'BufferGeometry' }, { type: 'ShaderMaterial' }, scene)).toBe('terrain-chunk|Mesh|BufferGeometry|ShaderMaterial')
    expect(drawLabel(line, { type: 'EdgesGeometry' }, { type: 'LineBasicMaterial', name: 'x' }, scene)).toBe('terrain-marks|LineSegments|EdgesGeometry|LineBasicMaterial:x')
    expect(drawLabel(loose, { type: 'BoxGeometry' }, { type: 'MeshBasicMaterial' }, scene)).toBe('Group#0|Mesh|BoxGeometry|MeshBasicMaterial')
  })

  it('counts only the next render of the scene, then hands the renderer back', () => {
    const { scene, objects } = fakeScene()
    const drawn: unknown[] = []
    const renderer: RendererLike = {
      renderBufferDirect(_c, _s, _g, _m, o) { drawn.push(o) },
      render(sc) {
        const list = sc === scene ? objects : objects.slice(0, 1)
        for (const o of list) this.renderBufferDirect!(null, sc, { type: 'BufferGeometry' }, { type: 'M' }, o, null)
      },
    }
    const realRender = renderer.render
    const realDirect = renderer.renderBufferDirect
    let got: Array<[string, number]> | null = null
    countNextRender(renderer, scene, (k) => { got = k })
    renderer.render!({ other: true }, null) // a bloom pass's own quad scene: not counted, not the end
    expect(got).toBeNull()
    renderer.render!(scene, null)
    expect(got).toEqual([['terrain-chunk|Mesh|BufferGeometry|M', 2], ['Group#0|Mesh|BufferGeometry|M', 1], ['terrain-marks|LineSegments|BufferGeometry|M', 1]])
    expect(renderer.render).toBe(realRender)
    expect(renderer.renderBufferDirect).toBe(realDirect)
    expect(drawn).toHaveLength(1 + 4)
  })

  it('a stop before any render hands the renderer back', () => {
    const { scene } = fakeScene()
    const renderer: RendererLike = { render() {}, renderBufferDirect() {} }
    const r = renderer.render
    const stop = countNextRender(renderer, scene, () => { throw new Error('no render came') })
    stop()
    expect(renderer.render).toBe(r)
  })
})
