/**
 * blueprintModelCanvas.test.tsx: a blueprint's drawing is on a canvas the processor draws. On the graphics card's, every
 * frame of the NEW BLUEPRINT notice waited for all the card had still to do (scripts/blueprint-canvas-probe.mjs: about
 * 3 s in four showings of six, against 0.17 s at most on the processor's).
 */
import { createElement } from 'react'
import { afterEach, expect, it } from 'vitest'
import { fullView } from '../../lib/blueprint/format'
import { COMPILER_RECIPE } from '../../lib/blueprint/recipes'
import { mount } from '../../test/elementRoot'
import { BlueprintModel } from '../blueprint/BlueprintModel'

// A host element here is a plain record (test/elementRoot.ts): every one can be asked for a context, for this file alone.
const proto = Object.prototype as { getContext?: unknown }
afterEach(() => { delete proto.getContext })

it('asks for a canvas the processor draws, every time it draws', async () => {
  const asked: unknown[][] = []
  const ctx = new Proxy({} as Record<PropertyKey, unknown>, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop: () => undefined })) })
  Object.defineProperty(Object.prototype, 'getContext', { configurable: true, value: (...how: unknown[]) => { asked.push(how); return ctx } })
  const m = await mount(createElement('div', null, ...[80, 120].map((size) => createElement(BlueprintModel, { key: size, view: fullView(COMPILER_RECIPE), size, still: true }))))
  expect(asked.length).toBeGreaterThan(1)
  for (const how of asked) expect(how).toEqual(['2d', { willReadFrequently: true }])
  await m.unmount()
})
