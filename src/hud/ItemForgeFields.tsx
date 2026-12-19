/**
 * ItemForgeFields.tsx: the fields of FORGE AN ITEM (Keys and Chests B1 §3.1),
 * shared by the composer that hides an item (KeyCompose) and the chest
 * composer's FORGE NEW (ChestCompose; arkinox, 2026-11-09: "id like to
 * customize the items I place"). The item itself, its keypair made when the
 * composer opened, is the caller's state; these fields change it, and the
 * caller's own buttons say what happens to it.
 *
 * PICTURE (arkinox, 2026-10-10): one small picture the item wears as its icon
 * in ITEMS. The file is drawn onto a canvas that fits inside 32 by 32 keeping
 * its aspect (never upscaled) and exported as a PNG data URI, which rides in
 * the item's imeta tag (lib/itemPicture.ts has the fit, the tag and why only
 * a data URI). The canvas work lives here, the pure parts there.
 *
 * MODEL (arkinox, 2026-10-21): a published SNO from the Shard Feed for the
 * item to wear in cyberspace in place of the cube, and any of three motions,
 * BOB, ROTATE Y and ROTATE X, stacked (lib/itemModel.ts has the tags, the
 * motions and the box). The preview shows it moving inside the box it will
 * get. ICON FROM MODEL draws the model the way the feed's pictures are drawn
 * (ThumbStage) and fits that into the 32 by 32 picture, as a chosen file is.
 * The preview's canvas is mounted only while a model is chosen and the feed
 * is closed, and goes with these fields, so a composer closed or cancelled
 * keeps no WebGL context.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { fromPayload, toPayload, type ShardModel } from 'sno-core/shards'
import { primeRef } from '../lib/parts'
import { ANIMATIONS, isModelAddress, type ItemAnimation } from '../lib/itemModel'
import { loadLookModel, useItemModel, type LoadedModel } from '../hooks/useItemModel'
import { keepOwnTable } from '../lib/carried'
import { lookRefusal } from '../lib/looks'
import { sealedLookLimit } from '../lib/sealedLooks'
import { withAuthoredConstrain } from '../lib/walkConstrain'
import { chestModelOf, lookModelOf, type LookChoice } from '../store/useShards'
import { useCyberspace } from '../store/useCyberspace'
import { LookPicker } from './LookPicker'
import { useThumbs } from '../store/useThumbs'
import { ItemModelPreview } from '../scene/ItemModelPreview'
import { Field, Switch } from './ui/Switch'
import type { FeedObject } from 'sno-core/feed'
import { nip19 } from 'nostr-tools'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import { MAX_ITEM_NAME, type KeyItem } from '../lib/hidden'
import { MAX_PICTURE_SIDE, MAX_PICTURE_URI, fitWithin, type PictureDim } from '../lib/itemPicture'
import { shortHex } from '../lib/time'
import { CopyValue } from './ui/CopyValue'

/** What the file input takes: the raster kinds every browser decodes. The result is always PNG. */
const PICTURE_TYPES = 'image/png,image/jpeg,image/webp,image/gif'

/**
 * The chosen file as the picture the item will carry, or a sentence why not.
 * A GIF is drawn as its first frame. The 8,192 cap is a safety net: a busy
 * 32x32 PNG is under 4 KB, so only something odd ever hits it.
 */
async function pictureFrom(file: File): Promise<{ image: string; imageDim: PictureDim }> {
  const url = URL.createObjectURL(file)
  try {
    return await pictureFromUrl(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A picture at `url` (an object URL, or a drawn data URL) as the picture an item carries, or a sentence why not. */
async function pictureFromUrl(url: string): Promise<{ image: string; imageDim: PictureDim }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('That file could not be read as a picture.'))
    el.src = url
  })
  if (!(img.naturalWidth > 0) || !(img.naturalHeight > 0)) throw new Error('That picture has no size.')
  const imageDim = fitWithin(img.naturalWidth, img.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = imageDim.w
  canvas.height = imageDim.h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw the picture.')
  // A model's icon comes down from the feed picture's 160 to 32: smoothed, not sampled.
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, imageDim.w, imageDim.h)
  const image = canvas.toDataURL('image/png')
  if (image.length > MAX_PICTURE_URI) throw new Error(`That picture is ${image.length.toLocaleString('en-US')} characters as a PNG; the most an item carries is ${MAX_PICTURE_URI.toLocaleString('en-US')}.`)
  return { image, imageDim }
}

