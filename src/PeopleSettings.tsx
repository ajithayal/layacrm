import { useEffect, useState } from 'react'
import { api, usePageRead } from './main'

type Holiday = { day: string; name: string; branch: string }
type Calendar = {
  revision: number
  manage: boolean
  branches: string[]
  holidays: Holiday[]
}
type Designation = { id: string; name: string }
type Directory = {
  revision: number
  designations: Designation[]
  assignments: Record<string, string>
  people: { id: number; name: string; department: string }[]
}

type Saved = { revision: number }
function useSettings<T extends Saved>(
  path: string,
  refresh?: () => Promise<void>,
) {
  const read = usePageRead()
  const [data, set] = useState<T>()
  const [error, fail] = useState('')
  const [message, tell] = useState('')
  const [busy, lock] = useState(false)
  async function load() {
    set(await read(path))
  }
  useEffect(() => {
    load().catch((cause: Error) => {
      if (cause.name !== 'AbortError') fail(cause.message)
    })
  }, [path])
  async function save(update: Partial<T>) {
    if (!data || busy) return false
    lock(true)
    fail('')
    tell('')
    try {
      await api(path, { revision: data.revision, ...update }, 'PUT')
      await load()
      await refresh?.()
      tell('Changes saved.')
      return true
    } catch (cause) {
      fail((cause as Error).message)
      return false
    } finally {
      lock(false)
    }
  }
  const feedback = (
    <>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </>
  )
  return { data, save, busy, feedback }
}

export function AttendancePolicy() {
  const { data, save, busy, feedback } = useSettings<{
    revision: number
    minutes: number
  }>('mobile/policy')
  return (
    <section className="card">
      <h3>Default working-hours target</h3>
      <p>Applies to new shifts for employees without an individual target.</p>
      {feedback}
      {data && (
        <form
          key={data.revision}
          onSubmit={(event) => {
            event.preventDefault()
            const minutes = Number(
              new FormData(event.currentTarget).get('minutes'),
            )
            void save({ minutes })
          }}
        >
          <label>
            Required working minutes per shift
            <input
              type="number"
              required
              min={1}
              max={1440}
              name="minutes"
              defaultValue={data.minutes}
            />
          </label>
          <button className="primary" type="submit" disabled={busy}>
            Save attendance policy
          </button>
        </form>
      )}
    </section>
  )
}

const emptyHoliday = { day: '', name: '', branch: '' }

export function HolidayCalendar() {
  const { data, save, busy, feedback } =
    useSettings<Calendar>('people/holidays')
  const [draft, setDraft] = useState<Holiday>(emptyHoliday)
  const [selected, choose] = useState<number>()
  const [year, setYear] = useState('')
  if (!data)
    return (
      <section className="card">
        {feedback}
        <p>Loading calendar…</p>
      </section>
    )
  const years = [
    ...new Set(data.holidays.map((item) => item.day.slice(0, 4))),
  ].sort()
  const visible = data.holidays
    .map((holiday, index) => ({ holiday, index }))
    .filter(({ holiday }) => !year || holiday.day.startsWith(year + '-'))
    .sort((a, b) => a.holiday.day.localeCompare(b.holiday.day))
  return (
    <div className="menuDirectory">
      <section className="card">
        <h2>Company holidays</h2>
        {feedback}
        <label>
          Year
          <select
            value={year}
            onChange={(event) => setYear(event.target.value)}
          >
            <option value="">All years</option>
            {years.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        {!visible.length && <p>No holidays scheduled.</p>}
        {visible.map(({ holiday, index }) => (
          <div key={index} className="line">
            <span>
              <strong>{holiday.name}</strong> ·{' '}
              <time dateTime={holiday.day}>{holiday.day}</time> ·{' '}
              {holiday.branch || 'All branches'}
            </span>
            {data.manage && (
              <button
                disabled={busy}
                onClick={() => {
                  setDraft(holiday)
                  choose(index)
                }}
              >
                Edit {holiday.name}
              </button>
            )}
          </div>
        ))}
      </section>
      {data.manage && (
        <form
          className="card"
          onSubmit={async (event) => {
            event.preventDefault()
            const next =
              selected === undefined
                ? [...data.holidays, draft]
                : data.holidays.map((item, index) =>
                    index === selected ? draft : item,
                  )
            if (await save({ holidays: next })) {
              setDraft(emptyHoliday)
              choose(undefined)
            }
          }}
        >
          <h2>{selected === undefined ? 'Add holiday' : 'Edit holiday'}</h2>
          <div className="menuFilters">
            <label>
              Holiday name
              <input
                value={draft.name}
                maxLength={100}
                required
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value })
                }
              />
            </label>
            <label>
              Date
              <input
                type="date"
                value={draft.day}
                required
                onChange={(event) =>
                  setDraft({ ...draft, day: event.target.value })
                }
              />
            </label>
            <label>
              Holiday branch
              <select
                value={draft.branch}
                onChange={(event) =>
                  setDraft({ ...draft, branch: event.target.value })
                }
              >
                <option value="">All branches</option>
                {data.branches.map((branch) => (
                  <option key={branch}>{branch}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="menuReportLinks">
            <button className="primary" disabled={busy}>
              Save holiday
            </button>
            {selected !== undefined && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDraft(emptyHoliday)
                    choose(undefined)
                  }}
                >
                  Cancel edit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await save({
                        holidays: data.holidays.filter(
                          (_, index) => index !== selected,
                        ),
                      })
                    ) {
                      setDraft(emptyHoliday)
                      choose(undefined)
                    }
                  }}
                >
                  Remove holiday
                </button>
              </>
            )}
          </div>
        </form>
      )}
    </div>
  )
}

