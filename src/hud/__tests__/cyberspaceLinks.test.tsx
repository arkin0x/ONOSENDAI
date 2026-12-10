/**
 * cyberspaceLinks.test.tsx - `cyberspace:` links in the app (owner,
 * 2026-12-10): tappable in a chat line, opening the place in the app as a
 * /C/ link does; the handler's address opening the place as the /C/ link
 * would; and the Settings row that asks the browser to send the links here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
  // The page's own origin, for the address ALLOW registers.
  ;(globalThis as { location?: unknown }).location ??= { origin: 'http://localhost:5376', pathname: '/', search: '', hash: '' }
})
const opened = vi.hoisted(() => ({ links: [] as string[], left: 0 }))
vi.mock('../modalStack', async (o) => ({ ...(await o() as object), leaveModals: () => { opened.left++ } }))
vi.mock('../../store/useCoordRoute', async (o) => {
  const real = await o() as typeof import('../../store/useCoordRoute')
  return { ...real, openCoordLink: (hex: string) => { opened.links.push(hex) } }
})

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { mount, textOf } from '../../test/elementRoot'
import { LineText } from '../ChatDock'
import { CyberspaceLinkText } from '../CyberspaceLinkText'
import { CYBERSPACE_LINKS_HINT, CYBERSPACE_LINKS_REFUSED, CYBERSPACE_LINKS_TITLE, CyberspaceLinksSetting, canRegisterLinks, registerLinks } from '../CyberspaceLinksSetting'
import { takeCyberspaceLinkRoute } from '../../lib/cyberspaceLink'
import { startCoordRoute, useCoordRoute } from '../../store/useCoordRoute'
import { useCyberspace } from '../../store/useCyberspace'
import { prefixRegion } from '../../lib/coordRoute'

const FULL = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9f'
const MIDWEST = '56db6db6db6db6db6db6dbad'

/** A click as React hands one to onClick. */
function click(over: Partial<{ button: number; metaKey: boolean; ctrlKey: boolean }> = {}): { prevented: boolean; e: Record<string, unknown> } {
  const out = { prevented: false, e: {} as Record<string, unknown> }
  out.e = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over, preventDefault: () => { out.prevented = true }, stopPropagation: () => {} }
  return out
}

beforeEach(() => { opened.links.length = 0; opened.left = 0 })

describe('a cyberspace: link in a chat line', () => {
  it('is a link to its /C/ address, drawn as written, among the words and mentions', async () => {
    const m = await mount(createElement(LineText, { text: `come to web+cyberspace:${MIDWEST.toUpperCase()} now`, me: '' }))
    const links = m.all().filter((h) => h.type === 'a')
    expect(links).toHaveLength(1)
    expect(links[0].props.href).toBe(`/C/${MIDWEST}`)
    expect(links[0].props.className).toBe('cslink')
    expect(textOf(links[0])).toBe(`web+cyberspace:${MIDWEST.toUpperCase()}`)
    expect(m.says(`come to web+cyberspace:${MIDWEST.toUpperCase()} now`)).toBe(true)
    await m.unmount()
  })

  it('a tap opens the place in the app, as a /C/ link does, closing any modal first', async () => {
    const m = await mount(createElement(LineText, { text: `cyberspace:${FULL}`, me: '' }))
    const [a] = m.all().filter((h) => h.type === 'a')
    const c = click()
    ;(a.props.onClick as (e: unknown) => void)(c.e)
    expect(c.prevented).toBe(true)
    expect(opened.links).toEqual([FULL])
    expect(opened.left).toBe(1)
    await m.unmount()
  })

  it('Enter and Space on the link stay with it, so a row it sits in is not picked too', async () => {
    const m = await mount(createElement(CyberspaceLinkText, { text: 'cyberspace:56db' }))
    const [a] = m.all().filter((h) => h.type === 'a')
    for (const [key, stops] of [['Enter', true], [' ', true], ['a', false]] as const) {
      let stopped = false
      ;(a.props.onKeyDown as (e: unknown) => void)({ key, stopPropagation: () => { stopped = true } })
      expect(stopped, key).toBe(stops)
    }
    await m.unmount()
  })

  it('a click with a modifier is left to the browser, which opens the /C/ address in a new tab', async () => {
    const m = await mount(createElement(CyberspaceLinkText, { text: 'cyberspace:56db' }))
    const [a] = m.all().filter((h) => h.type === 'a')
    for (const over of [{ metaKey: true }, { ctrlKey: true }, { button: 1 }]) {
      const c = click(over)
      ;(a.props.onClick as (e: unknown) => void)(c.e)
      expect(c.prevented).toBe(false)
    }
    expect(opened.links).toEqual([])
    await m.unmount()
  })

  it('leaves a line without a link exactly as it was, and never links the other cyberspace: words', () => {
    for (const text of ['hello there', 'the cyberspace:region label', `cyberspace-key:{"id":"${MIDWEST}"}`, `cyberspace:${'f'.repeat(65)}`]) {
      const html = renderToStaticMarkup(createElement(LineText, { text, me: '' }))
      expect(html, text).not.toContain('<a')
    }
  })
})

