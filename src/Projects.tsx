import { useState, useRef } from 'react'
import {
  LayoutGrid,
  List,
  Search,
  CalendarDays,
  Clock,
  FolderKanban,
  SlidersHorizontal,
  Star,
  Printer,
  EllipsisVertical,
} from 'lucide-react'
import { api, type Workspace } from './main'
import './projects.css'
type Project = Workspace['records'][number]
const columns = [
  'Project',
  'Client',
  'Owner',
  'Priority',
  'Start date',
  'End date',
  'Pipeline',
  'Status',
]
const date = (v?: string) =>
  v
    ? new Date(v).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      })
    : '—'
const priority = (r: Project) => r.project?.priority || 'Medium'
const pipeline = (r: Project) =>
  r.stage === 'Completed' ? 'Completed' : r.project?.pipeline || 'Plan'
export function Projects({
  notice,
  notify,
  data,
  records,
  open,
  refresh,
  copy,
  task,
}: {
  notice: string
  notify: (message: string) => void
  data: Workspace
  records: Project[]
  open: (r: Project) => void
  refresh: () => Promise<void>
  copy: (r: Project) => void
  task: (r: Project) => void
}) {
  const confirmation = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState<Project>()
  const key = 'projectView:' + data.company?.slug + ':' + data.user.id
  const [grid, layout] = useState(localStorage.getItem(key) !== 'list')
  const [q, search] = useState(''),
    [stage, filter] = useState(''),
    [level, setLevel] = useState(''),
    [from, start] = useState(''),
    [until, end] = useState('')
  const [expanded, toggle] = useState(false),
    [hidden, hide] = useState<string[]>([]),
    [sort, order] = useState('Newest'),
    [busy, lock] = useState(false),
    [error, fail] = useState('')
  const [stars, star] = useState<number[]>(() =>
    JSON.parse(localStorage.getItem(key + 'stars') || '[]'),
  )
  const [menu, choose] = useState<number>()
  const [printing, print] = useState<number>()
  const stages = data.stages.Projects || ['Planned', 'In progress', 'Completed']
  const rows = records
    .filter(
      (r) =>
        (!stage || r.stage === stage) &&
        (!level || priority(r) === level) &&
        (!from || r.due >= from) &&
        (!until || (!!r.due && r.due <= until)) &&
        [r.title, r.person, r.project?.client, r.id, r.notes]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(stars.includes(b.id)) - Number(stars.includes(a.id)) ||
        (sort === 'Name'
          ? a.title.localeCompare(b.title)
          : sort === 'Due date'
            ? (a.due || '9999').localeCompare(b.due || '9999')
            : b.id - a.id),
    )
  async function change(r: Project, next?: string) {
    notify('')
    lock(true)
    fail('')
    choose(undefined)
    try {
      if (next)
        await api(
          'projects/' + r.id + '/status',
          { stage: next, version: r.version },
          'PATCH',
        )
      else await api('records/' + r.id + '/archive', { version: r.version })
      await refresh()
      notify(
        next ? 'Project status updated to ' + next + '.' : 'Project archived.',
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  function status(r: Project) {
    return r.actions.includes('Status') ? (
      <select
        aria-label={'Status for ' + r.title}
        value={r.stage}
        disabled={busy}
        onChange={(e) => change(r, e.target.value)}
      >
        {stages.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    ) : (
      <span className="projectState" data-state={r.stage}>
        {r.stage}
      </span>
    )
  }
  function favorite(r: Project) {
    const selected = stars.includes(r.id)
    return (
      <button
        className="projectStar"
        aria-label={'Pin ' + r.title}
        aria-pressed={selected}
        onClick={() => {
          const next = selected
            ? stars.filter((id) => id !== r.id)
            : [...stars, r.id]
          star(next)
          localStorage.setItem(key + 'stars', JSON.stringify(next))
        }}
      >
        <Star size={17} fill={selected ? '#ffb200' : 'none'} />
      </button>
    )
  }
  function actions(r: Project) {
    if (data.employeePortalOnly) return null
    return (
      <div className="projectActions">
        <button
          aria-label={'Actions for ' + r.title}
          aria-expanded={menu === r.id}
          onClick={() => choose(menu === r.id ? undefined : r.id)}
        >
          <EllipsisVertical size={16} />
        </button>
        {menu === r.id && (
          <div className="projectChoices">
            <button
              onClick={() => {
                choose(undefined)
                open(r)
              }}
            >
              {r.actions.includes('Edit') ? 'Edit' : 'View details'}
            </button>
            {r.actions.includes('Delete') && (
              <button
                disabled={busy}
                onClick={() => {
                  choose(undefined)
                  setPending(r)
                  confirmation.current?.showModal()
                }}
              >
                Delete
              </button>
            )}
            {data.permissions.Projects?.includes('Create') && (
              <button
                onClick={() => {
                  choose(undefined)
                  copy(r)
                }}
              >
                Clone project
              </button>
            )}
            {data.permissions.Tasks?.includes('Create') && (
              <button
                onClick={() => {
                  choose(undefined)
                  task(r)
                }}
              >
                Add new task
              </button>
            )}
            <button
              onClick={() => {
                choose(undefined)
                print(r.id)
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => {
                    window.print()
                    print(undefined)
                  }),
                )
              }}
            >
              <Printer size={14} /> Print
            </button>
          </div>
        )}
      </div>
    )
  }
  function name(r: Project) {
    return (
      <div className="projectName">
        <i>
          <FolderKanban size={18} />
        </i>
        <div>
          <strong>{r.title}</strong>
          <small>#{r.id}</small>
        </div>
      </div>
    )
  }
  const badge = (r: Project) => (
    <span className="projectPriority" data-priority={priority(r)}>
      ● {priority(r)}
    </span>
  )
  const visible = rows.filter((r) => !printing || r.id === printing)
  return (
    <section
      className="projectsArea"
      onKeyDown={(e) => {
        if (e.key === 'Escape') choose(undefined)
      }}
      onClick={(e) => {
        if (!(e.target as Element).closest('.projectActions')) choose(undefined)
      }}
    >
      <dialog
        ref={confirmation}
        aria-labelledby="deleteProjectTitle"
        className="deleteProject"
      >
        <h2 id="deleteProjectTitle">Delete project?</h2>
        <p>
          {pending?.title} will be moved to Archive. You can restore it later.
        </p>
        <form method="dialog">
          <button autoFocus>Cancel</button>
          <button
            className="primary"
            onClick={() => pending && change(pending)}
          >
            Confirm delete
          </button>
        </form>
      </dialog>
      {notice && (
        <p className="projectNotice" role="status">
          {notice}
        </p>
      )}
      <div className="projectTools">
        <button aria-expanded={expanded} onClick={() => toggle(!expanded)}>
          <SlidersHorizontal size={15} />
          Filter
        </button>
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label="Search projects"
            placeholder="Search projects"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <small>
          {rows.length} {rows.length === 1 ? 'project' : 'projects'}
        </small>
        <select
          aria-label="Sort projects"
          value={sort}
          onChange={(e) => order(e.target.value)}
        >
          {['Newest', 'Name', 'Due date'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {!grid && (
          <details>
            <summary>Manage columns</summary>
            <div>
              {columns.slice(1, -1).map((c) => (
                <label key={c}>
                  <input
                    type="checkbox"
                    checked={!hidden.includes(c)}
                    onChange={() =>
                      hide(
                        hidden.includes(c)
                          ? hidden.filter((v) => v !== c)
                          : [...hidden, c],
                      )
                    }
                  />
                  {c}
                </label>
              ))}
            </div>
          </details>
        )}
        {[false, true].map((g) => (
          <button
            key={String(g)}
            aria-label={g ? 'Card view' : 'List view'}
            aria-pressed={grid === g}
            onClick={() => {
              layout(g)
              localStorage.setItem(key, g ? 'grid' : 'list')
            }}
          >
            {g ? <LayoutGrid size={17} /> : <List size={17} />}
          </button>
        ))}
      </div>
      {expanded && (
        <div className="projectTools">
          <select
            aria-label="Filter status"
            value={stage}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">All statuses</option>
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Priority"
            value={level}
            onChange={(e) => setLevel(e.target.value)}
          >
            <option value="">All priorities</option>
            {['High', 'Medium', 'Low'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <label>
            Due from
            <input
              type="date"
              value={from}
              onChange={(e) => start(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={until}
              onChange={(e) => end(e.target.value)}
            />
          </label>
          <button
            onClick={() => {
              filter('')
              setLevel('')
              start('')
              end('')
              search('')
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!visible.length ? (
        <div className="card empty">
          {records.length
            ? 'No matching projects.'
            : 'No projects assigned yet.'}
        </div>
      ) : grid ? (
        <div className="projectGrid">
          {visible.map((r) => (
            <article className="card" key={r.id}>
              <div>
                {badge(r)}
                {status(r)}
                {favorite(r)}
              </div>
              <div className="projectStrip">
                {name(r)}
                {actions(r)}
              </div>
              {r.project?.client && <strong>{r.project.client}</strong>}
              {r.notes && <p>{r.notes}</p>}
              <div>
                <CalendarDays size={15} />
                Due {date(r.due)}
              </div>
              {r.amount != null && (
                <div>Value · ₹{r.amount.toLocaleString('en-IN')}</div>
              )}
              <div>
                <b>{r.person}</b> <span>{pipeline(r)}</span>
              </div>
              <div className="projectFoot">
                <Clock size={14} />
                {r.project?.hours || 0} planned hours
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="projectList">
          <table>
            <thead>
              <tr>
                {columns.map(
                  (c) => !hidden.includes(c) && <th key={c}>{c}</th>,
                )}
                {!data.employeePortalOnly && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id}>
                  {[
                    <div className="projectRow">
                      {favorite(r)}
                      {name(r)}
                    </div>,
                    r.project?.client || '—',
                    r.person,
                    badge(r),
                    date(r.project?.start),
                    date(r.due),
                    pipeline(r),
                    status(r),
                  ].map(
                    (v, i) =>
                      !hidden.includes(columns[i]) && <td key={i}>{v}</td>,
                  )}
                  {!data.employeePortalOnly && <td>{actions(r)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
