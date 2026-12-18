import { useEffect, useState, FormEvent } from 'react'
import { usePageRead, api, Workspace, Person, money } from './main'

type Member = Person & {
  active: boolean
  admin: boolean
  manager: number | null
  joined: string
  employment: string
}
type Org = {
  people: Member[]
  units: string[][]
  departments: string[]
  roles: string[]
}
type Rule = {
  id: number
  enabled: boolean
  kind: string
  branch: string
  department: string
  minimum: number
  maximum: number
  priority: number
  levels: number[][]
}
type Review = {
  id: number
  title: string
  record: number
  revision: number
  policy: number
  submitted: string
  kind: string
  branch: string
  department: string
  amount: number
  notes: string
  due: string
  stage: string
  requester: string
  status: string
  version: number
  step: number
  own?: boolean
  current: boolean
  can: boolean
  withdraw: boolean
  levels: number[][]
  names: Record<string, string>
  events: {
    name: string
    role: string
    outcome: string
    reason: string
    at: string
    step: number
  }[]
}
type Inbox = { rows: Review[]; policies: Rule[] }
const values = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form)) as Record<string, string>
const options = (list: string[]) =>
  list.map((x) => (
    <option key={x} value={x}>
      {x === 'Operations' ? 'Operations Team (OT)' : x}
    </option>
  ))
const stamp = (s: string) => new Date(s).toLocaleString('en-IN')

