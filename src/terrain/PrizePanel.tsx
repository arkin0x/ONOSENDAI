/**
 * PrizePanel.tsx - TERRAIN's hand on the prizes a smash made (owner,
 * 2026-11-27): the prize strip in the hint's slot over the hotbar (how many
 * wait here, TAKE ALL, every prize when there are more than the ring
 * shows), the card a tapped toy opens (its name, its maker, TAKE),
 * the picker, and the toys flying to the menu as they are taken.
 *
 * Taking is the player's choice, three ways: walk into a toy, tap it and
 * TAKE, or TAKE ALL. Closing the picker or a card leaves the toys
 * orbiting; ITEMS › BLUEPRINTS › BUILT still has TAKE for any left behind.
 *
 * TAKE ALL has a key, K, printed on it with a mouse (owner, 2026-12-01:
 * "take all needs a button because the mouse is captured on desktop"): a
 * captured mouse mines at the cross, so the strip could not be clicked
 * without Esc first. K is free in WALK and TERRAIN (E places, F smashes, C
 * goes down, G surveys, Enter answers the Crew chip or opens the CHAT; owner,
 * 2026-12-15). It answers only while
 * the strip would show: prizes here, no blueprint being recorded (RECORD
 * holds the slot), no SMASH or SURVEY hold (the strip hides under its
 * ring), no modal, bag or covering menu over the scene.
 */

import { ITEM_ORANGE, isItemPrize } from '../lib/blueprint/itemMark'
import { useEffect, useMemo, useState } from 'react'
import { Bomb, Boxes, Hammer, Music, PackageCheck, Rocket, Sparkles } from 'lucide-react'
import { isShipPrize } from '../lib/ships/shipDef'
import { isAuroraPrize, isBlockPrize, isFlarePrize, isMissilePrize, isPodPrize, isQuarryPlusPrize, isQuarryPrize, isSalvagePrize, isVoidsirenPrize, toolWhat } from '../lib/blueprint/gameCard'
import { salvageArt } from './salvageArt'
import voidsirenIcon from '../assets/voidsiren.png'
import { Chamfer } from '../hud/ui/Chamfer'
import { flareModel } from '../lib/flare/flareModel'
import { quarryModelNow, useQuarryModel } from '../lib/blueprint/quarryModel'
import { podModelNow, usePodModel } from '../lib/blueprint/podModel'
import { usePrizeTurn } from '../lib/blueprint/prizeTurn'
import { auroraModelNow, useAuroraModel } from '../lib/aurora/auroraModel'
import { fromPayload } from 'sno-core/shards'
import { useBlueprints } from '../store/useBlueprints'
import { prizeName, usePrizePick } from '../store/usePrizePick'
import { useCyberspace } from '../store/useCyberspace'
import { terrainSession, headNow, offsetOf, useTerrain } from '../store/useTerrain'
import { takeToy } from '../lib/blueprint/smashRun'
import { RING_MAX } from '../lib/blueprint/smash'
import { keepOwnTable } from '../lib/carried'
import { authorColour } from '../lib/authorColour'
import { useProfile } from '../hooks/useProfile'
import { shortNpub } from '../lib/nameLabel'
import { ModalClose } from '../hud/ui/ModalClose'
import { Key } from './TerrainKey'
import { modalUp } from '../hooks/useEscape'
import { walkMenuCovering } from '../store/walkInput'
import { useBlueprintTool } from '../store/useBlueprintTool'
import { useSmashHold } from './smashHold'
import { useSurveyHold } from './surveyHold'
import { ItemThumb } from '../hud/ItemThumb'
import { Swatch } from './Swatch'
import { CardSpin } from '../scene/CardSpin'
import { Stacked, useModalStack } from '../hud/modalStack'
import { useFreshPress } from '../hooks/usePressGuard'
import type { ToyRow } from '../lib/blueprint/blueprintDb'

/** How near (gibsons) prizes count as here, for the strip and TAKE ALL. */
const HERE = 24

/** TAKE ALL's key (KeyboardEvent.code), as printed on the button. */
export const TAKE_ALL_CODE = 'KeyK'

