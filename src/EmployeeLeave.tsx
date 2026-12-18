import { useEffect, useState } from 'react'
import { api } from './main'

type Allocation = {
  id: string
  employee: number
  name: string
  first: string
  last: string
  half_days: number
}
type Balance = Allocation & {
  available: number
  used: number
  pending: number
  expired: number
}
type Request = {
  id: string
  status: string
  details: { first: string; last: string; type: string; half_days: number }
}
type Leave = { allocations: Balance[]; requests: Request[] }
type Manager = {
  revision: number
  allocations: Allocation[]
  employees: { id: number; name: string; branch: string }[]
}
const days = (value: number) => value / 2
const text = (form: FormData, key: string) => String(form.get(key) || '')

export function EmployeeLeave({ onSaved }: { onSaved?: () => void }) {
  const [data, set] = useState<Leave>()
  const [error, fail] = useState('')
  const [message, tell] = useState('')
  const [busy, lock] = useState(false)
  const load = async () => set(await api('mobile/leave'))
  useEffect(() => {
    load().catch((cause: Error) => fail(cause.message))
  }, [])
  return (
    <section className="card" id="ess-leave">
      <h3>Leave applications</h3>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data ? (
        <p>Loading leave balance…</p>
      ) : !data.allocations.length ? (
        <p>No leave allocations are configured for your account.</p>
      ) : (
        <>
          <div className="employeeShifts">
            {data.allocations.map((item) => (
              <details key={item.id}>
                <summary>
                  <strong>{item.name}</strong> · {days(item.available)} days
                  available
                </summary>
                <p>
                  {item.first} to {item.last}
                </p>
                <p>
                  Allocated {days(item.half_days)} · Used {days(item.used)} ·
                  Pending {days(item.pending)} · Expired {days(item.expired)}
                </p>
              </details>
            ))}
          </div>
          {data.allocations.some((item) => item.available > 0) && (
            <form
              onSubmit={async (event) => {
                event.preventDefault()
                const form = event.currentTarget
                const values = new FormData(form)
                lock(true)
                fail('')
                tell('')
                try {
                  await api('mobile/leave', {
                    allocation: text(values, 'allocation'),
                    first: text(values, 'first'),
                    last: text(values, 'last'),
                    half_day: text(values, 'half_day') || null,
                    reason: text(values, 'reason'),
                  })
                  form.reset()
                  await load()
                  onSaved?.()
                  tell('Leave application submitted.')
                } catch (cause) {
                  fail((cause as Error).message)
                } finally {
                  lock(false)
                }
              }}
            >
              <p>
                Leave is counted on weekdays. Company and branch holidays are
                excluded.
              </p>
              <div className="menuFilters">
                <label>
                  Leave type
                  <select name="allocation" required defaultValue="">
                    <option value="">Choose your leave allocation</option>
                    {data.allocations
                      .filter((item) => item.available > 0)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} · {item.first} to {item.last}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  First leave date
                  <input type="date" name="first" required />
                </label>
                <label>
                  Last leave date
                  <input type="date" name="last" required />
                </label>
                <label>
                  Half-day date (optional)
                  <input type="date" name="half_day" />
                </label>
              </div>
              <label>
                Leave reason
                <textarea name="reason" required maxLength={1000} />
              </label>
              <button className="primary" disabled={busy}>
                Submit leave application
              </button>
            </form>
          )}
        </>
      )}
      <h4>Application history</h4>
      {data && !data.requests.length && <p>No leave applications yet.</p>}
      {data?.requests.map((row) => (
        <div className="line" key={row.id}>
          <strong>{row.details.type}</strong>
          <span>
            {row.details.first} to {row.details.last} ·{' '}
            {days(row.details.half_days)} days · {row.status}
          </span>
        </div>
      ))}
    </section>
  )
}

export function LeaveAllocations() {
  const [data, set] = useState<Manager>()
  const [error, fail] = useState('')
  const [message, tell] = useState('')
  const [edited, setEdited] = useState<Allocation>()
  const [busy, lock] = useState(false)
  const load = async () => set(await api('mobile/manage/leave'))
  useEffect(() => {
    load().catch((cause: Error) => fail(cause.message))
  }, [])
  return (
    <section className="card" id="ess-allocations">
      <h3>Leave allocations</h3>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data ? (
        <p>Loading allocations…</p>
      ) : (
        <>
          {data.allocations.map((item) => (
            <div key={item.id} className="line">
              <span>
                {data.employees.find(
                  (employee) => employee.id === item.employee,
                )?.name || item.employee}{' '}
                · {item.name} · {days(item.half_days)} days · {item.first} to{' '}
                {item.last}
              </span>
              <button type="button" onClick={() => setEdited(item)}>
                Edit {item.name}
              </button>
            </div>
          ))}
          <form
            key={edited?.id || 'new'}
            onSubmit={async (event) => {
              event.preventDefault()
              const form = event.currentTarget
              const values = new FormData(form)
              const item: Allocation = {
                id: edited?.id || crypto.randomUUID(),
                name: text(values, 'name'),
                employee: Number(text(values, 'employee')),
                first: text(values, 'first'),
                last: text(values, 'last'),
                half_days: Number(text(values, 'total')) * 2,
              }
              lock(true)
              fail('')
              tell('')
              try {
                const allocations = edited
                  ? data.allocations.map((row) =>
                      row.id === edited.id ? item : row,
                    )
                  : [...data.allocations, item]
                await api(
                  'mobile/manage/leave',
                  { revision: data.revision, allocations },
                  'PUT',
                )
                form.reset()
                setEdited(undefined)
                await load()
                tell('Leave allocation saved.')
              } catch (cause) {
                fail((cause as Error).message)
              } finally {
                lock(false)
              }
            }}
          >
            <fieldset disabled={busy}>
              <div className="menuFilters">
                <label>
                  Employee
                  <select
                    name="employee"
                    defaultValue={edited?.employee || ''}
                    required
                  >
                    <option value="">Choose employee</option>
                    {data.employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.name} · {employee.branch}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Leave type name
                  <input
                    name="name"
                    defaultValue={edited?.name}
                    required
                    maxLength={80}
                  />
                </label>
                <label>
                  Allocation start
                  <input
                    name="first"
                    type="date"
                    defaultValue={edited?.first}
                    required
                  />
                </label>
                <label>
                  Allocation end
                  <input
                    name="last"
                    type="date"
                    defaultValue={edited?.last}
                    required
                  />
                </label>
                <label>
                  Allocated days
                  <input
                    name="total"
                    type="number"
                    min="0"
                    max="366"
                    step="0.5"
                    defaultValue={edited ? days(edited.half_days) : undefined}
                    required
                  />
                </label>
              </div>
              <button className="primary">Save leave allocation</button>
              {edited && (
                <button type="button" onClick={() => setEdited(undefined)}>
                  Cancel allocation edit
                </button>
              )}
            </fieldset>
          </form>
        </>
      )}
    </section>
  )
}
