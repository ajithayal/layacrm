import { useEffect, useState, FormEvent } from 'react'
import { usePageRead, api, Workspace, money } from './main'

type Fields = Record<string, string>
type Step = [string, string, Fields]
type Line = { name: string; value: number; detail: string; selected: boolean }
type Evidence = Record<string, string | number | Line[]>
type Case = {
  id: number
  title: string
  customer: string
  lead: number
  recovery: { id: number; name: string }[]
  leadVersion: number
  branch: string
  owner: string
  step: number
  version: number
  due: string
  mine: boolean
  gate?: string
  review?: string
  released: boolean
  choices: { id: number; name: string; team: string }[]
  events: {
    action: string
    actor: string
    recipient: string
    at: string
    due: string
    data: Evidence
  }[]
}
type Payload = { cases: Case[]; steps: Step[] }

function Lines({ offers }: { offers: boolean }) {
  const [count, set] = useState(offers ? 2 : 1)
  return (
    <div>
      <h3>{offers ? 'Compare landed costs' : 'Bill of materials'}</h3>
      {Array.from({ length: count }, (_, i) => (
        <div className="controls" key={i}>
          <label>
            {offers ? 'Vendor' : 'Item'} {i + 1}
            <input name="line" required maxLength={500} />
          </label>
          <label>
            {offers ? 'Total landed cost ₹' : 'Quantity'}
            <input
              name="value"
              type="number"
              required
              min="1"
              max="2000000000"
            />
          </label>
          <label>
            {offers ? 'Compliance, delivery & terms' : 'Specification'}
            <input name="detail" required maxLength={500} />
          </label>
          {offers && (
            <label>
              <input type="radio" required name="selected" value={i} /> Select
              vendor
            </label>
          )}
        </div>
      ))}
      <button
        type="button"
        disabled={count >= 200}
        onClick={() => set(count + 1)}
      >
        + Add line
      </button>
      {count > (offers ? 2 : 1) && (
        <button type="button" onClick={() => set(count - 1)}>
          Remove last line
        </button>
      )}
    </div>
  )
}

function Action({
  rights,
  c,
  steps,
  run,
  busy,
}: {
  rights: string[]
  c: Case
  steps: Step[]
  run: (path: string, body: object) => void
  busy: boolean
}) {
  if (!c.mine) return null
  const revise =
    !!c.gate &&
    !!c.review &&
    !c.released &&
    ['Withdrawn', 'Returned', 'Rejected', 'Approved'].includes(c.review)
  if (c.gate && !c.released && !revise)
    return (
      <div className="route">
        <strong>
          {c.gate} · {c.review || 'Approval required'}
        </strong>
        {c.review ? (
          <p>
            Check Approvals for the decision history. Release requires current
            authorization.
          </p>
        ) : !rights.includes('Submit') ? (
          <p>You do not have permission to request approval.</p>
        ) : (
          <button
            disabled={busy}
            onClick={() =>
              run('records/' + c.lead + '/submit', { version: c.leadVersion })
            }
          >
            Request approval
          </button>
        )}
      </div>
    )
  if (!rights.includes('Edit')) return null
  const i = c.step - (revise ? 1 : 0),
    [name, dept, fields] = steps[i]
  const needsOwner = !!steps[i + 1] && ![5, 7].includes(i)
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const details: Evidence = {}
    for (const [k, t] of Object.entries(fields)) {
      if (t === 'items' || t === 'offers')
        details[k] = f.getAll('line').map((x, j) => ({
          name: String(x),
          value: Number(f.getAll('value')[j]),
          detail: String(f.getAll('detail')[j]),
          selected: f.get('selected') === String(j),
        }))
      else
        details[k] = ['money', 'number'].includes(t)
          ? Number(f.get(k))
          : String(f.get(k))
    }
    run('cases/' + c.id + '/advance', {
      version: c.version,
      recipient: Number(f.get('recipient')),
      due: f.get('due') || new Date().toISOString().slice(0, 10),
      data: details,
      revise,
    })
  }
  return (
    <form onSubmit={send} className="route">
      <strong>
        {revise ? 'Revise · ' : ''}
        {dept} / {name}
      </strong>
      <div className="controls">
        {Object.entries(fields).map(([key, t]) =>
          t === 'items' || t === 'offers' ? (
            <Lines key={key} offers={t === 'offers'} />
          ) : (
            <label key={key}>
              {key}
              {t === 'money' ? ' ₹' : ''}
              <input
                name={key}
                required
                type={t === 'money' ? 'number' : t}
                min={['money', 'number'].includes(t) ? 1 : undefined}
                maxLength={500}
              />
            </label>
          ),
        )}
      </div>
      {[9, 10, 11, 16].includes(i) && (
        <p>
          Enter only this batch. The case stays here until the full balance is
          recorded.
        </p>
      )}
      <div className="controls">
        {needsOwner && (
          <label>
            Next owner · {steps[i + 1][1]}
            <select name="recipient" required defaultValue="">
              <option disabled value="">
                Select employee
              </option>
              {c.choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.team} · #{p.id}
                </option>
              ))}
            </select>
          </label>
        )}
        {steps[i + 1] && (
          <label>
            Next due date
            <input required name="due" type="date" />
          </label>
        )}
        <button
          disabled={busy || (needsOwner && !c.choices.length)}
          className="primary"
        >
          {i === steps.length - 1 ? 'Close case' : 'Save step'}
        </button>
      </div>
      {needsOwner && !c.choices.length && (
        <p>
          No active {steps[i + 1][1]} colleague in {c.branch}. Ask the MD to
          assign one.
        </p>
      )}
    </form>
  )
}

