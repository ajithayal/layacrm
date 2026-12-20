import {
  AttendanceWidget,
  type AttendanceWidgetProps,
} from './AttendanceWidget'
import { EmployeeDashboard } from './EmployeeDashboard'
import { EmployeeLeave, LeaveAllocations } from './EmployeeLeave'
import { AttendanceCalendar, EmployeeWork } from './EmployeeViews'
import { useState, useEffect, useRef } from 'react'
import { api, Workspace } from './main'
import { Smartphone } from 'lucide-react'
import { Slips } from './Operations'
import './mobile.css'
type Row = Record<string, any>
const features = ['Attendance', 'Daily report', 'Expense', 'Leave']
export function Mobile({
  data,
  personal,
  section,
  search,
  go,
  createTicket,
  compact,
}: {
  data: Workspace
  personal?: boolean
  section?: string
  search: string
  go: (s: string) => void
  createTicket?: () => void
  compact?: boolean
}) {
  const admin = data.mobile === 'manage' && !personal
  const [v, set] = useState<Row>(),
    [error, fail] = useState(''),
    [msg, tell] = useState(''),
    [busy, lock] = useState(false),
    [selected, pick] = useState<number[]>([]),
    [branch, b] = useState(''),
    [dept, d] = useState(''),
    [geo, g] = useState(false),
    [additional, setAdditional] = useState(0),
    [range, setRange] = useState({ start: '', end: '' }),
    [now, tick] = useState(Date.now()),
    [month, changeMonth] = useState(
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
      }).format(new Date()),
    ),
    [kind, choose] = useState(''),
    [workMode, setWorkMode] = useState('Office'),
    [historyFilter, setHistoryFilter] = useState('All'),
    [leaveRevision, refreshLeave] = useState(0)
  const clock = useRef({ at: Date.now(), received: performance.now() })
  const sequence = useRef(0)
  const currentTime = () =>
    clock.current.at + performance.now() - clock.current.received
  const load = async (signal?: AbortSignal) => {
    const request = ++sequence.current
    const result = await api(
      admin ? 'mobile/manage' : 'mobile',
      undefined,
      'GET',
      signal,
    )
    if (signal?.aborted || request !== sequence.current) return
    if (result.serverTime) {
      clock.current = {
        at: Date.parse(result.serverTime),
        received: performance.now(),
      }
      tick(currentTime())
    }
    set(result)
  }
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).catch((e) => {
      if (!controller.signal.aborted) fail(e.message)
    })
    const refresh = () => {
      if (document.visibilityState === 'visible')
        void load(controller.signal).catch(() => {})
    }
    const ticker = window.setInterval(() => tick(currentTime()), 1000)
    const sync = admin ? undefined : window.setInterval(refresh, 15000)
    if (!admin) {
      document.addEventListener('visibilitychange', refresh)
      window.addEventListener('focus', refresh)
    }
    return () => {
      controller.abort()
      window.clearInterval(ticker)
      window.clearInterval(sync)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [admin])
  const jump = (anchor: string) =>
    document.getElementById('ess-' + anchor)?.scrollIntoView({ block: 'start' })
  useEffect(() => {
    if (!v || !section || admin) return
    const [anchor, preset] = section.split('/')
    if (
      anchor === 'requests' &&
      preset &&
      (v.requests.includes(preset) || v.features.includes(preset))
    )
      choose(preset)
    if (anchor === 'reports') setHistoryFilter(preset || 'All')
    jump(
      anchor === 'leave' && !v.leaveAllocated && section === 'leave/apply'
        ? 'requests'
        : anchor,
    )
    if (section === 'leave/apply' && !v.leaveAllocated) choose('Leave')
  }, [Boolean(v), section, admin])
  async function post(path: string, body: Row, message: string) {
    if (busy) return
    lock(true)
    fail('')
    tell('')
    try {
      const result = await api('mobile/' + path, body)
      tell(
        result.status === 'Pending'
          ? 'Submitted for location review.'
          : message,
      )
      await load()
      return true
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  async function punch(kind: string, manual = false) {
    if (busy) return
    const payload: Row = { id: crypto.randomUUID(), kind }
    if (kind === 'Punch in' && selectedMode !== 'Office')
      payload.work_mode = selectedMode
    if (
      v?.gps &&
      kind.startsWith('Punch') &&
      (kind === 'Punch in'
        ? selectedMode === 'Office'
        : !last?.work_mode || last.work_mode === 'Office')
    ) {
      if (manual) {
        payload.note = prompt('Reason for manual attendance review')
        if (!payload.note) return
      } else {
        lock(true)
        try {
          const pos = await new Promise<GeolocationPosition>((ok, no) =>
            navigator.geolocation.getCurrentPosition(ok, no, {
              timeout: 12000,
              enableHighAccuracy: true,
            }),
          )
          Object.assign(payload, {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          })
        } catch {
          return fail('Location unavailable. Submit for manual review instead.')
        } finally {
          lock(false)
        }
      }
    }
    await post('punch', payload, 'Attendance saved.')
  }
  const staff: Row[] = v?.people || []
  const list = staff.filter(
    (r) =>
      (!branch || branch === r.branch) &&
      (!dept || dept === r.department) &&
      [r.name, r.email, r.role, r.department]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  const all = !!list.length && list.every((r) => selected.includes(r.id))
  const events: Row[] = v?.punches || []
  const active: Row[] =
    v?.shiftPunches ?? events.filter((r) => r.status !== 'Rejected')
  const last = active[0]
  let total = 0
  let started = last
  for (let i = 0; i < active.length; i++) {
    const x = active[i]
    if (x.kind === 'Punch in' || x.kind === 'Resume')
      total += Math.max(
        0,
        (i ? Date.parse(active[i - 1].at) : now) - Date.parse(x.at),
      )
    if (x.kind === 'Punch in') {
      started = x
      break
    }
  }
  const actions =
    last?.status === 'Pending'
      ? []
      : !last || last.kind === 'Punch out'
        ? ['Punch in']
        : last.kind === 'Break'
          ? ['Resume']
          : ['Break', 'Punch out']
  const submissions = [
    ...features
      .slice(1)
      .filter(
        (k) => v?.features?.includes(k) && (k !== 'Leave' || !v.leaveAllocated),
      ),
    ...(v?.requests || []),
  ]
  const dateKey = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
  })
  const today = dateKey.format(now)
  const isCurrentShift = Boolean(
    started &&
    (last?.kind !== 'Punch out' ||
      dateKey.format(Date.parse(last.at)) === today),
  )
  const target =
    ((isCurrentShift ? started?.required_minutes : undefined) ??
      v?.requiredMinutes ??
      0) * 60000
  const endOfShift =
    isCurrentShift && last?.kind === 'Punch out' ? last : undefined
  const todayTotal = isCurrentShift && started?.status !== 'Pending' ? total : 0
  const breakTime =
    isCurrentShift && started?.status !== 'Pending'
      ? Math.max(
          0,
          (endOfShift ? Date.parse(endOfShift.at) : now) -
            Date.parse(started.at) -
            todayTotal,
        )
      : 0
  const selectedKind = kind || submissions[0]
  const rangeMinutes = (value: string) => {
    const [h, m] = value.split(':').map(Number)
    return h * 60 + m
  }
  const requestedMinutes =
    range.start && range.end
      ? rangeMinutes(range.end) - rangeMinutes(range.start)
      : 0
  const modes: string[] = v?.approvedWorkModes ?? []
  const selectedMode = modes.includes(workMode) ? workMode : 'Office'
  const duration = (ms: number) => {
    const seconds = Math.max(0, Math.floor(ms / 1000))
    return [
      Math.floor(seconds / 3600),
      Math.floor(seconds / 60) % 60,
      seconds % 60,
    ]
      .map((value) => String(value).padStart(2, '0'))
      .join(':')
  }
  const widget: AttendanceWidgetProps | undefined =
    !admin && v?.features?.includes('Attendance')
      ? {
          now,
          started: isCurrentShift ? Date.parse(started.at) : undefined,
          ended: endOfShift ? Date.parse(endOfShift.at) : undefined,
          location:
            isCurrentShift && started
              ? started.work_mode || 'Office'
              : undefined,
          status:
            last?.status === 'Pending'
              ? 'Pending review'
              : !isCurrentShift
                ? 'Not checked in'
                : last?.kind === 'Break'
                  ? 'On break'
                  : 'Present',
          worked: todayTotal,
          target,
          breakTime,
          duration,
          actions,
          busy,
          gps: Boolean(v.gps),
          workMode: selectedMode,
          modes,
          setWorkMode,
          punch,
        }
      : undefined
  const home = data.employeePortalOnly && !section && !admin
  if (compact)
    return (
      <aside className="commonAttendance mobileArea">
        {error && <p role="alert">{error}</p>}
        {msg && <p role="status">{msg}</p>}
        {widget ? (
          <AttendanceWidget {...widget} />
        ) : !v && !error ? (
          <p role="status">Loading attendance...</p>
        ) : null}
      </aside>
    )
  const history = (group: 'punches' | 'reports') => {
    const rows: Row[] = v?.[group] || []
    const visible =
      group === 'reports' && !admin && historyFilter !== 'All'
        ? rows.filter((row) =>
            historyFilter === 'Daily report'
              ? row.kind === historyFilter
              : row.kind !== 'Daily report' && row.status === historyFilter,
          )
        : rows
    return (
      <section className="card" id={'ess-' + group}>
        <h3>
          {group === 'punches'
            ? 'Attendance history'
            : 'Requests & daily reports'}
        </h3>
        {group === 'reports' && !admin && (
          <label>
            Filter history
            <select
              value={historyFilter}
              onChange={(event) => setHistoryFilter(event.target.value)}
            >
              {['All', 'Pending', 'Approved', 'Rejected', 'Daily report'].map(
                (value) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
          </label>
        )}
        {!visible.length && <p>No matching entries.</p>}
        {visible.map((r: Row, i: number) => (
          <div key={i} className="mRow">
            <div>
              <b>
                {r.name} {r.kind}
              </b>
              <small>
                {new Date(r.at).toLocaleString()} · {r.status}
              </small>
              <div>
                {r.summary || r.note}
                {r.work_mode ? ' · ' + r.work_mode : ''}
                {r.work_date ? ' · ' + r.work_date : ''}
                {r.amount ? ' · ₹' + r.amount : ''}
                {r.details?.minutes
                  ? ' · ' + r.details.minutes + ' minutes'
                  : ''}
                {r.distance != null ? ' · ' + r.distance + ' m from site' : ''}
              </div>
            </div>
            {admin &&
              !r.details?.approver &&
              r.status === 'Pending' &&
              ['Approved', 'Rejected'].map((x) => (
                <button
                  key={x}
                  onClick={() =>
                    post(
                      'manage/review',
                      { result: x, kind: group, id: r.id },
                      x,
                    )
                  }
                >
                  {x === 'Approved' ? 'Approve' : 'Reject'}
                </button>
              ))}
          </div>
        ))}
      </section>
    )
  }
  return (
    <div
      className={
        'mobileArea ' +
        (admin
          ? 'release'
          : data.employeePortalOnly
            ? 'staffApp essWorkspace'
            : 'staffApp')
      }
    >
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {msg && <p role="status">{msg}</p>}
      {!v ? (
        'Loading…'
      ) : (
        <fieldset disabled={busy}>
          {admin ? (
            <>
              <section className="card">
                <h3>
                  <Smartphone size={18} /> Mobile access
                </h3>
                <div className="mMetrics">
                  {[
                    'Employees',
                    'Active',
                    'Invitation pending',
                    'Not released',
                  ].map((k) => (
                    <div key={k}>
                      <small>{k}</small>
                      <strong>
                        {k === 'Employees'
                          ? staff.length
                          : staff.filter((x) => x.state === k).length}
                      </strong>
                    </div>
                  ))}
                </div>
                <div className="mRow">
                  {(['branch', 'department'] as const).map((k) => (
                    <select
                      aria-label={'Filter ' + k}
                      key={k}
                      onChange={(e) => {
                        pick([])
                        ;(k === 'branch' ? b : d)(e.target.value)
                      }}
                    >
                      <option value="">
                        All {k === 'branch' ? 'branches' : 'departments'}
                      </option>
                      {[...new Set(staff.map((u) => u[k]))].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  ))}
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={() => pick(all ? [] : list.map((u) => u.id))}
                  />{' '}
                  Select all visible employees ({list.length})
                </label>
                {!list.length && (
                  <p>No eligible employees. Add an employee first.</p>
                )}
                {list.map((u) => (
                  <label className="mRow" key={u.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(u.id)}
                      onChange={(e) =>
                        pick(
                          e.target.checked
                            ? [...selected, u.id]
                            : selected.filter((x) => x !== u.id),
                        )
                      }
                    />
                    <span>
                      {u.name}
                      <small>
                        EMP{u.id} · {u.department} · {u.branch}
                      </small>
                    </span>
                    <b>{u.state}</b>
                  </label>
                ))}
              </section>
              <form
                className="card"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget),
                    action =
                      (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                        'value',
                      ) || 'Release'
                  const recipients = selected.filter((id) =>
                    list.some((r) => r.id === id),
                  )
                  if (
                    !recipients.length ||
                    !confirm(
                      action +
                        ' app access for ' +
                        recipients.length +
                        ' employees? ' +
                        (action === 'Release'
                          ? 'This replaces previous invitations and queues new activation emails.'
                          : action === 'Configure'
                            ? 'Applies the selected policy to their existing account.'
                            : 'This signs them out.'),
                    )
                  )
                    return
                  if (
                    await post(
                      'manage',
                      {
                        employees: recipients,
                        action,
                        shift: f.get('shift'),
                        required_minutes: Number(f.get('minutes')) || null,
                        features: f.getAll('features'),
                        permission_minutes:
                          Number(f.get('permission_minutes')) || null,
                        geofences:
                          geo && ['Release', 'Configure'].includes(action)
                            ? Array.from(
                                { length: additional },
                                (_, index) => ({
                                  lat: Number(f.get('lat_' + index)),
                                  lon: Number(f.get('lon_' + index)),
                                  radius: Number(f.get('radius_' + index)),
                                  max_accuracy:
                                    Number(f.get('accuracy_' + index)) || null,
                                }),
                              )
                            : [],
                        geo:
                          geo && ['Release', 'Configure'].includes(action)
                            ? {
                                lat: Number(f.get('lat')),
                                lon: Number(f.get('lon')),
                                radius: Number(f.get('radius')),
                                max_accuracy: Number(f.get('accuracy')) || null,
                              }
                            : null,
                      },
                      action === 'Release'
                        ? 'Invitations queued.'
                        : 'Access updated.',
                    )
                  )
                    pick([])
                }}
              >
                <h3>Attendance and access settings</h3>
                <label>
                  Required working minutes per shift
                  <input
                    name="minutes"
                    type="number"
                    min="1"
                    max="1440"
                    placeholder="Use organization default"
                  />
                </label>
                <label>
                  Daily hourly permission limit (minutes)
                  <input
                    name="permission_minutes"
                    type="number"
                    min="1"
                    max="540"
                    placeholder="Leave blank to disable"
                  />
                </label>
                <label>
                  Shift
                  <input name="shift" required defaultValue="General shift" />
                </label>
                <div className="mRow">
                  {features.map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        name="features"
                        defaultChecked
                        value={k}
                      />
                      {k}
                    </label>
                  ))}
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={geo}
                    onChange={(e) => g(e.target.checked)}
                  />{' '}
                  Check location at punch in and out
                </label>
                {geo && (
                  <div className="mRow">
                    {['lat', 'lon', 'radius'].map((k, i) => (
                      <label key={k}>
                        {['Latitude', 'Longitude', 'Radius (m)'][i]}
                        <input type="number" step="any" name={k} required />
                      </label>
                    ))}
                  </div>
                )}
                {geo && (
                  <label>
                    Maximum GPS error in metres
                    <input name="accuracy" type="number" min="5" max="1000" />
                  </label>
                )}
                {geo && (
                  <>
                    {Array.from({ length: additional }, (_, index) => (
                      <fieldset key={index} className="mRow">
                        <legend>Office location {index + 2}</legend>
                        <label>
                          Latitude
                          <input
                            name={'lat_' + index}
                            type="number"
                            step="any"
                            min="-90"
                            max="90"
                            required
                          />
                        </label>
                        <label>
                          Longitude
                          <input
                            name={'lon_' + index}
                            type="number"
                            step="any"
                            min="-180"
                            max="180"
                            required
                          />
                        </label>
                        <label>
                          Radius (m)
                          <input
                            name={'radius_' + index}
                            type="number"
                            min="10"
                            max="10000"
                            required
                          />
                        </label>
                        <label>
                          Maximum GPS error (m)
                          <input
                            name={'accuracy_' + index}
                            type="number"
                            min="5"
                            max="1000"
                          />
                        </label>
                      </fieldset>
                    ))}
                    <button
                      type="button"
                      disabled={additional >= 8}
                      onClick={() => setAdditional(additional + 1)}
                    >
                      Add office location
                    </button>
                    {additional > 0 && (
                      <button
                        type="button"
                        onClick={() => setAdditional(additional - 1)}
                      >
                        Remove last location
                      </button>
                    )}
                  </>
                )}
                <div className="mRow">
                  {['Configure', 'Release', 'Suspend', 'Revoke', 'Logout'].map(
                    (k) => (
                      <button
                        className={k === 'Release' ? 'primary' : ''}
                        key={k}
                        value={k}
                        disabled={!list.some((r) => selected.includes(r.id))}
                      >
                        {k === 'Release'
                          ? 'Release app to ' +
                            list.filter((r) => selected.includes(r.id)).length
                          : k}
                      </button>
                    ),
                  )}
                </div>
              </form>
            </>
          ) : (
            <>
              {!data.employeePortalOnly || home ? (
                <EmployeeDashboard
                  data={data}
                  now={now}
                  today={today}
                  configured={v.configured}
                  leave={v.features.includes('Leave')}
                  payroll={v.payroll}
                  shift={isCurrentShift ? started?.shift || v.shift : v.shift}
                  widget={widget}
                  revision={[
                    events[0]?.at,
                    events[0]?.status,
                    v.reports[0]?.at,
                    leaveRevision,
                  ].join('|')}
                  requests={v.reports}
                  jump={jump}
                  go={go}
                  quickActions={[
                    ...(v.features.includes('Leave')
                      ? [
                          {
                            label: 'Apply leave',
                            run: () => {
                              if (
                                v.leaveAllocated ||
                                !submissions.includes('Leave')
                              )
                                jump('leave')
                              else {
                                choose('Leave')
                                jump('requests')
                              }
                            },
                          },
                        ]
                      : []),
                    ...[
                      ['Hourly Permission', 'Permission'],
                      ['Attendance correction', 'Attendance request'],
                      ['Expense', 'Expense claim'],
                      ['Daily report', 'Daily work report'],
                    ]
                      .filter(([key]) => submissions.includes(key))
                      .map(([key, label]) => ({
                        label,
                        run: () => {
                          choose(key)
                          jump('requests')
                        },
                      })),
                    ...(v.payroll
                      ? [{ label: 'Salary slip', run: () => jump('payslips') }]
                      : []),
                    ...(createTicket
                      ? [{ label: 'Service request', run: createTicket }]
                      : []),
                  ]}
                />
              ) : section === 'attendance' && widget ? (
                <div className="essDashboard">
                  <AttendanceWidget {...widget} />
                </div>
              ) : null}
              {!home && (
                <>
                  {' '}
                  {v.features.includes('Attendance') && (
                    <AttendanceCalendar
                      month={month}
                      revision={events[0]?.at + ':' + events[0]?.status}
                    />
                  )}
                  <div className="mMetrics">
                    {['Tasks', 'Tickets', 'Leave requests', 'Projects']
                      .filter((k) => data.stages[k])
                      .map((k) => (
                        <button key={k} onClick={() => go(k)}>
                          <strong>
                            {
                              data.records.filter(
                                (r) => r.kind === k && r.owner === data.user.id,
                              ).length
                            }
                          </strong>
                          {k}
                        </button>
                      ))}
                  </div>
                  {submissions.length > 0 && (
                    <form
                      className="card"
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const form = e.currentTarget,
                          f = new FormData(form)
                        if (
                          await post(
                            'report',
                            {
                              kind: f.get('kind'),
                              work_date: f.get('work_date') || null,
                              summary: f.get('summary'),
                              amount: Number(f.get('amount')) || null,
                              start_time: f.get('start_time') || null,
                              end_time: f.get('end_time') || null,
                            },
                            'Submitted for review.',
                          )
                        ) {
                          form.reset()
                          setRange({ start: '', end: '' })
                        }
                      }}
                    >
                      <h3 id="ess-requests">Employee requests</h3>
                      <select
                        aria-label="Request type"
                        name="kind"
                        value={kind || submissions[0]}
                        onChange={(e) => choose(e.target.value)}
                      >
                        {submissions.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                      <textarea
                        aria-label="Details"
                        placeholder="Details or dates"
                        name="summary"
                        required
                      />
                      {(kind || submissions[0]) === 'Expense' && (
                        <label>
                          Amount (INR)
                          <input type="number" min={1} name="amount" required />
                        </label>
                      )}
                      {v.requests.includes(selectedKind) && (
                        <label>
                          Request date
                          <input
                            name="work_date"
                            type="date"
                            required
                            defaultValue={today}
                          />
                        </label>
                      )}
                      {selectedKind === 'Hourly Permission' && (
                        <>
                          <label>
                            From time (IST)
                            <input
                              name="start_time"
                              type="time"
                              required
                              value={range.start}
                              onChange={(event) =>
                                setRange({
                                  ...range,
                                  start: event.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            To time (IST)
                            <input
                              name="end_time"
                              type="time"
                              required
                              value={range.end}
                              onChange={(event) =>
                                setRange({ ...range, end: event.target.value })
                              }
                            />
                          </label>
                          <p>
                            Requested: {Math.max(0, requestedMinutes)} minutes ·
                            Daily limit: {v.permissionMinutes} minutes
                          </p>
                        </>
                      )}
                      <button
                        className="primary"
                        disabled={
                          selectedKind === 'Hourly Permission' &&
                          (requestedMinutes <= 0 ||
                            requestedMinutes > v.permissionMinutes)
                        }
                      >
                        Submit
                      </button>
                    </form>
                  )}
                </>
              )}{' '}
            </>
          )}
          {admin && (
            <section className="card">
              <h3>Payroll attendance</h3>
              <p>
                Completed shifts by start month in India. Unresolved shifts are
                listed separately and excluded from hours.
              </p>
              <div className="mRow">
                <label>
                  Month
                  <input
                    type="month"
                    value={month}
                    onChange={(e) => changeMonth(e.target.value)}
                  />
                </label>
                {month && (
                  <a
                    className="exportLink"
                    href={
                      '/api/v1/mobile/manage/attendance?month=' +
                      encodeURIComponent(month)
                    }
                  >
                    Download Excel
                  </a>
                )}
              </div>
            </section>
          )}
          {!home && (
            <>
              {' '}
              {admin && <LeaveAllocations />}
              {!admin && v.features.includes('Leave') && (
                <EmployeeLeave
                  onSaved={() => {
                    refreshLeave((previous) => previous + 1)
                    void load().catch((cause: Error) => fail(cause.message))
                  }}
                />
              )}
              {!admin && v.payroll && (
                <div id="ess-payslips">
                  <Slips />
                </div>
              )}
              {!admin && (
                <EmployeeWork
                  data={data}
                  configured={v.configured}
                  manager={v.reportingManager}
                  go={go}
                />
              )}
              {history('punches')}
              {history('reports')}
            </>
          )}{' '}
          {!admin && (
            <div
              className="essMobileNav"
              role="navigation"
              aria-label="Employee portal sections"
            >
              {[
                ['Home', 'profile'],
                ...(v.features.includes('Attendance')
                  ? [['Attendance', 'attendance']]
                  : []),
                ['Requests', submissions.length ? 'requests' : 'reports'],
                ['Tasks', 'tasks'],
                ['Profile', 'account'],
              ].map(([title, anchor]) => (
                <button
                  key={anchor}
                  type="button"
                  onClick={() =>
                    data.employeePortalOnly
                      ? (location.hash =
                          'menu/ess-' +
                          (
                            {
                              Home: 'dashboard-menu-employee-dashboard',
                              Attendance: 'dashboard-menu-punch-in-punch-out',
                              Requests: 'requests-my-requests',
                              Tasks: 'todos-my-todo-list',
                              Profile: 'profile-personal-information',
                            } as Record<string, string>
                          )[title])
                      : document
                          .getElementById('ess-' + anchor)
                          ?.scrollIntoView({
                            block: 'start',
                            behavior: 'smooth',
                          })
                  }
                >
                  {title}
                </button>
              ))}
            </div>
          )}
        </fieldset>
      )}
    </div>
  )
}
