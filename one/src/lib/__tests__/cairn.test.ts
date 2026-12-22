/**
 * cairn.test.ts: cairns as ONOSENDAI makes and reads them (lib/cairn.ts;
 * glyphbyte spec/CAIRN.md and spec/GLYPHBYTE.md).
 *
 * Nothing here is published: events are signed with a throwaway key made in
 * the test, or are the spec's own example, which was never published.
 */

import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools'
import {
  CAIRN_KIND, bytesHex, cairnPlace, cairnTemplate, contentUrls, glyphLink, idBytes, matchCairns, parseGlyphHex,
  parseGlyphRoute, placeCairnUrl, refusedScheme, urlHost, validateCairn,
} from '../cairn'
import type { NostrEvent } from '../events'
import { glyphWords } from '../glyphbyte/words'
import { GLYPH_ICONS } from '../glyphbyte/shapes'
import { Glyph, GlyphRow } from '../../hud/ui/Glyph'

const FULL = 'b'.repeat(63) + '1'
const PLACE_URL = `https://www.onosendai.tech/C/${FULL}`

/** CAIRN.md's example, signed with a fresh key and never published. */
const SPEC_EXAMPLE: NostrEvent = {
  kind: 1738,
  id: '50e4e5e0ec933d2b12b0e0cbe49b062ce38870d73d901830b528d748b8e5467a',
  pubkey: 'a97754301f691c73ac24eb50a932f006b1fba4f33fff10b59ddb44455b7473b2',
  created_at: 1790000000,
  tags: [
    ['r', 'https://example.com/menu?table=4'],
    ['alt', 'Cairn: https://example.com/menu?table=4'],
  ],
  content: 'https://example.com/menu?table=4 lunch menu for table 4',
  sig: 'd66bc5bb94906f734e154879a0fd4775833679afdc868a2264a61b8964153413daa1743f1a4c5850ff6de5e0de8eac354fef5b3d923057f8d1fbc75ce7a4ca04',
}

function cairnWith(id: string, url: string, extra: Partial<NostrEvent> = {}): NostrEvent {
  return { id, pubkey: 'p'.repeat(64), sig: 's', ...cairnTemplate(url, 1), ...extra }
}

describe('a place\'s cairn', () => {
  it('carries the canonical /C/ link: r, the URL as content, and the alt the spec asks for', () => {
    expect(placeCairnUrl(FULL.toUpperCase())).toBe(PLACE_URL)
    const t = cairnTemplate(PLACE_URL, 1790000000)
    expect(t).toEqual({ kind: 1738, created_at: 1790000000, content: PLACE_URL, tags: [['r', PLACE_URL], ['alt', `Cairn: ${PLACE_URL}`]] })
  })

  it('signed with a throwaway key, it is a valid cairn whose first 6 bytes are its glyphs', () => {
    const sk = generateSecretKey()
    const ev = finalizeEvent(cairnTemplate(PLACE_URL, 1790000000), sk) as unknown as NostrEvent
    expect(verifyEvent(ev as never)).toBe(true)
    expect(ev.pubkey).toBe(getPublicKey(sk))
    expect(validateCairn(ev)).toEqual({ ok: true, url: PLACE_URL, errors: [] })
    expect(bytesHex(idBytes(ev.id))).toBe(ev.id.slice(0, 12))
    expect(glyphLink(ev.id)).toBe(`https://www.onosendai.tech/G/${ev.id.slice(0, 12)}`)
  })
})

