import { Schedule } from './WorkspaceTools'
import { useState } from 'react'
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Users,
  TrendingUp,
  FolderKanban,
  AlertCircle,
  Layers,
} from 'lucide-react'
import type { Workspace } from './main'

type Item = Workspace['records'][number]
const profiles: Record<string, [string, string, string[]]> = {
  MD: [
    'Executive dashboard',
    'Leads',
    ['pipeline', 'won', 'projects', 'people'],
  ],
  CEO: [
    'Operations dashboard',
    'Projects',
    ['projects', 'tasks', 'overdue', 'tickets'],
  ],
  Management: [
    'Management dashboard',
    'Projects',
    ['people', 'projects', 'pipeline', 'due'],
  ],
  Manager: [
    'Department dashboard',
    '',
    ['people', 'tasks', 'completed', 'overdue'],
  ],
  'Team Leader': [
    'Team dashboard',
    'Tasks',
    ['people', 'tasks', 'working', 'completed'],
  ],
  Coordinator: [
    'Coordination dashboard',
    '',
    ['due', 'overdue', 'purchases', 'tickets'],
  ],
  'Team Member': [
    'My dashboard',
    'Tasks',
    ['tasks', 'working', 'completed', 'due'],
  ],
}
export function consoleProfile(user: Workspace['user'], coordination: boolean) {
  const key = coordination ? 'Coordinator' : user.role
  const [title, focus, metrics] = profiles[key] || [
    'Workspace dashboard',
    '',
    ['tasks', 'due', 'overdue', 'completed'],
  ]
  return {
    title:
      !coordination && user.jobTitle
        ? user.jobTitle + ' dashboard'
        : key === 'Manager'
          ? user.department + ' · ' + title
          : title,
    focus,
    metrics,
    key,
  }
}
const palette = [
  '#2eac63',
  '#4285ee',
  '#f49a08',
  '#820884',
  '#e41f07',
  '#6555ce',
]
const closed = new Set([
  'Done',
  'Won',
  'Lost',
  'Completed',
  'Resolved',
  'Collected',
  'Withdrawn',
  'Fulfilled',
  'Inactive',
  'Paid',
  'Closed',
  'Rejected',
  'Returned',
  'Cancelled',
  'Expired',
  'Renewed',
  'Retired',
  'Declined',
  'Discontinued',
  'Reimbursed',
  'Hired',
])
export function Analytics({
  data,
  rows,
  go,
  coordination,
  open,
  pref,
  format,
}: {
  data: Workspace
  rows: Item[]
  go: (p: string) => void
  coordination: boolean
  open: (row: Item) => void
  pref: string
  format: (a: number) => string
}) {
  const { key, focus, metrics } = consoleProfile(data.user, coordination)
  const kinds = Object.keys(data.stages)
  const storage = 'chart:' + pref + ':' + key
  const [choice, choose] = useState(localStorage.getItem(storage) || focus)
  const [range, period] = useState(0)
  const widgetKey = 'widgets:' + pref + ':' + key
  const [widgets, setWidgets] = useState(() =>
    localStorage.getItem(widgetKey)?.split(',').filter(Boolean),
  )
  const kind = kinds.includes(choice)
    ? choice
    : kinds.find((k) => !['Tasks', 'Leave requests'].includes(k)) || kinds[0]
  const now = new Date()
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
  const records = rows.filter(
    (r) => !range || Date.parse(r.created) >= now.getTime() - range * 86400000,
  )
  const count = (k: string, stage?: string) =>
    records.filter((r) => r.kind === k && (!stage || r.stage === stage)).length
  const active = records.filter((r) => !closed.has(r.stage))
  const due = active.filter((r) => r.due)
  const pipeline = active.filter((r) => r.kind === 'Leads')
  const values =
    data.permissions.Leads?.includes('Value') &&
    pipeline.every((r) => r.actions.includes('Value'))
  const cards: Record<
    string,
    [string, string | number, typeof Users, string?]
  > = {
    pipeline: [
      values ? 'Open pipeline' : 'Open leads',
      values
        ? format(pipeline.reduce((s, r) => s + r.amount, 0))
        : pipeline.length,
      TrendingUp,
      'Leads',
    ],
    won: ['Won deals', count('Leads', 'Won'), CheckCircle2, 'Leads'],
    people: ['Visible staff', data.staff.length, Users, 'Employees'],
    tasks: [
      'Open tasks',
      active.filter((r) => r.kind === 'Tasks').length,
      ClipboardList,
      'Tasks',
    ],
    completed: [
      'Completed tasks',
      count('Tasks', 'Done'),
      CheckCircle2,
      'Tasks',
    ],
    working: ['In progress', count('Tasks', 'In progress'), Layers, 'Tasks'],
    projects: [
      'Active projects',
      count('Projects') - count('Projects', 'Completed'),
      FolderKanban,
      'Projects',
    ],
    tickets: [
      'Open tickets',
      count('Tickets') - count('Tickets', 'Resolved'),
      AlertCircle,
      'Tickets',
    ],
    purchases: [
      'Purchase requests',
      count('Purchase requests'),
      ClipboardList,
      'Purchase requests',
    ],
    overdue: ['Overdue', due.filter((r) => r.due < today).length, AlertCircle],
    due: ['Follow-ups', due.length, CalendarClock],
  }
  const available = Object.keys(cards).filter((m) => {
    const k = cards[m][3]
    return (
      !k ||
      kinds.includes(k) ||
      (k === 'Employees' && !['Team Member', 'Coordinator'].includes(key))
    )
  })
  const defaults = [
    ...new Set([...metrics, 'due', 'overdue', 'tasks', 'completed']),
  ]
    .filter((m) => available.includes(m))
    .slice(0, 4)
  const custom = widgets?.filter((m) => available.includes(m))
  const selected = custom?.length ? custom : defaults
  function saveWidgets(next?: string[]) {
    setWidgets(next)
    if (next?.length) localStorage.setItem(widgetKey, next.join(','))
    else localStorage.removeItem(widgetKey)
  }
  const stages = (data.stages[kind] || []).map(
    (s) => [s, count(kind, s)] as const,
  )
  const max = Math.max(1, ...stages.map((s) => s[1]))
  const breakdown =
    key === 'Team Leader' || key === 'Manager'
      ? Array.from(
          new Set(active.map((r) => r.owner)),
          (id) =>
            [
              active.find((r) => r.owner === id)!.person + ' #' + id,
              active.filter((r) => r.owner === id).length,
            ] as const,
        )
      : kinds.map(
          (k) => [k, active.filter((r) => r.kind === k).length] as const,
        )
  const groups = breakdown.filter((x) => x[1]).sort((a, b) => b[1] - a[1])
  const parts =
    groups.length > 5
      ? [
          ...groups.slice(0, 4),
          ['Others', groups.slice(4).reduce((t, x) => t + x[1], 0)] as const,
        ]
      : groups
  let start = 0
  const slices = parts
    .map(([, n], i) => {
      const from = start
      start += (100 * n) / active.length
      return palette[i] + ' ' + from + '% ' + start + '%'
    })
    .join(',')
  if (!kind)
    return (
      <section className="card empty">
        No registers available for this account.
      </section>
    )
  const chart = (
    <section className="card">
      <div className="chartHead">
        <h3>{kind === 'Leads' ? 'Sales pipeline' : kind + ' by stage'}</h3>
        <div className="periods">
          {[7, 30, 0].map((n) => (
            <button
              key={n}
              aria-pressed={range === n}
              onClick={() => period(n)}
            >
              {n ? n + ' days' : 'All time'}
            </button>
          ))}
        </div>
      </div>
      <div className="chartHead">
        <strong>
          {count(kind)} <small>records created</small>
        </strong>
        <select
          aria-label="Chart register"
          value={kind}
          onChange={(e) => {
            choose(e.target.value)
            localStorage.setItem(storage, e.target.value)
          }}
        >
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <div className="columns">
        {stages.map(([s, n]) => (
          <div key={s} title={s + ' · ' + n}>
            <i style={{ '--share': n / max } as React.CSSProperties}>
              <b>{n}</b>
            </i>
            <span>{s}</span>
          </div>
        ))}
      </div>
    </section>
  )
  const mix = (
    <section className="card composition">
      <div className="chartHead">
        <h3>
          {['Manager', 'Team Leader'].includes(key)
            ? 'Workload by owner'
            : 'Active records'}
        </h3>
        <details className="widgetPicker">
          <summary aria-label="Customize KPIs" title="Customize KPIs">
            <Layers size={16} />
          </summary>
          <div className="card">
            <strong>Dashboard KPIs</strong>
            <small>Select up to four for this view.</small>
            {available.map((m) => (
              <label key={m}>
                <input
                  type="checkbox"
                  checked={selected.includes(m)}
                  disabled={
                    selected.includes(m)
                      ? selected.length === 1
                      : selected.length >= 4
                  }
                  onChange={(e) =>
                    saveWidgets(
                      e.target.checked
                        ? [...selected, m]
                        : selected.filter((x) => x !== m),
                    )
                  }
                />{' '}
                {cards[m][0]}
              </label>
            ))}
            <button onClick={() => saveWidgets()}>Restore defaults</button>
          </div>
        </details>
      </div>
      <div
        className="ring"
        style={{
          background: slices
            ? 'conic-gradient(' + slices + ')'
            : 'var(--border)',
        }}
      >
        <strong>{active.length}</strong>
      </div>
      {parts.length ? (
        parts.map(([s, n], i) => (
          <div className="legend" key={i}>
            <i style={{ background: palette[i] }} />
            {s}
            <b>{n}</b>
          </div>
        ))
      ) : (
        <p>No active records in this period.</p>
      )}
    </section>
  )
  const kpis = (
    <div className="stats">
      {selected.map((m) => {
        const [label, n, Icon, k] = cards[m]
        const target = k === 'Employees' && !data.roles ? undefined : k
        const body = (
          <>
            <span>
              <Icon size={18} />
              {label}
            </span>
            <strong>{n}</strong>
            <small>
              {m === 'people'
                ? 'Workspace access'
                : range
                  ? 'Created in last ' + range + ' days'
                  : 'All time'}
            </small>
          </>
        )
        return target ? (
          <button key={m} className="card" onClick={() => go(target)}>
            {body}
          </button>
        ) : (
          <div className="card" key={m}>
            {body}
          </div>
        )
      })}
    </div>
  )
  if (key === 'CEO' || key === 'Management') {
    const branches = Array.from(
      new Set(active.map((r) => r.branch)),
      (branch) => ({
        branch,
        n: active.filter((r) => r.branch === branch).length,
      }),
    ).sort((a, b) => b.n - a.n)
    return (
      <>
        <div className="analytics executive">
          <section className="card">{kpis}</section>
          {mix}
        </div>
        <div className="analytics">
          {chart}
          <section className="card">
            <h3>Active records by branch</h3>
            {branches.map(({ branch, n }) => (
              <div className="branchVolume" key={branch}>
                <div className="row">
                  <span>{branch}</span>
                  <strong>{n}</strong>
                </div>
                <progress value={n} max={active.length} />
              </div>
            ))}
            {!branches.length && <p>No active records</p>}
          </section>
        </div>
      </>
    )
  }
  if (key === 'Manager' || key === 'Team Leader') {
    const queue = active
      .filter(
        (r) =>
          key !== 'Team Leader' ||
          !kinds.includes('Tasks') ||
          r.kind === 'Tasks',
      )
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
      .slice(0, 6)
    return (
      <>
        <div className="analytics teams">
          <section className="card">
            <h3>
              {key === 'Manager' ? 'Department work' : 'Team work'} · next due
            </h3>
            {queue.length ? (
              <div className="scroll">
                <table className="directory">
                  <thead>
                    <tr>
                      <th>Record</th>
                      <th>Owner</th>
                      <th>Stage</th>
                      <th>Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <button onClick={() => open(r)}>{r.title}</button>
                          <small>{r.kind}</small>
                        </td>
                        <td>{r.person}</td>
                        <td>
                          <b className="status" data-stage={r.stage}>
                            {r.stage}
                          </b>
                        </td>
                        <td>{r.due || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">No active work in this period.</div>
            )}
          </section>
          {mix}
        </div>
        {kpis}
        <div className="teamStages">{chart}</div>
      </>
    )
  }
  if (key === 'Team Member' || coordination) {
    const scheduled = coordination
      ? active
      : active.filter((r) => r.owner === data.user.id)
    return (
      <>
        {kpis}
        <section className="card agenda">
          <h3>{coordination ? 'Coordination calendar' : 'My schedule'}</h3>
          {scheduled.length ? (
            <Schedule rows={scheduled} open={open} />
          ) : (
            <div className="empty">No active assignments in this period.</div>
          )}
        </section>
        <div className="analytics">
          {chart}
          {mix}
        </div>
      </>
    )
  }
  return (
    <>
      <div className="analytics">
        {chart}
        {mix}
      </div>
      {kpis}
    </>
  )
}
