/**
 * fakeBolt11.ts - for tests: BOLT11 invoices of a chosen amount and expiry,
 * with a valid bech32 checksum, a zero payment hash and a zero signature.
 * lib/bolt11.ts reads them as it reads a real one; no wallet would pay one.
 */

const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'

function polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
  let chk = 1
  for (const v of values) {
    const top = chk >>> 25
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ gen[i]) >>> 0
  }
  return chk
}

function intWords(n: number, width?: number): number[] {
  const out: number[] = []
  let v = Math.floor(n)
  while (v > 0) { out.unshift(v % 32); v = Math.floor(v / 32) }
  if (out.length === 0) out.push(0)
  while (width !== undefined && out.length < width) out.unshift(0)
  return out
}

/** The amount as BOLT11 writes it, in the largest unit that keeps it whole. */
export function amountText(msats: number | null): string {
  if (msats === null) return ''
  for (const [mult, perUnit] of [['m', 100_000_000], ['u', 100_000], ['n', 100]] as const) {
    if (msats % perUnit === 0) return `${msats / perUnit}${mult}`
  }
  return `${msats * 10}p`
}

/**
 * An invoice for `msats` (null: no amount) made `expiry` seconds before it
 * expires at `expiresAt` (seconds since the epoch).
 */
export function fakeBolt11(msats: number | null, expiresAt: number = Math.floor(Date.now() / 1000) + 3600, expiry = 3600, prefix = 'lnbc'): string {
  const hrp = prefix + amountText(msats)
  const data = intWords(Math.max(0, expiresAt - expiry), 7)
  data.push(1, 1, 20, ...new Array<number>(52).fill(0)) // p: payment hash
  const ew = intWords(expiry)
  data.push(6, Math.floor(ew.length / 32), ew.length % 32, ...ew) // x: expiry
  data.push(...new Array<number>(104).fill(0)) // signature
  const expand: number[] = []
  for (let i = 0; i < hrp.length; i++) expand.push(hrp.charCodeAt(i) >> 5)
  expand.push(0)
  for (let i = 0; i < hrp.length; i++) expand.push(hrp.charCodeAt(i) & 31)
  const poly = (polymod([...expand, ...data, 0, 0, 0, 0, 0, 0]) ^ 1) >>> 0
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (poly >>> (5 * (5 - i))) & 31)
  return `${hrp}1${[...data, ...checksum].map((d) => CHARSET[d]).join('')}`
}
