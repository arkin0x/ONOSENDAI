/**
 * SalvageCard.tsx - where a Salvage goes on a tool (lib/salvage/salvage.ts): the bag's SALVAGE tile opens it, once any
 * was made. The Compiler and the Swarm Pod, each with its rings and its tier, and a button on the one the next Salvage
 * fits. Under them, how far along the next recipe is, in plain numbers.
 */

import { useEffect } from 'react'
import { create } from 'zustand'
import { Lock } from 'lucide-react'
import { useBlueprints } from '../store/useBlueprints'
import { useCyberspace } from '../store/useCyberspace'
import { fitsOwned, salvageTierNow, useTerrain } from '../store/useTerrain'
import { inventoryRecordFor, useInventorySync } from '../store/inventorySync'
import { SALVAGE_CARD_IDS } from '../lib/blueprint/gameCard'
import { CELLS_NEEDED, ROOMS_NEEDED, SALVAGE_SHARES, SALVAGE_TIERS, SALVAGE_TOOLS, nextFit, salvageName, salvageProgress, salvageState, type SalvageTier, type SalvageTool } from '../lib/salvage/salvage'
import { Stacked, useModalStack } from '../hud/modalStack'
import { ModalClose } from '../hud/ui/ModalClose'
import { Chamfer } from '../hud/ui/Chamfer'
import { compilerArt, podArt, salvageArt } from './salvageArt'

export const useSalvageCard = create<{ open: boolean }>(() => ({ open: false }))
export const openSalvageCard = (): void => useSalvageCard.setState({ open: true })

const TOOL_NAMES: Readonly<Record<SalvageTool, string>> = { compiler: 'The Compiler', pod: 'The Swarm Pod' }

/** The bag's picture of what you have: the highest Salvage waiting to go on a tool, or, with none, the highest there is on one. */
export function salvageFace(names: Readonly<Record<string, number>> | undefined): { tier: SalvageTier; count: number } | null {
  const s = salvageState(names)
  if (!s.any) return null
  const waiting = SALVAGE_TIERS.filter((t) => s.unused[t] > 0)
  const tier = waiting.length ? waiting[waiting.length - 1] : Math.max(1, s.tier.compiler, s.tier.pod === 1 ? 0 : s.tier.pod) as SalvageTier
  return { tier, count: waiting.reduce((n, t) => n + s.unused[t], 0) }
}

/** A count as it reads: 10,000. */
const many = (n: number): string => n.toLocaleString('en-US')

/** What the next recipe still asks: blocks picked up, then rooms, then nothing. */
export function nextRecipe(me: string): { word: string; have: number; of: number } | null {
  const held = (tier: SalvageTier): boolean => useBlueprints.getState().cards.some((c) => c.rowKey === `${me}/${SALVAGE_CARD_IDS[tier]}`)
  const p = salvageProgress(inventoryRecordFor(me))
  if (!held(2)) return { word: 'Blocks picked up', have: p.cells, of: CELLS_NEEDED }
  if (!held(3)) return { word: 'Rooms salvaged in', have: p.rooms, of: ROOMS_NEEDED }
  return null
}

function ToolRow({ tool }: { tool: SalvageTool }): JSX.Element {
  const inv = useTerrain((s) => s.inventory)
  const owned = fitsOwned(inv, tool)
  const tier = salvageTierNow(tool, inv)
  const next = owned ? nextFit(salvageState(inv.salvage), tool) : null
  return (
    <li className={`salvage-row${owned ? '' : ' is-out'}`} data-tool={tool}>
      <Chamfer size={72}><img className={tool === 'compiler' ? 'compiler-art' : 'terrain-kind__pod-art'} src={tool === 'compiler' ? compilerArt(inv) : podArt(inv)} alt="" aria-hidden draggable={false} /></Chamfer>
      <span className="salvage-row__text">
        <span className="salvage-row__name">{TOOL_NAMES[tool]}</span>
        <span className="salvage-row__tier">{!owned ? 'Not made yet' : tier ? `${salvageName(tier)}: ${SALVAGE_SHARES[tier] * 100}% of ${tool === 'pod' ? 'missiles' : 'a smash'}` : 'No Salvage'}</span>
      </span>
      {next && <button type="button" className="salvage-row__fit cham-btn" onClick={() => {
        const on = useTerrain.getState().fitSalvage(tool)
        if (on) useTerrain.getState().say(`${salvageName(on)}: on ${TOOL_NAMES[tool].replace('The', 'the')}.`)
      }} aria-label={`Fit ${salvageName(next)} to ${TOOL_NAMES[tool].replace('The', 'the')}`}>
        <img src={salvageArt(next)} alt="" aria-hidden draggable={false} />FIT {salvageName(next).slice(8)}
      </button>}
      {!owned && <Lock className="salvage-row__lock" size={16} strokeWidth={2} aria-hidden />}
    </li>
  )
}

export function SalvageCard(): JSX.Element | null {
  const open = useSalvageCard((s) => s.open)
  const names = useTerrain((s) => s.inventory.salvage)
  const active = useTerrain((s) => s.active)
  const me = useCyberspace((s) => s.identity.pubkey)
  // The counts and the cards the progress line is made of.
  useInventorySync((s) => s.flips)
  useBlueprints((s) => s.cards)
  const face = salvageFace(names)
  const close = (): void => useSalvageCard.setState({ open: false })
  const up = open && active && !!face
  useModalStack(up, close)
  useEffect(() => { if (open && !up) close() }, [open, up])
  if (!up || !face) return null
  const next = nextRecipe(me)
  return (
    <Stacked>
      <div className="modal prize-modal" role="dialog" aria-modal="true" aria-label="Salvage" onPointerDown={close}>
        <div className="modal__card prize-card salvage-card" onPointerDown={(e) => e.stopPropagation()}>
          <div className="prize-card__head">
            <h2>SALVAGE</h2>
            <ModalClose onClose={close} />
          </div>
          <div className="salvage-card__face"><img src={salvageArt(face.tier)} alt="" aria-hidden draggable={false} /></div>
          <ul className="salvage-list">{SALVAGE_TOOLS.map((t) => <ToolRow key={t} tool={t} />)}</ul>
          {next && (
            <div className="salvage-next" role="group" aria-label={`Next recipe: ${next.word} ${many(next.have)} of ${many(next.of)}`}>
              <span className="salvage-next__word">{next.word}</span>
              <span className="salvage-next__count">{many(next.have)} / {many(next.of)}</span>
              <span className="salvage-next__bar" aria-hidden><i style={{ transform: `scaleX(${next.have / next.of})` }} /></span>
            </div>
          )}
        </div>
      </div>
    </Stacked>
  )
}
