import { useState, useRef, type ReactNode } from 'react'
import {
  Tickets,
  Inbox,
  CheckCheck,
  Clock,
  AlarmClock,
  Headphones,
  CalendarDays,
  RefreshCw,
  Plus,
  UserPlus,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'
import './serviceDashboard.css'

export type DeskOptions = {
  assets: number[]
  search: string
  create?: () => void
  assign?: () => void
  edit: boolean
}
export type Repair = {
  id: string
  name: string
  tag: string
  summary: string
  at: string
  details: {
    asset: number | string
    version: number
    state?: string
    technician?: number
    agent?: string
    priority?: string
    messages?: { at: string; action: string; message: string; actor: string }[]
  }
}
const status = (r: Repair) => r.details.state || 'New'
const open = (r: Repair) =>
  !['Resolved', 'Closed', 'Rejected'].includes(status(r))
const resolved = (r: Repair) =>
  r.details.messages?.filter((m) => m.action === 'Resolve').at(-1)?.at
const dateKey = (d: Date) =>
  [d.getFullYear(), d.getMonth(), d.getDate()].join('-')

function Trends({ rows }: { rows: Repair[] }) {
  const [period, setPeriod] = useState('Monthly')
  const monthly = period === 'Yearly',
    count = monthly ? 12 : period === 'Weekly' ? 7 : 30
  const today = new Date()
  const key = (d: Date) =>
    monthly ? [d.getFullYear(), d.getMonth()].join('-') : dateKey(d)
  const bins = Array.from({ length: count }, (_, i) => {
    const d = new Date(
      today.getFullYear(),
      today.getMonth() + (monthly ? i - count + 1 : 0),
      monthly ? 1 : today.getDate() + i - count + 1,
    )
    return { date: d, created: 0, resolved: 0 }
  })
  const lookup = new Map(bins.map((b) => [key(b.date), b]))
  for (const r of rows) {
    const b = lookup.get(key(new Date(r.at)))
    if (b) b.created++
    for (const m of r.details.messages || []) {
      const end = lookup.get(key(new Date(m.at)))
      if (m.action === 'Resolve' && end) end.resolved++
    }
  }
  const peak = Math.max(4, ...bins.flatMap((b) => [b.created, b.resolved]))
  const cap = Math.ceil(peak / 4) * 4
  const [hover, setHover] = useState<number | null>(null)
  const x = (i: number) => (i * 100) / (count - 1)
  const y = (v: number) => 100 - (100 * v) / cap
  const label = (date: Date) =>
    date.toLocaleDateString(
      'en-GB',
      monthly
        ? { month: 'short', year: '2-digit' }
        : { day: 'numeric', month: 'short' },
    )
  const current = hover === null ? null : bins[hover]
  return (
    <section className="card sdTrends">
      <div className="sdBar">
        <h3>Ticket Trends</h3>
        <label>
          <CalendarDays size={15} />
          <select
            aria-label="Trend period"
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value)
              setHover(null)
            }}
          >
            <option>Weekly</option>
            <option>Monthly</option>
            <option>Yearly</option>
          </select>
        </label>
      </div>
      <div className="sdLegend">
        <span>Created</span>
        <span>Resolutions</span>
        <small>
          {current
            ? label(current.date) +
              ' · ' +
              current.created +
              ' created · ' +
              current.resolved +
              ' resolutions'
            : 'Last ' + count + (monthly ? ' months' : ' days')}
        </small>
      </div>
      <div className="sdPlot">
        {[0, 1, 2, 3, 4].map((i) => (
          <div className="sdGrid" key={i} style={{ bottom: i * 25 + '%' }}>
            <small>{(cap * i) / 4}</small>
          </div>
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {(['created', 'resolved'] as const).map((k) => {
            const points = bins.map((b, i) => x(i) + ',' + y(b[k])).join(' ')
            const color = k === 'created' ? '#107389' : '#fa712f'
            return (
              <g key={k}>
                <polygon
                  points={'0,100 ' + points + ' 100,100'}
                  fill={color}
                  opacity=".08"
                />
                <polyline
                  points={points}
                  stroke={color}
                  fill="none"
                  strokeWidth="2.4"
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              </g>
            )
          })}
        </svg>
        {bins.map((b, i) => (
          <div
            key={i}
            className="sdPoint"
            style={{ left: x(i) + '%', width: 100 / count + '%' }}
            tabIndex={0}
            aria-label={
              label(b.date) +
              ', ' +
              b.created +
              ' created, ' +
              b.resolved +
              ' resolutions'
            }
            role="img"
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            {b.created > 0 && <i style={{ top: y(b.created) + '%' }} />}
            {b.resolved > 0 && (
              <i style={{ top: y(b.resolved) + '%', background: '#fa712f' }} />
            )}
          </div>
        ))}
        {!bins.some((b) => b.created || b.resolved) && (
          <span className="sdEmpty">No ticket activity in this period</span>
        )}
      </div>
      <div className="sdAxis">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <small key={f}>{label(bins[Math.round(f * (count - 1))].date)}</small>
        ))}
      </div>
    </section>
  )
}

