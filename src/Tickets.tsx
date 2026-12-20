import { useEffect, useState } from 'react'
import {
  Ticket,
  FolderOpen,
  CheckCheck,
  CircleAlert,
  LayoutGrid,
  List,
  PlusCircle,
  UserRound,
  MessagesSquare,
  Clock3,
} from 'lucide-react'
import { api, type Workspace } from './main'
import './tickets.css'

type Row = Workspace['records'][number]
type Entry = { action: string; at: string; actor: string; message: string }
type Agent = { id: number; name: string; branch: string }
type Request = {
  branch?: string
  id: string
  kind: string
  at: string
  summary: string
  status: string
  name?: string
  employee?: number
  details?: {
    technician?: number
    agent?: string
    decidedAt?: string
    response?: string
    asset?: number
    state?: string
    subject?: string
    priority?: string
    category?: string
    messages?: Entry[]
    private?: Entry[]
    version?: number
    updated?: string
  }
}
const kinds = [
  'Create Support Ticket',
  'IT Support',
  'HR Support',
  'Accounts Support',
]
const categories = [
  'Hardware',
  'OS / software',
  'Accessory',
  'Network / VPN',
  'Email / M365',
  'Printer',
  'Access',
  'Security',
  'Replacement',
  'Other',
]
type Case = {
  id: string
  title: string
  category: string
  priority: string
  stage: string
  at: string
  person?: string
  request?: Request
  record?: Row
}
const status = (s: string) =>
  s === 'Rejected'
    ? 4
    : ['Resolved', 'Closed'].includes(s)
      ? 2
      : ['Pending', 'Waiting for user'].includes(s)
        ? 3
        : ['Open', 'New'].includes(s)
          ? 0
          : 1
const colors = ['#fb691f', '#ac42bb', '#00b866', '#029fd1', '#b53530']
const metrics = [
  'New Tickets',
  'Open Tickets',
  'Solved Tickets',
  'Pending Tickets',
]
const stamp = (s: string) =>
  s
    ? new Date(s).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : ''
