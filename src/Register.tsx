import { Schedule } from './WorkspaceTools'
import { Fragment, useState, type ReactNode } from 'react'
import {
  Columns3,
  ChevronRight,
  ArrowUpDown,
  List,
  Columns,
  CalendarDays,
} from 'lucide-react'
import type { Workspace } from './main'
type RecordRow = Workspace['records'][number]
const fields = {
  title: 'Name',
  stage: 'Stage',
  person: 'Owner',
  branch: 'Branch',
  amount: 'Value',
  due: 'Follow-up',
}
type Field = keyof typeof fields
export function AssetPager({
  count,
  index,
  limit,
  resize,
  go,
}: {
  count: number
  index: number
  limit: number
  resize: (n: number) => void
  go: (n: number) => void
}) {
  const size = limit || Math.max(count, 1)
  const pages = Math.max(1, Math.ceil(count / size))
  return (
    <div className="assetPager">
      <label>
        Rows per page{' '}
        <select
          value={limit}
          onChange={(e) => {
            resize(Number(e.target.value))
            go(0)
          }}
        >
          {[10, 12, 25, 50, 100, 0].map((n) => (
            <option key={n} value={n}>
              {n || 'All'}
            </option>
          ))}
        </select>
      </label>
      <span aria-live="polite">
        {count ? index * size + 1 : 0}–{Math.min((index + 1) * size, count)} of{' '}
        {count}
      </span>
      <button type="button" disabled={!index} onClick={() => go(index - 1)}>
        Previous
      </button>
      <label>
        Page{' '}
        <select
          aria-label="Go to page"
          value={index}
          onChange={(e) => go(Number(e.target.value))}
        >
          {Array.from({ length: pages }, (_, i) => (
            <option value={i} key={i}>
              {i + 1}
            </option>
          ))}
        </select>{' '}
        of {pages}
      </label>
      <button
        type="button"
        disabled={index >= pages - 1}
        onClick={() => go(index + 1)}
      >
        Next
      </button>
    </div>
  )
}
export function Register({
  rows,
  preset,
  open,
  format,
  date,
  stages,
  monetary,
  rowActions,
  bulkActions,
}: {
  preset?: string
  rows: RecordRow[]
  open: (r: RecordRow) => void
  format: (v: number) => string
  date: (s: string) => string
  stages?: string[]
  monetary: string[]
  rowActions?: (r: RecordRow) => ReactNode
  bulkActions?: (rows: RecordRow[]) => ReactNode
}) {
  const [stage, setStage] = useState(
      stages?.includes(preset || '') ? preset || '' : '',
    ),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('')
  const [sort, order] = useState<Field>(),
    [desc, reverse] = useState(false),
    [page, jump] = useState(0)
  const [hidden, hide] = useState<Field[]>([]),
    [view, display] = useState(
      preset === 'calendar'
        ? 'Calendar'
        : preset === 'board'
          ? 'Board'
          : 'List',
    )
  const [checked, check] = useState<number[]>([])
  const [copyMessage, notify] = useState('')
  const cols = (Object.keys(fields) as Field[]).filter(
    (k) =>
      k !== 'amount' ||
      rows.some(
        (r) => r.actions.includes('Value') && monetary.includes(r.kind),
      ),
  )
  const shown = cols.filter((k) => !hidden.includes(k))
  const value = (r: RecordRow, k: Field) =>
    k === 'amount' &&
    (!r.actions.includes('Value') || !monetary.includes(r.kind))
      ? ''
      : r[k]
  const filtered = rows.filter(
    (r) =>
      (!stage || r.stage === stage) &&
      (!from || r.due >= from) &&
      (!to || (r.due && r.due <= to)),
  )
  if (sort)
    filtered.sort(
      (a, b) =>
        String(value(a, sort)).localeCompare(
          String(value(b, sort)),
          undefined,
          { numeric: true },
        ) * (desc ? -1 : 1),
    )
  const [limit, resize] = useState(10)
  const size = limit || Math.max(filtered.length, 1),
    last = Math.max(0, Math.ceil(filtered.length / size) - 1),
    index = Math.min(page, last)
  const current = filtered.slice(index * size, index * size + size)
  const selected = filtered.filter((r) => checked.includes(r.id))
  const groups = stages || []
  return (
    <>
      <div className="filterBar">
        <select
          aria-label="Stage filter"
          value={stage}
          onChange={(e) => {
            setStage(e.target.value)
            jump(0)
          }}
        >
          <option value="">All stages</option>
          {[...new Set([...(stages || rows.map((r) => r.stage)), stage])]
            .filter(Boolean)
            .map((s) => (
              <option key={s}>{s}</option>
            ))}
        </select>
        <label>
          From{' '}
          <input
            type="date"
            aria-label="Follow-up from"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value)
              jump(0)
            }}
          />
        </label>
        <label>
          To{' '}
          <input
            type="date"
            aria-label="Follow-up to"
            value={to}
            onChange={(e) => {
              setTo(e.target.value)
              jump(0)
            }}
          />
        </label>
        {(from || to || stage) && (
          <button
            onClick={() => {
              setFrom('')
              setTo('')
              setStage('')
              jump(0)
            }}
          >
            Reset
          </button>
        )}
        {view === 'List' && (
          <details>
            <summary>
              <Columns3 size={15} /> Columns
            </summary>
            <div className="card">
              {cols.slice(1).map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={shown.includes(k)}
                    onChange={() =>
                      hide(
                        hidden.includes(k)
                          ? hidden.filter((x) => x !== k)
                          : [...hidden, k],
                      )
                    }
                  />
                  {fields[k]}
                </label>
              ))}
            </div>
          </details>
        )}
        {stages && (
          <div className="periods">
            {Object.entries({
              List,
              Board: Columns,
              Calendar: CalendarDays,
            }).map(([name, Icon]) => (
              <button
                key={name}
                title={name}
                aria-label={name}
                aria-pressed={view === name}
                onClick={() => display(name)}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>
        )}
      </div>
      {!filtered.length ? (
        <div className="empty">No matching records</div>
      ) : view === 'Calendar' ? (
        <Schedule rows={filtered} open={open} />
      ) : view === 'Board' ? (
        <div className="board">
          {groups.map((s) => (
            <section key={s}>
              <strong>{s}</strong>
              {filtered
                .filter((r) => r.stage === s)
                .map((r) => (
                  <Fragment key={r.id}>
                    <button className="card" onClick={() => open(r)}>
                      {r.title}
                      {r.asset?.tag && <small>{r.asset.tag}</small>}
                      <small>
                        {r.person} · {date(r.due)}
                      </small>
                    </button>
                    {rowActions?.(r)}
                  </Fragment>
                ))}
            </section>
          ))}
        </div>
      ) : (
        <>
          {selected.length > 0 && (
            <div className="filterBar">
              {selected.length} selected {bulkActions?.(selected)}
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      selected.map((r) => '#' + r.id).join(', '),
                    )
                    notify('IDs copied')
                  } catch {
                    notify(
                      'Clipboard unavailable. Select the IDs in the table instead.',
                    )
                  }
                }}
              >
                Copy IDs
              </button>
              <button
                onClick={() => {
                  check([])
                  notify('')
                }}
              >
                Clear selection
              </button>
              <small role="status">{copyMessage}</small>
            </div>
          )}
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select page"
                      checked={current.every((r) => checked.includes(r.id))}
                      onChange={(e) =>
                        check(
                          e.target.checked
                            ? [
                                ...new Set([
                                  ...checked,
                                  ...current.map((r) => r.id),
                                ]),
                              ]
                            : checked.filter(
                                (id) => !current.some((r) => r.id === id),
                              ),
                        )
                      }
                    />
                  </th>
                  {shown.map((k) => (
                    <th
                      key={k}
                      aria-sort={
                        sort === k
                          ? desc
                            ? 'descending'
                            : 'ascending'
                          : 'none'
                      }
                    >
                      <button
                        onClick={() => {
                          order(k)
                          reverse(sort === k && !desc)
                          jump(0)
                        }}
                      >
                        {fields[k]}{' '}
                        {sort === k ? (
                          desc ? (
                            '↓'
                          ) : (
                            '↑'
                          )
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </button>
                    </th>
                  ))}
                  {rowActions ? (
                    <th className="assetActionsCell">Actions</th>
                  ) : (
                    <th />
                  )}
                </tr>
              </thead>
              <tbody>
                {current.map((r) => (
                  <tr key={r.id} onClick={() => open(r)}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        aria-label={'Select ' + r.title}
                        type="checkbox"
                        checked={checked.includes(r.id)}
                        onChange={(e) =>
                          check(
                            e.target.checked
                              ? [...checked, r.id]
                              : checked.filter((x) => x !== r.id),
                          )
                        }
                      />
                    </td>
                    {shown.map((k) => (
                      <td key={k}>
                        {k === 'title' ? (
                          <>
                            <button>{r.title}</button>
                            <small>
                              {r.asset?.tag || r.kind} · #{r.id}
                            </small>
                          </>
                        ) : k === 'stage' ? (
                          <b className="status" data-stage={r.stage}>
                            {r.stage}
                          </b>
                        ) : k === 'amount' ? (
                          value(r, k) === '' ? (
                            '—'
                          ) : (
                            format(r.amount)
                          )
                        ) : k === 'due' ? (
                          date(r.due)
                        ) : (
                          r[k]
                        )}
                      </td>
                    ))}
                    <td className={rowActions ? 'assetActionsCell' : undefined}>
                      {rowActions ? rowActions(r) : <ChevronRight size={16} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {bulkActions ? (
            <AssetPager
              count={filtered.length}
              index={index}
              limit={limit}
              resize={resize}
              go={jump}
            />
          ) : (
            <div className="pager">
              <span>
                {index * size + 1}–{index * size + current.length} of{' '}
                {filtered.length}
              </span>
              <button disabled={!index} onClick={() => jump(index - 1)}>
                Previous
              </button>
              <button disabled={index === last} onClick={() => jump(index + 1)}>
                Next
              </button>
            </div>
          )}
        </>
      )}
    </>
  )
}
