import { useState } from 'react'
import {
  Archive,
  Box,
  CircleCheck,
  Download,
  FileSpreadsheet,
  Wrench,
} from 'lucide-react'
import type { Item, Workspace } from './main'
import { AssetPager } from './Register'

const names: Record<string, string> = {
  report: 'Asset inventory',
  employees: 'Employee assignments',
  stock: 'Stock on hand',
  networkReport: 'Network monitoring',
  softwareReport: 'Software licenses',
}
const format = (n: number) => n.toLocaleString('en-IN')
const monitor = (r: Item) => r.work?.find((w) => w.kind === 'monitoring')
function units(r: Item, stockOnly: boolean) {
  const a = r.asset
  const pool = a && a.mode !== 'Device'
  const n = Number(a?.quantity || 1)
  const stock = pool
    ? a.stock
    : ['In stock', 'Stock fault'].includes(r.stage)
      ? n
      : 0
  return [
    stockOnly ? stock : pool ? a.live + a.stock : n,
    stockOnly ? 0 : pool ? a.live : r.stage === 'Assigned' ? n : 0,
    stock,
    pool ? a.faulty : r.stage === 'Stock fault' ? n : 0,
    r.stage === 'Under repair' ? n : 0,
    r.stage === 'Retired' ? n : 0,
  ]
}
const colors = ['#0b9785', '#4268df', '#e05b44', '#e6a022', '#8997af']
export function AssetReports({
  rows,
  data,
  view,
  open,
}: {
  rows: Item[]
  data: Workspace
  view: string
  open: (r: Item) => void
}) {
  const [filter, select] = useState(''),
    [page, go] = useState(0),
    [limit, resize] = useState(12)
  const [busy, setBusy] = useState(false),
    [error, fail] = useState('')
  const software = view === 'softwareReport',
    stock = view === 'stock'
  const by =
    view === 'employees'
      ? 'Custodian'
      : view === 'networkReport'
        ? 'Site'
        : software
          ? 'Product'
          : 'Category'
  const group = (r: Item) =>
    String(
      (view === 'employees'
        ? r.asset?.custodian
        : view === 'networkReport'
          ? r.asset?.location || (!r.sheet && r.branch)
          : r.asset?.type) || 'Unspecified',
    )
  const items = rows.filter(
    (r) =>
      r.kind === 'IT assets' &&
      (r.asset?.mode === 'License') === software &&
      (view !== 'employees' || r.stage === 'Assigned') &&
      (!stock || units(r, true)[2] > 0) &&
      (view !== 'networkReport' || !!monitor(r)),
  )
  const filtered = items.filter((r) => !filter || group(r) === filter)
  const values = new Map<string, number[]>()
  const total = [0, 0, 0, 0, 0, 0]
  for (const r of filtered) {
    const key = group(r),
      counts = values.get(key) || [0, 0, 0, 0, 0, 0]
    units(r, stock).forEach((n, i) => {
      total[i] += n
      counts[i] += n
    })
    values.set(key, counts)
  }
  const groups = Array.from(values).sort(
    ([x, a], [y, b]) => b[0] - a[0] || x.localeCompare(y),
  )
  const [all, live, held, bad, repair, retired] = total
  const slices = [live, held - bad, bad, repair, retired]
  let angle = 0
  const gradient = all
    ? 'conic-gradient(' +
      slices
        .map((v, i) => {
          const from = angle
          angle += (v * 360) / all
          return colors[i] + ' ' + from + 'deg ' + angle + 'deg'
        })
        .join(',') +
      ')'
    : 'var(--border)'
  const size = limit || Math.max(1, filtered.length),
    index = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1))
  const canExport = !!data.permissions['IT assets']?.includes('Export')
  const forbidden = filtered.some((r) => !r.actions.includes('Export'))
  async function download(excel: boolean) {
    setBusy(true)
    fail('')
    try {
      const res = await fetch('/api/v1/assets/reports/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Laya': 'web' },
        body: JSON.stringify({ view, excel, ids: filtered.map((r) => r.id) }),
      })
      if (!res.ok)
        throw Error(
          'Export unavailable. Refresh the report and check your permissions.',
        )
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download =
        names[view] +
        ' - ' +
        new Date().toISOString().slice(0, 10) +
        (excel ? '.xlsx' : '.csv')
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="assetWork inventoryReport">
      <header className="reportActions">
        <div>
          <h2>{names[view]}</h2>
          <small>
            {data.assetWorkspace?.fixedGroup || data.company?.display} ·{' '}
            {filtered.length} records
          </small>
        </div>
        <select
          aria-label={'Filter by ' + by}
          value={filter}
          onChange={(e) => {
            select(e.target.value)
            go(0)
          }}
        >
          <option value="">All · {by}</option>
          {Array.from(new Set([...items.map(group), filter]))
            .filter(Boolean)
            .sort()
            .map((v) => (
              <option key={v}>{v}</option>
            ))}
        </select>
        {canExport && (
          <>
            <button
              className="uiControl"
              disabled={busy || !filtered.length || forbidden}
              onClick={() => download(false)}
            >
              <Download size={15} />
              Export CSV
            </button>
            <button
              className="primary"
              disabled={busy || !filtered.length || forbidden}
              onClick={() => download(true)}
            >
              <FileSpreadsheet size={16} />
              {busy ? 'Preparing…' : 'Export Excel dashboard'}
            </button>
          </>
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {forbidden && canExport && (
        <p>
          Some selected records are restricted. Narrow your filters to export.
        </p>
      )}
      <div className="reportKpis">
        {[Box, CircleCheck, Archive, Wrench].map((Icon, i) => (
          <div key={i} className="card">
            <span
              style={{ color: [colors[1], colors[0], colors[1], colors[2]][i] }}
            >
              <Icon size={19} />
            </span>
            <small>
              {
                [
                  software
                    ? 'License seats'
                    : stock
                      ? 'Stock units'
                      : 'Total units',
                  'In use',
                  'Available',
                  'Faulty stock',
                ][i]
              }
            </small>
            <strong>{format([all, live, held - bad, bad][i])}</strong>
          </div>
        ))}
      </div>
      {!filtered.length ? (
        <div className="card empty">No matching records.</div>
      ) : (
        <>
          <div className="reportCharts">
            <section className="card">
              <h3>Unit status</h3>
              <div className="reportDistribution">
                <div className="reportRing" style={{ background: gradient }}>
                  <div>
                    <b>{format(all)}</b>
                    <small>Units</small>
                  </div>
                </div>
                <div>
                  {[
                    'In use',
                    'Available',
                    'Faulty',
                    'Under repair',
                    'Retired',
                  ].map((v, i) => (
                    <div key={v}>
                      <i style={{ background: colors[i] }} />
                      {v}
                      <b>{format(slices[i])}</b>
                    </div>
                  ))}
                </div>
              </div>
            </section>
            <section className="card">
              <h3>
                Top {Math.min(5, groups.length)} by {by.toLowerCase()}
              </h3>
              {groups.slice(0, 5).map(([key, [value]]) => (
                <div className="reportBar" key={key}>
                  <span title={key}>{key}</span>
                  <progress value={value} max={groups[0][1][0] || 1} />
                  <b>{format(value)}</b>
                </div>
              ))}
            </section>
          </div>
          <section className="card">
            <h3>{by} summary</h3>
            <div className="workTable">
              <table>
                <thead>
                  <tr>
                    {[
                      by,
                      'Total',
                      'In use',
                      'Stock',
                      'Faults in stock',
                      'Under repair',
                      'Retired',
                    ].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {groups.map(([name, counts]) => (
                    <tr key={name}>
                      <td>
                        <button
                          onClick={() => {
                            select(filter ? '' : name)
                            go(0)
                          }}
                        >
                          {name}
                        </button>
                      </td>
                      {counts.map((n, i) => (
                        <td key={i}>{format(n)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card">
            <h3>Register</h3>
            <div className="workTable">
              <table>
                <thead>
                  <tr>
                    {[
                      'Asset / balance',
                      'Type',
                      by === 'Site' ? 'Site' : 'Custodian',
                      'Status',
                      'Units',
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered
                    .slice(index * size, index * size + size)
                    .map((r) => (
                      <tr key={r.id}>
                        <td>
                          <button onClick={() => open(r)}>
                            {r.asset?.tag || r.title}
                          </button>
                        </td>
                        <td>{r.asset?.type}</td>
                        <td>
                          {by === 'Site' ? group(r) : r.asset?.custodian || '—'}
                        </td>
                        <td>
                          {view === 'networkReport'
                            ? monitor(r)?.state
                            : r.stage === 'Retired'
                              ? r.sheet?.status || r.stage
                              : r.stage}
                        </td>
                        <td>{format(units(r, stock)[0])}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <AssetPager
              count={filtered.length}
              index={index}
              go={go}
              limit={limit}
              resize={resize}
            />
          </section>
        </>
      )}
    </section>
  )
}
