/**
 * compassChunkSwitch.test.tsx: the chunk cube is TERRAIN's alone. The app's
 * compass draws it only while TERRAIN is on, and the workshop's bench never
 * does, whatever it is passed.
 */
import type { ReactElement, ReactNode } from 'react'
import { Children, isValidElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

/** The props the compass scene was last given, read from the canvas's children. */
let sceneProps: Record<string, unknown> | null = null
vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }: { children: ReactNode }) => {
    Children.forEach(children, (c) => {
      if (isValidElement(c) && typeof c.type === 'function' && (c.type as { name?: string }).name === 'CompassScene') sceneProps = (c as ReactElement<Record<string, unknown>>).props
    })
    return null
  },
  useFrame: () => {},
  useThree: () => ({}),
}))

import { mount } from '../../test/elementRoot'
import { Compass3D } from '../Compass3D'

async function chunkGiven(el: JSX.Element): Promise<unknown> {
  sceneProps = null
  const m = await mount(el)
  const got = (sceneProps as Record<string, unknown> | null)?.chunk
  await m.unmount()
  return got
}

describe('Compass3D chunk', () => {
  it('is off unless asked for: every mode but TERRAIN keeps the plain compass', async () => {
    expect(await chunkGiven(<Compass3D />)).toBe(false)
    expect(await chunkGiven(<Compass3D chunk={false} />)).toBe(false)
  })

  it('is on when TERRAIN asks for it', async () => {
    expect(await chunkGiven(<Compass3D chunk />)).toBe(true)
  })

  it('is never on the bench, which is a shard\'s own frame and has no chunk', async () => {
    expect(await chunkGiven(<Compass3D bench chunk />)).toBe(false)
  })
})
