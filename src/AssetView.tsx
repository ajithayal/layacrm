/// <reference types="vite/client" />
import { useState, useEffect, useRef, type ReactNode } from 'react'
import {
  Box,
  Cpu,
  CircuitBoard,
  AppWindow,
  Network,
  Receipt,
  ShieldCheck,
  UserRound,
  Wrench,
  History,
  ArrowUpCircle,
  ArrowRightLeft,
  Files,
  Activity,
  MoreHorizontal,
  Copy,
  Check,
  Download,
  Camera,
  RefreshCw,
  Clock,
  CirclePause,
  X,
} from 'lucide-react'
import { api, type Item, type Person } from './main'
import { matrix } from './labels'
import './assetView.css'

const links = [
  ['overview', 'Asset Overview', Box],
  ['hardware', 'Hardware Specifications', Cpu],
  ['parts', 'Parts & Components', CircuitBoard],
  ['software', 'Software & License', AppWindow],
  ['network', 'Network Information', Network],
  ['purchase', 'Purchase Information', Receipt],
  ['warranty', 'Warranty & AMC', ShieldCheck],
  ['assignment', 'Employee Assignment', UserRound],
  ['repairs', 'Repair Status', Wrench],
  ['service', 'Service History', History],
  ['upgrade', 'Upgrade History', ArrowUpCircle],
  ['movement', 'Asset Movement', ArrowRightLeft],
  ['documents', 'Documents & Attachments', Files],
  ['activity', 'Activity Logs', Activity],
  ['more', 'More Actions', MoreHorizontal],
] as const

type Entry = { at: string; actor: string; action: string; note: string }
export type Repair = {
  id: string
  created: string
  updated: string
  status: string
  summary: string
  priority?: string
  engineer?: string
  version: number
  messages: { at: string; actor: string; action: string; message: string }[]
}
type Values = Record<string, string>
const date = (s: string) =>
  new Date(s).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
const day = (s?: string) =>
  s && /^\d{4}-\d\d-\d\d$/.test(s)
    ? Date.parse(s + 'T00:00:00Z') / 86400000
    : NaN
