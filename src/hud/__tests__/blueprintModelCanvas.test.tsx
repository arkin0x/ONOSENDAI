/**
 * blueprintModelCanvas.test.tsx: a blueprint's drawing is on a canvas the processor draws. On the graphics card's, every
 * frame of the NEW BLUEPRINT notice waited for all the card had still to do (scripts/new-pictures-probe.mjs: up to 4.5 s).
 */
import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { fullView } from '../../lib/blueprint/format'
import { COMPILER_RECIPE } from '../../lib/blueprint/recipes'
import { BlueprintModel } from '../blueprint/BlueprintModel'

it('asks for a canvas the processor draws, every time it draws', () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const asked: unknown[] = []
  const ctx: object = new Proxy({}, { get: (t, k) => (k in t ? (t as Record<PropertyKey, unknown>)[k] : () => ({ addColorStop: () => undefined })) })
  const canvas = { getContext: (...how: unknown[]) => { asked.push(how); return ctx } }
  let r!: ReactTestRenderer
  act(() => { r = create(createElement(BlueprintModel, { view: fullView(COMPILER_RECIPE), size: 80, still: true }), { createNodeMock: () => canvas }) })
  act(() => r.update(createElement(BlueprintModel, { view: fullView(COMPILER_RECIPE), size: 120, still: true })))
  expect(asked.length).toBeGreaterThan(1)
  for (const how of asked) expect(how).toEqual(['2d', { willReadFrequently: true }])
  act(() => r.unmount())
})
