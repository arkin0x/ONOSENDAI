/**
 * pictures.ts: the Voidsiren on its blueprint's card: the instrument itself in its own material, from the card's four
 * sides, drawn once by scripts/voidsiren-icon.mjs (view=). The card keeps its pictures as text, so they are read here
 * and turned into it. One that does not come (offline) leaves none, and the card is drawn again another time.
 */

import iso from '../../assets/voidsiren-card-iso.webp'
import x from '../../assets/voidsiren-card-x.webp'
import y from '../../assets/voidsiren-card-y.webp'
import z from '../../assets/voidsiren-card-z.webp'
import { toBase64, type PrizeView } from '../blueprint/format'

const FILES: Readonly<Record<PrizeView, string>> = { iso, x, y, z }

export async function voidsirenPictures(): Promise<Partial<Record<PrizeView, string>>> {
  const read = await Promise.all(Object.entries(FILES).map(async ([view, url]) => {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`${view}: ${r.status}`)
    return [view, `data:image/webp;base64,${toBase64(new Uint8Array(await r.arrayBuffer()))}`]
  }))
  return Object.fromEntries(read)
}
