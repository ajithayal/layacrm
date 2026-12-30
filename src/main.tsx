import { QRScanner } from './QRStudio'
import { MyProfile } from './MyProfile'
import { InventoryActions } from './InventoryActions'
import { employeeTabKey } from './employeeMenu'
import { MainLinks, PageActions, PortalShell } from './WorkspaceNavigation'
import {
  assetMenu,
  resolveAsset,
  assetIcon,
  type Work,
  type AssetCapabilities,
} from './assetNavigation'
import { AssetWork } from './AssetWork'
import { Tickets, TicketForm } from './Tickets'
import { PersonalAssets } from './PersonalAssets'
import { ModuleNav } from './ModuleNav'
import {
  MailboxResult,
  ContactPanel,
  FlowDialog,
  TeamRequests,
  Repairs,
} from './AssetFlow'
import { TeamActivity } from './TeamActivity'
import { Projects } from './Projects'
import { EmployeeSpace, StaffInbox } from './EmployeeSpace'
import { EmployeeDesk, employeeIcons } from './EmployeeDesk'
import {
  AttendancePolicy,
  DesignationManagement,
  HolidayCalendar,
} from './PeopleSettings'
import { ApprovalSimulation } from './ApprovalSimulation'
import { OrganizationOverview } from './OrganizationOverview'
import { CompanyBrand, companyName, showBrandName } from './CompanyBrand'
import { MenuManagement, type MenuShortcut } from './MenuManagement'
import { MenuDirectory } from './MenuDirectory'
import {
  workspacePages,
  sidebarGroups,
  workspaceMenu,
  menuInventory,
  type MenuItem,
} from './menuRegistry'
import { WorkspaceReports } from './WorkspaceReports'
import { RegisterImport } from './RegisterImport'
import { EmployeePhoto, UserAccounts } from './UserAccounts'
import { ReviewNotifications } from './ReviewNotifications'
import { PortalNavigation } from './PortalNavigation'
import { Mobile } from './Mobile'
import { Authenticator } from './Platform'
import { WorkspaceSearch } from './WorkspaceTools'
import { Operations, TicketFeedback } from './Operations'
import { Analytics, consoleProfile } from './Console'
import { Register } from './Register'
import { Download, Settings2 } from 'lucide-react'
import { Archive as HistoryIcon } from 'lucide-react'
import AccessPanel from './Access'
import Commercial from './Commercial'
import Enterprise from './Enterprise'
import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LayoutDashboard,
  Users,
  Target,
  CheckSquare,
  Briefcase,
  Headphones,
  FileText,
  ShoppingBag,
  Boxes,
  Wallet,
  CalendarDays,
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
  LogOut,
  Plus,
  Search,
  X,
  Menu,
  Building2,
  Mail,
  LockKeyhole,
  UserRound,
  CircleCheck,
  Activity,
  type LucideIcon,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import Entry, { Company, Theme, DisplayTools, useBrandIcon } from './Tenants'
import './console.css'
import { AssetPage } from './AssetPage'
import {
  Assets,
  AssetFields,
  assetPayload,
  type Detail,
  type InventoryPosition,
} from './Assets'
import { PanelLeft, RefreshCw, Bell } from 'lucide-react'

export type Person = {
  username?: string
  accountVersion?: string
  staffNumber?: string | null
  workPhone?: string | null
  photoId?: string | null
  canDelete?: boolean
  deletedAt?: string | null
  manager?: string | null
  joined?: string | null
  employment?: string | null
  active?: boolean
  jobTitle?: string
  designation?: string
  id: number
  name: string
  email: string
  role: string
  branch: string
  department: string
  team: string
}
export type Item = {
  project?: {
    client: string
    start?: string
    hours: number
    priority: string
    pipeline: string
  }
  reserved?: boolean
  coverage?: Record<string, string>
  recentEvents?: {
    at: string
    actor: string
    action: string
    operation: string
  }[]
  work?: Work[]
  asset?: Detail
  hardwareSearch?: string[]
  hardwareList?: Record<string, string>
  inventoryFacts?: Record<string, string>
  inventorySubcategory?: string
  qrToken?: string | null
  qrDesign?: string
  qrDates?: Record<string,string>
  assetKey?: string
  imported?: boolean
  labelParts?: { kind: string; connection: string; serial: string }[]
  sheet?: {
    legacy: string
    originalTag: string
    status: string
    ownership: string
    row: string
    parts: { kind: string; connection: string; serial: string }[]
  }
  source?: number
  actions: string[]
  caseId?: number
  id: number
  kind: string
  title: string
  stage: string
  amount: number
  owner: number
  person: string
  branch: string
  due: string
  notes: string
  version: number
  created: string
}
export type Workspace = {
  supportAgent?: boolean
  assetWorkspace?: AssetCapabilities
  onboarding?: boolean
  personalAssets?: boolean
  portalCreate?: boolean
  portal?: boolean
  groups?: Record<string, string[]>
  sources?: Record<string, string[]>
  mobile?: 'manage' | 'employee' | null
  selfService?: boolean
  employeePortalOnly?: boolean
  personalPayroll?: boolean
  attendancePolicy?: boolean
  employeeFeatures?: string[]
  employeeHourlyPermission?: boolean
  menuShortcuts?: MenuShortcut[]
  company?: Record<string, string>
  permissions: Record<string, string[]>
  manageRoles: boolean
  directory: boolean
  user: Person
  staff: Person[]
  deletedStaff?: Person[]
  records: Item[]
  stages: Record<string, string[]>
  money: string[]
  roles?: string[]
  departments?: string[]
  audit?: { name: string; at: string; action: string }[]
}
const icons: Record<string, LucideIcon> = {
  'Company settings': Building2,
  'Role management': ShieldCheck,
  'Commercial cases': Briefcase,
  Archive: HistoryIcon,
  Organization: Building2,
  Approvals: CircleCheck,
  Policies: ShieldCheck,
  Dashboard: LayoutDashboard,
  Coordination: CalendarDays,
  Customers: Users,
  Leads: Target,
  Tasks: CheckSquare,
  Projects: Briefcase,
  Tickets: Headphones,
  Tenders: FileText,
  'Purchase requests': ShoppingBag,
  'Stock requests': Boxes,
  Receivables: Wallet,
  'Leave requests': CalendarDays,
  Employees: Users,
  'Audit log': ShieldCheck,
}
export const money = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value)
const dateLabel = (date: string) =>
  date
    ? new Date(date.length === 10 ? date + 'T12:00' : date).toLocaleDateString(
        'en-IN',
        {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        },
      )
    : '—'
class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function api(
  path: string,
  body?: object,
  method = body ? 'POST' : 'GET',
  signal?: AbortSignal,
) {
  const res = await fetch('/api/v1/' + path, {
    method,
    signal,
    headers: { 'Content-Type': 'application/json', 'X-Laya': 'web' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => undefined)
  signal?.throwIfAborted()
  if (!res.ok) {
    if (
      res.status === 401 &&
      ![
        'login',
        'workspace',
        'company-login',
        'platform/login',
        'platform/bootstrap',
        'registration/open',
        'work-mail/complete',
      ].includes(path)
    )
      location.reload()
    throw new ApiError(
      res.status,
      typeof data?.detail === 'string'
        ? data.detail
        : res.status === 422
          ? 'Please check the required fields.'
          : 'The service is unavailable. Please try again.',
    )
  }
  if (data === undefined)
    throw new Error('Unexpected server response. Please try again.')
  return data
}
// A late response from a previous view must not reload a new session.
export function usePageRead() {
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    controller.current = new AbortController()
    return () => controller.current?.abort()
  }, [])
  return (path: string) =>
    api(path, undefined, 'GET', controller.current?.signal)
}

