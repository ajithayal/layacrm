import {
  AssetFrame,
  AssetSummary,
  CoverageBars,
  Assignment,
  RepairPanel,
  WorkHistory,
  useAssetRepairs,
} from './AssetView'
import { AppWindow, Network, ArrowUpCircle } from 'lucide-react'
import { HardwarePanel, useCatalog, changePreview } from './Hardware'
import { ModuleNav } from './ModuleNav'
import { DeleteAsset } from './Assets'
import { useRef, useState, useEffect, type ReactNode } from 'react'
import {
  ArrowLeft,
  Box,
  MapPin,
  UserRound,
  Cpu,
  Files,
  ShieldCheck,
  QrCode,
  IndianRupee,
  History,
  Wrench,
  ArrowRightLeft,
  ClipboardList,
  Clock3,
  Tags,
  CloudUpload,
  Printer,
  PencilLine,
  FileDown,
  MoreHorizontal,
  UserPlus,
  RotateCcw,
  Save,
  X,
  ImagePlus,
  Check,
  ArrowUpRight,
  Plus,
  type LucideIcon,
} from 'lucide-react'
import { api, type Workspace } from './main'
import { Designer, Center, type Profile } from './StickerDesigner'
import {
  categories,
  deviceLabel,
  family,
  preset,
  config,
  link,
  scan,
  output,
  sheets,
  printLabels,
  svg,
  raster,
  readable,
  type Config,
  type AssetRow,
  type Settings,
  type Sticker,
} from './labels'
import './assetPage.css'

type Values = Record<string, string>
type Entry = { actor: string; action: string; at: string; note: string }
type Props = {
  item?: AssetRow
  origin?: AssetRow
  data: Workspace
  close: () => void
  refresh: () => Promise<void>
  center?: boolean
  startEditing?: boolean
  mode?: string
  selectedIds?: number[]
  resume?: boolean
  openCenter: () => void
}
const states: Values = {
  'In stock': 'Stock',
  Assigned: 'Live',
  'Stock fault': 'Stock fault',
  'Under repair': 'Under repair',
  Retired: 'Retired',
}
const fileTypes = [
  'Asset photograph',
  'Purchase invoice',
  'Purchase order',
  'Warranty certificate',
  'AMC document',
  'Other',
]
const names: Values = {
  title: 'Asset name',
  tag: 'Asset ID',
  group: 'Group',
  type: 'Category',
  subcategory: 'Subcategory',
  make: 'Manufacturer / OEM',
  model: 'Model number',
  serial: 'Serial number',
  quantity: 'Quantity',
  condition: 'Asset condition',
  stage: 'Asset status',
  description: 'Description',
  issue: 'Fault / issue',
  cpu: 'CPU / processor',
  ram: 'RAM / memory',
  ssd: 'SSD capacity',
  hdd: 'HDD / graphics card',
  mouse: 'Mouse and serial no.',
  bag: 'Laptop bag',
  os: 'Operating system',
  lan: 'LAN MAC address',
  wlan: 'WLAN MAC address',
  physicalIp: 'Physical IP',
  ip: 'IP address',
  login: 'Login name',
  userAccount: 'User account',
  adminAccount: 'Admin account',
  poe: 'PoE',
  wan: 'WAN',
  wifi: 'Wi-Fi standard',
  dpi: 'DPI',
  raid: 'RAID',
  rackUnits: 'Rack units',
  night: 'Night vision',
  vendor: 'Vendor',
  purchaseOrder: 'Purchase order number',
  invoice: 'Invoice number',
  purchaseDate: 'Purchase date',
  price: 'Unit price (₹)',
  gst: 'GST (%)',
  total: 'Total asset value (₹)',
  payment: 'Payment status',
  depreciation: 'Depreciation method',
  usefulLife: 'Useful life (years)',
  residual: 'Residual value (₹)',
  warrantyType: 'Warranty type',
  warrantyStart: 'Warranty start',
  warrantyEnd: 'Warranty expiry',
  provider: 'AMC provider',
  amcStart: 'AMC start',
  amcEnd: 'AMC expiry',
  support: 'Support contact',
  org: 'Organization',
  siteBranch: 'Branch',
  location: 'Work location',
  department: 'Department',
  building: 'Building',
  floor: 'Floor',
  area: 'Room / area',
  rack: 'Rack location',
  division: 'Division',
  custodian: 'Assigned employee',
  assignedDate: 'Assignment date',
  manager: 'Reporting manager',
  owner: 'Record owner',
  due: 'Follow-up date',
  source: 'Related record',
  remarks: 'Asset remarks',
  notes: 'Internal notes',
  comments: 'Comments',
  tags: 'Asset tags',
}
const basics =
  'tag title type subcategory group make model serial quantity condition stage issue description'
const finance =
  'vendor purchaseOrder invoice purchaseDate price gst total payment depreciation usefulLife residual'
const coverage =
  'warrantyType warrantyStart warrantyEnd provider amcStart amcEnd support'
const place = 'org siteBranch location building floor area rack'
const person = 'custodian department division assignedDate manager owner'
const privateKeys =
  'lan wlan physicalIp ip login userAccount adminAccount comments remarks notes'.split(
    ' ',
  )
const core =
  'group type tag serial quantity condition issue custodian location floor department division area make model mouse os cpu hdd ssd ram bag lan wlan login userAccount adminAccount ip physicalIp remarks comments'.split(
    ' ',
  )
const dates =
  'purchaseDate warrantyStart warrantyEnd amcStart amcEnd assignedDate due'.split(
    ' ',
  )
const numbers = 'quantity price gst usefulLife residual'.split(' ')
const fixed = 'org total'.split(' ')
const fields = (list: string) => list.split(' ').filter(Boolean)
const label = (k: string) =>
  k.startsWith('custom:')
    ? k.slice(7)
    : names[k] || k[0].toUpperCase() + k.slice(1)
const dt = (d: string) =>
  new Date(d).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
const money = (n: number) =>
  n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
