import { useEffect, useState, FormEvent } from 'react'
import {
  Check,
  Copy,
  ShieldCheck,
  Plus,
  Users,
  History,
  Layers,
  Building2,
} from 'lucide-react'
import { usePageRead, api, Workspace } from './main'
type Matrix = Record<string, string[]>
type Dates = { start: string | null; end: string | null }
type Role = Dates & {
  name: string
  code: string
  scope: number
  matrix: Matrix
  department: string
  branch: string
  active: boolean
  description: string
}
type Saved = Role & { id: number; version: number; author: number }
type Grant = Dates & { id: number }
type Panel = {
  profiles: Saved[]
  users: {
    id: number
    name: string
    role: string
    department: string
    branch: string
    version: number
    grants: Grant[]
  }[]
  changes: {
    actor: number
    subject: string
    at: string
    before: unknown
    after: unknown
  }[]
  scopes: string[]
  catalog: Matrix
  departments: string[]
  branches: string[]
  limits: Record<string, Record<string, number>>
}
type Preview = { name: string; scope: string; matrix: Matrix }
export default function AccessPanel({
  data,
  refresh,
  search,
}: {
  data: Workspace
  refresh: () => Promise<void>
  search: string
}) {
  const md = data.user.role === 'MD'
  const blank = (): Role => ({
    name: '',
    code: '',
    description: '',
    matrix: {},
    scope: 0,
    department: md ? '' : data.user.department,
    branch: md ? '' : data.user.branch,
    active: true,
    start: null,
    end: null,
  })
  const [info, set] = useState<Panel>(),
    [role, edit] = useState<Role>(blank),
    [id, pick] = useState(0),
    [tab, go] = useState('Roles'),
    [uid, select] = useState(0),
    [grants, bind] = useState<Grant[]>([]),
    [preview, simulate] = useState<Preview[]>([]),
    [msg, tell] = useState(''),
    [error, fail] = useState(''),
    [busy, lock] = useState(false)
  const readPage = usePageRead()
  const load = async () => {
    const v: Panel = await readPage('access')
    set(v)
    return v
  }
  useEffect(() => {
    load().catch((e) => fail(e.message))
  }, [])
  useEffect(() => {
    simulate([])
    let current = true
    if (uid)
      readPage('access/users/' + uid)
        .then((v) => {
          if (current) simulate(v)
        })
        .catch((e) => fail(e.message))
    return () => {
      current = false
    }
  }, [uid, info])
  if (!info)
    return <div className="card">{error || 'Loading access rules…'}</div>
  const selected = info.profiles.find((x) => x.id === id),
    person = info.users.find((x) => x.id === uid)
  const actions = Array.from(new Set(Object.values(info.catalog).flat()))
  const enabled = (k: string, a: string) =>
    info.catalog[k].includes(a) &&
    (md || (info.limits[k][a] ?? -1) >= role.scope)
  const change = (v: Partial<Role>) => edit({ ...role, ...v })
  const dates = (v: Dates, update: (d: Dates) => void) => (
    <>
      <label>
        Effective date
        <input
          type="date"
          value={v.start || ''}
          onChange={(e) => update({ ...v, start: e.target.value || null })}
        />
      </label>
      <label>
        Expiration date
        <input
          type="date"
          value={v.end || ''}
          onChange={(e) => update({ ...v, end: e.target.value || null })}
        />
      </label>
    </>
  )
  function open(p?: Saved, clone = false) {
    pick(clone ? 0 : p?.id || 0)
    edit(
      p
        ? {
            ...p,
            name: clone ? p.name + ' copy' : p.name,
            code: clone ? '' : p.code,
          }
        : blank(),
    )
    fail('')
    tell('')
  }
  async function save(
    e: FormEvent<HTMLFormElement>,
    path: string,
    body: object,
    method = 'POST',
  ) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = new FormData(form)
    lock(true)
    fail('')
    tell('')
    try {
      const res = await api(
        'access/' + path,
        { ...body, password: fields.get('password') },
        method,
      )
      const updated = await load()
      await refresh()
      if (path === 'profiles')
        open(updated.profiles.find((p) => p.id === res.id))
      if (method === 'PUT')
        bind(updated.users.find((u) => u.id === uid)?.grants || [])
      if (path === 'departments') form.reset()
      tell('Saved. Changes are recorded in History.')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
      ;(form.elements.namedItem('password') as HTMLInputElement).value = ''
    }
  }
  const verification = (label: string) => (
    <div className="controls verify">
      <label>
        Confirm your password
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          required
        />
      </label>
      <button className="primary" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </div>
  )
  const filter = (s: string) => s.toLowerCase().includes(search.toLowerCase())
  const tabs = md
    ? ['Roles', 'Role designer', 'Assignments', 'Departments', 'History']
    : ['Roles', 'Role designer', 'History']
  return (
    <div className="enterprise accessPanel">
      <div className="tabs">
        {tabs.map((t) => {
          const Icon =
            t === 'Roles'
              ? ShieldCheck
              : t === 'Role designer'
                ? Layers
                : t === 'Assignments'
                  ? Users
                  : t === 'History'
                    ? History
                    : Building2
          return (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                go(t)
                fail('')
                tell('')
              }}
            >
              <Icon size={16} />
              {t}
            </button>
          )
        })}
      </div>
      {tab === 'Roles' && (
        <section className="card">
          <div className="row">
            <h3>Custom roles · {info.profiles.length}</h3>
            <button
              className="primary"
              onClick={() => {
                open()
                go('Role designer')
              }}
            >
              <Plus size={16} />
              New role
            </button>
          </div>
          <div className="scroll">
            <table className="directory">
              <thead>
                <tr>
                  <th>Role name</th>
                  <th>Data scope</th>
                  <th>Department</th>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {info.profiles
                  .filter((p) => filter(p.name + ' ' + p.code))
                  .map((p) => (
                    <tr key={p.id}>
                      <td>
                        {p.name}
                        <small>{p.code}</small>
                      </td>
                      <td>{info.scopes[p.scope]}</td>
                      <td>{p.department || 'All'}</td>
                      <td>v{p.version}</td>
                      <td>
                        <b
                          className="status"
                          data-stage={p.active ? 'Active' : 'Inactive'}
                        >
                          {p.active ? 'Active' : 'Inactive'}
                        </b>
                      </td>
                      <td>
                        <div className="pageActions">
                          <button
                            onClick={() => {
                              open(p)
                              go('Role designer')
                            }}
                          >
                            {md ? 'Edit' : 'View'}
                          </button>
                          <button
                            onClick={() => {
                              open(p, true)
                              go('Role designer')
                            }}
                          >
                            <Copy size={14} /> Clone
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {!info.profiles.some((p) => filter(p.name + ' ' + p.code)) && (
            <div className="empty">
              {search ? 'No matching roles' : 'No custom roles yet'}
            </div>
          )}
        </section>
      )}
      {tab === 'Role designer' && (
        <form
          className="card"
          onSubmit={(e) =>
            save(e, 'profiles', {
              config: role,
              version: selected?.version || 0,
            })
          }
        >
          <div className="row">
            <h3>
              <ShieldCheck size={20} /> Role & permission management
            </h3>
            <button type="button" onClick={() => open()}>
              <Plus size={14} /> New role
            </button>
          </div>
          <div className="controls">
            <label>
              Saved roles
              <select
                value={id}
                onChange={(e) =>
                  open(info.profiles.find((p) => p.id === +e.target.value))
                }
              >
                <option value={0}>New custom role</option>
                {info.profiles
                  .filter((p) => filter(p.name + ' ' + p.code) || p.id === id)
                  .map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name} · v{p.version}
                      {p.active ? '' : ' · Inactive'}
                    </option>
                  ))}
              </select>
            </label>
            {selected && (
              <button type="button" onClick={() => open(selected, true)}>
                <Copy size={15} /> Clone role
              </button>
            )}
          </div>
          <div className="controls">
            <label>
              Role name
              <input
                required
                placeholder="Support Manager"
                value={role.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label>
              Unique code
              <input
                required
                readOnly={!!id}
                placeholder="SUPPORT_MGR"
                pattern="[A-Z][A-Z0-9_]{1,39}"
                value={role.code}
                onChange={(e) => change({ code: e.target.value.toUpperCase() })}
              />
            </label>
            <label>
              Data access scope
              <select
                value={role.scope}
                onChange={(e) =>
                  change({
                    scope: +e.target.value,
                    matrix: md ? role.matrix : {},
                  })
                }
              >
                {info.scopes.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="controls">
            {(['branch', 'department'] as const).map((k) => (
              <label key={k}>
                {k === 'branch' ? 'Branch' : 'Department'}
                <select
                  value={role[k]}
                  onChange={(e) => change({ [k]: e.target.value })}
                >
                  {md && <option value="">All</option>}
                  {(k === 'branch' ? info.branches : info.departments).map(
                    (x) => (
                      <option key={x}>{x}</option>
                    ),
                  )}
                </select>
              </label>
            ))}
            <label>
              Description
              <input
                value={role.description}
                onChange={(e) => change({ description: e.target.value })}
              />
            </label>
          </div>
          <div className="controls">
            {dates(role, change)}
            <label>
              <input
                type="checkbox"
                checked={role.active}
                onChange={(e) => change({ active: e.target.checked })}
              />{' '}
              Active
            </label>
          </div>
          <details className="preview">
            <summary>Preview register navigation</summary>
            <p>
              {Object.entries(role.matrix)
                .filter(([, a]) => a.includes('View'))
                .map(([k]) => k)
                .join(' · ') || 'No registers selected'}
            </p>
            <small>
              View grants on this profile only. Effective access also depends on
              assignments, scope and enabled modules.
            </small>
          </details>
          <div className="row matrixHead">
            <strong>Permission matrix</strong>
            <div>
              <button
                type="button"
                onClick={() =>
                  change({
                    matrix: Object.fromEntries(
                      Object.entries(info.catalog).map(([k, v]) => [
                        k,
                        v.filter((a) => enabled(k, a)),
                      ]),
                    ),
                  })
                }
              >
                Select all
              </button>
              <button type="button" onClick={() => change({ matrix: {} })}>
                Clear
              </button>
            </div>
          </div>
          <div className="scroll">
            <table className="matrix">
              <thead>
                <tr>
                  <th>Module</th>
                  {actions.map((a) => (
                    <th key={a}>{a}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.keys(info.catalog).map((k) => (
                  <tr key={k}>
                    <td>{k}</td>
                    {actions.map((a) => {
                      const list = role.matrix[k] || [],
                        checked = list.includes(a)
                      return (
                        <td key={a}>
                          {enabled(k, a) ? (
                            <button
                              className="grant"
                              type="button"
                              role="checkbox"
                              aria-checked={checked}
                              aria-label={k + ' ' + a}
                              onClick={() => {
                                let next = checked
                                  ? list.filter((x) => x !== a)
                                  : [...list, a]
                                if (a === 'View' && checked) next = []
                                else if (a !== 'Configure' && !checked)
                                  next.push('View')
                                if (['Value', 'Notes'].includes(a) && checked)
                                  next = next.filter(
                                    (x) => !['Submit', 'Approve'].includes(x),
                                  )
                                if (
                                  ['Submit', 'Approve'].includes(a) &&
                                  !checked &&
                                  info.catalog[k].includes('Value')
                                )
                                  next.push('Value', 'Notes')
                                change({
                                  matrix: {
                                    ...role.matrix,
                                    [k]: Array.from(new Set(next)),
                                  },
                                })
                              }}
                            >
                              {checked && <Check size={14} />}
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {Object.values(role.matrix).flat().length} permissions selected ·{' '}
            {info.scopes[role.scope]} · Value and Notes control field
            visibility. Reviewers require both fields.
          </p>
          {selected && md && (
            <p>
              Assigned users ·{' '}
              {info.users
                .filter((u) => u.grants.some((g) => g.id === id))
                .map((u) => u.name)
                .join(', ') || 'None'}
            </p>
          )}
          {(md || !selected) &&
            verification(selected ? 'Save new version' : 'Create role')}
        </form>
      )}
      {tab === 'Assignments' && (
        <section className="card">
          <h3>Employee permissions</h3>
          <p>
            Custom roles replace default register permissions. Scopes remain
            capped by the employee’s business role. Expired assignments grant no
            access.
          </p>
          <label>
            Employee
            <select
              value={uid}
              onChange={(e) => {
                select(+e.target.value)
                bind(
                  info.users.find((u) => u.id === +e.target.value)?.grants ||
                    [],
                )
              }}
            >
              <option value={0}>Select employee</option>
              {info.users
                .filter(
                  (u) => filter(u.name + ' ' + u.department) || u.id === uid,
                )
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} · {u.role} · {u.branch} · #{u.id}
                  </option>
                ))}
            </select>
          </label>
          {person && (
            <>
              <h4>Effective permissions · {person.department}</h4>
              {preview.length === 0 && <p>No active permissions.</p>}
              {preview.map((v, i) => (
                <details key={i}>
                  <summary>
                    {v.name} · {v.scope}
                  </summary>
                  {Object.entries(v.matrix)
                    .filter(([, a]) => a.length)
                    .map(([k, a]) => (
                      <div key={k} className="line">
                        {k}
                        <span>{a.join(', ')}</span>
                      </div>
                    ))}
                </details>
              ))}
              {person.role === 'MD' ? (
                <p>Protected MD account</p>
              ) : (
                <form
                  key={uid}
                  onSubmit={(e) =>
                    save(
                      e,
                      'users/' + uid,
                      {
                        grants,
                        version: person.version,
                        legacy: new FormData(e.currentTarget).has('legacy'),
                      },
                      'PUT',
                    )
                  }
                >
                  <label>
                    Add role
                    <select
                      value=""
                      onChange={(e) =>
                        bind([
                          ...grants,
                          { id: +e.target.value, start: null, end: null },
                        ])
                      }
                    >
                      <option disabled value="">
                        Choose an active profile
                      </option>
                      {info.profiles
                        .filter(
                          (p) => p.active && !grants.some((g) => g.id === p.id),
                        )
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  {grants.map((g) => (
                    <div className="controls" key={g.id}>
                      <strong>
                        {info.profiles.find((p) => p.id === g.id)?.name}
                      </strong>
                      {dates(g, (d) =>
                        bind(
                          grants.map((x) =>
                            x.id === g.id ? { ...x, ...d } : x,
                          ),
                        ),
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          bind(grants.filter((x) => x.id !== g.id))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  {!grants.length && (
                    <label>
                      <input type="checkbox" name="legacy" /> Restore business
                      role defaults. Leave unchecked to deny register access.
                    </label>
                  )}
                  {verification('Apply and revoke sessions')}
                </form>
              )}
            </>
          )}
        </section>
      )}
      {tab === 'Departments' && (
        <form
          className="card"
          onSubmit={(e) =>
            save(e, 'departments', {
              name: new FormData(e.currentTarget).get('name'),
            })
          }
        >
          <h3>Departments</h3>
          <p>{info.departments.join(' · ')}</p>
          <label>
            Department name
            <input name="name" required />
          </label>
          <p>
            Use Organization to add a branch and team. New departments start
            with Tasks and Leave requests.
          </p>
          {verification('Add department')}
        </form>
      )}
      {tab === 'History' && (
        <section className="card">
          <h3>Access changes</h3>
          {!info.changes.length && <p>No changes recorded.</p>}
          {info.changes
            .filter((x) => filter(x.subject))
            .map((x, i) => (
              <details key={i}>
                <summary>
                  {x.subject} · actor #{x.actor} ·{' '}
                  {new Date(x.at).toLocaleString()}
                </summary>
                <pre>
                  {JSON.stringify(
                    { before: x.before, after: x.after },
                    null,
                    2,
                  )}
                </pre>
              </details>
            ))}
        </section>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {msg && (
        <div className="card" role="status">
          {msg}
        </div>
      )}
    </div>
  )
}
