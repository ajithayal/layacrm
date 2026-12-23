import { useEffect, useMemo, useRef } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  UserRound,
} from 'lucide-react'
import type { Item, Workspace } from './main'
import { EmployeePhoto } from './UserAccounts'
import './device-table.css'

const columns = [
  'Asset Name',
  'Asset User',
  'Purchase Date',
  'Warranty',
  'Warranty End Date',
  'Status',
] as const
type Column = (typeof columns)[number]
const optional = [
  'Asset ID',
  'Serial',
  'Type',
  'Model',
  'Condition',
  'Issue',
  'Room',
  'Department',
  'Location',
  'Group',
  'Legacy ID',
]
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

export function DeviceColumns({
  extra,
  setExtra,
}: {
  extra: string[]
  setExtra: (cols: string[]) => void
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        ref.current.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('focusin', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('focusin', close)
    }
  }, [])
  return (
    <details
      className="deviceColumns"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.currentTarget.open = false
          e.currentTarget.querySelector('summary')?.focus()
        }
      }}
    >
      <summary
        className="uiControl"
        title="Additional columns"
        aria-label="Additional columns"
      >
        <Columns3 size={16} />
        {!!extra.length && extra.length}
      </summary>
      <div>
        <strong>Additional columns</strong>
        {optional.map((key) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={extra.includes(key)}
              onChange={(e) =>
                setExtra(
                  e.target.checked
                    ? [...extra, key]
                    : extra.filter((k) => k !== key),
                )
              }
            />
            {key}
          </label>
        ))}
      </div>
    </details>
  )
}

export type DeviceSort = { key: Column; desc: boolean }
type Props = {
  sort?: DeviceSort
  order: (next: DeviceSort) => void
  rows: Item[]
  data: Workspace
  index: number
  size: number
  go: (p: number) => void
  extra: string[]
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
  extra,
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
  const available = rows.map((r) => {
    const a = r.asset,
      c = r.coverage
    const employee = employees.get(Number(c?.employeeId))
    const name = String(
      r.title?.trim() || model(r) || a?.tag || 'Unnamed asset',
    )
    const user = employee?.name || String(a?.custodian || '').trim()
    const purchased = parseDate(c?.purchaseDate)
    const end = parseDate(c?.warranty)
    const term = duration(parseDate(c?.warrantyStart), end)
    const state = r.reserved ? 'Reserved' : status(r)
    const values: Record<Column, string | number | undefined> = {
      'Asset Name': name,
      'Asset User': user || undefined,
      'Purchase Date': purchased?.valueOf(),
      Warranty: term?.days,
      'Warranty End Date': end?.valueOf(),
      Status: state,
    }
    return { r, employee, name, user, purchased, term, end, state, values }
  })
  if (sort) {
    const collator = new Intl.Collator(undefined, {
      numeric: true,
      sensitivity: 'base',
    })
    available.sort((a, b) => {
      const x = a.values[sort.key],
        y = b.values[sort.key]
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
  const fields = Array.from(
    new Set(rows.flatMap((r) => Object.keys(r.hardwareList || {}))),
  )
  const optionalCount = extra.length + fields.length
  const count =
    columns.length + Number(!!canSelect) + Number(!!actions) + optionalCount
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
            854 +
            (canSelect ? 52 : 0) +
            (actions ? 90 : 0) +
            optionalCount * 150,
        }}
      >
        <colgroup>
          {canSelect && <col style={{ width: 52 }} />}
          <col />
          <col style={{ width: optionalCount ? 196 : '19%' }} />
          <col style={{ width: 134 }} />
          <col style={{ width: 110 }} />
          <col style={{ width: 162 }} />
          <col style={{ width: 106 }} />
          {Array.from({ length: optionalCount }, (_, i) => (
            <col key={i} style={{ width: 150 }} />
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
            {columns.map((key) => {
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
                    {key}
                    <Icon aria-hidden size={15} />
                  </button>
                </th>
              )
            })}
            {[...extra, ...fields].map((k, i) => (
              <th scope="col" key={i} title={k}>
                {k}
              </th>
            ))}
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
          {page.map(
            ({ r, employee, name, user, purchased, term, end, state }) => {
              const a = r.asset
              const info: Record<string, string | number | undefined> = {
                'Asset ID': a?.tag,
                Serial: a?.serial,
                Type: a?.type,
                Model: model(r),
                Condition: a?.condition,
                Issue: a?.issue,
                Room: a?.area,
                Department: a?.department,
                Location: [a?.location, a?.floor].filter(Boolean).join(' · '),
                Group: a?.group,
                'Legacy ID': r.sheet?.legacy,
              }
              const label = [
                name,
                a?.tag && a.tag !== name ? a.tag : '',
                a?.serial,
              ]
                .filter(Boolean)
                .join(' · ')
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
                  <td>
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
                      {name}
                    </button>
                  </td>
                  <td>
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
                  </td>
                  <td>{purchased ? shortDate(purchased) : '—'}</td>
                  <td>{term?.label || '—'}</td>
                  <td>{end ? shortDate(end) : '—'}</td>
                  <td>
                    <span
                      className={'deviceBadge ' + tone}
                      title={String(a?.issue || state)}
                    >
                      {state}
                    </span>
                  </td>
                  {[
                    ...extra.map((k) => info[k]),
                    ...fields.map((k) => r.hardwareList?.[k]),
                  ].map((v, i) => (
                    <td key={i} title={String(v ?? '')}>
                      {v || '—'}
                    </td>
                  ))}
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
            },
          )}
        </tbody>
      </table>
    </div>
  )
}