/** Of `toys`, those on `plane` within HERE gibsons of your head, in TERRAIN's field; none outside TERRAIN. */
export function prizesNear(toys: ToyRow[], plane: number): ToyRow[] {
  const s = terrainSession
  if (!s) return []
  const head = offsetOf(s, headNow())
  return toys.filter((t) => {
    if (t.at.plane !== plane) return false
    const o = offsetOf(s, { x: BigInt(t.at.x), y: BigInt(t.at.y), z: BigInt(t.at.z) })
    return Math.max(Math.abs(o[0] - head[0]), Math.abs(o[1] - head[1]), Math.abs(o[2] - head[2])) <= HERE
  })
}

/** The prizes waiting near you now, as the strip counts them. */
export function prizesHereNow(): ToyRow[] {
  return prizesNear(useBlueprints.getState().toys, useCyberspace.getState().plane)
}

/**
 * K: TAKE ALL, as the strip's button, while the strip would show (no
 * blueprint being recorded, no SMASH or SURVEY hold, which hides the strip,
 * prizes here) and nothing covers the scene (a modal, the bag, a phone's
 * menu). True when it took them.
 */
export function takeAllByKey(): boolean {
  if (useBlueprintTool.getState().capturing || useTerrain.getState().sheet || walkMenuCovering() || modalUp()) return false
  if (useSmashHold.getState().since !== null || useSurveyHold.getState().since !== null) return false
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) return false
  const here = prizesHereNow()
  if (here.length === 0) return false
  void takeAllWithFlight(here)
  return true
}

/** The prizes waiting near you, looked at a few times a second. */
export function usePrizesHere(): ToyRow[] {
  const toys = useBlueprints((s) => s.toys)
  const plane = useCyberspace((s) => s.plane)
  const [here, setHere] = useState<ToyRow[]>([])
  useEffect(() => {
    const look = (): void => {
      const list = prizesNear(toys, plane)
      setHere((was) => (was.length === list.length && was.every((t, i) => t === list[i]) ? was : list))
    }
    look()
    const t = window.setInterval(look, 400)
    return () => clearInterval(t)
  }, [toys, plane])
  return here
}

/** Take one prize, flying to the menu. */
export async function takeWithFlight(key: string): Promise<void> {
  // The flight starts from where the toy stood, so it is measured first; it flies only when the prize was taken.
  const pick = usePrizePick.getState()
  const from = pick.measure(key)
  if (await takeToy(key)) pick.flyFrom(key, from)
}

/** Take every prize in the list: shards first, then the Compiler, then Quarry Charges, so the last line said is the charges' slot. */
export async function takeAllWithFlight(toys: ToyRow[]): Promise<void> {
  const rank = (t: ToyRow): number => (t.prize.type !== 'tool' ? 0 : isQuarryPrize(t.prize) || isQuarryPlusPrize(t.prize) ? 2 : 1)
  for (const t of [...toys].sort((a, b) => rank(a) - rank(b))) await takeWithFlight(t.rowKey)
}

/** A maker's name for a prize: their profile's, a short npub, or the game's own for a starter recipe. */
function MakerName({ maker }: { maker: string }): JSX.Element {
  const profile = useProfile(maker === 'game' ? null : maker)
  if (maker === 'game') return <>a starter recipe</>
  return <>{profile?.name?.trim() || shortNpub(maker)}</>
}

/** The prize strip: in the hint's slot, so nothing moves when it comes and goes. */
export function PrizeStrip({ here }: { here: ToyRow[] }): JSX.Element | null {
  if (here.length === 0) return null
  const more = here.length - RING_MAX
  return (
    <span className="prize-strip" role="group" aria-label="Prizes here">
      <Sparkles size={14} strokeWidth={2} aria-hidden />
      <span className="prize-strip__count">{here.length === 1 ? '1 prize' : `${here.length} prizes`}</span>
      {more > 0 && <button className="prize-strip__btn" onClick={() => usePrizePick.getState().setPicker(true)}>+{more} MORE</button>}
      <button className="prize-strip__btn prize-strip__btn--go" onClick={() => { void takeAllWithFlight(here) }} aria-keyshortcuts="K" title="Take every prize here (K)"><PackageCheck size={13} strokeWidth={2.25} aria-hidden />TAKE ALL<Key desktop>K</Key></button>
    </span>
  )
}

function prizeModel(toy: ToyRow): ReturnType<typeof fromPayload> | null {
  if (isQuarryPrize(toy.prize)) return quarryModelNow()
  if (isQuarryPlusPrize(toy.prize)) return quarryModelNow('rest', 'plus')
  if (isPodPrize(toy.prize)) return podModelNow()
  if (isAuroraPrize(toy.prize)) return auroraModelNow()
  if (isFlarePrize(toy.prize)) return flareModel(toy.prize.block)
  if (toy.prize.type !== 'sno') return null
  const s = fromPayload(toy.prize.payload, toy.rowKey)
  return s ? keepOwnTable(s, toy.maker) : null
}

