import { ModuleNav, useSection } from './ModuleNav'
import { Governance } from './AssetFlow'
import { EmployeeSpace } from './EmployeeSpace'
import { BrandingControls, CompanyBrand, companyName } from './CompanyBrand'
import PlatformConsole, { Activate } from './Platform'
import { useState, useEffect, FormEvent } from 'react'
import { usePageRead, api } from './main'
import {
  Maximize,
  Minimize,
  Sun,
  Moon,
  ArrowRight,
  ShieldCheck,
  Eye,
  EyeOff,
  Check,
  Trash2,
  Download,
} from 'lucide-react'
import '@fontsource-variable/golos-text'
import './tenants.css'

type Fields = Record<string, string>
type Config = {
  profile: Fields
  branches: Fields[]
  departments: string[]
  modules: string[]
  business: Fields
  step: number
}
type Registration = {
  name?: string
  email: string
  token: string
  modules: string[]
  draft?: Config
}
const steps = [
  'Company',
  'Workspace',
  'Branches',
  'Departments',
  'Administrator',
  'Business',
  'Modules',
  'Review',
]
const labels: Fields = {
  legal: 'Legal company name',
  display: 'Display name',
  short: 'Short name',
  companyCode: 'Company code',
  type: 'Company type',
  industry: 'Industry',
  category: 'Business category',
  description: 'Business description',
  incorporated: 'Incorporation date',
  registration: 'Registration number',
  cin: 'CIN',
  gst: 'GST registrations · one per state',
  pan: 'PAN',
  tan: 'TAN',
  website: 'Website',
  official: 'Official email',
  support: 'Support email',
  accounts: 'Accounts email',
  sales: 'Sales email',
  phone: 'Company phone',
  headcount: 'Employee count',
  registered: 'Registered address',
  corporate: 'Corporate address',
  country: 'Country',
  state: 'State',
  district: 'District',
  city: 'City',
  postal: 'Postal code',
}
const workspace: Fields = {
  tenantName: 'Tenant name',
  code: 'Tenant code',
  slug: 'Workspace name',
  primary: 'Primary color',
  secondary: 'Secondary color',
  language: 'Default language',
  timezone: 'Time zone',
  currency: 'Currency',
  dateFormat: 'Date format',
  numberFormat: 'Number format',
  storage: 'Storage policy',
}
const branch: Fields = {
  name: 'Branch name',
  code: 'Branch code',
  type: 'Branch type',
  manager: 'Manager contact',
  address: 'Address',
  gst: 'GST registration',
  contact: 'Contact details',
  hours: 'Operating hours',
  timezone: 'Time zone',
  center: 'Cost center',
  warehouse: 'Warehouse',
}
const person: Fields = {
  first: 'First name',
  last: 'Last name',
  employee: 'Employee ID',
  designation: 'Designation',
  mobile: 'Mobile',
  username: 'Username',
  preferred: 'Preferred language',
}
const business: Fields = {
  base: 'Base currency',
  year: 'Financial year',
  tax: 'Tax settings',
  gst: 'GST configuration',
  quotation: 'Quotation prefix',
  order: 'Sales order prefix',
  purchase: 'Purchase order prefix',
  invoice: 'Invoice prefix',
  ticket: 'Ticket prefix',
  asset: 'Asset prefix',
  project: 'Project prefix',
  employee: 'Employee prefix',
  days: 'Working days',
  hours: 'Business hours',
  holidays: 'Holiday calendar',
  payment: 'Payment terms',
  warranty: 'Warranty terms',
  sla: 'Default SLA',
  notifications: 'Notifications',
  approvals: 'Approval policy notes',
}
const start = (reg: Registration): Config =>
  reg.draft || {
    step: 0,
    profile: {
      legal: reg.name || '',
      display: reg.name || '',
      official: reg.email,
      primary: '#e41f07',
      secondary: '#1f2020',
      language: 'English',
      timezone: 'Asia/Kolkata',
      country: 'India',
      currency: 'INR',
      dateFormat: 'DD/MM/YYYY',
      storage: 'Private database',
      branch: 'Head Office',
      department: 'Sales',
    },
    branches: [{ name: 'Head Office', code: 'HQ', type: 'Head office' }],
    departments: [
      'HR',
      'Accounts',
      'Sales',
      'Support',
      'Tender',
      'Store',
      'Purchase',
      'Operations',
    ],
    modules: reg.modules,
    business: { base: 'INR', year: 'April – March', days: 'Monday – Friday' },
  }
const values = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form)) as Fields
export function useBrandIcon(logo?: string) {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel=icon]')
    if (!link || !logo) return
    const original = link.href
    link.href = logo
    return () => {
      link.href = original
    }
  }, [logo])
}
function Logo({ p }: { p?: Fields }) {
  return <CompanyBrand profile={p} />
}
export function DisplayTools({ name }: { name?: string }) {
  const [active, setActive] = useState(Boolean(document.fullscreenElement))
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const sync = () => {
      setActive(Boolean(document.fullscreenElement))
      setFailed(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.fullscreenElement !== document.documentElement ||
        document.querySelector('dialog[open]')
      )
        return
      void document.exitFullscreen().catch(() => {
        if (document.fullscreenElement) setFailed(true)
      })
    }
    document.addEventListener('fullscreenchange', sync)
    window.addEventListener('keydown', escape)
    sync()
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      window.removeEventListener('keydown', escape)
    }
  }, [])
  useEffect(() => {
    if (!failed) return
    const timeout = window.setTimeout(() => setFailed(false), 5000)
    return () => window.clearTimeout(timeout)
  }, [failed])
  const label = active ? 'Exit full screen' : 'Enter full screen'
  async function toggle() {
    setBusy(true)
    setFailed(false)
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setActive(Boolean(document.fullscreenElement))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="displayTools">
      {document.fullscreenEnabled && (
        <button
          className="theme fullScreenToggle"
          type="button"
          aria-label={label}
          title={label}
          disabled={busy}
          onClick={toggle}
        >
          {active ? <Minimize size={17} /> : <Maximize size={17} />}
        </button>
      )}
      <Theme name={name} />
      {failed && (
        <div className="screenMessage" role="alert">
          Your browser blocked the full-screen change. Try the browser's
          full-screen control.
        </div>
      )}
    </div>
  )
}