export function DesignationManagement({
  refresh,
}: {
  refresh: () => Promise<void>
}) {
  const { data, save, busy, feedback } = useSettings<Directory>(
    'people/designations',
    refresh,
  )
  const [label, setLabel] = useState('')
  const [edited, setEdited] = useState('')
  const [employee, setEmployee] = useState('')
  const [assignment, setAssignment] = useState('')
  if (!data)
    return (
      <section className="card">
        {feedback}
        <p>Loading designations…</p>
      </section>
    )
  const editing = data.designations.find((item) => item.id === edited)
  const editCounts = (id: string) =>
    Object.values(data.assignments).filter((value) => value === id).length
  return (
    <div className="menuDirectory">
      <section className="card">
        <h2>Job designations</h2>
        <p>
          Designations appear on employee profiles. Security roles are managed
          separately.
        </p>
        {feedback}
        {data.designations.map((item) => (
          <div key={item.id} className="line">
            <span>
              {item.name} · {editCounts(item.id)} assigned
            </span>
            <button
              disabled={busy}
              onClick={() => {
                setEdited(item.id)
                setLabel(item.name)
              }}
            >
              Edit {item.name}
            </button>
          </div>
        ))}
      </section>
      <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault()
          const designations = editing
            ? data.designations.map((item) =>
                item.id === editing.id ? { ...item, name: label } : item,
              )
            : [...data.designations, { id: crypto.randomUUID(), name: label }]
          if (await save({ designations, assignments: data.assignments })) {
            setEdited('')
            setLabel('')
          }
        }}
      >
        <h2>{editing ? 'Rename designation' : 'Add designation'}</h2>
        <label>
          Designation name
          <input
            value={label}
            maxLength={100}
            required
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <div className="menuReportLinks">
          <button className="primary" disabled={busy}>
            Save designation
          </button>
          {editing && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEdited('')
                setLabel('')
              }}
            >
              Cancel edit
            </button>
          )}
          {editing && !editCounts(editing.id) && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (
                  await save({
                    designations: data.designations.filter(
                      (item) => item.id !== editing.id,
                    ),
                    assignments: data.assignments,
                  })
                ) {
                  setEdited('')
                  setLabel('')
                }
              }}
            >
              Remove designation
            </button>
          )}
        </div>
      </form>
      <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault()
          const assignments = { ...data.assignments }
          if (assignment) assignments[employee] = assignment
          else delete assignments[employee]
          await save({ designations: data.designations, assignments })
        }}
      >
        <h2>Employee assignment</h2>
        <div className="menuFilters">
          <label>
            Employee
            <select
              value={employee}
              required
              onChange={(event) => {
                setEmployee(event.target.value)
                setAssignment(data.assignments[event.target.value] || '')
              }}
            >
              <option value="">Choose employee</option>
              {data.people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name} · {person.department}
                </option>
              ))}
            </select>
          </label>
          <label>
            Designation
            <select
              value={assignment}
              onChange={(event) => setAssignment(event.target.value)}
            >
              <option value="">Unassigned</option>
              {data.designations.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button className="primary" disabled={busy || !employee}>
          Save assignment
        </button>
      </form>
    </div>
  )
}
