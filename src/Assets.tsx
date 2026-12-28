import { DeviceTable, type DeviceSort } from './DeviceTable'
import { DeviceColumns, inventoryLayout } from './InventoryColumns'
import { Handover, AssetReviews } from './Handover'
import { ModuleNav } from './ModuleNav'
import { useEffect, useRef, useState } from 'react'
import {
  Boxes,
  Laptop,
  CircleCheck,
  TriangleAlert,
  ChevronRight,
  Tag,
  KeyRound,
  Warehouse,
  Wrench,
  MapPin,
  ChartPie,
  ArrowUpRight,
  PencilLine,
  Trash2,
} from 'lucide-react'
import { api, type Workspace } from './main'
import { AssetPager, Register } from './Register'
import './assets.css'
import './asset-reports.css'
import './assetOverview.css'

export type Detail = Record<string, string | number> & {
  mode: string
  type: string
  group: string
  live: number
  stock: number
  faulty: number
}
type Row = Workspace['records'][number]
const states: Record<string, string> = {
  Assigned: 'Live',
  'In stock': 'Stock',
  'Stock fault': 'Stock fault',
  'Under repair': 'Under repair',
  Retired: 'Retired',
  Balance: 'Balance',
}
const core = {
  tag: 'Asset ID',
  serial: 'Asset serial no.',
  make: 'Make',
  model: 'Model',
  condition: 'Asset condition',
  issue: 'Fault / issue',
}
const placement = {
  custodian: 'User name / custodian',
  location: 'Work location',
  floor: 'Floor',
  area: 'Room / Name & dept',
  department: 'Department',
  division: 'Division',
}
const hardware = {
  cpu: 'CPU / Processor',
  ram: 'RAM / Memory',
  ssd: 'SSD capacity',
  hdd: 'HDD / GC',
  os: 'Operating system',
  mouse: 'Mouse and serial no.',
  bag: 'Bag',
}
const network = {
  lan: 'LAN / MAC address',
  wlan: 'WLAN MAC address',
  physicalIp: 'Physical IP',
  ip: 'IP address',
  login: 'Login name',
  userAccount: 'User account',
  adminAccount: 'Admin account',
}
const unique = (a: string[]) =>
  [...new Set(a.filter(Boolean))].sort((a, b) => a.localeCompare(b))