describe('validateCairn (CAIRN.md, Event format)', () => {
  it('takes the spec\'s own example, and reads its glyphs as the spec says them', () => {
    expect(validateCairn(SPEC_EXAMPLE)).toEqual({ ok: true, url: 'https://example.com/menu?table=4', errors: [] })
    expect(idBytes(SPEC_EXAMPLE.id).map(glyphWords)).toEqual([
      'arrow, no dots',
      'star, dot top-right',
      'star, dots top-right, bottom-left',
      'star, no dots',
      'star, dots top-left, top-right',
      'tree, dots bottom-right, bottom-left',
    ])
  })

  it('refuses another kind, no r tag, two r tags, a relative r, a wrong alt, and content URLs that miss the r URL', () => {
    const ok = cairnTemplate('https://a.example/x', 1)
    expect(validateCairn({ ...ok, kind: 1 }).ok).toBe(false)
    expect(validateCairn({ ...ok, tags: [['alt', 'Cairn: https://a.example/x']] }).ok).toBe(false)
    expect(validateCairn({ ...ok, tags: [['r', 'https://a.example/x'], ['r', 'https://b.example/']] }).ok).toBe(false)
    expect(validateCairn({ ...ok, content: '', tags: [['r', '/C/abc']] }).ok).toBe(false)
    expect(validateCairn({ ...ok, tags: [['r', 'https://a.example/x'], ['alt', 'Cairn: https://b.example/']] }).ok).toBe(false)
    expect(validateCairn({ ...ok, content: 'https://b.example/ only' }).ok).toBe(false)
  })

  it('allows empty content, content with no URL, and no alt tag', () => {
    expect(validateCairn({ kind: CAIRN_KIND, content: '', tags: [['r', 'https://a.example/x']] }).ok).toBe(true)
    expect(validateCairn({ kind: CAIRN_KIND, content: 'lunch', tags: [['r', 'https://a.example/x']] }).ok).toBe(true)
  })

  it('splits content at ASCII whitespace only and compares whole tokens', () => {
    expect(contentUrls('see https://a.example/x, now\nhttps://b.example/', 'https://a.example/x')).toEqual(['https://a.example/x,', 'https://b.example/'])
    expect(contentUrls('nostr:npub1x and more', 'nostr:npub1x')).toEqual(['nostr:npub1x'])
    // "https://a.example/x," is not the r URL, but https://b.example/ is not either: invalid.
    expect(validateCairn({ kind: CAIRN_KIND, content: 'https://a.example/x, https://b.example/', tags: [['r', 'https://a.example/x']] }).ok).toBe(false)
  })
})

describe('matchCairns: the prefix is matched here, on the page', () => {
  const a = cairnWith('50e4e5e0ec93' + '0'.repeat(52), PLACE_URL, { created_at: 20 })
  const b = cairnWith('50e4e5e0ec93' + '1'.repeat(52), 'https://example.com/', { created_at: 10 })
  const other = cairnWith('50e4e5e0ec94' + '0'.repeat(52), PLACE_URL)
  const invalid = { ...cairnWith('50e4e5e0ec93' + '2'.repeat(52), PLACE_URL), tags: [] as string[][] }
  const note = { ...cairnWith('50e4e5e0ec93' + '3'.repeat(52), PLACE_URL), kind: 1 }

  it('keeps every valid cairn that starts with the prefix, once each, oldest first', () => {
    const got = matchCairns([a, b, other, invalid, note, a], '50e4e5e0ec93')
    expect(got.map((m) => m.event.id)).toEqual([b.id, a.id])
    expect(got[1].place).toEqual({ kind: 'full', hex: FULL })
    expect(got[0].place).toBeNull()
  })

  it('takes a longer prefix and any case', () => {
    expect(matchCairns([a, b], '50E4E5E0EC9300').map((m) => m.event.id)).toEqual([a.id])
  })

  it('never resolves from fewer than 6 bytes, nor from something that is not hex', () => {
    expect(matchCairns([a, b], '50e4e5e0ec9')).toEqual([])
    expect(matchCairns([a, b], '')).toEqual([])
    expect(matchCairns([a, b], '50e4e5e0ec9z')).toEqual([])
  })

  it('reads the destination from r, never from the content', () => {
    const decoy = cairnWith('50e4e5e0ec93' + '4'.repeat(52), 'https://example.com/', { content: `https://example.com/ ${PLACE_URL}` })
    const [m] = matchCairns([decoy], '50e4e5e0ec93')
    expect(m.url).toBe('https://example.com/')
    expect(m.place).toBeNull()
  })
})

