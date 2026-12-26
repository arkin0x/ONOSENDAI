/**
 * wellProbe.test.tsx - the wells' frame-time probe (scene/WellProbe.tsx): console only, it waits for a well's mirror,
 * runs its five phases with the mirror and the lens each on and off, reports one row a phase, and always puts both
 * switches back.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
import { createElement } from 'react'
import { useFrame } from '@react-three/fiber'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { PHASE_MS, PROBE_PHASES, PROBE_TAG, READY_MS, SETTLE_MS, WellProbe, quantile, rowOf, type ProbeRow } from '../WellProbe'
import { wellMirrorStats, wellMirrorSwitch } from '../wellMirror'
import { wildLensStats, wildLensSwitch } from '../WildLens'

let root: R3fRoot | null = null
afterEach(async () => {
  await root?.unmount()
  root = null
  vi.restoreAllMocks()
  wellMirrorSwitch.on = true
  wildLensSwitch.on = true
})

describe('who can ask for it', () => {
  const askedOn = async (host: string): Promise<boolean> => {
    vi.resetModules()
    vi.stubGlobal('location', { hostname: host, search: '?wellprobe=1' })
    try { return (await import('../WellProbe')).wellProbeAsked() } finally { vi.unstubAllGlobals(); (globalThis as { window?: unknown }).window ??= globalThis }
  }
  it('a preview host with ?wellprobe=1 has it; the live site never does, whatever is asked', async () => {
    expect(await askedOn('localhost')).toBe(true)
    vi.stubEnv('DEV', false)
    try {
      expect(await askedOn('www.onosendai.tech')).toBe(false)
      expect(await askedOn('onosendai.tech')).toBe(false)
    } finally { vi.unstubAllEnvs() }
  })
})

describe('the numbers', () => {
  it('quantile is the nearest rank, and 0 for none', () => {
    expect(quantile([], 0.5)).toBe(0)
    expect(quantile([5, 1, 3], 0.5)).toBe(3)
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10)
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9)
  })

  it('a row: frames, fps from their total, the mirror\'s ms a frame and the lens\'s share', () => {
    const r = rowOf('x', [16, 16, 16, 32], 1, 2, 2)
    expect(r).toEqual({ phase: 'x', frames: 4, fps: 50, medianMs: 16, p95Ms: 32, worstMs: 32, mirrorFaces: 1, mirrorMsPerFrame: 0.5, lensShare: 0.5 })
    expect(rowOf('none', [], 0, 0, 0).fps).toBe(0)
  })
})

/** A stand-in mirror and lens: each frame they are on, they count as drawn. */
function Drawers(): null {
  useFrame(() => {
    if (wellMirrorSwitch.on) { wellMirrorStats.views++; wellMirrorStats.ms += 2 }
    if (wildLensSwitch.on) wildLensStats.frames++
  }, -1)
  return null
}

describe('a run', () => {
  it('waits for the mirror, runs every phase with its switches, reports a row each, and puts both switches back', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const table = vi.spyOn(console, 'table').mockImplementation(() => {})
    root = await r3fRoot({ width: 412, height: 915 }, { frameClock: true })
    await root.render(createElement('group', null, createElement(Drawers), createElement(WellProbe)))
    const frames = Math.ceil(((READY_MS + PROBE_PHASES.length * PHASE_MS) / 1000) * 60) + 120
    for (let i = 0; i < frames && table.mock.calls.length === 0; i++) await root.frame()
    expect(table).toHaveBeenCalledTimes(1)
    const rows = table.mock.calls[0][0] as ProbeRow[]
    expect(rows.map((r) => r.phase)).toEqual(PROBE_PHASES.map((p) => p.name))
    for (let i = 0; i < rows.length; i++) {
      const p = PROBE_PHASES[i], r = rows[i]
      // Each phase counts its own frames after it settles: 16.7 ms each at the stepped clock.
      expect(r.frames).toBeGreaterThan(((PHASE_MS - SETTLE_MS) / 1000) * 60 - 3)
      expect(r.medianMs).toBeCloseTo(16.7, 0)
      expect(r.mirrorFaces > 0).toBe(p.mirror)
      expect(r.lensShare > 0).toBe(p.lens)
    }
    expect(info.mock.calls.some((c) => String(c[0]).startsWith(`${PROBE_TAG} {`))).toBe(true)
    expect([wellMirrorSwitch.on, wildLensSwitch.on]).toEqual([true, true])
  })

  it('unmounted mid-run, both switches are put back', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    root = await r3fRoot({ width: 412, height: 915 }, { frameClock: true })
    await root.render(createElement('group', null, createElement(Drawers), createElement(WellProbe)))
    // Into the second phase: the mirror off.
    const into = Math.ceil(((READY_MS + PHASE_MS + 2000) / 1000) * 60)
    for (let i = 0; i < into; i++) await root.frame()
    expect(wellMirrorSwitch.on).toBe(false)
    await root.unmount()
    root = null
    expect([wellMirrorSwitch.on, wildLensSwitch.on]).toEqual([true, true])
  })
})
