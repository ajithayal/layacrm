import { companyName } from './CompanyBrand'
import { useState, useEffect } from 'react'
import {
  LayoutDashboard,
  Briefcase,
  ListChecks,
  Laptop,
  LifeBuoy,
  MessagesSquare,
  Users,
  Wallet,
  ChartColumn,
  UserRound,
  CalendarDays,
  Bell,
  ClipboardCheck,
  Building2,
  Settings,
  type LucideIcon,
} from 'lucide-react'
import { api, type Workspace } from './main'

export const employeeIcons: Record<string, LucideIcon> = {
  Dashboard: LayoutDashboard,
  Todo: ListChecks,
  Assets: Laptop,
  Support: LifeBuoy,
  Chat: MessagesSquare,
  HRD: Users,
  Accounts: Wallet,
  Calendar: CalendarDays,
  Requests: ClipboardCheck,
  Profile: UserRound,
  Projects: Briefcase,
  'Todo & Task Management': ListChecks,
  'My Assets': Laptop,
  'Help & Support': LifeBuoy,
  'Chat & Communication': MessagesSquare,
  'HRD – Human Resource Department': Users,
  'Accounts & Finance': Wallet,
  Reports: ChartColumn,
  'My Profile': UserRound,
  'Calendar & Meetings': CalendarDays,
  Notifications: Bell,
  'Requests & Approvals': ClipboardCheck,
  'Employee Services': Building2,
  Settings,
}
type Row = Record<string, string | number | boolean | null>
const date = (value: unknown) =>
  new Date(String(value)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
export function EmployeeDesk({
  data,
  mode,
  label,
  open,
}: {
  data: Workspace
  mode: string
  label: string
  open: (kind: string) => void
}) {
  const [month, setMonth] = useState(
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
      .format(new Date())
      .slice(0, 7),
  )
  const [rows, setRows] = useState<Row[]>([])
  const [error, fail] = useState('')
  const [message, tell] = useState('')
  const [busy, lock] = useState(false)
  const [loading, wait] = useState(true)
  const user = data.user
  const own = data.records.filter((r) => r.owner === user.id)
  const assetRequired = mode === 'service' && label.startsWith('Asset ')
  const hours = mode === 'hours' || mode === 'extra'
  const history = [
    'tickets',
    'assetHistory',
    'expenses',
    'leaveHistory',
  ].includes(mode)
  const path =
    assetRequired || mode === 'assets'
      ? 'assets'
      : history
        ? 'history'
        : hours && month
          ? 'calendar?month=' + month
          : mode === 'sessions'
            ? 'sessions'
            : ''
  useEffect(() => {
    const cancel = new AbortController()
    fail('')
    setRows([])
    wait(Boolean(path))
    if (path)
      api('mobile/' + path, undefined, undefined, cancel.signal)
        .then(setRows)
        .catch((e) => {
          if (!cancel.signal.aborted) fail(e.message)
        })
        .finally(() => {
          if (!cancel.signal.aborted) wait(false)
        })
    return () => cancel.abort()
  }, [path])
  const task = [
    'Open',
    'In progress',
    'Done',
    'dates',
    'reminders',
    'allTasks',
    'projectTasks',
  ].includes(mode)
  const dated = mode === 'dates' || mode === 'reminders'
  const tasks = own
    .filter(
      (r) =>
        r.kind === 'Tasks' &&
        (dated
          ? !!r.due && (mode !== 'reminders' || r.stage !== 'Done')
          : mode === 'projectTasks'
            ? own.some(
                (project) =>
                  project.kind === 'Projects' && project.id === r.source,
              )
            : mode === 'allTasks' || r.stage === mode),
    )
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
  const kind: Record<string, string> = {
    tickets: 'Tickets',
    expenses: 'Expenses',
    leaveHistory: 'Leave requests',
  }
  const records = own.filter((r) => r.kind === kind[mode])
  const filtered = rows.filter((r) =>
    mode === 'tickets'
      ? /Support/.test(String(r.kind))
      : mode === 'assetHistory'
        ? String(r.kind).includes('Asset')
        : mode === 'expenses'
          ? r.kind === 'Expense'
          : mode === 'leaveHistory'
            ? r.kind === 'Leave'
            : mode === 'extra'
              ? Number(r.overtime_minutes) > 0
              : true,
  )
  const exports = Object.keys(data.stages).filter((k) =>
    data.permissions[k]?.includes('Export'),
  )
  const sum = (key: string) =>
    filtered.reduce((n, r) => n + Number(r[key] || 0), 0)
  return (
    <section className="card employeeDesk">
      <h2>{label}</h2>
      {label === 'Permission Request' && (
        <p>
          Hourly permissions are disabled. Ask your administrator to enable a
          time allowance here. Approval of this access request does not
          authorize time off.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {mode === 'unavailable' && (
        <p>
          This service is unavailable for your account. Contact your workspace
          administrator for access or setup.
        </p>
      )}
      {mode === 'card' && (
        <div className="employeeBadge">
          <strong>{companyName(data.company)}</strong>
          <h2>{user.name}</h2>
          <p>
            EMP{user.id} · {user.designation || user.jobTitle || user.role}
          </p>
          <p>
            {user.department} · {user.branch}
          </p>
        </div>
      )}
      {mode === 'directory' &&
        data.staff.map((s) => (
          <div className="line" key={s.id}>
            {s.name} · {s.department} · {s.branch}
          </div>
        ))}
      {mode === 'export' && (
        <>
          <p>
            Excel downloads follow your register export permissions. You can
            download individual payslips as PDF when issued.
          </p>
          {exports.map((k) => (
            <a
              className="exportLink"
              key={k}
              href={'/api/v1/export/' + encodeURIComponent(k) + '?excel=true'}
            >
              {k} · Excel
            </a>
          ))}
          {!exports.length && <p>No Excel exports enabled for this role.</p>}
          {data.personalPayroll && (
            <a className="exportLink" href="#menu/ess-finance-payslip-download">
              Payslip PDF
            </a>
          )}
        </>
      )}
      {task && (
        <>
          {!tasks.length && <p>No matching assigned tasks.</p>}
          {tasks.map((t) => (
            <div key={t.id} className="line">
              {t.title} · {t.stage} · {t.due || 'No due date'}
            </div>
          ))}
          {data.stages.Tasks && (
            <button onClick={() => open('Tasks')}>Open task register</button>
          )}
        </>
      )}
      {hours && (
        <label>
          Report month
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </label>
      )}
      {loading && path && <p>Loading…</p>}
      {!loading && !error && path && (
        <>
          {hours && month && (
            <p>
              Worked {sum('worked_minutes')} min · Breaks {sum('break_minutes')}{' '}
              min · Overtime {sum('overtime_minutes')} min
            </p>
          )}
          {history && (
            <>
              <p>
                {filtered.length} personal requests ·{' '}
                {filtered.filter((r) => r.status === 'Pending').length} pending
              </p>
              {records.map((r) => (
                <div key={r.id} className="line">
                  {r.title} · {r.stage}
                </div>
              ))}
              {data.stages[kind[mode]] && (
                <button onClick={() => open(kind[mode])}>
                  Open {kind[mode]}
                </button>
              )}
            </>
          )}
          {!filtered.length && !records.length && (
            <p>
              {assetRequired
                ? 'No assigned assets are available for this request.'
                : 'No matching records.'}
            </p>
          )}
          {!assetRequired &&
            filtered.map((r, i) => (
              <div className="line" key={String(r.id || i)}>
                {hours
                  ? [
                      r.day,
                      r.status,
                      r.location,
                      r.worked_minutes != null
                        ? r.worked_minutes + ' min worked'
                        : '',
                      r.overtime_minutes != null
                        ? r.overtime_minutes + ' min overtime'
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : mode === 'sessions'
                    ? (r.current_session ? 'This session' : 'Other session') +
                      ' · Expires ' +
                      date(r.expiry)
                    : mode === 'assets'
                      ? [r.tag, r.title, r.model, r.category]
                          .filter(Boolean)
                          .join(' · ')
                      : [r.kind, r.status, date(r.at), r.summary, r.id].join(
                          ' · ',
                        )}
              </div>
            ))}
        </>
      )}
      {(mode === 'service' || mode === 'password') && (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const form = e.currentTarget,
              fields = new FormData(form)
            fail('')
            tell('')
            lock(true)
            try {
              if (mode === 'password') {
                if (fields.get('replacement') !== fields.get('repeat'))
                  throw new Error('Passwords do not match.')
                await api('mobile/password', {
                  password: fields.get('password'),
                  replacement: fields.get('replacement'),
                })
                tell('Password updated. Other sessions have been signed out.')
              } else {
                const result = await api('mobile/service', {
                  kind: label,
                  summary: fields.get('summary'),
                  asset: assetRequired ? Number(fields.get('asset')) : null,
                })
                tell('Submitted for review · ' + result.reference)
              }
              form.reset()
            } catch (e) {
              fail((e as Error).message)
            } finally {
              lock(false)
            }
          }}
        >
          {mode === 'password' ? (
            <>
              {['Current password', 'New password', 'Confirm new password'].map(
                (name, i) => (
                  <label key={name}>
                    {name}
                    <input
                      name={['password', 'replacement', 'repeat'][i]}
                      type="password"
                      required
                      minLength={i ? 12 : 1}
                      maxLength={256}
                      autoComplete={i ? 'new-password' : 'current-password'}
                    />
                  </label>
                ),
              )}
            </>
          ) : (
            <>
              <p>
                Employee app administrators review these requests. Track the
                decision under My Requests. Keep passwords and bank details out
                of your message.
              </p>
              {assetRequired && (
                <label>
                  Assigned asset
                  <select name="asset" required>
                    <option value="">Choose asset</option>
                    {rows.map((r) => (
                      <option key={String(r.id)} value={String(r.id)}>
                        {r.tag} · {r.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Details
                <textarea name="summary" required maxLength={1000} rows={5} />
              </label>
            </>
          )}
          <button
            className="primary"
            disabled={busy || (assetRequired && !rows.length)}
          >
            {mode === 'password' ? 'Change password' : 'Submit for review'}
          </button>
        </form>
      )}
    </section>
  )
}
