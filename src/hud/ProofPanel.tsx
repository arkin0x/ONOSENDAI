import { movementCapabilityIssue } from '../lib/proofCapability'
/**
 * ProofPanel.tsx - live movement proof telemetry.
 *
 * The point of this panel is that movement in Cyberspace is not free and not
 * uniform. While the cursor is away from the avatar it previews what the
 * uncommitted action would cost, live: a Cantor hop when the tree fits, a
 * Merkle sidestep across the wall when it does not. Once committed it streams
 * the real computation.
 */

import { CloudUpload, Footprints, OctagonAlert } from 'lucide-react'
import { Explanation } from './Explanation'
import { ItemIcon } from './ItemIcon'
import { SecretsModal } from './SecretsModal'
import { useRoomKeys } from '../store/useKeyring'
import { useSecrets } from '../store/useSecrets'
import { useCalibration } from '../lib/calibration'
import { satsOf } from '../lib/cloud'
import { previewWindow, routeLabel, useRoutePreview } from './routePreview'
import { formatMs, formatOps } from '../lib/space'
import { BROKEN_CHAIN_MESSAGE, FORKED_CHAIN_MESSAGE, MAX_COMPUTE_HEIGHT, RELAY_STOPPED_MESSAGE, brokenChainMessage, hopPlane, useCyberspace, type CloudState, type MovePlan, type MoveMode, type ProofState, shownProof, shownPlan } from '../store/useCyberspace'
import { useChainStop } from '../hooks/useChainStop'
import { useChainUi } from '../store/useChainUi'
import { CopyValue } from './ui/CopyValue'

const MOVE_MODES: Array<[MoveMode, string, string]> = [
  ['single', 'SINGLE ACTION', 'One action per press'],
  ['auto', 'AUTOMATIC', 'The whole route, in order'],
]

function StatusLabel({ status }: { status: string }): JSX.Element {
  const label: Record<string, string> = {
    idle: 'IDLE',
    uncommitted: 'UNCOMMITTED',
    'route-ready': 'ROUTE READY',
    'cloud-route-ready': 'CLOUD ROUTE READY',
    computing: 'COMPUTING',
    hashing: 'HASHING',
    'cloud-computing': 'HOSAKA COMPUTING',
    quoting: 'QUOTING',
    confirm: 'AWAITING YOUR PAY',
    funding: 'FUNDING',
    awaiting_payment: 'AWAITING PAYMENT',
    paid: 'FUNDED',
    verifying: 'VERIFYING',
    signing: 'SIGN TO CONTINUE',
    paused: 'ROUTE PAUSED',
    failed: 'ROUTE FAILED',
    done: 'PROVEN',
    infeasible: 'INFEASIBLE',
  }
  return <span className={`status status--${status}`}>{label[status] ?? status}</span>
}

/**
 * What a move said while the cursor is still aimed: refused, retrying, or
 * waiting on the saved chain's signatures. The preview of the next move
 * takes the panel then, so the reason gets one line above it, or nobody
 * would see why the move did not go (review of #236). Null when nothing is
 * to be said there, or when the broken-chain line above already says it.
 */
export function noticeWhileAimed(previewing: boolean, proof: Pick<ProofState, 'message'>, broken: boolean): string | null {
  if (!previewing || proof.message === null) return null
  if (broken && (proof.message === BROKEN_CHAIN_MESSAGE || proof.message === FORKED_CHAIN_MESSAGE || proof.message === RELAY_STOPPED_MESSAGE)) return null
  return proof.message
}

