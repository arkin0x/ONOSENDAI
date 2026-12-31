/**
 * The Official panel's last row is arkinox's nostr profile, with its mark. His
 * X account is not listed (arkinox, 2026-12-28: "remove my X handle from the
 * official links").
 */
import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ARKINOX_PUBKEY, LinksPanel, OFFICIAL, openProfileHere } from '../LinksPanel'
import { useProfileView } from '../../store/useProfileView'

// The npub in the cyberspace repo's AUTHOR file.
const NPUB = 'npub1arkn0xxxll4llgy9qxkrncn3vc4l69s0dz8ef3zadykcwe7ax3dqrrh43w'

afterEach(() => { useProfileView.getState().close() })

describe('Official links: arkinox on nostr, no X', () => {
  const html = renderToStaticMarkup(<LinksPanel />)
  // Each link's href and inner markup, and whether it opens in a new tab with the panel's rel.
  const links = [...html.matchAll(/<a ([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => {
    const attrs = m[1]
    const href = /href="([^"]+)"/.exec(attrs)?.[1] ?? ''
    const newTab = attrs.includes('target="_blank"') && attrs.includes('rel="noopener noreferrer"')
    return [attrs, href, m[2], newTab] as const
  })

  it('ends with nostr after the TV, has no X link, every row opening in a new tab', () => {
    expect(links).toHaveLength(OFFICIAL.length)
    expect(links.every((m) => m[3])).toBe(true)
    expect(links.at(-1)?.[1]).toBe(`https://njump.me/${NPUB}`)
    expect(links.at(-2)?.[1]).toBe('https://www.youtube.com/@onosendaitv')
    expect(links.some((m) => /x\.com|twitter\.com/.test(m[1]))).toBe(false)
    expect(html).not.toContain('X logo')
  })

  it('gives the nostr row its labelled mark before the name, and no other row a mark', () => {
    const nostr = links.at(-1)?.[2] ?? ''
    expect(nostr).toMatch(/^<svg[^>]*aria-label="nostr logo"[\s\S]*<\/svg>arkinox on nostr$/)
    expect(links.slice(0, -1).every((m) => !m[2].includes('<svg'))).toBe(true)
  })

  it('opens the nostr profile in the app on a plain tap, and keeps the link otherwise', () => {
    let prevented = 0
    const click = (over: Partial<Parameters<typeof openProfileHere>[0]> = {}) =>
      openProfileHere({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault: () => { prevented++ }, stopPropagation: () => {}, ...over }, ARKINOX_PUBKEY)
    useProfileView.getState().close()
    click({ metaKey: true })
    click({ button: 1 })
    expect(prevented).toBe(0)
    expect(useProfileView.getState().pubkey).toBeNull()
    click()
    expect(prevented).toBe(1)
    expect(useProfileView.getState().pubkey).toBe(ARKINOX_PUBKEY)
  })
})
