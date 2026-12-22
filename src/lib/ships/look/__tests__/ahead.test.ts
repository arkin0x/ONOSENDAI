/** A ship made ready before it is first sat in (look/ahead.ts): one piece at a time, no frame waiting for a shader. */
import { describe, expect, it, vi } from 'vitest'
import { BoxGeometry, Group, Mesh, ShaderMaterial, type Camera, type Material, type Object3D, type Scene, type WebGLRenderer } from 'three'
import { AHEAD, makeAhead } from '../ahead'
import { SHIP_KINDS } from '../../shipDef'
import { SHIP_PARTS } from '../../looks'

const shader = (n: string): ShaderMaterial => new ShaderMaterial({ vertexShader: `// ${n}`, fragmentShader: `// ${n}` })
const LINKED = 1
function rig(link = true) {
  const props = new Map<unknown, { currentProgram?: { ready: boolean; isReady: () => boolean; program: object; diagnostics?: { runnable: boolean; programLog: string } } }>()
  const compiled: Object3D[] = [], ends: Array<(s: Scene, c: Camera) => void> = []
  const asked = vi.fn(() => link)
  const gl = {
    properties: { get: (m: Material) => { if (!props.has(m)) props.set(m, {}); return props.get(m) } },
    compile: (o: Object3D) => { compiled.push(o); const p = { ready: false, isReady: () => p.ready, program: {} }; props.set((o as Mesh).material, { currentProgram: p }) },
    getContext: () => ({ LINK_STATUS: LINKED, isContextLost: () => false, getProgramParameter: asked, getProgramInfoLog: () => 'no' }),
  } as unknown as WebGLRenderer
  const renderEnds = (): void => { for (const w of ends.splice(0)) w({} as Scene, {} as Camera) }
  return { gl, props, compiled, renderEnds, asked, atEnd: (w: (s: Scene, c: Camera) => void) => { ends.push(w) } }
}

describe('a ship made ready ahead', () => {
  it('does nothing until a ship is asked for, and asks for each kind once', () => {
    const r = rig(), piece = vi.fn(), a = makeAhead({ skiff: [piece] })
    expect(a.busy()).toBe(false)
    expect(a.step(r.gl, r.atEnd)).toBe(false)
    a.want('skiff'); a.want('skiff'); a.want('nothing of that name')
    while (a.step(r.gl, r.atEnd)) { /* on */ }
    expect(piece).toHaveBeenCalledTimes(1)
    expect(a.busy()).toBe(false)
  })
  it('builds one shader at a time, at the end of a render, and waits for each without asking the browser to hurry', () => {
    const r = rig(), g = new Group(), one = shader('one'), two = shader('two')
    const top = new Mesh(new BoxGeometry(), one)
    top.add(new Mesh(new BoxGeometry(), two)); g.add(top, new Mesh(new BoxGeometry(), one))
    const a = makeAhead({ skiff: [() => g] })
    a.want('skiff')
    expect(a.step(r.gl, r.atEnd)).toBe(true)
    expect(r.compiled).toHaveLength(0)
    expect(a.step(r.gl, r.atEnd)).toBe(true)
    expect(a.step(r.gl, r.atEnd)).toBe(false)
    r.renderEnds()
    expect(r.compiled.map((o) => [(o as Mesh).material, o.children.length])).toEqual([[one, 0]])
    // Not finished: nothing else is started, and nothing that would wait is asked.
    expect([a.step(r.gl, r.atEnd), a.step(r.gl, r.atEnd)]).toEqual([false, false])
    expect(r.asked).not.toHaveBeenCalled()
    r.props.get(one)!.currentProgram!.ready = true
    expect(a.step(r.gl, r.atEnd)).toBe(true)
    r.renderEnds()
    r.props.get(two)!.currentProgram!.ready = true
    a.step(r.gl, r.atEnd)
    expect(r.compiled).toHaveLength(2)
    expect(a.busy()).toBe(false)
    expect(r.props.get(one)!.currentProgram!.diagnostics).toBeUndefined()
  })
  it('leaves word of a shader the chip would not build where the safety net looks', () => {
    const r = rig(false), m = shader('bad'), a = makeAhead({ skiff: [() => new Mesh(new BoxGeometry(), m)] })
    a.want('skiff'); a.step(r.gl, r.atEnd); a.step(r.gl, r.atEnd); r.renderEnds()
    r.props.get(m)!.currentProgram!.ready = true
    a.step(r.gl, r.atEnd)
    expect(r.props.get(m)!.currentProgram!.diagnostics).toEqual({ runnable: false, programLog: 'no' })
  })
  it('every kind of ship with a cockpit has its line, and its pieces make its cockpit and its outside', () => {
    for (const k of SHIP_KINDS) if (SHIP_PARTS[k.id]) {
      const made = (AHEAD[k.id] ?? []).map((piece) => piece()).filter(Boolean) as Object3D[]
      expect(made, k.id).toHaveLength(2)
      expect(made[0].getObjectByProperty('isMesh', true), k.id).toBeTruthy()
    }
  })
  it('leaves a shader for later when you moved between its turn and the end of the frame', () => {
    const r = rig(), mesh = new Mesh(new BoxGeometry(), shader('s')), a = makeAhead({ skiff: [() => mesh] })
    let still = true
    a.want('skiff'); a.step(r.gl, r.atEnd, () => still)
    a.step(r.gl, r.atEnd, () => still); still = false; r.renderEnds()
    expect(r.compiled).toHaveLength(0); expect(a.busy()).toBe(true)
    still = true; a.step(r.gl, r.atEnd, () => still); r.renderEnds()
    expect(r.compiled).toHaveLength(1)
  })
  it('goes on past a piece that cannot be made', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), next = vi.fn(), r = rig()
    const a = makeAhead({ skiff: [() => { throw new Error('no') }, next] })
    a.want('skiff'); a.step(r.gl, r.atEnd); a.step(r.gl, r.atEnd)
    expect(next).toHaveBeenCalled(); expect(warn).toHaveBeenCalled(); warn.mockRestore()
  })
})
