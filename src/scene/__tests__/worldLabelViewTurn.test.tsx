/**
 * worldLabelViewTurn.test.tsx - a label's place by its mark comes round with the view (scene/WorldLabel.tsx).
 *
 * A label dropped under its mark (SPAWN POINT, the Black Sun's words) was under it for the new view on the frame the
 * view turned: on screen it swung a quarter round its mark in that frame. The real label in an R3F root with no WebGL
 * (its text is drei's, which needs a browser, so a plain group stands for each line): where the label stands by its
 * mark, frame by frame through a turn of the view.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  for (const k of ['addEventListener', 'removeEventListener']) g[k] ??= () => {}
  if (typeof g.localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  }
})
vi.mock('@react-three/drei', async () => {
  const { createElement, forwardRef } = await import('react')
  return { Text: forwardRef((_p: unknown, ref) => createElement('group', { ref })) }
})

import { createElement } from 'react'
import { Quaternion, Vector3 } from 'three'
import { WorldLabel } from '../WorldLabel'
import { VIEW_TURN_MS, beginViewTurn, endViewTurn, viewTurnLeft } from '../../lib/materials/mossWalls'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

let root: R3fRoot | null = null
afterEach(async () => { endViewTurn(); await root?.unmount(); root = null })

const AT: [number, number, number] = [10, 0, -30]
const DROP: [number, number, number] = [0, -2, 0]

describe('a label dropped under its mark, while the view turns', () => {
  it('stands under the mark with no turn on; through a turn it is where what is left of the turn puts it, and under the mark again after', async () => {
    root = await r3fRoot({ width: 800, height: 800 }, { frameClock: true })
    await root.render(createElement(WorldLabel, { text: 'SPAWN POINT', color: '#fff', at: AT, offset: DROP, align: 'center' }))
    const label = root.state().scene.children[0]
    const fromMark = (): Vector3 => label.position.clone().sub(new Vector3(...AT))
    await root.frame()
    expect(fromMark().distanceTo(new Vector3(...DROP))).toBeLessThan(1e-9)

    // The view turns a quarter turn about the scene's X: what was drawn down is drawn toward you.
    beginViewTurn(new Quaternion(), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2), performance.now())
    let swung = 0
    for (let i = 0; i < 28; i++) {
      await root.frame()
      const left = viewTurnLeft(performance.now(), new Quaternion())
      const want = new Vector3(...DROP)
      if (left) want.applyQuaternion(left)
      expect(fromMark().distanceTo(want)).toBeLessThan(1e-6)
      swung = Math.max(swung, fromMark().angleTo(new Vector3(...DROP)))
    }
    // It began the turn a quarter round from under the mark (where it stood on screen before), not under it.
    expect(swung).toBeGreaterThan(1.4)
    for (let i = 0; i < Math.ceil(VIEW_TURN_MS / (1000 / 60)) + 2; i++) await root.frame()
    expect(fromMark().distanceTo(new Vector3(...DROP))).toBeLessThan(1e-9)
  })
})
