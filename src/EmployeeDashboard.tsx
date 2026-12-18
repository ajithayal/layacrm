import { EmployeeOverview } from './EmployeeOverview'
import {
  AttendanceWidget,
  type AttendanceWidgetProps,
} from './AttendanceWidget'
import { useEffect, useState } from 'react'
import {
  ArrowDownUp,
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  Clock3,
  FileText,
  Headphones,
  Laptop,
  ListChecks,
  Timer,
  Wallet,
} from 'lucide-react'
import { api, type Workspace } from './main'
import './employee-dashboard.css'

type AttendanceDay = {
  day: string
  status: string
  worked_minutes?: number
  target_minutes?: number
}
type LeaveAllocation = {
  first: string
  last: string
  available: number
  used: number
}
type Holiday = { day: string; name: string; branch: string }
type RequestEntry = { kind: string; status: string }
type Payslip = { month?: string }
type DashboardData = {
  calendar?: AttendanceDay[]
  leave?: { allocations: LeaveAllocation[] }
  holidays?: { holidays: Holiday[] }
  payslips?: Payslip[]
  assets?: unknown[]
}
type QuickAction = { label: string; run: () => void; enabled?: boolean }

const dayFormat = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  timeZone: 'UTC',
})
const timeFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const indiaDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
const dateFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const doneStages = new Set([
  'Closed',
  'Completed',
  'Resolved',
  'Cancelled',
  'Done',
])
const hours = (minutes: number) =>
  (minutes / 60).toLocaleString('en-IN', { maximumFractionDigits: 1 })
function weekOf(day: string) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, index) => {
    const iso = date.toISOString().slice(0, 10)
    date.setUTCDate(date.getUTCDate() + 1)
    return { iso, label: dayFormat.format(new Date(iso + 'T00:00:00Z')) }
  })
}