/** A tapped toy's card: its name, its maker, what it is, TAKE. */
export function PrizeCard(): JSX.Element | null {
  const key = usePrizePick((s) => s.open)
  const toy = useBlueprints((s) => s.toys.find((t) => t.rowKey === key) ?? null)
  const close = (): void => usePrizePick.getState().select(null)
  useModalStack(!!toy, close)
  // PLACE and SMASH open it on their pointerdown with a toy at the cross (scene/TerrainLayer.tsx, lib/blueprint/smashRun.ts):
  // that finger's lift never takes the prize (hooks/usePressGuard.ts useFreshPress; owner, 2026-12-19).
  useFreshPress('.prize-card', !!toy)
  // The Quarry Charge's model is read on first use: drawn once it is in (quarryModel.ts).
  const quarry = useQuarryModel(!!toy && isQuarryPrize(toy.prize))
  const quarryPlus = useQuarryModel(!!toy && isQuarryPlusPrize(toy.prize), 'rest', 'plus')
  // The Swarm Pod's Hex Hive the same way (podModel.ts).
  const pod = usePodModel(!!toy && isPodPrize(toy.prize))
  // And the Aurora's Sky Projector (lib/aurora/auroraModel.ts).
  const aurora = useAuroraModel(!!toy && isAuroraPrize(toy.prize))
  const own = useMemo(() => (toy ? prizeModel(toy) : null), [toy, quarry, quarryPlus, pod, aurora])
  // The prizes made in code, and the Missile Battery's and the Compiler's own models (lib/blueprint/prizeTurn.ts).
  const turned = usePrizeTurn(toy?.prize ?? null)
  const shard = own ?? turned
  if (!toy) return null
  return (
    <Stacked>
      <div className="modal prize-modal" role="dialog" aria-modal="true" aria-label={prizeName(toy)} onPointerDown={close}>
        <div className="modal__card prize-card" onPointerDown={(e) => e.stopPropagation()} style={{ ['--prize-glow' as string]: toy.maker === 'game' ? '#ff9a3c' : authorColour(toy.maker) }}>
          <div className="prize-card__head">
            {isBlockPrize(toy.prize) ? <Swatch id={toy.prize.block} size={18} /> : isQuarryPrize(toy.prize) ? <Bomb size={16} strokeWidth={2} aria-hidden /> : isAuroraPrize(toy.prize) ? <Sparkles size={16} strokeWidth={2} aria-hidden /> : isVoidsirenPrize(toy.prize) ? <Music size={16} strokeWidth={2} aria-hidden /> : isPodPrize(toy.prize) || isMissilePrize(toy.prize) || isShipPrize(toy.prize) ? <Rocket size={16} strokeWidth={2} aria-hidden /> : toy.prize.type === 'tool' ? <Hammer size={16} strokeWidth={2} aria-hidden /> : <Boxes size={16} strokeWidth={2} aria-hidden />}
            <h2>{prizeName(toy)}</h2>
            {isItemPrize(toy.prize) && <span className="item-chip" style={{ ['--item' as string]: ITEM_ORANGE }}>ITEM</span>}
            <ModalClose onClose={close} />
          </div>
          <div className="prize-card__spin">{isBlockPrize(toy.prize) ? <Swatch id={toy.prize.block} size={120} /> : shard ? <CardSpin shard={shard} size={180} /> : isSalvagePrize(toy.prize) ? <img className="prize-card__art" src={salvageArt(toy.prize.tier)} alt="" aria-hidden draggable={false} /> : isVoidsirenPrize(toy.prize) ? <img className="prize-card__art" src={voidsirenIcon} alt="" aria-hidden draggable={false} /> : isAuroraPrize(toy.prize) ? <Sparkles size={64} strokeWidth={1.25} aria-hidden /> : isPodPrize(toy.prize) || isMissilePrize(toy.prize) || isShipPrize(toy.prize) ? <Rocket size={64} strokeWidth={1.25} aria-hidden /> : <Hammer size={64} strokeWidth={1.25} aria-hidden />}</div>
          <p className="prize-card__by">{toy.maker === 'game' ? 'From its own recipe' : <>From {toy.name}, by <MakerName maker={toy.maker} /></>}</p>
          <p className="prize-card__what">{toy.prize.type !== 'sno' ? toolWhat(toy.prize) : 'A shard: ITEMS, OTHER LOOT.'}</p>
          <button className="prize-card__take" onClick={() => void takeWithFlight(toy.rowKey)}><PackageCheck size={15} strokeWidth={2.25} aria-hidden />TAKE</button>
        </div>
      </div>
    </Stacked>
  )
}