/** Each motion as the composer labels it, with the few words under it. */
const MOTION_LABEL: Record<ItemAnimation, { label: string; hint: string }> = {
  bob: { label: 'Bob', hint: 'Floats up and down' },
  'spin-y': { label: 'Rotate Y', hint: 'Turns about its upright' },
  'spin-x': { label: 'Rotate X', hint: 'Turns end over end' },
}

/** No motion: one array, so the preview's box is not worked out again at every keystroke. */
const NO_MOTION: readonly ItemAnimation[] = []

/** The thumbnail key a model's icon is drawn under (useThumbs). */
const iconKey = (address: string): string => `item-model:${address}`

const bytesOf = (s: string): number => new TextEncoder().encode(s).length

/**
 * A workshop model as an item's look (DECK-0004 §2.5): the pieces it places
 * from your workshop carried inside it, in its table (store/useShards.ts
 * chestModelOf), as a chest's look and contents carry them, and its WALK
 * setting written as the bench shows it. Never posed: an item's look stands
 * exactly as a model does. Throws with lookRefusal's words past `limit`.
 */
export function itemLookPayload(model: ShardModel, me: string | null, limit: number, refuse: (bytes: number, limit: number) => string | null = lookRefusal): string {
  const payload = JSON.stringify(toPayload(withAuthoredConstrain(chestModelOf(model, me))))
  const refusal = refuse(bytesOf(payload), limit)
  if (refusal) throw new Error(refusal)
  return payload
}

/** The look being forged, read and measured for its preview: its own payload, at any size up to `limit`, under your key. */
function useForgedLook(look: string | undefined, me: string | null): LoadedModel | null {
  const shard = useMemo(() => {
    if (!look) return null
    try {
      const read = fromPayload(JSON.parse(look), `forge:${look.length}:${look.slice(-16)}`)
      return read ? keepOwnTable(read, me) : null
    } catch { return null }
  }, [look, me])
  const [model, setModel] = useState<LoadedModel | null>(null)
  useEffect(() => {
    setModel(null)
    if (!shard) return
    let live = true
    void loadLookModel(shard).then((m) => { if (live) setModel(m) })
    return () => { live = false }
  }, [shard])
  return model
}

/**
 * The item's name, sentence, public key, PICTURE and MODEL with its motions.
 * `onChange` takes an update of the item as it stands (a state setter fits).
 * `idPrefix` keeps the motion switches' ids apart from another composer's.
 */
