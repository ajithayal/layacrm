import { useState } from 'react'
import {
  Boxes,
  Laptop,
  CircleCheck,
  TriangleAlert,
  ChevronRight,
  Tag,
  KeyRound,
  Warehouse,
} from 'lucide-react'
import type { Workspace } from './main'
import { Register } from './Register'
import './assets.css'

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
            readOnly={!!from}
            maxLength={80}
            defaultValue={
              from?.group || a?.group || data.company?.display || ''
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

export function Assets({
  initialView,
  rows,
  data,
  open,
  tag,
  format,
  date,
}: {
  initialView?: string
  rows: Row[]
  data: Workspace
  open: (r: Row) => void
  tag: (r: Row) => void
  format: (n: number) => string
  date: (s: string) => string
}) {
  const [group, setGroup] = useState(''),
    [type, setType] = useState(''),
    [view, setView] = useState(initialView || 'Summary'),
    [status, setStatus] = useState(''),
    [page, go] = useState(0)
  const groups = unique(rows.map((r) => r.asset?.group || 'Unspecified'))
  const shown = rows.filter(
    (r) => !group || (r.asset?.group || 'Unspecified') === group,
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
      (!type || (r.asset?.type || 'Unspecified') === type) &&
      (view === 'Licenses'
        ? r.asset?.mode === 'License'
        : view === 'Devices'
          ? unit(r)
          : view === 'Balances'
            ? r.asset?.mode === 'Balance'
            : r.asset?.mode !== 'License') &&
      (!status ||
        (status === 'faults' ? quantities(r)[3] > 0 : r.stage === status)),
  )
  const choices = ['Summary', 'Devices', 'Balances', 'Licenses', 'All records']
  const switchTo = (v: string, t = '', s = '') => {
    setView(v)
    setType(t)
    setStatus(s)
    go(0)
  }
  const last = Math.max(0, Math.ceil(selected.length / 12) - 1),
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
      sub: stock - faulty + ' without reported faults',
    },
    {
      label: 'Stock faults',
      n: faulty,
      icon: TriangleAlert,
      sub: 'Included in stock',
    },
    {
      label: 'License seats',
      n: seats,
      icon: KeyRound,
      sub: used + ' live · ' + free + ' available',
    },
  ]
  return (
    <section className="assetModule">
      <div className="assetGroups">
        {['', ...groups].map((g) => (
          <button
            key={g}
            aria-pressed={group === g}
            onClick={() => {
              setGroup(g)
              switchTo('Summary')
            }}
          >
            {g || 'All groups'}
          </button>
        ))}
        {group && !groups.includes(group) && (
          <button onClick={() => setGroup('')}>Clear group</button>
        )}
      </div>
      <div className="assetMetrics">
        {tiles.map(({ label, n, sub, icon: Icon }) => (
          <div className="card" key={label}>
            <div>
              <Icon size={17} />
              {label}
            </div>
            <strong>{n.toLocaleString('en-IN')}</strong>
            <small>{sub}</small>
          </div>
        ))}
      </div>
      <section className="card assetSheet">
        <div className="assetTabs">
          {choices.map((v) => (
            <button
              aria-pressed={v === view}
              key={v}
              onClick={() => switchTo(v)}
            >
              {v}
            </button>
          ))}
        </div>
        {view === 'All records' ? (
          <Register
            rows={shown}
            open={open}
            monetary={data.money}
            stages={data.stages['IT assets']}
            format={format}
            date={date}
          />
        ) : (
          <>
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
              {view !== 'Licenses' && (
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
                    Object.entries(states)
                      .filter(([k]) => k !== 'Balance')
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))
                  ) : (
                    <option value="faults">With stock faults</option>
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
            {!selected.length ? (
              <div className="empty">
                No matching{' '}
                {view === 'Summary' ? 'equipment' : view.toLowerCase()}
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
                            switchTo(v, kind)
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
                          {(view === 'Devices'
                            ? [
                                'Asset ID / Serial',
                                'Type / Model',
                                'Status',
                                'Condition',
                                'User / Room',
                                'Location',
                                'Group',
                              ]
                            : [
                                'Type',
                                'Group',
                                'Total',
                                'Live',
                                'Stock',
                                ...(view === 'Balances' ? ['Faults'] : []),
                                'Remarks',
                                '',
                              ]
                          ).map((k) => (
                            <th key={k}>{k}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {selected
                          .slice(index * 12, index * 12 + 12)
                          .map((r) => {
                            const a = r.asset,
                              [n, l, s, f] = quantities(r)
                            return (
                              <tr key={r.id} onClick={() => open(r)}>
                                {view === 'Devices' ? (
                                  <>
                                    <td>
                                      <button>
                                        <Laptop size={15} />
                                        {a?.tag || r.title}
                                      </button>
                                      <small>{a?.serial}</small>
                                    </td>
                                    <td>
                                      {a?.type || '—'}
                                      <small>
                                        {[a?.make, a?.model]
                                          .filter(Boolean)
                                          .join(' ')}
                                      </small>
                                    </td>
                                    <td>
                                      <span
                                        className={
                                          'assetState ' +
                                          (f
                                            ? 'assetFault'
                                            : l
                                              ? 'assetLive'
                                              : '')
                                        }
                                      >
                                        {states[r.stage]}
                                      </span>
                                      <small>{a?.issue}</small>
                                    </td>
                                    <td>{a?.condition || '—'}</td>
                                    <td>
                                      {a?.custodian || a?.area || '—'}
                                      <small>{a?.department}</small>
                                    </td>
                                    <td>
                                      {[a?.location, a?.floor]
                                        .filter(Boolean)
                                        .join(' · ') || '—'}
                                    </td>
                                    <td>{a?.group}</td>
                                  </>
                                ) : (
                                  <>
                                    <td>
                                      <button>{a?.type}</button>
                                    </td>
                                    <td>{a?.group}</td>
                                    <td>{n}</td>
                                    <td>{l}</td>
                                    <td>{s}</td>
                                    {view === 'Balances' && <td>{f || '—'}</td>}
                                    <td className="assetRemark">
                                      {a?.remarks}
                                    </td>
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
                                  </>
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
            {view !== 'Summary' && last > 0 && (
              <div className="assetPager">
                <button disabled={!index} onClick={() => go(index - 1)}>
                  Previous
                </button>{' '}
                Page {index + 1} of {last + 1}{' '}
                <button disabled={index === last} onClick={() => go(index + 1)}>
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </section>
  )
}