function quantities(r: Row) {
  const a = r.asset
  if (a && a.mode !== 'Device')
    return [a.live + a.stock, a.live, a.stock, a.faulty]
  return [
    1,
    Number(r.stage === 'Assigned'),
    Number(['In stock', 'Stock fault'].includes(r.stage)),
    Number(r.stage === 'Stock fault'),
  ].map((x) => x * Number(a?.quantity || 1))
}
function sum(rows: Row[]) {
  return rows.reduce(
    (s, r) => quantities(r).map((n, i) => s[i] + n),
    [0, 0, 0, 0],
  )
}
function inventoryState(r: Row) {
  if (r.stage === 'Retired' && r.sheet?.status === 'SOLD') return 'Sold'
  if (r.stage === 'Retired' && r.sheet?.status === 'SCRAP') return 'Scrap'
  return states[r.stage] || r.stage
}
function assetSite(r: Row) {
  return String(r.asset?.location || (!r.sheet && r.branch) || 'Unspecified')
}
function equipmentModel(r: Row) {
  const make = String(r.asset?.make || '')
  const model = String(r.asset?.model || '')
  return model.toLowerCase().startsWith(make.toLowerCase() + ' ')
    ? model
    : [make, model].filter(Boolean).join(' ')
}
export function assetPayload(
  fields: Record<string, FormDataEntryValue>,
  origin?: Row,
) {
  const asset: Record<string, string> = {}
  for (const name of Object.keys(fields))
    if (name.startsWith('a.')) {
      asset[name.slice(2)] = String(fields[name]).trim()
      delete fields[name]
    }
  const draw = origin
    ? { record: origin.id, version: origin.version, bucket: fields.bucket }
    : undefined
  delete fields.bucket
  return {
    asset,
    draw,
    title: asset.tag || [asset.group, asset.type].join(' · '),
  }
}
export function AssetFields({
  data,
  item,
  origin,
  notes,
}: {
  data: Workspace
  item?: Row
  origin?: Row
  notes: boolean
}) {
  const a = item?.asset
  const from = origin?.asset
  const [mode, choose] = useState(a?.mode || (item ? 'Device' : 'Balance'))
  const device = mode === 'Device'
  const rows = data.records.filter((r) => r.kind === 'IT assets')
  const groups = unique(rows.map((r) => r.asset?.group || ''))
  const types = unique([
    ...rows.map((r) => r.asset?.type || ''),
    'Laptop',
    'Desktop',
    'Server',
    'Firewall',
    'Switch',
    'Access Points',
    'Printers',
    'NVR',
    'CCTV',
    'Rack',
    'Display',
  ])
  const drawOptions = from
    ? [
        ['live', 'Live', from.live],
        ['stock', 'Working stock', from.stock - from.faulty],
        ['faulty', 'Faulty stock', from.faulty],
      ].filter((x) => Number(x[2]) > 0)
    : []
  const [bucket, setBucket] = useState(String(drawOptions[0]?.[0] || ''))
  function grid(labels: Record<string, string>) {
    return (
      <div className="assetPairs">
        {Object.entries(labels).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              name={'a.' + key}
              defaultValue={a?.[key] ?? ''}
              maxLength={key === 'tag' ? 120 : 180}
              required={key === 'tag'}
            />
          </label>
        ))}
      </div>
    )
  }
  return (
    <div className="assetFields">
      {from ? (
        <div className="assetHint">
          This device will replace one unit in the {from.group} {from.type}{' '}
          balance.
          <label>
            Deduct from
            <select
              name="bucket"
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
            >
              {drawOptions.map(([key, label, count]) => (
                <option key={key} value={key}>
                  {label} · {count}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      {!item && !origin ? (
        <label>
          Entry type
          <select
            name="a.mode"
            value={mode}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="Device">Individual device</option>
            <option value="Balance">Equipment balance without asset IDs</option>
            <option value="License">Software licenses</option>
          </select>
        </label>
      ) : (
        <input type="hidden" name="a.mode" value={mode} />
      )}
      {item && !a && (
        <p>
          Existing record · {item.title}. Enter an ID and type to add it to the
          detailed register.
        </p>
      )}
      <div className="assetPairs">
        <label>
          Group
          <input
            name="a.group"
            list="assetGroups"
            required
            readOnly={!!from || !!data.assetWorkspace?.fixedGroup}
            maxLength={80}
            defaultValue={
              data.assetWorkspace?.fixedGroup ||
              from?.group ||
              a?.group ||
              data.company?.display ||
              ''
            }
          />
        </label>
        <datalist id="assetGroups">
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </datalist>
        <label>
          {mode === 'License' ? 'Software' : 'Asset type'}
          <input
            name="a.type"
            required
            readOnly={!!from}
            maxLength={80}
            list="assetTypes"
            defaultValue={from?.type || a?.type || ''}
          />
        </label>
        <datalist id="assetTypes">
          {types.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </datalist>
      </div>
      {device ? (
        <>
          <label>
            Status
            <select
              key={bucket}
              name="stage"
              defaultValue={
                item?.stage ||
                (bucket === 'live'
                  ? 'Assigned'
                  : bucket === 'faulty'
                    ? 'Stock fault'
                    : 'In stock')
              }
            >
              {Object.entries(states)
                .filter(([k]) => k !== 'Balance')
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
          {grid(core)}
          <details open>
            <summary>Assignment and location</summary>
            {grid(placement)}
          </details>
          <details>
            <summary>Hardware and accessories</summary>
            {grid(hardware)}
          </details>
          {notes && (
            <details>
              <summary>Network and account names</summary>
              <p>
                Enter account names only. Keep passwords and secrets in your
                password manager.
              </p>
              {grid(network)}
            </details>
          )}
        </>
      ) : (
        <>
          <input type="hidden" name="stage" value="Balance" />
          <p>
            {mode === 'License'
              ? 'Enter seats currently assigned and seats available.'
              : 'Count only units without individual records. Faulty units are included in stock.'}
          </p>
          <div className="assetPairs">
            {(mode === 'License'
              ? ['live', 'stock']
              : ['live', 'stock', 'faulty']
            ).map((k, i) => (
              <label key={k}>
                {['Live', 'Stock', 'Faulty in stock'][i]}
                <input
                  type="number"
                  min={0}
                  max={10000000}
                  required
                  name={'a.' + k}
                  defaultValue={a?.[k] || 0}
                />
              </label>
            ))}
          </div>
        </>
      )}
      {notes && (
        <div className="assetPairs">
          <label>
            Remarks
            <textarea
              name="a.remarks"
              maxLength={1500}
              defaultValue={a?.remarks}
            />
          </label>
          <label>
            Comments
            <textarea
              name="a.comments"
              maxLength={3000}
              defaultValue={a?.comments}
            />
          </label>
        </div>
      )}
    </div>
  )
}

export function DeleteAsset({
  item,
  selection,
  cancel,
  saved,
}: {
  item: Row
  selection?: Row[]
  cancel: () => void
  saved: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => {
    const target = dialog.current!
    target.showModal()
    return () => target.close()
  }, [])
  const name = item.asset?.tag || item.title
  return (
    <dialog
      ref={dialog}
      className="deleteAssetDialog"
      aria-labelledby="confirmAssetTitle"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) cancel()
      }}
    >
      <h2 id="confirmAssetTitle">
        {selection && selection.length > 1
          ? 'Delete ' + selection.length + ' selected assets?'
          : 'Delete asset?'}
      </h2>
      {selection ? (
        <>
          <p>
            Review this selection. Assigned devices will disappear from My
            Assets. Each balance includes all its units.
          </p>
          <ul className="deleteAssetList">
            {selection.map((r) => (
              <li key={r.id}>
                <strong>{r.asset?.tag || r.title}</strong> · {inventoryState(r)}{' '}
                · {quantities(r)[0]} {quantities(r)[0] === 1 ? 'unit' : 'units'}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <strong>{name}</strong>
          {item.asset?.serial && <p>Serial number · {item.asset.serial}</p>}
          {item.stage === 'Assigned' && (
            <p>
              This device will disappear from the employee’s My Assets page.
            </p>
          )}
          {item.stage === 'Balance' && (
            <p>This includes all units in the selected balance.</p>
          )}
        </>
      )}
      <p>
        Deleted records keep their history. You can restore them from Deleted
        assets.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="assetRowActions">
        <button type="button" autoFocus disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button
          type="button"
          className="erase"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              if (selection)
                await api('assets/bulk/archive', {
                  records: selection.map(({ id, version }) => ({
                    id,
                    version,
                  })),
                })
              else
                await api('records/' + item.id + '/archive', {
                  version: item.version,
                })
              await saved()
            } catch (e) {
              fail((e as Error).message)
              setBusy(false)
            }
          }}
        >
          Confirm delete
        </button>
      </div>
    </dialog>
  )
}

export type InventoryPosition = {
  route: string
  limit: number
  sort?: DeviceSort
  page: number
  site: string
  group: string
  status: string
  type: string
  since: string
  id: number
  top: number
  left: number
}

export function Assets({
  position,
  managed = false,
  compactInventory = false,
  printSelection,
  navigate,
  refresh,
  initialView,
  rows,
  data,
  open,
  update,
  tag,
  format,
  date,
}: {
  refresh: () => Promise<void>
  managed?: boolean
  compactInventory?: boolean
  position?: { current: InventoryPosition | undefined }
  printSelection?: (ids: number[]) => void
  navigate?: (hash: string) => void
  initialView?: string
  rows: Row[]
  data: Workspace
  open: (r: Row) => void
  update: (r: Row) => void
  tag: (r: Row) => void
  format: (n: number) => string
  date: (s: string) => string
}) {
  const stages: Record<string, string> = {
    available: 'In stock',
    assigned: 'Assigned',
    repairing: 'Under repair',
    retired: 'Retired',
    faults: 'Stock fault',
  }
  const initialStatus = stages[initialView || '']
  const [restored] = useState(() =>
    position?.current?.route === location.hash ? position.current : undefined,
  )
  const [sort, order] = useState<DeviceSort | undefined>(restored?.sort)
  const [checked, check] = useState<number[]>([])
  const layout = inventoryLayout(data)
  const [cards, setCards] = useState(false)
  const [batch, setBatch] = useState<Row[]>()
  const [limit, resize] = useState(restored?.limit ?? 12)
  function bulkActions(rows: Row[]) {
    const eligible = rows.filter((r) => r.actions.includes('Delete'))
    if (!eligible.length) return null
    return (
      <button
        type="button"
        className="bulkAssetDelete"
        disabled={eligible.length !== rows.length || rows.length > 1000}
        title={
          eligible.length !== rows.length
            ? 'Some assets cannot be deleted'
            : rows.length > 1000
              ? 'Select up to 1,000 records at a time'
              : 'Review selected records before deletion'
        }
        onClick={() => setBatch(rows)}
      >
        <Trash2 size={15} /> Delete selected ({rows.length})
      </button>
    )
  }
  const [deleting, setDeleting] = useState<Row>()
  const [message, notify] = useState('')
  const mayChange = rows.some(
    (r) => r.actions.includes('Edit') || r.actions.includes('Delete'),
  )
  function controls(r: Row, compact = false) {
    const name = r.asset?.tag || r.title
    return (
      <div className="assetRowActions" onClick={(e) => e.stopPropagation()}>
        {r.actions.includes('Edit') && (
          <button
            type="button"
            title={compact ? 'Edit asset' : undefined}
            aria-label={'Update ' + name}
            onClick={() => {
              if (compact) remember(r)
              update(r)
            }}
          >
            <PencilLine size={compact ? 16 : 14} />
            {!compact && 'Update'}
          </button>
        )}
        {r.actions.includes('Delete') && (
          <button
            type="button"
            className="erase"
            title={compact ? 'Delete asset' : undefined}
            aria-label={'Delete ' + name}
            onClick={() => setDeleting(r)}
          >
            <Trash2 size={compact ? 16 : 14} />
            {!compact && 'Delete'}
          </button>
        )}
      </div>
    )
  }
  const filters = new URLSearchParams(
    managed ? location.hash.split('?')[1] : '',
  )
  const fixedGroup = data.assetWorkspace?.fixedGroup
  const [group, setGroup] = useState(
      fixedGroup ? '' : (restored?.group ?? filters.get('group') ?? ''),
    ),
    [type, setType] = useState(restored?.type ?? filters.get('type') ?? ''),
    [view, setView] = useState(
      initialStatus ? 'Devices' : initialView || 'Summary',
    ),
    [status, setStatus] = useState(restored?.status ?? initialStatus ?? ''),
    [page, go] = useState(restored?.page ?? 0)
  const [site, setSite] = useState(restored?.site ?? filters.get('site') ?? ''),
    [since, setSince] = useState(restored?.since ?? filters.get('since') ?? '')
  // Keep only view preferences while visiting a device. Selections and records stay out of the snapshot.
  function remember(r: Row) {
    if (!position || !managed) return
    position.current = {
      route: location.hash,
      limit,
      sort,
      page: index,
      site,
      group,
      status,
      type,
      since,
      id: r.id,
      top: window.scrollY,
      left: document.querySelector('.deviceScroll')?.scrollLeft || 0,
    }
  }
  useEffect(() => {
    if (position) position.current = undefined
    if (!restored) return
    const frame = requestAnimationFrame(() => {
      const table = document.querySelector('.deviceScroll')
      if (!table) return
      table.scrollLeft = restored.left
      table
        .querySelector<HTMLElement>('[data-device="' + restored.id + '"]')
        ?.focus({ preventScroll: true })
      window.scrollTo(0, restored.top)
    })
    return () => cancelAnimationFrame(frame)
  }, [restored, position])
  const sites = unique(rows.map(assetSite))
  const groups = unique(rows.map((r) => r.asset?.group || 'Unspecified'))
  const shown = rows.filter(
    (r) =>
      (!group || (r.asset?.group || 'Unspecified') === group) &&
      (!site || assetSite(r) === site) &&
      (!since || r.created?.slice(0, 10) >= since),
  )
  const hardware = shown.filter((r) => r.asset?.mode !== 'License'),
    licenses = shown.filter((r) => r.asset?.mode === 'License')
  const [total, live, stock, faulty] = sum(hardware),
    [seats, used, free] = sum(licenses)
  const kinds = unique(
    (view === 'Licenses' ? licenses : hardware).map(
      (r) => r.asset?.type || 'Unspecified',
    ),
  )
  const unit = (r: Row) => !r.asset || r.asset.mode === 'Device'
  const showOther = hardware.some((r) =>
    ['Under repair', 'Retired'].includes(r.stage),
  )
  const selected = shown.filter(
    (r) =>
      !(initialView === 'available' && r.reserved) &&
      (!type || (r.asset?.type || 'Unspecified') === type) &&
      (view === 'Licenses'
        ? r.asset?.mode === 'License'
        : view === 'Devices'
          ? unit(r)
          : view === 'Balances'
            ? r.asset?.mode === 'Balance'
            : r.asset?.mode !== 'License') &&
      (!status ||
        (status === 'good'
          ? quantities(r)[2] > quantities(r)[3]
          : status === 'live'
            ? quantities(r)[1] > 0
            : status === 'stock'
              ? quantities(r)[2] > 0
              : status === 'faults'
                ? quantities(r)[3] > 0
                : status === 'SCRAP' || status === 'SOLD'
                  ? r.stage === 'Retired' && r.sheet?.status === status
                  : r.stage === status)),
  )
  const choices = ['Summary', 'Devices', 'Balances', 'Licenses', 'All records']
  const statusLinks: Record<string, string> = {
    Available: 'In stock',
    Assigned: 'Assigned',
    Repair: 'Under repair',
    Retired: 'Retired',
  }
  const bySite = new Map<string, number>()
  for (const row of hardware) {
    const name = assetSite(row)
    bySite.set(name, (bySite.get(name) || 0) + quantities(row)[0])
  }
  if (
    data.company &&
    data.assetWorkspace?.issue &&
    data.permissions['IT assets']?.includes('Assign') &&
    data.permissions['IT assets']?.includes('Edit')
  )
    choices.push('Issue & handover')
  if (data.company && data.permissions['IT assets']?.includes('Approve'))
    choices.push('Asset approvals')
  const switchTo = (v: string, t = '', s = '', g = group, place = site) => {
    if (managed && navigate && v !== view) {
      const links: Record<string, string> = {
        'In stock': 'available',
        'Under repair': 'under-repair',
        Assigned: 'assigned',
        Retired: 'retired',
        'Stock fault': 'stock-faults',
      }
      const routes: Record<string, string> = {
        Devices: 'inventory/' + (links[s] || 'all-assets'),
        Licenses: 'licenses/licenses',
        Balances: 'stock/stock-balance',
        'All records': 'inventory/all-records',
      }
      if (routes[v]) {
        const query = new URLSearchParams()
        for (const [k, value] of Object.entries({
          group: g,
          type: t,
          site: place,
          since,
        }))
          if (value) query.set(k, value)
        navigate('it/' + routes[v] + (query.size ? '?' + query : ''))
        return
      }
    }
    setView(v)
    setType(t)
    setStatus(s)
    go(0)
  }
  const size = limit || Math.max(1, selected.length)
  const print =
    view === 'Devices' &&
    printSelection &&
    data.permissions['IT assets']?.includes('Export')
  const selectable = (r: Row) =>
    r.actions.includes('Delete') || !!(print && r.actions.includes('Export'))
  const choosing = selected.some(selectable)
  const chosen = selected.filter((r) => checked.includes(r.id) && selectable(r))
  const printable = chosen.filter((r) => r.actions.includes('Export'))
  const last = Math.max(0, Math.ceil(selected.length / size) - 1),
    index = Math.min(page, last)
  const canTag = data.permissions['IT assets']?.includes('Create')
  const clusters = new Map<string, Row[]>()
  for (const r of selected) {
    const key = JSON.stringify([r.asset?.group, r.asset?.type])
    if (!clusters.has(key)) clusters.set(key, [])
    clusters.get(key)!.push(r)
  }
  const summary = [...clusters.values()].sort(
    (a, b) =>
      String(a[0].asset?.group).localeCompare(String(b[0].asset?.group)) ||
      sum(b)[0] - sum(a)[0],
  )
  const overview = managed && view === 'Summary' && data.company?.slug === 'layatech'
  const repairing = sum(hardware.filter(r => r.stage === 'Under repair'))[0]
  const retired = sum(hardware.filter(r => r.stage === 'Retired'))[0]
  const distribution = [
    ['Live', live, 'live', '#069b70'],
    ['Stock without faults', stock - faulty, 'good', '#f4a425'],
    ['Faulty stock', faulty, 'faults', '#ef4953'],
    ['Under repair', repairing, 'Under repair', '#3882ef'],
    ['Retired', retired, 'Retired', '#98a5b6'],
  ] as const
  let offset = 0
  const segments = distribution.map(([,n,,color]) => {
    const start = offset
    offset += total ? n * 100 / total : 0
    return color + ' ' + start + '% ' + offset + '%'
  })
  const tileStatus: Record<string, string> = {
    Equipment: '',
    Live: 'live',
    'In stock': 'stock',
    'Stock faults': 'faults',
    'Under repair': 'Under repair',
  }
  const tiles = [
    {
      label: 'Equipment',
      n: total,
      icon: Boxes,
      sub: hardware.filter(unit).length + ' individually listed',
    },
    {
      label: 'Live',
      n: live,
      icon: CircleCheck,
      sub: (total ? Math.round((live * 100) / total) : 0) + '% in use',
    },
    {
      label: 'In stock',
      n: stock,
      icon: Warehouse,
      sub: overview ? stock - faulty + ' without faults' : stock - faulty + ' without reported faults',
    },
    {
      label: 'Stock faults',
      n: faulty,
      icon: TriangleAlert,
      sub: 'Included in stock',
    },
    ...(overview ? [{
      label: 'Under repair',
      n: repairing,
      icon: Wrench,
      sub: 'View repair inventory',
    }] : []),
    {
      label: 'License seats',
      n: seats,
      icon: KeyRound,
      sub: used + ' live · ' + free + ' available',
    },
  ]
  return (
    <section className={overview ? 'assetModule assetOverview' : 'assetModule'}>
      {batch && (
        <DeleteAsset
          item={batch[0]}
          selection={batch}
          cancel={() => setBatch(undefined)}
          saved={async () => {
            await refresh()
            setBatch(undefined)
            check([])
            notify(
              batch.length === 1
                ? (batch[0].asset?.tag || batch[0].title) +
                    ' moved to Deleted assets.'
                : batch.length + ' selected assets moved to Deleted assets.',
            )
          }}
        />
      )}
      {!!chosen.length && !['All records', 'Summary'].includes(view) && (
        <div
          className="assetSelection"
          role="group"
          aria-label="Selected assets"
        >
          <strong>{chosen.length} selected</strong>
          {bulkActions(chosen)}
          <button className="uiControl" onClick={() => check([])}>
            Clear selection
          </button>
        </div>
      )}
      {deleting && (
        <DeleteAsset
          item={deleting}
          cancel={() => setDeleting(undefined)}
          saved={async () => {
            await refresh()
            setDeleting(undefined)
            check(checked.filter((id) => id !== deleting.id))
            notify(
              String(deleting.asset?.tag || deleting.title) +
                ' moved to Deleted assets.',
            )
          }}
        />
      )}
      {message && (
        <p className="assetHint" role="status">
          {message}
        </p>
      )}
      <div className={compactInventory && fixedGroup
        ? 'inventoryTools inventoryFilterLine'
        : 'inventoryTools'}>
        <label>
          Site
          <select
            value={site}
            onChange={(e) => {
              setSite(e.target.value)
              go(0)
            }}
          >
            <option value="">All sites</option>
            {sites.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Registered since
          <input
            type="date"
            value={since}
            onChange={(e) => {
              setSince(e.target.value)
              go(0)
            }}
          />
        </label>
        {(site || since || group || type || (status && !initialStatus)) && (
          <button
            className="uiControl"
            onClick={() => {
              setSite('')
              setSince('')
              setGroup('')
              switchTo(managed ? view : 'Summary', '', initialStatus || '')
            }}
          >
            Clear filters
          </button>
        )}
        {fixedGroup ? (
          <div className="fixedAssetGroup">
            <small>Group</small>
            <strong>{fixedGroup}</strong>
          </div>
        ) : (
          <div className="assetGroups">
            {['', ...groups].map((g) => (
              <button
                key={g}
                aria-pressed={group === g}
                onClick={() => {
                  setGroup(g)
                  switchTo(managed ? view : 'Summary', '', initialStatus || '')
                }}
              >
                {g || 'All groups'}
              </button>
            ))}
            {group && !groups.includes(group) && (
              <button onClick={() => setGroup('')}>Clear group</button>
            )}
          </div>
        )}
      </div>
      {(!managed || view === 'Summary') && (
        <div className="assetMetrics">
          {tiles.map(({ label, n, sub, icon: Icon }) => (
            <button
              type="button"
              className="card"
              key={label}
              aria-pressed={overview && label !== 'License seats' && label !== 'Under repair'
                ? !type && (status || '') === tileStatus[label]
                : undefined}
              onClick={() =>
                switchTo(
                  label === 'License seats' ? 'Licenses' : label === 'Under repair' ? 'Devices' : 'Summary',
                  '',
                  tileStatus[label] || '',
                )
              }
            >
              <div>
                <Icon size={overview ? 20 : 17} />
                {label}
                {overview && <ArrowUpRight size={15} aria-hidden/>}
              </div>
              <strong>{n.toLocaleString('en-IN')}</strong>
              <small>{sub}</small>
            </button>
          ))}
        </div>
      )}
      <section className="card assetSheet">
        {!managed && (
          <ModuleNav
            label="Inventory"
            links={[
              ...choices.slice(0, 2),
              ...Object.keys(statusLinks),
              ...choices.slice(2),
            ].map((name) => ({
              name: name === 'Summary' ? 'Overview' : name,
              active: statusLinks[name]
                ? view === 'Devices' && status === statusLinks[name]
                : view === name &&
                  !(
                    view === 'Devices' &&
                    Object.values(statusLinks).includes(status)
                  ),
              open: () =>
                statusLinks[name]
                  ? switchTo('Devices', '', statusLinks[name])
                  : switchTo(name),
            }))}
          />
        )}
        {view === 'Asset approvals' && choices.includes(view) ? (
          <AssetReviews />
        ) : view === 'Issue & handover' && choices.includes(view) ? (
          <Handover rows={shown} refresh={refresh} />
        ) : view === 'All records' ? (
          <>
            <h3>Devices, balances and licenses · {shown.length}</h3>
            <Register
              rows={shown}
              open={open}
              rowActions={mayChange ? controls : undefined}
              bulkActions={bulkActions}
              monetary={data.money}
              stages={data.stages['IT assets']}
              format={format}
              date={date}
            />
          </>
        ) : (
          <>
            {overview && !type && !status && total > 0 && (
              <div className="aoCharts">
                <section>
                  <h3><ChartPie size={18}/>Equipment status</h3>
                  <div className="aoSplit">
                    <div className="aoRing" style={{background:'conic-gradient('+[...segments,'#98a5b6 '+offset+'% 100%'].join(',')+')'}}>
                      <span><strong>{Math.round(live*100/total)}%</strong>In use</span>
                    </div>
                    <div>{distribution.map(([name,n,code,color])=>
                      <button key={code} disabled={!n} onClick={()=>switchTo(code==='Retired'||code==='Under repair'?'Devices':'Summary','',code)}>
                        <i style={{background:color}}/>{name}<b>{n.toLocaleString('en-IN')}</b>
                      </button>)}</div>
                  </div>
                </section>
                <section>
                  <h3><MapPin size={18}/>Equipment by site</h3>
                  <small>Branch is used when a site is missing.</small>
                  <div className="aoSites">
                    {[...bySite].sort((a,b)=>b[1]-a[1]).map(([name,n])=>
                      <button key={name} disabled={!sites.includes(name)} onClick={()=>switchTo('All records','','',group,name)}>
                        <span>{name}</span><b>{n.toLocaleString('en-IN')}</b><small>{Math.round(n*100/total)}%</small>
                        <span className="aoTrack"><i style={{width:n*100/total+'%'}}/></span>
                      </button>)}
                  </div>
                </section>
              </div>
            )}
            {view === 'Summary' && !overview && !type && !status && total > 0 && (
              <div className="itCharts">
                <section>
                  <h3>Equipment status</h3>
                  <small>Units including pooled stock</small>
                  {[
                    ['Live', live, 'live'],
                    ['Stock without faults', stock - faulty, 'good'],
                    ['Faulty stock', faulty, 'faults'],
                    [
                      'Under repair',
                      sum(
                        hardware.filter((x) => x.stage === 'Under repair'),
                      )[0],
                      'Under repair',
                    ],
                    [
                      'Retired',
                      sum(hardware.filter((x) => x.stage === 'Retired'))[0],
                      'Retired',
                    ],
                  ].map(([label, n, code]) => (
                    <button
                      key={label}
                      disabled={!n}
                      onClick={() =>
                        switchTo(
                          ['Retired', 'Under repair'].includes(String(code))
                            ? 'Devices'
                            : 'Summary',
                          '',
                          String(code),
                        )
                      }
                    >
                      <span>{label}</span>
                      <meter
                        min={0}
                        max={total}
                        value={Number(n)}
                        aria-label={String(label)}
                      />
                      <b>{n}</b>
                    </button>
                  ))}
                </section>
                <section>
                  <h3>Equipment by site</h3>
                  <small>
                    Uses the record branch when no location is saved
                  </small>
                  {[...bySite]
                    .sort((a, b) => b[1] - a[1])
                    .map(([name, n]) => (
                      <button
                        key={name}
                        disabled={!sites.includes(name)}
                        onClick={() => {
                          setSite(name)
                          switchTo('All records', '', '', group, name)
                        }}
                      >
                        <span>{name}</span>
                        <meter
                          min={0}
                          max={total}
                          value={n}
                          aria-label={name}
                        />
                        <b>{n}</b>
                      </button>
                    ))}
                </section>
              </div>
            )}
            <div className="assetFilters">
              <h3>
                {view === 'Summary'
                  ? 'Equipment by type'
                  : view === 'Balances'
                    ? 'Untagged equipment'
                    : view === 'Licenses'
                      ? 'Software licenses'
                      : 'Individual devices'}
              </h3>
              {view === 'Devices' && !cards && (
                <DeviceColumns layout={layout} refresh={refresh} onSave={() => order(undefined)} />
              )}
              {print && (
                <button
                  className="uiControl"
                  disabled={!printable.length}
                  onClick={() => printSelection!(printable.map((r) => r.id))}
                >
                  Print selected ({printable.length})
                </button>
              )}
              {view === 'Devices' && (
                <button
                  className="uiControl"
                  aria-pressed={cards}
                  onClick={() => setCards(!cards)}
                >
                  {cards ? 'Table view' : 'Card view'}
                </button>
              )}
              <select
                aria-label="Filter asset type"
                value={type}
                onChange={(e) => {
                  setType(e.target.value)
                  go(0)
                }}
              >
                <option value="">All types</option>
                {kinds.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              {view !== 'Licenses' && !initialStatus && (
                <select
                  aria-label="Filter asset status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value)
                    go(0)
                  }}
                >
                  <option value="">All statuses</option>
                  {view === 'Devices' ? (
                    Object.entries({ ...states, SCRAP: 'Scrap', SOLD: 'Sold' })
                      .filter(([k]) => k !== 'Balance')
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))
                  ) : (
                    <>
                      <option value="faults">With stock faults</option>
                      <option value="good">With usable stock</option>
                      <option value="live">With live units</option>
                      <option value="stock">With stock units</option>
                    </>
                  )}
                </select>
              )}
            </div>
            {view === 'Balances' && (
              <p>
                These units already count towards equipment totals. Use Tag unit
                to add an individual ID without increasing the total.
              </p>
            )}
            {view === 'Devices' && (!cards || !selected.length) ? (
              <DeviceTable
                rows={selected}
                {...{
                  data,
                  index,
                  size,
                  go,
                  columns: layout.columns,
                  checked,
                  check,
                  selectable,
                  sort,
                  order,
                }}
                open={(r) => {
                  remember(r)
                  open(r)
                }}
                status={inventoryState}
                model={equipmentModel}
                actions={
                  mayChange ||
                  (!selected.length &&
                    data.permissions['IT assets']?.some(
                      (k) => k === 'Edit' || k === 'Delete',
                    ))
                    ? (r) => controls(r, true)
                    : undefined
                }
                empty={
                  <div className="empty">
                    {!data.records.some(
                      (r) =>
                        r.kind === 'IT assets' &&
                        (!r.asset || r.asset.mode === 'Device'),
                    ) ? (
                      <>
                        <strong>No active devices</strong>
                        <span>
                          New devices will appear here when you save them.
                        </span>
                        <div>
                          <a href="#it/inventory/all-records">
                            View all records
                          </a>
                          {data.permissions['IT assets']?.includes(
                            'Restore',
                          ) && (
                            <a href="#it/inventory/deleted-assets">
                              Review deleted assets
                            </a>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <strong>No matching devices</strong>
                        <span>Try another search or clear your filters.</span>
                      </>
                    )}
                  </div>
                }
              />
            ) : !selected.length ? (
              <div className="empty">
                No matching{' '}
                {view === 'Summary' ? 'equipment' : view.toLowerCase()}
              </div>
            ) : view === 'Devices' && cards ? (
              <div className="deviceCards">
                {selected.slice(index * size, index * size + size).map((r) => (
                  <article
                    key={r.id}
                    className="deviceCard"
                    onClick={() => open(r)}
                  >
                    <header>
                      {choosing && (
                        <input
                          type="checkbox"
                          aria-label={'Select ' + (r.asset?.tag || r.title)}
                          onClick={(e) => e.stopPropagation()}
                          disabled={!selectable(r)}
                          checked={checked.includes(r.id)}
                          onChange={(e) =>
                            check(
                              e.target.checked
                                ? [...checked, r.id]
                                : checked.filter((id) => id !== r.id),
                            )
                          }
                        />
                      )}
                      <span className="deviceIcon">
                        <Laptop size={22} />
                      </span>
                      <div>
                        <small>{r.asset?.type || 'Device'}</small>
                        <strong>{r.asset?.tag || r.title}</strong>
                      </div>
                      <span
                        className="uiBadge"
                        data-wait={r.stage !== 'Assigned'}
                      >
                        {inventoryState(r)}
                      </span>
                    </header>
                    <dl>
                      {[
                        ['Model', r.asset?.model],
                        ['Serial number', r.asset?.serial],
                        ['Site', assetSite(r)],
                        ['Custodian', r.asset?.custodian],
                        ['Condition', r.asset?.condition],
                      ].map(([k, v]) =>
                        v ? (
                          <div key={k}>
                            <dt>{k}</dt>
                            <dd>{v}</dd>
                          </div>
                        ) : null,
                      )}
                    </dl>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        open(r)
                      }}
                    >
                      View details <ChevronRight size={14} />
                    </button>
                    {controls(r)}
                  </article>
                ))}
              </div>
            ) : (
              <div className="scroll">
                <table>
                  {view === 'Summary' ? (
                    <>
                      <thead>
                        <tr>
                          {[
                            'Type',
                            'Group',
                            'Total',
                            'Live',
                            'Stock',
                            'Faults',
                            ...(showOther ? ['Repair', 'Retired'] : []),
                            'Live share',
                            'Details',
                          ].map((k) => (
                            <th key={k}>{k}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {summary.map((list) => {
                          const a = list[0].asset,
                            kind = a?.type || 'Unspecified',
                            g = a?.group || 'Unspecified'
                          const [n, l, s, f] = sum(list),
                            pct = n ? Math.round((l * 100) / n) : 0
                          const tagged = list.filter(unit).length
                          const drill = (v: string) => {
                            setGroup(g)
                            switchTo(v, kind, '', g)
                          }
                          return (
                            <tr key={JSON.stringify([g, kind])}>
                              <td>
                                <strong>{kind}</strong>
                              </td>
                              <td>{g}</td>
                              <td>
                                <strong>{n}</strong>
                              </td>
                              <td>{l}</td>
                              <td>{s}</td>
                              <td>
                                {f ? (
                                  <span className="assetFault">{f}</span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              {showOther && (
                                <>
                                  <td>
                                    {
                                      list.filter(
                                        (r) => r.stage === 'Under repair',
                                      ).length
                                    }
                                  </td>
                                  <td>
                                    {
                                      list.filter((r) => r.stage === 'Retired')
                                        .length
                                    }
                                  </td>
                                </>
                              )}
                              <td>
                                <div className="assetShare">
                                  <span>
                                    <i style={{ width: pct + '%' }} />
                                  </span>
                                  {pct}%
                                </div>
                              </td>
                              <td>
                                {!!tagged && (
                                  <button onClick={() => drill('Devices')}>
                                    {tagged} listed
                                  </button>
                                )}
                                {list.length > tagged && (
                                  <button onClick={() => drill('Balances')}>
                                    Balance <ChevronRight size={13} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </>
                  ) : (
                    <>
                      <thead>
                        <tr>
                          {choosing && (
                            <th>
                              <input
                                type="checkbox"
                                aria-label="Select eligible devices on this page"
                                checked={selected
                                  .slice(index * size, index * size + size)
                                  .every(
                                    (r) =>
                                      checked.includes(r.id) || !selectable(r),
                                  )}
                                onChange={(e) => {
                                  const ids = selected
                                    .slice(index * size, index * size + size)
                                    .filter((r) => selectable(r))
                                    .map((r) => r.id)
                                  check(
                                    e.target.checked
                                      ? [...new Set([...checked, ...ids])]
                                      : checked.filter((i) => !ids.includes(i)),
                                  )
                                }}
                              />
                            </th>
                          )}
                          {[
                            'Type',
                            'Group',
                            'Total',
                            'Live',
                            'Stock',
                            ...(view === 'Balances' ? ['Faults'] : []),
                            'Remarks',
                            '',
                          ].map((k) => (
                            <th key={k}>{k}</th>
                          ))}
                          {mayChange && (
                            <th className="assetActionsCell">Actions</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {selected
                          .slice(index * size, index * size + size)
                          .map((r) => {
                            const a = r.asset,
                              [n, l, s, f] = quantities(r)
                            return (
                              <tr
                                key={r.id}
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (
                                    e.key === 'Enter' &&
                                    e.target === e.currentTarget
                                  )
                                    open(r)
                                }}
                                onClick={() => open(r)}
                              >
                                {choosing && (
                                  <td onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="checkbox"
                                      disabled={!selectable(r)}
                                      aria-label={
                                        'Select ' + (r.asset?.tag || r.title)
                                      }
                                      checked={checked.includes(r.id)}
                                      onChange={(e) =>
                                        check(
                                          e.target.checked
                                            ? [...checked, r.id]
                                            : checked.filter(
                                                (id) => id !== r.id,
                                              ),
                                        )
                                      }
                                    />
                                  </td>
                                )}
                                <td>
                                  <button>
                                    {a?.tag || a?.type || r.title}
                                  </button>
                                  {a?.tag && (
                                    <small>
                                      {a.type} · {a.serial}
                                    </small>
                                  )}
                                </td>
                                <td>{a?.group}</td>
                                <td>{n}</td>
                                <td>{l}</td>
                                <td>{s}</td>
                                {view === 'Balances' && <td>{f || '—'}</td>}
                                <td className="assetRemark">{a?.remarks}</td>
                                <td>
                                  {view === 'Balances' &&
                                    n > 0 &&
                                    canTag &&
                                    r.actions.includes('Edit') && (
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          tag(r)
                                        }}
                                      >
                                        <Tag size={14} /> Tag unit
                                      </button>
                                    )}
                                </td>
                                {mayChange && (
                                  <td className="assetActionsCell">
                                    {controls(r)}
                                  </td>
                                )}
                              </tr>
                            )
                          })}
                      </tbody>
                    </>
                  )}
                </table>
              </div>
            )}
            {view !== 'Summary' && (
              <AssetPager
                count={selected.length}
                index={index}
                limit={limit}
                resize={resize}
                go={go}
              />
            )}
          </>
        )}
      </section>
    </section>
  )
}
