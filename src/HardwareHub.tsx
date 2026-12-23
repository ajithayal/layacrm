import { useState, useEffect } from 'react'
import { api, type Workspace, type Item } from './main'
import {
  Modal,
  Pick,
  Text,
  fileData,
  useCatalog,
  type Row,
} from './HardwareFields'
import { Designer } from './HardwareDesigner'
const root = 'assets/hardware/'
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
async function workbook(query: string, name: string) {
  const res = await fetch('/api/v1/' + root + query, {
    headers: { 'X-Laya': 'web' },
  })
  if (!res.ok) throw Error((await res.json()).detail || 'Download failed.')
  download(await res.blob(), name + '.xlsx')
}
async function output(index: number, name: string, format: string) {
  const path = 'reports?index=' + index
  if (format === 'Excel') return workbook(path + '&excel=true', name)
  const rows: Row[] = (await api(root + path + '&export=true')).rows
  const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
  if (format === 'CSV') {
    const cell = (v: any) =>
      '"' +
      String(v ?? '')
        .replace(/^\s*[=+@-]/, "'$&")
        .replaceAll('"', '""') +
      '"'
    download(
      new Blob(
        [
          '\ufeff' +
            [cols, ...rows.map((r) => cols.map((k) => r[k]))]
              .map((a) => a.map(cell).join(','))
              .join('\r\n'),
        ],
        { type: 'text/csv;charset=utf-8' },
      ),
      name + '.csv',
    )
  } else {
    const { jsPDF } = await import('jspdf')
    const pdf = new jsPDF()
    let y = 0
    function heading() {
      pdf
        .setTextColor('#18355B')
        .setFontSize(15)
        .text(name, 14, 17)
        .setFontSize(9)
        .text(
          rows.length + ' records   /   ' + new Date().toLocaleDateString(),
          14,
          24,
        )
      y = 34
    }
    heading()
    rows.forEach((r, i) => {
      if (y > 253) {
        pdf.addPage()
        heading()
      }
      pdf
        .setFillColor('#EEF3FB')
        .rect(12, y - 5, 186, 8, 'F')
        .setFontSize(10)
        .text(i + 1 + '   ' + String(r['Asset Tag'] || '').slice(0, 80), 15, y)
      y += 9
      pdf.setFontSize(9)
      for (const k of cols)
        if (r[k] !== undefined && r[k] !== '') {
          for (const line of pdf.splitTextToSize(
            k + '  /  ' + String(r[k]),
            178,
          )) {
            if (y > 281) {
              pdf.addPage()
              heading()
            }
            pdf.text(line, 15, y)
            y += 5
          }
        }
      y += 6
    })
    pdf.save(name + '.pdf')
  }
}
function Table({
  rows,
  action,
  unsortable = [],
}: {
  rows: Row[]
  unsortable?: string[]
  action?: (r: Row) => React.ReactNode
}) {
  const [page, go] = useState(0),
    [sort, by] = useState(''),
    [rev, reverse] = useState(false)
  const order = [
    'Asset Tag',
    'Asset Name',
    'Component Type',
    'Serial Number',
    'Component Status',
    'Bay Number',
    'Capacity',
    'Capacity Unit',
    'Part Number',
    'Category',
    'Status',
    'Location',
  ]
  const allKeys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
  const keys = [
    ...order.filter((k) => allKeys.includes(k)),
    ...allKeys.filter((k) => !order.includes(k)),
  ]
  const start =
    Math.min(page, Math.max(0, Math.ceil(rows.length / 25) - 1)) * 25
  const list = sort
    ? [...rows].sort(
        (a, b) =>
          String(a[sort] ?? '').localeCompare(
            String(b[sort] ?? ''),
            undefined,
            { numeric: true },
          ) * (rev ? -1 : 1),
      )
    : rows
  if (!rows.length) return <p className="empty">No matching records.</p>
  return (
    <>
      <div className="hwScroll">
        <table>
          <thead>
            <tr>
              {action && <th>Actions</th>}
              {keys.map((k) => (
                <th key={k}>
                  <button
                    disabled={unsortable.includes(k)}
                    onClick={() => {
                      reverse(sort === k && !rev)
                      by(k)
                      go(0)
                    }}
                  >
                    {k}
                    {sort === k ? (rev ? ' ↓' : ' ↑') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice(start, start + 25).map((r, i) => (
              <tr key={i}>
                {action && <td>{action(r)}</td>}
                {keys.map((k) => (
                  <td key={k}>{r[k] ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="hwBar">
        <button disabled={!start} onClick={() => go(start / 25 - 1)}>
          Previous
        </button>
        {start + 1}–{Math.min(start + 25, rows.length)} of {rows.length}
        <button
          disabled={start + 25 >= rows.length}
          onClick={() => go(start / 25 + 1)}
        >
          Next
        </button>
      </div>
    </>
  )
}
export function HardwareHub({
  data,
  view,
  open,
  refresh,
}: {
  data: Workspace
  view: string
  open: (r: Item) => void
  refresh: () => Promise<void>
}) {
  const [cat, setCatalog, error] = useCatalog(true)
  const [scope, restrict] = useState<Row>()
  const [result, load] = useState<Row>(),
    [index, select] = useState(view === 'parts' ? 2 : 0),
    [mode, choose] = useState(5),
    [category, group] = useState(''),
    [sub, subgroup] = useState(''),
    [q, search] = useState(''),
    [file, upload] = useState(''),
    [preview, review] = useState<Row[]>([]),
    [notice, say] = useState(''),
    [busy, lock] = useState(false),
    [row, show] = useState<Row>(),
    [column, filter] = useState(''),
    [nonce, reload] = useState(0)
  useEffect(() => {
    if (!['partReports', 'parts'].includes(view)) return
    const recheck = () => {
      if (!document.hidden) reload((n) => n + 1)
    }
    window.addEventListener('focus', recheck)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      window.removeEventListener('focus', recheck)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [view])
  useEffect(() => {
    if (view === 'partSettings') return
    const ac = new AbortController()
    load(undefined)
    say('')
    api(root + 'reports?index=' + index, undefined, 'GET', ac.signal)
      .then(load)
      .catch((e) => {
        if (!ac.signal.aborted) say(e.message)
      })
    return () => ac.abort()
  }, [index, nonce, view])
  async function run(f: () => Promise<void>) {
    say('')
    lock(true)
    try {
      await f()
    } catch (e) {
      say((e as Error).message)
    } finally {
      lock(false)
    }
  }
  if (!cat) return <p>{error || 'Loading asset configuration…'}</p>
  if (view === 'partSettings')
    return (
      <section className="card">
        <Designer {...{ cat, setCatalog, data }} />
      </section>
    )
  if (!result) return <p role="status">{notice || 'Loading records…'}</p>
  const { rows, reports, modes } = result as {
    rows: Row[]
    reports: string[]
    modes: string[]
  }
  const msg = notice && <p role="status">{notice}</p>
  if (view === 'partBooks')
    return (
      <div className="hw card">
        <h3>Excel templates · v{cat.config.version}</h3>
        {cat.canExport && (
          <div className="hwBar">
            <Pick
              name="Template"
              options={modes}
              value={modes[mode]}
              set={(v) => choose(modes.indexOf(v))}
            />
            {mode === 1 && (
              <>
                <Pick
                  name="Category"
                  empty="Choose a category"
                  options={Object.keys(cat.config.categories)}
                  value={category}
                  set={(v) => {
                    group(v)
                    subgroup('')
                  }}
                />
                <Pick
                  name="Subcategory"
                  empty="All subcategories"
                  value={sub}
                  options={cat.config.categories[category] || []}
                  set={subgroup}
                />
              </>
            )}
            <button
              className="hwPrimary"
              disabled={busy || (mode === 1 && !category)}
              onClick={() =>
                run(() =>
                  workbook(
                    'template?mode=' +
                      mode +
                      (mode === 1
                        ? '&' + new URLSearchParams({ category, sub })
                        : ''),
                    modes[mode],
                  ),
                )
              }
            >
              Download Excel Template
            </button>
          </div>
        )}
        <h4>Import assets and components</h4>
        <p>
          Keep existing IDs and versions for updates. Blank cells preserve saved
          values. Use the same import reference on each new device and its
          parts.
        </p>
        <div className="hwBar">
          <input
            aria-label="Excel workbook"
            type="file"
            accept=".xlsx"
            disabled={busy}
            onChange={(e) => {
              review([])
              upload('')
              const f = e.target.files?.[0]
              if (f) run(async () => upload((await fileData(f)).split(',')[1]))
            }}
          />
          <button
            disabled={!file || busy}
            onClick={() =>
              run(async () => {
                review([])
                review((await api(root + 'import', { file })).rows)
              })
            }
          >
            Preview import
          </button>
          {!!preview.length && (
            <button
              className="hwPrimary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (
                    !confirm(
                      'Apply the listed changes, including any category changes?',
                    )
                  )
                    return
                  await api(root + 'import', { file, confirm: true })
                  review([])
                  upload('')
                  say('Workbook imported.')
                  await refresh()
                })
              }
            >
              Confirm import
            </button>
          )}
        </div>
        {msg}
        {!!preview.length && <Table rows={preview} />}
      </div>
    )
  const excluded = (flag: string) =>
    cat.config.fields
      .filter((f: Row) => !f[flag])
      .map((f: Row) => 'field.' + f.key)
  const blocked = excluded('search')
  const columns = Array.from(
    new Set(rows.flatMap((r) => Object.keys(r))),
  ).filter((k) => !excluded('filter').includes(k))
  const list = rows
    .filter(
      (r) =>
        !scope ||
        (scope.id === r['Asset ID'] &&
          (!scope.service || r.action === 'Service')),
    )
    .filter((r) =>
      (column
        ? [r[column]]
        : Object.keys(r)
            .filter((k) => !blocked.includes(k))
            .map((k) => r[k])
      ).some((v) =>
        String(v ?? '')
          .toLowerCase()
          .includes(q.toLowerCase()),
      ),
    )
  const change = (i: number, s = '') => {
    restrict(undefined)
    select(i)
    search(s)
    filter('')
    show(undefined)
  }
  const find = (r: Row) =>
    data.records.find((a) => a.id === Number(r['Asset ID']))
  return (
    <section className="hw card">
      <h3>
        {view === 'parts' ? 'Component search' : reports[index]} · {list.length}
      </h3>
      <div className="hwBar">
        <Pick
          name="Report"
          options={reports}
          value={reports[index]}
          set={(v) => change(reports.indexOf(v))}
        />
        <Pick
          name="Filter by"
          options={columns}
          value={column}
          set={filter}
          empty="All columns"
        />
        <Text name="Serial, tag or keyword" value={q} set={search} />
        <button onClick={() => reload(nonce + 1)}>Refresh</button>
      </div>
      {scope && (
        <div className="hwBar">
          {scope.service ? 'Service history' : 'History'} for {scope.label}
          <button onClick={() => restrict(undefined)}>
            Clear asset filter
          </button>
        </div>
      )}
      {cat.canExport && (
        <div className="hwBar">
          Export full report{' '}
          {['Excel', 'CSV', 'PDF'].map((f) => (
            <button
              key={f}
              disabled={busy}
              onClick={() => run(() => output(index, reports[index], f))}
            >
              {f}
            </button>
          ))}
        </div>
      )}
      {msg}
      <Table
        unsortable={excluded('sort')}
        key={index + q + column}
        rows={list}
        action={(r) => (
          <div className="hwBar">
            {find(r) && (
              <button onClick={() => open(find(r)!)}>View Asset</button>
            )}
            <button onClick={() => show(r)}>
              {r['Component ID'] ? 'View Component' : 'Details'}
            </button>
          </div>
        )}
      />
      {row && (
        <Modal
          title={row['Asset Tag'] || 'Details'}
          close={() => show(undefined)}
        >
          <div className="hwBar">
            <button
              onClick={() => {
                change(8)
                restrict({ id: row['Asset ID'], label: row['Asset Tag'] })
              }}
            >
              View Replacement History
            </button>
            <button
              onClick={() => {
                change(17)
                restrict({
                  id: row['Asset ID'],
                  label: row['Asset Tag'],
                  service: true,
                })
              }}
            >
              View Service History
            </button>
            <button
              onClick={() =>
                change(18, row['Component ID'] || row['Asset Tag'])
              }
            >
              Component history
            </button>
          </div>
          <div className="hwGrid">
            {Object.entries(row).map(([k, v]) => (
              <label key={k}>
                {k}
                <strong>{v || v === 0 ? v : '—'}</strong>
              </label>
            ))}
          </div>
        </Modal>
      )}
    </section>
  )
}
