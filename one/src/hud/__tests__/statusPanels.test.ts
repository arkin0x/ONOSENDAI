/**
 * One status-row panel open at a time (hud/statusPanels.ts; owner,
 * 2026-12-03: "we shouldn't be able to open multiple of these at a time"):
 * the CHAIN explorer, who is here, NEARBY and the notices' +N list, by a tap
 * or a key alike, since each goes through its own flag.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installCloseOnOutsideTap, remeasurePanels, setStatusPanel, tapIsOutside, trackPanelTop, useStatusPanel } from '../statusPanels'
import { installCanvasTap } from '../../hooks/useCanvasTap'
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

describe('one gesture never has two meanings: a tap that closes the LIVE switch', () => {
  const canvas = { tagName: 'CANVAS', dataset: { scene: 'main' }, closest: () => null }
  const button = { tagName: 'BUTTON', closest: () => null }
  const inPanel = { tagName: 'BUTTON', closest: () => null }
  type Fn = (e: Event) => void
  /** A window: its capture listeners, then (unless one stopped it) what is under the finger and the bubbling ones. */
  class Win {
    ls: { type: string; fn: Fn; capture: boolean }[] = []
    setTimeout = (fn: () => void, ms: number) => setTimeout(fn, ms)
    clearTimeout = (t: ReturnType<typeof setTimeout>) => clearTimeout(t)
    addEventListener(type: string, fn: Fn, opts?: boolean | AddEventListenerOptions): void {
      this.ls.push({ type, fn, capture: typeof opts === 'object' ? !!opts.capture : !!opts })
    }
    removeEventListener(type: string, fn: Fn, opts?: boolean | EventListenerOptions): void {
      const capture = typeof opts === 'object' ? !!opts.capture : !!opts
      this.ls = this.ls.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture))
    }
    dispatch(type: string, target: object, under: () => void = () => undefined): void {
      let stopped = false
      const e = new Event(type)
      Object.defineProperties(e, { target: { value: target }, clientX: { value: 100 }, clientY: { value: 100 }, timeStamp: { value: 0 }, isPrimary: { value: true } })
      e.stopPropagation = () => { stopped = true }
      for (const l of this.ls.filter((l) => l.type === type && l.capture)) l.fn(e)
      if (stopped) return
      under()
      for (const l of this.ls.filter((l) => l.type === type && !l.capture)) l.fn(e)
    }
  }
  const setup = () => {
    const win = new Win()
    const fold = vi.fn()
    installCanvasTap(win as unknown as EventTarget, fold)
    const close = vi.fn()
    const off = installCloseOnOutsideTap(win as unknown as Window, () => ({ contains: (n: unknown) => n === inPanel }), close)
    /** A press, its lift and its click on `at`; `under` is what the target itself does (R3F opening a shard, a button's job). */
    const tap = (at: object, under: () => void = () => undefined) => {
      win.dispatch('pointerdown', at, under)
      win.dispatch('pointerup', at)
      win.dispatch('click', at, under)
    }
    return { win, fold, close, off, tap }
  }

  it('on the scene: closes it and does nothing else (no fold, nothing opened under the finger)', () => {
    const { fold, close, off, tap } = setup()
    const opened = vi.fn()
    tap(canvas, opened)
    expect(close).toHaveBeenCalledTimes(1)
    expect(fold).not.toHaveBeenCalled()
    expect(opened).not.toHaveBeenCalled()
    // Closed, the next tap on the scene is the scene's again.
    off()
    tap(canvas, opened)
    expect(fold).toHaveBeenCalledTimes(1)
    expect(opened).toHaveBeenCalled()
  })

  it('on another chip or button: closes it and the button still does its job', () => {
    const { close, tap } = setup()
    const job = vi.fn()
    tap(button, job)
    expect(close).toHaveBeenCalledTimes(1)
    expect(job).toHaveBeenCalled()
  })

  it('inside its own panel: stays open', () => {
    const { close, tap } = setup()
    tap(inPanel)
    expect(close).not.toHaveBeenCalled()
  })
})

describe('a lower panel\'s cap follows the stack while it is open', () => {
  it('measures its place under the stack top as it opens, and again when the stack changes size', () => {
    let top = 120
    const props = new Map<string, string>()
    const stack = { getBoundingClientRect: () => ({ top: 12 }) }
    // Laid out straight in the stack: its offset and its place on the screen agree.
    const el = {
      closest: () => stack,
      getBoundingClientRect: () => ({ top }),
      get offsetTop() { return top - 12 },
      offsetParent: stack,
      style: { setProperty: (k: string, v: string) => { props.set(k, v) } },
    }
    const stop = trackPanelTop(el as never)
    expect(props.get('--hudpanel-top')).toBe('108px')
    // A chip came above it (the row wrapped): the stack's ResizeObserver measures it again.
    top = 170
    remeasurePanels()
    expect(props.get('--hudpanel-top')).toBe('158px')
    stop()
    top = 300
    remeasurePanels()
    expect(props.get('--hudpanel-top')).toBe('158px')
  })

  it('counts its layout place, not where a glide under way draws it', () => {
    const props = new Map<string, string>()
    const stack = { getBoundingClientRect: () => ({ top: 12 }) }
    // The row wrapped: laid out 155px under the stack's top, drawn 47px higher while the glide down starts.
    const el = {
      closest: () => stack,
      getBoundingClientRect: () => ({ top: 12 + 155 - 47 }),
      offsetTop: 155,
      offsetParent: stack,
      style: { setProperty: (k: string, v: string) => { props.set(k, v) } },
    }
    const stop = trackPanelTop(el as never)
    expect(props.get('--hudpanel-top')).toBe('155px')
    stop()
  })

  it('drawn where offsets do not reach the stack, reads its place off the screen', () => {
    const props = new Map<string, string>()
    const stack = { getBoundingClientRect: () => ({ top: 12 }) }
    const el = {
      closest: () => stack,
      getBoundingClientRect: () => ({ top: 90 }),
      offsetTop: 0,
      offsetParent: null,
      style: { setProperty: (k: string, v: string) => { props.set(k, v) } },
    }
    const stop = trackPanelTop(el as never)
    expect(props.get('--hudpanel-top')).toBe('78px')
    stop()
  })
})