export default function Commercial({
  initialStage,
  data,
  refresh,
  search,
  branch,
}: {
  initialStage?: string
  data: Workspace
  refresh: () => Promise<void>
  search: string
  branch: string
}) {
  const [info, set] = useState<Payload>(),
    [error, fail] = useState(''),
    [busy, lock] = useState(false),
    [only, filter] = useState(false),
    [stage, setStage] = useState(initialStage || ''),
    [notice, tell] = useState('')
  const readPage = usePageRead()
  const load = async () => set(await readPage('cases'))
  useEffect(() => {
    load().catch((e) => fail(e.message))
  }, [])
  const customers = data.records.filter(
    (r) =>
      r.kind === 'Customers' &&
      r.stage === 'Active' &&
      r.branch === data.user.branch,
  )
  async function run(path: string, body: object, form?: HTMLFormElement) {
    lock(true)
    fail('')
    tell('')
    try {
      const result = await api(path, body)
      form?.reset()
      await Promise.all([refresh(), load()])
      tell(
        path === 'cases'
          ? 'Created LC-' + result.id
          : path.endsWith('/submit')
            ? 'Submitted for review.'
            : 'Case updated.',
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
      document.querySelector('main')?.scrollTo(0, 0)
      window.scrollTo(0, 0)
    }
  }
  const list =
    info?.cases.filter(
      (c) =>
        (!only || c.mine) &&
        (!branch || c.branch === branch) &&
        (!stage || (info.steps[c.step]?.[0] || 'Closed') === stage) &&
        [
          'LC-' + c.id,
          c.owner,
          c.title,
          c.customer,
          c.branch,
          info.steps[c.step]?.[0] || 'Closed',
        ]
          .join(' ')
          .toLowerCase()
          .includes(search.toLowerCase()),
    ) || []
  return (
    <div className="enterprise">
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {data.permissions['Commercial cases'].includes('Create') &&
        data.permissions.Customers?.includes('View') &&
        data.permissions.Leads?.includes('Create') &&
        data.permissions.Leads.includes('Value') &&
        data.user.department === 'Sales' && (
          <section className="card">
            <h3>Customer enquiry</h3>
            {customers.length ? (
              <form
                className="controls"
                onSubmit={(e) => {
                  e.preventDefault()
                  run(
                    'cases',
                    Object.fromEntries(new FormData(e.currentTarget)),
                    e.currentTarget,
                  )
                }}
              >
                <label>
                  Customer
                  <select name="customer">
                    {customers.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} · #{r.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Enquiry
                  <input name="title" required maxLength={150} />
                </label>
                <label>
                  Due date
                  <input required type="date" name="due" />
                </label>
                <button className="primary" disabled={busy}>
                  Open case
                </button>
              </form>
            ) : (
              <p>
                Add an active customer in your branch under Customers to open a
                case.
              </p>
            )}
          </section>
        )}
      <section className="card">
        <div className="row">
          <h3>Case register · {list.length}</h3>
          <label>
            Case stage
            <select
              value={stage}
              onChange={(event) => setStage(event.target.value)}
            >
              <option value="">All stages</option>
              {info?.steps.map(([name]) => (
                <option key={name}>{name}</option>
              ))}
              <option>Closed</option>
            </select>
          </label>
          <button onClick={() => load().catch((e) => fail(e.message))}>
            Refresh cases
          </button>
        </div>
        <p>
          Internal evidence only. Orders, invoices and payments must be executed
          separately.
        </p>
        <label>
          <input
            type="checkbox"
            checked={only}
            onChange={(e) => filter(e.target.checked)}
          />{' '}
          Assigned to me
        </label>
        {info && !list.length && (
          <div className="empty">
            {info.cases.length ? 'No matching cases' : 'No cases yet'}
          </div>
        )}
        {info &&
          list.map((c) => (
            <details key={c.id}>
              <summary>
                LC-{c.id} · {c.customer} · {c.title} ·{' '}
                {info.steps[c.step]?.[0] || 'Closed'}{' '}
                {c.review ? ' · ' + c.review : ''}
              </summary>
              <p>
                Lead #{c.lead} · {c.branch} · {c.owner}{' '}
                {c.due ? ' · Due ' + c.due : ''}
              </p>
              {c.recovery?.length > 0 && (
                <form
                  className="controls"
                  onSubmit={(e) => {
                    e.preventDefault()
                    run('cases/' + c.id + '/recover', {
                      recipient: Number(
                        new FormData(e.currentTarget).get('recipient'),
                      ),
                      version: c.version,
                    })
                  }}
                >
                  <label>
                    Replace suspended owner
                    <select name="recipient">
                      {c.recovery.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · #{p.id}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="primary" disabled={busy}>
                    Reassign
                  </button>
                </form>
              )}
              <Action
                rights={data.permissions['Commercial cases']}
                key={c.version + '-' + c.review}
                c={c}
                steps={info.steps}
                run={run}
                busy={busy}
              />
              <h3>Handoff history</h3>
              {c.events
                .slice()
                .reverse()
                .map((h, i) => (
                  <details className="event" key={i}>
                    <summary>
                      {h.action} · {h.actor} → {h.recipient}
                    </summary>
                    <p>
                      {new Date(h.at).toLocaleString('en-IN')}{' '}
                      {h.due ? ' · Due ' + h.due : ''}
                    </p>
                    {Object.entries(h.data).map(([key, v]) => (
                      <div key={key}>
                        <strong>{key}</strong>
                        {Array.isArray(v)
                          ? v.map((l) => (
                              <p key={l.name}>
                                {l.name} ·{' '}
                                {key === 'Offers' ? money(l.value) : l.value} ·{' '}
                                {l.detail} {l.selected ? ' · Selected' : ''}
                              </p>
                            ))
                          : ' · ' + v}
                      </div>
                    ))}
                  </details>
                ))}
            </details>
          ))}
      </section>
    </div>
  )
}