export function ItemForgeFields({ item: key, onChange: setKey, idPrefix = 'item', lookLimit = sealedLookLimit(), refuseLook = lookRefusal }: {
  item: KeyItem
  onChange: (update: (k: KeyItem) => KeyItem) => void
  idPrefix?: string
  /**
   * The largest look payload this forge takes, in bytes: in a bag, what one
   * sealed look holds (lib/sealedLooks.ts sealedLookLimit); in a chest, what a
   * tag carries (lib/looks.ts MAX_LOOK_BYTES), since a chest seals no look of
   * an item's on its own.
   */
  lookLimit?: number
  /** The words for a look over `lookLimit`: inside a chest, that it is too large to go inside one (chestLookRefusal). */
  refuseLook?: (bytes: number, limit: number) => string | null
}): JSX.Element {
  // The PICTURE control: the hidden file input, and the sentence when a file
  // was refused (the previous picture, if any, stays).
  const fileRef = useRef<HTMLInputElement>(null)
  const [pictureNote, setPictureNote] = useState<string | null>(null)
  const npub = nip19.npubEncode(key.itemPubkey)
  // MODEL: the picker open (MINE or FEED, as a chest's look), the model in
  // hand (a cube until it loads), and the icon being drawn from it. A FEED
  // object is worn by address; one of your workshop models is carried in the
  // item as its look (DECK-0004 §2.5), sealed in the bag with it.
  const me = useCyberspace((s) => s.identity.pubkey) || null
  const [picking, setPicking] = useState(false)
  const byAddress = useItemModel(key.look ? null : key.model)
  const byLook = useForgedLook(key.look, me)
  const model = key.look ? byLook : byAddress
  const wearsOne = !!key.look || !!key.model
  // The icon's name in the thumb queue: the model's address, or the look's own hash (two looks of one length and one
  // ending never share a picture: review of #1325). Hashed once per look, never per render.
  const lookHash = useMemo(() => (key.look ? bytesToHex(sha256(utf8ToBytes(key.look))) : null), [key.look])
  const iconName = lookHash ? iconKey(`look:${key.itemPubkey}:${lookHash}`) : key.model ? iconKey(key.model.address) : null
  const [iconWanted, setIconWanted] = useState(false)
  const iconUrl = useThumbs((s) => (iconName ? s.urls[iconName] : undefined))
  const iconQueued = useThumbs((s) => (iconName ? s.queue.some((j) => j.key === iconName) : false))
  // A picture decodes later: it lands only on the item it was chosen for, and
  // never once these fields are gone (CANCEL), so a late one cannot dress the
  // next forge (review of #627).
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const wear = (forPubkey: string) => (picture: { image: string; imageDim: PictureDim }): void => {
    if (live.current) setKey((k) => (k.itemPubkey === forPubkey ? { ...k, ...picture } : k))
  }
  const refused = (err: unknown): void => { if (live.current) setPictureNote(err instanceof Error ? err.message : String(err)) }

  const choosePicture = (file: File | undefined): void => {
    if (!file) return
    setPictureNote(null)
    pictureFrom(file).then(wear(key.itemPubkey), refused)
  }
  const removePicture = (): void => {
    setPictureNote(null)
    setKey((k) => {
      const next = { ...k }
      delete next.image
      delete next.imageDim
      return next
    })
  }
  const pickModel = (o: FeedObject): void => {
    // An address the tag would not carry (lib/itemModel.ts isModelAddress) would show here and be gone once placed.
    if (!isModelAddress(o.address)) { setPictureNote('That object’s address cannot ride in an item.'); return }
    setPictureNote(null)
    // The feed already holds the object: answer the fetch from it, so the
    // preview needs no second trip to a relay.
    try { primeRef(['a', o.address], JSON.parse(o.event.content)) } catch { /* fetched instead */ }
    setPicking(false)
    setIconWanted(false)
    setKey((k) => {
      const next: KeyItem = { ...k, model: { address: o.address, ...(o.seen?.[0] ? { relay: o.seen[0] } : {}) } }
      // A model or a look, never both (DECK-0004 §2.5).
      delete next.look
      return next
    })
  }
  /** One of your workshop models, carried in the item as its look. */
  const pickMine = (shardId: string): void => {
    // The workshop's model, as the chest's look reads its MINE choice.
    const shard = lookModelOf({ from: 'mine', shardId })
    if (!shard) { setPictureNote('That model is no longer in your workshop.'); return }
    let look: string
    try { look = itemLookPayload(shard, me, lookLimit, refuseLook) } catch (err) { setPictureNote(err instanceof Error ? err.message : String(err)); return }
    setPictureNote(null)
    setPicking(false)
    setIconWanted(false)
    setKey((k) => {
      const next: KeyItem = { ...k, look }
      delete next.model
      return next
    })
  }
  const pick = (choice: LookChoice): void => {
    if (choice.from === 'feed') pickModel(choice.object)
    else if (choice.from === 'mine') pickMine(choice.shardId)
  }
  const removeModel = (): void => {
    setIconWanted(false)
    setKey((k) => {
      const next = { ...k }
      delete next.model
      delete next.look
      delete next.animation
      return next
    })
  }
  const toggleMotion = (a: ItemAnimation, on: boolean): void => {
    setKey((k) => {
      const now = new Set(k.animation ?? [])
      if (on) now.add(a); else now.delete(a)
      const animation = ANIMATIONS.filter((m) => now.has(m))
      const next: KeyItem = { ...k, animation }
      if (animation.length === 0) delete next.animation
      return next
    })
  }
  const drawIcon = (): void => {
    if (!model || !iconName) return
    setPictureNote(null)
    setIconWanted(true)
    useThumbs.getState().request(iconName, model.shard)
  }
  // The drawn model, once it is in hand, fitted into the picture.
  useEffect(() => {
    if (!iconWanted) return
    // The stage gave up on it (useThumbs fail): nothing came, and nothing will.
    if (!iconUrl && !iconQueued) { setIconWanted(false); setPictureNote('The model could not be drawn.'); return }
    if (!iconUrl) return
    setIconWanted(false)
    pictureFromUrl(iconUrl).then(wear(key.itemPubkey), refused)
    // wear and refused are fresh each render; what they close over is read through refs and the item's own key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iconWanted, iconUrl, iconQueued, setKey, key.itemPubkey])

  return (
    <>
      <input
        className="avatars__input"
        value={key.name}
        onChange={(e) => { const name = e.target.value.slice(0, MAX_ITEM_NAME); setKey((k) => ({ ...k, name })) }}
        placeholder="Name the item"
        maxLength={MAX_ITEM_NAME}
        autoFocus
        aria-label="Item name"
      />
      <input
        className="avatars__input"
        value={key.about}
        onChange={(e) => { const about = e.target.value.slice(0, 280); setKey((k) => ({ ...k, about })) }}
        placeholder="A sentence about it (optional)"
        aria-label="About the item"
      />
      {/* The public half, two ways: what a chest is sealed to. The secret is never shown. */}
      <div className="compose__pubkey">
        <CopyValue className="lootd__copy" value={npub} shown={shortHex(npub, 16, 10)} />
        {' · '}
        <CopyValue className="lootd__copy" value={key.itemPubkey} shown={shortHex(key.itemPubkey, 12, 8)} />
      </div>
      {/* The picture: a preview at its own size in a 32 by 32 well, then the
          buttons. The input is hidden behind PICTURE, and cleared after each
          choice so choosing the same file again fires again. */}
      <div className="compose__row">
        <input ref={fileRef} type="file" accept={PICTURE_TYPES} hidden onChange={(e) => { choosePicture(e.target.files?.[0]); e.target.value = '' }} aria-label="Picture file" />
        {key.image && key.imageDim && (
          <span className="compose__pic-box" title={`${key.imageDim.w} by ${key.imageDim.h} pixels`}>
            <img className="compose__pic-preview" src={key.image} width={key.imageDim.w} height={key.imageDim.h} alt="" />
          </span>
        )}
        <button className="chest__act" onClick={() => fileRef.current?.click()} title={`A picture for the item, fitted into ${MAX_PICTURE_SIDE} by ${MAX_PICTURE_SIDE} pixels; it is the item's icon in ITEMS`}>{key.image ? 'CHANGE PICTURE' : 'PICTURE'}</button>
        {key.image && <button className="chest__act" onClick={removePicture} title="Forge the item without a picture">REMOVE</button>}
      </div>
      {pictureNote && <span className="shards__compose-note shards__compose-note--warn" role="status">{pictureNote}</span>}
      {/* MODEL: the SNO it wears in cyberspace, one of yours or one from the Shard Feed (the chest's picker). */}
      <div className="compose__row">
        <button className="chest__act" aria-expanded={picking} onClick={() => setPicking(true)} title="A model of yours, or one from the Shard Feed, for the item to wear in cyberspace in place of the cube">{wearsOne ? 'CHANGE MODEL' : 'MODEL'}</button>
        {wearsOne && <button className="chest__act" onClick={removeModel} title="Show the item as the cube">REMOVE MODEL</button>}
      </div>
      {/* A key's look carries the pieces a MINE model places from your workshop (itemLookPayload), so none is held back. */}
      {picking && <LookPicker carriesPieces onPick={pick} onClose={() => setPicking(false)} />}
      {wearsOne && (
        <div className="itemmodel">
          {model
            ? <ItemModelPreview model={model} animation={key.animation ?? NO_MOTION} />
            : <span className="itemmodel__preview itemmodel__wait" title={key.model?.address}>LOADING</span>}
          <div className="itemmodel__side">
            <span className="itemmodel__name" title={key.model?.address}>{model?.shard.name ?? 'MODEL'}</span>
            {ANIMATIONS.map((a) => (
              <Field key={a} id={`${idPrefix}-motion-${a}`} label={MOTION_LABEL[a].label} hint={MOTION_LABEL[a].hint}>
                <Switch id={`${idPrefix}-motion-${a}`} checked={key.animation?.includes(a) ?? false} onCheckedChange={(v) => toggleMotion(a, v)} />
              </Field>
            ))}
            <button className="chest__act" disabled={!model || iconWanted} onClick={drawIcon} title={`Draw the model as the item's ${MAX_PICTURE_SIDE} by ${MAX_PICTURE_SIDE} picture`}>{iconWanted ? 'DRAWING' : 'ICON FROM MODEL'}</button>
          </div>
        </div>
      )}
    </>
  )
}
