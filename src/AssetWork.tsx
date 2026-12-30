
import { HardwareHub } from './HardwareHub'
import { lazy, Suspense } from 'react'
const ServerManager = lazy(() => import('./ServerManager'))
import { AssetReports } from './AssetReports'
import { useEffect, useState } from 'react'
import { api, type Workspace, type Item } from './main'
import type { Work } from './assetNavigation'
import { Handover, AssetDecisions } from './Handover'
import { PageActions } from './WorkspaceNavigation'
import { Boxes, CircleCheck, Layers, ChartPie, ListFilter } from 'lucide-react'

type Props = {
  createAsset?: () => void
  importAssets?: () => void
  exportAllowed?: boolean
  data: Workspace
  view: string
  rows: Item[]
  open: (r: Item) => void
  refresh: () => Promise<void>
}
const title = (r: Item) => String(r.asset?.tag || '#' + r.id) + ' · ' + r.title
const latest = (r: Item, k: string) => r.work?.find((w) => w.kind === k)
const device = (r: Item) => !r.asset || r.asset.mode === 'Device'
const iso = (d: Date) => d.toISOString().slice(0, 10)
function Table({
  head,
  lines,
}: {
  head: string[]
  lines: React.ReactNode[][]
}) {
  const [page, go] = useState(0),
    last = Math.max(0, Math.ceil(lines.length / 20) - 1),
    current = Math.min(last, page)
  return !lines.length ? (
    <p>No matching records.</p>
  ) : (
    <>
      <div className="workTable">
        <table>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.slice(current * 20, current * 20 + 20).map((line, i) => (
              <tr key={i}>
                {line.map((value, j) => (
                  <td
                    key={j}
                    className={head[j] === 'Details' ? 'description' : ''}
                  >
                    {value || value === 0 ? value : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {last > 0 && (
        <div className="assetPager">
          <button disabled={!current} onClick={() => go(current - 1)}>
            Previous
          </button>{' '}
          {current + 1} / {last + 1}{' '}
          <button disabled={current === last} onClick={() => go(current + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  )
}
function Subnet() {
  const [cidr, set] = useState('')
  const [address, prefix, ...rest] = cidr.split('/'),
    parts = address.split('.'),
    bits = Number(prefix)
  const valid =
    !rest.length &&
    parts.length === 4 &&
    parts.every((p) => /^\d{1,3}$/.test(p) && +p <= 255) &&
    /^\d{1,2}$/.test(prefix) &&
    bits <= 32
  const ip = parts.reduce((v, n) => v * 256 + Number(n), 0)
  const size = 2 ** (32 - bits),
    network = Math.floor(ip / size) * size
  const display = (n: number) =>
    [24, 16, 8, 0].map((i) => (n >>> i) & 255).join('.')
  return (
    <section className="card">
      <label>
        IPv4 address / prefix
        <input
          placeholder="192.0.2.10/24"
          value={cidr}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {cidr &&
        (valid ? (
          <p role="status">
            Network {display(network)}/{bits} · Mask {display(2 ** 32 - size)} ·
            Last address {display(network + size - 1)} · {size.toLocaleString()}{' '}
            addresses
          </p>
        ) : (
          <p role="alert">Enter four octets and a prefix from 0 to 32.</p>
        ))}
    </section>
  )
}
const detailLabels: Record<string, string> = {
  reservation: 'Reservation reference',
  repair: 'Vendor and RMA reference',
  rental: 'Contract or issue reference',
  article: 'Article title and instructions',
  integration: 'Connector and check result',
  backup: 'Change reference',
  floor: 'Building and floor',
  rack: 'Rack and power feed',
  link: 'Source port / destination port',
  dependency: 'Service or application',
  discovery: 'Approved source and device evidence',
  monitoring: 'Observed reading and source',
  ip: 'Interface and port mapping',
  maintenance: 'Service plan',
  audit: 'Verification evidence',
}
function Placement({
  kind,
  rows,
  open,
}: {
  kind: string
  rows: Item[]
  open: Props['open']
}) {
  const [selected, choose] = useState('')
  const placed = rows.filter(
    (r) => latest(r, kind)?.state === (kind === 'rack' ? 'Mounted' : 'Placed'),
  )
  if (!placed.length) return null
  const location = (r: Item) =>
    String(
      kind === 'rack'
        ? r.coverage?.rack || latest(r, kind)?.description
        : latest(r, kind)?.description,
    )
  const places = Array.from(new Set(placed.map(location))).sort()
  const active = places.includes(selected) ? selected : places[0]
  const devices = placed.filter((r) => location(r) === active)
  const name = kind === 'rack' ? 'Rack' : 'Floor'
  return (
    <>
      <PageActions>
        <label>
          {name}{' '}
          <select value={active} onChange={(e) => choose(e.target.value)}>
            {places.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </PageActions>
      {kind === 'floor' ? (
        <Diagram kind={kind} rows={devices} open={open} />
      ) : (
        <Table
          head={['Unit', 'Device', 'Rack and power feed', 'Placement']}
          lines={devices
            .sort((a, b) => latest(b, kind)!.unit! - latest(a, kind)!.unit!)
            .map((r) => {
              const revision = latest(r, kind)!
              return [
                'U' + revision.unit,
                <button onClick={() => open(r)}>{title(r)}</button>,
                revision.description,
                devices.filter(
                  (other) => latest(other, kind)?.unit === revision.unit,
                ).length > 1
                  ? 'Check overlap'
                  : 'Mounted',
              ]
            })}
        />
      )}
    </>
  )
}
function Diagram({
  kind,
  rows,
  open,
}: {
  kind: string
  rows: Item[]
  open: Props['open']
}) {
  const links = rows.flatMap((r) => r.work || []).filter((w) => w.kind === kind)
  const nodes = rows.filter((r) =>
    kind === 'floor'
      ? latest(r, kind)?.state === 'Placed'
      : links.some((w) => w.rid === r.id || w.peer === r.id),
  )
  if (!nodes.length) return null
  const points = nodes.map((r, i) => {
    const w = latest(r, kind)
    return {
      r,
      x:
        kind === 'floor'
          ? 8 + 0.84 * w!.x!
          : 50 + 36 * Math.cos((2 * Math.PI * i) / nodes.length),
      y:
        kind === 'floor'
          ? 9 + 0.82 * w!.y!
          : 50 + 37 * Math.sin((2 * Math.PI * i) / nodes.length),
    }
  })
  return (
    <div
      className="workMap"
      aria-label={
        kind === 'floor' ? 'Device placement' : 'Recorded relationships'
      }
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {points.map(({ r, x, y }) => {
          const seen = new Set<number>()
          return (r.work || [])
            .filter((w) => w.kind === kind && w.peer)
            .map((w) => {
              if (seen.has(w.peer!)) return null
              seen.add(w.peer!)
              const target = points.find((p) => p.r.id === w.peer)
              return target && ['Connected', 'Depends on'].includes(w.state) ? (
                <line key={w.id} x1={x} y1={y} x2={target.x} y2={target.y} />
              ) : null
            })
        })}
      </svg>
      {points.map(({ r, x, y }) => (
        <button
          key={r.id}
          style={{ left: x + '%', top: y + '%' }}
          title={title(r)}
          onClick={() => open(r)}
        >
          {r.asset?.tag || '#' + r.id}
        </button>
      ))}
    </div>
  )
}
function WorkLog({
  data,
  rows,
  open,
  refresh,
  kind,
}: Props & { kind: string }) {
  const states = data.assetWorkspace?.work[kind] || []
  const devices = rows.filter(
    (r) =>
      r.kind === 'IT assets' &&
      device(r) &&
      r.actions.includes('Notes') &&
      r.actions.includes('Edit') &&
      (kind !== 'reservation' ||
        (r.stage === 'In stock' && r.actions.includes('Assign'))),
  )
  const [id, set] = useState(0),
    [filter, choose] = useState(''),
    [busy, lock] = useState(false),
    [message, say] = useState(''),
    [error, fail] = useState('')
  const target = devices.find((r) => r.id === id),
    prior = target && latest(target, kind)
  const linked = ['link', 'dependency'].includes(kind)
  const list = rows
    .flatMap((r) =>
      (r.work || []).filter(
        (w) => w.kind === kind && (!filter || filter === w.state),
      ),
    )
    .sort((a, b) => b.at.localeCompare(a.at))
  const label = (id: number) => {
    const r = data.records.find((v) => v.kind === 'IT assets' && v.id === id)
    return r ? <button onClick={() => open(r)}>{title(r)}</button> : null
  }
  const restore = async (w: Work) => {
    try {
      const { snapshot } = await api('assets/' + w.rid + '/backups/' + w.id)
      const url = URL.createObjectURL(
        new Blob([snapshot], { type: 'text/plain' }),
      )
      const a = document.createElement('a')
      a.href = url
      a.download = 'asset-' + w.rid + '-v' + w.version + '.txt'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <section className="card assetWork">
      <h2>{detailLabels[kind]}</h2>
      {['monitoring', 'discovery', 'integration', 'backup'].includes(kind) && (
        <p>
          Record approved evidence manually. No connection to a device is made.
          Exclude credentials and secrets.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {kind === 'rental' && (
        <>
          <h3>Rental devices</h3>
          <Table
            head={[
              'Asset',
              'Serial number',
              'Custodian',
              'Inventory status',
              'Rental status',
              'Due',
            ]}
            lines={devices
              .filter(
                (r) =>
                  r.sheet?.ownership === 'Rental' ||
                  r.asset?.group === 'Rentals' ||
                  latest(r, 'rental'),
              )
              .map((r) => [
                label(r.id),
                r.asset?.serial,
                r.asset?.custodian,
                r.stage,
                latest(r, 'rental')?.state,
                latest(r, 'rental')?.due,
              ])}
          />
        </>
      )}
      {!devices.length ? (
        <p>No eligible devices in your scope.</p>
      ) : (
        <form
          className="workForm"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!target || busy) return
            const form = e.currentTarget
            const payload = Object.fromEntries(
              [...new FormData(form)].filter(([, v]) => v !== ''),
            )
            lock(true)
            fail('')
            say('')
            try {
              await api('assets/' + id + '/work', {
                ...payload,
                kind,
                version: prior?.version || 0,
              })
              form.reset()
              set(0)
              choose('')
              say('Saved.')
              await refresh()
            } catch (e) {
              fail((e as Error).message)
            } finally {
              lock(false)
            }
          }}
        >
          <label>
            Asset
            <select
              required
              value={id || ''}
              onChange={(e) => set(+e.target.value)}
            >
              <option value="">Select a device</option>
              {devices.map((r) => (
                <option key={r.id} value={r.id}>
                  {title(r)}
                </option>
              ))}
            </select>
          </label>
          {linked && (
            <label>
              Linked asset
              <select name="peer" required key={id}>
                <option value="">Choose a device</option>
                {devices
                  .filter((r) => r.id !== id)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {title(r)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            Status
            <select name="state" key={id} required>
              {states
                .filter(
                  (v) =>
                    kind !== 'reservation' ||
                    v ===
                      (prior?.state === 'Reserved' ? 'Released' : 'Reserved'),
                )
                .map((v) => (
                  <option key={v}>{v}</option>
                ))}
            </select>
          </label>
          {kind === 'floor' &&
            ['x', 'y'].map((k) => (
              <label key={k}>
                {k.toUpperCase()} position (%)
                <input name={k} type="number" min="0" max="100" required />
              </label>
            ))}
          {kind === 'rack' && (
            <label>
              Rack unit
              <input name="unit" type="number" min="1" max="52" required />
            </label>
          )}
          {kind === 'ip' && (
            <>
              <label>
                IPv4 / prefix
                <input name="address" required />
              </label>
              <label>
                VLAN
                <input type="number" name="vlan" min="1" max="4094" />
              </label>
            </>
          )}
          {['reservation', 'rental', 'maintenance', 'repair', 'audit'].includes(
            kind,
          ) && (
            <label>
              Due date
              <input type="date" name="due" />
            </label>
          )}
          <label>
            {detailLabels[kind]}
            <textarea name="description" required maxLength={1500} />
          </label>
          {kind === 'backup' && (
            <label>
              Sanitized configuration
              <textarea name="snapshot" required maxLength={65536} />
            </label>
          )}
          <button className="primary" disabled={busy || !target}>
            Save revision
          </button>
        </form>
      )}
      {['floor', 'rack'].includes(kind) && (
        <Placement rows={rows} kind={kind} open={open} />
      )}
      {['dependency', 'link'].includes(kind) && (
        <Diagram rows={rows} kind={kind} open={open} />
      )}
      {kind === 'reservation' && (
        <>
          <h3>Current reservations</h3>
          <Table
            head={['Asset', 'Details', 'Due']}
            lines={devices
              .filter((r) => r.reserved)
              .map((r) => [
                label(r.id),
                latest(r, kind)?.description,
                latest(r, kind)?.due,
              ])}
          />
        </>
      )}
      <hr />
      <PageActions>
        <strong>Revision history</strong>
        <select
          aria-label="Filter revisions"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All statuses</option>
          {states.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </PageActions>
      <Table
        head={['Asset', 'Revision', 'Status', 'Details', 'Recorded', 'Due']}
        lines={list.map((w) => [
          label(w.rid),
          w.version,
          w.state,
          <>
            {w.peer && label(w.peer)} {w.address} {w.vlan && 'VLAN ' + w.vlan}{' '}
            {w.unit && 'U' + w.unit} {w.x != null && w.x + '%, ' + w.y + '%'}{' '}
            {w.description}{' '}
            {kind === 'backup' &&
              data.records
                .find((r) => r.id === w.rid)
                ?.actions.includes('Export') && (
                <button onClick={() => restore(w)}>Download revision</button>
              )}
          </>,
          new Date(w.at).toLocaleString(),
          w.due,
        ])}
      />
    </section>
  )
}
function Settings({ view, data }: Props) {
  const [config, set] = useState<any>(),
    [msg, say] = useState(''),
    [error, fail] = useState(''),
    [busy, lock] = useState(false)
  useEffect(() => {
    api('assets/config')
      .then(set)
      .catch((e) => fail(e.message))
  }, [])
  const fields: Record<string, string[]> = config?.settings.fields || {}
  return (
    <section className="card assetWork">
      {error && <p role="alert">{error}</p>}
      {msg && <p role="status">{msg}</p>}
      {config && (
        <>
          {view === 'printers' ? (
            <>
              <h2>Printer connections</h2>
              <p>Default · {config.settings.printer || 'Browser'}</p>
              <p>
                {Object.keys(config.printers).length} direct printer connections
              </p>
              <button
                className="exportLink"
                onClick={() => (location.hash = 'it/qr/label-designer')}
              >
                Printer settings
              </button>
            </>
          ) : (
            <>
              {config.admin&&<a href="#it/qr/qr-settings">Configure protected QR scan fields</a>}
              <h2>Category fields</h2>
              <form
                className="workForm"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const f = e.currentTarget
                  const fd = new FormData(f)
                  const type = String(fd.get('category')).trim(),
                    name = String(fd.get('field')).trim()
                  if (
                    !name ||
                    !type ||
                    !Array.isArray(fields[type] ?? []) ||
                    fields[type]?.includes(name)
                  ) {
                    fail('Choose a category and a new field name.')
                    return
                  }
                  lock(true)
                  fail('')
                  say('')
                  try {
                    const settings = await api(
                      'assets/config',
                      {
                        ...config.settings,
                        fields: {
                          ...fields,
                          [type]: [...(fields[type] || []), name],
                        },
                      },
                      'PUT',
                    )
                    set({ ...config, settings })
                    say('Saved category field.')
                    f.reset()
                  } catch (e) {
                    fail((e as Error).message)
                  } finally {
                    lock(false)
                  }
                }}
              >
                <label>
                  Category
                  <input name="category" required maxLength={64} />
                </label>
                <label>
                  New field
                  <input name="field" required maxLength={64} />
                </label>
                <button className="primary" disabled={busy}>
                  Add field
                </button>
              </form>
              <Table
                head={['Category', 'Custom fields']}
                lines={Object.entries(fields).map(([name, values]) => [
                  name,
                  values.join(', '),
                ])}
              />
            </>
          )}
        </>
      )}
    </section>
  )
}
function ReturnStock({ rows, refresh }: Pick<Props, 'rows' | 'refresh'>) {
  const [msg, say] = useState(''),
    [busy, lock] = useState(false)
  return (
    <div className="flow">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = new FormData(form)
          const item = rows.find((r) => r.id === Number(f.get('returnId')))
          if (!item) return
          lock(true)
          try {
            await api('assets/' + item.id + '/return', {
              version: item.version,
              condition: f.get('condition'),
            })
            form.reset()
            await refresh()
            say('Returned to stock.')
          } catch (e) {
            say((e as Error).message)
          } finally {
            lock(false)
          }
        }}
      >
        <label>
          Assigned device
          <select required name="returnId">
            <option value="">Choose device</option>
            {rows
              .filter(
                (r) =>
                  r.stage === 'Assigned' &&
                  r.actions.includes('Assign') &&
                  r.actions.includes('Edit'),
              )
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.asset?.tag} · {r.title}
                </option>
              ))}
          </select>
        </label>
        <label>
          Return condition
          <input required minLength={2} maxLength={150} name="condition" />
        </label>
        <button className="primary" disabled={busy}>
          Return to stock
        </button>
        {msg && <p role="status">{msg}</p>}
      </form>
    </div>
  )
}
function AssetSummary({ rows, open }: Props) {
  const [filter, choose] = useState('')
  const units = (r: Item) =>
    r.asset?.mode === 'Balance'
      ? r.asset.live + r.asset.stock
      : Number(r.asset?.quantity || 1)
  const assets = rows.filter((r) => r.stage && r.asset?.mode !== 'License')
  const totals = new Map<string, number>()
  for (const r of assets)
    totals.set(r.stage, (totals.get(r.stage) || 0) + units(r))
  const states = [...totals].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )
  const total = states.reduce((sum, [, n]) => sum + n, 0)
  const active = totals.has(filter) ? filter : ''
  const percent = (n: number) =>
    total ? Math.round((n * 1000) / total) / 10 : 0
  const types = new Set(assets.map((r) => r.asset?.type).filter(Boolean))
  const cards = [
    { label: 'Total units', value: total, icon: Boxes },
    {
      label: 'Assigned',
      value: totals.get('Assigned') || 0,
      icon: CircleCheck,
    },
    { label: 'Asset types', value: types.size, icon: Layers },
  ]
  return (
    <div className="unitSummary">
      <div className="unitCards">
        {cards.map(({ label, value, icon: Icon }) => (
          <div key={label}>
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
            <strong>{value.toLocaleString()}</strong>
          </div>
        ))}
      </div>
      <section className="card">
        <h3>
          <ChartPie size={18} /> Status breakdown
        </h3>
        <p>
          Includes individual devices and stock balances. Excludes software
          licenses.
        </p>
        {states.length ? (
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>Units</th>
                <th>Share of total</th>
              </tr>
            </thead>
            <tbody>
              {states.map(([state, n]) => (
                <tr key={state}>
                  <td>
                    <button
                      type="button"
                      aria-pressed={active === state}
                      onClick={() => choose(active === state ? '' : state)}
                    >
                      <ListFilter size={14} />
                      {state}
                    </button>
                  </td>
                  <td>{n.toLocaleString()}</td>
                  <td>
                    <div className="unitShare">
                      <progress value={n} max={total || 1} aria-label={state} />
                      {percent(n)}%
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p role="status">No equipment matches the current filters.</p>
        )}
      </section>
      {!!assets.length && (
        <section className="card assetWork">
          <div className="unitListHead">
            <h3>
              <Boxes size={18} />
              {active || 'All equipment'}
            </h3>
            {active && <button onClick={() => choose('')}>Clear filter</button>}
          </div>
          <Table
            key={active}
            head={['Asset', 'Type', 'Status', 'Units']}
            lines={assets
              .filter((r) => !active || r.stage === active)
              .map((r) => [
                <button onClick={() => open(r)}>{title(r)}</button>,
                r.asset?.type || 'Unspecified',
                r.stage,
                units(r),
              ])}
          />
        </section>
      )}
    </div>
  )
}

export function AssetWork(props: Props) {
  const { view, rows, open, refresh } = props
  const [group, set] = useState('')
  const d = rows.filter(device),
    today = iso(new Date()),
    soon = iso(new Date(Date.now() + 30 * 86400000))
  const button = (r: Item) => (
    <button onClick={() => open(r)}>{title(r)}</button>
  )
  if (view === 'serverConfig' || view === 'serverPower') return <Suspense fallback={<p role="status">Loading server tools...</p>}><ServerManager {...props} power={view === 'serverPower'} /></Suspense>
  if (view.startsWith('part')) return <HardwareHub key={view} {...props} />
  if (view.endsWith('History')) {
    const events = d
      .flatMap((r) =>
        (r.recentEvents || [])
          .filter((e) =>
            view === 'serviceHistory'
              ? e.action === 'Service' ||
                /^(maintenance|repair) /.test(e.operation)
              : view === 'custodyHistory'
                ? [
                    'Issued',
                    'Assignment',
                    'Transfer',
                    'Acknowledged',
                    'Return',
                  ].includes(e.action)
                : true,
          )
          .map((e) => ({ ...e, asset: r })),
      )
      .sort((a, b) => b.at.localeCompare(a.at))
    return (
      <section className="card assetWork">
        <p>
          Recent events from the last 50 changes per device. Open a device for
          full details.
        </p>
        <Table
          head={['Asset', 'Event', 'By', 'Recorded']}
          lines={events.map((e) => [
            button(e.asset),
            e.operation || e.action,
            e.actor,
            new Date(e.at).toLocaleString(),
          ])}
        />
      </section>
    )
  }
  if (view === 'calculator') return <Subnet />
  if (view === 'printers' || view === 'custom') return <Settings {...props} />
  if (view.startsWith('work:') || view === 'reserved')
    return (
      <WorkLog
        {...props}
        kind={view === 'reserved' ? 'reservation' : view.slice(5)}
      />
    )
  if (view.startsWith('decisions:'))
    return <AssetDecisions status={view.slice(10)} />
  if (view.startsWith('handover:'))
    return <Handover rows={rows} refresh={refresh} status={view.slice(9)} />
  const place: Record<string, string> = {
    Sites: 'location',
    Buildings: 'building',
    Floors: 'floor',
    Rooms: 'area',
  }
  if (view.startsWith('location:')) {
    const key = place[view.slice(9)]
    const value = (r: Item) =>
      String(
        r.asset?.[key] ||
          r.coverage?.[key] ||
          (key === 'location' && !r.sheet ? r.branch : '') ||
          'Unspecified',
      )
    const groups = Array.from(new Set(d.map(value))).sort()
    return (
      <section className="card assetWork">
        <PageActions>
          <select
            aria-label={view.slice(9)}
            value={group}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">All {view.slice(9)}</option>
            {groups.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </PageActions>
        <Table
          head={['Asset', view.slice(9), 'Status']}
          lines={d
            .filter((r) => !group || value(r) === group)
            .map((r) => [button(r), value(r), r.stage])}
        />
      </section>
    )
  }
  if (
    [
      'report',
      'stock',
      'employees',
      'networkReport',
      'softwareReport',
    ].includes(view)
  )
    return <AssetReports {...props} />
  if (view === 'stats' && props.data.company?.slug === 'layatech')
    return <AssetSummary {...props} />
  if (view === 'stats' || view === 'health') {
    const groups = new Map<string, number>()
    for (const r of rows) {
      const state = view === 'health' ? latest(r, 'monitoring')?.state : r.stage
      if (!state || r.asset?.mode === 'License') continue
      const qty =
        r.asset?.mode === 'Balance'
          ? r.asset.live + r.asset.stock
          : Number(r.asset?.quantity || 1)
      groups.set(state, (groups.get(state) || 0) + qty)
    }
    return (
      <section className="card assetWork">
        <Table
          head={[view === 'health' ? 'Latest health' : 'Status', 'Units']}
          lines={[...groups.entries()]}
        />
      </section>
    )
  }
  const dated = (r: Item) =>
    [r.coverage?.warranty, r.coverage?.amc].filter((v): v is string => !!v)
  const matches: Record<string, (r: Item) => boolean> = {
    imported: (r) => !!r.imported,
    exports: (r) => r.actions.includes('Export'),
    transfer: (r) =>
      r.stage === 'Assigned' &&
      r.actions.includes('Assign') &&
      r.actions.includes('Edit'),
    warranty: (r) => !!r.coverage?.warranty,
    amc: (r) => !!r.coverage?.amc,
    expired: (r) => dated(r).some((v) => v < today),
    expiring: (r) => dated(r).some((v) => v >= today && v <= soon),
    allocations: (r) => r.asset?.mode === 'License' && r.asset.live > 0,
    custody: (r) => r.stage === 'Assigned',
    warnings: (r) =>
      ['Warning', 'Offline'].includes(latest(r, 'monitoring')?.state || ''),
    rentalOverdue: (r) =>
      !!latest(r, 'rental')?.due &&
      latest(r, 'rental')!.due! < today &&
      latest(r, 'rental')!.state !== 'Returned',
    dueMaintenance: (r) => latest(r, 'maintenance')?.state === 'Scheduled',
    network: (r) =>
      !!(
        r.asset?.ip ||
        r.asset?.physicalIp ||
        /server|firewall|router|switch|access point|network/i.test(
          String(r.asset?.type),
        )
      ),
    mac: (r) => !!(r.asset?.wlan || r.asset?.lan),
  }
  const selected = (
    ['allocations', 'imported', 'exports'].includes(view) ? rows : d
  ).filter(matches[view] || (() => true))
  const columns: Record<string, [string, (r: Item) => React.ReactNode][]> = {
    allocations: [
      ['Allocated', (r) => r.asset?.live],
      ['Available', (r) => r.asset?.stock],
    ],
    network: [
      ['IP address', (r) => r.asset?.ip],
      ['Physical IP', (r) => r.asset?.physicalIp],
    ],
    mac: [
      ['LAN', (r) => r.asset?.lan],
      ['WLAN', (r) => r.asset?.wlan],
    ],
    rentalOverdue: [['Due', (r) => latest(r, 'rental')?.due]],
    dueMaintenance: [['Due', (r) => latest(r, 'maintenance')?.due]],
    warnings: [['Reading', (r) => latest(r, 'monitoring')?.description]],
    imported: [['Registered', (r) => r.created.slice(0, 10)]],
  }
  const extra =
    columns[view] ||
    (['warranty', 'amc', 'expired', 'expiring'].includes(view)
      ? ([
          ['Warranty expiry', (r: Item) => r.coverage?.warranty],
          ['AMC expiry', (r: Item) => r.coverage?.amc],
        ] as (typeof columns)[string])
      : ([
          ['Custodian', (r) => r.asset?.custodian],
          [
            'Location',
            (r) => r.asset?.location || (!r.sheet && r.branch) || 'Unspecified',
          ],
        ] as (typeof columns)[string]))
  return (
    <section className="card assetWork">
      {view === 'transfer' && (
        <p>
          Open a device to transfer it, or edit its status to return it to
          stock.
        </p>
      )}
      {view === 'transfer' && props.data.assetWorkspace?.issue && (
        <ReturnStock rows={selected} refresh={refresh} />
      )}
      {view === 'expiring' && <p>Coverage ending within 30 days</p>}
      <Table
        head={['Asset', 'Status', ...extra.map((c) => c[0])]}
        lines={selected.map((r) => [
          button(r),
          r.stage,
          ...extra.map((c) => c[1](r)),
        ])}
      />
    </section>
  )
}
