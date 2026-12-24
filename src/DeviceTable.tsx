import { useMemo } from 'react'
import type { Field } from './InventoryColumns'
import { ArrowDown, ArrowUp, ArrowUpDown, UserRound } from 'lucide-react'
import type { Item, Workspace } from './main'
import { EmployeePhoto } from './UserAccounts'
import './device-table.css'

const dates = new Set([
  'created',
  'due',
  'assignedDate',
  'warrantyStart',
  'warrantyEnd',
  'purchaseDate',
  'amcStart',
  'amcEnd',
])
const numbers = new Set([
  'quantity',
  'price',
  'gst',
  'total',
  'usefulLife',
  'residual',
  'sheetRow',
])
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
function shortDate(date: Date) {
  return dateFormat.format(date).replace('Sept', 'Sep')
}
function parseDate(value?: string) {
  if (!value || !/^\d{4}-\d\d-\d\d$/.test(value)) return
  const day = new Date(value + 'T00:00:00Z')
  if (!Number.isNaN(day.valueOf()) && day.toISOString().slice(0, 10) === value)
    return day
}
function duration(start: Date | undefined, end: Date | undefined) {
  if (!start || !end || end < start) return
  const days = (end.valueOf() - start.valueOf()) / 86400000
  const months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    end.getUTCMonth() -
    start.getUTCMonth()
  const whole = months > 0 && start.getUTCDate() === end.getUTCDate()
  const n = whole ? months : days
  return {
    days,
    label: n + ' ' + (whole ? 'month' : 'day') + (n === 1 ? '' : 's'),
  }
}

export type DeviceSort = { key: string; desc: boolean }
type Props = {
  sort?: DeviceSort
  order: (next: DeviceSort) => void
  rows: Item[]
  data: Workspace
  index: number
  size: number
  go: (p: number) => void
  columns: Field[]
  checked: number[]
  check: (ids: number[]) => void
  selectable: (r: Item) => boolean
  open: (r: Item) => void
  actions?: (r: Item) => React.ReactNode
  empty: React.ReactNode
  status: (r: Item) => string
  model: (r: Item) => string
}

