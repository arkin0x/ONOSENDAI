/**
 * tryWellRow.test.tsx - the two wells to try (lib/ships/wellsTry.ts) in the room chip's open list: a plain name, their
 * sizes and the switch. Nobody placed them, so no profile is opened or asked for, and nothing there signs a mute list.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay }
})
// Radix's switch needs a page: a button with the same words.
vi.mock('../ui/Switch', async () => {
  const { createElement } = await import('react')
  return { Switch: (p: { onCheckedChange: () => void; 'aria-label': string }) => createElement('button', { onClick: p.onCheckedChange, 'aria-label': p['aria-label'] }) }
})

import { createElement } from 'react'
import { AuroraChip } from '../AuroraChip'
import { setStatusPanel } from '../statusPanels'
import { TRY_OWNER } from '../../lib/ships/wellsTry'
import type { Well } from '../../lib/gravityWell/wellRules'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { useGravityWells } from '../../store/useGravityWells'
import { useProfiles } from '../../store/useProfiles'
import { useTutorial } from '../../store/useTutorial'

const well = (owner: string, id: string, cores: number): Well => ({ owner, id, at: { x: 5n, y: 5n, z: 5n }, plane: 0, cores, strength: '1', placed: 1, createdAt: 1, out: false })
const asked = vi.fn()

/** The open list with these wells: its row, its words and what each button is called. */
async function listed(owner: string, wells: Well[]): Promise<{ text: string; labels: string[]; press: (label: RegExp) => void; done: () => Promise<void> }> {
  asked.mockClear()
  useProfiles.setState({ request: asked })
  useTutorial.setState({ active: false })
  useGravityWells.setState({ owners: [{ owner, wells }], off: new Set() })
  const m = await mount(createElement(AuroraChip))
  setStatusPanel('auroras', true)
  await new Promise((r) => setTimeout(r, 5))
  const row = m.all().find((h) => String(h.props.className ?? '').includes('welllist__row'))!
  const inside = (h: Host | string): Host[] => (typeof h === 'string' ? [] : [h, ...h.children.flatMap(inside)])
  const pressable = inside(row).filter((h) => h.type === 'button' || h.type === 'a' || typeof h.props.onClick === 'function')
  const name = (h: Host): string => String(h.props['aria-label'] ?? h.props.title ?? textOf(h))
  return { text: textOf(row), labels: pressable.map(name), press: (l) => (pressable.find((h) => l.test(name(h)))!.props.onClick as () => void)(), done: () => m.unmount() }
}
afterEach(() => { setStatusPanel('auroras', false); useGravityWells.setState({ owners: [], off: new Set() }) })

describe('the two wells to try in the open list', () => {
  it('a plain name, their sizes and one switch: no MUTE, no BLOCK, no profile, and none asked for', async () => {
    const l = await listed(TRY_OWNER, [well(TRY_OWNER, 'try-small', 1), well(TRY_OWNER, 'try-large', 8)])
    expect(l.text).toMatch(/TEST WELLS.*1 CORE.*8 CORES/)
    expect(l.labels).toEqual(['Set the test wells aside for now'])
    expect(asked).not.toHaveBeenCalled()
    l.press(/aside/)
    expect(useGravityWells.getState().off.has(TRY_OWNER)).toBe(true)
    await l.done()
  })
  it('another player\'s row keeps all of those, so this looks in the right place', async () => {
    const other = 'c'.repeat(64), l = await listed(other, [well(other, 'a', 1)])
    expect(l.labels.some((x) => /^Mute /.test(x))).toBe(true)
    expect(asked).toHaveBeenCalled()
    await l.done()
  })
})
