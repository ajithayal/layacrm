import { useState, useEffect } from 'react'
import { api, type Workspace, type Item } from './main'
import {
  Modal,
  Pick,
  Text,
  Field,
  Fields,
  fileData,
  types,
  scoped,
  type Catalog,
  type Row,
} from './HardwareFields'
import { Designer } from './HardwareDesigner'
export { useCatalog } from './HardwareFields'
const T = 'Component Type',
  S = 'Component Status',
  N = 'Serial Number',
  prev = 'Previous Component Reference'
const today = () => new Date().toISOString().slice(0, 10)
const blank = (type: string): Row => ({
  id: crypto.randomUUID(),
  version: 0,
  values: {},
  [T]: type,
  [S]: 'Installed',
  'Installation Date': today(),
})
const slot = (c: Row, t: string) =>
  c.types.Processor?.includes(t)
    ? 'Socket Number'
    : c.types.Storage?.includes(t)
      ? 'Bay Number'
      : 'Slot Number'
function copy(c: Row, p: Row, replace = false) {
  const r = blank(p[T])
  for (const k of [
    'Manufacturer',
    'Brand',
    'Model',
    'Model Number',
    'Part Number',
    'Spare Part Number',
    'Capacity',
    'Capacity Unit',
    'Speed',
    'Technology',
    'Interface Type',
    'Form Factor',
    'Physical Cores',
    'Logical Processors',
    'DDR Type',
    'Power Rating',
    'RPM',
    'Component Name',
  ])
    if (p[k]) r[k] = p[k]
  if (replace)
    Object.assign(r, {
      [prev]: p.id,
      'Replacement Date': today(),
      [slot(c, p[T])]: p[slot(c, p[T])] || '',
    })
  return r
}
export function changePreview(c: Catalog, a: string, b: string, h: Row) {
  if (!c) return 'Change category from ' + a + ' to ' + b + '?'
  const defs = scoped(c, b, h.sub, '')
  const keys = Object.keys(h.values)
  return [
    'Change ' + a + ' to ' + b + '?',
    'Shared fields: ' +
      (defs
        .filter((f) => keys.includes(f.key))
        .map((f) => f.label)
        .join(', ') || 'None'),
    'Retained in history: ' +
      (keys.filter((k) => !defs.some((f) => f.key === k)).join(', ') || 'None'),
    'Required: ' +
      (defs
        .filter((f) => f.required)
        .map((f) => f.label)
        .join(', ') || 'None'),
  ].join('\n')
}
function scanPhoto(file: File, set: (v: string) => void) {
  createImageBitmap(file)
    .then(async (image) => {
      try {
        const Detector = (window as any).BarcodeDetector
        if (Detector) {
          const hits = await new Detector().detect(image)
          if (hits.length) {
            set(hits[0].rawValue)
            return
          }
        }
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const { default: qr } = await import('jsqr')
        const result = qr(
          ctx.getImageData(0, 0, image.width, image.height).data,
          image.width,
          image.height,
        )
        if (!result)
          throw Error(
            'No readable QR code. Try a clearer image or a handheld scanner.',
          )
        set(result.data)
      } finally {
        image.close()
      }
    })
    .catch((e) => alert(e.message))
}
type Props = {
  data: Workspace
  catalog?: Catalog
  setCatalog: (v: Catalog) => void
  hardware: Row
  setHardware: (x: Row) => void
  editing: boolean
  state: Row
  item?: Item
}
export function HardwarePanel({
  data,
  catalog: cat,
  setCatalog,
  hardware: h,
  setHardware: set,
  editing,
  state,
  item,
}: Props) {
  const [p, edit] = useState<Row>(),
    [many, batch] = useState(false),
    [count, amount] = useState('2'),
    [start, first] = useState('1'),
    [prefix, position] = useState(''),
    [totals, sum] = useState<Row>({}),
    [notice, say] = useState(''),
    [dialog, show] = useState(''),
    [query, search] = useState(''),
    [events, history] = useState<Row[]>([])
  const parts: Row[] = h.parts
  useEffect(() => {
    sum({})
    let current = true
    const timer = setTimeout(() => {
      if (!parts.length) {
        sum({})
        return
      }
      api('assets/hardware/summary', {
        parts: parts.map((x) =>
          Object.fromEntries(
            [
              T,
              S,
              'Capacity',
              'Capacity Unit',
              'Physical Cores',
              'Logical Processors',
              'Warranty End Date',
              'Warranty Status',
            ].map((k) => [k, x[k]]),
          ),
        ),
      })
        .then((r) => {
          if (current) sum(r)
        })
        .catch((e) => {
          if (current) say(e.message)
        })
    }, 150)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [parts])
  if (!cat) return <p>Loading configuration…</p>
  const cfg = cat.config,
    allowed = types(cfg, state.type)
  const patch = (v: Row) => set({ ...h, ...v })
  const change = (key: string, v: string) => edit({ ...p, [key]: v })
  const archived = (x: Row) => cat.statuses.slice(7).includes(x[S])
  const view =
    !editing || (!!p?.version && archived(parts.find((x) => x.id === p?.id)!))
  const create = (t = allowed[0], multi = false, scan = false) => {
    batch(multi)
    amount('2')
    first('1')
    position('')
    edit({ ...blank(t), ...(scan ? { Barcode: '' } : {}) })
  }
  const close = () => {
    edit(undefined)
    batch(false)
  }
  function save(x: Row) {
    const n = many ? Number(count) : 1
    if (
      !Number.isInteger(n) ||
      n < 1 ||
      n > 500 ||
      (many && !/^\d+$/.test(start))
    )
      return alert('Enter a quantity of 1–500 and a numeric start.')
    if (
      many &&
      n > 1 &&
      scoped(cat!, state.type, h.sub, x[T]).some(
        (f) => f.unique && x.values?.[f.key],
      )
    )
      return alert('Enter unique fields individually after adding components.')
    const list = parts.slice()
    const index = parts.findIndex((r) => r.id === x.id)
    if (index >= 0) list[index] = x
    else {
      if (x[prev]) {
        if (
          !x['Replacement Date'] ||
          !x['Replacement Reason']?.trim() ||
          !x[N]?.trim()
        )
          return alert(
            'Enter the new serial number, replacement date and reason.',
          )
        const i = list.findIndex((y) => y.id === x[prev])
        list[i] = {
          ...list[i],
          [S]: 'Replaced',
          'Removal Date': x['Replacement Date'],
        }
      }
      for (let i = 0; i < n; i++) {
        if (!many) {
          list.push(x)
          continue
        }
        const seq = String(i + Number(start)).padStart(start.length, '0')
        const r = {
          ...x,
          id: crypto.randomUUID(),
          [slot(cfg, x[T])]: prefix + seq,
          [N]: x[N] ? x[N] + seq : '',
        }
        list.push(r)
      }
    }
    patch({ parts: list })
    close()
    say('Changes staged. Save the asset to record them.')
  }
  const run = async (fn: () => Promise<void>) => {
    try {
      say('')
      await fn()
    } catch (e) {
      say((e as Error).message)
    }
  }
  const historyFor = (x: Row) =>
    run(async () => {
      const { rows } = await api('assets/hardware/reports?index=18')
      history(rows.filter((r: Row) => r['Component ID'] === x.id))
      show('History')
    })
  const visible = parts.filter(
    (x) =>
      !query ||
      Object.values(x).some(
        (v) =>
          typeof v === 'string' &&
          !v.startsWith('data:') &&
          v.toLowerCase().includes(query.toLowerCase()),
      ),
  )
  return (
    <div className="hw">
      {editing ? (
        <div className="hwBar">
          <Pick
            name="Subcategory"
            empty="Not specified"
            options={cfg.categories[state.type] || []}
            value={h.sub}
            set={(sub) => patch({ sub })}
          />
          {['+ Add New Field', '+ Add Field Group', 'Manage Fields'].map(
            (x) => (
              <button key={x} onClick={() => show(x)}>
                {x}
              </button>
            ),
          )}
        </div>
      ) : (
        h.sub && <p>Subcategory · {h.sub}</p>
      )}
      <Fields
        cat={cat}
        data={data}
        base={state}
        hw={h}
        mode={editing ? (item ? 'edit' : 'add') : 'details'}
        update={(values) => patch({ values })}
      />
      {!editing && <RetiredFields rows={h.retired} />}
      <h4>Components · {parts.length}</h4>
      {editing && (
        <div className="hwBar">
          <button className="hwPrimary" onClick={() => create()}>
            + Add Component
          </button>
          <button onClick={() => create(allowed[0], true)}>
            + Add Multiple Components
          </button>
          {['CPU', 'RAM', 'SAS HDD']
            .filter((t) => allowed.includes(t))
            .map((t) => (
              <button key={t} onClick={() => create(t)}>
                + Add {t === 'SAS HDD' ? 'Disk' : t}
              </button>
            ))}
          <label className="hwFile">
            Import Components from Excel
            <input
              type="file"
              accept=".xlsx"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f)
                  run(async () => {
                    const r = await api('assets/hardware/import', {
                      file: (await fileData(f)).split(',')[1],
                      inline: true,
                    })
                    patch({ parts: [...parts, ...r.items] })
                    say('Review the new components and save the asset.')
                  })
              }}
            />
          </label>
          <button onClick={() => create(allowed[0], false, true)}>
            Scan Barcode / QR Code
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {!!parts.length && (
        <>
          <div className="hwSummary">
            {Object.entries(totals).map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <p>
            Raw storage includes NVMe once. RAID usable capacity and manual
            specifications stay separate.
          </p>
          <Text name="Find a component" value={query} set={search} />
          <div className="hwScroll">
            <table>
              <thead>
                <tr>
                  {[
                    'Component',
                    'Serial / Part',
                    'Position',
                    'Capacity',
                    'Status',
                    'Actions',
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((x) => (
                  <tr key={x.id}>
                    <td>
                      {x[T]}
                      <small>{x.Model}</small>
                    </td>
                    <td>
                      {x[N] || '—'}
                      <small>{x['Part Number']}</small>
                    </td>
                    <td>{x[slot(cfg, x[T])]}</td>
                    <td>
                      {x.Capacity} {x['Capacity Unit']}
                    </td>
                    <td>{x[S]}</td>
                    <td>
                      <div className="hwBar">
                        <button onClick={() => edit(x)}>
                          {editing && !archived(x) ? 'Edit' : 'View'}
                        </button>
                        {editing && !archived(x) && (
                          <>
                            <button onClick={() => edit(copy(cfg, x))}>
                              Duplicate Component
                            </button>
                            {!!x.version && (
                              <button onClick={() => edit(copy(cfg, x, true))}>
                                Replace Component
                              </button>
                            )}
                            {!(!x.version && x[prev]) && (
                              <button
                                onClick={() => {
                                  if (
                                    confirm(
                                      'Remove this component? Saved components stay in history.',
                                    )
                                  )
                                    patch({
                                      parts: x.version
                                        ? parts.map((a) =>
                                            a === x
                                              ? {
                                                  ...a,
                                                  [S]: 'Removed',
                                                  'Removal Date': today(),
                                                }
                                              : a,
                                          )
                                        : parts.filter((a) => a !== x),
                                    })
                                }}
                              >
                                Remove
                              </button>
                            )}
                          </>
                        )}
                        {!!x.version && (
                          <button onClick={() => historyFor(x)}>
                            View History
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {dialog === 'History' ? (
        <Modal title="Component history" close={() => show('')}>
          {events.map((e, i) => (
            <article key={i}>
              <h4>
                {e.When} · {e.Actor} · {e.To}
              </h4>
              {Object.entries(
                JSON.parse(e.Changes) as Record<string, string[]>,
              ).map(([k, v]) => (
                <p key={k}>
                  {k} · {v.join(' → ')}
                </p>
              ))}
            </article>
          ))}
        </Modal>
      ) : (
        dialog && (
          <Modal title="Asset Configuration" close={() => show('')}>
            <Designer
              {...{ data, cat, setCatalog }}
              initial={state.type}
              action={dialog}
            />
          </Modal>
        )
      )}
      {p && (
        <Modal
          title={
            view
              ? 'Component details'
              : many
                ? 'Add multiple components'
                : p.version
                  ? 'Edit component'
                  : p[prev]
                    ? 'Replace component'
                    : 'Add component'
          }
          close={close}
        >
          <p>
            {state.tag} · {p.id}
          </p>
          <div className="hwGrid">
            <Pick
              name="Component Type"
              value={p[T]}
              locked={view || !!p.version || !!p[prev]}
              options={allowed}
              set={(x) => change(T, x)}
            />
            <Pick
              name="Component Status"
              value={p[S]}
              options={cat.statuses.filter((x) => x !== 'Replaced')}
              locked={view || (!!p[prev] && !p.version)}
              set={(x) => change(S, x)}
            />
            {!view && !many && (
              <label>
                Scan into barcode
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) scanPhoto(f, (x) => change('Barcode', x))
                  }}
                />
              </label>
            )}
            {many && (
              <>
                <Text
                  name="Quantity"
                  type="number"
                  value={count}
                  set={amount}
                />
                <Text name="Start number" value={start} set={first} />
                <Text name="Position prefix" value={prefix} set={position} />
              </>
            )}
          </div>
          {many && (
            <p>
              Serial and {slot(cfg, p[T]).toLowerCase()} prefixes use the same
              sequence. Leave the serial prefix blank to enter numbers
              individually.
            </p>
          )}
          {Object.entries(cat.fields).map(([g, keys]) => (
            <section key={g}>
              <h4>{g}</h4>
              <div className="hwGrid">
                {keys
                  .filter(
                    (k) =>
                      ![T, S, 'Component Category'].includes(k) &&
                      (!many ||
                        ![
                          'Barcode',
                          'QR Code Reference',
                          'OEM Serial Number',
                          'MAC Address',
                          'WWN / WWPN',
                          'Slot Number',
                          'Bay Number',
                          'Socket Number',
                          'Port Number',
                          'Component Image',
                          'Supporting Documents',
                        ].includes(k)) &&
                      (!view || p[k]),
                  )
                  .map((k) => {
                    const kind = k.endsWith(' Date')
                      ? 'Date'
                      : k === 'Component Image'
                        ? 'Image Upload'
                        : k === 'Supporting Documents'
                          ? 'Document Upload'
                          : k === 'Capacity Unit'
                            ? 'Dropdown'
                            : [
                                  'Warranty Replacement',
                                  'Returned to OEM',
                                ].includes(k)
                              ? 'Yes / No'
                              : [
                                    'Remarks',
                                    'Technical Specifications',
                                  ].includes(k)
                                ? 'Multi Line Text'
                                : 'Single Line Text'
                    return (
                      <Field
                        key={k}
                        data={data}
                        f={{
                          key: k,
                          label: k === N && many ? 'Serial prefix' : k,
                          kind,
                          readonly: k === prev,
                          options: k === 'Capacity Unit' ? cfg.units : [],
                        }}
                        v={p[k]}
                        view={view}
                        set={(v) => change(k, v)}
                      />
                    )
                  })}
              </div>
            </section>
          ))}
          <Fields
            cat={cat}
            data={data}
            base={state}
            hw={h}
            part={p}
            mode={view ? 'details' : p.version ? 'edit' : 'add'}
            update={(values) => edit({ ...p, values })}
          />
          {view && <RetiredFields rows={p.retired} />}
          <footer>
            <button onClick={close}>{view ? 'Close details' : 'Cancel'}</button>
            {!view && (
              <button className="hwPrimary" onClick={() => save(p)}>
                Apply components
              </button>
            )}
          </footer>
        </Modal>
      )}
    </div>
  )
}

function RetiredFields({ rows }: { rows?: Row[] }) {
  if (!rows?.length) return null
  return (
    <section>
      <h4>Retired fields</h4>
      {rows.map((field, i) => (
        <p key={i}>
          <b>{field.label}</b> ·{' '}
          {field.attachment ? (
            field.value.startsWith('data:') ? (
              <a href={field.value} download={field.label}>
                Download archived attachment
              </a>
            ) : (
              'Attachment unavailable'
            )
          ) : (
            field.value
          )}
        </p>
      ))}
    </section>
  )
}