export default function Enterprise({
  page,
  initialReview,
  data,
  refresh,
  search,
  branch,
}: {
  page: string
  initialReview?: string
  data: Workspace
  refresh: () => Promise<void>
  search: string
  branch: string
}) {
  const [org, setOrg] = useState<Org>(),
    [inbox, setInbox] = useState<Inbox>()
  const [error, fail] = useState(''),
    [busy, setBusy] = useState(false),
    [message, notify] = useState('')
  const [expanded, expand] = useState<number>()
  const [levels, setLevels] = useState<number[][]>([[]])
  const [dept, filter] = useState(''),
    [status, show] = useState(
      initialReview === 'pending' || initialReview === 'assigned'
        ? 'Pending'
        : '',
    )
  const md = data.user.role === 'MD'
  const people = org?.people || []
  const name = (id: number) => people.find((x) => x.id === id)?.name || '#' + id
  const match = (...fields: string[]) =>
    fields.join(' ').toLowerCase().includes(search.toLowerCase())
  const readPage = usePageRead()
  async function load() {
    const [o, i] = await Promise.all([
      data.directory ? readPage('organization') : null,
      page !== 'Organization' ? readPage('reviews') : null,
    ])
    setOrg(o)
    setInbox(i)
  }
  useEffect(() => {
    load().catch((e) => fail(e.message))
  }, [])
  async function run(
    path: string,
    body: object = {},
    method = 'POST',
    form?: HTMLFormElement,
  ) {
    if (busy) return
    setBusy(true)
    fail('')
    notify('')
    try {
      await api(path, body, method)
      await refresh()
      await load()
      form?.reset()
      if (path === 'policies') setLevels([[]])
      notify('Changes saved.')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
      window.scrollTo(0, 0)
      document.querySelector('main')?.scrollTo(0, 0)
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    return values(e.currentTarget)
  }
  const reviews =
    inbox?.rows.filter(
      (r) =>
        (!branch || r.branch === branch) &&
        (initialReview !== 'assigned' || (r.can && r.current)) &&
        (initialReview !== 'own' || r.own) &&
        (initialReview !== 'department' ||
          r.department === data.user.department) &&
        match(r.title, r.requester, r.kind, r.status, '#' + r.record),
    ) || []
  const ready = data.records.filter(
    (r) =>
      r.actions.includes('Submit') &&
      !r.caseId &&
      r.owner === data.user.id &&
      (!branch || branch === r.branch) &&
      match(r.title, r.kind) &&
      !inbox?.rows.some((v) => v.record === r.id && v.revision === r.version),
  )
  const reviewers = people.filter((p) => p.active && p.role !== 'Team Member')
  return (
    <div className="enterprise">
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {page === 'Organization' && org && (
        <>
          <form
            className="card"
            onSubmit={(e) =>
              run('organization/units', submit(e), 'POST', e.currentTarget)
            }
          >
            <h3>Branches & teams</h3>
            <div className="controls">
              <label>
                Branch
                <input
                  list="branches"
                  required
                  name="branch"
                  placeholder="Branch name"
                />
              </label>
              <datalist id="branches">
                {options([...new Set(org.units.map((u) => u[0]))])}
              </datalist>
              <label>
                Department
                <select name="department">{options(org.departments)}</select>
              </label>
              <label>
                Team
                <input required name="team" />
              </label>
              <button className="primary" disabled={busy}>
                Add team
              </button>
            </div>
            <details>
              <summary>
                {org.units.length} teams across{' '}
                {new Set(org.units.map((u) => u[0])).size} branches
              </summary>
              {org.units.map((u) => (
                <div className="line" key={JSON.stringify(u)}>
                  {u.join(' / ')}
                  <b>
                    {
                      people.filter(
                        (p) =>
                          p.active &&
                          p.branch === u[0] &&
                          p.department === u[1] &&
                          p.team === u[2],
                      ).length
                    }{' '}
                    active
                  </b>
                </div>
              ))}
            </details>
          </form>
          <section className="card">
            <div className="row">
              <h3>Reporting lines</h3>
              <select
                aria-label="Department filter"
                value={dept}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All departments</option>
                {options(org.departments)}
              </select>
            </div>
            <details className="preview">
              <summary>Reporting hierarchy</summary>
              {people
                .filter(
                  (person) =>
                    (!dept || person.department === dept) &&
                    match(person.name, person.team, person.role),
                )
                .map((person) => {
                  const chain: string[] = []
                  const seen = new Set([person.id])
                  let parent = person.manager
                  while (parent && !seen.has(parent)) {
                    seen.add(parent)
                    const manager = people.find((x) => x.id === parent)
                    if (!manager) break
                    chain.unshift(manager.name)
                    parent = manager.manager
                  }
                  return (
                    <div className="line" key={person.id}>
                      <span>{[...chain, person.name].join(' → ')}</span>
                      <small>{person.team}</small>
                    </div>
                  )
                })}
            </details>
            {people
              .filter(
                (p) =>
                  (!branch || p.branch === branch) &&
                  (!dept || p.department === dept) &&
                  match(
                    p.name,
                    p.email,
                    p.branch,
                    p.department,
                    p.team,
                    p.role,
                  ),
              )
              .map((p) => (
                <details
                  key={JSON.stringify(p)}
                  open={expanded === p.id}
                  onToggle={(e) => {
                    if (e.currentTarget.open) expand(p.id)
                    else expand((id) => (id === p.id ? undefined : id))
                  }}
                >
                  <summary>
                    {p.name} · {p.role} · {p.branch} / {p.department} / {p.team}{' '}
                    {p.admin ? ' · Technical admin' : ''}{' '}
                    {!p.active ? ' · Suspended' : ''}
                  </summary>
                  <p>
                    {p.email} · Reports to {p.manager ? name(p.manager) : '—'} ·{' '}
                    {p.employment} {p.joined}
                  </p>
                  {md && expanded === p.id && p.id !== data.user.id && (
                    <form
                      onSubmit={(e) => {
                        const f = submit(e)
                        run(
                          'organization/' + p.id,
                          {
                            ...f,
                            unit: JSON.parse(f.unit),
                            manager: Number(f.manager) || null,
                            active: !!f.active,
                            admin: !!f.admin,
                            joined: f.joined || null,
                          },
                          'PUT',
                        )
                      }}
                    >
                      <div className="controls">
                        <label>
                          Team
                          <select
                            name="unit"
                            defaultValue={JSON.stringify([
                              p.branch,
                              p.department,
                              p.team,
                            ])}
                          >
                            {org.units.map((u) => (
                              <option
                                key={JSON.stringify(u)}
                                value={JSON.stringify(u)}
                              >
                                {u.join(' / ')}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Business role
                          <select name="role" defaultValue={p.role}>
                            {options(org.roles)}
                          </select>
                        </label>
                        <label>
                          Reports to
                          <select name="manager" defaultValue={p.manager || ''}>
                            <option value="">No manager</option>
                            {people
                              .filter((x) => x.active && x.id !== p.id)
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  {x.name} · {x.email}
                                </option>
                              ))}
                          </select>
                        </label>
                        <label>
                          Employment type
                          <input
                            name="employment"
                            defaultValue={p.employment}
                          />
                        </label>
                        <label>
                          Joining date
                          <input
                            type="date"
                            name="joined"
                            defaultValue={p.joined}
                          />
                        </label>
                      </div>
                      <div className="controls">
                        <label>
                          <input
                            type="checkbox"
                            name="active"
                            defaultChecked={p.active}
                          />{' '}
                          Active
                        </label>
                        <label>
                          <input
                            type="checkbox"
                            name="admin"
                            defaultChecked={p.admin}
                          />{' '}
                          Technical admin
                        </label>
                        <button disabled={busy} className="primary">
                          Save & revoke sessions
                        </button>
                      </div>
                    </form>
                  )}
                </details>
              ))}
          </section>
        </>
      )}
      {page === 'Policies' && org && inbox && (
        <>
          <form
            className="card"
            onSubmit={(e) =>
              run('policies', { ...submit(e), levels }, 'POST', e.currentTarget)
            }
          >
            <h3>New approval route</h3>
            <p>
              Highest matching priority wins. Limits include both endpoints.
              Each level needs every selected reviewer.
            </p>
            <div className="controls">
              <label>
                Record type
                <select name="kind">
                  {options([
                    ...Object.keys(data.stages),
                    'Commercial quotation',
                    'Commercial purchase',
                  ])}
                </select>
              </label>
              <label>
                Branch
                <select name="branch">
                  <option value="">All branches</option>
                  {options([...new Set(org.units.map((u) => u[0]))])}
                </select>
              </label>
              <label>
                Department
                <select name="department">
                  <option value="">All departments</option>
                  {options(org.departments)}
                </select>
              </label>
              <label>
                Minimum ₹
                <input
                  required
                  type="number"
                  min="0"
                  name="minimum"
                  defaultValue="0"
                />
              </label>
              <label>
                Maximum ₹
                <input
                  required
                  type="number"
                  min="0"
                  name="maximum"
                  defaultValue="2000000000"
                />
              </label>
              <label>
                Priority
                <input
                  required
                  type="number"
                  min="0"
                  max="999"
                  name="priority"
                  defaultValue="1"
                />
              </label>
            </div>
            {levels.map((level, i) => (
              <div className="route" key={i}>
                <div className="row">
                  <strong>Level {i + 1}</strong>
                  {levels.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setLevels(levels.filter((_, j) => i !== j))
                      }
                    >
                      Remove level
                    </button>
                  )}
                </div>
                <select
                  aria-label={'Add reviewer to level ' + (i + 1)}
                  value=""
                  onChange={(e) =>
                    setLevels(
                      levels.map((l, j) =>
                        i === j ? [...l, Number(e.target.value)] : l,
                      ),
                    )
                  }
                >
                  <option value="" disabled>
                    Add independent reviewer
                  </option>
                  {reviewers
                    .filter((p) => !levels.flat().includes(p.id))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.role} · {p.department} · {p.branch}
                      </option>
                    ))}
                </select>
                {level.map((id) => (
                  <button
                    type="button"
                    key={id}
                    onClick={() =>
                      setLevels(levels.map((l) => l.filter((x) => x !== id)))
                    }
                  >
                    {name(id)} ×
                  </button>
                ))}
              </div>
            ))}
            <div className="controls">
              <button type="button" onClick={() => setLevels([...levels, []])}>
                + Add level
              </button>
              <button
                className="primary"
                disabled={busy || levels.some((l) => !l.length)}
              >
                Publish policy
              </button>
            </div>
          </form>
          <section className="card">
            <h3>Policy versions</h3>
            {!inbox.policies.length && (
              <p>
                No policies yet. Submissions are held until a policy matches.
              </p>
            )}
            {inbox.policies
              .filter((p) => match(p.kind, p.branch, p.department))
              .map((p) => (
                <details key={p.id}>
                  <summary>
                    #{p.id} · {p.kind} · {p.branch || 'All branches'} ·{' '}
                    {p.department || 'All departments'} ·{' '}
                    {p.enabled ? 'Active' : 'Retired'}
                  </summary>
                  <p>
                    {money(p.minimum)} – {money(p.maximum)} · Priority{' '}
                    {p.priority}
                  </p>
                  <p>
                    {p.levels.map((l) => l.map(name).join(' + ')).join(' → ')}
                  </p>
                  {p.enabled && (
                    <button
                      disabled={busy}
                      onClick={() => run('policies/' + p.id + '/retire')}
                    >
                      Retire for future submissions
                    </button>
                  )}
                </details>
              ))}
          </section>
        </>
      )}
      {page === 'Approvals' && inbox && initialReview === 'report' && (
        <section className="card">
          <h2>Approval outcomes</h2>
          {['Pending', 'Approved', 'Returned', 'Rejected', 'Withdrawn'].map(
            (state) => (
              <div key={state} className="line">
                <span>{state}</span>
                <strong>
                  {reviews.filter((row) => row.status === state).length}
                </strong>
              </div>
            ),
          )}
        </section>
      )}
      {page === 'Approvals' && inbox && initialReview !== 'report' && (
        <>
          <section className="card">
            <h3>Submit for review</h3>
            <p>
              Submit your own records. Save a new revision to resubmit after a
              return or withdrawal.
            </p>
            {ready.length === 0 ? (
              <p>No eligible records.</p>
            ) : (
              ready.map((r) => (
                <div className="line" key={r.id}>
                  #{r.id} · {r.title} · {r.kind}
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      run('records/' + r.id + '/submit', { version: r.version })
                    }
                  >
                    Submit
                  </button>
                </div>
              ))
            )}
          </section>
          <section className="card">
            <div className="row">
              <h3>
                Review history ·{' '}
                {reviews.filter((r) => r.can && r.current).length} awaiting you
              </h3>
              <select
                aria-label="Review filter"
                value={status}
                onChange={(e) => show(e.target.value)}
              >
                <option value="">All decisions</option>
                {options([
                  'Pending',
                  'Approved',
                  'Returned',
                  'Rejected',
                  'Withdrawn',
                ])}
              </select>
            </div>
            <button onClick={() => load().catch((e) => fail(e.message))}>
              Refresh reviews
            </button>
            <div className="periods">
              {[
                '',
                'Pending',
                'Approved',
                'Returned',
                'Rejected',
                'Withdrawn',
              ].map((x) => (
                <button
                  key={x}
                  aria-pressed={status === x}
                  onClick={() => show(x)}
                >
                  {x || 'All'} ·{' '}
                  {reviews.filter((r) => !x || r.status === x).length}
                </button>
              ))}
            </div>
            {!reviews.some((r) => !status || r.status === status) && (
              <div className="empty">No matching reviews</div>
            )}
            {reviews
              .filter((r) => !status || r.status === status)
              .map((r) => (
                <details key={r.id + '-' + r.version}>
                  <summary>
                    #{r.record} v{r.revision} · {r.title} · {r.status}{' '}
                    {!r.current ? ' · Outdated' : r.can ? ' · Your turn' : ''}
                  </summary>
                  <p>
                    {r.requester} · {r.branch} / {r.department} ·{' '}
                    {stamp(r.submitted)} · Policy #{r.policy}
                  </p>
                  <p>
                    {r.kind} · {r.stage} · {money(r.amount)} {r.due} · {r.notes}
                  </p>
                  {r.levels.map((l, i) => (
                    <p key={i}>
                      {i + 1}. {l.map((id) => r.names[id]).join(' + ')}{' '}
                      {i === r.step && r.status === 'Pending'
                        ? ' · Pending'
                        : ''}
                    </p>
                  ))}
                  {r.events.map((v, i) => (
                    <div className="line event" key={i}>
                      {v.name} ({v.role}) · {v.outcome} · {v.reason}
                      <small>{stamp(v.at)}</small>
                    </div>
                  ))}
                  {(r.withdraw || (r.can && r.current)) && (
                    <form
                      className="controls"
                      onSubmit={(e) =>
                        run('reviews/' + r.id + '/decision', {
                          ...submit(e),
                          version: r.version,
                        })
                      }
                    >
                      <label>
                        Decision
                        <select name="outcome">
                          {options([
                            ...(r.can && r.current
                              ? ['Returned', 'Approved', 'Rejected']
                              : []),
                            ...(r.withdraw ? ['Withdrawn'] : []),
                          ])}
                        </select>
                      </label>
                      <label>
                        Reason
                        <input name="reason" required maxLength={1000} />
                      </label>
                      <button className="primary" disabled={busy}>
                        Record decision
                      </button>
                    </form>
                  )}
                </details>
              ))}
          </section>
        </>
      )}
    </div>
  )
}