export function EmployeeDashboard({
  data,
  now,
  today,
  widget,
  shift,
  revision,
  requests,
  leave,
  payroll,
  configured,
  quickActions,
  jump,
  go,
}: {
  data: Workspace
  now: number
  today: string
  widget?: AttendanceWidgetProps
  shift?: string
  revision?: string
  requests: RequestEntry[]
  leave: boolean
  payroll: boolean
  configured: boolean
  quickActions: QuickAction[]
  jump: (section: string) => void
  go: (page: string) => void
}) {
  const attendance = Boolean(widget)
  const { started, ended, status, worked = 0, target = 0 } = widget || {}
  const [details, setDetails] = useState<DashboardData>({})
  const [failed, setFailed] = useState<string[]>([])
  const month = today.slice(0, 7)
  const week = weekOf(today)
  const firstMonth = week[0].iso.slice(0, 7)

  useEffect(() => {
    const controller = new AbortController()
    const get = (path: string) => api(path, undefined, 'GET', controller.signal)
    const loads: [keyof DashboardData, Promise<unknown>][] = [
      ['holidays', get('people/holidays')],
    ]
    if (attendance)
      loads.push([
        'calendar',
        Promise.all(
          Array.from(new Set([firstMonth, month]), (value) =>
            get('mobile/calendar?month=' + value),
          ),
        ).then((months) => months.flat()),
      ])
    if (leave) loads.push(['leave', get('mobile/leave')])
    if (payroll && !data.employeePortalOnly)
      loads.push(['payslips', get('mobile/payslips')])
    if (configured) loads.push(['assets', get('mobile/assets')])
    for (const [key, result] of loads) {
      result
        .then((value) => {
          if (!controller.signal.aborted) {
            setDetails((previous) => ({ ...previous, [key]: value }))
            setFailed((previous) => previous.filter((name) => name !== key))
          }
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setFailed((previous) => [...new Set([...previous, key])])
        })
    }
    return () => controller.abort()
  }, [month, firstMonth, attendance, leave, payroll, configured, revision])

  const assigned = (kind: string) =>
    data.records.filter(
      (record) => record.kind === kind && record.owner === data.user.id,
    )
  const activeLeaves = details.leave?.allocations.filter(
    (row) => row.first <= today && row.last >= today,
  )
  const leaveAmount = (field: 'used' | 'available') =>
    activeLeaves?.reduce((sum, row) => sum + row[field] / 2, 0)
  const monthRows = details.calendar?.filter((row) => row.day.startsWith(month))
  const present =
    monthRows &&
    new Set(
      monthRows.filter((row) => row.status === 'Present').map((row) => row.day),
    ).size
  const attendanceCounts = ['Present', 'Open shift', 'Pending review'].map(
    (status) => ({
      status,
      count: new Set(
        monthRows?.filter((row) => row.status === status).map((row) => row.day),
      ).size,
    }),
  )
  const calendarScale = Math.max(
    1,
    ...attendanceCounts.map((entry) => entry.count),
  )
  const holiday = details.holidays?.holidays
    .filter(
      (row) =>
        row.day >= today && (!row.branch || row.branch === data.user.branch),
    )
    .sort((a, b) => a.day.localeCompare(b.day))[0]
  const pendingTickets = assigned('Tickets').filter(
    (record) => !doneStages.has(record.stage),
  ).length
  const reminders = ['Tasks', 'Projects', 'Tickets', 'Service visits']
    .flatMap(assigned)
    .filter((record) => record.due && !doneStages.has(record.stage))
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 3)
  const startedDay = started ? indiaDay.format(started) : undefined
  const chart = week.map((day) => {
    const rows = details.calendar?.filter((row) => row.day === day.iso) || []
    const minutes = rows.reduce(
      (sum, row) => sum + (row.worked_minutes ?? 0),
      0,
    )
    const openShift =
      startedDay === day.iso && !ended && status !== 'Pending review'
    return {
      ...day,
      worked: openShift ? minutes + Math.floor(worked / 60000) : minutes,
      target: Math.max(
        0,
        ...rows.map((row) => row.target_minutes ?? target / 60000),
        today === day.iso ? target / 60000 : 0,
      ),
    }
  })
  const chartMax = Math.max(
    1,
    ...chart.flatMap((row) => [row.worked, row.target]),
  )
  const value = (key: keyof DashboardData, amount: number | undefined) =>
    failed.includes(key) ? 'Unavailable' : (amount ?? '—')
  const dailyReports = requests.filter(
    (entry) => entry.kind === 'Daily report',
  ).length
  const requestRows = requests.filter((entry) => entry.kind !== 'Daily report')

  if (data.employeePortalOnly) {
    const actualDays =
      monthRows &&
      new Set(
        monthRows
          .filter((r) => r.status === 'Present' || r.status === 'Open shift')
          .map((r) => r.day),
      ).size
    return (
      <EmployeeOverview
        data={data}
        widget={widget}
        month={month}
        chart={chart}
        status={attendanceCounts}
        holidays={details.holidays?.holidays
          .filter(
            (h) =>
              h.day >= today && (!h.branch || h.branch === data.user.branch),
          )
          .sort((a, b) => a.day.localeCompare(b.day))}
        failed={failed}
        counts={[
          value('calendar', actualDays),
          value('leave', leaveAmount('used')),
          value('leave', leaveAmount('available')),
          assigned('Tasks').length,
          value('assets', details.assets?.length),
        ]}
      />
    )
  }
  return (
    <div className="essDashboard" id="ess-profile">
      <section className="essDashboardHero">
        <div>
          <span>Employee dashboard</span>
          <h2>Welcome, {data.user.name}</h2>
          <p>
            {[data.user.department, data.user.designation, shift]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="essLiveClock">
          <Clock3 size={19} aria-hidden="true" />
          <div>
            <strong>{timeFormat.format(now)} IST</strong>
            <span>{dateFormat.format(now)}</span>
          </div>
        </div>
      </section>
      {widget && <AttendanceWidget {...widget} />}
      <div className="essSummary">
        {attendance && (
          <button
            type="button"
            className="card"
            onClick={() => jump('calendar')}
          >
            <CalendarDays size={18} />
            <strong>{value('calendar', present)}</strong>
            <span>Days present this month</span>
          </button>
        )}
        {leave && (
          <>
            <button
              type="button"
              className="card"
              onClick={() => jump('leave')}
            >
              <CalendarDays size={18} />
              <strong>{value('leave', leaveAmount('used'))}</strong>
              <span>Leave taken in active period</span>
            </button>
            <button
              type="button"
              className="card"
              onClick={() => jump('leave')}
            >
              <Timer size={18} />
              <strong>{value('leave', leaveAmount('available'))}</strong>
              <span>Available leave days</span>
            </button>
          </>
        )}
        {data.stages.Tasks && (
          <button type="button" className="card" onClick={() => go('Tasks')}>
            <ListChecks size={18} />
            <strong>{assigned('Tasks').length}</strong>
            <span>Assigned tasks</span>
          </button>
        )}
        {data.stages.Tickets && (
          <button type="button" className="card" onClick={() => go('Tickets')}>
            <Headphones size={18} />
            <strong>{pendingTickets}</strong>
            <span>Open assigned tickets</span>
          </button>
        )}
        {configured && (
          <button type="button" className="card" onClick={() => jump('assets')}>
            <Laptop size={18} />
            <strong>{value('assets', details.assets?.length)}</strong>
            <span>Assigned assets</span>
          </button>
        )}
      </div>
      <div className="essDashboardColumns">
        {attendance && (
          <section className="card">
            <div className="essCardHeading">
              <h3>
                <ArrowDownUp size={18} /> Weekly working hours
              </h3>
              <button
                type="button"
                className="exportLink"
                onClick={() => jump('calendar')}
              >
                Attendance calendar
              </button>
            </div>
            {failed.includes('calendar') ? (
              <p>Attendance data could not be loaded.</p>
            ) : (
              <div
                className="essChart"
                role="list"
                aria-label="Worked and target hours by day"
              >
                {chart.map((row) => (
                  <div
                    key={row.iso}
                    role="listitem"
                    aria-label={
                      row.label +
                      ', ' +
                      (row.target || row.worked
                        ? hours(row.worked) +
                          ' hours worked, ' +
                          hours(row.target) +
                          ' hour target'
                        : 'no shift recorded')
                    }
                  >
                    <div className="essChartBars" aria-hidden="true">
                      <span
                        title={hours(row.worked) + ' hours worked'}
                        style={{ height: (100 * row.worked) / chartMax + '%' }}
                      />
                      <span
                        title={hours(row.target) + ' hour target'}
                        style={{ height: (100 * row.target) / chartMax + '%' }}
                      />
                    </div>
                    <strong>{row.label}</strong>
                  </div>
                ))}
              </div>
            )}
            <p className="essLegend">
              <span>Worked</span>
              <span>Target</span>
            </p>
          </section>
        )}
        {attendance && (
          <section className="card essMonthly">
            <h3>
              <CalendarDays size={18} /> Monthly attendance
            </h3>
            {failed.includes('calendar') ? (
              <p>Attendance data could not be loaded.</p>
            ) : !monthRows ? (
              <p>Loading attendance…</p>
            ) : (
              <dl>
                {attendanceCounts.map(({ status, count }) => (
                  <div key={status}>
                    <dt>{status}</dt>
                    <dd>
                      <meter
                        aria-label={status + ' days'}
                        min={0}
                        max={calendarScale}
                        value={count}
                      />
                      <strong>{count}</strong>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <button
              type="button"
              className="exportLink"
              onClick={() => jump('calendar')}
            >
              View attendance history
            </button>
          </section>
        )}
        {quickActions.length > 0 && (
          <section className="card">
            <h3>
              <ListChecks size={18} /> Quick actions
            </h3>
            <div className="essQuick">
              {quickActions.map((item) => (
                <button
                  type="button"
                  key={item.label}
                  disabled={item.enabled === false}
                  onClick={item.run}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="card">
          <h3>
            <CalendarDays size={18} /> Upcoming holidays
          </h3>
          <p>
            {failed.includes('holidays')
              ? 'Holiday calendar unavailable.'
              : holiday
                ? holiday.name + ' · ' + holiday.day
                : details.holidays
                  ? 'No upcoming holidays on your calendar.'
                  : 'Loading holidays…'}
          </p>
          <button
            type="button"
            className="exportLink"
            onClick={() => go('Holiday calendar')}
          >
            Holiday calendar
          </button>
        </section>
        <section className="card">
          <h3>
            <FileText size={18} /> Recent request status
          </h3>
          <dl className="essRequestStats">
            {['Pending', 'Approved', 'Rejected'].map((state) => (
              <div key={state}>
                <dt>{state}</dt>
                <dd>
                  {
                    requestRows.filter((record) => record.status === state)
                      .length
                  }
                </dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            className="exportLink"
            onClick={() => jump('reports')}
          >
            View request history
          </button>
        </section>
        {data.stages.Projects && (
          <section className="card">
            <h3>
              <BriefcaseBusiness size={18} /> Assigned projects
            </h3>
            {assigned('Projects')
              .slice(0, 3)
              .map((project) => (
                <div className="essDashboardLine" key={project.id}>
                  <strong>{project.title}</strong>
                  <span>{project.stage}</span>
                </div>
              ))}
            {!assigned('Projects').length && (
              <p>No projects are assigned to you.</p>
            )}
            <button
              type="button"
              className="exportLink"
              onClick={() => go('Projects')}
            >
              My projects
            </button>
          </section>
        )}
        {payroll && (
          <section className="card">
            <h3>
              <Wallet size={18} /> Latest salary slip
            </h3>
            <p>
              {failed.includes('payslips')
                ? 'Payslips unavailable.'
                : details.payslips?.[0]?.month ||
                  (details.payslips
                    ? 'No salary slips published.'
                    : 'Loading salary slips…')}
            </p>
            <button
              type="button"
              className="exportLink"
              onClick={() => jump('payslips')}
            >
              View or download salary slips
            </button>
          </section>
        )}
        {quickActions.some(
          (action) => action.label === 'Daily work report',
        ) && (
          <section className="card">
            <h3>
              <FileText size={18} /> Daily work report
            </h3>
            <p>{dailyReports} in recent history</p>
            <button
              type="button"
              className="exportLink"
              onClick={
                quickActions.find(
                  (action) => action.label === 'Daily work report',
                )?.run
              }
            >
              Add work report
            </button>
          </section>
        )}
        <section className="card">
          <h3>
            <Bell size={18} /> Work reminders
          </h3>
          {reminders.length ? (
            reminders.map((record) => (
              <div className="essDashboardLine" key={record.id}>
                <button
                  type="button"
                  className="exportLink"
                  onClick={() => go(record.kind)}
                >
                  {record.title}
                </button>
                <span>{record.due}</span>
              </div>
            ))
          ) : (
            <p>No open assignments with deadlines.</p>
          )}
          <button
            type="button"
            className="exportLink"
            onClick={() => go('Notifications')}
          >
            Notifications
          </button>
        </section>
      </div>
    </div>
  )
}