describe('refused URLs (CAIRN.md, reader rule 5)', () => {
  it('refuses javascript:, data:, vbscript: and file:, in any case and with whitespace or controls inside', () => {
    expect(refusedScheme('javascript:alert(1)')).toBe('javascript')
    expect(refusedScheme('JavaScript:alert(1)')).toBe('javascript')
    expect(refusedScheme(' java\tscript:alert(1)')).toBe('javascript')
    expect(refusedScheme('java\nscript:alert(1)')).toBe('javascript')
    expect(refusedScheme('\u0001javascript:x')).toBe('javascript')
    expect(refusedScheme('data:text/html,<b>x</b>')).toBe('data')
    expect(refusedScheme('VBScript:msgbox')).toBe('vbscript')
    expect(refusedScheme('file:///etc/passwd')).toBe('file')
  })

  it('lets every other scheme through to be shown', () => {
    expect(refusedScheme('https://example.com/')).toBeNull()
    expect(refusedScheme('http://example.com/')).toBeNull()
    expect(refusedScheme('nostr:npub1x')).toBeNull()
    expect(refusedScheme('https://example.com/javascript:')).toBeNull()
  })

  it('a refused URL is matched and listed, marked, never a place', () => {
    const ev = cairnWith('aaaaaaaaaaaa' + '0'.repeat(52), 'javascript:alert(1)', { content: '' })
    const [m] = matchCairns([ev], 'aaaaaaaaaaaa')
    expect(m.refused).toBe('javascript')
    expect(m.place).toBeNull()
  })
})

describe('cairnPlace: which URLs are ONOSENDAI places', () => {
  it('an https /C/ link on onosendai.tech, with or without www, a place or a region', () => {
    expect(cairnPlace(PLACE_URL)).toEqual({ kind: 'full', hex: FULL })
    expect(cairnPlace(`https://onosendai.tech/C/${FULL}`)).toEqual({ kind: 'full', hex: FULL })
    expect(cairnPlace('https://www.onosendai.tech/c/AB12')).toEqual({ kind: 'prefix', hex: 'ab12' })
    expect(cairnPlace(`${PLACE_URL}?x=1#y`)).toEqual({ kind: 'full', hex: FULL })
  })

  it('nothing else: another host, http, a port, a login, a lookalike, another path, a /C/ with no coordinate', () => {
    expect(cairnPlace(`https://evil.example/C/${FULL}`)).toBeNull()
    expect(cairnPlace(`https://www.onosendai.tech.evil.example/C/${FULL}`)).toBeNull()
    expect(cairnPlace(`https://evilonosendai.tech/C/${FULL}`)).toBeNull()
    expect(cairnPlace(`http://www.onosendai.tech/C/${FULL}`)).toBeNull()
    expect(cairnPlace(`https://www.onosendai.tech:8443/C/${FULL}`)).toBeNull()
    expect(cairnPlace(`https://me@www.onosendai.tech/C/${FULL}`)).toBeNull()
    expect(cairnPlace('https://www.onosendai.tech/tv')).toBeNull()
    expect(cairnPlace('https://www.onosendai.tech/C/xyz')).toBeNull()
    expect(cairnPlace('javascript://www.onosendai.tech/C/ab12')).toBeNull()
  })

  it('shows a URL by its host, or its scheme when it has none', () => {
    expect(urlHost('https://Example.com:8080/x')).toBe('example.com:8080')
    expect(urlHost('nostr:npub1x')).toBe('nostr')
    expect(urlHost('not a url')).toBe('')
  })
})