export function ProofPanel(): JSX.Element {
  const proof = useCyberspace(shownProof)
  // What calibration measured this machine finishing in budget: conservative
  // defaults until the quiet benchmark lands, then the line updates in place.
  const hopCeil = useCalibration((s) => s.hopHeight)
  const sidestepCeil = useCalibration((s) => s.sidestepHeight)
  const moveMode = useCyberspace((s) => s.moveMode)
  // Every key on the KEYRING: regions held and rooms opened.
  const heldCount = useSecrets((s) => Object.keys(s.keys).length) + useRoomKeys().length
  // In the store, so RETURN from a region can bring the list back.
  const secrets = useSecrets((s) => s.open)
  // This machine's hop ceiling as the commit attempts it: the protocol cap,
  // lowered to what calibration measured (the preview hook uses the same).
  const ceiling = Math.min(MAX_COMPUTE_HEIGHT, hopCeil)

  const plan = useCyberspace(shownPlan)
  const cloud = useCyberspace((s) => s.cloud)
  const resumePlan = useCyberspace((s) => s.resumePlan)
  const cancelPlan = useCyberspace((s) => s.cancelPlan)
  // HOSAKA's caps whatever the cloud mode: what a move needs does not depend
  // on a setting, and the button (useOffer) reads it the same way.
  const cloudOn = cloud.limits !== null

  // Live preview of the action the cursor is lining up: the same data the
  // route overlay above the controls shows (routePreview.ts).
  const preview = useRoutePreview()
  const position = useCyberspace((s) => s.position)
  const cursor = useCyberspace((s) => s.cursor)
  // The plane the hop lands in, as the preview plans it (useCyberspace hopPlane; review of #1212).
  const plane = useCyberspace(hopPlane)
  const firstStep = preview?.steps?.[0]
  const capabilityIssue = preview ? movementCapabilityIssue(
    firstStep?.kind ?? 'hop', firstStep?.from ?? position, firstStep?.to ?? cursor,
    plane, firstStep?.source === 'cloud' ? 'cloud' : 'local',
  ) : null
  // A broken chain refuses every move (store whyNoMove). Said here whatever
  // the panel is showing, since a preview of a move that cannot be signed
  // would otherwise stand in for the reason, with the way to the notice.
  // A rejected proof's stop refuses them too (lib/chainStop.ts); a hop above the relay's ceiling does not.
  const stop = useChainStop()
  const brokenLine = stop?.source === 'rules' ? brokenChainMessage(stop.broken) : stop?.source === 'relay' && stop.stop.kind === 'broken' ? RELAY_STOPPED_MESSAGE : null
  const broken = brokenLine !== null

  const previewing = preview !== null && proof.status !== 'computing' && plan === null
  const aimedNotice = noticeWhileAimed(previewing, proof, broken)
  const refusedWhileAimed = aimedNotice !== null && proof.status === 'infeasible'
  const status =
    plan
      ? plan.status === 'paused' ? (plan.awaiting ? 'signing' : 'paused')
        : plan.status === 'failed' ? 'failed'
        : plan.status === 'funding' ? (cloud.status === 'idle' ? 'quoting' : cloud.status)
        : plan.step.source === 'cloud' ? (cloud.status === 'computing' || cloud.status === 'quoting' || cloud.status === 'paid' ? 'cloud-computing' : cloud.status)
        : plan.step.kind === 'sidestep' ? 'hashing' : 'computing'
      : proof.status === 'computing'
        ? proof.mode === 'sidestep' ? 'hashing' : 'computing'
        : previewing
          ? refusedWhileAimed || capabilityIssue ? 'infeasible'
            : preview.route ? (preview.route.infeasibleAt !== null ? 'infeasible' : preview.route.cloudSteps > 0 ? 'cloud-route-ready' : 'route-ready') : 'uncommitted'
          : proof.status

  return (
    <section className="panel panel--proof">
      <header className="panel__head">
        <h2>Movement proof</h2>
        <StatusLabel status={status} />
      </header>

      {broken && (
        <p className="notice">
          {brokenLine}
          <button className="tag tag--tap" onClick={() => useChainUi.getState().setBrokenView('notice')}>WHY, AND RESPAWN</button>
        </p>
      )}

      <div className="bar">
        <div
          className={`bar__fill bar__fill--${proof.status}`}
          style={{ width: `${Math.round(proof.progress * 100)}%` }}
        />
      </div>

      {previewing && capabilityIssue && capabilityIssue !== aimedNotice && <p className="notice" role="status">{capabilityIssue}</p>}

      {aimedNotice && <p className="notice" role="status">{aimedNotice}</p>}

      {plan ? (
        <RouteView plan={plan} proof={proof} cloud={cloud} onResume={resumePlan} onCancel={cancelPlan} />
      ) : previewing && preview.route ? (
        <>
          <dl className="stats">
            <div>
              <dt>Route</dt>
              <dd>{routeLabel(preview.route)}</dd>
            </div>
            <div>
              <dt>Highest boundary</dt>
              {/* The tallest power-of-two boundary the move crosses: the max
                  LCA height. The summary's tallestWall counts only walls a
                  sidestep goes through, which a one-hop cloud route has none
                  of, and read 2^0. */}
              <dd>2^{Math.max(preview.hop.maxHeight, preview.route.tallestWall)}</dd>
            </div>
            <div>
              <dt>LCA x / y / z</dt>
              <dd>{`${preview.hop.lcaX} / ${preview.hop.lcaY} / ${preview.hop.lcaZ}`}</dd>
            </div>
            <div>
              <dt>Hop ceiling</dt>
              <dd>2^{ceiling}</dd>
            </div>
          </dl>
          {preview.route.infeasibleAt !== null ? (
            <div className="notice">
              <p className="notice__head"><OctagonAlert size={13} strokeWidth={2.25} aria-hidden /> OUT OF REACH</p>
              <p className="notice__body">{`Step ${preview.route.infeasibleAt + 1} crosses a boundary higher than ${cloudOn ? 'this machine or HOSAKA' : 'this machine'} computes. Line up a nearer cursor${cloudOn ? '' : ', or turn the cloud on'}.`}</p>
            </div>
          ) : preview.route.cloudSteps > 0 ? (
            <div className="notice notice--offload">
              <p className="notice__head"><CloudUpload size={13} strokeWidth={2.25} aria-hidden /> HOSAKA CAN TAKE THIS</p>
              <p className="notice__body">This machine does not have the memory to compute the target. HOSAKA Cloud Compute has the capacity to offload this calculation and return the result.</p>
            </div>
          ) : (
            <div className="notice notice--sidestep">
              <p className="notice__head"><Footprints size={13} strokeWidth={2.25} aria-hidden /> A WALK, NOT A HOP</p>
              <p className="notice__body">{`A 2^${Math.max(preview.hop.maxHeight, preview.route.tallestWall)} boundary lies between you and the cursor, higher than this machine hops (2^${ceiling}). A sidestep buys exactly 1 gibson through it, so the way is hops to the boundary, the sidestep, and hops on.`}</p>
            </div>
          )}
          {preview.steps && (
            <ol className="route route--preview" aria-label="The route this cursor would take">
              {previewWindow(preview.steps).map((r, i) => typeof r === 'number' ? (
                <li key={`gap-${i}`} className="route__step route__step--gap">
                  <span className="route__index">…</span>
                  <span className="route__kind">{`${r} more`}</span>
                </li>
              ) : (
                <li key={r.index} className={`route__step route__step--${r.state}`}>
                  <span className="route__index">{r.index + 1}</span>
                  <span className="route__kind">{r.kind}</span>
                  <span className="route__height">{r.height}</span>
                  <span className="route__state">{r.label}</span>
                </li>
              ))}
            </ol>
          )}
          {preview.route.steps > 64 && preview.route.cloudSteps === 0 && (
            <p className="notice">
              {`That is a long walk: ${preview.route.capped ? 'more than ' : ''}${preview.route.sidesteps} sidesteps and ${preview.route.hops} hops, one commit and one signature each. HOSAKA is offered only where this machine cannot go; a nearer cursor, or hyperspace, is the shorter way.`}
            </p>
          )}
        </>
      ) : previewing ? (
        <>
          <dl className="stats">
            <div>
              <dt>Est. Cantor ops</dt>
              <dd>{formatOps(preview.hop.totalOps)}</dd>
            </div>
            <div>
              <dt>Max LCA h</dt>
              <dd>{preview.hop.maxHeight}</dd>
            </div>
            <div>
              <dt>LCA x / y / z</dt>
              <dd>{`${preview.hop.lcaX} / ${preview.hop.lcaY} / ${preview.hop.lcaZ}`}</dd>
            </div>
            <div>
              <dt>Terrain K</dt>
              <dd>{preview.hop.terrainK}</dd>
            </div>
          </dl>
          <ol className="route route--preview" aria-label="The route this cursor would take">
            <li className="route__step route__step--next">
              <span className="route__index">1</span>
              <span className="route__kind">HOP</span>
              <span className="route__height">{`2^${preview.hop.maxHeight}`}</span>
              <span className="route__state">this machine</span>
            </li>
          </ol>
          <p className="legend__note">Space commits this hop. X recalls the cursor.</p>
        </>
      ) : (
        <>
          <dl className="stats">
            <div>
              <dt>Type</dt>
              <dd>{proof.status === 'idle' ? '—' : proof.mode}</dd>
            </div>
            <div>
              <dt>Elapsed</dt>
              <dd>{formatMs(proof.elapsedMs)}</dd>
            </div>
            <div>
              <dt>{proof.mode === 'sidestep' ? 'SHA-256 hashes' : 'Cantor ops'}</dt>
              <dd>{proof.totalOps === null ? '—' : formatOps(proof.totalOps)}</dd>
            </div>
            <div>
              <dt>LCA x / y / z</dt>
              <dd>
                {proof.lca === null ? '—' : `${proof.lca.x} / ${proof.lca.y} / ${proof.lca.z}`}
              </dd>
            </div>
          </dl>

          {proof.proofHash && (
            <div className="hash">
              <span className="hash__label">proof</span>
              <code><CopyValue value={proof.proofHash} /></code>
            </div>
          )}

          {proof.message && !(broken && proof.message === brokenLine) && <p className="notice">{proof.message}</p>}
        </>
      )}

      {/* Every region you hold the key to, and what it cost to get there. */}
      <div className="proof__secrets">
        <button className="avatars__go" onClick={() => useSecrets.getState().setOpen(true)}>
          <ItemIcon type="key" size={12} /> KEYRING{heldCount > 0 ? ` (${heldCount})` : ''}
        </button>
      </div>
      {secrets && <SecretsModal onClose={() => useSecrets.getState().setOpen(false)} />}

      {/* What COMMIT does with a route: its first step, or all of them. */}
      <div className="proof__mode" role="radiogroup" aria-label="What commit runs">
        <span className="login__label">COMMIT BUTTON ACTION:</span>
        <div className="cloud__modes">
          {MOVE_MODES.map(([mode, label, title]) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={moveMode === mode}
              title={title}
              className={`secret__act cloud__mode ${moveMode === mode ? 'is-on' : ''}`}
              onClick={() => useCyberspace.getState().setMoveMode(mode)}
            >{label}</button>
          ))}
        </div>
        <span className="cloud__profile-note">
          {moveMode === 'auto'
            ? 'Every step of the route in order, stopping only if a signature is declined or a step fails.'
            : 'One step per press: the one the button names. The cursor stays where it is, so the next press takes the next step.'}
        </span>
      </div>

      <hr className="proof__rule" />

      <p className="legend__note">
        THIS MACHINE BENCHMARK
        <br />{`HOP <= 2^${hopCeil}`}
        <br />{`SIDESTEP <= 2^${sidestepCeil}`}
      </p>

      <Explanation>
        A hop is the standard movement action in cyberspace. You choose a
        destination and calculate a spatial proof containing your position and
        destination. Once complete, you move. A hop is a storage/IO bound
        proof-of-work operation. A sidestep is an alternative movement action
        that only moves 1 Gibson in a single direction; it is used to cross
        boundaries that are too large to cross with a hop action. Sidestep is a
        hashpower-bound proof-of-work operation. The downside of a sidestep is
        that you do not attain the cantor root of the region you enter, so you
        cannot decrypt the region's contents if anything is hidden there.
      </Explanation>
    </section>
  )
}

