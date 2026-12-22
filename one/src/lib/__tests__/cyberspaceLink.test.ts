/**
 * cyberspaceLink.test.ts - `cyberspace:<hex>` and `web+cyberspace:<hex>`
 * links (owner, 2026-12-10): what a link parses to (exactly what /C/<hex>
 * does), where the /link handler sends one, the links found in text, the
 * View box and PASTE taking them, and the manifest and rewrite that bring
 * them to the app.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { parseCoordRoute, typedCoordRoute } from '../coordRoute'
import { handlerLink, handlerTarget, handlerUrl, hasCyberspaceLink, isHandlerPath, linkPieces, parseCyberspaceLink, takeCyberspaceLinkRoute, HANDLER_PATH, WEB_SCHEME } from '../cyberspaceLink'
import { parseDestination } from '../portal'
import { KEY_TEXT_PREFIX } from '../inventory'

const FULL = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9f'
const MIDWEST = '56db6db6db6db6db6db6dbad'

describe('parseCyberspaceLink: the body is read exactly as a /C/ path', () => {
  it('reads a region and a full coordinate in both schemes', () => {
    for (const scheme of ['cyberspace:', 'web+cyberspace:']) {
      expect(parseCyberspaceLink(`${scheme}${MIDWEST}`), scheme).toEqual({ kind: 'prefix', hex: MIDWEST })
      expect(parseCyberspaceLink(`${scheme}${FULL}`), scheme).toEqual({ kind: 'full', hex: FULL })
      expect(parseCyberspaceLink(`${scheme}a`), scheme).toEqual({ kind: 'prefix', hex: 'a' })
    }
  })

  it('agrees with parseCoordRoute on every body /C/ takes or refuses', () => {
    const bodies = [MIDWEST, FULL, 'A', MIDWEST.toUpperCase(), `0x${MIDWEST}`, `${MIDWEST}/`, `${MIDWEST}//`, `%35%36db`, `${FULL}0`, 'xyz', '56zz', '%2056db%20', 'f'.repeat(64), 'f'.repeat(65)]
    for (const body of bodies) {
      const want = parseCoordRoute(`/C/${body}`)
      const got = parseCyberspaceLink(`cyberspace:${body}`)
      expect(got?.kind, body).toBe(want?.kind)
      if (want && want.kind !== 'invalid' && got && got.kind !== 'invalid') expect(got.hex, body).toBe(want.hex)
    }
  })

  it('lowercases the hex and takes the scheme in any case, as URI schemes are', () => {
    expect(parseCyberspaceLink(`CYBERSPACE:${MIDWEST.toUpperCase()}`)).toEqual({ kind: 'prefix', hex: MIDWEST })
    expect(parseCyberspaceLink(`Web+Cyberspace:${FULL.toUpperCase()}`)).toEqual({ kind: 'full', hex: FULL })
  })

  it('decodes the body once, as §2.5 does, and never the scheme: an encoded whole link is not a link', () => {
    expect(parseCyberspaceLink(`cyberspace:%35%36%64%62`)).toEqual({ kind: 'prefix', hex: '56db' })
    expect(parseCyberspaceLink('cyberspace:%2535')?.kind).toBe('invalid')
    expect(parseCyberspaceLink(encodeURIComponent(`web+cyberspace:${MIDWEST}`))).toBeNull()
  })

  it('raw whitespace anywhere in the body makes it invalid; encoded whitespace is trimmed as /C/ trims it; nothing is trimmed before the scheme', () => {
    for (const t of [`cyberspace: ${MIDWEST}`, `cyberspace:${MIDWEST} `, `Cyberspace: Faded`, `cyberspace:56\u00a0db`, `web+cyberspace:\t56db`, `cyberspace:56db\n`]) {
      expect(parseCyberspaceLink(t)?.kind, JSON.stringify(t)).toBe('invalid')
    }
    expect(parseCyberspaceLink(`cyberspace:%20${MIDWEST}%20`)).toEqual({ kind: 'prefix', hex: MIDWEST })
    expect(parseCyberspaceLink(` cyberspace:${MIDWEST}`)).toBeNull()
    expect(parseCyberspaceLink(`\ncyberspace:${MIDWEST}`)).toBeNull()
  })

  it('ignores a query or a fragment after the body and still opens the place', () => {
    expect(parseCyberspaceLink(`cyberspace:${MIDWEST}?mode=tv`)).toEqual({ kind: 'prefix', hex: MIDWEST })
    expect(parseCyberspaceLink(`web+cyberspace:${FULL}#here`)).toEqual({ kind: 'full', hex: FULL })
    expect(parseCyberspaceLink('cyberspace:?abc')?.kind).toBe('invalid')
  })

  it('64 characters are a place; 65 are not a coordinate', () => {
    expect(parseCyberspaceLink(`cyberspace:${'f'.repeat(64)}`)).toEqual({ kind: 'full', hex: 'f'.repeat(64) })
    expect(parseCyberspaceLink(`cyberspace:${'f'.repeat(65)}`)?.kind).toBe('invalid')
    expect(parseCyberspaceLink(`web+cyberspace:${FULL}0`)?.kind).toBe('invalid')
  })

  it('calls a link whose body is not hex invalid: the other cyberspace: words are never coordinates', () => {
    for (const t of ['cyberspace:region', 'cyberspace:door', 'cyberspace:lock', 'cyberspace:blueprint', 'cyberspace:item-listing:ab:cd', 'cyberspace:', 'web+cyberspace:', 'cyberspace:56zz', 'cyberspace://56db', 'web+cyberspace:/56db', 'cyberspace:56db%3Fx=1', 'cyberspace:-56db']) {
      expect(parseCyberspaceLink(t)?.kind, t).toBe('invalid')
    }
  })

  it('is null for text that is not one of these links at all, cyberspace-key: among it', () => {
    for (const t of [MIDWEST, `/C/${MIDWEST}`, `https://www.onosendai.tech/C/${MIDWEST}`, `${KEY_TEXT_PREFIX}{"id":"ab"}`, `cyberspace-key:${MIDWEST}`, `xcyberspace:${MIDWEST}`, `web-cyberspace:${MIDWEST}`, `nostr:${MIDWEST}`, '', 'cafe%20']) {
      expect(parseCyberspaceLink(t), t).toBeNull()
    }
  })
})

describe('the /link handler', () => {
  it('is registered and declared at /link?u=%s on this origin', () => {
    expect(WEB_SCHEME).toBe('web+cyberspace')
    expect(HANDLER_PATH).toBe('/link')
    expect(handlerUrl('https://www.onosendai.tech')).toBe('https://www.onosendai.tech/link?u=%s')
    expect(handlerUrl('http://localhost:5376/')).toBe('http://localhost:5376/link?u=%s')
  })

  it('answers at /link and /link/ in any case, nowhere else', () => {
    for (const p of ['/link', '/link/', '/LINK', '/Link/']) expect(isHandlerPath(p), p).toBe(true)
    for (const p of ['/', '/links', '/link/56db', '/C/link', '/linked']) expect(isHandlerPath(p), p).toBe(false)
  })

  it('sends a link to /C/<hex>, and anything else to the root', () => {
    expect(handlerTarget(`web+cyberspace:${MIDWEST}`)).toBe(`/C/${MIDWEST}`)
    expect(handlerTarget(`cyberspace:${FULL.toUpperCase()}`)).toBe(`/C/${FULL}`)
    for (const u of [null, '', 'cyberspace:region', `web cyberspace:${MIDWEST}`, `cyberspace:${'f'.repeat(65)}`, 'https://evil.example/', '//evil.example', `${KEY_TEXT_PREFIX}{}`, MIDWEST]) {
      expect(handlerTarget(u), String(u)).toBe('/')
    }
  })

  it('puts the address to /C/<hex> in place, so Back never lands on /link again', () => {
    const replaceState = vi.fn()
    const search = `?u=${encodeURIComponent(`web+cyberspace:${MIDWEST}`)}`
    expect(takeCyberspaceLinkRoute({ pathname: '/link', search }, { replaceState })).toBe(true)
    expect(replaceState).toHaveBeenCalledTimes(1)
    expect(replaceState).toHaveBeenCalledWith(null, '', `/C/${MIDWEST}`)
  })

  it('decodes the handler layer once and the body once: two layers, each once (§2.6)', () => {
    expect(handlerLink(`?u=${encodeURIComponent(`web+cyberspace:${MIDWEST}`)}`)).toBe(`web+cyberspace:${MIDWEST}`)
    // A + typed by hand stays a +, as RFC 3986 reads it.
    expect(handlerLink(`?u=web+cyberspace:${MIDWEST}`)).toBe(`web+cyberspace:${MIDWEST}`)
    expect(handlerLink(`?x=1&u=cyberspace%3Aab&u=cyberspace%3Acd`)).toBe('cyberspace:ab')
    expect(handlerLink('?x=1')).toBeNull()
    expect(handlerLink('?u=%zz')).toBeNull()
    const replaceState = vi.fn()
    // A body percent-encoded inside the link is decoded by the link's own reading.
    takeCyberspaceLinkRoute({ pathname: '/link/', search: `?u=${encodeURIComponent('cyberspace:%35%36db')}` }, { replaceState })
    takeCyberspaceLinkRoute({ pathname: '/link', search: `?u=web+cyberspace:${MIDWEST}?mode=tv` }, { replaceState })
    // A link encoded twice is a third layer: it is not a link, and lands on the root.
    takeCyberspaceLinkRoute({ pathname: '/link', search: `?u=${encodeURIComponent(encodeURIComponent(`cyberspace:${FULL}`))}` }, { replaceState })
    expect(replaceState.mock.calls.map((c) => c[2])).toEqual(['/C/56db', `/C/${MIDWEST}`, '/'])
  })

  it('lands a bad link on the root, quietly, and leaves every other address alone', () => {
    const replaceState = vi.fn()
    expect(takeCyberspaceLinkRoute({ pathname: '/link', search: '?u=cyberspace%3Aregion' }, { replaceState })).toBe(true)
    expect(takeCyberspaceLinkRoute({ pathname: '/link', search: '' }, { replaceState })).toBe(true)
    expect(takeCyberspaceLinkRoute({ pathname: '/link', search: '?u=%E0%A4%A' }, { replaceState })).toBe(true)
    expect(replaceState.mock.calls.map((c) => c[2])).toEqual(['/', '/', '/'])
    replaceState.mockClear()
    expect(takeCyberspaceLinkRoute({ pathname: `/C/${MIDWEST}`, search: '?u=cyberspace:ab' }, { replaceState })).toBe(false)
    expect(takeCyberspaceLinkRoute({ pathname: '/', search: '' }, { replaceState })).toBe(false)
    expect(replaceState).not.toHaveBeenCalled()
  })

  it('never throws where there is no history', () => {
    const replaceState = (): void => { throw new Error('SecurityError') }
    expect(takeCyberspaceLinkRoute({ pathname: '/link', search: `?u=cyberspace:${MIDWEST}` }, { replaceState })).toBe(true)
  })
})

describe('linkPieces: the links in a line of text', () => {
  it('finds links in both schemes among words, as written', () => {
    expect(linkPieces(`meet at cyberspace:${MIDWEST} and web+cyberspace:${FULL}.`)).toEqual([
      { text: 'meet at ' },
      { text: `cyberspace:${MIDWEST}`, hex: MIDWEST },
      { text: ' and ' },
      { text: `web+cyberspace:${FULL}`, hex: FULL },
      { text: '.' },
    ])
  })

  it('opens an uppercase link at its lowercase hex, and a link alone is one piece', () => {
    expect(linkPieces(`CYBERSPACE:${MIDWEST.toUpperCase()}`)).toEqual([{ text: `CYBERSPACE:${MIDWEST.toUpperCase()}`, hex: MIDWEST }])
    expect(linkPieces(`(cyberspace:56db)`)).toEqual([{ text: '(' }, { text: 'cyberspace:56db', hex: '56db' }, { text: ')' }])
  })

  it('leaves the words that only look like one: other cyberspace: words, 65 hex, cyberspace-key:, a scheme inside a word', () => {
    for (const t of ['cyberspace:region', 'the cyberspace:door kdf', 'cyberspace:blueprint', `cyberspace:${'f'.repeat(65)}`, `cyberspace:${MIDWEST}zz`, `${KEY_TEXT_PREFIX}{"id":"${MIDWEST}"}`, `xcyberspace:${MIDWEST}`, `a.cyberspace:${MIDWEST}`, `see /C/${MIDWEST}`, 'plain words']) {
      expect(hasCyberspaceLink(t), t).toBe(false)
      expect(linkPieces(t), t).toEqual([{ text: t }])
    }
  })

  it('leaves a link inside a URL or another scheme, and the hex start of a body that is not a coordinate', () => {
    for (const t of [`https://x/cyberspace:${MIDWEST}`, `https://x.example/?q=cyberspace:${MIDWEST}`, `nostr:cyberspace:${MIDWEST}`, `a=web+cyberspace:${MIDWEST}`, `cyberspace:${MIDWEST}%zz`, `cyberspace:${MIDWEST}%20`, `cyberspace:${MIDWEST}/cd`, `cyberspace:ab/`]) {
      expect(hasCyberspaceLink(t), t).toBe(false)
    }
    // A query, a fragment or punctuation after the hex still leaves the link.
    for (const t of [`cyberspace:${MIDWEST}?mode=tv`, `cyberspace:${MIDWEST}#x`, `(cyberspace:${MIDWEST}),`, `"cyberspace:${MIDWEST}"`]) {
      expect(linkPieces(t).find((p) => 'hex' in p), t).toEqual({ text: `cyberspace:${MIDWEST}`, hex: MIDWEST })
    }
  })

  it('keeps empty text as one empty piece', () => {
    expect(linkPieces('')).toEqual([{ text: '' }])
  })
})

describe('inputs that take a /C/ link take both link forms', () => {
  it('the View box trims what the player typed before reading the link, and only that', () => {
    expect(typedCoordRoute(`  cyberspace:${MIDWEST}\n`)).toEqual({ kind: 'prefix', hex: MIDWEST })
    expect(typedCoordRoute(`cyberspace: ${MIDWEST}`)?.kind).toBe('invalid')
  })

  it('the View box: a region opens as the link does, a whole coordinate as a place', () => {
    expect(typedCoordRoute(`cyberspace:${MIDWEST}`)).toEqual({ kind: 'prefix', hex: MIDWEST })
    expect(typedCoordRoute(` web+cyberspace:${MIDWEST.toUpperCase()} `)).toEqual({ kind: 'prefix', hex: MIDWEST })
    expect(typedCoordRoute(`web+cyberspace:${FULL}`)).toEqual({ kind: 'full', hex: FULL })
    expect(typedCoordRoute(`cyberspace:${MIDWEST}?mode=view`)).toEqual({ kind: 'prefix', hex: MIDWEST })
  })

  it('the View box refuses a cyberspace: link that names no coordinate, without a place lookup', () => {
    expect(typedCoordRoute('cyberspace:region')?.kind).toBe('invalid')
    expect(typedCoordRoute(`cyberspace:${'a'.repeat(65)}`)?.kind).toBe('invalid')
  })

  it('the View box still looks up cyberspace-key: text and place names as before', () => {
    expect(typedCoordRoute(`${KEY_TEXT_PREFIX}{}`)).toBeNull()
    expect(typedCoordRoute('cafe')).toBeNull()
  })

  it("a portal's PASTE: a whole coordinate in either form; a region is no destination", () => {
    expect(parseDestination(`cyberspace:${FULL}`)).toBe(FULL)
    expect(parseDestination(`web+cyberspace:${FULL.toUpperCase()}`)).toBe(FULL)
    expect(parseDestination(`cyberspace:${MIDWEST}`)).toBeNull()
    expect(parseDestination('cyberspace:region')).toBeNull()
    expect(parseDestination(`https://www.onosendai.tech/C/${FULL}`)).toBe(FULL)
  })
})

describe('what brings a link to the app', () => {
  it('the web manifest declares web+cyberspace, so an installed app handles it', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../../public/site.webmanifest', import.meta.url), 'utf8')) as { protocol_handlers?: Array<{ protocol: string; url: string }> }
    expect(manifest.protocol_handlers).toEqual([{ protocol: WEB_SCHEME, url: `${HANDLER_PATH}?u=%s` }])
  })

  it('Vercel serves the app at /link', () => {
    const vercel = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8')) as { rewrites: Array<{ source: string; destination: string }> }
    const to = (source: string): string | undefined => vercel.rewrites.find((r) => r.source === source)?.destination
    expect(to('/link')).toBe('/index.html')
    expect(to('/link/')).toBe('/index.html')
  })
})
