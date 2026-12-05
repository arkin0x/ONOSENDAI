/**
 * planeChip.test.tsx: the plane button under the compass (hud/PlaneChip.tsx,
 * hooks/usePlaneToggle.ts; owner, 2026-11-29). One thin button naming the plane
 * on show, in that plane's colour; a press calls the shared toggle (the store's
 * togglePlane, the same call as the view menu button and the P key); it follows
 * the plane in a view too; hidden, it draws nothing. The stylesheet: the
 * compass's exact width, GRAVITY's height and type, the position panel's
 * colours. No network.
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

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { PLANE_WORDS, PlaneChip } from '../PlaneChip'
import { ViewMenu } from '../ViewMenu'
import { useCyberspace } from '../../store/useCyberspace'

;(globalThis as { window?: unknown }).window ??= globalThis

const chips = (m: Mounted): Host[] => m.all().filter((h) => typeof h.props.className === 'string' && (h.props.className as string).split(' ').includes('planechip'))
/** What a chip says: its first child's text (the word, in its own span since the plates are centred by their ink). */
const textOf = (h: Host): string => {
  const c = h.props.children
  const first = Array.isArray(c) ? c[0] : c
  return typeof first === 'object' && first !== null ? String((first as { props: { children: unknown } }).props.children) : String(first)
}
const press = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {} }) }
const CSS = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
/** The first rule for exactly `sel`, its body. */
const rule = (sel: string): string => {
  const at = CSS.indexOf(`\n${sel} {`)
  expect(at, sel).toBeGreaterThan(-1)
  return CSS.slice(at, CSS.indexOf('}', at))
}

afterEach(() => { vi.restoreAllMocks() })