/** Every prize waiting here, to take one by one. */
export function PrizePicker({ here }: { here: ToyRow[] }): JSX.Element | null {
  const open = usePrizePick((s) => s.picker)
  const close = (): void => usePrizePick.getState().setPicker(false)
  useModalStack(open, close)
  useEffect(() => { if (open && here.length === 0) close() }, [open, here.length])
  // Drawn again once the Quarry Charge's model is read, when one waits here.
  useQuarryModel(open && here.some((t) => isQuarryPrize(t.prize)))
  // And the Swarm Pod's.
  usePodModel(open && here.some((t) => isPodPrize(t.prize)))
  // And the Aurora's.
  useAuroraModel(open && here.some((t) => isAuroraPrize(t.prize)))
  if (!open) return null
  return (
    <Stacked>
      <div className="modal prize-modal" role="dialog" aria-modal="true" aria-label="Prizes here" onPointerDown={close}>
        <div className="modal__card prize-card prize-card--list" onPointerDown={(e) => e.stopPropagation()}>
          <div className="prize-card__head">
            <Sparkles size={16} strokeWidth={2} aria-hidden />
            <h2>PRIZES HERE</h2>
            <ModalClose onClose={close} />
          </div>
          <ul className="prize-list">
            {here.map((t) => {
              const shard = prizeModel(t)
              return (
                <li key={t.rowKey} className={`prize-row${isItemPrize(t.prize) ? ' is-item' : ''}`} style={{ ['--item' as string]: ITEM_ORANGE }}>
                  <span className="prize-row__thumb">
                    {isBlockPrize(t.prize) ? <Swatch id={t.prize.block} size={52} /> : isSalvagePrize(t.prize) ? <Chamfer size={80}><img className="terrain-kind__salvage-art" src={salvageArt(t.prize.tier)} alt="" aria-hidden draggable={false} /></Chamfer> : isVoidsirenPrize(t.prize) ? <Chamfer size={80}><img className="terrain-kind__salvage-art" src={voidsirenIcon} alt="" aria-hidden draggable={false} /></Chamfer> : <ItemThumb type="shard" shard={shard ?? undefined} size={80} />}
                    {isItemPrize(t.prize) && <span className="item-tab" aria-label="Item"><Hammer size={11} strokeWidth={2.5} aria-hidden /></span>}
                  </span>
                  <span className="prize-row__text">
                    <span className="prize-row__name">{prizeName(t)}</span>
                    <span className="prize-row__by">{t.maker === 'game' ? 'From its own recipe' : <>From {t.name}, by <MakerName maker={t.maker} /></>}</span>
                  </span>
                  <button className="prize-row__take" onClick={() => void takeWithFlight(t.rowKey)}>TAKE</button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </Stacked>
  )
}

/** Toys flying to the menu as they are taken, each with a short trail. */
export function PrizeFlights(): JSX.Element | null {
  const flights = usePrizePick((s) => s.flights)
  const [target, setTarget] = useState<{ x: number; y: number }>({ x: 40, y: 40 })
  useEffect(() => {
    if (!flights.length) return
    const el = document.querySelector('.items-kinds') ?? document.querySelector('.hamburger-menu')
    const r = el?.getBoundingClientRect()
    if (r && r.width > 0) setTarget({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
  }, [flights.length])
  if (!flights.length) return null
  return (
    <div className="prize-flights" aria-hidden>
      {flights.map((f) => (
        <span
          key={f.id}
          className="prize-flight"
          style={{ ['--fx' as string]: `${f.x}px`, ['--fy' as string]: `${f.y}px`, ['--tx' as string]: `${target.x}px`, ['--ty' as string]: `${target.y}px`, ['--fc' as string]: f.colour }}
          onAnimationEnd={() => usePrizePick.getState().land(f.id)}
        />
      ))}
    </div>
  )
}