const CLOUD_STAGE: Record<string, string> = {
  quoting: 'asking HOSAKA',
  confirm: 'waiting for your PAY',
  funding: 'checking your balance, asking for the invoice',
  awaiting_payment: 'waiting for the invoice to be paid',
  paid: 'funded',
  computing: 'HOSAKA computing',
  verifying: 'verifying the cloud result here',
  error: 'cloud error',
}

/** What the running route is doing right now, in a few words: what it waits on, when it says. */
export function routeDoing(plan: MovePlan, proof: { progress: number; message: string | null }, cloud: CloudState): string {
  const step = plan.step
  return plan.status === 'paused'
    ? plan.awaiting ? 'proof done, waiting for your signature' : 'paused'
    : plan.status === 'failed'
      ? 'failed'
      : plan.status === 'funding'
        ? CLOUD_STAGE[cloud.status] ?? 'quoting the route'
        : proof.message
          ? proof.message
        : step.source === 'cloud'
          ? `${CLOUD_STAGE[cloud.status] ?? cloud.status}${cloud.progress !== null ? ` ${Math.round(cloud.progress * 100)}%` : ''}`
          : `${step.kind === 'sidestep' ? 'hashing' : 'computing'} ${Math.round(proof.progress * 100)}%`
}

/** The running route: where it is, what it is doing, and the two buttons. */
function RouteView({ plan, proof, cloud, onResume, onCancel }: {
  plan: MovePlan
  proof: { progress: number; elapsedMs: number; message: string | null }
  cloud: CloudState
  onResume: () => void
  onCancel: () => void
}): JSX.Element {
  const total = plan.summary.steps
  const n = plan.done + 1
  const step = plan.step
  const kind = `${step.source === 'cloud' ? 'CLOUD ' : ''}${step.kind === 'sidestep' ? 'SIDESTEP' : 'HOP'}`
  const what =
    step.kind === 'sidestep'
      ? `1 gibson through the 2^${step.maxHeight} boundary`
      : `up to the ${step.maxHeight === 0 ? 'same block' : `2^${step.maxHeight} block edge`}`
  const doing = routeDoing(plan, proof, cloud)
  const routeCost = cloud.quote?.route ? satsOf(cloud.quote.costMsats) : null
  return (
    <>
      <dl className="stats">
        <div>
          <dt>Route</dt>
          <dd>{`step ${n} of ${plan.summary.capped ? `${total}+` : total}`}</dd>
        </div>
        <div>
          <dt>This step</dt>
          <dd>{`${kind} ${what}`}</dd>
        </div>
        <div>
          <dt>Signed so far</dt>
          <dd>{`${plan.done} of ${total} (${plan.summary.hops} hops, ${plan.summary.sidesteps} sidesteps)`}</dd>
        </div>
        {plan.summary.cloudSteps > 0 && (
          <div>
            <dt>HOSAKA</dt>
            <dd>{`${plan.summary.cloudSteps} step${plan.summary.cloudSteps === 1 ? '' : 's'}${routeCost !== null ? `, ${routeCost} sats` : ''}`}</dd>
          </div>
        )}
        <div>
          <dt>Status</dt>
          <dd>{doing}</dd>
        </div>
      </dl>
      <ol className="route">
        {routeWindow(plan).map((r) => (
          <li key={r.index} className={`route__step route__step--${r.state}`}>
            <span className="route__index">{r.index + 1}</span>
            <span className="route__kind">{r.kind}</span>
            <span className="route__height">{r.height}</span>
            <span className="route__state">{r.label}</span>
          </li>
        ))}
      </ol>
      {plan.message && <p className="notice">{plan.message}</p>}
      {cloud.message && plan.status !== 'failed' && <p className="legend__note">{cloud.message}</p>}
      <div className="route__row">
        {plan.status === 'paused' && (
          <button className="route__button route__button--resume" onClick={onResume}>
            {plan.awaiting ? 'SIGN AND CONTINUE' : 'RESUME'}
          </button>
        )}
        <button className="route__button" onClick={onCancel}>
          {plan.status === 'running' ? 'STOP ROUTE' : 'CANCEL ROUTE'}
        </button>
      </div>
      <p className="legend__note">
        Steps already signed stay on the chain. Cancelling leaves you where the last one landed.
      </p>
    </>
  )
}

/** The few steps around the current one, as the panel lists them. */
function routeWindow(plan: MovePlan): Array<{ index: number; kind: string; height: string; state: string; label: string }> {
  const rows: Array<{ index: number; kind: string; height: string; state: string; label: string }> = []
  const first = Math.max(0, plan.done - 2)
  for (let i = first; i < plan.done; i++) rows.push({ index: i, kind: '·', height: '', state: 'done', label: 'signed' })
  const s = plan.step
  rows.push({
    index: plan.done,
    kind: `${s.source === 'cloud' ? 'CLOUD ' : ''}${s.kind === 'sidestep' ? 'SIDESTEP' : 'HOP'}`,
    height: `2^${s.maxHeight}`,
    state: plan.status,
    label: plan.status === 'running' ? 'now' : plan.status === 'paused' ? 'paused' : plan.status === 'funding' ? 'funding' : 'failed',
  })
  const remaining = plan.summary.steps - plan.done - 1
  if (remaining > 0) rows.push({ index: plan.done + 1, kind: '·', height: '', state: 'next', label: `${plan.summary.capped ? `${remaining}+` : remaining} more` })
  return rows
}