describe('the plane button', () => {
  it('names the plane on show in that plane\'s colour, and follows it', async () => {
    useCyberspace.setState({ plane: 0, headPlane: 0, anchorPlane: 0 })
    const m = await mount(<PlaneChip />)
    expect(chips(m)).toHaveLength(1)
    expect(textOf(chips(m)[0])).toBe('D-SPACE')
    expect(chips(m)[0].props.className).toContain('planechip--0')
    useCyberspace.setState({ plane: 1, headPlane: 1, anchorPlane: 1 })
    await settled()
    expect(textOf(chips(m)[0])).toBe('I-SPACE')
    expect(chips(m)[0].props.className).toContain('planechip--1')
  })

  it('calls the shared toggle on every press', async () => {
    useCyberspace.setState({ plane: 0, headPlane: 0, anchorPlane: 0 })
    const toggle = vi.fn()
    useCyberspace.setState({ togglePlane: toggle } as never)
    const m = await mount(<PlaneChip />)
    press(chips(m)[0])
    expect(toggle).toHaveBeenCalledTimes(1)
    press(chips(m)[0])
    expect(toggle).toHaveBeenCalledTimes(2)
  })

  it('draws nothing while hidden', async () => {
    const m = await mount(<PlaneChip hidden />)
    expect(chips(m)).toHaveLength(0)
  })

  it('is the compass\'s exact width, 44px tall, in the house chamfer and the position panel\'s plane colours', () => {
    const chip = rule('.planechip')
    expect(chip).toContain('width: var(--compass-size);')
    expect(chip).toContain('height: var(--planechip-h);')
    // A finger's 44px since the decluttered layout (owner, 2026-12-03), its key printed under the word.
    expect(CSS).toContain('--planechip-h: 44px;')
    expect(CSS).not.toContain('--planechip-w')
    // The house chamfer draws its line (hud/ui/chamfer.css), never a border: the button's own is off.
    expect(chip).toContain('border: 0;')
    expect(chip).not.toMatch(/\bborder: [1-9]/)
    expect(chip).toContain('--border-c: rgba(var(--plane-rgb), 0.85);')
    // The position panel's plane tags: DATASPACE in the accent, IDEASPACE in violet.
    expect(rule('.plane--0')).toContain('color: var(--accent);')
    expect(rule('.plane--1')).toContain('color: #c07dff;')
    expect(CSS).toContain('.planechip--0 { --plane-c: var(--accent, #00e5ff); --plane-rgb: 0, 229, 255; }')
    expect(CSS).toContain('.planechip--1 { --plane-c: #c07dff; --plane-rgb: 192, 125, 255; }')
    // The view menu and the bars that stop short of the compass follow its size and the button's height.
    expect(CSS).toContain('--viewmenu-top: calc(12px + var(--compass-size) + 6px + var(--planechip-h) + 6px);')
    expect(CSS).toContain('--compass-reserve: calc(var(--compass-right) + var(--compass-size) + 8px);')
  })

  it('in first person (WALK, TERRAIN) is only the letter on the compass\'s corner, D or I, and takes no tap', async () => {
    useCyberspace.setState({ plane: 0, headPlane: 0, anchorPlane: 0, walking: true })
    try {
      const m = await mount(<PlaneChip />)
      expect(chips(m)).toHaveLength(0)
      const letter = (): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes('planeletter'))
      expect(textOf(letter()!)).toBe('D')
      expect(letter()!.props.onPointerDown).toBeUndefined()
      useCyberspace.setState({ plane: 1, headPlane: 1, anchorPlane: 1 })
      await settled()
      expect(textOf(letter()!)).toBe('I')
      expect(letter()!.props.className).toContain('planeletter--1')
      // Back in a view with a cursor, the button.
      useCyberspace.setState({ walking: false })
      await settled()
      expect(letter()).toBeUndefined()
      expect(chips(m)).toHaveLength(1)
      await m.unmount()
    } finally { useCyberspace.setState({ walking: false }) }
  })

  it('in first person the view menu carries the flip, first; with a cursor it does not', async () => {
    const toggle = vi.fn()
    useCyberspace.setState({ plane: 0, headPlane: 0, anchorPlane: 0, walking: true, togglePlane: toggle } as never)
    try {
      const m = await mount(<ViewMenu onClose={() => {}} />)
      const flip = chips(m)
      expect(flip).toHaveLength(1)
      expect(textOf(flip[0])).toBe('D-SPACE')
      press(flip[0])
      expect(toggle).toHaveBeenCalledTimes(1)
      await m.unmount()
      useCyberspace.setState({ walking: false })
      const v = await mount(<ViewMenu onClose={() => {}} />)
      expect(chips(v)).toHaveLength(0)
      await v.unmount()
    } finally { useCyberspace.setState({ walking: false }) }
  })

  it('says each plane in a word that fits the 52px phone compass at the button\'s type', () => {
    // A monospace cell at 7.5px is about 4.5px, plus 0.1em of spacing: 7 characters is about 37px.
    expect(CSS).toContain('.planechip { flex-direction: column; gap: 3px; font-size: 7.5px; letter-spacing: 0.1em; }')
    for (const w of PLANE_WORDS) expect(w.length * (7.5 * 0.6 + 7.5 * 0.1)).toBeLessThan(52 - 8)
  })
})

describe('the view menu', () => {
  it('has no plane button now that the one under the compass is always in view: BACK, TOP and SUN in one row', async () => {
    const m = await mount(<ViewMenu onClose={() => {}} />)
    const text = (h: Host): string => [h.props.children].flat().filter((c) => typeof c === 'string').join('')
    const ops = m.all().filter((h) => typeof h.props.className === 'string' && (h.props.className as string).split(' ').includes('viewmenu__op'))
    expect(ops.map(text)).toEqual(['BACK', 'TOP', 'SUN'])
    expect(m.all().some((h) => /[DI]-SPACE/.test(text(h)))).toBe(false)
    const rows = m.all().filter((h) => typeof h.props.className === 'string' && (h.props.className as string).split(' ').includes('viewmenu__row'))
    expect(rows).toHaveLength(1)
    expect(CSS).toContain('.viewmenu__row--three { grid-template-columns: repeat(3, 1fr); }')
    await m.unmount()
  })
})