export function Theme({ name = 'entry' }: { name?: string }) {
  const key = 'laya:theme:' + name
  const [dark, set] = useState(localStorage.getItem(key) === 'dark')
  useEffect(() => {
    document.documentElement.dataset.mode = dark ? 'dark' : 'light'
    localStorage.setItem(key, dark ? 'dark' : 'light')
  }, [dark, key])
  return (
    <button
      type="button"
      className="theme"
      aria-label={dark ? 'Light mode' : 'Dark mode'}
      onClick={() => set(!dark)}
    >
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  )
}
function FieldsView({
  data,
  names,
  update,
  required = [],
  readonly = [],
}: {
  data: Fields
  names: Fields
  update: (d: Fields) => void
  required?: string[]
  readonly?: string[]
}) {
  return (
    <div className="inputGrid">
      {Object.entries(names).map(([k, n]) => {
        const type = ['primary', 'secondary'].includes(k)
          ? 'color'
          : k === 'incorporated'
            ? 'date'
            : k === 'headcount'
              ? 'number'
              : k === 'website'
                ? 'url'
                : n.includes('email')
                  ? 'email'
                  : 'text'
        return (
          <label key={k}>
            {n}
            {required.includes(k) && <em> *</em>}
            <input
              required={required.includes(k)}
              maxLength={500}
              min={0}
              readOnly={readonly.includes(k)}
              type={type}
              value={data[k] || ''}
              onChange={(e) => update({ ...data, [k]: e.target.value })}
            />
          </label>
        )
      })}
    </div>
  )
}
function Modules({
  cfg,
  options,
  set,
}: {
  cfg: Config
  options: string[]
  set: (c: Config) => void
}) {
  return (
    <div className="moduleGrid">
      {options.map((k) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={cfg.modules.includes(k)}
            onChange={(e) =>
              set({
                ...cfg,
                modules: e.target.checked
                  ? [...cfg.modules, k]
                  : cfg.modules.filter((x) => x !== k),
              })
            }
          />
          {k}
        </label>
      ))}
    </div>
  )
}
async function read(f: File, max: number) {
  if (f.size > max) throw Error('The file exceeds the upload limit.')
  return new Promise<string>((ok, fail) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => fail(Error('Cannot read file'))
    r.readAsDataURL(f)
  })
}
function Wizard({
  reg,
  back,
  finish,
}: {
  reg: Registration
  back: () => void
  finish: (slug: string, warning?: string) => void
}) {
  const [cfg, set] = useState<Config>(start(reg)),
    [password, pass] = useState(''),
    [repeat, again] = useState(''),
    [files, upload] = useState<File[]>([]),
    [error, fail] = useState(''),
    [busy, lock] = useState(false),
    [notice, tell] = useState('')
  const { step, profile: p, departments: deps, branches } = cfg
  useEffect(() => {
    document
      .querySelector('.rail [aria-current=step]')
      ?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [step])
  const update = (profile: Fields) => set({ ...cfg, profile })
  async function save(d: Config) {
    await api('registration/draft', { ...d, token: reg.token })
  }
  async function next(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    fail('')
    tell('')
    lock(true)
    try {
      if (
        step === 1 &&
        ![p.slug, p.code].every(
          (s) =>
            /^[a-z][a-z0-9-]{2,39}$/i.test(s) &&
            ![
              'admin',
              'system',
              'api',
              'support',
              'laya',
              'legacy',
              'app',
              'login',
              'www',
              'platform',
            ].includes(s.toLowerCase()),
        )
      )
        throw Error(
          'Use 3–40 letters, digits or hyphens. Start with a letter and avoid reserved names.',
        )
      if (
        step === 2 &&
        ['code', 'name'].some(
          (k) =>
            new Set(branches.map((b) => b[k].trim().toLowerCase())).size !==
            branches.length,
        )
      )
        throw Error('Each branch needs a unique code and name.')
      if (
        step === 3 &&
        (!deps.length ||
          deps.some((d) => !d.trim()) ||
          new Set(deps.map((d) => d.trim().toLowerCase())).size !== deps.length)
      )
        throw Error('Use distinct, non-empty department names.')
      if (
        step === 4 &&
        (!branches.some((b) => b.name === p.branch) ||
          !deps.includes(p.department) ||
          password !== repeat ||
          password.length < 12)
      )
        throw Error(
          'Check the branch, department and matching passwords of 12 or more characters.',
        )
      if (step === 7) {
        if (!password) {
          set({ ...cfg, step: 4 })
          throw Error(
            'Re-enter the administrator password. Passwords are excluded from saved drafts.',
          )
        }
        const documents = await Promise.all(
          files.map(async (f) => (await read(f, 2000000)).split(',')[1]),
        )
        const result = await api('registration/launch', {
          ...cfg,
          password,
          files: documents,
          token: reg.token,
          confirmation: true,
        })
        finish(result.workspace, result.warning)
      } else {
        const d = { ...cfg, step: step + 1 }
        await save(d)
        set(d)
      }
      window.scrollTo(0, 0)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  return (
    <div className="portal">
      <div className="portalbar">
        <Logo />
        <button onClick={back}>Exit setup</button>
        <DisplayTools />
      </div>
      <div className="wizard">
        <div className="titleRow">
          <div>
            <small>ORGANIZATION SETUP</small>
            <h1>Create your organization</h1>
          </div>
          <strong>Step {step + 1} of 8</strong>
        </div>
        <progress value={step + 1} max={8} />
        <div className="rail">
          {steps.map((s, i) => (
            <span
              key={s}
              aria-current={i === step ? 'step' : undefined}
              className={i <= step ? 'reached' : ''}
            >
              <b>{i < step ? <Check size={14} /> : i + 1}</b>
              {s}
            </span>
          ))}
        </div>
        <form className="card" onSubmit={next}>
          <h3>{steps[step]}</h3>
          {step === 0 && (
            <>
              <FieldsView
                data={p}
                names={labels}
                update={update}
                readonly={reg.name ? ['legal'] : []}
                required={['legal', 'display', 'official']}
              />
              <div className="inputGrid">
                <label>
                  Company logo · up to 500 KB
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      if (f)
                        try {
                          update({ ...p, logo: await read(f, 500000) })
                          fail('')
                        } catch (x) {
                          fail((x as Error).message)
                        }
                    }}
                  />
                </label>
                <label>
                  Registration and tax documents · up to five PDFs, 2 MB each
                  <input
                    type="file"
                    multiple
                    accept="application/pdf"
                    onChange={(e) => upload(Array.from(e.target.files || []))}
                  />
                </label>
              </div>
              {p.logo && <Logo p={p} />}
            </>
          )}
          {step === 1 && (
            <>
              <p>
                Use your tenant code or workspace name to sign in. Custom
                domains are inactive.
              </p>
              <FieldsView
                data={p}
                names={workspace}
                required={['code', 'slug']}
                update={update}
                readonly={['storage']}
              />
              <div className="preview" style={{ borderLeftColor: p.primary }}>
                <Logo p={p} />
                <span>/?workspace={p.slug}</span>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              {branches.map((b, i) => (
                <div className="unit" key={i}>
                  <div className="row">
                    <strong>{i ? 'Branch ' + (i + 1) : 'Head office'}</strong>
                    {i > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          set({
                            ...cfg,
                            branches: branches.filter((_, j) => j !== i),
                          })
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <FieldsView
                    names={branch}
                    data={b}
                    required={['name', 'code']}
                    update={(val) =>
                      set({
                        ...cfg,
                        branches: branches.map((x, j) => (j === i ? val : x)),
                      })
                    }
                  />
                </div>
              ))}
              <button
                className="subtle"
                type="button"
                onClick={() => set({ ...cfg, branches: [...branches, {}] })}
              >
                + Add branch
              </button>
            </>
          )}
          {step === 3 && (
            <>
              <p>
                Each branch starts with a General team for every department.
              </p>
              <div className="inputGrid">
                {deps.map((d, i) => (
                  <label key={i}>
                    Department {i + 1}
                    <div className="row">
                      <input
                        required
                        value={d}
                        onChange={(e) =>
                          set({
                            ...cfg,
                            departments: deps.map((x, j) =>
                              j === i ? e.target.value : x,
                            ),
                          })
                        }
                      />
                      <button
                        type="button"
                        aria-label={'Remove ' + d}
                        onClick={() =>
                          set({
                            ...cfg,
                            departments: deps.filter((_, j) => j !== i),
                          })
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </label>
                ))}
              </div>
              <button
                type="button"
                className="subtle"
                onClick={() => set({ ...cfg, departments: [...deps, ''] })}
              >
                + Add department
              </button>
            </>
          )}
          {step === 4 && (
            <>
              <p>Company CRM Administrator · Local sign-in · {reg.email}</p>
              <FieldsView
                data={p}
                names={person}
                required={['first', 'last', 'username']}
                update={update}
              />
              <div className="inputGrid">
                {['branch', 'department'].map((k) => (
                  <label key={k}>
                    Assigned {k}
                    <select
                      required
                      value={p[k] || ''}
                      onChange={(e) => update({ ...p, [k]: e.target.value })}
                    >
                      <option value="">Select {k}</option>
                      {(k === 'branch'
                        ? branches.map((b) => b.name)
                        : deps
                      ).map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  Password · 12 characters minimum
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={12}
                    value={password}
                    onChange={(e) => pass(e.target.value)}
                  />
                </label>
                <label>
                  Confirm password
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    value={repeat}
                    onChange={(e) => again(e.target.value)}
                  />
                </label>
              </div>
            </>
          )}
          {step === 5 && (
            <>
              <p>
                Record company defaults. Financial limits are configured
                separately in Policies.
              </p>
              <FieldsView
                data={cfg.business}
                names={business}
                update={(business) => set({ ...cfg, business })}
              />
            </>
          )}
          {step === 6 && (
            <>
              <p>
                Select available registers. Access also depends on each
                employee’s permissions.
              </p>
              <Modules cfg={cfg} options={reg.modules} set={set} />
            </>
          )}
          {step === 7 && (
            <>
              <Logo p={p} />
              {[
                ...Object.entries({ ...labels, ...workspace, ...person }).map(
                  ([k, n]) => [n, p[k]],
                ),
                ...Object.entries(business).map(([k, n]) => [
                  n,
                  cfg.business[k],
                ]),
                [
                  'Administrator',
                  reg.email +
                    ' · Local sign-in · ' +
                    p.branch +
                    ' / ' +
                    p.department,
                ],
                ['Departments', deps.join(', ')],
                ['Modules', cfg.modules.join(', ') || 'None'],
                ['Documents', files.map((f) => f.name).join(', ') || 'None'],
                ...branches.map((b, i) => [
                  'Branch ' + (i + 1),
                  Object.values(b).join(' · '),
                ]),
              ]
                .filter(([, v]) => v)
                .map(([n, v], i) => (
                  <div className="line" key={i}>
                    <strong>{n}</strong>
                    {v}
                  </div>
                ))}
              <label>
                <input type="checkbox" required /> I confirm the organization
                details and authorize provisioning.
              </label>
            </>
          )}
          <p>
            Drafts expire with the invitation. Passwords and PDF files must be
            entered again after leaving setup.
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          {busy && step === 7 && (
            <div className="progressMask" role="status">
              <section className="card">
                <h3>Creating your workspace</h3>
                <p>
                  Saving your organization, administrator and access settings…
                </p>
                <progress />
              </section>
            </div>
          )}
          <div className="wizardActions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (step) set({ ...cfg, step: step - 1 })
                else back()
                fail('')
              }}
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                save(cfg)
                  .then(() => tell('Draft saved.'))
                  .catch((e) => fail(e.message))
              }
            >
              Save draft
            </button>
            <button className="primary" disabled={busy}>
              {busy
                ? step === 7
                  ? 'Provisioning…'
                  : 'Saving…'
                : step === 7
                  ? 'Launch workspace'
                  : 'Next step'}
              <ArrowRight size={16} />
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function Company({
  governance = false,
  roles,
  refresh,
  initialTab,
}: {
  refresh: () => Promise<void>
  initialTab?: string
  governance?: boolean
  roles?: () => void
}) {
  const assetSettings = governance
    ? ['Asset Governance', 'Mail Setup', 'Delivery Monitor', 'Audit']
    : []
  const tabs = [
    'Profile',
    ...assetSettings,
    'Branding',
    'Branches',
    'Departments',
    'Business',
    'Modules',
    'Documents',
    'Employee publishing',
    'History',
    'Subscription',
  ]
  const [tab, go] = useSection(tabs, initialTab || 'Profile')
  const [cfg, set] = useState<Config>(),
    [info, load] = useState<any>(),
    [newBranch, editBranch] = useState<Fields>({}),
    [department, editDepartment] = useState(''),
    [message, tell] = useState('')
  const readPage = usePageRead()
  async function init() {
    const result = await readPage('company')
    set(result.config)
    load(result)
  }
  useEffect(() => {
    init().catch((e) => tell(e.message))
  }, [])
  if (!cfg) return <p>{message || 'Loading company settings…'}</p>
  return (
    <div className="portal company">
      <ModuleNav
        label="Company settings"
        links={tabs.map((name) => ({
          name,
          active: name === tab,
          open: () => go(name),
        }))}
      />
      {assetSettings.includes(tab) ? (
        <Governance
          key={tab}
          tab={tab}
          branding={() => go('Branding')}
          roles={roles}
        />
      ) : tab === 'Employee publishing' ? (
        <EmployeeSpace label="Employee publishing" />
      ) : (
        <form
          className="card"
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              await api(
                'company',
                {
                  profile: cfg.profile,
                  business: cfg.business,
                  modules: cfg.modules,
                  revision: info.history[0].revision,
                  branch: tab === 'Branches' ? newBranch : undefined,
                  department: tab === 'Departments' ? department : undefined,
                },
                'PUT',
              )
              await init()
              await refresh()
              if (tab === 'Branches') editBranch({})
              if (tab === 'Departments') editDepartment('')
              tell('Settings saved.')
            } catch (e) {
              tell((e as Error).message)
            }
          }}
        >
          <h3>{tab}</h3>
          {tab === 'Branches' && (
            <>
              {cfg.branches.map((b) => (
                <div className="line" key={b.code}>
                  <strong>{b.name}</strong>
                  {b.code} · {b.type}
                </div>
              ))}
              <h4>Add branch</h4>
              <FieldsView
                names={branch}
                data={newBranch}
                required={['name', 'code']}
                update={editBranch}
              />
            </>
          )}
          {tab === 'Departments' && (
            <>
              <div className="moduleGrid">
                {cfg.departments.map((d) => (
                  <strong key={d}>{d}</strong>
                ))}
              </div>
              <div className="inputGrid">
                <label>
                  New department
                  <input
                    required
                    maxLength={80}
                    value={department}
                    onChange={(e) => editDepartment(e.target.value)}
                  />
                </label>
              </div>
            </>
          )}
          {tab === 'Branding' && (
            <>
              <BrandingControls
                profile={cfg.profile}
                update={(field, value) =>
                  set(
                    (previous) =>
                      previous && {
                        ...previous,
                        profile: { ...previous.profile, [field]: value },
                      },
                  )
                }
              />
              <label>
                Brand display name
                <input
                  maxLength={100}
                  required
                  value={
                    cfg.profile.display === '' ? '' : companyName(cfg.profile)
                  }
                  onChange={(event) => {
                    const display = event.target.value
                    set(
                      (previous) =>
                        previous && {
                          ...previous,
                          profile: { ...previous.profile, display },
                        },
                    )
                  }}
                />
              </label>
              <label>
                Replace company logo
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (f)
                      try {
                        const logo = await read(f, 500000)
                        set(
                          (prev) =>
                            prev && {
                              ...prev,
                              profile: { ...prev.profile, logo },
                            },
                        )
                      } catch (x) {
                        tell((x as Error).message)
                      }
                  }}
                />
              </label>
            </>
          )}
          {['Profile', 'Branding', 'Business'].includes(tab) && (
            <FieldsView
              names={
                tab === 'Profile'
                  ? labels
                  : tab === 'Business'
                    ? business
                    : workspace
              }
              data={tab === 'Business' ? cfg.business : cfg.profile}
              update={(v) =>
                set({
                  ...cfg,
                  [tab === 'Business' ? 'business' : 'profile']: v,
                })
              }
              readonly={['slug', 'code', 'storage']}
            />
          )}
          {tab === 'Modules' && (
            <Modules cfg={cfg} set={set} options={info.options} />
          )}
          {tab === 'Documents' && (
            <>
              {info.documents.length === 0 && <p>No registration documents.</p>}
              {info.documents.map((f: any) => (
                <a
                  className="line"
                  href={'/api/v1/company/files/' + f.id}
                  key={f.id}
                >
                  {f.name}
                  <Download size={17} />
                </a>
              ))}
            </>
          )}
          {tab === 'History' &&
            info.history.map((h: any) => (
              <div key={h.revision} className="line">
                Revision {h.revision}
                <span>{new Date(h.created).toLocaleString()}</span>
              </div>
            ))}
          {message && <p role="status">{message}</p>}
          {tab === 'Subscription' && (
            <>
              <p>
                {info.license.plan} · {info.license.kind} · {info.license.state}
              </p>
              <p>
                Validity · {info.license.starts} to{' '}
                {info.license.ends || 'Lifetime'}
              </p>
              <p>
                {info.license.seats} users · {info.license.branches} branches ·{' '}
                {info.license.storage} MB
              </p>
              <p>{info.license.modules.join(', ')}</p>
            </>
          )}
          {!['Documents', 'History', 'Subscription'].includes(tab) && (
            <button className="primary">Save settings</button>
          )}
        </form>
      )}
    </div>
  )
}

function Platform({ back }: { back: () => void }) {
  const [d, set] = useState<any>(),
    [msg, tell] = useState(''),
    [search, find] = useState('')
  const [inviting, setInviting] = useState(false)
  const readPage = usePageRead()
  async function run(path = '', body?: Record<string, string | boolean>) {
    if (path === 'invite') {
      if (inviting) return
      setInviting(true)
      tell('')
    }
    try {
      if (path) {
        const result = await api('platform/' + path, body)
        tell(
          path === 'invite'
            ? result.configured
              ? 'Invitation queued for the central mailbox.'
              : 'Invitation pending. Configure email to deliver it.'
            : 'Changes saved.',
        )
      }
      set(await readPage('platform'))
    } catch (e) {
      tell((e as Error).message)
    } finally {
      if (path === 'invite') setInviting(false)
    }
  }
  useEffect(() => {
    run()
  }, [])
  const companies =
    d?.companies.filter((c: any) =>
      [c.name, c.code, c.slug]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ) || []
  return (
    <div className="portal">
      <div className="portalbar">
        <Logo /> Platform administration <DisplayTools name="platform" />
        <button
          onClick={async () => {
            try {
              await api('platform/logout', {})
              back()
            } catch {
              tell(
                'Sign-out could not be confirmed. Check your connection and try again.',
              )
            }
          }}
        >
          Sign out
        </button>
      </div>
      <div className="wizard">
        <h1>Organizations</h1>
        {d && (
          <>
            <div className="stats">
              {['Active', 'Suspended', 'Archived'].map((v) => (
                <div key={v} className="card">
                  {v}
                  <strong>
                    {d.companies.filter((c: any) => c.status === v).length}
                  </strong>
                </div>
              ))}
            </div>
            <div className="card">
              <h3>Registration</h3>
              <p>
                Invitations go only to the central mailbox. This administrator
                invitation grants a lifetime license.
              </p>
              {!d.smtp && (
                <p>
                  Save the mail password in Email Manager to enable delivery.
                </p>
              )}
              <form
                className="wizardActions"
                onSubmit={(e) => {
                  e.preventDefault()
                  run('invite', values(e.currentTarget))
                }}
              >
                <label>
                  Organization name
                  <input
                    required
                    name="name"
                    maxLength={100}
                    autoComplete="organization"
                  />
                </label>
                <button className="primary" disabled={inviting}>
                  {inviting ? 'Creating…' : 'Create invitation'}
                </button>
              </form>
            </div>
          </>
        )}
        {msg && (
          <p className="card" role="status">
            {msg}
          </p>
        )}
        {d && (
          <>
            <div className="card">
              <h3>Workspace directory</h3>
              <input
                placeholder="Search name or company code"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
              {!companies.length && (
                <p>
                  {d.companies.length
                    ? 'No matching organizations.'
                    : 'No organizations have been provisioned.'}
                </p>
              )}
              {companies.map((c: any) => (
                <div className="line" key={c.code}>
                  <span>
                    {c.name} · {c.code} / {c.slug}
                  </span>
                  <select
                    aria-label={c.name + ' status'}
                    value={c.status}
                    onChange={(e) =>
                      run('status/' + c.code, { status: e.target.value })
                    }
                  >
                    {['Active', 'Suspended', 'Archived'].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <div className="card">
              <h3>Platform audit log</h3>
              {d.events.map((v: any, i: number) => (
                <div className="line" key={i}>
                  {v.event}
                  <small>{new Date(v.at).toLocaleString()}</small>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

type Delivery = { request: string; state: string; configured: boolean }
function CodeStatus({ initial }: { initial: Delivery }) {
  const [status, update] = useState(initial)
  useEffect(() => {
    if (
      ['Sent', 'Expired', 'Cancelled', 'Failed', 'Used'].includes(status.state)
    )
      return
    let active = true
    const interval = setInterval(
      () =>
        api('registration/status/' + initial.request)
          .then((v) => {
            if (active) update(v)
          })
          .catch(() => {}),
      6000,
    )
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [initial.request, status.state])
  const label: Fields = {
    Sent: 'Gmail accepted the message. Check the central inbox.',
    Retrying: 'Email delivery failed. We’ll retry automatically.',
    Failed:
      'Email delivery failed. Ask the platform administrator to check Email Manager.',
    Expired: 'This invitation expired. Request another code.',
    Cancelled: 'This invitation was cancelled.',
    Used: 'This invitation has been used.',
  }
  return (
    <p role="status" className="codeStatus">
      {label[status.state] ||
        (!status.configured
          ? 'Delivery pending. The platform administrator must configure email before the code can be sent.'
          : 'Your code is queued for the central mailbox.')}
    </p>
  )
}

export default function Entry({ refresh }: { refresh: () => Promise<void> }) {
  const [mode, go] = useState(
      /^#(activate|reset)(\/|$)/.test(location.hash)
        ? 'activate'
        : location.hash.startsWith('#platform/')
          ? 'platform'
          : 'login',
    ),
    [options, set] = useState<any>({ loading: true }),
    [reg, register] = useState<Registration>(),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [notice, tell] = useState(''),
    [show, see] = useState(false)
  const [organization, setOrganization] = useState('')
  const [passwordChange, requirePasswordChange] = useState(false)
  const [delivery, setDelivery] = useState<Delivery>()
  const [workspace, choose] = useState(
      new URLSearchParams(location.search).get('workspace') ||
        location.pathname.match(/^\/org\/([^/]+)\/login$/)?.[1] ||
        '',
    ),
    [branding, brand] = useState<Fields>()
  const listedWorkspaces: { code: string; name: string }[] | undefined =
    options.workspaces
  const signInWorkspace = listedWorkspaces
    ? listedWorkspaces[0]?.code || ''
    : workspace
  const requiresWorkspace = mode === 'login' || mode === 'forgot'
  const workspaceUnavailable =
    requiresWorkspace && listedWorkspaces?.length === 0
  useBrandIcon(mode === 'login' ? branding?.logo : undefined)
  const titles: Fields = {
    login: 'Sign in',
    forgot: 'Reset your password',
    invite: 'Create new organization',
    discover: 'Find your workspace',
    platform: 'Platform administrator',
    bootstrap: 'Set up the platform',
    help: 'Help & support',
    privacy: 'Privacy',
    terms: 'Terms of use',
    organization: 'Create new organization',
  }
  const acceptsUsername =
    mode === 'platform' || (mode === 'login' && !!signInWorkspace.trim())
  function move(m: string) {
    if (m === 'login' && location.hash.startsWith('#platform/'))
      history.replaceState(null, '', location.pathname + location.search)
    go(m)
    fail('')
    tell('')
    see(false)
    requirePasswordChange(false)
  }
  function load() {
    api('entry')
      .then(set)
      .catch(() => set({ offline: true }))
  }
  useEffect(() => {
    load()
    if (location.hash.startsWith('#platform/'))
      api('admin/dashboard/overview')
        .then(() => go('admin'))
        .catch(() => go('platform'))
  }, [])
  useEffect(() => {
    let active = true
    brand(undefined)
    if (
      mode !== 'login' ||
      options.loading ||
      options.offline ||
      !/^[a-z0-9-]{3,40}$/i.test(signInWorkspace)
    )
      return
    const timer = window.setTimeout(() => {
      api('branding/' + signInWorkspace)
        .then((v) => {
          if (active) brand(v)
        })
        .catch(() => {
          if (active) brand(undefined)
        })
    }, 400)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [signInWorkspace, mode, options.loading, options.offline])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (workspaceUnavailable || (requiresWorkspace && options.loading)) return
    const fields = values(e.currentTarget)
    lock(true)
    fail('')
    tell('')
    try {
      if (passwordChange) {
        if (fields.newPassword !== fields.confirmPassword)
          throw Error('The new passwords must match.')
        delete fields.confirmPassword
      }
      if (mode === 'forgot') {
        await api('password/forgot', { ...fields, workspace: signInWorkspace })
        move('login')
        tell(
          'If the account is eligible, check your email for a password reset link.',
        )
      } else if (mode === 'login') {
        if (signInWorkspace.trim()) {
          const result = await api('company-login', {
            ...fields,
            workspace: signInWorkspace.trim(),
            remember: fields.remember === 'on',
          })
          if (result.passwordChangeRequired) {
            requirePasswordChange(true)
            return
          }
        } else await api('login', fields)
        await refresh()
      } else if (mode === 'platform') {
        const result = await api('platform/login', fields)
        if (result.passwordChangeRequired) {
          requirePasswordChange(true)
          return
        }
        if (!location.hash.startsWith('#platform/'))
          location.hash = 'platform/Dashboard'
        move('admin')
      } else if (mode === 'bootstrap') {
        await api('platform/bootstrap', fields)
        load()
        move('platform')
        tell('Platform initialized. Sign in to continue.')
      } else if (mode === 'invite') {
        const token = fields.token.trim()
        if (token.includes('@')) {
          fail(
            'This is an email address. Paste the invitation code you received instead.',
          )
          return
        }
        if (!token) {
          fail('Enter your invitation code to continue.')
          return
        }
        const v = await api('registration/open', {
          token,
          name: organization.trim(),
        })
        register({ ...v, token })
        move('wizard')
      } else if (mode === 'organization') {
        const name = organization.trim().replace(/\s+/g, ' ')
        if (!name) throw Error('Enter your organization name.')
        const receipt = await api('registration/send-code', { name })
        setOrganization(name)
        setDelivery(receipt)
        move('invite')
      } else if (mode === 'discover') {
        await api('discover', fields)
        tell(
          'If this address belongs to an active company, workspace details will be emailed.',
        )
      }
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  if (mode === 'wizard' && reg)
    return (
      <Wizard
        reg={reg}
        back={() => move('login')}
        finish={(slug, warning) => {
          register(undefined)
          choose(slug)
          move('complete')
          tell(warning || '')
        }}
      />
    )
  if (mode === 'complete')
    return (
      <div className="portal">
        <div className="portalbar">
          <Logo />
          <DisplayTools />
        </div>
        <div className="wizard">
          <section className="card completion">
            <Check size={36} />
            <h1>Your workspace is ready</h1>
            <p>
              Use your administrator email to sign in to{' '}
              <strong>{workspace}</strong>. Then open Employees to set up
              business accounts.
            </p>
            <a href={'/?workspace=' + encodeURIComponent(workspace)}>
              Workspace sign-in link
            </a>
            {notice && <p role="alert">{notice}</p>}
            <button className="primary" onClick={() => move('login')}>
              Continue to sign in <ArrowRight size={16} />
            </button>
          </section>
        </div>
      </div>
    )
  if (mode === 'activate')
    return (
      <Activate
        back={() => move('login')}
        done={(code) => {
          history.replaceState(
            null,
            '',
            '/org/' + encodeURIComponent(code) + '/login',
          )
          choose(code)
          move('login')
          tell('Password saved. Sign in to your organization.')
        }}
      />
    )
  if (mode === 'admin')
    return (
      <PlatformConsole
        back={() => move('login')}
        legacy={<Platform back={() => move('login')} />}
      />
    )
  const auth = ['bootstrap', 'platform', 'login'].includes(mode)
  return (
    <div
      className="portal entry"
      style={
        {
          '--red': (mode === 'login' && branding?.primary) || '#e41f07',
        } as React.CSSProperties
      }
    >
      <section className="signColumn">
        <div className="signTop">
          <Logo p={mode === 'login' ? branding : undefined} />
          <DisplayTools />
        </div>
        <div className="signin">
          <h1>{titles[mode]}</h1>
          {mode === 'login' && (
            <p>
              Manage customers, projects and approvals in your organization’s
              workspace.
            </p>
          )}
          {mode === 'organization' && (
            <p>
              Enter your organization name to request a single-use invitation
              code. Codes go only to the central Gmail inbox.
            </p>
          )}
          {mode === 'invite' && (
            <>
              <p id="invite-help">
                Enter the invitation code for <b>{organization}</b> to start or
                resume setup. Codes expire in 24 hours.
              </p>
              {delivery && <CodeStatus initial={delivery} />}
            </>
          )}
          {mode === 'platform' && (
            <p>Manage organizations and registration access.</p>
          )}
          {mode === 'discover' && (
            <p>
              Request workspace codes by email. For the original Laya Tech
              workspace, leave the code blank at sign-in.
            </p>
          )}
          {mode === 'bootstrap' && (
            <p>
              Before you can create the first organization, a platform
              administrator must complete this one-time setup. Use the bootstrap
              key from your deployment administrator. Then sign in to create an
              invitation.
            </p>
          )}
          {mode === 'help' && (
            <p>
              For login help, contact your company administrator
              {options.support ? ' at ' + options.support : ''}. Customer and
              vendor portal credentials are separate from employee access.
              Please contact your service representative for portal
              availability.
            </p>
          )}
          {mode === 'privacy' && (
            <p>
              Organization details, documents, employee profiles and activity
              history are stored for workspace administration. Registration
              drafts exclude passwords and PDFs. Contact your administrator for
              access or correction requests.
            </p>
          )}
          {mode === 'terms' && (
            <p>
              Use only the workspaces and records you are authorized to access.
              Keep passwords and registration invitations private. This
              deployment is for local evaluation.
            </p>
          )}
          {!['help', 'privacy', 'terms'].includes(mode) && (
            <form key={mode} onSubmit={submit}>
              {requiresWorkspace && (
                <label>
                  Workspace code
                  {options.loading || options.offline ? (
                    <input
                      readOnly
                      disabled
                      value={
                        options.offline
                          ? 'Workspace unavailable'
                          : 'Loading workspace...'
                      }
                    />
                  ) : listedWorkspaces?.length === 1 ? (
                    <input
                      value={listedWorkspaces[0].name}
                      title={signInWorkspace}
                      readOnly
                    />
                  ) : listedWorkspaces ? (
                    <select
                      value={signInWorkspace}
                      disabled={workspaceUnavailable}
                    >
                      {workspaceUnavailable && (
                        <option value="">Workspace unavailable</option>
                      )}
                      {listedWorkspaces.map(({ code, name }) => (
                        <option key={code} value={code}>
                          {name} ({code})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required={mode === 'forgot'}
                      placeholder="Tenant code or workspace name"
                      value={workspace}
                      onChange={(e) => choose(e.target.value.trim())}
                    />
                  )}
                </label>
              )}
              {mode === 'bootstrap' && (
                <label>
                  Bootstrap key
                  <input
                    name="key"
                    type="password"
                    required
                    autoComplete="off"
                  />
                </label>
              )}
              {mode === 'organization' ? (
                <label>
                  Organization name
                  <input
                    autoFocus
                    name="name"
                    autoComplete="organization"
                    placeholder="Enter your organization name"
                    maxLength={100}
                    required
                    value={organization}
                    onChange={(e) => {
                      setOrganization(e.target.value)
                      fail('')
                    }}
                  />
                </label>
              ) : mode === 'invite' ? (
                <label>
                  Invitation code
                  <input
                    name="token"
                    required
                    autoComplete="off"
                    placeholder="Paste your invitation code"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={!!error}
                    aria-describedby={
                      error ? 'invite-help entry-error' : 'invite-help'
                    }
                    onChange={() => {
                      if (error) fail('')
                    }}
                  />
                </label>
              ) : (
                <label>
                  {acceptsUsername ? 'Email or username' : 'Email address'}
                  <input
                    name="email"
                    type={acceptsUsername ? 'text' : 'email'}
                    autoComplete={acceptsUsername ? 'username' : 'email'}
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                  />
                </label>
              )}
              {mode === 'platform' && (
                <small>
                  Use the platform email or username admin. For CRM Projects, go
                  back to workspace sign-in.
                </small>
              )}
              {auth && (
                <label>
                  Password {mode === 'bootstrap' && '· 12 characters minimum'}
                  <div className="pass">
                    <input
                      name="password"
                      autoComplete={
                        mode === 'bootstrap'
                          ? 'new-password'
                          : 'current-password'
                      }
                      type={show ? 'text' : 'password'}
                      minLength={mode === 'bootstrap' ? 12 : 1}
                      required
                    />
                    <button
                      type="button"
                      aria-label="Toggle password"
                      onClick={() => see(!show)}
                    >
                      {show ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </label>
              )}
              {passwordChange && (
                <>
                  <p role="status">
                    Set a new password to finish signing in. If you use an
                    authenticator, enter a fresh code.
                  </p>
                  <label>
                    New password
                    <input
                      name="newPassword"
                      type="password"
                      autoComplete="new-password"
                      minLength={12}
                      maxLength={256}
                      required
                    />
                  </label>
                  <label>
                    Confirm new password
                    <input
                      name="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      minLength={12}
                      maxLength={256}
                      required
                    />
                  </label>
                </>
              )}
              {mode === 'login' && signInWorkspace && (
                <>
                  <label>
                    <input name="remember" type="checkbox" /> Remember me for
                    this session
                  </label>
                  <details>
                    <summary>Authenticator code</summary>
                    <input
                      name="otp"
                      aria-label="Authenticator code"
                      autoComplete="one-time-code"
                    />
                  </details>
                </>
              )}
              {error && (
                <div id="entry-error" role="alert" className="error">
                  {error}
                </div>
              )}
              {notice && <p role="status">{notice}</p>}
              <button
                className="primary wide"
                disabled={
                  busy ||
                  workspaceUnavailable ||
                  (requiresWorkspace && options.loading)
                }
              >
                {busy
                  ? 'Please wait…'
                  : passwordChange
                    ? 'Change password and sign in'
                    : mode === 'bootstrap'
                      ? 'Create platform administrator'
                      : auth
                        ? 'Sign in'
                        : mode === 'invite'
                          ? 'Continue setup'
                          : mode === 'organization'
                            ? 'Send code'
                            : 'Send email'}
              </button>
            </form>
          )}
          {mode === 'login' ? (
            <>
              {!options.offline && !options.loading && (
                <>
                  <div className="entryLinks">
                    {!listedWorkspaces && (
                      <button onClick={() => move('discover')}>
                        Find workspace
                      </button>
                    )}
                    <button
                      onClick={() =>
                        move(options.bootstrap ? 'bootstrap' : 'organization')
                      }
                    >
                      Create new organization
                    </button>
                  </div>
                  <div className="entryLinks">
                    <button onClick={() => move('activate')}>
                      Activate organization
                    </button>
                    <button onClick={() => move('forgot')}>
                      Forgot password?
                    </button>
                  </div>
                  <button
                    className="platformLink"
                    onClick={() => move('platform')}
                  >
                    <ShieldCheck size={16} /> Platform administrator login
                  </button>
                </>
              )}
              {options.offline && (
                <div className="entryLinks">
                  <span>
                    Workspace discovery and registration are unavailable.
                  </span>
                  <button onClick={load}>Retry</button>
                </div>
              )}
            </>
          ) : (
            <div className="entryLinks">
              <button onClick={() => move('login')}>Back to sign in</button>
              {mode === 'platform' && options.bootstrap && (
                <button onClick={() => move('bootstrap')}>
                  First-time setup
                </button>
              )}
              {mode === 'organization' && (
                <button
                  disabled={busy}
                  onClick={() => {
                    if (!organization.trim()) {
                      fail('Enter your organization name first.')
                      return
                    }
                    setDelivery(undefined)
                    move('invite')
                  }}
                >
                  I already have a code
                </button>
              )}
              {mode === 'invite' && (
                <button disabled={busy} onClick={() => move('organization')}>
                  Change name or resend code
                </button>
              )}
            </div>
          )}
          {['organization', 'invite'].includes(mode) && (
            <button className="platformLink" onClick={() => move('platform')}>
              <ShieldCheck size={16} />
              Platform administrator login
            </button>
          )}
        </div>
        <div className="signBottom">
          <span>© 2026 Laya Tech Pvt. Ltd.</span>
          {['privacy', 'terms', 'help'].map((m) => (
            <button key={m} onClick={() => move(m)}>
              {titles[m]}
            </button>
          ))}
        </div>
      </section>
      <div
        className="cover"
        role="img"
        aria-label="Project manager working in a modern office"
      />
    </div>
  )
}
