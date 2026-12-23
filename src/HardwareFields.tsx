import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { api, type Workspace } from './main'
import './hardware.css'

export type Row = Record<string, any>
export type Catalog = {
  draft?: Row
  config: Row
  fields: Record<string, string[]>
  roles: string[]
  statuses: string[]
  kinds: string[]
  canExport: boolean
  aliases: Record<string, string>
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return createPortal(
    <dialog className="hw" ref={ref} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          ×
        </button>
      </header>
      {children}
    </dialog>,
    document.body,
  )
}
export function fileData(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.onerror = () => fail(Error('Cannot read file'))
    reader.readAsDataURL(file)
  })
}
export function Pick({
  name,
  value,
  options,
  set,
  empty,
  locked = false,
}: {
  name: string
  value: string
  options: string[]
  set: (v: string) => void
  empty?: string
  locked?: boolean
}) {
  return (
    <label>
      {name}
      <select
        aria-label={name}
        disabled={locked}
        value={value || ''}
        onChange={(e) => set(e.target.value)}
      >
        {empty !== undefined && <option value="">{empty}</option>}
        {[...new Set([...options, ...(value ? [value] : [])])].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  )
}
export function Text({
  name,
  value,
  set,
  type = 'text',
  locked = false,
}: {
  name: string
  value: string
  set: (s: string) => void
  type?: string
  locked?: boolean
}) {
  return (
    <label>
      {name}
      <input
        disabled={locked}
        type={type}
        value={value || ''}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function types(c: Row, cat = ''): string[] {
  return c.allowed[cat]?.length
    ? c.allowed[cat]
    : Array.from(new Set<string>(Object.values(c.types).flat() as string[]))
}
export function scoped(
  cat: Catalog,
  category: string,
  sub: string,
  part: string,
  role?: string,
): Row[] {
  const rank = (f: Row) =>
    Number(!!f.category) + 2 * Number(!!f.sub) + 4 * Number(f.part !== '*')
  const defs = new Map<string, Row>()
  for (const f of [...cat.config.fields].sort((a, b) => rank(a) - rank(b))) {
    if (
      (!f.category ||
        f.category === category ||
        f.category === cat.aliases?.[category]) &&
      (!f.sub || f.sub === sub) &&
      (part === f.part || (part && f.part === '*'))
    )
      defs.set(f.key, f)
  }
  return [...defs.values()].filter(
    (f) => f.active && (!role || !f.roles.length || f.roles.includes(role)),
  )
}
function resolve(field: Row, ctx: Row) {
  const f = { ...field, show: true } as Row
  for (const r of field.rules || []) {
    const ok = r.when[r.logic === 'OR' ? 'some' : 'every']((c: Row) => {
      const s = String(ctx[c.field] ?? ''),
        x = c.value
      return (
        {
          Equals: s === x,
          'Not Equals': s !== x,
          Contains: s.includes(x),
          'Is Empty': !s,
          'Is Not Empty': !!s,
          'Greater Than': !!s && Number(s) > Number(x),
          'Less Than': !!s && Number(s) < Number(x),
        } as Row
      )[c.op]
    })
    if (r.action === 'Show') f.show = ok
    if (!ok) continue
    if (r.action === 'Hide') f.show = false
    if (['Mandatory', 'Optional'].includes(r.action))
      f.required = r.action === 'Mandatory'
    if (r.action === 'Read only') f.readonly = true
    if (r.action === 'Default') f.default = r.value
    if (r.action === 'Filter')
      f.options = f.options.filter((v: string) =>
        r.value.split('|').includes(v),
      )
  }
  return f
}
export function Field({
  f,
  v,
  set,
  data,
  parts = [],
  view = false,
}: {
  f: Row
  v: string
  set: (s: string) => void
  data: Workspace
  parts?: Row[]
  view?: boolean
}) {
  const k = f.kind,
    label =
      f.label + (f.required ? ' *' : '') + (f.unit ? ' (' + f.unit + ')' : '')
  const file = ['Image Upload', 'File Attachment', 'Document Upload'].includes(
    k,
  )
  const attrs = {
    'aria-label': label,
    value: v || '',
    required: f.required,
    placeholder: f.placeholder || '',
    disabled: !!f.readonly,
    onChange: (e: any) => set(e.target.value),
  }
  const choices: Record<string, string[]> = {
    'Employee Selection': data.staff.map((u) => u.name),
    'Department Selection': data.staff.map((u) => u.department),
    'Location Selection': data.staff.map((u) => u.branch),
    'Vendor Selection': data.records
      .filter((r) => /vendor|supplier/i.test(r.kind))
      .map((r) => r.title),
    'Customer Selection': data.records
      .filter((r) => /customer|client/i.test(r.kind))
      .map((r) => r.title),
    'Asset Reference': data.records
      .filter((r) => r.asset)
      .map((r) => r.id + ' · ' + r.asset!.tag),
    'Component Reference': parts.map((p) => p.id),
    'Yes / No': ['Yes', 'No'],
  }
  const options: string[] = [
    ...new Set<string>(
      [...(choices[k] || []), ...(f.options || [])].filter(Boolean),
    ),
  ]
  let control: React.ReactNode
  if (file)
    control = (
      <>
        {v && (
          <a href={v} download={f.key || 'attachment'}>
            Download attachment
          </a>
        )}
        {!view && !f.readonly && (
          <input
            type="file"
            accept={
              k === 'Image Upload'
                ? 'image/jpeg,image/png'
                : '.pdf,.jpg,.png,.jpeg'
            }
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (file) set(await fileData(file))
            }}
          />
        )}
      </>
    )
  else if (
    view ||
    f.readonly ||
    ['Auto-generated Number', 'Calculated Field'].includes(k)
  )
    control = (
      <strong>
        {v ||
          (['Auto-generated Number', 'Calculated Field'].includes(k)
            ? 'Calculated on save'
            : '—')}
      </strong>
    )
  else if (k === 'Multi Line Text') control = <textarea {...attrs} />
  else if (k === 'Radio Button')
    control = (
      <span className="hwBar">
        {options.map((x) => (
          <span key={x}>
            <input
              type="radio"
              aria-label={x}
              checked={v === x}
              onChange={() => set(x)}
            />{' '}
            {x}
          </span>
        ))}
      </span>
    )
  else if (['Toggle Switch', 'Checkbox'].includes(k))
    control = (
      <input
        type="checkbox"
        role={k === 'Toggle Switch' ? 'switch' : undefined}
        checked={v === 'Yes'}
        onChange={(e) => set(e.target.checked ? 'Yes' : 'No')}
      />
    )
  else if (k === 'Repeating Field Group') {
    const rows: string[] = JSON.parse(v || '[]')
    control = (
      <span>
        {rows.map((x, i) => (
          <span className="hwBar" key={i}>
            <input
              value={x}
              onChange={(e) =>
                set(
                  JSON.stringify(
                    rows.map((r, j) => (i === j ? e.target.value : r)),
                  ),
                )
              }
            />
            <button
              onClick={() =>
                set(JSON.stringify(rows.filter((_, j) => j !== i)))
              }
            >
              Remove
            </button>
          </span>
        ))}
        <button onClick={() => set(JSON.stringify([...rows, '']))}>
          Add row
        </button>
      </span>
    )
  } else if (k === 'Multi-select Dropdown')
    control = (
      <select
        multiple
        value={(v || '').split('|')}
        onChange={(e) =>
          set(
            Array.from(e.target.selectedOptions)
              .map((o) => o.value)
              .join('|'),
          )
        }
      >
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    )
  else if (k === 'Dropdown' || choices[k])
    control = (
      <select {...attrs}>
        <option value="">Choose…</option>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    )
  else
    control = (
      <input
        {...attrs}
        min={f.minimum}
        max={f.maximum}
        step={k === 'Number' ? 1 : 'any'}
        type={
          (
            {
              Date: 'date',
              'Date and Time': 'datetime-local',
              Time: 'time',
              'Email Address': 'email',
              'Phone Number': 'tel',
              'Website URL': 'url',
            } as Row
          )[k] ||
          ([
            'Number',
            'Currency',
            'Decimal',
            'Percentage',
            'Capacity with Unit',
          ].includes(k)
            ? 'number'
            : 'text')
        }
      />
    )
  return (
    <label className={'hwWidth' + (f.width || 1)} title={f.description}>
      {label}
      {control}
      {f.help && <small>{f.help}</small>}
    </label>
  )
}
export function Fields({
  cat,
  base,
  hw,
  part,
  data,
  mode,
  update,
}: {
  cat: Catalog
  base: Row
  hw: Row
  part?: Row
  data: Workspace
  mode: string
  update: (v: Row) => void
}) {
  const vals = (part || hw).values || {}
  const defs = scoped(
    cat,
    base.type,
    hw.sub,
    part?.['Component Type'] || '',
    data.user.role,
  )
  const ctx: Row = {
    ...base,
    subcategory: hw.sub,
    ...part,
    ...Object.fromEntries(
      defs.filter((f) => f.key in vals).map((f) => [f.key, vals[f.key]]),
    ),
  }
  for (let i = 0; i < defs.length; i++) {
    let changed = false
    for (const f of defs) {
      const x = resolve(f, ctx)
      if (mode === 'add' && x.show && x.default && !ctx[x.key]) {
        ctx[x.key] = x.default
        changed = true
      }
    }
    if (!changed) break
  }
  const fields = defs
    .map((f) => resolve(f, ctx))
    .filter((f) => f.show && f[mode])
  return (
    <>
      {Array.from(new Set(fields.map((f) => f.group))).map((g) => (
        <section key={g}>
          <h4>{g}</h4>
          <div className="hwGrid">
            {fields
              .filter((f) => f.group === g)
              .map((f) => (
                <Field
                  key={f.key}
                  {...{ f, data }}
                  parts={hw.parts}
                  view={mode === 'details'}
                  v={vals[f.key] ?? ctx[f.key]}
                  set={(v) => update({ ...vals, [f.key]: v })}
                />
              ))}
          </div>
        </section>
      ))}
    </>
  )
}
export function useCatalog(enabled: boolean) {
  const [catalog, set] = useState<Catalog>()
  const [error, fail] = useState('')
  useEffect(() => {
    if (enabled)
      api('assets/hardware/schema')
        .then(set)
        .catch((e) => fail(e.message))
  }, [enabled])
  return [catalog, set, error] as const
}
