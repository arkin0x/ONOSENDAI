/**
 * cairn.ts: cairns, kind 1738 (glyphbyte spec/CAIRN.md), as ONOSENDAI uses
 * them (owner, 2026-12-19: "cairns solve the problem. put a cyberspace
 * coordinate into a cairn, get its 6 glyphs, and assume a cairn kind when
 * doing lookups").
 *
 * A cairn is a regular, immutable event that carries one URL in one `r` tag.
 * A place's cairn carries the place's /C/ link on the canonical site, the
 * same link the View panel copies, so the first 6 bytes of the cairn's id,
 * drawn as 6 GlyphByte glyphs, find the place again: a reader asks the
 * relays for kind 1738 and keeps the ids that start with those bytes.
 *
 * Reading follows the spec's reader rules: never fewer than 6 bytes; only
 * valid cairns whose id starts with the prefix; every match shown, none
 * opened without a tap; the destination is the `r` tag alone, never the
 * content; javascript:, data:, vbscript: and file: are refused.
 *
 * Pure: nothing here reads the store, the window or a relay.
 */

import { parseCoordRoute, type CoordRoute } from './coordRoute'
import type { EventTemplate, NostrEvent } from './events'

export const CAIRN_KIND = 1738
/** Readers never resolve a cairn from fewer bytes of its id (CAIRN.md, reader rule 1). */
export const CAIRN_MIN_BYTES = 6
export const CAIRN_MIN_HEX = CAIRN_MIN_BYTES * 2
/** How many glyphs a place's cairn is shown as. */
export const CAIRN_GLYPHS = 6

/** The site a place's cairn points at, whatever origin is serving the app (a preview, a dev server). */
export const CAIRN_ORIGIN = 'https://www.onosendai.tech'
/** The hosts a cairn's /C/ link may name to be read as an ONOSENDAI place. */
const PLACE_HOSTS = new Set(['www.onosendai.tech', 'onosendai.tech'])

/** The URL a place's cairn carries: the canonical /C/ link, as the View panel's LINK copies it. */
export function placeCairnUrl(coordHex: string): string {
  return `${CAIRN_ORIGIN}/C/${coordHex.toLowerCase()}`
}

/** The link a cairn's glyphs open as, for a QR code or a sticker: /G/ and the id's first 6 bytes. */
export function glyphLink(idHex: string, bytes = CAIRN_GLYPHS): string {
  return `${CAIRN_ORIGIN}/G/${idHex.slice(0, bytes * 2).toLowerCase()}`
}

/** The unsigned cairn for `url`: the URL alone as the content, and the `alt` the spec asks for. */
export function cairnTemplate(url: string, createdAt: number): EventTemplate {
  return { kind: CAIRN_KIND, created_at: createdAt, content: url, tags: [['r', url], ['alt', `Cairn: ${url}`]] }
}

/** The first `n` bytes of an event id, the glyphs. */
export function idBytes(idHex: string, n = CAIRN_GLYPHS): number[] {
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push(parseInt(idHex.slice(i * 2, i * 2 + 2), 16))
  return out
}

/** Bytes back to lowercase hex. */
export function bytesHex(bytes: readonly number[]): string {
  return bytes.map((b) => (b & 255).toString(16).padStart(2, '0')).join('')
}

// -- validity (CAIRN.md, "Event format") --------------------------------------

/**
 * The URLs in a cairn's content by the spec's rule: tokens split at ASCII
 * whitespace only, that begin with http:// or https://, or with the `r`
 * URL's own scheme and a colon. Whole tokens, no punctuation stripped.
 */
export function contentUrls(content: string, rUrl = ''): string[] {
  const i = rUrl.indexOf(':')
  const own = i > 0 ? rUrl.slice(0, i + 1) : null
  return content.split(/[\t\n\f\r ]+/).filter((t) => t !== '' && (t.startsWith('http://') || t.startsWith('https://') || (own !== null && t.startsWith(own))))
}

function isAbsoluteUri(s: string): boolean {
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) return false
  try { new URL(s); return true } catch { return false }
}

export interface CairnCheck { ok: boolean; url: string | null; errors: string[] }

/**
 * Whether an event is a valid cairn by the shape rules: kind 1738, exactly
 * one `r` tag holding an absolute URI, the content rule, and the `alt` rule.
 * The id and signature are the relay read's to check (lib/relay.ts verifies
 * every event it hands on).
 */
export function validateCairn(ev: Pick<NostrEvent, 'kind' | 'tags' | 'content'>): CairnCheck {
  const errors: string[] = []
  const tags = Array.isArray(ev.tags) ? ev.tags : []
  if (ev.kind !== CAIRN_KIND) errors.push(`the kind is not ${CAIRN_KIND}`)
  const r = tags.filter((t) => Array.isArray(t) && t[0] === 'r')
  if (r.length !== 1) errors.push(`a cairn has exactly one r tag, this has ${r.length}`)
  const url = r.length === 1 && typeof r[0][1] === 'string' ? r[0][1] : ''
  if (r.length === 1 && !isAbsoluteUri(url)) errors.push('the r tag is not an absolute URL')
  const inContent = contentUrls(typeof ev.content === 'string' ? ev.content : '', url)
  if (url && inContent.length > 0 && !inContent.includes(url)) errors.push('the content has URLs but none of them is the r URL')
  if (tags.some((t) => Array.isArray(t) && t[0] === 'alt' && t[1] !== `Cairn: ${url}`)) errors.push('the alt tag is not "Cairn: " and the r URL')
  return { ok: errors.length === 0, url: errors.length === 0 ? url : null, errors }
}

