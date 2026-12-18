import { useState, useEffect, useRef } from 'react'
import { api, type Workspace } from './main'
import { ChevronDown, ArrowRightLeft, CheckCircle2 } from 'lucide-react'
import './operations.css'

type Row = Record<string, any>
const controls: Record<string, string[]> = {
  Inventory: ['Receive', 'Transfer', 'Issue', 'Return'],
  Invoices: ['Invoice', 'Collect', 'Match'],
  Payroll: ['Payroll'],
  Tickets: ['Start', 'Resolve', 'Close', 'Reopen'],
  Projects: ['Handover'],
  'AMC contracts': ['Renew'],
  'FMS contracts': ['Renew'],
}
const labels: Record<string, string> = {
  Inventory: 'Stock movements',
  Invoices: 'Posting and reconciliation',
  Payroll: 'Calculate payroll',
  Tickets: 'Service desk',
  Projects: 'Customer handover',
  'AMC contracts': 'Contract renewal',
  'FMS contracts': 'Contract renewal',
}
const currency = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value)
const input = (
  name: string,
  label: string,
  type = 'text',
  required = true,
  initial?: number,
) => (
  <label>
    {label}
    <input
      name={name}
      type={type}
      min={type === 'number' ? 0 : undefined}
      required={required}
      defaultValue={initial}
      maxLength={name === 'ref' ? 180 : 60}
    />
  </label>
)
export function Operations({
  operation,
  data,
  page,
  refresh,
}: {
  operation?: string
  data: Workspace
  page: string
  refresh: () => Promise<void>
}) {
  const [open, setOpen] = useState(Boolean(operation))
  if (
    !data.company ||
    !controls[page] ||
    !data.permissions[page]?.includes(
      ['Inventory', 'Payroll', 'Invoices'].includes(page) ? 'Value' : 'Notes',
    )
  )
    return null
  return (
    <section className="card workOps">
      <button
        className="opsToggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ArrowRightLeft size={17} />
        {labels[page]}
        <ChevronDown size={16} />
      </button>
      {open && (
        <Work operation={operation} data={data} page={page} refresh={refresh} />
      )}
    </section>
  )
}
function Work({
  operation,
  data,
  page,
  refresh,
}: {
  operation?: string
  data: Workspace
  page: string
  refresh: () => Promise<void>
}) {
  const [rid, select] = useState(''),
    [state, load] = useState<Row>(),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(''),
    [message, tell] = useState(''),
    [action, choose] = useState(operation || controls[page][0]),
    [filter, find] = useState('')
  const pending = useRef({ signature: '', id: '' })
  const rows = data.records.filter(
    (r) =>
      r.kind === page &&
      r.actions.includes(
        ['Inventory', 'Payroll', 'Invoices'].includes(page) ? 'Value' : 'Notes',
      ),
  )
  const current = rows.find((r) => String(r.id) === rid)
  useEffect(() => {
    let live = true
    load(undefined)
    fail('')
    if (rid)
      api('operations/' + rid)
        .then((s) => {
          if (live) {
            load(s)
            const available = options(s)
            choose(
              operation
                ? available.includes(operation)
                  ? operation
                  : ''
                : available[0] || '',
            )
          }
        })
        .catch((e) => {
          if (live) fail(e.message)
        })
    return () => {
      live = false
    }
  }, [rid, current?.version])
  function options(s: Row) {
    if (page === 'Tickets')
      return (
        (
          {
            Open: ['Start'],
            'In progress': ['Resolve'],
            Resolved: ['Close', 'Reopen'],
            Closed: ['Reopen'],
          } as Record<string, string[]>
        )[s.stage] || []
      )
    if (page === 'Invoices')
      return s.events.length
        ? s.outstanding
          ? ['Collect', 'Match']
          : ['Match']
        : ['Invoice']
    if (page === 'Payroll' && s.events.length) return []
    if (s.stage === 'Renewed' || s.stage === 'Completed') return []
    return controls[page]
  }
  const canPost =
    current?.actions.includes('Edit') &&
    (page !== 'Payroll' || current.actions.includes('Approve')) &&
    (!page.endsWith('contracts') || current.actions.includes('Create'))
  const events: Row[] = state?.events || []
  const originals = events.filter(
    (e) =>
      e.action === (action === 'Match' ? 'Collect' : 'Issue') &&
      !events.some((x) => x.detail.original === e.request),
  )
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!state || busy) return
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    const signature = JSON.stringify([rid, state.version, action, fields])
    if (pending.current.signature !== signature)
      pending.current = { signature, id: crypto.randomUUID() }
    setBusy(true)
    fail('')
    tell('')
    try {
      await api('operations/' + rid, {
        request: pending.current.id,
        version: state.version,
        action,
        ...fields,
      })
      load(undefined)
      await refresh()
      tell(action + ' saved.')
    } catch (err) {
      fail((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="opsBody">
      <div className="opsGrid">
        <label>
          Find record
          <input
            value={filter}
            onChange={(e) => find(e.target.value)}
            placeholder="Name or number"
          />
        </label>
        <label>
          Record
          <select
            disabled={busy}
            value={rid}
            onChange={(e) => {
              tell('')
              select(e.target.value)
            }}
          >
            <option value="">Choose a record</option>
            {rows
              .filter(
                (r) =>
                  String(r.id) === rid ||
                  (r.title + ' ' + r.id)
                    .toLowerCase()
                    .includes(filter.toLowerCase()),
              )
              .map((r) => (
                <option key={r.id} value={r.id}>
                  #{r.id} · {r.title} · {r.stage}
                </option>
              ))}
          </select>
        </label>
      </div>
      {!rows.length && <p>Create a record to get started.</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p role="status">
          <CheckCircle2 size={15} /> {message}
        </p>
      )}
      {rid && state && current && (
        <>
          <div className="opsSummary">
            <b>{state.stage}</b>
            {page === 'Inventory' && (
              <>
                <span>{state.units} units on hand</span>
                <strong>{currency(state.value)} stock value</strong>
              </>
            )}
            {page === 'Invoices' && (
              <>
                <span>Invoice {currency(current.amount)}</span>
                <strong>Outstanding {currency(state.outstanding)}</strong>
              </>
            )}
            {page === 'Tickets' && (
              <span>
                {state.escalated ? 'Escalated · ' : ''}24-hour target ·{' '}
                {new Date(state.deadline).toLocaleString()}
              </span>
            )}
          </div>
          {state.bins?.map((b: Row) => (
            <div className="opsEntry" key={b.site + '/' + b.serial}>
              <b>
                {b.site} {b.serial}
              </b>
              <span>{b.units} units</span>
              <span>{currency(b.value)}</span>
            </div>
          ))}
          {operation && !action && (
            <p>This record is not eligible for {operation.toLowerCase()}.</p>
          )}
          {canPost && action && (
            <form
              key={rid + '/' + action + '/' + state.version}
              onSubmit={submit}
            >
              <fieldset disabled={busy} className="opsGrid">
                <label>
                  Action
                  <select
                    value={action}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {options(state).map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                {page === 'Inventory' && (
                  <>
                    {input('site', 'Warehouse')}
                    {action === 'Transfer' &&
                      input('destination', 'Destination')}
                    {input('units', 'Units', 'number', true, 1)}
                    {input('serial', 'Serial number (optional)', 'text', false)}
                    {action === 'Receive' &&
                      input('amount', 'Unit cost (INR)', 'number')}
                  </>
                )}
                {['Match', 'Return'].includes(action) && (
                  <label>
                    Original entry
                    <select name="original" required defaultValue="">
                      <option value="">Select an entry</option>
                      {originals.map((e) => (
                        <option key={e.request} value={e.request}>
                          {e.ref} · {currency(e.amount)} {e.detail.serial}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {['Collect', 'Match'].includes(action) &&
                  input('amount', 'Amount (INR)', 'number')}
                {action === 'Renew' && input('ends', 'New expiry', 'date')}
                {action === 'Payroll' && (
                  <>
                    <label>
                      Employee
                      <select name="employee" required defaultValue="">
                        <option value="">Select an employee</option>
                        {data.staff
                          .filter(
                            (u) =>
                              ![
                                'Customer',
                                'Vendor',
                                'Company CRM Administrator',
                              ].includes(u.role),
                          )
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} · #{u.id}
                            </option>
                          ))}
                      </select>
                    </label>
                    {input('month', 'Completed month', 'month')}
                    {input('amount', 'Hourly pay (INR)', 'number')}
                    {input(
                      'regular',
                      'Regular hours limit',
                      'number',
                      true,
                      160,
                    )}
                    {input(
                      'overtime',
                      'Overtime rate (INR/hr)',
                      'number',
                      true,
                      0,
                    )}
                    {input('allowance', 'Allowances (INR)', 'number', true, 0)}
                    {input('deduction', 'Deductions (INR)', 'number', true, 0)}
                  </>
                )}
                {input(
                  'ref',
                  action === 'Match'
                    ? 'Bank statement reference'
                    : action === 'Handover'
                      ? 'Acceptance reference'
                      : page === 'Tickets'
                        ? 'Service update'
                        : 'Reference',
                )}
                <button className="primary" disabled={busy}>
                  {action === 'Invoice'
                    ? 'Post invoice'
                    : action === 'Payroll'
                      ? 'Process payroll'
                      : action}
                </button>
              </fieldset>
              {action === 'Payroll' && (
                <p>
                  Uses completed attendance hours in India. Enter approved
                  deductions manually. Processing creates a payslip and payroll
                  liability.
                </p>
              )}
              {['Inventory', 'Invoices', 'Payroll'].includes(page) && (
                <small>
                  Posting locks the original record against direct edits.
                </small>
              )}
            </form>
          )}
          {!!events.length && <h3>Transaction history</h3>}
          {events
            .slice()
            .reverse()
            .map((e) => (
              <div className="opsEntry" key={e.request}>
                <small>{new Date(e.at).toLocaleString()}</small>
                <b>
                  {e.action} · {e.detail.reference || e.ref}
                </b>
                {e.detail.site && (
                  <span>
                    {e.detail.units} × {e.detail.site} {e.detail.serial}{' '}
                    {e.detail.destination && ' → ' + e.detail.destination}
                  </span>
                )}
                {e.detail.employee && (
                  <span>
                    {e.detail.name} · {e.detail.month} · {e.detail.hours} hrs ·
                    Gross {currency(e.detail.gross)} · Net{' '}
                    {currency(e.detail.net)}
                  </span>
                )}
                {e.detail.stars && <span>{e.detail.stars} / 5</span>}
                {e.detail.renewal && (
                  <span>
                    New contract #{e.detail.renewal} · {e.detail.expires}
                  </span>
                )}
                {e.debit && (
                  <span>
                    Debit {e.debit} · Credit {e.credit}
                  </span>
                )}
                {e.amount > 0 && <strong>{currency(e.amount)}</strong>}
              </div>
            ))}
        </>
      )}
    </div>
  )
}
async function downloadPayslip(s: Row) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF()
  const inr = (amount: number) => 'INR ' + Number(amount || 0).toFixed(2)
  pdf.setFontSize(20)
  pdf.text('Salary slip', 20, 24)
  pdf.setFontSize(12)
  const lines = [
    String(s.name),
    'Payroll month: ' + s.month,
    'Regular hours: ' + s.hours + ' | Overtime hours: ' + s.overtimeHours,
    'Regular rate: ' + inr(s.rate) + '/hour',
    'Overtime rate: ' + inr(s.overtimeRate) + '/hour',
    'Allowances: ' + inr(s.allowance),
    'Gross earnings: ' + inr(s.gross),
    'Recorded deductions: ' + inr(s.deduction),
    'Net pay: ' + inr(s.net),
  ]
  lines.forEach((line, index) =>
    pdf.text(String(line), 20, 43 + index * 10, { maxWidth: 167 }),
  )
  pdf.save('payslip-' + String(s.month).replace(/[^0-9-]/g, '') + '.pdf')
}

export function Slips() {
  const [rows, set] = useState<Row[]>(),
    [error, fail] = useState('')
  useEffect(() => {
    api('mobile/payslips')
      .then(set)
      .catch((e) => fail(e.message))
  }, [])
  return (
    <section className="card">
      <h3>My payslips</h3>
      {error && <p role="alert">{error}</p>}
      {rows?.length === 0 && <small>No payslips issued.</small>}
      {rows?.map((s) => (
        <details key={s.month}>
          <summary>
            {s.month} · Net {currency(s.net)}
          </summary>
          <div className="opsEntry">
            <b>{s.name}</b>
            <span>
              {s.hours} hours including {s.overtimeHours} overtime
            </span>
            <span>
              Regular {currency(s.rate)}/hr · Overtime{' '}
              {currency(s.overtimeRate)}/hr
            </span>
            <span>
              Allowances {currency(s.allowance)} · Gross {currency(s.gross)} ·
              Deductions {currency(s.deduction)}
            </span>
            <button
              type="button"
              onClick={() =>
                downloadPayslip(s).catch((error: Error) => fail(error.message))
              }
            >
              Download salary slip PDF
            </button>
          </div>
        </details>
      ))}
    </section>
  )
}
export function TicketFeedback({
  row,
  refresh,
}: {
  row: Workspace['records'][number]
  refresh: () => Promise<void>
}) {
  const [stars, rate] = useState('5'),
    [error, fail] = useState(''),
    [busy, setBusy] = useState(false)
  async function send(action: string) {
    setBusy(true)
    fail('')
    try {
      await api('portal/ticket/' + row.id, {
        action,
        request: crypto.randomUUID(),
        ref:
          action === 'Rate'
            ? 'Customer rating'
            : 'Customer requested more help',
        version: row.version,
        units: Number(stars),
      })
      await refresh()
      fail(
        action === 'Rate' ? 'Thank you for your feedback.' : 'Ticket reopened.',
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="opsSummary">
      <select
        aria-label="Satisfaction"
        value={stars}
        onChange={(e) => rate(e.target.value)}
      >
        {[5, 4, 3, 2, 1].map((k) => (
          <option key={k} value={k}>
            {k} / 5
          </option>
        ))}
      </select>
      <button disabled={busy} onClick={() => send('Rate')}>
        Rate
      </button>
      <button disabled={busy} onClick={() => send('Reopen')}>
        Reopen
      </button>
      <small role="status">{error}</small>
    </div>
  )
}
