import { PortalShell, PageActions } from './WorkspaceNavigation'
import { useEffect, useRef, useState, ReactNode } from 'react'
import { api } from './main'
import { DisplayTools } from './Tenants'
import {
  LayoutDashboard,
  Building2,
  KeyRound,
  Mail,
  ShieldCheck,
  History,
  Users,
  Settings,
  Database,
  Plus,
  RefreshCw,
  LogOut,
  Activity,
  ArrowLeft,
  Eye,
  EyeOff,
  ChevronRight,
  Send,
} from 'lucide-react'
import './platform.css'
type Row = Record<string, any>
type Run = (
  url: string,
  body?: Row,
  method?: string,
  message?: string,
) => Promise<any>
const today = () => new Date().toISOString().slice(0, 10)
const later = (days: number) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
const when = (d: string) => (d ? new Date(d).toLocaleString('en-IN') : '—')
const label = (k: string) =>
  k
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase())
import { menuInventory } from './menuRegistry'
import { MenuDirectory } from './MenuDirectory'

const menu = {
  Dashboard: LayoutDashboard,
  Organizations: Building2,
  'License Manager': KeyRound,
  'Subscription plans': Settings,
  'Users & sessions': Users,
  'Email Manager': Mail,
  'Security & Audit': ShieldCheck,
  'Backup & recovery': Database,
  Settings: Settings,
  'My Profile': Users,
  Invitations: Send,
  'Menu directory': LayoutDashboard,
  'System health': Activity,
}
const kinds = [
  'Trial',
  'Monthly',
  'Quarterly',
  'Half-yearly',
  'Annual',
  'Multi-year',
  'Lifetime',
  'Custom',
]
function Grid({
  rows,
  cols,
  action,
}: {
  rows: Row[]
  cols: string[]
  action?: (r: Row) => ReactNode
}) {
  const [by, sort] = useState(''),
    [desc, flip] = useState(false),
    [page, set] = useState(0)
  const max = Math.max(0, Math.ceil(rows.length / 12) - 1),
    n = Math.min(page, max)
  const ordered = by
    ? [...rows].sort(
        (a, b) =>
          String(a[by] ?? '').localeCompare(String(b[by] ?? ''), undefined, {
            numeric: true,
          }) * (desc ? -1 : 1),
      )
    : rows
  if (!rows.length) return <p className="pEmpty">No matching entries</p>
  return (
    <>
      <div className="pScroll">
        <table>
          <thead>
            <tr>
              {cols.map((k) => (
                <th key={k}>
                  <button
                    onClick={() => {
                      sort(k)
                      flip(k === by && !desc)
                      set(0)
                    }}
                  >
                    {label(k)} {by === k ? (desc ? '↓' : '↑') : '↕'}
                  </button>
                </th>
              ))}
              {action && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {ordered.slice(n * 12, n * 12 + 12).map((r, i) => (
              <tr key={r.id || i}>
                {cols.map((k) => (
                  <td key={k}>
                    {['status', 'state', 'result'].includes(k) ? (
                      <span className="pBadge" data-v={r[k]}>
                        {r[k]}
                      </span>
                    ) : [
                        'at',
                        'created',
                        'sent',
                        'due',
                        'verified',
                        'updated',
                      ].includes(k) ? (
                      when(r[k])
                    ) : Array.isArray(r[k]) ? (
                      r[k].join(', ')
                    ) : (
                      String(r[k] ?? '—')
                    )}
                  </td>
                ))}
                {action && <td>{action(r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pBar">
        <small>
          {n * 12 + 1}–{Math.min(rows.length, n * 12 + 12)} of {rows.length}
        </small>
        {max > 0 && (
          <>
            <button disabled={!n} onClick={() => set(n - 1)}>
              Previous
            </button>
            <button disabled={n === max} onClick={() => set(n + 1)}>
              Next
            </button>
          </>
        )}
      </div>
    </>
  )
}
function Info({ row }: { row: Row }) {
  return (
    <dl className="pInfo">
      {Object.entries(row)
        .filter(([k, v]) => k !== 'logo' && typeof v !== 'object')
        .map(([k, v]) => (
          <div key={k}>
            <dt>{label(k)}</dt>
            <dd>{String(v) || '—'}</dd>
          </div>
        ))}
    </dl>
  )
}
function Checks({
  items,
  selected,
  change,
}: {
  items: string[]
  selected: string[]
  change: (v: string[]) => void
}) {
  return (
    <div className="pChecks">
      {items.map((k) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={selected.includes(k)}
            onChange={(e) =>
              change(
                e.target.checked
                  ? [...selected, k]
                  : selected.filter((x) => x !== k),
              )
            }
          />
          {k}
        </label>
      ))}
    </div>
  )
}
const groups = [
  {
    legal: 'Organization name',
    code: 'Organization code',
    type: 'Business type',
    industry: 'Industry',
    registration: 'Registration number',
    gst: 'GST number',
    pan: 'PAN number',
    website: 'Website URL',
    description: 'Description',
  },
  {
    registered: 'Registered address',
    line1: 'Address line 1',
    line2: 'Address line 2',
    country: 'Country',
    state: 'State',
    district: 'District',
    city: 'City',
    postal: 'PIN code',
    official: 'Organization email',
    phone: 'Organization phone',
    contact: 'Contact person',
    mobile: 'Contact mobile',
  },
  {
    first: 'First name',
    last: 'Last name',
    adminMobile: 'Administrator mobile',
    username: 'Username',
    designation: 'Designation',
  },
] as Record<string, string>[]
const terms = (p: Row) => ({
  plan: p.code,
  kind: p.code === 'FREE_TRIAL' ? 'Trial' : 'Annual',
  starts: today(),
  ends: later((p.code === 'FREE_TRIAL' ? p.trial : p.days) - 1),
  seats: p.seats,
  branches: p.branches,
  storage: p.storage,
  modules: p.modules,
  renew: false,
  remarks: '',
})
function LicenseForm({
  v,
  plans,
  set,
}: {
  v: Row
  plans: Row[]
  set: (v: Row) => void
}) {
  const put = (k: string, value: any) => set({ ...v, [k]: value })
  const plan = plans.find((p) => p.code === v.plan)
  return (
    <div className="pFields">
      <label>
        Subscription plan
        <select
          required
          value={v.plan}
          onChange={(e) =>
            set(terms(plans.find((p) => p.code === e.target.value)!))
          }
        >
          <option value="">Select plan</option>
          {plans
            .filter((p) => p.status === 'Active')
            .map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
      <label>
        License type
        <select
          value={v.kind}
          onChange={(e) => {
            const k = e.target.value
            const days: Record<string, number> = {
              Trial: plan?.trial || 14,
              Monthly: 30,
              Quarterly: 90,
              'Half-yearly': 182,
              Annual: 365,
            }
            set({
              ...v,
              kind: k,
              ends:
                k === 'Lifetime'
                  ? null
                  : later((days[k] || plan?.days || 365) - 1),
            })
          }}
        >
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {['starts', 'ends'].map((k) =>
        k === 'ends' && v.kind === 'Lifetime' ? null : (
          <label key={k}>
            {k === 'starts' ? 'Start date' : 'Expiry date'}
            <input
              type="date"
              required
              value={v[k] || ''}
              onChange={(e) => put(k, e.target.value)}
            />
          </label>
        ),
      )}
      {Object.entries({
        seats: 'Maximum users',
        branches: 'Maximum branches',
        storage: 'Storage (MB)',
      }).map(([k, l]) => (
        <label key={k}>
          {l}
          <input
            type="number"
            min="1"
            max={plan?.[k]}
            required
            value={v[k] || ''}
            onChange={(e) => put(k, +e.target.value)}
          />
        </label>
      ))}
      <label>
        License remarks
        <input
          maxLength={800}
          value={v.remarks}
          onChange={(e) => put('remarks', e.target.value)}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={v.renew}
          onChange={(e) => put('renew', e.target.checked)}
        />{' '}
        Prefer automatic renewal
      </label>
    </div>
  )
}
function Create({
  data,
  draft,
  run,
  done,
}: {
  data: Row
  draft?: Row
  run: Run
  done: (id: string) => void
}) {
  const plans: Row[] = data.plans
  const [form, set] = useState<Row>(
    () =>
      draft?.data || {
        requestId: crypto.randomUUID(),
        email: '',
        profile: {},
        license: terms(
          plans.find((p) => p.code === 'CUSTOM' && p.status === 'Active') ||
            plans.find((p) => p.status === 'Active') ||
            {},
        ),
      },
  )
  const [step, go] = useState(0),
    [err, fail] = useState('')
  const p = form.profile,
    v = form.license
  const change = (k: string, val: string) =>
    set((old) => ({ ...old, profile: { ...old.profile, [k]: val } }))
  const steps = [
    'Company',
    'Contact',
    'Administrator',
    'Subscription',
    'Modules',
    'Review',
  ]
  const create = async (send: boolean) => {
    const r = await run(
      'organizations',
      { ...form, send },
      'POST',
      send
        ? 'Organization created. Activation email queued.'
        : 'Organization created. Use Resend activation when ready.',
    )
    if (r) done(r.id)
  }
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        if (step === 0 && !p.logo) return fail('Upload a company logo.')
        if (step === 4 && !v.modules.length)
          return fail('Choose at least one module.')
        fail('')
        if (step < 5) go(step + 1)
        else create(true)
      }}
    >
      <div className="pSteps">
        {steps.map((s, i) => (
          <b key={s} aria-current={i === step ? 'step' : undefined}>
            {i + 1} · {s}
          </b>
        ))}
      </div>
      <h3>{steps[step]}</h3>
      {step <= 2 && (
        <div className="pFields">
          {Object.entries(groups[step]).map(([k, l]) => (
            <label key={k}>
              {l}
              {['line2', 'username'].includes(k) ? ' (optional)' : ''}
              <input
                required={!['line2', 'username'].includes(k)}
                maxLength={k === 'description' ? 500 : 100}
                name={k}
                pattern={
                  k === 'code' ? '[a-zA-Z][a-zA-Z0-9\\-]{2,39}' : undefined
                }
                type={
                  k === 'official' ? 'email' : k === 'website' ? 'url' : 'text'
                }
                value={p[k] || ''}
                onChange={(e) => change(k, e.target.value)}
              />
            </label>
          ))}
          {step === 0 && (
            <>
              <label>
                Organization logo · up to 500 KB
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    if (file.size > 500000) return fail('Logo exceeds 500 KB.')
                    const reader = new FileReader()
                    reader.onload = () => change('logo', String(reader.result))
                    reader.readAsDataURL(file)
                  }}
                />
              </label>
              {p.logo && (
                <img width="60" alt="Organization logo" src={p.logo} />
              )}
              <p>The platform assigns the organization ID on creation.</p>
            </>
          )}
          {step === 2 && (
            <>
              <label>
                Administrator email
                <input
                  type="email"
                  required
                  name="email"
                  value={form.email}
                  onChange={(e) => set({ ...form, email: e.target.value })}
                />
              </label>
              <label>
                Administrator role
                <input readOnly value="Company CRM Administrator" />
              </label>
            </>
          )}
        </div>
      )}
      {step === 3 && (
        <LicenseForm
          v={v}
          plans={plans}
          set={(license) => set({ ...form, license })}
        />
      )}
      {step === 4 && (
        <Checks
          items={plans.find((x) => x.code === v.plan)?.modules || []}
          selected={v.modules || []}
          change={(modules) => set({ ...form, license: { ...v, modules } })}
        />
      )}
      {step === 5 && (
        <>
          <Info
            row={{
              ...p,
              email: form.email,
              ...v,
              modules: v.modules.join(', '),
            }}
          />
          <p>
            The administrator sets a password during activation. An activation
            key expires in 24 hours.
          </p>
        </>
      )}
      {err && <p role="alert">{err}</p>}
      <div className="pBar">
        {step > 0 && (
          <button type="button" onClick={() => go(step - 1)}>
            Previous
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            run(
              'platform/drafts',
              { id: form.requestId, data: form },
              'PUT',
              'Draft saved.',
            )
          }
        >
          Save draft
        </button>
        {step === 5 && (
          <button type="button" onClick={() => create(false)}>
            Create organization
          </button>
        )}
        <button className="primary">
          {step === 5 ? 'Create & send activation email' : 'Continue'}
          <ChevronRight size={15} />
        </button>
      </div>
    </form>
  )
}
function Email({ d, run }: { d: Row; run: Run }) {
  const [show, toggle] = useState(false),
    [password, set] = useState(''),
    [tab, select] = useState('Configuration'),
    [history, load] = useState<Row[]>([])
  const s = d.email
  return (
    <>
      <div className="pBar">
        {['Configuration', 'Queue', 'Delivery history'].map((x) => (
          <button
            key={x}
            aria-pressed={tab === x}
            onClick={async () => {
              select(x)
              if (x === 'Delivery history')
                load((await run('email/history')) || [])
            }}
          >
            {x}
          </button>
        ))}
      </div>
      {tab === 'Configuration' ? (
        <div className="card pEmail">
          <h2>Email configuration</h2>
          <p>Centralized system email service</p>
          <div className="pPair">
            <div>
              SMTP configuration<strong>Preconfigured</strong>
            </div>
            <div>
              Connection status
              <strong>
                {s.configured ? s.result || 'Not tested' : 'Password required'}
              </strong>
            </div>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (location.protocol !== 'https:') return
              if (
                await run(
                  'email/configuration/password',
                  { password },
                  'PUT',
                  'Email configuration saved successfully.',
                )
              )
                set('')
            }}
          >
            <label>
              Mail Password *
              <div className="pass">
                <input
                  name="mailPassword"
                  disabled={location.protocol !== 'https:'}
                  type={show ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Enter Gmail App Password"
                  value={password}
                  onChange={(e) => set(e.target.value)}
                />
                <button
                  type="button"
                  disabled={location.protocol !== 'https:'}
                  aria-label="Toggle password visibility"
                  onClick={() => toggle(!show)}
                >
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>
            <small>Enter your 16-character Gmail App Password.</small>
            <div className="pBar">
              <button
                type="button"
                disabled={location.protocol !== 'https:'}
                onClick={() =>
                  run(
                    'email/test-connection',
                    password ? { password } : {},
                    'POST',
                    'Connection test completed. Check the status above.',
                  )
                }
              >
                Test connection
              </button>
              <button
                className="primary"
                disabled={location.protocol !== 'https:'}
              >
                {s.configured ? 'Update password' : 'Save configuration'}
              </button>
            </div>
          </form>
          <div className="pNote">
            <b>Secure configuration</b>
            <p>
              All SMTP settings are preconfigured. Only your app password is
              required.
            </p>
            {location.protocol !== 'https:' && (
              <p>Use the HTTPS console to save or test a password.</p>
            )}
          </div>
          <p>
            Last test · {when(s.tested)}
            <br />
            Last successful send · {when(s.last_sent)}
          </p>
          <div className="pBar">
            <button
              disabled={!s.configured}
              onClick={() =>
                confirm('Change email service availability?') &&
                run(
                  'email/configuration/service',
                  { enabled: !s.enabled },
                  'PUT',
                )
              }
            >
              {s.enabled ? 'Disable' : 'Enable'} email service
            </button>
            <button
              disabled={!s.enabled}
              onClick={() =>
                confirm('Queue a test email to the platform mailbox?') &&
                run('email/send-test', {}, 'POST', 'Test email queued.')
              }
            >
              Send test email
            </button>
          </div>
        </div>
      ) : tab === 'Queue' ? (
        <Grid
          rows={d.queue}
          cols={[
            'id',
            'code',
            'kind',
            'state',
            'attempts',
            'created',
            'due',
            'reason',
          ]}
          action={(r) =>
            ['Retrying', 'Failed', 'Pending'].includes(r.state) && (
              <button
                onClick={() =>
                  confirm('Retry this email?') &&
                  run('email/queue/' + r.id + '/retry', {})
                }
              >
                Retry
              </button>
            )
          }
        />
      ) : (
        <Grid rows={history} cols={['job', 'at', 'result', 'reason']} />
      )}
    </>
  )
}

export function Activate({
  done,
  back,
}: {
  done: (code: string) => void
  back: () => void
}) {
  const [resetLink] = useState(() => /^#reset(\/|$)/.test(location.hash))
  const [token, set] = useState(() => location.hash.split('/')[1] || ''),
    [info, load] = useState<Row>(),
    [err, fail] = useState(''),
    [busy, lock] = useState(false),
    [pw, put] = useState('')
  useEffect(() => {
    history.replaceState(null, '', location.pathname + location.search)
  }, [])
  const resetting = info ? info.purpose === 'Reset' : resetLink
  return (
    <div className="portal entry">
      <section className="signColumn">
        <div className="signTop">
          <b>LAYA CRM</b>
          <DisplayTools />
        </div>
        <div className="signin">
          <h1>{resetting ? 'Reset password' : 'Activate organization'}</h1>
          {info ? (
            <p>
              {info.name} · {info.code}
              <br />
              {info.admin} · {info.email}
            </p>
          ) : resetting ? (
            <p>
              Verify the single-use key in your reset email. It expires after 30
              minutes.
            </p>
          ) : (
            <p>Use the single-use key from your organization email.</p>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              lock(true)
              fail('')
              try {
                if (!info) load(await api('activation/validate', { token }))
                else {
                  const form = new FormData(e.currentTarget)
                  if (pw !== form.get('confirm'))
                    throw Error('Passwords must match.')
                  const r = await api('activation/activate', {
                    token,
                    password: pw,
                    confirm: pw,
                    accept: true,
                    code: info.code,
                  })
                  done(r.code)
                }
              } catch (e) {
                fail((e as Error).message)
              } finally {
                lock(false)
              }
            }}
          >
            <label>
              {resetting ? 'Password reset key' : 'Activation or reset key'}
              <input
                required
                type="password"
                autoComplete="off"
                value={token}
                onChange={(e) => {
                  set(e.target.value.trim())
                  load(undefined)
                  fail('')
                }}
              />
            </label>
            {info && (
              <>
                <label>
                  Create password
                  <input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={info.minimum}
                    maxLength={256}
                    value={pw}
                    onChange={(e) => put(e.target.value)}
                  />
                </label>
                <small>
                  Minimum {info.minimum} characters ·{' '}
                  {pw.length < info.minimum
                    ? 'Too short'
                    : pw.length > 15 && /[^a-z]/i.test(pw)
                      ? 'Strong'
                      : 'Minimum met'}
                </small>
                <label>
                  Confirm password
                  <input
                    type="password"
                    autoComplete="new-password"
                    name="confirm"
                    required
                  />
                </label>
                <label>
                  <input type="checkbox" required /> I accept the terms of use
                  for this organization.
                </label>
                <details>
                  <summary>Terms of use</summary>Access only authorized
                  workspaces, keep your credentials private and follow company
                  policies.
                </details>
              </>
            )}
            {err && (
              <div className="error" role="alert">
                {err}
              </div>
            )}
            <button className="primary" disabled={busy}>
              {!info
                ? 'Verify key'
                : info.purpose === 'Reset'
                  ? 'Update password'
                  : 'Activate organization'}
            </button>
          </form>
          <div className="entryLinks">
            <button onClick={back}>Back to sign in</button>
          </div>
        </div>
      </section>
      <div className="cover" />
    </div>
  )
}
export function Authenticator() {
  const [seed, set] = useState(''),
    [msg, tell] = useState('')
  return (
    <details>
      <summary>Set up authenticator</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          try {
            const r = await api(
              'security/authenticator',
              Object.fromEntries(new FormData(e.currentTarget)),
            )
            set(r.setup || '')
            tell(
              r.enabled
                ? 'Authenticator enabled.'
                : 'Enter this setup key in your authenticator app.',
            )
          } catch (e) {
            tell((e as Error).message)
          }
        }}
      >
        <label>
          Current password
          <input name="password" type="password" required />
        </label>
        {msg && <p>{msg}</p>}
        {seed && (
          <>
            <code>{seed}</code>
            <label>
              Authentication code
              <input name="otp" required />
            </label>
          </>
        )}
        <button>{seed ? 'Confirm' : 'Set up'}</button>
      </form>
    </details>
  )
}
const eventCols = [
  'at',
  'action',
  'actor',
  'result',
  'resource',
  'summary',
  'ip',
  'request_id',
]
function Detail({
  r,
  data,
  run,
  open,
}: {
  r: Row
  data: Row
  run: Run
  open: (id: string) => void
}) {
  const [tab, go] = useState('Overview'),
    [v, edit] = useState<Row>(() =>
      Object.fromEntries(Object.keys(terms({})).map((k) => [k, r[k]])),
    )
  const change = async (path: string, body: Row = {}, method = 'POST') => {
    if (!confirm('Confirm ' + path.split('/').pop() + ' for ' + r.name + '?'))
      return
    const result = await run(path, body, method)
    if (result) open(r.id)
  }
  const org = 'organizations/' + r.id,
    license = 'licenses/' + r.id
  return (
    <div className="card">
      <h2>
        {r.name} <span className="pBadge">{r.status}</span>
      </h2>
      <p>
        {r.code} · {r.id}
      </p>
      <div className="pBar">
        {[
          'Overview',
          'Profile',
          'Users',
          'Roles',
          'Branches',
          'License',
          'Email',
          'Activity',
          'Backup',
        ].map((x) => (
          <button key={x} aria-pressed={tab === x} onClick={() => go(x)}>
            {x}
          </button>
        ))}
      </div>
      {tab === 'Overview' && (
        <>
          <Info
            row={{
              admin: r.admin,
              email: r.email,
              users: r.users,
              plan: r.plan,
              starts: r.starts,
              expires: r.ends || 'Lifetime',
              activated: r.activated || 'Pending',
              storageUsedBytes: r.usage,
              allowedMB: r.storage,
              modules: r.modules.join(', '),
              created: r.created,
            }}
          />
          <div className="pBar">
            {r.status === 'Pending Activation' && (
              <button onClick={() => change(org + '/resend-activation')}>
                Regenerate & resend activation
              </button>
            )}
            {r.lifecycle === 'Suspended' ? (
              <button onClick={() => change(org + '/reactivate')}>
                Reactivate
              </button>
            ) : (
              r.lifecycle === 'Active' && (
                <button
                  onClick={() => {
                    const reason = prompt('Reason for suspension')
                    if (reason) change(org + '/suspend', { reason })
                  }}
                >
                  Suspend
                </button>
              )
            )}
            {r.lifecycle !== 'Archived' && (
              <button onClick={() => change(org + '/archive')}>Archive</button>
            )}
          </div>
        </>
      )}
      {tab === 'Profile' && (
        <>
          <Info row={r.settings.profile} />
          <button
            onClick={() => {
              const name = prompt('Organization display name', r.name)
              if (name) change(org, { name }, 'PATCH')
            }}
          >
            Edit display name
          </button>
        </>
      )}
      {tab === 'Users' && (
        <Grid
          rows={r.people}
          cols={[
            'name',
            'email',
            'role',
            'branch',
            'department',
            'active',
            'session_until',
          ]}
          action={(u) =>
            u.session_until && (
              <button
                onClick={() => change(org + '/users/' + u.id + '/logout')}
              >
                Revoke sessions
              </button>
            )
          }
        />
      )}
      {tab === 'Roles' && (
        <>
          <Grid rows={r.people} cols={['name', 'role', 'department']} />
          {r.roles.map((x: Row) => (
            <details key={x.code}>
              <summary>{x.code}</summary>
              <Info
                row={{ ...x.config, grants: JSON.stringify(x.config.matrix) }}
              />
            </details>
          ))}
        </>
      )}
      {tab === 'Branches' && (
        <Grid rows={r.settings.branches} cols={['name', 'code']} />
      )}
      {tab === 'License' && (
        <>
          <Info
            row={{
              licenseId: r.license_id,
              state: r.state,
              plan: r.plan,
              usage: r.users + ' / ' + r.seats,
              expires: r.ends || 'Lifetime',
            }}
          />
          <form
            onSubmit={(e) => {
              e.preventDefault()
              change(license + '/renew', { ...v, version: r.version })
            }}
          >
            <LicenseForm v={v} plans={data.plans} set={edit} />
            <h3>Module permissions</h3>
            <Checks
              items={
                data.plans.find((p: Row) => p.code === v.plan)?.modules || []
              }
              selected={v.modules}
              change={(modules) => edit({ ...v, modules })}
            />
            <div className="pBar">
              <button className="primary" disabled={r.state === 'Revoked'}>
                Renew or update license
              </button>
            </div>
          </form>
          {r.state !== 'Revoked' && (
            <div className="pBar">
              <button
                onClick={() =>
                  change(
                    license +
                      (r.state === 'Active' ? '/suspend' : '/reactivate'),
                  )
                }
              >
                {r.state === 'Active' ? 'Suspend' : 'Reactivate'} license
              </button>
              <button onClick={() => change(license + '/revoke')}>
                Revoke license
              </button>
            </div>
          )}
        </>
      )}
      {tab === 'Email' && (
        <Grid
          rows={data.queue.filter((q: Row) => q.code === r.code)}
          cols={['kind', 'created', 'state', 'attempts', 'reason']}
        />
      )}
      {tab === 'Activity' && (
        <>
          <Grid rows={r.audit} cols={eventCols} />
          <h3>Workspace activity</h3>
          <Grid rows={r.businessEvents} cols={['at', 'actor', 'action']} />
        </>
      )}
      {tab === 'Backup' && (
        <>
          <button onClick={() => change(org + '/backup')}>
            Back up organization
          </button>
          <Grid
            rows={data.backups.filter((x: Row) => x.tenant === r.id)}
            cols={['created', 'size', 'status']}
          />
        </>
      )}
    </div>
  )
}
function Plans({ d, run }: { d: Row; run: Run }) {
  const [item, select] = useState<Row>()
  const blank = {
    ...d.plans.find((p: Row) => p.code === 'CUSTOM'),
    code: '',
    name: '',
    status: 'Inactive',
  }
  if (!item)
    return (
      <div className="card">
        <button className="primary" onClick={() => select(blank)}>
          New plan
        </button>
        <Grid
          rows={d.plans}
          cols={[
            'name',
            'code',
            'seats',
            'branches',
            'storage',
            'days',
            'status',
          ]}
          action={(r) =>
            r.code !== 'LEGACY' && (
              <button onClick={() => select(r)}>Edit</button>
            )
          }
        />
      </div>
    )
  return (
    <form
      className="card"
      onSubmit={async (e) => {
        e.preventDefault()
        if (
          confirm('Save this plan for future subscriptions and renewals?') &&
          (await run('platform/plans', item, 'PUT'))
        )
          select(undefined)
      }}
    >
      <div className="pFields">
        {Object.keys(blank)
          .filter((k) => !['status', 'modules', 'restrictions'].includes(k))
          .map((k) => (
            <label key={k}>
              {label(k)}
              {k === 'storage' ? ' (MB)' : ''}
              <input
                type={typeof blank[k] === 'number' ? 'number' : 'text'}
                required={!['support', 'description'].includes(k)}
                min="0"
                step="any"
                value={item[k]}
                onChange={(e) =>
                  select({
                    ...item,
                    [k]:
                      typeof blank[k] === 'number'
                        ? +e.target.value
                        : e.target.value,
                  })
                }
              />
            </label>
          ))}
        <label>
          Status
          <select
            value={item.status}
            onChange={(e) => select({ ...item, status: e.target.value })}
          >
            {['Active', 'Inactive', 'Archived'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <h3>Enabled modules</h3>
      <Checks
        items={d.modules}
        selected={item.modules}
        change={(modules) => select({ ...item, modules })}
      />
      <h3>Restricted actions</h3>
      <Checks
        items={d.actions}
        selected={item.restrictions}
        change={(restrictions) => select({ ...item, restrictions })}
      />
      <div className="pBar">
        <button type="button" onClick={() => select(undefined)}>
          Cancel
        </button>
        <button className="primary">Save plan</button>
      </div>
    </form>
  )
}
function PlatformSettings({ d, run }: { d: Row; run: Run }) {
  const [v, edit] = useState(d.settings)
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        if (confirm('Apply these platform settings?'))
          run('platform/preferences', v, 'PUT')
      }}
    >
      <h3>Platform policy</h3>
      <div className="pFields">
        {Object.entries({
          title: 'Console title',
          passwordMin: 'Minimum password length',
          sessionHours: 'Session hours',
          retention: 'Backup retention in days',
          maintenance: 'Maintenance mode',
          schedule: 'Daily platform backup',
          reminders: 'License expiry reminders',
        }).map(([k, l]) => (
          <label key={k}>
            {l}
            <input
              type={
                typeof v[k] === 'boolean'
                  ? 'checkbox'
                  : typeof v[k] === 'number'
                    ? 'number'
                    : 'text'
              }
              checked={!!v[k]}
              value={v[k]}
              onChange={(e) =>
                edit({
                  ...v,
                  [k]:
                    e.target.type === 'checkbox'
                      ? e.target.checked
                      : e.target.type === 'number'
                        ? +e.target.value
                        : e.target.value,
                })
              }
            />
          </label>
        ))}
      </div>
      <button className="primary">Save settings</button>
    </form>
  )
}