export function DeviceTable({
  rows,
  data,
  index,
  size,
  go,
  sort,
  order,
  columns,
  checked,
  check,
  selectable,
  open,
  actions,
  empty,
  status,
  model,
}: Props) {
  const employees = useMemo(
    () => new Map([...data.staff, data.user].map((p) => [p.id, p])),
    [data.staff, data.user],
  )
  const canSelect =
    rows.some(selectable) ||
    (!rows.length &&
      data.permissions['IT assets']?.some(
        (x) => x === 'Delete' || x === 'Export',
      ))
  const titles = useMemo(
    () => new Map(data.records.map((r) => [r.id, r.title])),
    [data.records],
  )
  const available = rows.map((r) => {
    const a = r.asset,
      c = r.coverage
    const employee = employees.get(Number(c?.employeeId))
    const name = String(
      r.title?.trim() || model(r) || a?.tag || 'Unnamed asset',
    )
    const user = employee?.name || String(a?.custodian || '').trim()
    const term = duration(parseDate(c?.warrantyStart), parseDate(c?.warranty))
    const state = r.reserved ? 'Reserved' : status(r)
    const values: Record<string, string | number | undefined> = {
      ...a,
      ...r.inventoryFacts,
      title: name,
      custodian: user || undefined,
      term: term?.days,
      stage: state,
      purchaseDate: c?.purchaseDate,
      warrantyStart: c?.warrantyStart,
      warrantyEnd: c?.warranty,
      amcEnd: c?.amc,
      building: c?.building,
      rack: c?.rack,
      created: r.created?.slice(0, 10),
      due: r.due,
      owner: employees.get(r.owner)?.name || r.person,
      org: data.company?.display,
      source: r.source ? titles.get(r.source) : undefined,
      notes: r.actions.includes('Notes') ? r.notes : undefined,
      legacy: r.sheet?.legacy,
      originalTag: r.sheet?.originalTag,
      sheetStatus: r.sheet?.status,
      ownership: r.sheet?.ownership,
      sheetRow: r.sheet?.row,
      subcategory: r.inventorySubcategory || r.inventoryFacts?.subcategory,
    }
    for (const [k, v] of Object.entries(r.hardwareList || {}))
      values['hw:' + k] = v
    return { r, employee, name, user, term, state, values }
  })
  if (sort && columns.some((f) => f.key === sort.key)) {
    const collator = new Intl.Collator(undefined, {
      numeric: true,
      sensitivity: 'base',
    })
    available.sort((a, b) => {
      const normalized = (v: string | number | undefined) =>
        v == null || v === ''
          ? undefined
          : numbers.has(sort.key) && Number.isFinite(Number(v))
            ? Number(v)
            : v
      const x = normalized(a.values[sort.key]),
        y = normalized(b.values[sort.key])
      if (x === undefined || y === undefined)
        return Number(x === undefined) - Number(y === undefined)
      const diff =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : collator.compare(String(x), String(y))
      return sort.desc ? -diff : diff
    })
  }
  const page = available.slice(index * size, (index + 1) * size)
  const ids = page.filter((x) => selectable(x.r)).map((x) => x.r.id)
  const selection = new Set(checked)
  const selected = ids.filter((id) => selection.has(id)).length
  const all = !!ids.length && selected === ids.length
  const count = columns.length + Number(!!canSelect) + Number(!!actions)
  const link =
    columns.find((f) => f.key === 'title') ||
    columns.find((f) => f.key === 'tag') ||
    columns[0]
  return (
    <div
      className="deviceScroll"
      role="region"
      aria-label="Individual devices"
      tabIndex={0}
    >
      <table
        className="deviceList"
        aria-label="Asset inventory"
        style={{
          minWidth:
            columns.reduce((sum, f) => sum + f.width, 0) +
            (canSelect ? 52 : 0) +
            (actions ? 90 : 0),
        }}
      >
        <colgroup>
          {canSelect && <col style={{ width: 52 }} />}
          {columns.map((f) => (
            <col
              key={f.key}
              style={{ width: f === link ? undefined : f.width }}
            />
          ))}
          {actions && <col style={{ width: 90 }} />}
        </colgroup>
        <thead>
          <tr>
            {canSelect && (
              <th scope="col" className="deviceCheck">
                <input
                  type="checkbox"
                  aria-label="Select all devices on this page"
                  disabled={!ids.length}
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = selected > 0 && !all
                  }}
                  onChange={(e) =>
                    check(
                      e.target.checked
                        ? Array.from(new Set([...checked, ...ids]))
                        : checked.filter((id) => !ids.includes(id)),
                    )
                  }
                />
              </th>
            )}
            {columns.map(({ key, label }) => {
              const active = sort?.key === key
              const Icon = !active
                ? ArrowUpDown
                : sort.desc
                  ? ArrowDown
                  : ArrowUp
              return (
                <th
                  scope="col"
                  key={key}
                  aria-sort={
                    active ? (sort.desc ? 'descending' : 'ascending') : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      order({ key, desc: !!active && !sort.desc })
                      go(0)
                    }}
                  >
                    {label}
                    <Icon aria-hidden size={15} />
                  </button>
                </th>
              )
            })}
            {actions && (
              <th scope="col" aria-label="Actions" className="deviceActions" />
            )}
          </tr>
        </thead>
        <tbody>
          {!page.length && (
            <tr>
              <td colSpan={count} className="deviceEmpty">
                {empty}
              </td>
            </tr>
          )}
          {page.map(({ r, employee, name, user, term, state, values }) => {
            const a = r.asset
            const label = [
              name,
              a?.tag && a.tag !== name ? a.tag : '',
              a?.serial,
            ]
              .filter(Boolean)
              .join(' Â· ')
            const tone = r.reserved
              ? 'attention'
              : r.stage === 'Assigned'
                ? 'positive'
                : r.stage === 'In stock'
                  ? 'stock'
                  : r.stage === 'Stock fault' || r.sheet?.status === 'SCRAP'
                    ? 'negative'
                    : r.stage === 'Under repair'
                      ? 'attention'
                      : 'neutral'
            return (
              <tr
                key={r.id}
                data-checked={selection.has(r.id)}
                onClick={() => open(r)}
              >
                {canSelect && (
                  <td
                    className="deviceCheck"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      aria-label={'Select ' + (a?.tag || name)}
                      checked={selection.has(r.id)}
                      disabled={!selectable(r)}
                      onChange={(e) =>
                        check(
                          e.target.checked
                            ? [...checked, r.id]
                            : checked.filter((id) => id !== r.id),
                        )
                      }
                    />
                  </td>
                )}
                {columns.map((f) => {
                  const raw = values[f.key]
                  const date = dates.has(f.key)
                    ? parseDate(String(raw))
                    : undefined
                  const text =
                    f.key === 'term'
                      ? term?.label
                      : date
                        ? shortDate(date)
                        : raw
                  const content =
                    f.key === 'custodian' ? (
                      <div className="deviceUser" title={user || 'Unassigned'}>
                        <span
                          className={
                            'deviceAvatar avatar' +
                            ((employee?.id || user.charCodeAt(0) || 0) % 5)
                          }
                          aria-hidden="true"
                        >
                          {employee?.photoId ? (
                            <EmployeePhoto person={employee} />
                          ) : user ? (
                            user
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((x) => x[0])
                              .join('')
                              .toUpperCase()
                          ) : (
                            <UserRound size={15} />
                          )}
                        </span>
                        <span>{user || 'Unassigned'}</span>
                      </div>
                    ) : f.key === 'stage' ? (
                      <span
                        className={'deviceBadge ' + tone}
                        title={String(a?.issue || state)}
                      >
                        {state}
                      </span>
                    ) : text == null || text === '' ? (
                      '—'
                    ) : (
                      text
                    )
                  return (
                    <td key={f.key} title={String(text ?? '')}>
                      {f === link ? (
                        <button
                          className="deviceName"
                          data-device={r.id}
                          type="button"
                          title={label}
                          aria-label={'View ' + label}
                          onClick={(e) => {
                            e.stopPropagation()
                            open(r)
                          }}
                        >
                          {content}
                        </button>
                      ) : (
                        content
                      )}
                    </td>
                  )
                })}
                {actions && (
                  <td
                    className="deviceActions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {actions(r)}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
