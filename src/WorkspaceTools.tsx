import { useEffect, useRef, useState } from 'react'
import {
  Search,
  X,
  ChevronRight,
  ChevronLeft,
  CalendarDays,
  Plus,
} from 'lucide-react'
import type { Workspace } from './main'
type Row = Workspace['records'][number]

export function WorkspaceSearch({
  pages,
  records,
  createKinds,
  navigate,
  open,
  create,
  close,
}: {
  pages: string[]
  records: Row[]
  createKinds: string[]
  navigate: (page: string) => void
  open: (row: Row) => void
  create: (kind: string) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, set] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const matches = (...values: string[]) =>
    values.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const results = records.filter((r) =>
    matches(r.title, r.person, r.kind, r.stage, r.branch, '#' + r.id),
  )
  const links = pages.filter((n) => matches(n))
  const actions = createKinds.filter((n) => matches('New', n))
  return (
    <dialog
      ref={dialog}
      className="workspaceSearch"
      aria-label="Search workspace"
      onCancel={close}
    >
      <div className="row">
        <Search size={18} />
        <input
          aria-label="Find records and pages"
          autoFocus
          value={query}
          onChange={(e) => set(e.target.value)}
          placeholder="Search records and pages"
        />
        <button aria-label="Close search" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {results.length > 0 && (
        <>
          <h3>Records · {results.length}</h3>
          {results.slice(0, 10).map((r) => (
            <button key={r.id} className="line" onClick={() => open(r)}>
              <span>
                {r.title}
                <small>
                  {r.kind} · {r.person} · #{r.id}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
        </>
      )}
      {links.length > 0 && (
        <>
          <h3>Pages</h3>
          {links.map((n) => (
            <button key={n} className="line" onClick={() => navigate(n)}>
              {n}
              <ChevronRight size={15} />
            </button>
          ))}
        </>
      )}
      {actions.length > 0 && (
        <>
          <h3>Quick create</h3>
          {actions.map((n) => (
            <button className="line" key={n} onClick={() => create(n)}>
              New · {n}
              <Plus size={15} />
            </button>
          ))}
        </>
      )}
      {!results.length && !links.length && !actions.length && (
        <p className="empty">No matches in your workspace</p>
      )}
    </dialog>
  )
}

function iso(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}

export function Schedule({
  rows,
  open,
}: {
  rows: Row[]
  open: (row: Row) => void
}) {
  const today = iso(new Date())
  const [day, choose] = useState(() =>
    rows.some((r) => r.due === today)
      ? today
      : rows
          .map((r) => r.due)
          .filter(Boolean)
          .sort()
          .find((d) => d >= today) ||
        rows.find((r) => r.due)?.due ||
        today,
  )
  const [year, month] = day.split('-').map(Number)
  const first = new Date(year, month - 1, 1)
  const offset = (first.getDay() + 6) % 7
  const change = (delta: number) =>
    choose(iso(new Date(year, month - 1 + delta, 1)))
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(r.due, (counts.get(r.due) || 0) + 1)
  const selected = rows.filter((r) => r.due === day)
  const format = (s: string) =>
    new Date(s + 'T12:00').toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  const item = (r: Row) => (
    <button key={r.id} className="line" onClick={() => open(r)}>
      <span>
        {r.title}
        <small>
          {r.person} · {r.stage}
        </small>
      </span>
      <ChevronRight size={16} />
    </button>
  )
  return (
    <div className="schedule">
      <section>
        <div className="chartHead">
          <strong>
            {first.toLocaleDateString('en-IN', {
              month: 'long',
              year: 'numeric',
            })}
          </strong>
          <div className="periods">
            <button aria-label="Previous month" onClick={() => change(-1)}>
              <ChevronLeft size={16} />
            </button>
            <button onClick={() => choose(today)}>Today</button>
            <button aria-label="Next month" onClick={() => change(1)}>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
        <div className="month">
          {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((label) => (
            <small key={label}>{label}</small>
          ))}
          {Array.from(
            { length: offset + new Date(year, month, 0).getDate() },
            (_, i) => {
              if (i < offset) return <span key={i} />
              const date = iso(new Date(year, month - 1, i - offset + 1)),
                n = counts.get(date) || 0
              return (
                <button
                  key={i}
                  aria-label={format(date) + ' · ' + n + ' scheduled'}
                  aria-pressed={date === day}
                  onClick={() => choose(date)}
                >
                  {i - offset + 1}
                  {n > 0 && <b>{n}</b>}
                </button>
              )
            },
          )}
        </div>
      </section>
      <section>
        <h3>
          <CalendarDays size={16} />
          {format(day)}
        </h3>
        {selected.length ? selected.map(item) : <p>No scheduled follow-ups</p>}
        {!!counts.get('') && (
          <details>
            <summary>Unscheduled · {counts.get('')}</summary>
            {rows.filter((r) => !r.due).map(item)}
          </details>
        )}
      </section>
    </div>
  )
}
