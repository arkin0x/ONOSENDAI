/**
 * gridEntry.test.tsx - the GRID SIZE number entry: tap the value, type, Enter or
 * blur sets (clamped), Escape cancels, the needed-extent floor refuses, and the
 * steppers still work.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mount, type Host, type Mounted } from '../../test/elementRoot'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { MAX_EXTENT, newShard, type ShardModel } from 'sno-core/shards'
import { useWorkshop } from '../../store/useWorkshop'
import { GridBody } from '../sheets/GridSheet'
import { parseExtent } from '../gridSize'

const w = useWorkshop.getState
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))
const byLabel = (m: Mounted, label: string): Host | undefined => m.all().find((h) => h.props['aria-label'] === label)
const call = (h: Host, prop: string, arg?: unknown): void => { (h.props[prop] as (a?: unknown) => void)(arg) }
const key = (k: string) => ({ key: k, preventDefault: () => {}, stopPropagation: () => {} })

function load(extent: number, far = 0): void {
  const s: ShardModel = { ...newShard('Grid'), mode: 'points', extent, vertices: [{ p: [far, 0, 0], c: [1, 1, 1] }] }
  useWorkshop.setState({ shards: [s], currentId: s.id, past: [], future: [], notice: null })
}
async function typeIn(m: Mounted, text: string, how: 'Enter' | 'blur' | 'Escape'): Promise<void> {
  call(byLabel(m, 'Type a grid size')!, 'onClick')
  await settle()
  call(byLabel(m, 'Grid size')!, 'onChange', { target: { value: text } })
  await settle()
  const f = byLabel(m, 'Grid size')!
  if (how === 'blur') call(f, 'onBlur')
  else call(f, 'onKeyDown', key(how))
  await settle()
}

describe('GRID SIZE number entry', () => {
  beforeEach(() => load(16))

  it('is a numeric field; Enter sets the typed size', async () => {
    const m = await mount(<GridBody />)
    call(byLabel(m, 'Type a grid size')!, 'onClick')
    await settle()
    expect(byLabel(m, 'Grid size')!.props.inputMode).toBe('numeric')
    call(byLabel(m, 'Grid size')!, 'onChange', { target: { value: '300' } })
    await settle()
    call(byLabel(m, 'Grid size')!, 'onKeyDown', key('Enter'))
    await settle()
    expect(w().current()?.extent).toBe(300)
    expect(byLabel(m, 'Grid size')).toBeUndefined()
    await m.unmount()
  })

  it('blur sets it, and a size past the top holds at the top', async () => {
    const m = await mount(<GridBody />)
    await typeIn(m, '9999', 'blur')
    expect(w().current()?.extent).toBe(MAX_EXTENT)
    await m.unmount()
  })

  it('Escape cancels and changes nothing', async () => {
    const m = await mount(<GridBody />)
    await typeIn(m, '300', 'Escape')
    expect(w().current()?.extent).toBe(16)
    expect(byLabel(m, 'Grid size')).toBeUndefined()
    await m.unmount()
  })

  it('Escape then a blur from the field being removed does not commit the cancelled value', async () => {
    const m = await mount(<GridBody />)
    call(byLabel(m, 'Type a grid size')!, 'onClick')
    await settle()
    call(byLabel(m, 'Grid size')!, 'onChange', { target: { value: '300' } })
    await settle()
    const f = byLabel(m, 'Grid size')!
    call(f, 'onKeyDown', key('Escape'))
    call(f, 'onBlur')
    await settle()
    expect(w().current()?.extent).toBe(16)
    await m.unmount()
  })

  it('refuses a size below what the points need, with a notice', async () => {
    load(40, 30)
    const m = await mount(<GridBody />)
    await typeIn(m, '10', 'Enter')
    expect(w().current()?.extent).toBe(40)
    expect(w().notice).toMatch(/cannot be smaller/)
    await m.unmount()
  })

  it('the steppers still work', async () => {
    const m = await mount(<GridBody />)
    ;(globalThis as { window?: unknown }).window = globalThis
    const up = byLabel(m, 'Larger grid')!
    call(up, 'onPointerDown', { preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1, currentTarget: { setPointerCapture: () => {} } })
    call(up, 'onPointerUp')
    await settle()
    expect(w().current()?.extent).toBe(17)
    await m.unmount()
  })

  it('parseExtent: nothing typed is no answer', () => {
    expect(parseExtent('', 4)).toBeNull()
    expect(parseExtent('12', 4)).toEqual({ extent: 12 })
  })
})