describe('the handler address opens the place as the /C/ link would', () => {
  afterEach(() => { useCyberspace.getState().clearFocus(); useCoordRoute.setState({ region: null, label: null }) })

  it('/link?u=web+cyberspace:<region> becomes /C/<region> in place, and the region opens there', () => {
    const loc = { pathname: '/link', search: `?u=${encodeURIComponent(`web+cyberspace:${MIDWEST}`)}`, hash: '' }
    const replaceState = vi.fn((_s: unknown, _t: string, url: string) => { loc.pathname = url; loc.search = '' })
    expect(takeCyberspaceLinkRoute(loc, { replaceState })).toBe(true)
    expect(loc.pathname).toBe(`/C/${MIDWEST}`)
    const stop = startCoordRoute(loc, { replaceState })
    expect(useCoordRoute.getState().region?.prefix).toBe(MIDWEST)
    expect(useCyberspace.getState().focus?.position).toEqual(prefixRegion(MIDWEST).center)
    expect(replaceState).toHaveBeenCalledTimes(1)
    stop()
  })
})

describe('Settings > Interface > Open cyberspace links here', () => {
  const nav = globalThis.navigator as Navigator | undefined
  const real = nav ? Object.getOwnPropertyDescriptor(nav, 'registerProtocolHandler') : undefined
  const put = (fn: unknown): void => { Object.defineProperty(globalThis.navigator, 'registerProtocolHandler', { value: fn, configurable: true, writable: true }) }
  afterEach(() => {
    if (real) Object.defineProperty(globalThis.navigator, 'registerProtocolHandler', real)
    else if (globalThis.navigator) delete (globalThis.navigator as unknown as Record<string, unknown>).registerProtocolHandler
  })

  it('is not shown where the browser cannot take the links (Safari, the phone browsers)', () => {
    expect(canRegisterLinks({})).toBe(false)
    expect(canRegisterLinks(undefined)).toBe(false)
    if (globalThis.navigator) delete (globalThis.navigator as unknown as Record<string, unknown>).registerProtocolHandler
    expect(renderToStaticMarkup(createElement(CyberspaceLinksSetting))).toBe('')
  })

  it('says what it does in plain words, with ALLOW, and asks the browser only when ALLOW is pressed', async () => {
    const register = vi.fn()
    put(register)
    const m = await mount(createElement(CyberspaceLinksSetting))
    expect(m.says(CYBERSPACE_LINKS_TITLE)).toBe(true)
    expect(m.says(CYBERSPACE_LINKS_HINT)).toBe(true)
    expect(`${CYBERSPACE_LINKS_TITLE} ${CYBERSPACE_LINKS_HINT}`).not.toMatch(/—|–/)
    expect(register).not.toHaveBeenCalled()
    await m.press('ALLOW')
    expect(register).toHaveBeenCalledWith('web+cyberspace', 'http://localhost:5376/link?u=%s')
    expect(m.buttons('ASKED')).toHaveLength(1)
    expect(m.buttons('ALLOW')).toHaveLength(0)
    await m.unmount()
  })

  it('says so when the browser refuses to ask', async () => {
    put(() => { throw new DOMException('no', 'SecurityError') })
    const m = await mount(createElement(CyberspaceLinksSetting))
    await m.press('ALLOW')
    expect(m.says(CYBERSPACE_LINKS_REFUSED)).toBe(true)
    expect(m.buttons('ALLOW')).toHaveLength(1)
    await m.unmount()
  })

  it('shows with everything on screen, and not in the newcomer view, which keeps to the basics', async () => {
    put(vi.fn())
    const { setHudChoice } = await import('../../newcomer/useNewcomer')
    setHudChoice('everything')
    let m = await mount(createElement(CyberspaceLinksSetting))
    expect(m.says(CYBERSPACE_LINKS_TITLE)).toBe(true)
    await m.unmount()
    setHudChoice('newcomer')
    m = await mount(createElement(CyberspaceLinksSetting))
    expect(m.says(CYBERSPACE_LINKS_TITLE)).toBe(false)
    expect(m.all()).toHaveLength(0)
    await m.unmount()
    setHudChoice('everything')
  })

  it('registers web+cyberspace at /link?u=%s on the given origin', () => {
    const register = vi.fn()
    expect(registerLinks({ registerProtocolHandler: register }, 'https://www.onosendai.tech')).toBe(true)
    expect(register).toHaveBeenCalledWith('web+cyberspace', 'https://www.onosendai.tech/link?u=%s')
  })
})
