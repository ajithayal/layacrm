import { useEffect, useState } from 'react'
import { CalendarDays, ClipboardList, Laptop, UserRound } from 'lucide-react'
import { api, type Workspace } from './main'

type Shift = {
  day: string
  started: string
  finished?: string
  status: string
  location: string
  worked_minutes?: number | null
  break_minutes?: number | null
  overtime_minutes?: number | null
}
const timeInIndia = (value?: string) =>
  value
    ? new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(value))
    : '—'

export function AttendanceCalendar({
  month,
  revision,
}: {
  month: string
  revision?: string
}) {
  const [selection, setSelection] = useState(month)
  const [result, setResult] = useState<{ month: string; rows: Shift[] }>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!selection) return
    const cancel = new AbortController()
    setError('')
    api(
      'mobile/calendar?month=' + encodeURIComponent(selection),
      undefined,
      'GET',
      cancel.signal,
    )
      .then((rows: Shift[]) => setResult({ month: selection, rows }))
      .catch((cause: Error) => {
        if (!cancel.signal.aborted) setError(cause.message)
      })
    return () => cancel.abort()
  }, [selection, revision])
  const rows = result?.month === selection ? result.rows : undefined
  const worked = (rows || []).reduce(
    (sum, row) => sum + (row.worked_minutes || 0),
    0,
  )
  const present = new Set(
    (rows || [])
      .filter((row) => row.status === 'Present')
      .map((row) => row.day),
  )
  return (
    <section className="card employeeCalendar" id="ess-calendar">
      <div className="row">
        <h3>
          <CalendarDays size={17} /> Attendance calendar
        </h3>
        <label>
          Attendance month
          <input
            type="month"
            value={selection}
            onChange={(event) => setSelection(event.target.value)}
          />
        </label>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !rows ? (
        <p>{selection ? 'Loading attendance…' : 'Choose a month.'}</p>
      ) : (
        <>
          <div className="mMetrics">
            <div>
              <strong>{present.size}</strong> Days present
            </div>
            <div>
              <strong>
                {Math.floor(worked / 60)}h {worked % 60}m
              </strong>{' '}
              Verified work
            </div>
            <div>
              <strong>
                {rows.filter((row) => row.status === 'Pending review').length}
              </strong>{' '}
              Shifts awaiting review
            </div>
          </div>
          {rows.length ? (
            <div className="employeeShifts">
              {rows.map((row) => (
                <details key={row.started}>
                  <summary>
                    <strong>{row.day}</strong> · {row.status} · {row.location}
                  </summary>
                  <p>
                    Check-in {timeInIndia(row.started)} · Check-out{' '}
                    {timeInIndia(row.finished)}
                  </p>
                  {row.worked_minutes != null && (
                    <p>
                      Work {row.worked_minutes} min · Break {row.break_minutes}{' '}
                      min · Overtime {row.overtime_minutes} min
                    </p>
                  )}
                </details>
              ))}
            </div>
          ) : (
            <p>No shifts recorded this month.</p>
          )}
        </>
      )}
    </section>
  )
}

type Device = {
  id: number
  title: string
  tag?: string
  category?: string
  model?: string
}

export function EmployeeWork({
  data,
  configured,
  go,
  manager,
}: {
  data: Workspace
  configured: boolean
  go: (page: string) => void
  manager?: string
}) {
  const [assets, setAssets] = useState<Device[]>()
  const [error, fail] = useState('')
  useEffect(() => {
    if (!configured) return
    const cancel = new AbortController()
    api('mobile/assets', undefined, 'GET', cancel.signal)
      .then(setAssets)
      .catch((cause: Error) => {
        if (!cancel.signal.aborted) fail(cause.message)
      })
    return () => cancel.abort()
  }, [configured])
  return (
    <>
      <section className="card" id="ess-tasks">
        <h3>
          <ClipboardList size={17} /> My work
        </h3>
        {['Tasks', 'Projects', 'Tickets', 'Service visits']
          .filter((kind) => data.stages[kind])
          .map((kind) => {
            const rows = data.records.filter(
              (record) => record.owner === data.user.id && record.kind === kind,
            )
            return (
              <details key={kind} open={kind === 'Tasks'}>
                <summary>
                  {kind} · {rows.length} assigned
                </summary>
                {rows.slice(0, 5).map((record) => (
                  <div className="line" key={record.id}>
                    <strong>{record.title}</strong>
                    <span>
                      {record.stage}
                      {record.due ? ' · ' + record.due : ''}
                    </span>
                  </div>
                ))}
                <button
                  type="button"
                  className="exportLink"
                  onClick={() => go(kind)}
                >
                  Open {kind.toLowerCase()}
                </button>
              </details>
            )
          })}
        {!['Tasks', 'Projects', 'Tickets', 'Service visits'].some(
          (kind) => data.stages[kind],
        ) && <p>No work registers are available for this account.</p>}
      </section>
      <section className="card" id="ess-assets">
        <h3>
          <Laptop size={17} /> My assets
        </h3>
        {!configured ? (
          <p>Employee app activation is required to view assigned devices.</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : !assets ? (
          <p>Loading assigned devices…</p>
        ) : !assets.length ? (
          <p>No individual devices are assigned to you.</p>
        ) : (
          assets.map((asset) => (
            <div key={asset.id} className="line">
              <strong>{asset.title}</strong>
              <span>
                {[asset.tag, asset.category, asset.model]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          ))
        )}
      </section>
      <section className="card" id="ess-account">
        <h3>
          <UserRound size={17} /> My profile
        </h3>
        <dl className="employeeProfile">
          <dt>Employee ID</dt>
          <dd>EMP{data.user.id}</dd>
          <dt>Email</dt>
          <dd>{data.user.email}</dd>
          <dt>Department</dt>
          <dd>{data.user.department || '—'}</dd>
          <dt>Branch</dt>
          <dd>{data.user.branch || '—'}</dd>
          <dt>Designation</dt>
          <dd>{data.user.designation || 'Unassigned'}</dd>
          <dt>Reporting manager</dt>
          <dd>{manager || 'Unassigned'}</dd>
        </dl>
        <button
          type="button"
          className="exportLink"
          onClick={() => go('Personal settings')}
        >
          Personal settings
        </button>
      </section>
    </>
  )
}
