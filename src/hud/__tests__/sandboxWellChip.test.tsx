/**
 * sandboxWellChip.test.tsx - the `?wellbuild=1` sandbox's wells on the room chip (owner, 2026-12-29: "I'm not seeing the
 * gravity chip, but I have multiple wells pulling on me"): while one reaches you the chip shows, counts it and warns as
 * for any well; several, a row each, the strongest pull first. Nothing is built into an event and nothing is sent.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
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

const published = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  publish: vi.fn(async () => { published.n++; return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { createElement } from 'react'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { AuroraChip } from '../AuroraChip'
import { setStatusPanel } from '../statusPanels'
import { useWellPull } from '../../store/wellPull'
import { useTutorial } from '../../store/useTutorial'
import { useGravityWells } from '../../store/useGravityWells'
import { appliedOf, placedWell, useWellBuilds } from '../../store/wellBuilds'
import { wellField } from '../../store/wellHold'

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))
const classed = (m: { all: () => Host[] }, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))

afterEach(() => {
  setStatusPanel('auroras', false)
  useWellPull.setState({ wells: new Set(), warned: new Set(), on: true })
  useWellBuilds.setState({ wells: [], version: 0 })
  wellField.setSandbox([], 0)
})

describe('the room chip with the sandbox\'s wells', () => {
  it('shows while one reaches you, counts the ones pulling, warns, and lists the strongest pull first', async () => {
    useTutorial.setState({ active: false })
    useGravityWells.setState({ owners: [], off: new Set() })
    const R = { x: 5n << 12n, y: 9n << 12n, z: 2n << 12n }
    const a = placedWell({ x: R.x + 2000n, y: R.y + 2000n, z: R.z + 2000n }, 0)
    const b = { ...placedWell({ x: R.x + 2100n, y: R.y + 2000n, z: R.z + 2000n }, 0), cores: 16 }
    useWellBuilds.setState({ wells: [a, b] })
    wellField.setSandbox(appliedOf([a, b]), 0)
    const m = await mount(createElement(AuroraChip))
    expect(classed(m, 'statchip--aurora')).toHaveLength(0)
    // b pulls harder than a.
    wellField.pulls[wellField.slotOf(a.key)] = 0.2
    wellField.pulls[wellField.slotOf(b.key)] = 0.7
    useWellPull.setState({ wells: new Set([a.key, b.key]), warned: new Set([a.key, b.key]), on: true }); await settle()
    const chip = classed(m, 'statchip--aurora')[0]
    expect(chip).toBeDefined()
    expect(String(chip.props['aria-label'])).toContain('2 gravity wells in this room. You are being pulled.')
    expect(classed(m, 'well-mark')).toHaveLength(1)
    expect(classed(m, 'statchip__pullslot')[0].props.className).toContain('is-on')
    expect(textOf(classed(m, 'statchip__plus')[0])).toBe('+1')
    setStatusPanel('auroras', true); await settle()
    const rows = classed(m, 'welllist__row--wild')
    expect(rows.map((r) => textOf(r))).toEqual(['SANDBOX WELL16 CORES', 'SANDBOX WELL32 CORES'])
    expect(published.n).toBe(0)
    await m.unmount()
  })
})