function Health({ d }: { d: Row }) {
  return (
    <section className="card">
      <h3>System health</h3>
      <Info
        row={{
          api: 'Online',
          database: 'Connected',
          mail: d.email.enabled ? d.email.result || 'Not tested' : 'Disabled',
          worker:
            d.email.heartbeat &&
            Date.now() - Date.parse(d.email.heartbeat) < 150000
              ? 'Online'
              : 'Awaiting heartbeat',
          pending: Number(d.counts.Pending || 0) + Number(d.counts.Queued || 0),
          retrying: d.counts.Retrying || 0,
        }}
      />
    </section>
  )
}

export default function PlatformConsole({
  back,
  legacy,
}: {
  back: () => void
  legacy: ReactNode
}) {
  const [d, set] = useState<Row>(),
    [page, go] = useState('Dashboard'),
    [query, filter] = useState(''),
    [status, choose] = useState(''),
    [plan, pick] = useState(''),
    [from, start] = useState(''),
    [to, end] = useState('')
  const [detail, view] = useState<Row>(),
    [draft, resume] = useState<Row>(),
    [err, fail] = useState(''),
    [notice, tell] = useState(''),
    [busy, lock] = useState(false)
  const fields = [
    'name',
    'code',
    'status',
    'plan',
    'users',
    'seats',
    'ends',
    'email_status',
    'id',
    'admin',
    'email',
    'starts',
    'activated',
    'created',
    'state',
    'license_id',
  ]
  const [cols, columns] = useState(fields.slice(0, 8))
  const refresh = async () => set(await api('admin/dashboard/overview'))
  useEffect(() => {
    const load = () => refresh().catch((e) => fail(e.message))
    load()
    const timer = setInterval(() => {
      if (!document.hidden && page === 'Dashboard') load()
    }, 30000)
    return () => clearInterval(timer)
  }, [page])
  const appliedHash = useRef('')
  const openRequest = useRef(0)
  const pushHash = (hash: string) => {
    if (location.hash.slice(1) === hash) return
    appliedHash.current = hash
    location.hash = hash
  }
  const nav = (p: string) => {
    openRequest.current++
    if (Object.hasOwn(menu, p) || p === 'Create organization')
      pushHash('platform/' + encodeURIComponent(p))
    showPage(p)
  }
  const showPage = (p: string) => {
    view(undefined)
    resume(undefined)
    go(p)
    filter('')
    choose('')
    pick('')
    start('')
    end('')
    fail('')
    tell('')
    window.scrollTo(0, 0)
  }
  const run: Run = async (url, body, method, message) => {
    if (busy) return
    lock(true)
    fail('')
    tell('')
    try {
      const result = await api(url, body, method)
      if (body && url !== 'platform/logout') {
        tell(message || 'Changes saved.')
        await refresh()
      }
      return result
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  const open = async (id: string, push = true) => {
    try {
      const request = ++openRequest.current
      const row = await api('organizations/' + id)
      if (request !== openRequest.current) return
      if (push) pushHash('platform/organization/' + id)
      go('Organization details')
      view(row)
      window.scrollTo(0, 0)
    } catch (e) {
      fail((e as Error).message)
    }
  }
  useEffect(() => {
    const sync = () => {
      const hash = location.hash.slice(1)
      const applied = appliedHash.current
      appliedHash.current = ''
      if (applied && applied === hash) return
      openRequest.current++
      const id = hash.match(/^platform\/organization\/([a-f0-9-]+)$/i)?.[1]
      if (id) {
        void open(id, false)
        return
      }
      const match = [...Object.keys(menu), 'Create organization'].find(
        (name) => hash === 'platform/' + encodeURIComponent(name),
      )
      if (match || !hash) showPage(match || 'Dashboard')
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const rows: Row[] = d?.organizations || []
  const expiring = (r: Row) =>
    r.ends && r.ends >= today() && r.ends <= later(30) && r.state === 'Active'
  const matches = (r: Row) =>
    Object.values(r).some((x) =>
      String(x).toLowerCase().includes(query.toLowerCase()),
    )
  const filtered = rows.filter(
    (r) =>
      matches(r) &&
      (!plan || plan === r.plan) &&
      (!from || r.created.slice(0, 10) >= from) &&
      (!to || r.created.slice(0, 10) <= to) &&
      (!status || (status === 'Expiring' ? expiring(r) : status === r.status)),
  )
  const list = (s = '') => {
    nav('Organizations')
    choose(s)
  }
  const count = (key: string) => rows.filter((r) => r.status === key).length
  const show = (r: Row) => <button onClick={() => open(r.id)}>Manage</button>
  const kpis: Record<string, number> = {
    Organizations: rows.length,
    Active: count('Active'),
    'Pending Activation': count('Pending Activation'),
    Trial: count('Trial'),
    Suspended: count('Suspended'),
    Expired: count('Expired'),
    'Total users': rows.reduce((n, r) => n + Number(r.users), 0),
    'Active users': d?.activeUsers || 0,
    'Total licenses': rows.length,
    Expiring: rows.filter(expiring).length,
    Sent: d?.counts.Sent || 0,
    Failed: d?.counts.Failed || 0,
  }
  const exportList = () => {
    const cell = (x: any) => {
      let v = String(x ?? '')
      if (/^[=+@\-\s]/.test(v)) v = "'" + v
      return '"' + v.replaceAll('"', '""') + '"'
    }
    const href = URL.createObjectURL(
      new Blob(
        [
          [cols, ...filtered.map((r) => cols.map((k) => r[k]))]
            .map((a) => a.map(cell).join(','))
            .join('\r\n'),
        ],
        { type: 'text/csv' },
      ),
    )
    const a = document.createElement('a')
    a.href = href
    a.download = 'organizations.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
  return (
    <div className="portal pRoot">
      <PortalShell
        brand={
          <>
            <div className="pLogo">
              <i />
              LAYA CRM
            </div>
            <small>PLATFORM SUPER ADMIN</small>
          </>
        }
        links={Object.entries(menu).map(([name, icon]) => ({
          name,
          icon,
          active:
            page === name ||
            (name === 'Organizations' &&
              ['Organization details', 'Create organization'].includes(page)),
          open: () => nav(name),
        }))}
        footer={
          <button
            onClick={async () => {
              if (await run('platform/logout', {})) {
                history.replaceState(
                  null,
                  '',
                  location.pathname + location.search,
                )
                back()
              }
            }}
          >
            <LogOut size={17} />
            Sign out
          </button>
        }
      >
        <div className="pTop">
          <span>{d?.settings.title || 'LAYA CRM'} / Platform</span>
          <button
            aria-label="Refresh"
            onClick={() => refresh().catch((e) => fail(e.message))}
          >
            <RefreshCw size={16} />
          </button>
          <DisplayTools name="platform" />
        </div>
        <div className="pBody">
          <div className="pTitle">
            <h1>{page}</h1>
          </div>
          <PageActions>
            {['Dashboard', 'Organizations', 'License Manager'].includes(
              page,
            ) && (
              <button
                className="primary"
                onClick={() => nav('Create organization')}
              >
                <Plus size={16} />
                Create organization
              </button>
            )}
            {['Create organization', 'Organization details'].includes(page) && (
              <button onClick={() => list()}>
                <ArrowLeft size={16} />
                Directory
              </button>
            )}
          </PageActions>
          {err && (
            <div className="error" role="alert">
              {err}
            </div>
          )}
          {page === 'Menu directory' && (
            <MenuDirectory
              groups={menuInventory
                .filter((group) => group.id === 'a01')
                .map((group) => ({
                  ...group,
                  items: group.items.filter(
                    (item) =>
                      item.route &&
                      (item.route[0] in menu ||
                        item.route[0] === 'Create organization'),
                  ),
                }))}
              open={(item) => item.route && nav(item.route[0])}
            />
          )}
          {notice && (
            <div className="pNote" role="status">
              {notice}
            </div>
          )}
          {!d ? (
            <p>{!err && 'Loading platform…'}</p>
          ) : (
            <fieldset disabled={busy}>
              {page === 'My Profile' && (
                <section className="card">
                  <h3>Contact</h3>
                  <p>{d.platformContact}</p>
                  <h3>Connected Mailbox</h3>
                  <p>
                    Platform service ·{' '}
                    {d.email.configured
                      ? d.email.result || 'Configured'
                      : 'Not configured'}
                  </p>
                  <p>
                    This mailbox handles platform messages. Company approvals
                    stay in their own workspaces.
                  </p>
                  <button onClick={() => nav('Email Manager')}>
                    Manage platform mail
                  </button>
                  <h3>Notification Preferences</h3>
                  <label>
                    <input
                      type="checkbox"
                      checked={d.settings.mailAlerts ?? true}
                      onChange={(e) =>
                        run(
                          'platform/preferences',
                          { ...d.settings, mailAlerts: e.target.checked },
                          'PUT',
                          'Notification preferences saved.',
                        )
                      }
                    />{' '}
                    Show failed delivery alerts on my dashboard
                  </label>
                </section>
              )}
              {page === 'System health' && <Health d={d} />}
              {page === 'Dashboard' && (
                <>
                  {(d.settings.mailAlerts ?? true) &&
                    Number(d.counts.Failed) > 0 && (
                      <div className="pNote" role="status">
                        Failed deliveries · {d.counts.Failed}{' '}
                        <button onClick={() => nav('Email Manager')}>
                          Review deliveries
                        </button>
                      </div>
                    )}
                  {!d.email.configured && (
                    <div className="pNote">
                      Mail password required. Activation emails will wait in the
                      queue.
                      <button onClick={() => nav('Email Manager')}>
                        Configure email
                      </button>
                    </div>
                  )}
                  <div className="pKPIs">
                    {Object.entries(kpis).map(([k, n]) => (
                      <button
                        key={k}
                        onClick={() =>
                          ['Sent', 'Failed'].includes(k)
                            ? nav('Email Manager')
                            : k.includes('users')
                              ? nav('Users & sessions')
                              : k === 'Total licenses'
                                ? nav('License Manager')
                                : list(k === 'Organizations' ? '' : k)
                        }
                      >
                        <small>{k}</small>
                        <strong>{n}</strong>
                      </button>
                    ))}
                  </div>
                  <div className="pCharts">
                    <section className="card">
                      <h3>Subscription distribution</h3>
                      {d.plans
                        .filter(
                          (p: Row) =>
                            p.code !== 'LEGACY' ||
                            rows.some((r) => r.plan === p.code),
                        )
                        .map((p: Row) => {
                          const n = rows.filter((r) => r.plan === p.code).length
                          return (
                            <button
                              className="pTrack"
                              key={p.code}
                              onClick={() => {
                                list()
                                pick(p.code)
                              }}
                            >
                              {p.name}
                              <progress value={n} max={rows.length || 1} />
                              {n}
                            </button>
                          )
                        })}
                    </section>
                    <Health d={d} />
                  </div>
                  <section className="card">
                    <h3>Recent organizations</h3>
                    <Grid
                      rows={rows.slice(0, 5)}
                      cols={['name', 'code', 'status', 'created']}
                      action={show}
                    />
                  </section>
                  <section className="card">
                    <h3>Upcoming renewals · 30 days</h3>
                    <Grid
                      rows={rows.filter(expiring)}
                      cols={['name', 'plan', 'ends']}
                      action={show}
                    />
                  </section>
                  <section className="card">
                    <h3>Recent activity</h3>
                    <Grid
                      rows={d.audit.slice(0, 6)}
                      cols={['at', 'action', 'actor', 'result']}
                    />
                  </section>
                </>
              )}
              {page === 'Create organization' && (
                <Create data={d} draft={draft} run={run} done={open} />
              )}
              {detail && (
                <Detail
                  r={detail}
                  key={detail.id + detail.version}
                  data={d}
                  run={run}
                  open={open}
                />
              )}
              {[
                'Organizations',
                'License Manager',
                'Users & sessions',
              ].includes(page) && (
                <>
                  <section className="card">
                    <div className="pBar">
                      <input
                        aria-label="Search"
                        placeholder="Search directory"
                        value={query}
                        onChange={(e) => filter(e.target.value)}
                      />
                      <select
                        aria-label="Status"
                        value={status}
                        onChange={(e) => choose(e.target.value)}
                      >
                        <option value="">All statuses</option>
                        {[
                          'Active',
                          'Trial',
                          'Pending Activation',
                          'Suspended',
                          'Expiring',
                          'Expired',
                          'Revoked',
                          'Scheduled',
                          'Archived',
                        ].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Plan"
                        value={plan}
                        onChange={(e) => pick(e.target.value)}
                      >
                        <option value="">All plans</option>
                        {d.plans.map((p: Row) => (
                          <option key={p.code} value={p.code}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <label>
                        From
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
                          value={to}
                          onChange={(e) => end(e.target.value)}
                        />
                      </label>
                      <button onClick={exportList}>Export CSV</button>
                      <button onClick={() => window.print()}>Print</button>
                    </div>
                    <details>
                      <summary>Columns</summary>
                      <Checks items={fields} selected={cols} change={columns} />
                    </details>
                    <Grid rows={filtered} cols={cols} action={show} />
                  </section>
                  {page === 'Organizations' && d.drafts.length > 0 && (
                    <section className="card">
                      <h3>Drafts</h3>
                      {d.drafts.map((x: Row) => (
                        <button
                          key={x.id}
                          onClick={() => {
                            nav('Create organization')
                            resume(x)
                          }}
                        >
                          {x.data.profile.legal || 'Untitled'} ·{' '}
                          {when(x.updated)}
                        </button>
                      ))}
                    </section>
                  )}
                </>
              )}
              {page === 'Subscription plans' && <Plans d={d} run={run} />}
              {page === 'Email Manager' && <Email d={d} run={run} />}
              {page === 'Security & Audit' && (
                <section className="card">
                  <h3>Platform events</h3>
                  <input
                    placeholder="Filter by event, organization or actor"
                    value={query}
                    onChange={(e) => filter(e.target.value)}
                  />
                  <Grid
                    rows={d.audit.filter(matches)}
                    cols={['id', 'tenant', ...eventCols]}
                  />
                </section>
              )}
              {page === 'Backup & recovery' && (
                <section className="card">
                  <button
                    className="primary"
                    onClick={() => run('platform/backups', {})}
                  >
                    Back up platform
                  </button>
                  <p>
                    Choose an organization to back up its workspace. Verify the
                    backup and suspend the organization before restoring its
                    business data. Platform restoration runs offline.
                  </p>
                  <Grid
                    rows={d.backups}
                    cols={[
                      'id',
                      'tenant',
                      'created',
                      'size',
                      'status',
                      'verified',
                    ]}
                    action={(r) => (
                      <>
                        <button
                          onClick={() =>
                            run(
                              'platform/backups/' + r.id + '/verify',
                              {},
                              'POST',
                              'Backup verified.',
                            )
                          }
                        >
                          Verify
                        </button>
                        {r.tenant && r.verified && (
                          <button
                            onClick={() => {
                              const code = prompt(
                                'This replaces business data. Enter the suspended organization code to restore.',
                              )
                              if (code)
                                run('platform/backups/' + r.id + '/restore', {
                                  confirm: code,
                                })
                            }}
                          >
                            Restore
                          </button>
                        )}
                      </>
                    )}
                  />
                </section>
              )}
              {page === 'Settings' && <PlatformSettings d={d} run={run} />}
              {page === 'Invitations' && legacy}
            </fieldset>
          )}
        </div>
      </PortalShell>
    </div>
  )
}
