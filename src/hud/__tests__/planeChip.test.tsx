/**
 * planeChip.test.tsx: D-SPACE | I-SPACE under the compass (hud/PlaneChip.tsx,
 * hooks/usePlaneToggle.ts; owner, 2026-11-29). The cell of the plane on show is
 * lit; a tap on the dark one calls the shared toggle (the store's togglePlane,
 * the same call as the view menu button and the P key); it follows the plane in
 * a view too; hidden, it draws nothing. No network.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { PlaneChip } from '../PlaneChip'
import { useCyberspace } from '../../store/useCyberspace'

;(globalThis as { window?: unknown }).window ??= globalThis

const cells = (m: Mounted): Host[] => m.all().filter((h) => typeof h.props.className === 'string' && (h.props.className as string).startsWith('planechip__cell'))
const lit = (m: Mounted): boolean[] => cells(m).map((c) => (c.props.className as string).includes('is-on'))
const press = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {} }) }

afterEach(() => { vi.restoreAllMocks() })

describe('the plane chip', () => {
  it('lights the plane on show and follows it', async () => {
    useCyberspace.setState({ plane: 0, headPlane: 0, anchorPlane: 0 })
    const m = await mount(<PlaneChip />)
    expect(lit(m)).toEqual([true, false])
    useCyberspace.setState({ plane: 1, headPlane: 1, anchorPlane: 1 })
    await settled()
    expect(lit(m)).toEqual([false, true])
  })

  it('calls the shared toggle from the dark cell, and does nothing from the lit one', async () => {
    useCyberspace.setState({ plane: 0, headPlane: 0, anchorPlane: 0 })
    const toggle = vi.fn()
    useCyberspace.setState({ togglePlane: toggle } as never)
    const m = await mount(<PlaneChip />)
    press(cells(m)[0])
    expect(toggle).not.toHaveBeenCalled()
    press(cells(m)[1])
    expect(toggle).toHaveBeenCalledTimes(1)
  })

  it('draws nothing while hidden', async () => {
    const m = await mount(<PlaneChip hidden />)
    expect(cells(m)).toHaveLength(0)
  })
})