function Brand() {
  return (
    <div className="brand">
      <span className="mark">
        <i />
        <i />
        <i />
      </span>
      Laya <span>CRM</span>
    </div>
  )
}
function Waves() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current!
    const draw = () => {
      const w = el.clientWidth,
        h = el.clientHeight
      el.width = w * 2
      el.height = h * 2
      const ctx = el.getContext('2d')!
      ctx.scale(w / 500, h / 700)
      for (let i = 0; i < 105; i++) {
        const f = i / 104
        ctx.beginPath()
        ctx.moveTo(-10, 395 + f * 217)
        ctx.bezierCurveTo(
          150,
          310 + f * 440,
          296,
          790 - f * 380,
          520,
          337 + f * 230,
        )
        ctx.strokeStyle =
          'rgba(' +
          Math.round(67 + f * 60) +
          ',' +
          Math.round(150 + f * 82) +
          ',255,' +
          (0.21 + 0.48 * f) +
          ')'
        ctx.lineWidth = 0.65
        ctx.stroke()
      }
    }
    const observer = new ResizeObserver(draw)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return <canvas aria-hidden ref={canvas} />
}
function Field({
  label,
  name,
  type = 'text',
  icon: Icon,
  placeholder,
  defaultValue,
  required = true,
  newPassword = false,
}: {
  newPassword?: boolean
  label: string
  name: string
  type?: string
  icon?: LucideIcon
  placeholder?: string
  defaultValue?: string | number
  required?: boolean
}) {
  const [visible, show] = useState(false)
  const [length, setLength] = useState(0)
  const remaining = 12 - length
  return (
    <label>
      {label}
      <span className="field">
        {Icon && <Icon size={17} />}
        <input
          name={name}
          required={required}
          type={visible ? 'text' : type}
          placeholder={placeholder}
          defaultValue={defaultValue}
          min={type === 'number' ? 0 : undefined}
          max={type === 'number' ? 2000000000 : undefined}
          minLength={newPassword ? 12 : undefined}
          aria-describedby={newPassword ? 'password-help' : undefined}
          onInput={
            newPassword
              ? (e) => {
                  const field = e.currentTarget
                  const count = Array.from(field.value).length
                  setLength(count)
                  field.setCustomValidity(
                    count && count < 12
                      ? 'Use at least 12 characters for your password.'
                      : '',
                  )
                }
              : undefined
          }
          autoComplete={
            name === 'password'
              ? newPassword
                ? 'new-password'
                : 'current-password'
              : name === 'email'
                ? 'email'
                : 'off'
          }
        />
        {type === 'password' && (
          <button
            type="button"
            className="plain"
            aria-label={visible ? 'Hide password' : 'Show password'}
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </span>
      {newPassword && (
        <span id="password-help" aria-live="polite" className="password-help">
          {length === 0
            ? 'Use at least 12 characters.'
            : remaining > 0
              ? `Add ${remaining} more character${remaining === 1 ? '' : 's'} to reach 12.`
              : 'Minimum length met.'}
        </span>
      )}
    </label>
  )
}
function AccountFields({ newUser }: { newUser: boolean }) {
  return (
    <>
      {newUser && (
        <Field
          label="Full name"
          name="name"
          icon={UserRound}
          placeholder="Your full name"
        />
      )}
      <Field
        label="Work email"
        name="email"
        icon={Mail}
        type="email"
        placeholder="name@company.com"
      />
      {newUser && (
        <Field
          label="Branch"
          name="branch"
          icon={Building2}
          placeholder="Branch or office name"
        />
      )}
      <Field
        newPassword={newUser}
        label="Password"
        name="password"
        type="password"
        icon={LockKeyhole}
        placeholder={newUser ? 'At least 12 characters' : 'Enter your password'}
      />
    </>
  )
}
function Access({
  setup,
  refresh,
}: {
  setup: boolean
  refresh: () => Promise<void>
}) {
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false)
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      const values = Object.fromEntries(new FormData(e.currentTarget))
      await api(setup ? 'setup' : 'login', values)
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  return (
    <main className="access">
      <aside>
        <Waves />
        <Brand />
        <div className="intro">
          <span className="kicker">LAYA TECH PVT. LTD.</span>
          <h1>
            One workspace.
            <br />
            Every <em>team.</em>
          </h1>
          <p>
            Bring your customers, sales and daily operations together across
            every branch.
          </p>
        </div>
        <small>
          <ShieldCheck size={16} /> Role-based access
        </small>
      </aside>
      <section>
        <form onSubmit={submit}>
          <div className="mini">
            <Brand />
          </div>
          <h2>{setup ? 'Create your workspace' : 'Welcome back'}</h2>
          <p>
            {setup
              ? 'Set up the first managing director account for Laya Tech.'
              : 'Sign in to your Laya CRM workspace.'}
          </p>
          <AccountFields newUser={setup} />
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <button className="primary wide" disabled={pending}>
            {pending ? 'Please wait…' : setup ? 'Create workspace' : 'Sign in'}
            <ArrowRight size={18} />
          </button>
        </form>
      </section>
    </main>
  )
}
function Choices({
  label,
  name,
  items,
  value,
}: {
  label: string
  name: string
  items: string[]
  value?: string
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value}>
        {items.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  )
}
function Editor({
  assignedTo,
  onSaved,
  origin,
  data,
  kind,
  item,
  close,
  refresh,
}: {
  data: Workspace
  kind: string
  item?: Item
  origin?: Item
  assignedTo?: number
  onSaved: () => void
  close: () => void
  refresh: () => Promise<void>
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const asset = kind === 'IT assets'
  const employee = kind === 'Employees'
  const actions = item?.actions || data.permissions[kind] || []
  const [confirmArchive, askArchive] = useState(false)
  const readOnly = !!item && (!actions.includes('Edit') || !!item.caseId)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    if (readOnly) return
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    if (!employee && !actions.includes('Assign'))
      fields.owner = String(item?.owner || data.user.id)
    try {
      const details = asset
        ? assetPayload(fields, origin)
        : kind === 'Projects' && data.company
          ? {
              project: {
                client: fields.client,
                priority: fields.priority,
                pipeline: fields.pipeline,
                start: fields.start || null,
                hours: Number(fields.hours),
              },
            }
          : {}
      if (kind === 'Projects')
        for (const key of ['client', 'priority', 'pipeline', 'start', 'hours'])
          delete fields[key]
      if (employee) await api('employees', fields)
      else
        await api(
          item ? 'records/' + item.id : 'records',
          {
            ...fields,
            ...details,
            source: fields.source || undefined,
            kind,
            due: fields.due || null,
            version: item?.version || 0,
          },
          item ? 'PUT' : 'POST',
        )
      await refresh()
      onSaved()
      close()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <dialog
      className={
        asset ? 'assetDialog' : kind === 'Projects' ? 'projectEditor' : ''
      }
      ref={dialog}
      onCancel={close}
    >
      <form onSubmit={save}>
        <div className="row">
          <h2>
            {asset
              ? origin
                ? 'Tag a unit'
                : readOnly
                  ? 'Asset details'
                  : item
                    ? 'Edit asset'
                    : 'New asset'
              : kind === 'Projects'
                ? readOnly
                  ? 'Project details'
                  : item
                    ? 'Edit project'
                    : 'Create project'
                : employee
                  ? 'Add employee'
                  : readOnly
                    ? 'View record'
                    : item
                      ? 'Edit record'
                      : 'New record'}
          </h2>
          <button
            type="button"
            className="plain"
            onClick={close}
            aria-label="Close"
          >
            <X />
          </button>
        </div>
        {item && (
          <div className="recordHead">
            <b>
              #{item.id} · {item.kind}
            </b>
            <span>{item.stage}</span>
            <small>
              {item.person} · {item.branch} · v{item.version}
            </small>
          </div>
        )}
        <fieldset
          disabled={readOnly}
          style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
        >
          {employee ? (
            <>
              <AccountFields newUser />
              <Choices
                label="Role"
                name="role"
                items={data.roles!}
                value="Team Member"
              />
              <Choices
                label="Department"
                name="department"
                items={data.departments!}
              />
              <Field name="team" label="Team" defaultValue="General" />
            </>
          ) : (
            <>
              {asset ? (
                <AssetFields
                  data={data}
                  item={item}
                  origin={origin}
                  notes={actions.includes('Notes')}
                />
              ) : (
                <>
                  <span className="hint">{kind}</span>
                  <Field
                    name="title"
                    label={kind === 'Customers' ? 'Customer name' : 'Title'}
                    defaultValue={
                      item?.title ||
                      (kind === 'Projects' && origin
                        ? origin.title + ' (copy)'
                        : undefined)
                    }
                  />
                </>
              )}
              {kind === 'Projects' && data.company && (
                <>
                  <div className="pair">
                    <label>
                      Client
                      <input
                        name="client"
                        maxLength={120}
                        defaultValue={(item || origin)?.project?.client}
                      />
                    </label>
                    <Choices
                      label="Priority"
                      name="priority"
                      items={['High', 'Medium', 'Low']}
                      value={(item || origin)?.project?.priority || 'Medium'}
                    />
                  </div>
                  <div className="pair">
                    <label>
                      Start date
                      <input
                        type="date"
                        name="start"
                        defaultValue={(item || origin)?.project?.start || ''}
                      />
                    </label>
                    <label>
                      Planned hours
                      <input
                        type="number"
                        name="hours"
                        min={0}
                        max={100000}
                        defaultValue={(item || origin)?.project?.hours || 0}
                      />
                    </label>
                  </div>
                  <Choices
                    name="pipeline"
                    label="Pipeline stage"
                    items={['Plan', 'Design', 'Develop', 'Test', 'Handover']}
                    value={(item || origin)?.project?.pipeline || 'Plan'}
                  />
                </>
              )}
              {!item && data.sources?.[kind] && (
                <label>
                  Related record
                  <select
                    name="source"
                    defaultValue={kind === 'Tasks' ? origin?.id || '' : ''}
                  >
                    <option value="">None</option>
                    {data.records
                      .filter((r) => data.sources?.[kind].includes(r.kind))
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.kind} #{r.id} · {r.title}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {item?.source && (
                <small>
                  Related record #{item.source} ·{' '}
                  {data.records.find((r) => r.id === item.source)?.title}
                </small>
              )}
              <div className="pair">
                {!asset && (
                  <Choices
                    label="Stage"
                    name="stage"
                    items={data.stages[kind]}
                    value={item?.stage}
                  />
                )}
                <label>
                  Owner
                  <select
                    disabled={!actions.includes('Assign')}
                    name="owner"
                    defaultValue={item?.owner || assignedTo || data.user.id}
                  >
                    {data.staff
                      .filter(
                        (p) =>
                          kind !== 'Projects' ||
                          (p.active !== false &&
                            !['Asset Manager', 'Customer', 'Vendor'].includes(
                              p.role,
                            )),
                      )
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              {actions.includes('Value') && data.money.includes(kind) && (
                <Field
                  name="amount"
                  type="number"
                  label="Value (INR)"
                  defaultValue={
                    item?.amount ||
                    (kind === 'Projects' ? origin?.amount : 0) ||
                    0
                  }
                />
              )}
              <Field
                name="due"
                type="date"
                label={kind === 'Projects' ? 'End date' : 'Follow-up date'}
                defaultValue={item?.due}
                required={false}
              />
              {actions.includes('Notes') && (
                <label>
                  Notes
                  <textarea
                    name="notes"
                    rows={3}
                    defaultValue={
                      item?.notes || (kind === 'Projects' ? origin?.notes : '')
                    }
                  />
                </label>
              )}
            </>
          )}
        </fieldset>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <button
          className="primary wide"
          hidden={readOnly}
          style={readOnly ? { display: 'none' } : {}}
          disabled={busy || readOnly}
        >
          {busy ? 'Saving…' : employee ? 'Create account' : 'Save record'}
        </button>
        {item && !item.caseId && actions.includes('Delete') && (
          <div className="controls">
            <button
              type="button"
              className="archiveBtn"
              disabled={busy}
              onClick={async () => {
                if (!confirmArchive) {
                  askArchive(true)
                  return
                }
                setBusy(true)
                try {
                  await api('records/' + item.id + '/archive', {
                    version: item.version,
                  })
                  await refresh()
                  close()
                } catch (e) {
                  setError((e as Error).message)
                  setBusy(false)
                }
              }}
            >
              {confirmArchive ? 'Confirm archive' : 'Archive record'}
            </button>
            {confirmArchive && (
              <button type="button" onClick={() => askArchive(false)}>
                Cancel
              </button>
            )}
          </div>
        )}
      </form>
    </dialog>
  )
}
function ReviewSummary({ go }: { go: (page: string) => void }) {
  const readPage = usePageRead()
  const [summary, setSummary] = useState<string>('Loading reviews…')
  useEffect(() => {
    let live = true
    readPage('reviews')
      .then(
        ({
          rows,
        }: {
          rows: { can: boolean; current: boolean; status: string }[]
        }) => {
          if (live)
            setSummary(
              rows.filter((r) => r.current && r.can).length +
                ' awaiting you · ' +
                rows.filter((r) => r.status === 'Pending').length +
                ' pending',
            )
        },
      )
      .catch(() => {
        if (live) setSummary('Open reviews to retry')
      })
    return () => {
      live = false
    }
  }, [])
  return (
    <button className="line" onClick={() => go('Approvals')}>
      Approvals <small>{summary}</small>
    </button>
  )
}
function Home({
  data,
  refresh,
  exit,
}: {
  data: Workspace
  refresh: () => Promise<void>
  exit: () => void
}) {
  useBrandIcon(data.company?.logo)
  const [projectNotice, setProjectNotice] = useState('')

  useEffect(() => {
    if (!projectNotice) return
    const timer = window.setTimeout(() => setProjectNotice(''), 6500)
    return () => window.clearTimeout(timer)
  }, [projectNotice])
  const companyAdmin = data.user.role === 'Company CRM Administrator'
  const pref = (data.company?.slug || 'legacy') + ':' + data.user.id
  const [layout, setLayout] = useState(
    localStorage.getItem('layout:' + pref) ||
      (localStorage.getItem('mini:' + pref) === '1' ? 'Mini' : 'Default'),
  )
  const [rtl, setRtl] = useState(localStorage.getItem('rtl:' + pref) === '1')
  const changeLayout = (v: string) => {
    setLayout(v)
    localStorage.setItem('layout:' + pref, v)
  }
  const mini = layout === 'Mini' || layout === 'Hover'
  const [panel, openPanel] = useState('')
  const [importKind, setImportKind] = useState('')
  const [exitError, setExitError] = useState('')
  async function signOut() {
    setExitError('')
    try {
      await exit()
    } catch {
      openPanel('')
      toggle(false)
      window.scrollTo(0, 0)
      setExitError(
        'Sign-out could not be confirmed. Check your connection and try again.',
      )
    }
  }
  const pages = workspacePages(data)
  const directory = workspaceMenu(data, pages)
  const shortcuts = (data.menuShortcuts || []).filter((item) =>
    pages.includes(item.target),
  )
  if (shortcuts.length && !data.employeePortalOnly)
    directory.push({
      name: 'Workspace shortcuts',
      id: 'shortcuts',
      items: shortcuts.map((item, i) => ({
        label: item.label,
        id: 'shortcut-' + i + '-' + encodeURIComponent(item.target),
        route: [item.target],
      })),
    })
  const itGroups = assetMenu(data, pages)
  const directAssetHome = data.user.role === 'Asset Manager' && data.company?.slug === 'layatech' && itGroups.length > 0 && !pages.includes('Menu directory')
  const [printIds, setPrintIds] = useState<number[] | undefined>()
  const [personalKey, setPersonalKey] = useState(location.hash.slice(1))
  // Resolve project deep links before mounting a dashboard that would immediately unmount.
  const [activeMenu, setActiveMenu] = useState<MenuItem | undefined>(() =>
    directory
      .flatMap((group) => group.items)
      .find(
        (item) =>
          location.hash === '#menu/' + item.id &&
          (item.route?.[1] === 'projectBoard' ||
            item.route?.[0] === 'Projects'),
      ),
  )
  const [page, go] = useState(
      (location.hash === '#Projects' ||
        activeMenu?.route?.[0] === 'Projects') &&
        pages.includes('Projects')
        ? 'Projects'
        : companyAdmin
          ? 'Company settings'
          : data.employeePortalOnly
            ? 'Employee app'
            : 'Dashboard',
    ),
    [branch, setBranch] = useState(''),
    [search, find] = useState(''),
    [menu, toggle] = useState(false)
  const [editor, edit] = useState<{
    kind: string
    item?: Item
    assignedTo?: number
    origin?: Item
    center?: boolean
    startEditing?: boolean
    resume?: boolean
    balance?: boolean
  }>()
  useEffect(() => {
    if (editor) setProjectNotice('')
  }, [editor])
  useEffect(() => setProjectNotice(''), [page])
  const fullAsset =
    editor?.kind === 'IT assets' &&
    !editor.balance &&
    (!editor.item?.asset || editor.item.asset.mode === 'Device')
  const inventoryPosition = useRef<InventoryPosition | undefined>(undefined)
  const lastAssetList = useRef('it/inventory/all-assets')
  const assetClose = () => {
    const destination = itGroups.length
      ? lastAssetList.current
      : encodeURIComponent('IT assets')
    // Let the hash handler close the editor and mount the list in one render.
    if (location.hash.slice(1) !== destination) {
      location.hash = destination
      return
    }
    edit(undefined)
    go('IT assets')
    window.scrollTo(0, 0)
  }
  const assetCenter = () => {
    setPrintIds(undefined)
    if (itGroups.length) {
      location.hash = 'it/qr/generate-bulk-print'
      return
    }
    location.hash = 'stickers'
    edit({ kind: 'IT assets', center: true })
  }
  const [hasDraft, showDraft] = useState(false)
  useEffect(() => {
    if (page === 'IT assets' && !editor)
      api('assets/config')
        .then((x) => showDraft(x.draft))
        .catch(() => showDraft(false))
  }, [page, editor])
  const [overlay, showOverlay] = useState('')
  const latest = useRef(data)
  latest.current = data

  const { user, records, stages, staff } = data
  const matches = (...fields: string[]) =>
    fields.join(' ').toLowerCase().includes(search.trim().toLowerCase())
  const visible = records.filter(
    (r) =>
      (!branch || r.branch === branch) &&
      matches(
        r.title,
        r.person,
        r.kind,
        r.stage,
        r.branch,
        '#' + r.id,
        ...Object.values(r.asset || {}).map(String),
        ...(r.hardwareSearch || []),
        r.sheet?.legacy || '',
        r.sheet?.originalTag || '',
        r.sheet?.status || '',
        r.sheet?.ownership || '',
      ),
  )
  const can = (k: string, a: string) => data.permissions[k]?.includes(a)
  const createKinds = Object.keys(stages).filter((k) => can(k, 'Create'))
  const appPage =
    data.mobile === 'manage' ? 'Employee App Management' : 'Employee app'
  const special = [
    'Menu directory',
    'Menu management',
    'Approval simulation',
    'Holiday calendar',
    'Attendance policy',
    'Designation management',
    'Organization overview',
    'Notifications',
    'Personal settings',
    'Reports',
    appPage,
    'Support queue',
    'My Assets',
    'Employee app',
    'Company settings',
    'Archive',
    'Role management',
    'Organization',
    'Approvals',
    'Policies',
    'Commercial cases',
  ].includes(page)
  const dashboard = page === 'Dashboard' || page === 'Coordination'
  const list = dashboard ? visible : visible.filter((r) => r.kind === page)
  const employees =
    page === 'Employees'
      ? [...staff, ...(data.deletedStaff || [])].filter(
          (p) =>
            (!branch || p.branch === branch) &&
            matches(
              p.name,
              p.email,
              p.username || '',
              p.workPhone || '',
              p.staffNumber || '',
              p.department,
              p.team,
              p.branch,
              p.role,
            ),
        )
      : []
  const events =
    page === 'Audit log'
      ? data.audit?.filter((a) => matches(a.name, a.action)) || []
      : []
  const coordination = page === 'Coordination'
  const profile = consoleProfile(user, coordination)
  const upcoming = visible
    .filter(
      (r) =>
        r.due &&
        ![
          'Won',
          'Lost',
          'Done',
          'Completed',
          'Resolved',
          'Collected',
          'Withdrawn',
          'Fulfilled',
          'Inactive',
          'Paid',
          'Closed',
          'Rejected',
          'Returned',
          'Cancelled',
          'Expired',
          'Renewed',
          'Retired',
          'Declined',
          'Discontinued',
          'Reimbursed',
          'Hired',
        ].includes(r.stage),
    )
    .sort((a, b) => a.due.localeCompare(b.due))
  const showReviews = Object.values(data.permissions).some(
    (v) => v.includes('Submit') || v.includes('Approve'),
  )
  const assetMode =
    itGroups.length > 0 &&
    (page === 'IT assets' || !!activeMenu?.id.startsWith('it/'))
  const assetTab = assetMode
    ? resolveAsset(
        itGroups,
        activeMenu?.id.startsWith('it/')
          ? activeMenu.id
          : location.hash.slice(1),
        activeMenu,
      )
    : undefined
  const view = (assetTab || activeMenu)?.route?.[1]
  // Reports and summary counts must not stay on a snapshot from another session.
  const liveView = !!(
    assetMode &&
    !editor &&
    (assetTab?.id.startsWith('it/reports/') ||
      ['Summary', 'stats', 'Devices', 'assetArchive'].includes(view || ''))
  )
  const [assetRevision, revalidate] = useState(0)
  useEffect(() => {
    if (!liveView) return
    let stopped = false,
      busy = false
    const run = async () => {
      if (
        stopped ||
        busy ||
        document.hidden ||
        document.querySelector('dialog[open]')
      )
        return
      busy = true
      try {
        await refresh()
        if (!stopped) revalidate((n) => n + 1)
      } catch (e) {
        if (!stopped) setExitError((e as Error).message)
      } finally {
        busy = false
      }
    }
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    const timer = window.setInterval(run, 30000)
    return () => {
      stopped = true
      window.clearInterval(timer)
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [liveView, view])
  const inventoryView = assetMode && assetTab?.id.startsWith('it/inventory/')
  const assetOverview = assetMode && (view === 'Summary' || view === 'stats') && data.company?.slug === 'layatech'
  const isExchange = assetTab?.id.startsWith('it/exchange/')
  const assetNav = (hash: string) => {
    location.hash = hash
    toggle(false)
    openPanel('')
    setQuick(false)
  }
  const printSelection = (ids: number[]) => {
    setPrintIds(ids)
    assetNav('it/qr/generate-bulk-print')
  }
  const assetOnly = pages.every(
    (p) => p === 'IT assets' || p === 'Menu directory',
  )
  function openMenu(item: MenuItem) {
    const [target, preset] = item.route || []
    if (item.id.startsWith('it/')) {
      setPrintIds(undefined)
      assetNav(item.id)
      return
    }
    if (preset === 'desk:logout') {
      void signOut()
      return
    }
    if (target === 'IT assets' && preset === 'new') location.hash = 'asset-new'
    else if (target === 'IT assets' && preset === 'stickers')
      location.hash = 'stickers'
    else location.hash = 'menu/' + item.id
  }
  const [finder, showFinder] = useState(false)
  const [quick, setQuick] = useState(false)
  useEffect(() => {
    function dismissMenus(target?: EventTarget | null) {
      const element = target instanceof Element ? target : null
      if (!element?.closest('.headerTools')) openPanel('')
      if (!element?.closest('.quick')) setQuick(false)
      document
        .querySelectorAll<HTMLDetailsElement>(
          '.widgetPicker[open], .filterBar details[open]',
        )
        .forEach((menu) => {
          if (!menu.contains(element)) menu.open = false
        })
    }
    const outside = (event: Event) => dismissMenus(event.target)
    const escape = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault()
        dismissMenus()
        showFinder(true)
      }
      if (event.key === 'Escape') {
        dismissMenus()
        toggle(false)
      }
    }
    window.addEventListener('keydown', escape)
    document.addEventListener('click', outside, true)
    return () => {
      window.removeEventListener('keydown', escape)
      document.removeEventListener('click', outside, true)
    }
  }, [])

  useEffect(() => {
    function route() {
      let key = location.hash.slice(1).split('?')[0]
      if (directAssetHome && (!key || key === 'Menu%20directory')) {
        key = itGroups[0].items[0].id
        history.replaceState(null, '', '#' + key)
      }
      setPersonalKey(location.hash.slice(1))
      const shortcut = key.startsWith('it/')
        ? resolveAsset(itGroups, key)
        : key.startsWith('menu/')
          ? directory
              .flatMap((group) => group.items)
              .find((item) => item.id === key.slice(5))
          : undefined
      if (shortcut?.id.startsWith('it/') && shortcut.route?.[0] === 'IT assets')
        lastAssetList.current = location.hash.slice(1)
      setActiveMenu(shortcut)
      setExitError('')
      if (!key.startsWith('it/qr/')) setPrintIds(undefined)
      if (key === 'stickers' && itGroups.length) {
        go('IT assets')
        edit(undefined)
        toggle(false)
        openPanel('')
        showFinder(false)
        setQuick(false)
        window.scrollTo(0, 0)
        return
      }
      if (
        pages.includes('IT assets') &&
        (key.startsWith('asset/') || key === 'stickers' || key === 'asset-new')
      ) {
        const item = latest.current.records.find(
          (r) => r.kind === 'IT assets' && r.assetKey === key.slice(6),
        )
        go('IT assets')
        toggle(false)
        openPanel('')
        showFinder(false)
        setQuick(false)
        if (key.startsWith('asset/') && !item) {
          edit(undefined)
          setExitError(
            'Asset unavailable in this workspace or outside your permission scope.',
          )
        } else if (key === 'asset-new' && !can('IT assets', 'Create')) {
          edit(undefined)
          setExitError('You do not have permission to add assets.')
        } else
          edit({
            kind: 'IT assets',
            item,
            center: key === 'stickers',
            startEditing:
              !!item?.actions.includes('Edit') &&
              new URLSearchParams(location.hash.split('?')[1]).get('edit') ===
                '1',
          })
        window.scrollTo(0, 0)
        return
      }
      const target =
        shortcut?.route?.[0] ||
        (key.startsWith('personal-assets/') && pages.includes('My Assets')
          ? 'My Assets'
          : pages.find((p) => encodeURIComponent(p) === key))
      if (!target && key && !(data.company && (key === 'my-profile'||key.startsWith('scan/'))))
        history.replaceState(null, '', location.pathname + location.search)
      go(target || pages[0] || 'Dashboard')
      toggle(false)
      openPanel('')
      setQuick(false)
      if (inventoryPosition.current?.route !== location.hash) {
        inventoryPosition.current = undefined
        find('')
        setBranch('')
      }
      showFinder(false)
      edit(
        shortcut?.route?.[1] === 'create' && target && can(target, 'Create')
          ? { kind: target }
          : undefined,
      )
      window.scrollTo(0, 0)
    }
    route()
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [
    JSON.stringify(pages),
    JSON.stringify(
      [itGroups, directory].map((groups) =>
        groups.flatMap((g) => g.items.map((i) => i.id)),
      ),
    ),
    JSON.stringify(data.permissions),
    data.user.role,
    data.user.department,
    data.personalPayroll,
    JSON.stringify(data.employeeFeatures),
    data.employeeHourlyPermission,
  ])
  const selectPage = (p: string) => {
    if (!pages.includes(p)) return
    setActiveMenu(undefined)
    edit(undefined)
    const destination = encodeURIComponent(p)
    if (p === 'Employee app' && location.hash.slice(1) === destination)
      window.scrollTo(0, 0)
    location.hash = destination
    openPanel('')
    setQuick(false)
    go(p)
    setBranch('')
    find('')
    toggle(false)
  }
  const primaryModules = assetMode
    ? itGroups.map((g) => ({
        name: g.name,
        target: g.id,
        active: g.items.some((i) => i.id === assetTab?.id),
        open: () => openMenu(g.items[0]),
        items: g.items.map((i) => ({
          name: i.label,
          target: i.route?.[0],
          active: assetTab?.id === i.id,
          open: () => openMenu(i),
        })),
      }))
    : data.employeePortalOnly
      ? directory.map((group) => {
          const first =
            group.items.find(
              (item) => item.route?.[1] !== 'desk:unavailable',
            ) || group.items[0]
          return {
            name: group.name,
            target: first.route?.[0] || 'Employee app',
            active:
              group.items.some((item) => item.id === activeMenu?.id) ||
              (!activeMenu &&
                ((group.id === 'ess-dashboard-menu' &&
                  page === 'Employee app') ||
                  group.items.some(
                    (item) =>
                      item.route?.[0] === page && page !== 'Employee app',
                  ))),
            open: () => openMenu(first),
            items: group.items
              .filter(
                (item, i) =>
                  !['create', 'desk:logout', 'desk:unavailable'].includes(
                    item.route?.[1] || '',
                  ) &&
                  group.items.findIndex(
                    (other) => employeeTabKey(item) === employeeTabKey(other),
                  ) === i,
              )
              .map((item) => ({
                name: item.label,
                target: item.route?.[0],
                active:
                  (activeMenu &&
                    group.items.some((i) => i.id === activeMenu.id) &&
                    employeeTabKey(activeMenu) === employeeTabKey(item)) ||
                  (!activeMenu &&
                    ((page === 'Employee app' &&
                      item.id === 'ess-dashboard-menu-employee-dashboard') ||
                      (page !== 'Employee app' &&
                        !item.route?.[1] &&
                        item.route?.[0] === page))),
                unavailable: item.route?.[1] === 'desk:unavailable',
                open: () => openMenu(item),
              })),
          }
        })
      : sidebarGroups(pages).map((group) => ({
          name: group.name,
          target: group.pages.includes('Dashboard')
            ? 'Dashboard'
            : group.pages[0],
          active: group.pages.includes(page),
          open: () =>
            selectPage(
              group.pages.includes('Dashboard') ? 'Dashboard' : group.pages[0],
            ),
          items: group.pages.map((target) => ({
            name: target,
            target,
            active: page === target,
            open: () => selectPage(target),
          })),
        }))
  const selectedModule = primaryModules.find((module) => module.active)
  const moduleLinks = [...(selectedModule?.items || [])]
  const groupActions =
    directory
      .find((g) => g.name === selectedModule?.name)
      ?.items.filter((i) => i.route?.[1] === 'create') || []
  const commonAttendance =
    data.selfService &&
    !data.employeePortalOnly &&
    (page === 'Dashboard' || (companyAdmin && page === 'Company settings'))
  const attendanceCard = commonAttendance ? (
    <Mobile data={data} personal compact search="" go={selectPage} />
  ) : null

  const begin = (kind: string, item?: Item) => {
    if (kind === 'IT assets' && (item?.assetKey || !item)) {
      location.hash = item ? 'asset/' + item.assetKey : 'asset-new'
      return
    }
    edit({ kind, item })
    openPanel('')
    setQuick(false)
  }
  const compactInventory = inventoryView && data.company?.slug === 'layatech'
  const pageActions = (
    <PageActions>
      {data.onboarding && (
        <button
          className="exportLink"
          onClick={() => showOverlay('Team asset requests')}
        >
          Team asset requests
        </button>
      )}
      {assetMode && (
        <button
          className="exportLink"
          onClick={() =>
            refresh().catch((e) => setExitError(e.message))
          }
        >
          <RefreshCw size={15} /> Refresh
        </button>
      )}
      {data.employeePortalOnly &&
        groupActions.map((item) => (
          <button
            key={item.id}
            className="primary"
            onClick={() => begin(item.route![0])}
          >
            <Plus size={16} />
            {item.label}
          </button>
        ))}
      {(!assetMode ||
        page !== 'IT assets' ||
        (inventoryView &&
          view !== 'assetArchive' &&
          view !== 'parts') ||
        isExchange ||
        view === 'Licenses' ||
        view === 'Balances') && (
        <>
          {page === 'IT assets' && (
            <>
              {!isExchange && view !== 'Licenses' && (
                <button className="exportLink" onClick={assetCenter}>
                  Print QR
                </button>
              )}
              {!isExchange && can(page, 'Create') && (
                <>
                  <button
                    className="exportLink"
                    onClick={() =>
                      edit({ kind: page, balance: true })
                    }
                  >
                    Add balance / license
                  </button>
                  {hasDraft && (
                    <button
                      className="exportLink"
                      onClick={() =>
                        edit({ kind: page, resume: true })
                      }
                    >
                      Resume draft
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {(!isExchange || view === 'imported') &&
            can(page, 'Create') &&
            page in stages && (
              <button
                className="exportLink"
                onClick={() => setImportKind(page)}
              >
                Import CSV
              </button>
            )}
          {(!isExchange || view === 'exports') &&
            can(page, 'Export') && (
              <>
                <a
                  title="Export all permitted records"
                  className="exportLink"
                  href={'/api/v1/export/' + encodeURIComponent(page)}
                >
                  <Download size={15} /> Export CSV
                </a>
                <a
                  title="Download permitted records in Excel"
                  className="exportLink"
                  href={
                    '/api/v1/export/' +
                    encodeURIComponent(page) +
                    '?excel=true'
                  }
                >
                  <Download size={15} /> Excel
                </a>
              </>
            )}
          {!isExchange &&
            !special &&
            !(
              data.employeePortalOnly &&
              groupActions.some((item) => item.route?.[0] === page)
            ) &&
            page !== 'Tickets' &&
            page !== 'Audit log' &&
            (page === 'Employees' ||
              (dashboard
                ? createKinds.length > 0
                : can(page, 'Create'))) && (
              <div className="quick">
                <button
                  className="primary"
                  onClick={() =>
                    dashboard ? setQuick(!quick) : begin(page)
                  }
                >
                  <Plus size={17} />
                  {page === 'Employees'
                    ? 'Add employee'
                    : page === 'IT assets'
                      ? 'Add New Asset'
                      : page === 'Projects'
                        ? 'Add New Project'
                        : 'Create'}
                </button>
                {quick && dashboard && (
                  <div className="popover">
                    {createKinds.map((k) => (
                      <button key={k} onClick={() => begin(k)}>
                        {k}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
        </>
      )}
    </PageActions>
  )
  return (
    <div
      dir={rtl ? 'rtl' : 'ltr'}
      data-layout={layout}
      className={'app preadmin' + (mini ? ' compact' : '')}
      style={
        { '--red': data.company?.primary || '#e41f07' } as React.CSSProperties
      }
    >
      {finder && (
        <WorkspaceSearch
          pages={pages}
          records={records}
          createKinds={createKinds}
          close={() => showFinder(false)}
          navigate={(name) => {
            showFinder(false)
            selectPage(name)
          }}
          create={(kind) => {
            showFinder(false)
            begin(kind)
          }}
          open={(r) => {
            showFinder(false)
            if (r.caseId && can('Commercial cases', 'View'))
              selectPage('Commercial cases')
            else begin(r.kind, r)
          }}
        />
      )}
      {menu && (
        <button
          className="overlay"
          onClick={() => toggle(false)}
          aria-label="Close navigation"
        />
      )}
      <nav className={menu ? 'open' : ''}>
        <CompanyBrand profile={data.company} />
        {assetMode && !directAssetHome && (
          <button
            className="workspaceSwitch"
            title="Return to workspace"
            onClick={() =>
              selectPage(
                assetOnly
                  ? 'Menu directory'
                  : pages.find((p) => p !== 'IT assets')!,
              )
            }
          >
            <ArrowRight size={16} />
            <span>{assetOnly ? 'Menu directory' : 'Back to workspace'}</span>
          </button>
        )}
        <MainLinks
          label={assetMode ? 'IT Asset Management' : 'Main menu'}
          links={primaryModules.map((module) => ({
            name: module.name,
            active: selectedModule?.name === module.name,
            open: module.open,
            icon: assetMode
              ? assetIcon(module.target)
              : (data.employeePortalOnly && employeeIcons[module.name]) ||
                icons[module.target] ||
                FileText,
          }))}
        />
        <div className="account">
          <b>
            <EmployeePhoto person={user} />
          </b>
          <div>
            {user.name}
            <small>{user.jobTitle || user.role}</small>
          </div>
          <button aria-label="Sign out" title="Sign out" onClick={signOut}>
            <LogOut size={16} />
          </button>
        </div>
      </nav>
      <main>
        <header>
          <button
            className="theme miniSwitch"
            aria-label="Toggle sidebar"
            onClick={() => {
              changeLayout(layout === 'Default' ? 'Mini' : 'Default')
            }}
          >
            <PanelLeft size={17} />
          </button>
          <button
            className="plain hamburger"
            aria-label="Menu"
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
          {!companyAdmin || page !== 'Company settings' ? (
            <div className="search">
              <button
                aria-label="Search workspace"
                title="Search all records and pages (Ctrl+K)"
                onClick={() => showFinder(true)}
              >
                <Search size={17} />
              </button>
              <input
                aria-label="Filter this page"
                placeholder={dashboard ? 'Search records' : 'Search this page'}
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </div>
          ) : (
            <CompanyBrand profile={data.company} />
          )}
          {![
            appPage,
            'Company settings',
            'Audit log',
            'Policies',
            'Organization',
            'Role management',
            'Archive',
          ].includes(page) && (
            <select
              aria-label="Branch"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
            >
              <option value="">All branches</option>
              {Array.from(new Set(staff.map((p) => p.branch))).map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          )}
          <div className="headerTools">
            {createKinds.length > 0 && (
              <button
                aria-label="Quick create"
                title="Quick create"
                className="theme addTool"
                onClick={() => {
                  setQuick(false)
                  openPanel(panel === 'create' ? '' : 'create')
                }}
              >
                <Plus size={18} />
              </button>
            )}
            <button
              className="theme"
              aria-label="Refresh workspace"
              onClick={() => location.reload()}
            >
              <RefreshCw size={16} />
            </button>
            <DisplayTools name={pref} />
            <button
              className="theme"
              aria-label="Layout settings"
              onClick={() => openPanel(panel === 'layout' ? '' : 'layout')}
            >
              <Settings2 size={17} />
            </button>
            {!companyAdmin && (
              <button
                className="theme"
                aria-label="Follow-ups"
                onClick={() => openPanel(panel === 'due' ? '' : 'due')}
              >
                <Bell size={16} />
              </button>
            )}
            <button
              className="avatar"
              aria-label="Profile"
              onClick={() => openPanel(panel === 'profile' ? '' : 'profile')}
            >
              <EmployeePhoto person={user} />
            </button>
            {panel && (
              <div className="popPanel card">
                {panel === 'create' ? (
                  <>
                    <h3>Quick create</h3>
                    {createKinds.map((k) => (
                      <button className="line" onClick={() => begin(k)} key={k}>
                        {k}
                        <Plus size={15} />
                      </button>
                    ))}
                  </>
                ) : panel === 'layout' ? (
                  <>
                    <h3>Layout settings</h3>
                    <label>
                      Sidebar
                      <select
                        value={layout}
                        onChange={(e) => changeLayout(e.target.value)}
                      >
                        {[
                          'Default',
                          'Mini',
                          'Hover',
                          'Hidden',
                          'Full width',
                        ].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={rtl}
                        onChange={(e) => {
                          setRtl(e.target.checked)
                          localStorage.setItem(
                            'rtl:' + pref,
                            e.target.checked ? '1' : '0',
                          )
                        }}
                      />{' '}
                      Right to left
                    </label>
                    <button onClick={() => openPanel('')}>Done</button>
                  </>
                ) : panel === 'profile' ? (
                  <>
                    <strong>{user.name}</strong>
                    <p>{user.email}</p>
                    {data.company && (
                      <><button className="line" onClick={() => {
                        openPanel('')
                        location.hash = 'my-profile'
                      }}>My profile &amp; password</button>
                    {(data.personalAssets||assetMode)&&<button onClick={()=>{openPanel('');location.hash='scan/'}}>QR Scanner</button>}</>
                    )}
                    {user.staffNumber && (
                      <p>Employee number · {user.staffNumber}</p>
                    )}
                    {user.workPhone && <p>Work phone · {user.workPhone}</p>}
                    <p>
                      {user.role} · {user.branch}
                    </p>
                    {data.company && (
                      <button
                        onClick={() => {
                          openPanel('')
                          showOverlay('Contact & mailbox')
                        }}
                      >
                        Contact &amp; mailbox
                      </button>
                    )}
                    {data.company && <Authenticator />}
                    <button onClick={signOut}>
                      Sign out / Switch organization
                    </button>
                  </>
                ) : (
                  <>
                    <h3>Follow-ups</h3>
                    {showReviews && (
                      <ReviewNotifications
                        open={() => selectPage('Approvals')}
                      />
                    )}
                    {!upcoming.length && <p>No follow-ups scheduled</p>}
                    {upcoming.slice(0, 6).map((r) => (
                      <button
                        key={r.id}
                        className="line"
                        onClick={() =>
                          r.caseId && can('Commercial cases', 'View')
                            ? selectPage('Commercial cases')
                            : begin(r.kind, r)
                        }
                      >
                        {r.title} · {dateLabel(r.due)}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </header>
        {importKind && (
          <RegisterImport
            kind={importKind}
            columns={[
              'title',
              'stage',
              'due',
              ...(can(importKind, 'Value') ? ['amount'] : []),
              ...(can(importKind, 'Notes') ? ['notes'] : []),
              ...(importKind === 'IT assets'
                ? [
                    'group',
                    'type',
                    'mode',
                    'tag',
                    'serial',
                    'quantity',
                    'condition',
                    'location',
                    'live',
                    'stock',
                    'faulty',
                  ]
                : []),
            ]}
            close={() => setImportKind('')}
            refresh={refresh}
          />
        )}
        {exitError && (
          <div role="alert" className="error">
            {exitError}{' '}
            {exitError.startsWith('Sign-out') && (
              <button onClick={signOut}>Retry sign-out</button>
            )}
          </div>
        )}
        <div className="content">
          {overlay && (
            <FlowDialog name={overlay} close={() => showOverlay('')}>
              {overlay === 'Team asset requests' ? (
                <TeamRequests />
              ) : (
                <ContactPanel email={user.email} />
              )}
            </FlowDialog>
          )}
          {personalKey.startsWith('scan/') && data.company ? <QRScanner data={data} token={personalKey.slice(5)}/> : personalKey === 'my-profile' && data.company ? (
            <MyProfile user={user} company={data.company.display} />
          ) : fullAsset && editor ? (
            <AssetPage
              key={
                editor.center
                  ? 'center'
                  : editor.item?.id || editor.origin?.id || 'new'
              }
              {...editor}
              data={data}
              refresh={refresh}
              close={assetClose}
              openCenter={assetCenter}
            />
          ) : (
            <>
              <div className={'row heading' + (dashboard ? '' : ' pageTitle') + (assetOverview ? ' aoHeading' : '')}>
                <div>
                  {!assetMode &&
                    !(data.employeePortalOnly && page === 'Employee app') &&
                    (showBrandName(data.company) ||
                      selectedModule?.name ||
                      activeMenu?.label) && (
                      <small>
                        {showBrandName(data.company)
                          ? companyName(data.company, 'Laya Tech') + ' / '
                          : ''}
                        {activeMenu?.label && activeMenu.label !== page
                          ? page
                          : selectedModule?.name || page}
                      </small>
                    )}
                  <h1>
                    {assetMode
                      ? assetOverview ? 'Asset Dashboard' : view === 'serviceDashboard' ? 'Help Desk Dashboard' : selectedModule?.name
                      : activeMenu?.id === 'ess-assets-overview'
                        ? 'My Assets'
                        : activeMenu?.label ||
                          (dashboard
                            ? profile.title
                            : page === 'Employee app'
                              ? data.employeePortalOnly
                                ? 'Employee Dashboard'
                                : 'Employee Self-Service'
                              : page)}
                  </h1>
                  {location.pathname.includes('/org/layatech-demo/') && (
                    <small className="demoFlag">Demo data</small>
                  )}
                </div>
                {assetOverview && pageActions}
                {compactInventory && (
                  <div className="inventoryMenus">
                    {moduleLinks.length > 1 && (
                      <select
                        aria-label="Inventory view"
                        value={moduleLinks.findIndex((item) => item.active)}
                        onChange={(event) => moduleLinks[event.target.selectedIndex]?.open()}
                      >
                        {moduleLinks.map((item, index) => (
                          <option key={item.name} value={index}>{item.name}</option>
                        ))}
                      </select>
                    )}
                    <InventoryActions key={assetTab?.id}>{pageActions}</InventoryActions>
                  </div>
                )}
              </div>
              {!compactInventory && selectedModule && moduleLinks.length > 1 && (
                <ModuleNav label={selectedModule.name} links={moduleLinks} />
              )}
              {!compactInventory && !assetOverview && view !== 'serviceDashboard' && view !== 'serverConfig' && view !== 'serverPower' && pageActions}
              {companyAdmin && attendanceCard}
              {!(companyAdmin && page === 'Projects') && (
                <Operations
                  key={activeMenu?.id || page}
                  operation={
                    view?.startsWith('ops:') ? view.slice(4) : undefined
                  }
                  page={page}
                  data={data}
                  refresh={refresh}
                />
              )}
              {page === 'Support queue' ? (
                <Tickets
                  records={[]}
                  internal
                  manager={data.mobile === 'manage'}
                  userId={user.id}
                  search={search}
                />
              ) : page === 'My Assets' ? (
                <PersonalAssets
                  data={data}
                  open={selectPage}
                  section={
                    view?.startsWith('personal:')
                      ? Number(view.split(':')[1])
                      : undefined
                  }
                  route={personalKey}
                />
              ) : page === 'Tickets' ? (
                <>
                  <Tickets
                    records={list}
                    add={can(page, 'Create') ? () => begin(page) : undefined}
                    open={(r) => begin(page, r)}
                  />
                  <details className="card">
                    <summary>Register, calendar &amp; board</summary>
                    <Register
                      rows={list}
                      preset={view}
                      stages={stages[page]}
                      monetary={data.money}
                      format={money}
                      date={dateLabel}
                      open={(r) => begin(page, r)}
                    />
                  </details>
                </>
              ) : data.employeePortalOnly && view === 'desk:assetTickets' ? (
                <Tickets personal assetOnly records={[]} />
              ) : data.employeePortalOnly && view === 'desk:tickets' ? (
                <Tickets
                  key={activeMenu?.id}
                  search={search}
                  records={visible.filter(
                    (r) => r.kind === 'Tickets' && r.owner === user.id,
                  )}
                  personal
                  open={(r) => begin('Tickets', r)}
                />
              ) : data.employeePortalOnly &&
                view === 'desk:service' &&
                [
                  'IT Support',
                  'Accounts Support',
                  'HR Support',
                  'Create Support Ticket',
                ].includes(activeMenu!.label) ? (
                <TicketForm
                  key={activeMenu?.id}
                  kind={activeMenu!.label}
                  onSaved={() => {
                    location.hash = 'menu/ess-support-my-tickets'
                  }}
                />
              ) : page === 'Team activity' ? (
                <TeamActivity
                  data={data}
                  refresh={refresh}
                  search={search}
                  assign={(assignedTo) => edit({ kind: 'Tasks', assignedTo })}
                  open={(item) => begin('Tasks', item)}
                />
              ) : page === 'Projects' ||
                (data.employeePortalOnly && view === 'projectBoard') ? (
                <Projects
                  notice={projectNotice}
                  notify={setProjectNotice}
                  data={data}
                  records={visible.filter((r) => r.kind === 'Projects')}
                  refresh={refresh}
                  open={(r) => begin('Projects', r)}
                  copy={(r) => edit({ kind: 'Projects', origin: r })}
                  task={(r) => edit({ kind: 'Tasks', origin: r })}
                />
              ) : data.employeePortalOnly && view === 'space' ? (
                <EmployeeSpace
                  key={activeMenu?.id}
                  data={data}
                  label={
                    activeMenu!.label === 'Notifications & Announcements'
                      ? 'All Notifications'
                      : activeMenu!.label
                  }
                />
              ) : data.employeePortalOnly && view?.startsWith('desk:') ? (
                <EmployeeDesk
                  key={activeMenu?.id}
                  data={data}
                  label={activeMenu!.label}
                  mode={view.slice(5)}
                  open={selectPage}
                />
              ) : page === 'Menu directory' ? (
                <MenuDirectory groups={directory} open={openMenu} />
              ) : page === 'Menu management' ? (
                <MenuManagement refresh={refresh} />
              ) : page === 'Holiday calendar' ? (
                <HolidayCalendar />
              ) : page === 'Attendance policy' ? (
                <AttendancePolicy />
              ) : page === 'Designation management' ? (
                <DesignationManagement refresh={refresh} />
              ) : page === 'Approval simulation' ? (
                <ApprovalSimulation data={data} />
              ) : page === 'Organization overview' ? (
                <OrganizationOverview
                  key={activeMenu?.id}
                  data={data}
                  initialMode={view}
                  open={selectPage}
                />
              ) : page === 'Personal settings' ? (
                <section className="card">
                  <h2>My account</h2>
                  {user.designation && <p>Designation · {user.designation}</p>}
                  <p>
                    {user.name} · {user.email}
                  </p>
                  <p>
                    {user.jobTitle || user.role} · {user.department} ·{' '}
                    {user.branch}
                  </p>
                  <label>
                    Theme <Theme name={pref} />
                  </label>
                  {data.company && !companyAdmin && <Authenticator />}
                  {data.mobile === 'employee' && !data.employeePortalOnly && (
                    <StaffInbox data={data} />
                  )}
                </section>
              ) : page === 'Notifications' ? (
                <section className="card">
                  {showReviews && (
                    <ReviewNotifications open={() => selectPage('Approvals')} />
                  )}
                  <h2>Scheduled follow-ups</h2>
                  {!upcoming.length && <p>No follow-ups scheduled.</p>}
                  {upcoming.map((record) => (
                    <button
                      className="line"
                      key={record.id}
                      onClick={() =>
                        record.caseId && can('Commercial cases', 'View')
                          ? selectPage('Commercial cases')
                          : begin(record.kind, record)
                      }
                    >
                      {record.title} · {dateLabel(record.due)}
                    </button>
                  ))}
                </section>
              ) : page === 'Reports' ? (
                <WorkspaceReports
                  key={activeMenu?.id}
                  data={data}
                  initialRegister={view}
                  open={selectPage}
                  money={money}
                />
              ) : page === 'IT assets' && view === 'assetArchive' ? (
                <ArchiveList
                  refresh={refresh}
                  search={search}
                  assetsOnly
                  revision={assetRevision}
                />
              ) : page === 'IT assets' && view === 'serviceDashboard' ? (
                <Repairs key="service-dashboard" dashboard={{
                  search,
                  assets: records.filter(r=>r.kind==='IT assets' && (!branch || r.branch===branch)).map(r=>r.id),
                  create: pages.includes('Tickets') && can('Tickets','Create') ? ()=>begin('Tickets') : undefined,
                  assign: data.mobile==='manage' && pages.includes('Support queue') ? ()=>assetNav('it/service/support-queue') : undefined,
                  edit: !!can('IT assets','Edit'),
                }} />
              ) : page === 'IT assets' && view === 'directRepairs' ? (
                <Repairs />
              ) : page === 'IT assets' &&
                assetMode &&
                view?.startsWith('qr:') ? (
                <AssetPage
                  center
                  mode={view.slice(3)}
                  selectedIds={printIds}
                  data={data}
                  refresh={refresh}
                  close={() => assetNav('it/inventory/all-assets')}
                  openCenter={assetCenter}
                />
              ) : page === 'IT assets' &&
                assetMode &&
                ![
                  'Devices',
                  'available',
                  'assigned',
                  'repairing',
                  'retired',
                  'faults',
                  'Summary',
                  'All records',
                  'Balances',
                  'Licenses',
                  'Asset approvals',
                ].includes(view || '') ? (
                <AssetWork
                  createAsset={can('IT assets','Create') ? () => begin('IT assets') : undefined}
                  importAssets={can('IT assets','Create') ? () => setImportKind('IT assets') : undefined}
                  exportAllowed={can('IT assets','Export')}
                  key={assetTab?.id}
                  view={view || ''}
                  data={data}
                  rows={list}
                  refresh={refresh}
                  open={(item) => begin('IT assets', item)}
                />
              ) : page === 'IT assets' ? (
                <Assets
                  position={inventoryPosition}
                  managed={assetMode}
                  compactInventory={compactInventory}
                  printSelection={printSelection}
                  navigate={assetNav}
                  refresh={refresh}
                  key={assetTab ? personalKey : activeMenu?.id || page}
                  initialView={view}
                  data={data}
                  rows={list}
                  open={(r) => begin(page, r)}
                  update={(r) => {
                    if (r.assetKey) assetNav('asset/' + r.assetKey + '?edit=1')
                    else edit({ kind: page, item: r, startEditing: true })
                  }}
                  tag={(origin) => edit({ kind: page, origin })}
                  format={money}
                  date={dateLabel}
                />
              ) : (page === appPage && data.mobile) ||
                (page === 'Employee app' && data.selfService) ? (
                <Mobile
                  key={data.employeePortalOnly ? activeMenu?.id : page}
                  section={view}
                  personal={page === 'Employee app'}
                  createTicket={
                    pages.includes('Tickets') &&
                    data.permissions.Tickets?.includes('Create')
                      ? () => begin('Tickets')
                      : undefined
                  }
                  data={data}
                  search={search}
                  go={selectPage}
                />
              ) : page === 'Company settings' ? (
                <>
                  <Company
                    governance={companyAdmin}
                    roles={
                      pages.includes('Role management')
                        ? () => selectPage('Role management')
                        : undefined
                    }
                    key={activeMenu?.id || page}
                    initialTab={view}
                    refresh={refresh}
                  />
                </>
              ) : page === 'Archive' ? (
                <ArchiveList refresh={refresh} search={search} />
              ) : page === 'Role management' ? (
                <AccessPanel data={data} search={search} refresh={refresh} />
              ) : page === 'Commercial cases' ? (
                <Commercial
                  key={activeMenu?.id || page}
                  initialStage={
                    view?.startsWith('stage:') ? view.slice(6) : undefined
                  }
                  data={data}
                  refresh={refresh}
                  search={search}
                  branch={branch}
                />
              ) : special ? (
                <Enterprise
                  key={activeMenu?.id || page}
                  initialReview={view}
                  page={page}
                  data={data}
                  refresh={refresh}
                  branch={branch}
                  search={search}
                />
              ) : (
                <>
                  {dashboard && (
                    <>
                      {page === 'Dashboard' && data.company && (
                        <PortalNavigation pages={pages} open={selectPage} />
                      )}
                      <div
                        className={
                          attendanceCard ? 'roleDashboardTop' : undefined
                        }
                      >
                        <Analytics
                          key={profile.key}
                          data={data}
                          open={(r) =>
                            r.caseId && can('Commercial cases', 'View')
                              ? selectPage('Commercial cases')
                              : begin(r.kind, r)
                          }
                          rows={visible}
                          go={selectPage}
                          coordination={coordination}
                          pref={pref}
                          format={money}
                        />
                        {attendanceCard}
                      </div>
                      <div className="grid">
                        <section className="card">
                          <h3>
                            {coordination
                              ? 'Scheduled work'
                              : 'Register overview'}
                          </h3>
                          {showReviews && <ReviewSummary go={selectPage} />}
                          {Object.keys(stages).map((k) => {
                            const n = (
                              coordination ? upcoming : visible
                            ).filter((r) => r.kind === k).length
                            return (
                              <button
                                className="line"
                                key={k}
                                onClick={() => selectPage(k)}
                              >
                                {k}
                                <b>{n}</b>
                              </button>
                            )
                          })}
                        </section>
                        <section className="card" id="followups">
                          <h3>Upcoming follow-ups</h3>
                          {upcoming.length ? (
                            upcoming.map((r) => (
                              <button
                                className="line"
                                key={r.id}
                                onClick={() =>
                                  r.caseId && can('Commercial cases', 'View')
                                    ? selectPage('Commercial cases')
                                    : begin(r.kind, r)
                                }
                              >
                                {r.title}
                                <small>{dateLabel(r.due)}</small>
                              </button>
                            ))
                          ) : (
                            <div className="empty">
                              <CalendarDays />
                              No follow-ups scheduled
                              {can('Tasks', 'Create') && (
                                <button onClick={() => begin('Tasks')}>
                                  Add a task
                                </button>
                              )}
                            </div>
                          )}
                        </section>
                      </div>
                    </>
                  )}
                  <section className="card table">
                    <h3>
                      {dashboard
                        ? 'Recent records'
                        : page === 'Company settings'
                          ? 'Organization administration'
                          : page === 'Employees'
                            ? companyAdmin
                              ? 'User management'
                              : 'People'
                            : page === 'Audit log'
                              ? 'Activity'
                              : list.length + ' records'}
                    </h3>
                    {page === 'Employees' && companyAdmin && data.company ? (
                      <UserAccounts
                        people={employees}
                        adminId={user.id}
                        refresh={refresh}
                      />
                    ) : page === 'Employees' ? (
                      <div className="scroll">
                        <table className="directory">
                          <thead>
                            <tr>
                              <th>Employee</th>
                              <th>Department</th>
                              <th>Team</th>
                              <th>Branch</th>
                              <th>Role</th>
                            </tr>
                          </thead>
                          <tbody>
                            {!employees.length && (
                              <tr>
                                <td colSpan={5}>
                                  <div className="empty">
                                    No matching employees
                                  </div>
                                </td>
                              </tr>
                            )}
                            {employees.map((p) => (
                              <tr key={p.id}>
                                <td>
                                  <div className="personCell">
                                    <span className="initial">
                                      {p.name.slice(0, 1).toUpperCase()}
                                    </span>
                                    <span>
                                      {p.name}
                                      <small>{p.email}</small>
                                    </span>
                                  </div>
                                </td>
                                <td>{p.department}</td>
                                <td>{p.team}</td>
                                <td>{p.branch}</td>
                                <td>
                                  <b>{p.role}</b>
                                  {p.active !== undefined &&
                                    user.role === 'MD' && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          if (
                                            !confirm(
                                              'Change portal access for ' +
                                                p.name +
                                                '?',
                                            )
                                          )
                                            return
                                          try {
                                            await api(
                                              'portal/access/' + p.id,
                                              { active: !p.active },
                                              'PUT',
                                            )
                                            await refresh()
                                          } catch (e) {
                                            alert((e as Error).message)
                                          }
                                        }}
                                      >
                                        {p.active ? 'Suspend' : 'Reactivate'}
                                      </button>
                                    )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : page === 'Audit log' ? (
                      !events.length ? (
                        <div className="empty">
                          {search ? 'No matching activity' : 'No activity yet'}
                        </div>
                      ) : (
                        events.map((a, i) => (
                          <div className="line auditEvent" key={i}>
                            <Activity size={16} />
                            {a.name} · {a.action}
                            <small>{new Date(a.at).toLocaleString()}</small>
                          </div>
                        ))
                      )
                    ) : list.length || search || branch ? (
                      <Register
                        key={activeMenu?.id || page}
                        preset={view}
                        rows={list}
                        stages={stages[page]}
                        monetary={data.money}
                        format={money}
                        date={dateLabel}
                        open={(r) =>
                          r.caseId && can('Commercial cases', 'View')
                            ? selectPage('Commercial cases')
                            : begin(r.kind, r)
                        }
                      />
                    ) : (
                      <div className="empty">
                        {search ? 'No matching records' : 'No records yet'}
                        {(dashboard
                          ? createKinds.length > 0
                          : can(page, 'Create')) && (
                          <button
                            onClick={() =>
                              begin(dashboard ? createKinds[0] : page)
                            }
                          >
                            Create a record
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                </>
              )}
            </>
          )}
        </div>
        <footer>© 2026 Laya Tech Pvt. Ltd. · LAYA CRM</footer>
      </main>
      {editor && !fullAsset && (
        <Editor
          {...editor}
          data={data}
          refresh={refresh}
          onSaved={() => {
            if (editor.kind === 'Projects')
              setProjectNotice(
                editor.item ? 'Project updated.' : 'Project created.',
              )
          }}
          close={() => edit(undefined)}
        />
      )}
    </div>
  )
}
function Portal({
  data,
  refresh,
}: {
  data: Workspace
  refresh: () => Promise<void>
}) {
  const [error, fail] = useState(''),
    [kind, setPortalPage] = useState(''),
    [busy, lock] = useState(false)
  const customer = data.user.role === 'Customer'
  const portalGroup = menuInventory.find(
    (group) => group.id === (customer ? 'c05' : 'c06'),
  )
  const portalMenus =
    portalGroup?.items.filter((item) => {
      const target = item.route?.[0]
      return (
        target === '' ||
        target === '@profile' ||
        target === '@notices' ||
        (target === '@delivery' && Boolean(data.stages['Purchase orders'])) ||
        (target === '@request' &&
          data.portalCreate &&
          data.stages[customer ? 'Tickets' : 'Quotations']) ||
        Boolean(target && data.stages[target])
      )
    }) || []
  const destinations = portalMenus.filter(
    (item, i) =>
      item.route?.[0] !== '@request' &&
      portalMenus.findIndex((other) => other.route?.[0] === item.route?.[0]) ===
        i,
  )
  const request = portalMenus.find((i) => i.route?.[0] === '@request')
  function choose(target: string) {
    const entry = destinations.find((i) => i.route?.[0] === target)
    if (entry) location.hash = 'menu/' + entry.id
  }
  useEffect(() => {
    const sync = () => {
      const link = portalMenus.find((i) => location.hash === '#menu/' + i.id)
      const destination = link?.route?.[0] || ''
      setPortalPage(destination === '@request' ? '' : destination)
      if (destination === '@request')
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLInputElement>(
              '.partnerPortal input[name="subject"]',
            )
            ?.focus(),
        )
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [JSON.stringify(portalMenus)])
  const specialPortalPage =
    kind === '@profile' || kind === '@notices' || kind === '@delivery'
  const rows = data.records.filter((record) => {
    if (kind === '@notices') return Boolean(record.due)
    if (kind === '@delivery')
      return record.kind === 'Purchase orders' && Boolean(record.due)
    return !kind || record.kind === kind
  })
  if (kind === '@notices' || kind === '@delivery')
    rows.sort((left, right) => left.due.localeCompare(right.due))
  return (
    <PortalShell
      brand={<CompanyBrand profile={data.company} />}
      links={destinations.map((i) => ({
        name: i.label,
        active: kind === i.route?.[0],
        icon: icons[i.route?.[0] || 'Dashboard'] || FileText,
        open: () => choose(i.route?.[0] || ''),
      }))}
    >
      <div className="preadmin partnerPortal">
        <section className="mHead">
          <div className="mRow">
            <DisplayTools />
            <button
              onClick={async () => {
                try {
                  await api('logout', {})
                  location.reload()
                } catch {
                  fail('Could not sign out. Try again.')
                }
              }}
            >
              Sign out
            </button>
          </div>
          <h2>
            {destinations.find((i) => i.route?.[0] === kind)?.label ||
              data.user.role + ' dashboard'}
          </h2>
          Welcome, {data.user.name}
        </section>
        <PageActions>
          {request && (
            <button
              className="primary"
              onClick={() => {
                if (specialPortalPage) location.hash = 'menu/' + request.id
                else
                  document
                    .querySelector<HTMLInputElement>(
                      '.partnerPortal input[name="subject"]',
                    )
                    ?.focus()
              }}
            >
              {request.label}
            </button>
          )}
          <button
            className="exportLink"
            onClick={() => refresh().catch(() => fail('Unable to refresh.'))}
          >
            Refresh
          </button>
        </PageActions>
        <div className="mMetrics">
          {Object.keys(data.stages).map((k) => (
            <button
              key={k}
              className="card"
              aria-pressed={kind === k}
              onClick={() => choose(kind === k ? '' : k)}
            >
              <strong>{data.records.filter((r) => r.kind === k).length}</strong>
              {k}
            </button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        {!specialPortalPage &&
          data.portalCreate &&
          data.stages[customer ? 'Tickets' : 'Quotations'] && (
            <form
              className="card"
              onSubmit={async (e) => {
                e.preventDefault()
                const f = e.currentTarget
                lock(true)
                fail('')
                try {
                  await api('portal/request', {
                    title: new FormData(f).get('subject'),
                  })
                  f.reset()
                  choose(customer ? 'Tickets' : 'Quotations')
                  await refresh()
                } catch (err) {
                  fail((err as Error).message)
                } finally {
                  lock(false)
                }
              }}
            >
              <label>
                {customer ? 'Service request' : 'Quotation summary'}
                <input name="subject" required maxLength={160} />
              </label>
              <button className="primary" disabled={busy}>
                {customer ? 'Open ticket' : 'Submit quotation'}
              </button>
            </form>
          )}
        {customer && kind === 'Tickets' ? (
          <Tickets
            records={rows}
            feedback={(r) =>
              ['Resolved', 'Closed'].includes(r.stage) ? (
                <TicketFeedback row={r} refresh={refresh} />
              ) : null
            }
          />
        ) : kind === '@profile' ? (
          <section className="card">
            <MyProfile user={data.user} company={data.company?.display || ""} />
            <ContactPanel email={data.user.email} />
          </section>
        ) : (
          <section className="card">
            <div className="mRow">
              <h3>
                {kind === '@notices'
                  ? 'Scheduled follow-ups'
                  : kind === '@delivery'
                    ? 'Purchase order delivery schedule'
                    : kind || 'Shared records'}
              </h3>
            </div>
            {!rows.length && <p>No shared records yet.</p>}
            {rows.map((r) => (
              <div key={r.id} className="mRow">
                <span>
                  {r.kind} #{r.id} · {r.title}
                </span>
                <small>{r.due}</small>
                <b>{r.stage}</b>
                {customer &&
                  r.kind === 'Tickets' &&
                  ['Resolved', 'Closed'].includes(r.stage) && (
                    <TicketFeedback row={r} refresh={refresh} />
                  )}
              </div>
            ))}
          </section>
        )}
      </div>
    </PortalShell>
  )
}

function Application() {
  const [data, setData] = useState<Workspace>(),
    [setup, setSetup] = useState<boolean>(),
    [error, setError] = useState('')
  async function refresh() {
    try {
      setData(await api('workspace'))
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setData(undefined)
      throw e
    }
  }
  useEffect(() => {
    api('status')
      .then(async (result) => {
        try {
          await refresh()
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 401)) throw e
        }
        setSetup(result.setup)
      })
      .catch(() =>
        setError('Workspace unavailable. Check the API and refresh.'),
      )
  }, [])
  if (data?.portal && !/^#(activate|reset)/.test(location.hash))
    return <Portal data={data} refresh={refresh} />
  if (data && !/^#(activate|reset)(\/|$)/.test(location.hash))
    return (
      <Home
        data={data}
        refresh={refresh}
        exit={async () => {
          await api('logout', {})
          history.replaceState(null, '', location.pathname + location.search)
          setData(undefined)
          setSetup(false)
        }}
      />
    )
  if (setup === undefined)
    return error ? (
      <div className="loading" role="alert">
        {error} <button onClick={() => location.reload()}>Retry</button>
      </div>
    ) : (
      <div className="initialLoad" role="status">
        <strong>Opening LAYA CRM…</strong>
        <div />
        <div />
        <div />
      </div>
    )
  return <Entry refresh={refresh} />
}
if ('serviceWorker' in navigator && location.port !== '5180')
  navigator.serviceWorker.register('/sw.js').catch(() => {})
createRoot(document.getElementById('root')!).render(
  location.pathname === '/mail/callback' ? <MailboxResult /> : <Application />,
)

function ArchiveList({
  refresh,
  search,
  assetsOnly = false,
  revision = 0,
}: {
  revision?: number
  refresh: () => Promise<void>
  search: string
  assetsOnly?: boolean
}) {
  const [purging, purge] = useState<number>()
  const [rows, set] = useState<
      (Item & { at: string; tag?: string; canPurge?: boolean })[]
    >([]),
    [error, fail] = useState('')
  const [restoring, setRestoring] = useState<number>()
  const [notice, setNotice] = useState('')
  const readPage = usePageRead()
  async function load() {
    set(await readPage('archive'))
  }
  useEffect(() => {
    load().catch((e) => fail(e.message))
  }, [revision])
  const results = rows.filter(
    (r) =>
      (!assetsOnly || r.kind === 'IT assets') &&
      [r.kind, r.title, r.tag]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  return (
    <section className="card">
      <h3>{assetsOnly ? 'Deleted assets' : 'Archived records'}</h3>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!error && !results.length && (
        <p>
          {search
            ? 'No matching archived records.'
            : 'No archived records available.'}
        </p>
      )}
      {results.map((r) => (
        <div className="line" key={r.id}>
          {r.tag && r.tag !== r.title && <strong>{r.tag}</strong>}
          {r.title} · {r.kind} · {dateLabel(r.at)}
          <button
            className="primary"
            disabled={restoring !== undefined}
            onClick={async () => {
              setRestoring(r.id)
              fail('')
              setNotice('')
              try {
                await api('records/' + r.id + '/restore', {
                  version: r.version,
                })
                await refresh()
                await load()
                setNotice((r.tag || r.title) + ' restored.')
              } catch (e) {
                fail((e as Error).message)
              } finally {
                setRestoring(undefined)
              }
            }}
          >
            {restoring === r.id ? 'Restoring…' : 'Restore'}
          </button>
          {r.canPurge && (
            <button className="erase" onClick={() => purge(r.id)}>
              Permanently Delete
            </button>
          )}
          {purging === r.id && (
            <FlowDialog
              name="Permanently Delete"
              close={() => purge(undefined)}
            >
              <form
                className="flow"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget)
                  if (f.get('tag') !== r.tag) {
                    fail('Enter the exact tag.')
                    return
                  }
                  setRestoring(r.id)
                  fail('')
                  try {
                    await api('assets/' + r.id + '/purge', {
                      version: r.version,
                      tag: f.get('tag'),
                      reason: f.get('reason'),
                    })
                    purge(undefined)
                    await refresh()
                    await load()
                    setNotice('Device permanently removed.')
                  } catch (e) {
                    fail((e as Error).message)
                  } finally {
                    setRestoring(undefined)
                  }
                }}
              >
                <p>
                  This cannot be undone. Linked records and retained devices are
                  protected.
                </p>
                <label>
                  Type {r.tag}
                  <input name="tag" required />
                </label>
                <label>
                  Removal reason
                  <input name="reason" minLength={8} maxLength={500} required />
                </label>
                {error && <p role="alert">{error}</p>}
                <button className="primary" disabled={restoring !== undefined}>
                  Confirm permanent removal
                </button>
              </form>
            </FlowDialog>
          )}
        </div>
      ))}
    </section>
  )
}