export function ServiceDashboard({
  options,
  tickets,
  busy,
  reload,
  render,
}: {
  options: DeskOptions
  tickets: Repair[]
  busy: boolean
  reload: () => void
  render: (r: Repair) => ReactNode
}) {
  const [collapsed, collapse] = useState(false),
    [filter, choose] = useState('')
  const list = useRef<HTMLElement>(null)
  const allowed = new Set(options.assets)
  const rows = tickets.filter(
    (r) =>
      allowed.has(Number(r.details.asset)) &&
      [r.name, r.tag, r.summary, r.details.agent, r.id, status(r)]
        .join(' ')
        .toLowerCase()
        .includes(options.search.trim().toLowerCase()),
  )
  const closed = rows.filter(
    (r) => ['Resolved', 'Closed'].includes(status(r)) && resolved(r),
  )
  const durations = closed
    .map((r) => Date.parse(resolved(r)!) - Date.parse(r.at))
    .filter((t) => t >= 0)
  const active = rows.filter(open)
  const today = dateKey(new Date())
  const resolvedToday = closed.filter(
    (r) => dateKey(new Date(resolved(r)!)) === today,
  )
  const agents = new Set(
    active.map((r) => r.details.technician).filter(Boolean),
  )
  const cards = [
    [
      'Total Tickets',
      rows.length,
      'Internal repairs',
      Tickets,
      '#fa641b',
      '#fff1e9',
    ],
    [
      'Open Tickets',
      active.length,
      active.filter((r) => status(r) === 'In progress').length + ' in progress',
      Inbox,
      '#094f60',
      '#eaf2f4',
    ],
    [
      'Resolved Today',
      resolvedToday.length,
      'Latest resolution',
      CheckCheck,
      '#00bd61',
      '#d1f6e1',
    ],
    [
      'Avg Time',
      durations.length
        ? (
            durations.reduce((a, b) => a + b, 0) /
            durations.length /
            3600000
          ).toFixed(1) + 'h'
        : '—',
      'To resolution',
      Clock,
      '#2385ff',
      '#d9eaff',
    ],
    ['Overdue', '—', 'No SLA set', AlarmClock, '#e91823', '#f9d3d5'],
    [
      'Active Agents',
      agents.size,
      'With open tickets',
      Headphones,
      '#ff318a',
      '#ffedf5',
    ],
  ] as const
  const select = (value: string) => {
    choose(value)
    list.current?.scrollIntoView({ block: 'start' })
  }
  const shown = rows.filter((r) => !filter || status(r) === filter)
  return (
    <div className="sdHome">
      <div className="sdBar">
        <small>Service Desk / Internal repairs</small>
        <div className="sdActions">
          {options.assign && (
            <button onClick={options.assign}>
              <UserPlus size={15} /> Assign Agent
            </button>
          )}
          {options.edit && rows.some((r) => status(r) === 'Resolved') && (
            <button className="sdClose" onClick={() => select('Resolved')}>
              Close Ticket
            </button>
          )}
          {options.create && (
            <button className="sdNew" onClick={options.create}>
              <Plus size={15} />
              Create Ticket
            </button>
          )}
          <button onClick={reload} disabled={busy} aria-label="Refresh repairs">
            <RefreshCw size={16} />
          </button>
          <button
            aria-expanded={!collapsed}
            aria-label="Toggle dashboard"
            onClick={() => collapse(!collapsed)}
          >
            {collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>
        </div>
      </div>
      {!collapsed && (
        <>
          <div className="sdCards">
            {cards.map(([name, value, note, Icon, color, bg]) => (
              <article
                key={name}
                style={{ background: bg, borderColor: color }}
              >
                <span style={{ background: color }}>
                  <Icon size={23} />
                </span>
                <div>{name}</div>
                <strong>{value}</strong>
                <small>{note}</small>
              </article>
            ))}
          </div>
          <Trends rows={rows} />
        </>
      )}
      <section
        className="card flow"
        ref={list}
        style={{ scrollMarginTop: 110 }}
      >
        <div className="sdBar">
          <h3>Internal repairs · {shown.length}</h3>
          <select
            aria-label="Repair status"
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All statuses</option>
            {[
              'New',
              'Assigned',
              'In progress',
              'Waiting for user',
              'Resolved',
              'Closed',
              'Reopened',
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
        {shown.length ? (
          shown.map(render)
        ) : (
          <p>
            {filter || options.search
              ? 'No matching repairs.'
              : 'No internal repairs.'}
          </p>
        )}
      </section>
    </div>
  )
}
