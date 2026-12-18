import {
  Cake,
  Award,
  Megaphone,
  CalendarDays,
  ChartColumn,
  Activity,
  CalendarCheck,
  CalendarMinus,
  CalendarPlus,
  ListChecks,
  Laptop,
} from 'lucide-react'
import {
  AttendanceWidget,
  type AttendanceWidgetProps,
} from './AttendanceWidget'
import { useSpace } from './EmployeeSpace'
import type { Workspace } from './main'
import './employee-overview.css'
type Day = { iso: string; label: string; worked: number; target: number }
type Props = {
  data: Workspace
  widget?: AttendanceWidgetProps
  counts: (string | number)[]
  chart: Day[]
  month: string
  holidays?: { name: string; day: string }[]
  failed: string[]
  status: { status: string; count: number }[]
}
const metricLabels = [
  'Days present this month',
  'Leave taken in active period',
  'Available leave days',
  'Assigned tasks',
  'Assigned assets',
]
const keys = [
  'hr-my-attendance',
  'hr-leave-management',
  'hr-leave-management',
  'todos-assigned-tasks',
  'assets-my-assigned-assets',
]
const icons = [CalendarCheck, CalendarMinus, CalendarPlus, ListChecks, Laptop]
const hrs = (n: number) => Number((n / 60).toFixed(1)) + 'h'
export function EmployeeOverview({
  data,
  widget,
  counts,
  chart,
  month,
  holidays,
  failed,
  status,
}: Props) {
  const { space, error } = useSpace(true, true)
  const entries = space?.entries || []
  const locale = entries.find((e) => e.kind === 'Language')?.title || 'en-IN'
  const format = (d: string) =>
    new Date(d).toLocaleDateString(locale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    })
  const max = Math.max(1, ...chart.flatMap((r) => [r.target, r.worked]))
  const days = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0),
  ).getUTCDate()
  const pct = (Number(counts[0]) * 100) / days || 0
  const recent = [
    ...data.records
      .filter(
        (r) =>
          r.owner === data.user.id && ['Projects', 'Tasks'].includes(r.kind),
      )
      .map((r) => ({
        title: r.title,
        day: r.created,
        kind: r.kind === 'Tasks' ? 'Todo' : 'Project',
        due: r.due,
        stage: r.stage,
      })),
    ...entries
      .filter((e) => ['Project', 'Assignment'].includes(e.kind))
      .map((r) => ({
        title: r.title,
        kind: 'Project',
        day: r.created,
        due: r.day,
        stage:
          entries
            .find((e) => e.kind === 'Progress' && e.project === r.title)
            ?.amount?.toString()
            .concat('%') || (r.kind === 'Assignment' ? 'Assigned' : 'Planned'),
      })),
  ].sort((a, b) => Date.parse(b.day) - Date.parse(a.day))

  const upcoming = space?.events || []
  const news = entries.filter((r) => r.kind === 'Announcement').slice(0, 3)
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
  }).format(widget?.now || Date.now())
  const pending = error || (!space ? 'Loading…' : '')

  return (
    <div className="essDashboard employeeOverview" id="ess-profile">
      {widget && <AttendanceWidget {...widget} />}
      <div className="overviewCounts">
        {counts.map((count, i) => {
          const Icon = icons[i]
          return (
            <a key={i} href={'#menu/ess-' + keys[i]}>
              <Icon size={19} />
              <strong>{count}</strong>
              <span>{metricLabels[i]}</span>
            </a>
          )
        })}
      </div>
      {widget && (
        <section className="card weekly">
          <h3>
            <ChartColumn size={18} />
            Weekly working hours
          </h3>
          <small>
            {format(chart[0].iso)} – {format(chart[6].iso)}
          </small>
          {failed.includes('calendar') ? (
            <p>Cannot load attendance.</p>
          ) : (
            <div className="essChart">
              {chart.map((r) => (
                <div
                  key={r.iso}
                  title={
                    hrs(r.worked) + ' worked · ' + hrs(r.target) + ' target'
                  }
                >
                  <b>{hrs(r.worked)}</b>
                  <div className="essChartBars">
                    <span style={{ height: (r.worked / max) * 100 + '%' }} />
                    <span style={{ height: (r.target / max) * 100 + '%' }} />
                  </div>
                  {r.label}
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
      {widget && (
        <section className="card monthly">
          <h3>
            <CalendarDays size={18} />
            Monthly attendance
          </h3>
          <small>
            {new Date(month + '-01').toLocaleDateString(locale, {
              month: 'long',
              year: 'numeric',
            })}
          </small>
          <svg
            viewBox="0 0 240 133"
            role="img"
            aria-label={
              counts[0] + ' days present out of ' + days + ' calendar days'
            }
          >
            {Array.from({ length: days }, (_, i) => (
              <path
                key={i}
                d="M15 117h22"
                strokeWidth="6"
                strokeLinecap="round"
                stroke={i < Number(counts[0]) ? '#ed270d' : '#9aa8bf35'}
                transform={'rotate(' + (180 * i) / (days - 1) + ' 120 117)'}
              />
            ))}
            <path
              d="M50 117L120 114V120Z"
              fill="currentColor"
              transform={'rotate(' + pct * 1.8 + ' 120 117)'}
            />
            <circle cx="120" cy="117" r="5" fill="currentColor" />
            <text x="40" y="109">
              0
            </text>
            <text x="114" y="52">
              {Math.round(days / 2)}
            </text>
            <text x="189" y="109">
              {days}
            </text>
          </svg>
          <p>
            <strong>
              {counts[0]} / {days}
            </strong>{' '}
            calendar days present
          </p>
          <small>
            {status[1].count} open · {status[2].count} pending review
          </small>
        </section>
      )}
      <section className="card holidays">
        <h3>
          <CalendarDays size={18} />
          Upcoming holidays
        </h3>
        {failed.includes('holidays') ? (
          <p>Could not load holidays.</p>
        ) : !holidays ? (
          <p>Loading…</p>
        ) : holidays.length ? (
          holidays.slice(0, 4).map((h) => (
            <div key={h.day + h.name}>
              <b>{format(h.day)}</b> {h.name}
            </div>
          ))
        ) : (
          <p>No upcoming holidays on your calendar.</p>
        )}
        <a href="#menu/ess-hr-holiday-calendar">Holiday calendar →</a>
      </section>
      <div className="teamBoard">
        {(['Birthday', 'Anniversary'] as const).map((kind) => {
          const birthday = kind === 'Birthday'
          const rows = upcoming.filter((r) => r.kind === kind)
          return (
            <section key={kind} className={'card teamCard ' + kind}>
              <h3>
                {birthday ? <Cake size={19} /> : <Award size={19} />}
                {birthday ? 'Employee birthdays' : 'Work anniversaries'}
              </h3>
              <small>Next 30 days</small>
              <div className="teamItems">
                {!rows.length && (
                  <p>
                    {pending ||
                      (birthday
                        ? 'No upcoming birthdays shared.'
                        : 'No upcoming work anniversaries.')}
                  </p>
                )}
                {rows.map((item, index) => (
                  <div className="teamEvent" key={index}>
                    <span>{item.name.charAt(0)}</span>
                    <div>
                      <strong>{item.name}</strong>
                      {item.years && (
                        <small>
                          {item.years} {item.years === 1 ? 'year' : 'years'}
                        </small>
                      )}
                    </div>
                    <time dateTime={item.day}>
                      {item.day === today
                        ? 'Today'
                        : new Date(item.day).toLocaleDateString(locale, {
                            day: 'numeric',
                            month: 'short',
                            timeZone: 'Asia/Kolkata',
                          })}
                    </time>
                  </div>
                ))}
              </div>
              {birthday && (
                <a href="#menu/ess-profile-birthday">Manage my birthday →</a>
              )}
            </section>
          )
        })}
        <section className="card teamCard news">
          <h3>
            <Megaphone size={19} />
            Company announcements
          </h3>
          <div className="teamItems">
            {!news.length && (
              <p>{pending || 'No announcements published yet.'}</p>
            )}
            {news.map((r) => (
              <article key={r.id}>
                <small>
                  {format(r.created)} · {r.author}
                </small>
                <strong>{r.title}</strong>
                <p>{r.detail}</p>
              </article>
            ))}
          </div>
          <a href="#menu/ess-notifications-company-announcements">
            View all announcements →
          </a>
        </section>
      </div>
      <section className="card growth">
        <h3>
          <Activity size={18} aria-hidden="true" />
          Activity
        </h3>
        <div className="workTables">
          {['Project', 'Todo'].map((kind) => {
            const projects = kind === 'Project'
            const label = projects ? 'Recent projects' : 'Recent todos'
            const href = projects
              ? '#menu/ess-projects-my-projects'
              : '#menu/ess-todos-my-todo-list'
            const rows = recent.filter((r) => r.kind === kind).slice(0, 5)
            return (
              <section key={kind}>
                <div className="workHeading">
                  <h4>{label}</h4>
                  <a href={href}>View all →</a>
                </div>
                <div className="growthTable">
                  <table aria-label={label}>
                    <thead>
                      <tr>
                        <th>{kind}</th>
                        <th>Due date</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i}>
                          <td>
                            <a href={href}>{r.title}</a>
                            <small>{format(r.day)}</small>
                          </td>
                          <td>{r.due ? format(r.due) : '—'}</td>
                          <td>
                            <b>{r.stage}</b>
                          </td>
                        </tr>
                      ))}
                      {!rows.length && (
                        <tr>
                          <td colSpan={3}>
                            {(projects && pending) ||
                              (projects ? 'No projects yet.' : 'No todos yet.')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )
          })}
        </div>
      </section>
    </div>
  )
}