const pick: Record<string, string[]> = {
  stage: Object.keys(states),
  payment: ['Unpaid', 'Partially paid', 'Paid', 'Not applicable'],
  depreciation: [
    'Straight line',
    'Written down value',
    'Units of production',
    'None',
  ],
  warrantyType: ['Manufacturer', 'Extended', 'On-site', 'Carry-in', 'None'],
}
function photo(file: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(Error('Cannot read file'))
    r.readAsDataURL(file)
  })
}
function initial(
  row: AssetRow | undefined,
  origin: AssetRow | undefined,
  data: Workspace,
  c: Config,
) {
  const a = row?.asset,
    t = String(a?.type || origin?.asset?.type || 'Laptop')
  const key = row?.assetKey || crypto.randomUUID()
  const group = String(
    data.assetWorkspace?.fixedGroup ||
      a?.group ||
      origin?.asset?.group ||
      data.company!.display,
  )
  const bucket = origin?.asset?.live
    ? 'live'
    : origin?.asset && origin.asset.stock > origin.asset.faulty
      ? 'stock'
      : 'faulty'
  const id = 'AST-' + key.replaceAll('-', '').slice(0, 12).toUpperCase()
  const state: Values = {
    ...Object.fromEntries(
      Object.entries(a || {}).map(([k, v]) => [k, String(v)]),
    ),
    title: row?.title || '',
    type: t,
    tag: String(a?.tag || id),
    group,
    stage:
      row?.stage ||
      (origin
        ? { live: 'Assigned', stock: 'In stock', faulty: 'Stock fault' }[bucket]
        : 'In stock'),
    org: data.company!.display,
    owner: String(row?.owner || data.user.id),
    quantity: String(a?.quantity || 1),
    condition: row ? String(a?.condition || '') : 'Working',
    siteBranch: row?.branch || data.user.branch,
    due: row?.due || '',
    notes: row?.notes || '',
    source: row?.source ? String(row.source) : '',
    bucket,
    price: row?.amount ? String(row.amount) : '',
  }
  const profile: Profile = {
    key,
    facts: {},
    files: [],
    label: deviceLabel(t, c.settings, !!row?.sheet),
    printer: c.settings.printer,
    auto: c.settings.auto,
    copies: 1,
    operation: row ? 'Edit' : 'Create',
  }
  return { state, profile }
}
export function AssetPage(props: Props) {
  const [c, update] = useState<Config>(),
    [error, fail] = useState(''),
    [draft, restore] = useState<any>(),
    [detail, load] = useState<any>()
  useEffect(() => {
    let ok = true
    window.scrollTo(0, 0)
    Promise.all([
      config(),
      props.item ? api('assets/' + props.item.id) : null,
      props.resume ? api('assets/draft') : null,
    ])
      .then(([cfg, info, saved]) => {
        if (!ok) return
        if (info && info.version !== props.item?.version)
          throw Error('Asset changed. Refresh the register and open it again.')
        if (
          saved?.origin &&
          !props.data.records.some((r) => r.id === saved.origin)
        )
          throw Error('Draft balance unavailable.')
        load(info)
        restore(saved)
        update(cfg)
      })
      .catch((e) => {
        if (ok) fail(e.message)
      })
    return () => {
      ok = false
    }
  }, [])
  if (error)
    return (
      <div className="ap">
        <p role="alert">{error}</p>
        <button onClick={props.close}>Back to IT assets</button>
      </div>
    )
  if (!c)
    return (
      <div className="ap" role="status">
        Loading asset workspace…
      </div>
    )
  if (props.center)
    return (
      <Center
        mode={props.mode}
        selectedIds={props.selectedIds}
        data={props.data}
        c={c}
        setC={update}
        close={props.close}
        refresh={props.refresh}
      />
    )
  const from =
    props.origin || props.data.records.find((r) => r.id === draft?.origin)
  return (
    <Form
      {...props}
      origin={from}
      c={c}
      setC={update}
      draft={draft}
      detail={detail}
    />
  )
}
function Form({
  data,
  item: initialItem,
  origin: initialOrigin,
  c,
  setC,
  draft,
  detail,
  startEditing,
  refresh,
  close,
  openCenter,
}: Props & { c: Config; setC: (c: Config) => void; draft: any; detail: any }) {
  const [savedId, finish] = useState(0)
  const item = savedId
    ? data.records.find((r) => r.id === savedId) || initialItem
    : initialItem
  const origin = savedId ? undefined : initialOrigin
  const start = useRef(initial(item, origin, data, c)).current
  const original = useRef({
    state: { ...start.state, ...detail?.profile?.facts },
    profile: { ...start.profile, ...detail?.profile },
  }).current
  const [state, set] = useState<Values>(() => ({
    ...(draft?.state || original.state),
    group:
      data.assetWorkspace?.fixedGroup ||
      draft?.state?.group ||
      original.state.group,
  }))
  const extended =
    !!data.assetWorkspace?.hardware &&
    (!item || ['Value', 'Edit', 'Notes'].every((a) => item.actions.includes(a)))
  const [catalog, setCatalog, catalogError] = useCatalog(extended)
  const initialHardware = useRef(
    detail?.hardware || { values: {}, sub: '', parts: [] },
  )
  const [hardware, setHardware] = useState(
    draft?.hardware || initialHardware.current,
  )
  const [p, profile] = useState<Profile>(draft?.profile || original.profile)
  const [editing, enable] = useState(
      !item || (!!startEditing && item.actions.includes('Edit')),
    ),
    [busy, lock] = useState(false),
    [notice, say] = useState(''),
    [errors, show] = useState<Values>({})
  const [kind, fileKind] = useState(fileTypes[0]),
    [preview, look] = useState(-1),
    [custom, configure] = useState(''),
    [service, note] = useState(''),
    [history, events] = useState<Entry[]>(detail?.history || []),
    [view, choose] = useState('overview')
  const active = useRef(false),
    [archiving, archive] = useState(false)
  const relatedLicenses =
    !editing && item
      ? data.records.filter(
          (r) =>
            r.kind === 'IT assets' &&
            r.asset?.mode === 'License' &&
            (r.source === item.id || item.source === r.id),
        )
      : []
  const selected = item
  const canSeeRepairs =
    !!data.assetWorkspace?.issue && !!item?.actions.includes('Notes')
  const repairs = useAssetRepairs(
    !editing && canSeeRepairs ? item?.id : undefined,
  )
  const assignee = data.staff.find(
    (member) => String(member.id) === state.employeeId,
  )
  const pages: Record<string, string[]> = {
    overview: ['summary', 'basic', 'assignment', 'location', 'extra'],
    hardware: ['technical'],
    parts: ['components'],
    software: ['software'],
    network: ['network'],
    purchase: ['finance'],
    warranty: ['warranty'],
    assignment: ['assignment', 'location', 'transfers'],
    repairs: ['repairs'],
    service: ['service'],
    upgrade: ['upgrade'],
    movement: ['transfers'],
    documents: ['documents'],
    activity: ['audit', 'timeline'],
    more: ['more', 'sticker'],
  }
  const actions = selected?.actions || data.permissions['IT assets']
  const can = (x: string) => actions.includes(x)
  const patch = (v: Partial<Profile>) => profile((s) => ({ ...s, ...v }))
  const n = Number(state.quantity || 1),
    cost = Number(state.price || 0),
    tax = Number(state.gst || 0)
  const total =
    Math.round((cost * n * (1 + tax / 100) + Number.EPSILON) * 100) / 100
  const value = (k: string) => (k === 'total' ? money(total) : state[k] || '')
  const a = origin?.asset
  const tech = Array.from(
    new Set([
      ...fields(categories[family(state.type)][3]),
      ...fields(
        'cpu ram ssd hdd mouse os bag lan wlan physicalIp ip login userAccount adminAccount',
      ).filter((k) => state[k]),
      ...(can('Notes') ? ['userAccount', 'adminAccount'] : []),
    ]),
  )
  const customKeys = [
    ...new Set([
      ...(c.settings.fields[state.type] || []).map((k) => 'custom:' + k),
      ...Object.keys(state).filter((k) => k.startsWith('custom:')),
    ]),
  ]
  const image = p.files.find((f) => f.kind === 'Asset photograph')
  const asset: Sticker = {
    id: selected?.id || 0,
    key: p.key,
    tag: state.tag,
    org: state.org,
    category: state.type,
    serial: state.serial || '',
    support: state.support || '',
    url: link(c.base, data.company!.slug, p.key),
    label: p.label,
  }
  const unregistered = !!item && !item.assetKey
  const controls = can('Export') && !unregistered
  const printer = { ...c.settings, printer: p.printer }
  const upload = useRef<HTMLInputElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  function change(k: string, v: string) {
    const updates: Values = { [k]: v }
    if (k === 'type') {
      patch({ label: preset(v, c.settings) })
    }
    if (k === 'custodian') {
      const staff = data.staff.filter((e) => e.name === v)
      updates.employeeId = staff.length === 1 ? String(staff[0].id) : ''
      if (staff.length === 1) {
        updates.siteBranch = staff[0].branch
        updates.department = staff[0].department
      }
      const handingOver = p.operation === 'Assign' || p.operation === 'Transfer'
      if (handingOver && staff.length === 1) updates.stage = 'Assigned'
      if (v && (!state.assignedDate || (handingOver && staff.length === 1)))
        updates.assignedDate = new Date().toLocaleDateString('sv-SE')
    }
    if (k === 'bucket')
      updates.stage = (
        { live: 'Assigned', stock: 'In stock', faulty: 'Stock fault' } as Values
      )[v]
    set((s) => ({ ...s, ...updates }))
    show((err) => ({ ...err, [k]: '' }))
    say('')
  }
  function field(k: string) {
    if ((privateKeys.includes(k) || k.startsWith('custom:')) && !can('Notes'))
      return null
    const required =
      ['tag', 'title', 'group', 'type', 'quantity', 'stage'].includes(k) ||
      (p.operation === 'Assign' && k === 'custodian') ||
      (!item && k === 'condition')
    const disabled =
      fixed.includes(k) ||
      (k === 'group' && !!data.assetWorkspace?.fixedGroup) ||
      (!!a && ['group', 'type', 'quantity'].includes(k)) ||
      (k === 'source' && !!item) ||
      (!can('Assign') && [...fields(person), ...fields(place)].includes(k))
    const other =
      k === 'owner'
        ? data.staff.find((u) => String(u.id) === value(k))?.name
        : k === 'stage'
          ? states[value(k)]
          : k === 'source'
            ? data.records.find((u) => String(u.id) === value(k))?.title
            : value(k)
    const large = [
      'description',
      'remarks',
      'notes',
      'comments',
      'specification',
    ].includes(k)
    if (!editing)
      return (
        <div key={k} className={'apValue ' + (large ? 'long' : '')}>
          <small>{label(k)}</small>
          <span>{other || '—'}</span>
        </div>
      )
    const choices =
      k === 'type'
        ? [
            ...new Set([
              ...Object.keys(categories),
              ...Object.keys(catalog?.config?.categories || {}),
              ...(data.records
                .filter((r) => r.kind === 'IT assets')
                .map((r) => r.asset?.type)
                .filter(Boolean) as string[]),
              state.type,
            ]),
          ]
        : pick[k]
    const attrs = {
      name: k,
      value: value(k),
      required,
      disabled,
      'aria-invalid': !!errors[k],
      onChange: (
        e: React.ChangeEvent<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >,
      ) => {
        if (k === 'type') setHardware({ ...hardware, sub: '' })
        change(k, e.target.value)
      },
    }
    const suggestions =
      k === 'group'
        ? [...new Set(data.records.map((r) => r.asset?.group).filter(Boolean))]
        : ['custodian', 'manager'].includes(k)
          ? data.staff.map((u) => u.name)
          : k === 'condition'
            ? ['Working', 'New', 'Good', 'Fair', 'Damaged', 'Not working']
            : k === 'department'
              ? data.staff.map((u) => u.department)
              : k === 'siteBranch'
                ? data.staff.map((u) => u.branch)
                : []
    return (
      <label key={k} className={large ? 'long' : ''}>
        <span>
          {label(k)}
          {required && <em> *</em>}
        </span>
        {k === 'owner' ? (
          <select {...attrs}>
            {data.staff.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        ) : k === 'source' ? (
          <select {...attrs}>
            <option value="">None</option>
            {data.records
              .filter((r) => data.sources?.['IT assets']?.includes(r.kind))
              .map((r) => (
                <option value={r.id} key={r.id}>
                  {r.title}
                </option>
              ))}
          </select>
        ) : choices ? (
          <select {...attrs}>
            {!required && <option value="">Select</option>}
            {choices.map((x) => (
              <option value={x} key={x}>
                {k === 'stage' ? states[x] : x}
              </option>
            ))}
          </select>
        ) : large ? (
          <textarea
            rows={2}
            {...attrs}
            maxLength={k === 'remarks' ? 1500 : 2000}
          />
        ) : (
          <input
            {...attrs}
            list={suggestions.length ? 'ap-' + k : undefined}
            type={
              dates.includes(k)
                ? 'date'
                : numbers.includes(k)
                  ? 'number'
                  : 'text'
            }
            min={k === 'quantity' ? 1 : 0}
            step={k === 'quantity' ? 1 : '.01'}
            max={k === 'gst' ? 100 : k === 'quantity' ? 100000 : undefined}
            maxLength={
              k === 'tag' ? 120 : k === 'title' ? 160 : k === 'group' ? 80 : 180
            }
            placeholder={
              k === 'title'
                ? 'e.g. Engineering laptop'
                : k === 'quantity'
                  ? '1'
                  : undefined
            }
          />
        )}
        {!!suggestions.length && (
          <datalist id={'ap-' + k}>
            {[...new Set(suggestions)].map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        )}
        {k === 'tag' && item && state.tag !== item.asset?.tag && (
          <small>
            The QR link stays the same. Reprint the sticker for the new ID.
          </small>
        )}
        {errors[k] && <small role="alert">{errors[k]}</small>}
      </label>
    )
  }
  function grid(keys: string) {
    return <div className="apGrid">{fields(keys).map(field)}</div>
  }
  const [section, setSection] = useState('basic'),
    [eventFilter, setEvent] = useState('')
  const dirty =
    editing &&
    (hardware !== initialHardware.current ||
      Object.keys(state).some((k) => state[k] !== original.state[k]) ||
      Object.keys(p).some(
        (k) =>
          k !== 'operation' &&
          p[k as keyof Profile] !== original.profile[k as keyof Profile],
      ))
  function discard() {
    return !dirty || window.confirm('Discard unsaved asset changes?')
  }
  useEffect(() => {
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => {
    const rail = document.querySelector('.apProfile .apNav')
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>('.apProfile [id^="block-"]'),
    )
    if (!rail || !sections.length) return
    let frame = 0
    function update() {
      frame = 0
      const top = (rail?.getBoundingClientRect().bottom || 0) + 24
      const current =
        sections.filter((el) => el.getBoundingClientRect().top <= top).pop() ||
        sections[0]
      setSection((previous) => {
        const target = sections.find((el) => el.id === 'block-' + previous)
        if (
          target &&
          Math.abs(
            target.getBoundingClientRect().top -
              current.getBoundingClientRect().top,
          ) < 2
        )
          return previous
        if (
          target &&
          target.getBoundingClientRect().top < innerHeight - 100 &&
          target.getBoundingClientRect().bottom >= top &&
          window.scrollY + innerHeight >=
            document.documentElement.scrollHeight - 2
        )
          return previous
        return current.id.slice('block-'.length)
      })
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [editing])
  function jump(id: string) {
    setSection(id)
    document.getElementById('block-' + id)?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
      block: 'start',
    })
  }
  function card(
    id: string,
    heading: string,
    Icon: LucideIcon,
    body: ReactNode,
    half = false,
  ) {
    return (
      <section
        key={id}
        id={'block-' + id}
        hidden={!editing && !pages[view]?.includes(id)}
        className={'apCard ' + (half ? 'apHalf' : '')}
      >
        <h2>
          <Icon size={18} />
          {heading}
        </h2>
        {body}
      </section>
    )
  }
  async function run(fn: () => Promise<void>) {
    if (active.current) return
    active.current = true
    lock(true)
    say('')
    try {
      await fn()
    } catch (e) {
      say((e as Error).message)
    } finally {
      active.current = false
      lock(false)
    }
  }
  async function settings(v: Settings) {
    const settings = await api('assets/config', v, 'PUT')
    setC({ ...c, settings })
  }
  async function addFiles(files: File[], type: string) {
    const docs = [...p.files]
    for (const f of files) {
      if (
        !['application/pdf', 'image/png', 'image/jpeg'].includes(f.type) ||
        (type === fileTypes[0] && f.type === 'application/pdf') ||
        f.size > 3000000
      )
        throw Error(
          'Use a JPEG or PNG for photographs, or a PDF or image for documents. Maximum 3 MB per file.',
        )
      const doc = { kind: type, name: f.name, data: await photo(f) }
      if (type === fileTypes[0]) docs.unshift(doc)
      else docs.push(doc)
    }
    if (
      docs.length > 12 ||
      docs.reduce((n, f) => n + f.data.length, 0) > 14000000
    )
      throw Error('Up to 12 files and 10 MB combined.')
    patch({ files: docs })
    look(-1)
  }
  function valid() {
    const e: Values = {}
    const next = state.tag.trim()
    if (!next) e.tag = 'Asset ID is required.'
    else if (next !== state.tag)
      e.tag = 'Remove spaces at the beginning or end.'
    else if (
      data.records.some(
        (r) =>
          r.kind === 'IT assets' &&
          r.id !== item?.id &&
          String(r.asset?.tag || '').toLowerCase() === next.toLowerCase(),
      )
    )
      e.tag = 'Asset ID already registered.'
    for (const k of [
      'title',
      'group',
      'type',
      'quantity',
      ...(item ? [] : ['condition']),
    ])
      if (!state[k]?.trim()) e[k] = 'Required'
    if (
      p.operation === 'Assign' ||
      (p.operation === 'Transfer' &&
        (state.custodian || '') !== (original.state.custodian || ''))
    ) {
      if (!state.employeeId)
        e.custodian = 'Select a unique employee from the directory.'
      if (state.stage !== 'Assigned')
        e.stage = 'Choose Live to hand over this device.'
    }
    if (!Number.isInteger(n) || n < 1 || n > 100000)
      e.quantity = 'Enter a whole number from 1 to 100,000.'
    if (n > 1 && state.serial)
      e.quantity = 'Use one unit for a serialized device.'
    if (
      state.serial &&
      data.records.some(
        (r) =>
          r.kind === 'IT assets' &&
          r.id !== item?.id &&
          String(r.asset?.serial).toLowerCase() ===
            state.serial.trim().toLowerCase(),
      )
    )
      e.serial = 'Serial number already registered.'
    if (tax < 0 || tax > 100) e.gst = 'Enter 0–100%.'
    if (cost < 0 || total > 2000000000)
      e.price = 'Check unit price and quantity.'
    for (const [x, y] of [
      ['warrantyStart', 'warrantyEnd'],
      ['amcStart', 'amcEnd'],
    ])
      if (state[x] && state[y] && state[x] > state[y])
        e[y] = 'Choose an expiry on or after the start date.'
    if (!Number.isInteger(p.copies) || p.copies < 1 || p.copies > 50)
      e.sticker = 'Choose 1 to 50 copies.'
    show(e)
    if (Object.keys(e).length) {
      const k = Object.keys(e)[0]
      document.getElementsByName(k)[0]?.focus()
      throw Error(label(k) + ' · ' + e[k])
    }
  }
  function details() {
    const keys = new Set([
      ...core,
      'owner',
      'stage',
      'source',
      'bucket',
      'title',
      'due',
      'notes',
      'org',
      'live',
      'stock',
      'faulty',
      'mode',
      'tag',
    ])
    const facts = Object.fromEntries(
      Object.entries(state).filter(([k]) => !keys.has(k)),
    )
    if (can('Value')) facts.total = String(total)
    return { ...p, facts }
  }
  async function save(mode: string) {
    if (busy) return
    if (mode === 'draft') {
      await api(
        'assets/draft',
        {
          profile: details(),
          state,
          origin: origin?.id,
          hardware: extended ? hardware : undefined,
        },
        'PUT',
      )
      say('Draft saved. Resume it from IT assets.')
      return
    }
    valid()
    if (extended && !catalog?.config)
      throw Error('Wait for asset configuration or refresh the page.')
    const previous = item?.asset?.type
    if (
      previous &&
      previous !== state.type &&
      !confirm(changePreview(catalog!, previous, state.type, hardware))
    )
      return
    await scan(asset)
    const aInfo = Object.fromEntries(
      core
        .filter((k) => can('Notes') || !privateKeys.includes(k))
        .map((k) => [k, state[k] || '']),
    )
    const body = {
      kind: 'IT assets',
      version: item?.version || 0,
      owner: Number(state.owner),
      title: state.title.trim(),
      stage: state.stage,
      source: !item && state.source ? Number(state.source) : undefined,
      notes: can('Notes') ? state.notes : undefined,
      due: state.due || null,
      amount: can('Value') ? Math.round(total) : undefined,
      asset: aInfo,
      hardware: extended
        ? {
            ...hardware,
            version: catalog!.config.version,
            confirmCategory: previous,
          }
        : undefined,
      profile: details(),
      draw: origin
        ? { record: origin.id, version: origin.version, bucket: state.bucket }
        : undefined,
    }
    const result = await api(
      item ? 'records/' + item.id : 'records',
      body,
      item ? 'PUT' : 'POST',
    )
    historyReplace(p.key)
    original.state = { ...state }
    original.profile = { ...details() }
    finish(result.id)
    enable(false)
    choose('overview')
    const saved = { ...asset, id: result.id }
    say('Asset saved.')
    try {
      if (mode === 'download')
        await output(sheets([saved], 'Label', 1, 0, 0), 'PDF', saved.tag)
      else if (mode === 'print' || (!item && p.auto && controls))
        say('Asset saved. ' + (await printLabels([saved], printer, p.copies)))
    } catch (e) {
      say('Asset saved. ' + (e as Error).message)
    }
    await refresh()
    const latest = await api('assets/' + result.id)
    if (latest.hardware) {
      initialHardware.current = latest.hardware
      setHardware(latest.hardware)
    }
    events(latest.history)
    window.scrollTo(0, 0)
  }
  function historyReplace(key: string) {
    window.history.replaceState(
      null,
      '',
      location.pathname + location.search + '#asset/' + key,
    )
  }
  function begin(action: string) {
    if (busy) return
    setSection(action === 'Edit' ? 'basic' : 'assignment')
    enable(true)
    patch({ operation: action })
    if (action === 'Assign') set((s) => ({ ...s, stage: 'Assigned' }))
    choose('overview')
    say('')
    if (action === 'Edit') window.scrollTo(0, 0)
    else setTimeout(() => jump('assignment'), 20)
  }
  const entries: Entry[] = [...history]
  if (selected)
    entries.unshift({
      actor: selected.person,
      action: selected.imported ? 'Imported' : 'Record created',
      at: selected.created,
      note: selected.title,
    })
  function timeline(list: Entry[], empty: string) {
    return list.length ? (
      <ol className="apEvents">
        {list
          .slice()
          .reverse()
          .map((e, i) => (
            <li key={i}>
              <strong>{e.action}</strong>
              <small>
                {dt(e.at)} · {e.actor}
              </small>
              {e.note && <p>{e.note}</p>}
            </li>
          ))}
      </ol>
    ) : (
      <p>{empty}</p>
    )
  }
  const nav: Values = {
    basic: 'General',
    technical: 'Specifications',
    ...(extended ? { components: 'Components' } : {}),
    ...(can('Value') ? { finance: 'Purchase' } : {}),
    warranty: 'Warranty',
    assignment: 'Assignment',
    ...(!editing ? { location: 'Location' } : {}),
    documents: 'Documents',
    sticker: 'QR sticker',
    ...(!editing
      ? {
          service: 'Service',
          transfers: 'Transfers',
          audit: 'Audit',
          timeline: 'Timeline',
        }
      : {}),
    extra: 'Additional',
  }
  async function report() {
    const { jsPDF } = await import('jspdf')
    const pdf = new jsPDF()
    let y = 18
    function line(v: string, size = 10) {
      pdf.setFontSize(size)
      for (const t of pdf.splitTextToSize(v.replaceAll('₹', 'INR '), 174)) {
        if (y > 280) {
          pdf.addPage()
          y = 18
        }
        pdf.text(t, 16, y)
        y += size * 0.5 + 1
      }
    }
    line(state.org + ' / IT assets', 12)
    line(state.title, 18)
    line(state.tag + '  |  ' + state.type + '  |  ' + states[state.stage])
    for (const block of document.querySelectorAll<HTMLElement>(
      '.apProfile .apCard',
    )) {
      line(block.querySelector('h2')!.innerText, 13)
      for (const el of block.querySelectorAll<HTMLElement>(
        '.apValue,.apEvents li,.docName,.avFacts>div,.avLog li',
      )) {
        const value = Array.from(
          el.childNodes,
          (node) => node.textContent || '',
        ).join('   ')
        if (value.trim()) line(value)
      }
    }
    for (const ticket of repairs.tickets || []) {
      line(ticket.id + ' / ' + ticket.status + ' / ' + dt(ticket.updated))
      line(ticket.summary)
      for (const event of ticket.messages)
        line(
          [dt(event.at), event.action, event.actor, event.message].join(' | '),
        )
    }
    if (!unregistered) {
      const canvas = await raster(svg(asset), p.label.width, p.label.height)
      pdf.addPage()
      y = 18
      line('Asset sticker', 14)
      const scale = Math.min(1, 175 / p.label.width, 240 / p.label.height)
      pdf.addImage(
        canvas.toDataURL(),
        'PNG',
        16,
        y,
        p.label.width * scale,
        p.label.height * scale,
      )
    }
    pdf.save(state.tag.replaceAll('/', '-') + '.pdf')
  }

  return (
    <div className={'ap apProfile' + (editing ? '' : ' avView')}>
      <div className="apTop">
        <button
          className="apBack"
          onClick={() => {
            if (discard()) close()
          }}
        >
          <ArrowLeft size={16} />
          {editing ? 'IT assets' : 'Back to assets'}
        </button>
        <span>/</span>
        <span>
          {editing ? (item ? 'Edit asset' : 'Add asset') : 'Asset details'}
        </span>
      </div>
      {editing && (
        <>
          <div className="apHero">
            <div className="apPhoto">
              {image ? (
                <img alt="Asset photograph" src={image.data} />
              ) : (
                <Box size={32} />
              )}
            </div>
            <div className="heroText">
              <small>{state.tag}</small>
              <h1>{item ? p.operation + ' asset' : 'Add asset'}</h1>
              <p>
                {origin
                  ? 'Tag a unit from an existing balance.'
                  : 'Fields marked * are required.'}
              </p>
            </div>
            <div className="apButtons">
              <input
                type="file"
                ref={photoInput}
                hidden
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  const files = Array.from(e.target.files || [])
                  e.target.value = ''
                  run(() => addFiles(files, fileTypes[0]))
                }}
              />
              <button onClick={() => photoInput.current?.click()}>
                <ImagePlus size={16} />
                {image ? 'Change photo' : 'Add photograph'}
              </button>
            </div>
          </div>
          <div className="apNav">
            <ModuleNav
              label="Asset sections"
              links={Object.entries(nav).map(([k, name]) => ({
                name,
                active: k === section,
                open: () => jump(k),
              }))}
            />
          </div>
        </>
      )}
      <AssetFrame
        editing={editing}
        state={state}
        photo={image?.data}
        url={unregistered ? undefined : asset.url}
        status={
          item?.reserved ? 'Reserved' : states[state.stage] || state.stage
        }
        exportable={controls}
        changeAsset={close}
        page={view}
        choose={choose}
        parts={extended}
        purchase={can('Value')}
        repairs={canSeeRepairs}
        changePhoto={
          can('Edit')
            ? () => {
                begin('Edit')
                requestAnimationFrame(() => photoInput.current?.click())
              }
            : undefined
        }
        actions={
          <>
            <button type="button" onClick={() => choose('more')}>
              <MoreHorizontal size={16} />
              More actions
            </button>
            {can('Assign') && can('Edit') && (
              <>
                <button disabled={busy} onClick={() => begin('Assign')}>
                  <UserPlus size={15} />
                  Assign asset
                </button>
                <button disabled={busy} onClick={() => begin('Transfer')}>
                  <ArrowRightLeft size={15} />
                  Transfer asset
                </button>
              </>
            )}
            {can('Export') && (
              <>
                <button
                  disabled={!controls || busy}
                  onClick={() =>
                    run(async () =>
                      say(await printLabels([asset], printer, p.copies)),
                    )
                  }
                >
                  <Printer size={15} />
                  Print sticker
                </button>
                <button disabled={busy} onClick={() => run(report)}>
                  <FileDown size={15} />
                  Download PDF
                </button>
              </>
            )}
            {can('Delete') && selected && (
              <button
                type="button"
                className="erase"
                disabled={busy}
                onClick={() => archive(true)}
              >
                Delete asset
              </button>
            )}
            {archiving && selected && can('Delete') && (
              <DeleteAsset
                item={selected}
                cancel={() => archive(false)}
                saved={async () => {
                  close()
                  await refresh()
                }}
              />
            )}
            {can('Edit') && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => begin('Edit')}
              >
                <PencilLine size={15} /> Edit asset
              </button>
            )}
          </>
        }
      >
        {notice && (
          <div className="apNotice" role="status">
            <span>{notice}</span>
            <button aria-label="Dismiss" onClick={() => say('')}>
              <X size={16} />
            </button>
          </div>
        )}
        <div className="apSections">
          {!editing &&
            card(
              'summary',
              'Asset Overview',
              Box,
              <AssetSummary
                state={state}
                tickets={repairs.tickets}
                history={history}
              />,
            )}
          {!editing && item && (
            <>
              {card(
                'software',
                'Software & License',
                AppWindow,
                <>
                  {grid('os firmware subscription')}
                  <h4>Related software licenses</h4>
                  {relatedLicenses.length ? (
                    relatedLicenses.map((r) => (
                      <div className="apValue" key={r.id}>
                        <small>{r.asset?.type}</small>
                        <span>{r.title}</span>
                      </div>
                    ))
                  ) : (
                    <p>No license records linked to this asset.</p>
                  )}
                  {customKeys
                    .filter((k) =>
                      /software|licen[sc]e|activation|publisher|renewal/i.test(
                        k,
                      ),
                    )
                    .map(field)}
                </>,
              )}
              {card(
                'network',
                'Network Information',
                Network,
                <>
                  {grid(
                    'hostname ip physicalIp lan wlan mac gateway dns managementIP ports wan wifi',
                  )}
                  {customKeys
                    .filter((k) => /network|vlan|domain|subnet|switch/i.test(k))
                    .map(field)}
                  <WorkHistory
                    item={item}
                    kinds={['ip', 'link', 'monitoring', 'discovery']}
                  />
                </>,
              )}
              {canSeeRepairs &&
                card(
                  'repairs',
                  'Repair Status',
                  Wrench,
                  <RepairPanel
                    feed={repairs}
                    editable={can('Edit')}
                    updated={async () => {
                      const latest = await api('assets/' + item.id)
                      events(latest.history)
                    }}
                  />,
                )}
              {card(
                'upgrade',
                'Upgrade History',
                ArrowUpCircle,
                timeline(
                  entries.filter((e) => e.action.startsWith('Component ')),
                  'No component changes recorded.',
                ),
              )}
              {card(
                'more',
                'More Actions',
                MoreHorizontal,
                <div className="apButtons">
                  <button onClick={openCenter}>Sticker center</button>
                  <button onClick={() => choose('service')}>
                    Service history
                  </button>
                  <button onClick={() => choose('documents')}>
                    Documents & attachments
                  </button>
                </div>,
              )}
            </>
          )}

          {card(
            'basic',
            editing ? 'Basic asset information' : 'General asset information',
            Box,
            <>
              {a && editing && (
                <label>
                  Deduct one unit from
                  <select
                    name="bucket"
                    value={state.bucket}
                    onChange={(e) => change('bucket', e.target.value)}
                  >
                    {!!a.live && <option value="live">Live · {a.live}</option>}
                    {a.stock > a.faulty && (
                      <option value="stock">
                        Stock · {a.stock - a.faulty}
                      </option>
                    )}
                    {!!a.faulty && (
                      <option value="faulty">Faulty stock · {a.faulty}</option>
                    )}
                  </select>
                </label>
              )}
              {grid(basics)}
              {item?.sheet && (
                <div className="apGrid">
                  {[
                    ['Legacy asset ID', item.sheet.legacy],
                    ['Source tag', item.sheet.originalTag],
                    ['Register reference', item.sheet.row],
                    ['Source status', item.sheet.status],
                    ['Ownership', item.sheet.ownership],
                    ['Source serial', detail?.sheet?.sourceSerial],
                    ['Source holder', detail?.sheet?.sourceHolder],
                    ['Device user account', detail?.sheet?.userAccount],
                    ['Device admin account', detail?.sheet?.adminAccount],
                    ['Previous custody', detail?.sheet?.previous],
                  ].map(([key, value]) =>
                    value ? (
                      <div
                        className={
                          'apValue' +
                          (key === 'Previous custody' ? ' long' : '')
                        }
                        key={key}
                      >
                        <small>{key}</small>
                        <span>{value}</span>
                      </div>
                    ) : null,
                  )}
                </div>
              )}
            </>,
          )}
          {card(
            'technical',
            'Technical specifications',
            Cpu,
            <>
              {grid(tech.join(' '))}
              {customKeys.map(field)}
              {editing && can('Notes') && c.admin && (
                <div className="apButtons">
                  <input
                    placeholder={'New field for ' + state.type}
                    aria-label="Custom field name"
                    value={custom}
                    onChange={(e) => configure(e.target.value)}
                    maxLength={64}
                  />
                  <button
                    onClick={() =>
                      run(async () => {
                        const key = custom.trim(),
                          current = c.settings.fields[state.type] || []
                        if (
                          !key ||
                          current.includes(key) ||
                          /password|token|secret/i.test(key)
                        )
                          throw Error('Choose a unique, non-secret field name.')
                        await settings({
                          ...c.settings,
                          fields: {
                            ...c.settings.fields,
                            [state.type]: [...current, key],
                          },
                        })
                        configure('')
                      })
                    }
                  >
                    <Plus size={15} /> Add custom field
                  </button>
                </div>
              )}
            </>,
          )}
          {extended &&
            card(
              'components',
              'Hardware Components & Part Details',
              Cpu,
              catalogError ? (
                <p role="alert">{catalogError}</p>
              ) : (
                <HardwarePanel
                  {...{
                    data,
                    catalog,
                    setCatalog,
                    hardware,
                    setHardware,
                    editing,
                    state,
                    item,
                  }}
                />
              ),
            )}
          {can('Value') &&
            card(
              'finance',
              'Purchase & financial details',
              IndianRupee,
              grid(finance),
            )}
          {card(
            'warranty',
            'Warranty & AMC details',
            ShieldCheck,
            <>
              {!editing && <CoverageBars state={state} />}
              {grid(coverage)}
              {!editing && item && (
                <WorkHistory item={item} kinds={['maintenance']} />
              )}
            </>,
          )}
          {card(
            'assignment',
            editing ? 'Location & employee assignment' : 'Employee assignment',
            UserRound,
            <>
              {grid((editing ? place + ' ' : '') + person)}
              {!editing && <Assignment person={assignee} />}
            </>,
            !editing,
          )}
          {!editing &&
            card('location', 'Physical location', MapPin, grid(place), true)}
          {card(
            'documents',
            'Documents & attachments',
            Files,
            <>
              {editing && (
                <>
                  <label>
                    Document type
                    <select
                      aria-label="Document type"
                      value={kind}
                      onChange={(e) => fileKind(e.target.value)}
                    >
                      {fileTypes
                        .filter(
                          (_, i) => i === 0 || (can('Notes') && can('Value')),
                        )
                        .map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                    </select>
                  </label>
                  <input
                    ref={upload}
                    type="file"
                    multiple
                    hidden
                    accept={
                      kind === fileTypes[0]
                        ? 'image/png,image/jpeg'
                        : 'image/png,image/jpeg,application/pdf'
                    }
                    onChange={(e) => {
                      const files = Array.from(e.target.files || [])
                      e.target.value = ''
                      run(() => addFiles(files, kind))
                    }}
                  />
                  <button
                    className="apDrop"
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.currentTarget.classList.add('over')
                    }}
                    onDragLeave={(e) =>
                      e.currentTarget.classList.remove('over')
                    }
                    onDrop={(e) => {
                      e.preventDefault()
                      e.currentTarget.classList.remove('over')
                      const files = Array.from(e.dataTransfer.files)
                      run(() => addFiles(files, kind))
                    }}
                    onClick={() => upload.current?.click()}
                  >
                    <CloudUpload />
                    <strong>Drop files here or browse</strong>
                    <small>
                      JPEG, PNG or PDF · 3 MB per file · 10 MB combined
                    </small>
                  </button>
                </>
              )}
              {!p.files.length && !editing && <p>No documents attached.</p>}
              {p.files.map((f, i) => (
                <div key={i} className="apJob">
                  <button
                    className="docName"
                    onClick={() => look(preview === i ? -1 : i)}
                  >
                    {f.kind} · {f.name} <ArrowUpRight size={14} />
                  </button>
                  <div className="apButtons">
                    {can('Export') && (
                      <a download={f.name} href={f.data}>
                        Download
                      </a>
                    )}
                    {editing && (
                      <button
                        onClick={() => {
                          if (
                            !confirm(
                              'Remove this attachment from the asset form?',
                            )
                          )
                            return
                          patch({ files: p.files.filter((_, x) => i !== x) })
                          look(-1)
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {p.files[preview] && (
                <div className="apPreview">
                  {p.files[preview].data.startsWith('data:image') ? (
                    <img
                      src={p.files[preview].data}
                      alt={p.files[preview].name}
                    />
                  ) : (
                    <iframe
                      title="Document preview"
                      src={p.files[preview].data}
                    />
                  )}
                </div>
              )}
            </>,
          )}
          {card(
            'sticker',
            'QR code & asset sticker',
            QrCode,
            unregistered ? (
              <div className="apButtons">
                <p>This older record needs a permanent QR link.</p>
                <button onClick={openCenter}>Preview registration</button>
              </div>
            ) : (
              <Designer
                s={asset}
                c={c}
                p={p}
                patch={patch}
                editable={editing}
                exportable={controls}
                saveSettings={settings}
              />
            ),
          )}
          {!editing && (
            <>
              {card(
                'service',
                'Maintenance & service history',
                Wrench,
                <>
                  {item && (
                    <WorkHistory
                      item={item}
                      kinds={['repair', 'maintenance']}
                    />
                  )}
                  {repairs.tickets?.map((t) => (
                    <p key={t.id}>
                      <strong>{t.status}</strong> · {dt(t.updated)} ·{' '}
                      {t.summary}
                    </p>
                  ))}
                  {timeline(
                    entries.filter((e) => e.action === 'Service'),
                    'No service visits recorded.',
                  )}
                  {can('Edit') && can('Notes') && selected && (
                    <div className="apButtons">
                      <input
                        maxLength={1500}
                        aria-label="Service note"
                        placeholder="Record service work"
                        value={service}
                        onChange={(e) => note(e.target.value)}
                      />
                      <button
                        disabled={!service.trim() || busy}
                        onClick={() =>
                          run(async () => {
                            await api('assets/' + selected.id + '/service', {
                              note: service,
                            })
                            note('')
                            events((await api('assets/' + selected.id)).history)
                          })
                        }
                      >
                        Log service
                      </button>
                    </div>
                  )}
                </>,
                true,
              )}
              {card(
                'transfers',
                'Asset transfer history',
                ArrowRightLeft,
                <>
                  {item && (
                    <WorkHistory
                      item={item}
                      kinds={['floor', 'rack', 'rental']}
                    />
                  )}
                  {timeline(
                    entries.filter((e) =>
                      /assignment|transfer|issued|return|handover|acknowledge/i.test(
                        e.action,
                      ),
                    ),
                    'No transfers recorded.',
                  )}
                </>,
                true,
              )}
              {card(
                'audit',
                'Asset audit history',
                ClipboardList,
                timeline(
                  entries.filter(
                    (e) =>
                      !['Service', 'Transfer', 'Assignment'].includes(e.action),
                  ),
                  'No changes recorded.',
                ),
                true,
              )}
              {card(
                'timeline',
                'Asset activity timeline',
                Clock3,
                <>
                  <label>
                    Activity type
                    <select
                      value={eventFilter}
                      onChange={(e) => setEvent(e.target.value)}
                    >
                      <option value="">All events</option>
                      {Array.from(new Set(entries.map((e) => e.action))).map(
                        (a) => (
                          <option key={a}>{a}</option>
                        ),
                      )}
                    </select>
                  </label>
                  {timeline(
                    entries
                      .filter((e) => !eventFilter || e.action === eventFilter)
                      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
                    'No activity recorded.',
                  )}
                </>,
                true,
              )}
            </>
          )}
          {card(
            'extra',
            editing ? 'Additional information' : 'Additional notes',
            Tags,
            grid('tags due source remarks comments notes'),
          )}
        </div>
      </AssetFrame>
      {editing && (
        <div className="apActions" aria-busy={busy}>
          <button
            disabled={busy}
            onClick={() => {
              if (!discard()) return
              if (item) {
                if (item.assetKey) historyReplace(item.assetKey)
                set(original.state)
                profile(original.profile)
                setHardware(initialHardware.current)
                enable(false)
                show({})
                say('')
                window.scrollTo(0, 0)
              } else close()
            }}
          >
            Cancel
          </button>
          <button
            disabled={busy}
            onClick={() => {
              if (!discard()) return
              set(original.state)
              profile(original.profile)
              setHardware(initialHardware.current)
              show({})
              look(-1)
              say('Form reset.')
            }}
          >
            <RotateCcw size={15} />
            Reset form
          </button>
          {!item && (
            <button disabled={busy} onClick={() => run(() => save('draft'))}>
              Save draft
            </button>
          )}
          {controls && (
            <button
              disabled={busy || !!unregistered}
              onClick={() => run(() => save('download'))}
            >
              Save & download
            </button>
          )}
          <button
            disabled={busy || !!unregistered}
            onClick={() => run(() => save('save'))}
          >
            <Save size={15} />
            {busy
              ? 'Saving…'
              : !item && p.auto
                ? 'Save & auto print'
                : 'Save asset'}
          </button>
          {controls && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => run(() => save('print'))}
            >
              <Printer size={15} />
              Save & print sticker
            </button>
          )}
        </div>
      )}
    </div>
  )
}
