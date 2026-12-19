/**
 * placingLayoutGate.test.tsx - the one placing layout (hud/DeployBar.tsx deploybar--placing: BAG and the GO/VIEW toggle
 * over the cards, HIDE and CANCEL in the column on their right, the menu row gone) on every screen, a desktop with a
 * mouse as a touch screen (owner, 2026-12-18, of the menu row while placing: "it was supposed to be gone"; "look at how
 * it was and restore it"). Only a short screen on its side keeps the old dock (terrain/TerrainDock.tsx
 * usePlacingLayout). Here there is no touch screen at all: no maxTouchPoints, no coarse pointer.
 */
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { touchCapable, usePlacingLayout } from '../TerrainDock'

function Probe(): JSX.Element {
  return createElement('i', null, usePlacingLayout() ? 'placing layout' : 'old dock')
}

describe('the one placing layout', () => {
  it('applies with a mouse and no touch screen too', () => {
    expect(touchCapable()).toBe(false)
    expect(renderToString(createElement(Probe))).toContain('placing layout')
  })
})