const today = () => day(new Date().toLocaleDateString('sv-SE'))
function coverage(start: string, end: string) {
  const left = day(end) - today(),
    duration = day(end) - day(start) + 1
  if (!Number.isFinite(left)) return { label: 'Not recorded', tone: 'neutral' }
  if (left < 0) return { label: 'Expired', tone: 'bad', percent: 0 }
  if (day(start) > today()) return { label: 'Upcoming', tone: 'blue' }
  return {
    label:
      left === 0 ? 'Expires today' : left <= 90 ? 'Expiring soon' : 'Active',
    tone: left <= 30 ? 'orange' : left <= 90 ? 'amber' : 'good',
    left,
    percent:
      duration > 0 ? Math.min(100, (100 * (left + 1)) / duration) : undefined,
  }
}
export function CoverageBars({ state: s }: { state: Values }) {
  return (
    <div className="avCoverage">
      {[
        ['Warranty', s.warrantyStart, s.warrantyEnd],
        ['AMC', s.amcStart, s.amcEnd],
      ].map(([title, start, end]) => {
        const w = coverage(start, end)
        return (
          <div className={'avPeriod ' + w.tone} key={title}>
            <strong>{title}</strong>
            <span>{w.label}</span>
            {w.percent !== undefined && (
              <progress
                aria-label={title + ' remaining'}
                max={100}
                value={w.percent}
              />
            )}
            {w.left !== undefined && <small>{w.left} days remaining</small>}
          </div>
        )
      })}
    </div>
  )
}
// Only the detail-only build for older servers uses the existing issuer queue.
// The caller checks the device's Notes action and issue permission first.
type QueueTicket = Pick<Repair, 'id' | 'summary'> & {
  at: string
  details: Partial<Pick<Repair, 'version' | 'updated' | 'messages' | 'priority'>> & {
    asset: number | string
    state?: string
    agent?: string
  }
}
async function readRepairs(id: number, signal: AbortSignal): Promise<Repair[]> {
  if (import.meta.env.VITE_ASSET_QUEUE_COMPAT !== '1')
    return api('assets/' + id + '/repairs', undefined, 'GET', signal)
  const rows: QueueTicket[] = await api('assets/repair-queue', undefined, 'GET', signal)
  return rows
    .filter(({ details }) => String(details.asset) === String(id))
    .map(({ id, at, summary, details }) => ({
      id, summary, created: at, updated: details.updated || at,
      status: details.state || 'New', version: details.version ?? 0,
      engineer: details.agent, priority: details.priority,
      messages: (details.messages || []).map(({ at, actor, action, message }) =>
        ({ at, actor, action, message })),
    }))
}
export function useAssetRepairs(id?: number) {
  const [tickets, set] = useState<Repair[]>(),
    [error, fail] = useState(''),
    [revision, reload] = useState(0)
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    const read = () =>
      readRepairs(id, controller.signal)
        .then((rows) => {
          set(rows)
          fail('')
        })
        .catch((e) => {
          if (!controller.signal.aborted) fail(e.message)
        })
    read()
    window.addEventListener('focus', read)
    return () => {
      controller.abort()
      window.removeEventListener('focus', read)
    }
  }, [id, revision])
  return { tickets, error, reload: () => reload((v) => v + 1) }
}
function tone(s: string) {
  if (/^(Resolved|Completed|Closed|Live|Available|In Use)$/i.test(s))
    return 'good'
  if (/waiting|pending|repair/i.test(s)) return 'orange'
  if (/fault|cancel|lost|reject/i.test(s)) return 'bad'
  if (/retired|disposed/i.test(s)) return 'neutral'
  return 'blue'
}
const repairSteps: Record<string, string> = {
  Start: 'In progress',
  Resolve: 'Resolved',
  Close: 'Closed',
  Reopen: 'Reopened',
  'Wait for user': 'Waiting for user',
  Assign: 'Assigned',
}
export function RepairPanel({
  feed,
  editable,
  updated,
}: {
  feed: ReturnType<typeof useAssetRepairs>
  editable: boolean
  updated: () => Promise<void>
}) {
  const [id, select] = useState(''),
    [saving, busy] = useState(false),
    [error, fail] = useState('')
  const { tickets, error: loadError, reload } = feed
  if (loadError)
    return (
      <div role="alert">
        {loadError} <button onClick={reload}>Retry</button>
      </div>
    )
  if (!tickets) return <p role="status">Loading repair tickets…</p>
  if (!tickets.length)
    return <p>No internal repair tickets recorded for this device.</p>
  const t = tickets.find((x) => x.id === id) || tickets[0]
  const steps = [
    { action: 'Ticket created', at: t.created, message: t.summary, actor: '' },
    ...t.messages,
  ]
  const milestones = steps.filter(
    (x, i) =>
      i === 0 ||
      repairSteps[x.action] ||
      /waiting|testing|diagnosis|cancel/i.test(x.action),
  )
  const closed = /^(Closed|Resolved|Completed)$/i.test(t.status)
  const next: Record<string, string[]> = {
    New: ['Start'],
    Assigned: ['Start'],
    Reopened: ['Start'],
    'In progress': ['Wait for user', 'Resolve'],
    'Waiting for user': ['Start', 'Resolve'],
    Resolved: ['Close', 'Reopen'],
    Closed: ['Reopen'],
  }
  const actions = [
    ...(next[t.status] || []),
    ...(t.status === 'Closed' ? [] : ['Reply']),
  ]
  return (
    <div className="avRepair">
      <div className="avTicketHead">
        <span>Repair ticket</span>
        <strong title={t.id}>{t.id}</strong>
        <span className={'avPill ' + tone(t.status)}>{t.status}</span>
        <button
          className="avIcon"
          aria-label="Refresh tickets"
          onClick={reload}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      <div className="avFacts">
        {[
          ['Assigned engineer', t.engineer || 'Unassigned'],
          ['Priority', t.priority],
          ['Created', date(t.created)],
          ['Last update', date(t.updated)],
        ].map(([label, val]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{val || '—'}</strong>
          </div>
        ))}
      </div>
      <div className="avTrack" aria-label="Recorded repair milestones">
        {milestones.map((m, i) => {
          const last = i === milestones.length - 1,
            done = !last || closed,
            Icon = done
              ? Check
              : /waiting/i.test(t.status)
                ? CirclePause
                : /cancel/i.test(t.status)
                  ? X
                  : Clock
          return (
            <div key={i} className={done ? 'good' : tone(t.status)}>
              <span>
                <Icon size={14} />
              </span>
              {i === 0
                ? 'Start'
                : last && closed
                  ? t.status
                  : repairSteps[m.action] || m.action}
            </div>
          )
        })}
        {!closed && !/cancel/i.test(t.status) && (
          <div className="neutral">
            <span />
            <small>Complete</small>
          </div>
        )}
      </div>
      <ol className="avLog">
        {steps.map((m, i) => (
          <li key={i}>
            <strong>{repairSteps[m.action] || m.action}</strong>
            <time>{date(m.at)}</time>
            <div>
              {m.message}
              {m.actor && <small>{m.actor}</small>}
            </div>
          </li>
        ))}
      </ol>
      <h3>Other Repair Tickets</h3>
      {tickets.length === 1 ? (
        <p>No other repair tickets for this asset.</p>
      ) : (
        <div className="avScroll">
          <table>
            <thead>
              <tr>
                {[
                  'Repair ticket',
                  'Issue',
                  'Created',
                  'Last update',
                  'Engineer',
                  'Priority',
                  'Status',
                  '',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tickets
                .filter((x) => x.id !== t.id)
                .map((x) => (
                  <tr key={x.id}>
                    <td title={x.id}>{x.id.slice(0, 8)}</td>
                    <td>{x.summary}</td>
                    <td>{date(x.created)}</td>
                    <td>{date(x.updated)}</td>
                    <td>{x.engineer || '—'}</td>
                    <td>{x.priority || '—'}</td>
                    <td>
                      <span className={'avPill ' + tone(x.status)}>
                        {x.status}
                      </span>
                    </td>
                    <td>
                      <button
                        className="avLink"
                        disabled={saving}
                        onClick={() => {
                          select(x.id)
                          fail('')
                          document
                            .getElementById('block-repairs')
                            ?.scrollIntoView()
                        }}
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {editable && (
        <form
          className="avReply"
          key={t.id + t.version}
          onSubmit={async (e) => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            busy(true)
            fail('')
            try {
              await api('assets/repair-queue', {
                id: t.id,
                version: t.version,
                action: form.get('action'),
                message: form.get('message'),
              })
              reload()
              await updated()
            } catch (e) {
              fail((e as Error).message)
            } finally {
              busy(false)
            }
          }}
        >
          <label>
            Ticket action
            <select name="action">
              {actions.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Public reply
            <input name="message" required maxLength={2000} />
          </label>
          <div className="apButtons">
            <button disabled={saving} className="primary">
              Update repair
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </div>
  )
}

export function AssetSummary({
  state: s,
  history,
  tickets,
}: {
  state: Values
  history: Entry[]
  tickets?: Repair[]
}) {
  const age = today() - day(s.purchaseDate)
  const visits = history.filter((e) => e.action === 'Service')
  const dates = [
    ...visits.map((e) => e.at),
    ...(tickets || []).map((t) => t.updated),
  ].sort((a, b) => Date.parse(b) - Date.parse(a))
  return (
    <div className="avFacts avSummary">
      {[
        ['Warranty', coverage(s.warrantyStart, s.warrantyEnd).label],
        ['Asset age', age >= 0 ? age + ' days' : '—'],
        ['Service calls', tickets?.length ?? '—'],
        ['Last service', dates.length ? date(dates[0]) : '—'],
      ].map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}
export function Assignment({ person }: { person?: Person }) {
  if (!person) return null
  return (
    <div className="apGrid">
      {[
        ['Employee ID', person.staffNumber || person.id],
        ['Work email', person.email],
        ['Designation', person.designation || person.jobTitle],
      ].map(([label, val]) => (
        <div className="apValue" key={label}>
          <small>{label}</small>
          <span>{val || '—'}</span>
        </div>
      ))}
    </div>
  )
}
export function WorkHistory({ item, kinds }: { item: Item; kinds: string[] }) {
  const rows = item.work?.filter((w) => kinds.includes(w.kind)) || []
  if (!rows.length) return null
  return (
    <ol className="avLog">
      {rows.map((w, i) => (
        <li key={i}>
          <strong>{w.state}</strong>
          <time>{date(w.at)}</time>
          <div>
            {[w.description, w.address, w.vlan ? 'VLAN ' + w.vlan : '']
              .filter(Boolean)
              .join(' · ')}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function AssetFrame({
  editing,
  state: s,
  photo,
  url,
  exportable,
  changePhoto,
  changeAsset,
  status,
  page,
  choose,
  actions,
  children,
  parts,
  purchase,
  repairs,
}: {
  editing: boolean
  state: Values
  photo?: string
  url?: string
  exportable: boolean
  changePhoto?: () => void
  changeAsset: () => void
  status: string
  page: string
  choose: (k: string) => void
  actions: ReactNode
  children: ReactNode
  parts: boolean
  purchase: boolean
  repairs: boolean
}) {
  const [copy, setCopy] = useState('')
  const right = useRef<HTMLDivElement>(null)
  if (editing) return <>{children}</>
  const menu = links.filter(([id]) =>
    id === 'parts'
      ? parts
      : id === 'purchase'
        ? purchase
        : id === 'repairs'
          ? repairs
          : true,
  )
  const code = url ? matrix(url) : undefined
  const img = code
    ? 'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 ${code.count} ${code.count}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${code.path}"/></svg>`,
      )
    : ''
  const coverageState = coverage(s.warrantyStart, s.warrantyEnd)
  function visit(id: string) {
    choose(id)
    requestAnimationFrame(() => {
      const el = right.current
      if (!el) return
      if (
        el.getBoundingClientRect().top < 60 ||
        el.getBoundingClientRect().top > innerHeight * 0.55
      )
        el.scrollIntoView({ block: 'start' })
      el.focus({ preventScroll: true })
    })
  }
  return (
    <>
      <div className="avTools apButtons">{actions}</div>
      <div className="avLayout">
        <aside className="avProfile" aria-label="Asset profile">
          <div className="avIdentity">
            <div className="avPictures">
              <div className="avProduct">
                {photo ? (
                  <img alt="Asset photograph" src={photo} />
                ) : (
                  <Box size={42} strokeWidth={1.25} />
                )}
                {changePhoto && (
                  <button
                    className="avIcon"
                    type="button"
                    aria-label="Change asset image"
                    title="Change asset image"
                    onClick={changePhoto}
                  >
                    <Camera size={15} />
                  </button>
                )}
              </div>
              {img && (
                <div className="avQR">
                  <img src={img} alt="Asset QR code" />
                  {exportable && (
                    <a
                      href={img}
                      download={s.tag.replaceAll('/', '-') + '-QR.svg'}
                    >
                      <Download size={12} /> QR
                    </a>
                  )}
                </div>
              )}
            </div>
            <h1>{s.title || s.tag}</h1>
            <p>{[s.make, s.model].filter(Boolean).join(' ') || s.type}</p>
            {(
              [
                ['Asset ID', s.tag],
                ['Serial number', s.serial],
              ] as const
            ).map(([label, value]) => (
              <div className="avSerial" key={label}>
                <div>
                  <small>{label}</small>
                  <strong>{value || '—'}</strong>
                </div>
                {value && (
                  <button
                    type="button"
                    className="avIcon"
                    aria-label={'Copy ' + label}
                    title={'Copy ' + label}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(value)
                        setCopy(label + ' copied')
                      } catch {
                        setCopy('Select the number to copy it manually.')
                      }
                    }}
                  >
                    <Copy size={14} />
                  </button>
                )}
              </div>
            ))}
            {copy && <small role="status">{copy}</small>}
            <div className="avBadges">
              <span className={'avPill ' + tone(status)}>{status}</span>
              <span className={'avPill ' + coverageState.tone}>
                Warranty · {coverageState.label}
              </span>
            </div>
            <div className="avUser">
              <UserRound size={15} />
              {s.custodian || 'Unassigned'}
            </div>
            <button className="avLink" onClick={changeAsset}>
              <ArrowRightLeft size={14} />
              Change asset
            </button>
          </div>
          <nav aria-label="Asset sections">
            {menu.map(([key, name, Icon]) => (
              <button
                key={key}
                type="button"
                aria-current={page === key ? 'page' : undefined}
                onClick={() => visit(key)}
              >
                <Icon size={16} />
                {name}
              </button>
            ))}
          </nav>
          <label className="avMobile">
            Asset section
            <select
              aria-label="Asset section"
              value={page}
              onChange={(e) => visit(e.target.value)}
            >
              {menu.map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </aside>
        <div className="avContent" ref={right} tabIndex={-1}>
          {children}
        </div>
      </div>
    </>
  )
}