describe('the glyphs, typed or linked', () => {
  it('parseGlyphHex takes 6 to 32 whole bytes of hex, in a run, in pairs, or as a /G/ link', () => {
    expect(parseGlyphHex('50e4e5e0ec93')).toBe('50e4e5e0ec93')
    expect(parseGlyphHex('  50 E4 e5 e0 ec 93 ')).toBe('50e4e5e0ec93')
    expect(parseGlyphHex('50:e4:e5:e0:ec:93')).toBe('50e4e5e0ec93')
    expect(parseGlyphHex('50-e4-e5-e0-ec-93-3d-2b')).toBe('50e4e5e0ec933d2b')
    expect(parseGlyphHex('G/50e4e5e0ec93')).toBe('50e4e5e0ec93')
    expect(parseGlyphHex('/g/50e4e5e0ec93/')).toBe('50e4e5e0ec93')
    expect(parseGlyphHex('https://www.onosendai.tech/G/50e4e5e0ec93?x=1')).toBe('50e4e5e0ec93')
    expect(parseGlyphHex(SPEC_EXAMPLE.id)).toBe(SPEC_EXAMPLE.id)
  })

  it('and nothing shorter than 6 bytes, longer than an id, ending in half a byte, or not hex', () => {
    expect(parseGlyphHex('50e4e5e0ec933')).toBeNull()
    expect(parseGlyphHex('50 e4 e5 e0 ec 93 3')).toBeNull()
    expect(parseGlyphHex('/G/50e4e5e0ec933')).toBeNull()
    expect(parseGlyphHex(SPEC_EXAMPLE.id.slice(0, 63))).toBeNull()
    expect(parseGlyphHex('50e4e5e0ec9')).toBeNull()
    expect(parseGlyphHex('')).toBeNull()
    expect(parseGlyphHex(SPEC_EXAMPLE.id + '0')).toBeNull()
    expect(parseGlyphHex('50e4e5e0ec9g')).toBeNull()
    expect(parseGlyphHex(`https://www.onosendai.tech/C/${FULL}`)).toBeNull()
  })

  it('parseGlyphRoute: /G/<hex> is a lookup, /G/ with anything else is invalid, any other path is not one', () => {
    expect(parseGlyphRoute('/G/50e4e5e0ec93')).toEqual({ kind: 'prefix', hex: '50e4e5e0ec93' })
    expect(parseGlyphRoute('/g/50E4E5E0EC93/')).toEqual({ kind: 'prefix', hex: '50e4e5e0ec93' })
    expect(parseGlyphRoute(`/G/${SPEC_EXAMPLE.id}`)).toEqual({ kind: 'prefix', hex: SPEC_EXAMPLE.id })
    expect(parseGlyphRoute('/G/50e4e5')).toEqual({ kind: 'invalid', raw: '50e4e5' })
    expect(parseGlyphRoute('/G/50e4e5e0ec933')).toEqual({ kind: 'invalid', raw: '50e4e5e0ec933' })
    expect(parseGlyphRoute('/G/')).toEqual({ kind: 'invalid', raw: '' })
    expect(parseGlyphRoute('/C/50e4e5e0ec93')).toBeNull()
    expect(parseGlyphRoute('/')).toBeNull()
    expect(parseGlyphRoute('/Gx/50e4e5e0ec93')).toBeNull()
  })
})

describe('the glyph drawing (hud/ui/Glyph.tsx, GlyphByte v2 as the spec draws it)', () => {
  it('has the 16 icons of GlyphByte format 2, in order', () => {
    expect(GLYPH_ICONS.map((i) => i.name)).toEqual(['house', 'heart', 'drop', 'moon', 'crown', 'arrow', 'box', 'triangle', 'pie', 'tree', 'plus', 'flag', 'x', 'bolt', 'star', 'fish'])
  })

  it('draws a glyph\'s dots for its low bits, and a row of six with its words', () => {
    const one = renderToString(createElement(Glyph, { byte: 0xef }))
    expect(one.match(/<circle/g)?.length).toBe(4)
    expect(one).toContain('aria-label="star, dots top-left, top-right, bottom-right, bottom-left"')
    expect(renderToString(createElement(Glyph, { byte: 0x50 })).match(/<circle/g)).toBeNull()
    const row = renderToString(createElement(GlyphRow, { bytes: idBytes(SPEC_EXAMPLE.id) }))
    // Six frames, one start dot.
    expect(row.match(/<rect/g)?.length).toBe(6)
    expect(row).toContain('arrow, no dots; star, dot top-right;')
  })
})