// -- reading -----------------------------------------------------------------

/**
 * A scheme a reader refuses to open (CAIRN.md, reader rule 5), or null. Read
 * as a browser reads it: ASCII whitespace and control characters anywhere in
 * the text are dropped first and case is ignored, so "java\tscript:" and
 * " JavaScript:" are refused too.
 */
export function refusedScheme(url: string): string | null {
  // eslint-disable-next-line no-control-regex
  const t = url.replace(/[\u0000- \u007f]/g, '').toLowerCase()
  for (const s of ['javascript:', 'data:', 'vbscript:', 'file:']) if (t.startsWith(s)) return s.slice(0, -1)
  return null
}

/**
 * The ONOSENDAI place a cairn's URL names: an https /C/ link on the
 * canonical site (with or without www), read as a /C/ address is
 * (lib/coordRoute.ts), a whole coordinate or a region. Null for anything
 * else, a /C/ link that names no coordinate included.
 */
export function cairnPlace(url: string): Extract<CoordRoute, { kind: 'full' | 'prefix' }> | null {
  if (refusedScheme(url)) return null
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'https:' || !PLACE_HOSTS.has(u.hostname) || u.port !== '' || u.username !== '' || u.password !== '') return null
  const route = parseCoordRoute(u.pathname)
  return route && route.kind !== 'invalid' ? route : null
}

/** The host to show a URL by, or its scheme when it has none (CAIRN.md, reader rule 4). */
export function urlHost(url: string): string {
  try {
    const u = new URL(url)
    return u.host || u.protocol.replace(/:$/, '')
  } catch {
    return ''
  }
}

/** One cairn a prefix found. */
export interface CairnMatch {
  event: NostrEvent
  /** The `r` URL, exactly as published. */
  url: string
  /** The ONOSENDAI place it names, or null. */
  place: Extract<CoordRoute, { kind: 'full' | 'prefix' }> | null
  /** The refused scheme, when the URL has one. */
  refused: string | null
}

/**
 * The valid cairns among `events` whose id starts with `prefix` (lowercase
 * hex, at least 12 characters), each once, oldest first. A prefix shorter
 * than 6 bytes matches nothing (reader rule 1).
 */
export function matchCairns(events: Iterable<NostrEvent>, prefix: string): CairnMatch[] {
  const p = prefix.toLowerCase()
  if (!/^[0-9a-f]+$/.test(p) || p.length < CAIRN_MIN_HEX) return []
  const seen = new Map<string, CairnMatch>()
  for (const ev of events) {
    if (typeof ev?.id !== 'string' || !ev.id.toLowerCase().startsWith(p) || seen.has(ev.id)) continue
    const check = validateCairn(ev)
    if (!check.ok || check.url === null) continue
    seen.set(ev.id, { event: ev, url: check.url, place: cairnPlace(check.url), refused: refusedScheme(check.url) })
  }
  return [...seen.values()].sort((a, b) => a.event.created_at - b.event.created_at || (a.event.id < b.event.id ? -1 : 1))
}

// -- what is typed, and the /G/ link ------------------------------------------

/** 6 to 32 whole bytes as hex: an even count of 12 to 64 characters, since a glyph is a byte. */
const WHOLE_BYTES = /^(?:[0-9a-f]{2}){6,32}$/

/**
 * The id prefix in what was typed or pasted: 6 to 32 whole bytes of hex, as
 * one run or in bytes ("50 e4 e5 e0 ec 93", "50:e4:...", "50-e4-..."), or a
 * /G/ link to one (G/<hex>, /G/<hex>, or a whole URL), lowercased. Null when
 * it is none of those, shorter than 6 bytes, or ends in half a byte.
 */
export function parseGlyphHex(text: string): string | null {
  const t = text.trim()
  if (t === '') return null
  let body = t
  const link = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/\s]+)?\/?g\/([^?#]*)/i.exec(t)
  if (link) {
    body = link[1].replace(/\/+$/, '')
    try { body = decodeURIComponent(body) } catch { /* as it is */ }
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) {
    return null
  }
  const hex = body.replace(/^0x/i, '').replace(/[\s:-]/g, '').toLowerCase()
  return WHOLE_BYTES.test(hex) ? hex : null
}

export type GlyphRoute = { kind: 'prefix'; hex: string } | { kind: 'invalid'; raw: string }

/**
 * onosendai.tech/G/<6 to 32 bytes of hex>, a cairn's glyphs as a link (a sticker's
 * QR code): the prefix to look up, `invalid` for /G/ with anything else, and
 * null for any other path. /g/ counts too.
 */
export function parseGlyphRoute(pathname: string): GlyphRoute | null {
  const m = /^\/g\/(.*)$/i.exec(pathname)
  if (!m) return null
  let raw = m[1]
  try { raw = decodeURIComponent(raw) } catch { /* as it is */ }
  const hex = raw.trim().replace(/\/+$/, '').toLowerCase()
  return WHOLE_BYTES.test(hex) ? { kind: 'prefix', hex } : { kind: 'invalid', raw }
}
