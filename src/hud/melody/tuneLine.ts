/** tuneLine.ts: the owner's one line where sats or an NFT go behind a tune (2026-12-21): in the composer, and on the hide bar as they go into a room that opens to one. */
export function tuneLine(holds: 'sats' | 'nfts'): { risk: string; safer: string } {
  return { risk: 'A tune can be guessed.', safer: `${holds === 'sats' ? 'Sats' : 'NFTs'} are safer behind a key item.` }
}