export function Conversation({
  item,
  refresh,
  internal = false,
  staff = [],
  manager = false,
}: {
  staff?: Agent[]
  manager?: boolean
  item: Request
  refresh: () => Promise<void>
  internal?: boolean
}) {
  const [error, fail] = useState(''),
    [busy, lock] = useState(false)
  const [action, pick] = useState('')
  if (!kinds.includes(item.kind)) return null
  const d = item.details,
    stage = d?.state || item.status
  const options = ['Closed', 'Rejected'].includes(stage)
    ? []
    : ['Reply', ...(internal ? ['Private note'] : [])]
  if (
    internal &&
    ['Approved', 'Assigned', 'Reopened', 'Waiting for user'].includes(stage)
  )
    options.push('Start')
  if (
    manager &&
    item.status === 'Approved' &&
    kinds.slice(0, 2).includes(item.kind) &&
    !['Resolved', 'Closed'].includes(stage)
  )
    options.push('Assign')
  if (internal && stage === 'In progress') options.push('Wait for user')
  if (internal && ['In progress', 'Waiting for user'].includes(stage))
    options.push('Resolve')
  if (stage === 'Resolved') options.push('Close')
  if (['Resolved', 'Closed'].includes(stage)) options.push('Reopen')
  return (
    <details className="conversation">
      <summary>Conversation · {d?.messages?.length || 0} messages</summary>
      <div className="discussion">
        <div>
          <p>{item.summary}</p>
          {d?.decidedAt && (
            <small>
              {item.status} · {stamp(d.decidedAt)}
            </small>
          )}
          {[...(d?.messages || []), ...(internal ? d?.private || [] : [])]
            .sort((a, b) => a.at.localeCompare(b.at))
            .map((m, i) => (
              <blockquote key={i} data-private={m.action === 'Private note'}>
                <b>
                  {m.actor} · {m.action}
                </b>{' '}
                <small>{stamp(m.at)}</small>
                <p>{m.message}</p>
              </blockquote>
            ))}
          {options.length > 0 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                const form = e.currentTarget
                lock(true)
                fail('')
                try {
                  await api(
                    internal ? 'mobile/manage/support' : 'mobile/support',
                    {
                      id: item.id,
                      version: d?.version || 0,
                      ...Object.fromEntries(new FormData(form)),
                    },
                  )
                  form.reset()
                  pick('')
                  await refresh()
                } catch (e) {
                  fail((e as Error).message)
                } finally {
                  lock(false)
                }
              }}
            >
              <select
                aria-label="Ticket action"
                name="action"
                onChange={(e) => pick(e.target.value)}
              >
                {options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              {action === 'Assign' && options.includes('Assign') && (
                <select name="technician" aria-label="Technician" required>
                  <option value="">Select technician</option>
                  {staff
                    .filter(
                      (a) => a.branch === item.branch && a.id !== item.employee,
                    )
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              )}
              <small
                className="replyVisibility"
                data-private={action === 'Private note'}
              >
                {action === 'Private note'
                  ? 'Internal note · hidden from requester'
                  : 'Visible to the requester and support team'}
              </small>
              <textarea
                aria-label="Message"
                name="message"
                required
                maxLength={2000}
                placeholder="Enter a message or resolution"
              />
              <button disabled={busy} className="primary">
                Send
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <dl>
          {[
            ['Requester', item.name || 'You'],
            ['Category', d?.category || item.kind],
            ['Asset', d?.asset ? '#' + d.asset : 'No linked device'],
            ['Assigned to', d?.agent || 'Unassigned'],
            ['Review', item.status],
            [
              'First response',
              d?.response ? stamp(d.response) : 'Awaiting response',
            ],
          ].map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </details>
  )
}
export function TicketForm({
  kind,
  asset,
  onSaved,
}: {
  kind: string
  asset?: number
  onSaved: (id: string) => void
}) {
  const [busy, lock] = useState(false),
    [error, fail] = useState('')
  return (
    <form
      className="card ticketForm"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = e.currentTarget
        lock(true)
        fail('')
        try {
          const r = await api('mobile/service', {
            kind,
            asset,
            ...Object.fromEntries(new FormData(form)),
          })
          form.reset()
          onSaved(r.reference)
        } catch (e) {
          fail((e as Error).message)
        } finally {
          lock(false)
        }
      }}
    >
      <h3>
        {kind}
        {asset ? ' · Asset #' + asset : ''}
      </h3>
      <label>
        Subject
        <input required name="subject" pattern=".*\S.*" maxLength={160} />
      </label>
      <label>
        Category
        <select name="category">
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select name="priority" defaultValue="Medium">
          {['Low', 'Medium', 'High', 'Critical'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Details
        <textarea required name="summary" maxLength={1000} rows={4} />
      </label>
      <small>
        Requests go to employee app administrators for review. Keep passwords
        out of your message.
      </small>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        Submit for review
      </button>
    </form>
  )
}
export function Tickets({
  records,
  personal = false,
  internal = false,
  manager = false,
  assetOnly = false,
  add,
  open,
  feedback,
  search = '',
  userId,
}: {
  records: Row[]
  personal?: boolean
  internal?: boolean
  manager?: boolean
  assetOnly?: boolean
  add?: () => void
  open?: (r: Row) => void
  feedback?: (r: Row) => React.ReactNode
  search?: string
  userId?: number
}) {
  const [staff, setStaff] = useState<Agent[]>([])
  const [requests, set] = useState<Request[]>([]),
    [error, fail] = useState(''),
    [grid, toggle] = useState(false),
    [limit, more] = useState(6),
    [scope, queue] = useState(''),
    [sorting, sort] = useState('updated'),
    [loading, wait] = useState(personal || internal),
    [priority, rank] = useState(''),
    [stage, filter] = useState(''),
    [category, group] = useState(''),
    [agent, assign] = useState(''),
    [period, range] = useState(0),
    [metric, select] = useState<number>(),
    [form, show] = useState(false),
    [notice, tell] = useState('')
  async function reload(signal?: AbortSignal) {
    if (!personal && !internal) return
    try {
      const r = await api(
        internal ? 'mobile/manage/support' : 'mobile/history',
        undefined,
        undefined,
        signal,
      )
      if (!signal?.aborted) {
        if (internal) setStaff(r.staff)
        set(
          (internal ? r.reports : r).filter(
            (x: Request) =>
              kinds.includes(x.kind) && (!assetOnly || x.details?.asset),
          ),
        )
        fail('')
      }
    } catch (e) {
      if (!signal?.aborted) fail((e as Error).message)
    } finally {
      if (!signal?.aborted) wait(false)
    }
  }
  useEffect(() => {
    const c = new AbortController()
    void reload(c.signal)
    return () => c.abort()
  }, [personal, internal, assetOnly])
  const all: Case[] = [
    ...records.map((r) => ({
      id: 'TIC-' + r.id,
      title: r.title,
      stage: r.stage,
      person: r.person,
      at: r.created,
      priority: 'Unspecified',
      category: 'Service desk',
      record: r,
    })),
    ...requests.map((r) => ({
      id: r.id,
      title: r.details?.subject || r.summary,
      stage: r.details?.state || r.status,
      at: r.at,
      priority: r.details?.priority || 'Unspecified',
      category: r.details?.category || r.kind,
      person: r.details?.agent,
      request: r,
    })),
  ]
  const today = Date.now()
  const matches = all.filter(
    (r) =>
      (!scope ||
        (scope === 'unassigned'
          ? !r.person
          : scope === 'mine'
            ? r.request?.details?.technician === userId
            : r.stage === scope)) &&
      (!priority || priority === r.priority) &&
      (!stage || r.stage === stage) &&
      (!category || category === r.category) &&
      (!agent || agent === r.person) &&
      (!period || Date.parse(r.at) >= today - period * 86400000) &&
      [r.title, r.id, r.category, r.person, r.stage, r.request?.name]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const list = matches
    .filter((r) => metric === undefined || status(r.stage) === metric)
    .sort((a, b) =>
      sorting === 'updated'
        ? Date.parse(b.request?.details?.updated || b.at) -
          Date.parse(a.request?.details?.updated || a.at)
        : sorting === 'oldest'
          ? Date.parse(a.at) - Date.parse(b.at)
          : Date.parse(b.at) - Date.parse(a.at),
    )
  const unique = (key: 'stage' | 'priority' | 'category' | 'person') =>
    Array.from(
      new Set(all.map((x) => x[key]).filter((s): s is string => !!s)),
    ).sort()
  return (
    <div className="ticketBoard">
      <div className="ticketHead">
        <strong>Tickets · {list.length}</strong>
        <div>
          {[List, LayoutGrid].map((Icon, i) => (
            <button
              key={i}
              aria-label={i ? 'Grid view' : 'List view'}
              aria-pressed={grid === !!i}
              onClick={() => toggle(!!i)}
            >
              <Icon size={16} />
            </button>
          ))}
          {(add || (personal && !assetOnly)) && (
            <button
              className="ticketAdd"
              onClick={() => (add ? add() : show(!form))}
            >
              <PlusCircle size={16} />
              {form ? 'Cancel' : 'Add Ticket'}
            </button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert">
          {error} <button onClick={() => reload()}>Retry</button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {form && (
        <TicketForm
          kind="Create Support Ticket"
          onSaved={(id) => {
            show(false)
            tell('Submitted for review · ' + id)
            void reload()
          }}
        />
      )}
      <div className="ticketStats">
        {[Ticket, FolderOpen, CheckCheck, CircleAlert].map((Icon, i) => {
          const group = matches.filter(
            (r) => r.stage !== 'Rejected' && status(r.stage) === i,
          )
          const bars = Array(14).fill(0)
          for (const row of group) {
            const days = Math.floor((today - Date.parse(row.at)) / 86400000)
            if (days >= 0 && days < 14) bars[13 - days]++
          }
          const last = bars.slice(0, 7).reduce((a, b) => a + b, 0),
            recent = bars.slice(7).reduce((a, b) => a + b, 0)
          return (
            <button
              key={i}
              style={{ '--tone': colors[i] } as React.CSSProperties}
              aria-pressed={i === metric}
              onClick={() => select(metric === i ? undefined : i)}
            >
              <span>
                <i>
                  <Icon size={19} />
                </i>
                {metrics[i]}
                <b>{group.length}</b>
              </span>
              <span title="Created in the last 14 days, by current status">
                <small>
                  {last
                    ? (((recent - last) * 100) / last).toFixed(1) + '%'
                    : recent + ' this week'}
                </small>
                <span className="ticketBars">
                  {bars.map((v, j) => (
                    <i
                      key={j}
                      title={v + ' created · ' + (13 - j) + ' days ago'}
                      style={{
                        height: v ? (100 * v) / Math.max(...bars) + '%' : '2px',
                        opacity: v ? 1 : 0.2,
                      }}
                    />
                  ))}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      <div className="ticketFilters card">
        <strong>Ticket List</strong>
        {internal && (
          <select
            aria-label="Queue"
            value={scope}
            onChange={(e) => queue(e.target.value)}
          >
            <option value="">All accessible tickets</option>
            {manager ? (
              <>
                <option value="unassigned">Unassigned</option>
                <option value="Pending">Pending approval</option>
              </>
            ) : (
              <option value="mine">Assigned to me</option>
            )}
            <option>Waiting for user</option>
            <option>Resolved</option>
            <option>Reopened</option>
          </select>
        )}
        <select
          aria-label="Sort tickets"
          value={sorting}
          onChange={(e) => sort(e.target.value)}
        >
          <option value="updated">Last updated</option>
          <option value="created">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <select
          aria-label="Priority"
          value={priority}
          onChange={(e) => rank(e.target.value)}
        >
          <option value="">Priority</option>
          {unique('priority').map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label="Status"
          value={stage}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">Select status</option>
          {unique('stage').map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label="Created within"
          value={period}
          onChange={(e) => range(Number(e.target.value))}
        >
          <option value="0">All dates</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </select>
        {(scope ||
          metric !== undefined ||
          priority ||
          stage ||
          category ||
          agent ||
          period > 0) && (
          <button
            onClick={() => {
              rank('')
              filter('')
              group('')
              assign('')
              range(0)
              queue('')
              select(undefined)
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <div className="ticketBody">
        <div>
          <div className={grid ? 'ticketGrid' : 'ticketList'}>
            {loading && <p role="status">Loading tickets…</p>}
            {!loading && !list.length && !error && (
              <p className="card">No matching tickets.</p>
            )}
            {list.slice(0, limit).map((r) => (
              <article className="card" key={r.id}>
                <header>
                  {r.request?.kind === 'Create Support Ticket'
                    ? 'Employee support'
                    : r.request?.kind || r.category}
                  <small data-rank={r.priority}>{r.priority}</small>
                </header>
                <section>
                  <span title={r.id}>{r.id.slice(0, 12)}</span>{' '}
                  <small>{r.category}</small>
                  <h4>
                    {r.record && open ? (
                      <button onClick={() => open(r.record!)}>{r.title}</button>
                    ) : (
                      r.title
                    )}{' '}
                    <em style={{ color: colors[status(r.stage)] }}>
                      {r.stage}
                    </em>
                  </h4>
                  <footer>
                    {(r.person || r.request?.name) && (
                      <>
                        <UserRound size={15} />
                        {r.person
                          ? 'Assigned to ' + r.person
                          : 'From ' + r.request?.name}
                      </>
                    )}
                    <Clock3 size={14} />
                    {r.request?.details?.updated ? 'Updated ' : 'Created '}
                    {stamp(r.request?.details?.updated || r.at)}
                    {r.request && (
                      <>
                        <MessagesSquare size={14} />
                        {r.request.details?.messages?.length || 0}
                      </>
                    )}
                  </footer>
                  {manager && r.request?.status === 'Pending' && (
                    <div className="ticketDecisions">
                      {['Approved', 'Rejected'].map((result) => (
                        <button
                          key={result}
                          onClick={async () => {
                            try {
                              await api('mobile/manage/review', {
                                kind: 'reports',
                                id: r.id,
                                result,
                              })
                              await reload()
                            } catch (e) {
                              fail((e as Error).message)
                            }
                          }}
                        >
                          {result === 'Approved' ? 'Approve' : 'Reject'}
                        </button>
                      ))}
                    </div>
                  )}
                  {r.request &&
                    (!internal || r.request.employee !== userId) && (
                      <Conversation
                        item={r.request}
                        internal={internal}
                        staff={staff}
                        manager={manager}
                        refresh={() => reload()}
                      />
                    )}
                  {r.record && feedback?.(r.record)}
                </section>
              </article>
            ))}
          </div>
          {limit < list.length && (
            <button className="ticketAdd" onClick={() => more(limit + 6)}>
              Load more
            </button>
          )}
        </div>
        <div>
          {(['category', 'person'] as const).map((k) => (
            <div className="card ticketFacet" key={k}>
              <strong>
                {k === 'category' ? 'Ticket Categories' : 'Support Agents'}
              </strong>
              {!unique(k).length && (
                <p>No {k === 'category' ? 'categories' : 'assignments'} yet.</p>
              )}
              {unique(k).map((x) => {
                const active = (k === 'category' ? category : agent) === x
                return (
                  <button
                    key={x}
                    aria-pressed={active}
                    onClick={() =>
                      (k === 'category' ? group : assign)(active ? '' : x)
                    }
                  >
                    {x}
                    <b>{all.filter((r) => r[k] === x).length}</b>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
