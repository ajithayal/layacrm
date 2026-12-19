import { useEffect, useState, useRef } from 'react'
import {
  PhoneCall,
  ClipboardList,
  Clock,
  CheckCircle2,
  Plus,
  CalendarDays,
} from 'lucide-react'
import { api, type Workspace } from './main'
import './team.css'
type Task = Workspace['records'][number]
type Call = {
  owner: number
  contact: string
  direction: string
  outcome: string
  minutes: number
  follow_up?: string
  notes: string
  task?: number
  logged: string
}
type Activity = {
  members: { id: number; name: string; assign: boolean; calls: boolean }[]
  calls: Call[]
  canLog: boolean
}
const day = (date: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(date)
export function TeamActivity({
  data,
  refresh,
  search,
  assign,
  open,
}: {
  data: Workspace
  refresh: () => Promise<void>
  search: string
  assign: (id: number) => void
  open: (task: Task) => void
}) {
  const leader = data.user.role === 'Team Leader'
  const [activity, show] = useState<Activity>()
  const [error, fail] = useState(''),
    [message, tell] = useState(''),
    [busy, lock] = useState(false)
  const [member, select] = useState(0),
    [stage, filter] = useState('All'),
    [period, range] = useState('7'),
    [callView, setCallView] = useState('Period'),
    [callback, requireDate] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [revision, reload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    api('team-activity', undefined, 'GET', controller.signal)
      .then(show)
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message)
      })
    return () => controller.abort()
  }, [data, revision])
  const today = day(new Date()),
    since =
      period === 'all'
        ? ''
        : day(new Date(Date.now() - (Number(period) - 1) * 86400000))
  const people = activity?.members || []
  const visible = (id: number) =>
    people.some((p) => p.id === id) && (!member || id === member)
  const match = (s: string) =>
    s.toLowerCase().includes(search.trim().toLowerCase())
  const all = data.records.filter((t) => t.kind === 'Tasks')
  const tasks = all.filter(
    (t) => visible(t.owner) && match(t.title + ' ' + t.person),
  )
  const overdue = (t: Task) => !!t.due && t.due < today && t.stage !== 'Done'
  const calls = (activity?.calls || []).filter(
    (c) =>
      visible(c.owner) &&
      match(
        [
          c.contact,
          c.outcome,
          c.notes,
          people.find((m) => m.id === c.owner)?.name,
        ].join(' '),
      ),
  )
  const recent = calls.filter(
    (c) => period === 'all' || day(new Date(c.logged)) >= since,
  )
  const due = calls.filter((c) => c.follow_up && c.follow_up <= today)
  const shownCalls =
    callView === 'Period'
      ? recent
      : callView === 'Reached'
        ? due
        : calls
            .filter((c) => c.follow_up && c.follow_up > today)
            .sort((a, b) => a.follow_up!.localeCompare(b.follow_up!))
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    lock(true)
    fail('')
    try {
      await api('team-activity/calls', {
        ...fields,
        task: fields.task ? Number(fields.task) : null,
        minutes: Number(fields.minutes),
        follow_up: fields.follow_up || null,
      })
      dialog.current?.close()
      form.reset()
      requireDate(false)
      reload((x) => x + 1)
      setCallView('Period')
      select(0)
      tell('Call logged.')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  const names = (id: number) => people.find((p) => p.id === id)?.name
  const assignee = people.find((p) => p.id === (member || data.user.id))
  const filtered = tasks.filter(
    (t) =>
      stage === 'All' || (stage === 'Overdue' ? overdue(t) : t.stage === stage),
  )
  const metrics = [
    {
      name: 'Unfinished tasks',
      value: tasks.filter((t) => t.stage !== 'Done').length,
      icon: ClipboardList,
      color: '#4263eb',
    },
    {
      name: 'Overdue',
      value: tasks.filter(overdue).length,
      icon: Clock,
      color: '#dc4332',
    },
    {
      name: 'Completed',
      value: tasks.filter((t) => t.stage === 'Done').length,
      icon: CheckCircle2,
      color: '#008471',
    },
    {
      name: 'Calls logged',
      value: recent.length,
      icon: PhoneCall,
      color: '#805ad5',
    },
    {
      name: 'Follow-up dates reached',
      value: due.length,
      icon: CalendarDays,
      color: '#bb6800',
    },
  ]
  return (
    <div className="teamActivity">
      <div className="teamBar">
        <div>
          <strong>{data.user.team}</strong>
          <small>
            {data.user.branch} · {data.user.department}
          </small>
        </div>
        {leader && (
          <select
            aria-label="Team member"
            value={member}
            onChange={(e) => select(Number(e.target.value))}
          >
            <option value={0}>All members</option>
            {people.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
        <button
          onClick={() => {
            fail('')
            refresh().catch((e) => fail(e.message))
          }}
        >
          Refresh
        </button>
        {activity?.canLog && (
          <button
            onClick={() => {
              fail('')
              tell('')
              dialog.current?.showModal()
            }}
          >
            <PhoneCall size={16} />
            Log call
          </button>
        )}
        {assignee?.assign && (
          <button className="primary" onClick={() => assign(assignee.id)}>
            <Plus size={16} />
            {leader ? 'Assign task' : 'New task'}
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {!activity && !error && <p>Loading activity…</p>}
      {activity && (
        <>
          <div className="teamMetrics">
            {metrics.map((m) => (
              <div
                className="card"
                key={m.name}
                style={{ borderInlineStart: '4px solid ' + m.color }}
              >
                <m.icon color={m.color} size={18} />
                <strong>{m.value}</strong>
                <small>{m.name}</small>
              </div>
            ))}
          </div>
          <section className="card">
            <div className="teamBar">
              <h2>{leader ? 'Team workload' : 'My workload'}</h2>
              <label>
                Call period{' '}
                <select
                  value={period}
                  onChange={(e) => {
                    range(e.target.value)
                    setCallView('Period')
                  }}
                >
                  <option value="1">Today</option>
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                  <option value="all">All time</option>
                </select>
              </label>
            </div>
            <div className="teamScroll">
              <table>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Open</th>
                    <th>In progress</th>
                    <th>Done</th>
                    <th>Overdue</th>
                    <th>Calls</th>
                    <th>Connected</th>
                    <th>Minutes</th>
                    {leader && <th>Assign</th>}
                  </tr>
                </thead>
                <tbody>
                  {people
                    .filter((p) => visible(p.id))
                    .map((p) => {
                      const work = tasks.filter((t) => t.owner === p.id),
                        logs = recent.filter((c) => c.owner === p.id)
                      return (
                        <tr key={p.id}>
                          <td>{p.name}</td>
                          {['Open', 'In progress', 'Done'].map((s) => (
                            <td key={s}>
                              {work.filter((t) => t.stage === s).length}
                            </td>
                          ))}
                          <td>{work.filter(overdue).length}</td>
                          <td>{p.calls ? logs.length : '—'}</td>
                          <td>
                            {p.calls
                              ? logs.filter((c) => c.outcome === 'Connected')
                                  .length
                              : '—'}
                          </td>
                          <td>
                            {p.calls
                              ? logs.reduce((sum, c) => sum + c.minutes, 0)
                              : '—'}
                          </td>
                          {leader && (
                            <td>
                              {p.assign && (
                                <button
                                  aria-label={'Assign task to ' + p.name}
                                  onClick={() => assign(p.id)}
                                >
                                  Assign
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card">
            <div className="teamBar">
              <h2>Tasks</h2>
              <select
                aria-label="Task status"
                value={stage}
                onChange={(e) => filter(e.target.value)}
              >
                {['All', 'Open', 'In progress', 'Overdue', 'Done'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            {filtered.length ? (
              filtered.map((t) => (
                <div key={t.id} className="teamLine">
                  <button className="plain" onClick={() => open(t)}>
                    {t.title}
                  </button>
                  <span>{t.person}</span>
                  <span className={overdue(t) ? 'late' : ''}>
                    {t.due || 'No due date'}
                  </span>
                  <b>{t.stage}</b>
                </div>
              ))
            ) : (
              <p>No matching tasks.</p>
            )}
          </section>
          <section className="card">
            <div className="teamBar">
              <h2>Call history</h2>
              <select
                aria-label="Follow-up filter"
                value={callView}
                onChange={(e) => setCallView(e.target.value)}
              >
                <option value="Period">Selected call period</option>
                <option value="Reached">
                  Follow-up date reached ({due.length})
                </option>
                <option value="Upcoming">Upcoming follow-ups</option>
              </select>
            </div>
            <small>
              Manually logged calls ·{' '}
              {callView !== 'Period'
                ? 'All call dates'
                : period === 'all'
                  ? 'All time'
                  : since + ' to ' + today}{' '}
              · IST
            </small>
            {shownCalls.length ? (
              shownCalls.map((c, i) => (
                <div className="teamLine" key={i}>
                  <div>
                    <strong>{c.contact}</strong>
                    <small>
                      {names(c.owner)} ·{' '}
                      {new Date(c.logged).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                      })}
                    </small>
                  </div>
                  <span>
                    {c.direction} · {c.minutes} min
                  </span>
                  <b>{c.outcome}</b>
                  <span>{c.follow_up ? 'Follow up ' + c.follow_up : ''}</span>
                  {c.task && (
                    <small>
                      {all.find((t) => t.id === c.task)?.title ||
                        'Linked task unavailable'}
                    </small>
                  )}
                  {c.notes && <p>{c.notes}</p>}
                </div>
              ))
            ) : (
              <p>No matching calls.</p>
            )}
          </section>
        </>
      )}
      <dialog ref={dialog} onClose={() => fail('')}>
        <form onSubmit={save}>
          <h2>Log a call</h2>
          <small>Logged as {data.user.name}</small>
          <label>
            Contact or company
            <input name="contact" required maxLength={120} />
          </label>
          <label>
            Related task
            <select name="task">
              <option value="">None</option>
              {all
                .filter((t) => t.owner === data.user.id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
            </select>
          </label>
          <div className="pair">
            <label>
              Direction
              <select name="direction">
                <option>Outbound</option>
                <option>Inbound</option>
              </select>
            </label>
            <label>
              Minutes
              <input name="minutes" type="number" min={0} max={1440} required />
            </label>
          </div>
          <label>
            Outcome
            <select
              name="outcome"
              onChange={(e) =>
                requireDate(e.target.value === 'Callback requested')
              }
            >
              {['Connected', 'No answer', 'Busy', 'Callback requested'].map(
                (s) => (
                  <option key={s}>{s}</option>
                ),
              )}
            </select>
          </label>
          <label>
            Follow-up date
            <input
              name="follow_up"
              type="date"
              min={today}
              required={callback}
            />
          </label>
          <label>
            Notes
            <textarea name="notes" maxLength={1000} />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="teamBar">
            <button
              type="button"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button className="primary" disabled={busy}>
              Save call
            </button>
          </div>
        </form>
      </dialog>
    </div>
  )
}
