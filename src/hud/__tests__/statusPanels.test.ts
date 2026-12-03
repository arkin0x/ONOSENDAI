/**
 * One status-row panel open at a time (hud/statusPanels.ts; owner,
 * 2026-12-03: "we shouldn't be able to open multiple of these at a time"):
 * the CHAIN explorer, who is here, NEARBY and the notices' +N list, by a tap
 * or a key alike, since each goes through its own flag.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { setStatusPanel, tapIsOutside, useStatusPanel } from '../statusPanels'
import { useChainUi } from '../../store/useChainUi'
import { useShards } from '../../store/useShards'
import { useHyperspace } from '../../store/useHyperspace'

afterEach(() => {
  useStatusPanel.setState({ open: null })
  useChainUi.setState({ explorerOpen: false })
  useShards.getState().setNearbyOpen(false)
  useHyperspace.setState({ scrubHeight: null })
})

describe('one status-row panel open at a time', () => {
  it('opening who is here closes the CHAIN explorer; opening the explorer (its chip or its key) closes who is here', () => {
    useChainUi.setState({ explorerOpen: true })
    expect(useStatusPanel.getState().open).toBe('chain')
    setStatusPanel('people', true)
    expect(useChainUi.getState().explorerOpen).toBe(false)
    expect(useStatusPanel.getState().open).toBe('people')
    useChainUi.setState({ explorerOpen: true })
    expect(useStatusPanel.getState().open).toBe('chain')
  })

  it('NEARBY opening closes the explorer, and the notices\' list closes NEARBY', () => {
    useChainUi.setState({ explorerOpen: true })
    useShards.getState().setNearbyOpen(true)
    expect(useChainUi.getState().explorerOpen).toBe(false)
    expect(useStatusPanel.getState().open).toBe('nearby')
    setStatusPanel('notices', true)
    expect(useShards.getState().nearbyOpen).toBe(false)
    expect(useStatusPanel.getState().open).toBe('notices')
  })

  it('closing one leaves nothing open, and closing one that is not open changes nothing', () => {
    setStatusPanel('people', true)
    setStatusPanel('chain', false)
    expect(useStatusPanel.getState().open).toBe('people')
    setStatusPanel('people', false)
    expect(useStatusPanel.getState().open).toBeNull()
    useChainUi.setState({ explorerOpen: true })
    useChainUi.setState({ explorerOpen: false })
    expect(useStatusPanel.getState().open).toBeNull()
  })

  it('the LIVE dot\'s switch (where the chain chip is not drawn) is one of them: it closes NEARBY and NEARBY closes it', () => {
    useShards.getState().setNearbyOpen(true)
    setStatusPanel('live', true)
    expect(useShards.getState().nearbyOpen).toBe(false)
    useShards.getState().setNearbyOpen(true)
    expect(useStatusPanel.getState().open).toBe('nearby')
  })

  it('the hyperspace line scrubber (H, the view menu) and the XOR BITS readout are panels too', () => {
    useChainUi.setState({ explorerOpen: true })
    useHyperspace.setState({ scrubHeight: 12 })
    expect(useChainUi.getState().explorerOpen).toBe(false)
    expect(useStatusPanel.getState().open).toBe('scrub')
    setStatusPanel('bits', true)
    expect(useHyperspace.getState().scrubHeight).toBeNull()
    setStatusPanel('people', true)
    expect(useStatusPanel.getState().open).toBe('people')
  })
})

describe('a tap outside closes the LIVE switch (it lies over BUILD\'s bar while open)', () => {
  // Stand-in nodes: a wrap holding the dot and the panel, a dialog it opened (portalled out), and the scene.
  const node = (inside: boolean, dialog = false) => ({ inside, closest: (sel: string) => (dialog && sel.includes('.modal') ? {} : null) })
  const wrap = { contains: (n: unknown) => (n as { inside: boolean }).inside }
  it('is outside on the scene or another chip, never on the dot, its panel, or a confirmation it opened', () => {
    expect(tapIsOutside(wrap, node(false) as never)).toBe(true)
    expect(tapIsOutside(wrap, node(true) as never)).toBe(false)
    expect(tapIsOutside(wrap, node(false, true) as never)).toBe(false)
    expect(tapIsOutside(null, node(false) as never)).toBe(false)
  })
})
