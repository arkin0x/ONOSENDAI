/**
 * workshopColours.ts: a shard's colours as the workshop's database keeps
 * them, whole numbers 0..255 per channel (workshop schema 3).
 *
 * The workshop's model, the editor and three.js hold colours as floats 0..1
 * (sno-core ShardVertex.c, ShardModel.facecolors), and they still do: this
 * module is used only where a shard is written to or read from IndexedDB
 * (lib/workshopDb.ts, store/workshopStorage.ts). A colour like 188/255 was
 * stored as `0.7372549019607844`, 18 characters where `188` is 3, and colours
 * were about 70% of a kit library's stored bytes (arkinox's ~1,181 shards,
 * ~90 MB). Owner ruling 2026-12-02: store them as whole numbers.
 *
 * Nothing is lost that publishing keeps: a published object carries each
 * colour as a palette entry of three integers 0..255 (DECK-0003 §1.3,
 * sno-core snoPalette toBytes), so the rounding here is the one publishing
 * already does. A model colour that is exactly n/255, which is every colour
 * the workshop offers, comes back bit for bit.
 *
 * Whole numbers 0..255 rather than palette indices: an index means the colour
 * found in the shard's palette, and a colour off the palette (a clipped cut
 * interpolates colours, a mesh import keeps its own) would have to move to the
 * nearest entry, a bigger change than rounding. RGB bytes need no palette and
 * round no further than publishing does.
 *
 * A record says which form its JSON is in (ShardRecord.colours): 'bytes', or
 * absent for floats, as every build before schema 3 wrote. A record is read
 * by what it says, so a library half in one form and half in the other reads
 * right.
 */

/** A channel 0..1 as a byte: rounded, and clamped as publishing clamps. Anything not a finite number (null after JSON's NaN) is left as it is. */
export function toByte(x: unknown): unknown {
  return typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(255, Math.round(x * 255))) : x
}

/** A stored byte as the model's 0..1. */
export function fromByte(n: unknown): unknown {
  return typeof n === 'number' ? n / 255 : n
}

const mapColour = (c: unknown, f: (x: unknown) => unknown): unknown => (Array.isArray(c) ? c.map(f) : c)

/**
 * The same object with every vertex colour and face colour passed through
 * `f`, every other field and the order of the fields exactly as they were.
 * Anything not shaped like a shard comes back as it was.
 */
function mapColours<T>(m: T, f: (x: unknown) => unknown): T {
  const x = m as { vertices?: unknown; facecolors?: unknown } | null
  if (!x || typeof x !== 'object') return m
  const out: Record<string, unknown> = { ...(x as Record<string, unknown>) }
  if (Array.isArray(x.vertices)) {
    out.vertices = x.vertices.map((v: unknown) => {
      const vv = v as { c?: unknown } | null
      return vv && typeof vv === 'object' && Array.isArray(vv.c) ? { ...vv, c: mapColour(vv.c, f) } : v
    })
  }
  if (Array.isArray(x.facecolors)) out.facecolors = x.facecolors.map((c: unknown) => mapColour(c, f))
  return out as T
}

/** A shard as the database stores it: colours as whole numbers 0..255. */
export function coloursToBytes<T>(m: T): T { return mapColours(m, toByte) }

/** A stored shard's colours back as the model's 0..1. */
export function coloursFromBytes<T>(m: T): T { return mapColours(m, fromByte) }

/** What a record's `colours` says when its JSON holds bytes. */
export const BYTES = 'bytes' as const
export type StoredColours = typeof BYTES

/**
 * Bytes back to 0..1 inside an object nothing else holds (one JSON.parse just
 * made): no copy of every vertex, which on a kit library is hundreds of
 * thousands of objects made only to be dropped.
 */
function fromBytesInPlace(m: unknown): void {
  const x = m as { vertices?: unknown; facecolors?: unknown } | null
  if (!x || typeof x !== 'object') return
  const each = (c: unknown): void => {
    if (!Array.isArray(c)) return
    for (let i = 0; i < c.length; i++) if (typeof c[i] === 'number') c[i] = c[i] / 255
  }
  if (Array.isArray(x.vertices)) for (const v of x.vertices) if (v && typeof v === 'object') each((v as { c?: unknown }).c)
  if (Array.isArray(x.facecolors)) for (const c of x.facecolors) each(c)
}

/**
 * A record's JSON, parsed, with its colours as the model holds them. Throws
 * when the JSON does not parse, and when the record names a form this build
 * does not know: read as floats, a later form would be misread and could be
 * saved back wrong, so it is one shard skipped and left as it is.
 */
export function parseStored(json: string, colours: unknown): unknown {
  if (colours !== undefined && colours !== BYTES) throw new Error(`stored colours in a form this build does not know: ${String(colours)}`)
  const raw = JSON.parse(json) as unknown
  if (colours === BYTES) fromBytesInPlace(raw)
  return raw
}

/**
 * Float JSON (localStorage, an older record) as the database's JSON now:
 * colours as bytes. The JSON as it was when it does not parse.
 */
export function bytesJson(floatJson: string): { json: string; colours?: StoredColours } {
  let raw: unknown
  try { raw = JSON.parse(floatJson) } catch { return { json: floatJson } }
  return { json: JSON.stringify(coloursToBytes(raw)), colours: BYTES }
}

/**
 * What a colour must read back as after the move to bytes, worked out on its
 * own rather than through toByte and fromByte, for the migration's check:
 * round(x * 255) / 255, clamped to 0..1; anything not a finite number as it is.
 */
export function snapped<T>(m: T): T {
  return mapColours(m, (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.min(1, Math.max(0, x)) * 255) / 255 : x))
}
