import { useRef, useState, useEffect } from 'react'
import {
  Check,
  Printer,
  ScanLine,
  Settings2,
  ArrowLeft,
  Download,
  Layers3,
} from 'lucide-react'
import { api, type Workspace } from './main'
import {
  config,
  designs,
  deviceLabel,
  forRow,
  output,
  preset,
  printLabels,
  readable,
  scan,
  sheets,
  svg,
  uri,
  type Sticker,
  type Label,
  type Config,
  type Settings,
  type AssetRow,
  type Sheet,
  type Job,
} from './labels'
export type Profile = {
  key: string
  facts: Record<string, string>
  files: { kind: string; name: string; data: string }[]
  label: Label
  printer: string
  auto: boolean
  copies: number
  operation: string
}
type Patch = (p: Partial<Profile>) => void
export function Preview({ s }: { s: Sticker }) {
  return (
    <img
      alt={'QR sticker ' + s.tag}
      className="stickerImg"
      style={{ aspectRatio: s.label.width + '/' + s.label.height }}
      src={uri(svg(s))}
    />
  )
}
export function PrinterSelect({
  c,
  value,
  onChange,
}: {
  c: Config
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label>
      Printer
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="Browser">Browser · choose in print dialog</option>
        {c.printers.map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    </label>
  )
}
export function Designer({
  s,
  c,
  p,
  patch,
  saveSettings,
  editable,
  exportable,
}: {
  s: Sticker
  c: Config
  p: Profile
  patch: Patch
  saveSettings: (v: Settings) => Promise<void>
  editable: boolean
  exportable: boolean
}) {
  const l = s.label,
    box = useRef<HTMLDivElement>(null),
    drag = useRef('')
  const [zoom, setZoom] = useState(1),
    [snap, setSnap] = useState(false)
  const [part, target] = useState('qr'),
    [name, title] = useState(''),
    [message, say] = useState(''),
    [valid, setValid] = useState('Checking QR…')
  const options = c.settings
  const [past, remember] = useState<Label[]>([])
  const lw = l.logoWidth || Math.min(8, l.width * 0.18),
    lh = l.logoHeight || Math.min(5, l.height * 0.2)
  const locked = (key: string) => !!l.locked?.includes(key)
  const update = (v: Partial<Label>) => {
    if (!drag.current) remember((p) => [...p.slice(-24), l])
    const next = { ...l, ...v }
    if (next.positions.logo) {
      const [x, y] = next.positions.logo
      next.positions = {
        ...next.positions,
        logo: [
          Math.max(0, Math.min(x, next.width - (next.logoWidth || lw))),
          Math.max(0, Math.min(y, next.height - (next.logoHeight || lh))),
        ],
      }
    }
    patch({ label: next })
  }
  const move = (key: string, x: number, y: number) => {
    if (locked(key)) return
    const clamp = (val: number, max: number) =>
      Math.max(
        0,
        Math.min(max, snap ? Math.round(val) : Math.round(val * 10) / 10),
      )
    update({
      positions: {
        ...l.positions,
        [key]: [
          clamp(x, l.width - (key === 'qr' ? l.qr : 1)),
          clamp(y, l.height - (key === 'qr' ? l.qr : l.size)),
        ],
      },
    })
  }
  const dim = (w: number, h: number) => {
    const pos: Label['positions'] = {}
    const q = Math.max(10, Math.min(l.qr, w - 1, h - 1))
    for (const [k, [x, y]] of Object.entries(l.positions))
      pos[k] = [
        Math.max(0, Math.min((x * w) / l.width, w - (k === 'qr' ? q : 1))),
        Math.max(
          0,
          Math.min((y * h) / l.height, h - (k === 'qr' ? q : l.size)),
        ),
      ]
    update({ width: w, height: h, qr: q, positions: pos })
  }
  useEffect(() => {
    let active = true
    setValid('Checking QR…')
    const timer = setTimeout(
      () =>
        scan(s)
          .then(() => {
            if (active) setValid('QR verified')
          })
          .catch((e) => {
            if (active) setValid(e.message)
          }),
      250,
    )
    return () => {
      clearTimeout(timer)
      active = false
    }
  }, [s.information, s.url, s.tag, s.serial, s.org, s.category, s.support, l])
  async function run(fn: () => Promise<void>) {
    say('')
    try {
      await fn()
    } catch (e) {
      say((e as Error).message)
    }
  }
  const names = [...designs, ...Object.keys(options.templates)]
  const pos = l.positions[part] || [0, 0]
  return (
    <div className="labelDesigner">
      <div className="stickerStage">
        <div>
          <div className="uiActions proofTools">
            <label>
              Preview size
              <select
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => (
                  <option key={v} value={v}>
                    {v * 100}%
                  </option>
                ))}
              </select>
            </label>
            {zoom !== 1 && (
              <button type="button" onClick={() => setZoom(1)}>
                Fit preview
              </button>
            )}
            {editable && (
              <label>
                <input
                  type="checkbox"
                  checked={snap}
                  onChange={(e) => setSnap(e.target.checked)}
                />{' '}
                Snap to 1 mm
              </label>
            )}
          </div>
          <div
            className="proof"
            data-zoomed={zoom > 1}
            tabIndex={zoom > 1 ? 0 : undefined}
            aria-label="Label preview"
          >
            <div
              ref={box}
              className="dragBox"
              style={{
                aspectRatio: l.width + '/' + l.height,
                width: zoom * 100 + '%',
                maxWidth: zoom * Math.min(460, (280 * l.width) / l.height),
              }}
              onPointerMove={(e) => {
                const k = drag.current
                if (!k || !box.current) return
                const b = box.current.getBoundingClientRect()
                move(
                  k,
                  ((e.clientX - b.left) / b.width) * l.width,
                  ((e.clientY - b.top) / b.height) * l.height,
                )
              }}
              onPointerUp={() => (drag.current = '')}
              onPointerCancel={() => (drag.current = '')}
            >
              <Preview s={s} />
              {editable &&
                ['qr', ...l.visible].map((k) => {
                  const xy = l.positions[k] || [0, 0]
                  return (
                    <button
                      type="button"
                      aria-label={'Move ' + k}
                      title={'Drag or use arrow keys to move ' + k}
                      onKeyDown={(e) => {
                        const step = snap || e.shiftKey ? 1 : 0.1
                        const delta = (
                          {
                            ArrowLeft: [-step, 0],
                            ArrowRight: [step, 0],
                            ArrowUp: [0, -step],
                            ArrowDown: [0, step],
                          } as Record<string, number[]>
                        )[e.key]
                        if (delta) {
                          e.preventDefault()
                          target(k)
                          move(k, xy[0] + delta[0], xy[1] + delta[1])
                        }
                      }}
                      key={k}
                      className="dragHandle"
                      style={{
                        left: (xy[0] * 100) / l.width + '%',
                        top: (xy[1] * 100) / l.height + '%',
                        width:
                          ((k === 'qr'
                            ? l.qr
                            : Math.min(l.width - xy[0], l.width * 0.37)) *
                            100) /
                            l.width +
                          '%',
                        height:
                          ((k === 'qr' ? l.qr : l.size * 1.25) * 100) /
                            l.height +
                          '%',
                      }}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId)
                        if (locked(k)) return
                        remember((p) => [...p.slice(-24), l])
                        drag.current = k
                        target(k)
                      }}
                    />
                  )
                })}
            </div>
          </div>
          <div className="proofCaption">
            <span>
              {l.width} × {l.height} mm · {l.design}
            </span>
            <span className={valid === 'QR verified' ? 'okScan' : 'badScan'}>
              <ScanLine size={14} /> {valid}
            </span>
          </div>
          {s.information ? (
            <details><summary>QR information</summary>
              <div style={{whiteSpace:'pre-wrap', overflowWrap:'anywhere'}}>{s.information}</div>
            </details>
          ) : s.id > 0 && s.key && (
            <a href={s.url} target="_blank" rel="noreferrer">
              Open asset link ↗
            </a>
          )}
          {exportable && s.key && (
            <div className="apButtons">
              {['PDF', 'PNG', 'SVG'].map((fmt) => (
                <button
                  type="button"
                  key={fmt}
                  onClick={() =>
                    run(async () => {
                      await scan(s)
                      await output(sheets([s], 'Label', 1, 0, 0), fmt, s.tag)
                    })
                  }
                >
                  <Download size={13} /> {fmt}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="labelControls">
          <PrinterSelect
            c={c}
            value={p.printer}
            onChange={(printer) => patch({ printer })}
          />
          <label>
            Copies
            <input
              type="number"
              min={1}
              max={50}
              value={p.copies || ''}
              onChange={(e) => patch({ copies: Number(e.target.value) })}
            />
          </label>
          <label className="apToggle">
            <input
              type="checkbox"
              checked={p.auto}
              disabled={!editable || !exportable}
              onChange={(e) => patch({ auto: e.target.checked })}
            />
            Auto print {p.auto ? 'on' : 'off'}
          </label>
          {editable && (
            <>
              {(['width', 'height', 'qr', 'size'] as const).map((k) => (
                <label key={k}>
                  {
                    {
                      width: 'Width',
                      height: 'Height',
                      qr: 'QR size',
                      size: 'Font size',
                    }[k]
                  }{' '}
                  (mm)
                  <input
                    type="number"
                    step=".1"
                    min={k === 'size' ? 1 : k === 'qr' ? 10 : 12}
                    max={k === 'size' ? 12 : k === 'height' ? 280 : 200}
                    value={l[k] || ''}
                    onChange={(e) => {
                      const n = Number(e.target.value)
                      if (k === 'width' || k === 'height')
                        dim(
                          k === 'width' ? n : l.width,
                          k === 'height' ? n : l.height,
                        )
                      else update({ [k]: n })
                    }}
                  />
                </label>
              ))}
              <label>
                Orientation
                <select
                  value={l.width >= l.height ? 'Horizontal' : 'Vertical'}
                  onChange={() => dim(l.height, l.width)}
                >
                  <option>Horizontal</option>
                  <option>Vertical</option>
                </select>
              </label>
              <label>
                Font
                <select
                  value={l.font}
                  onChange={(e) => update({ font: e.target.value })}
                >
                  {['Arial', 'Georgia', 'monospace'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Border
                <select
                  value={l.border}
                  onChange={(e) => update({ border: e.target.value })}
                >
                  {['none', 'solid', 'dashed', 'double'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Background
                <input
                  type="color"
                  value={l.bg}
                  onChange={(e) => update({ bg: e.target.value })}
                />
              </label>
              <label>
                Text color
                <input
                  type="color"
                  value={l.ink}
                  onChange={(e) => update({ ink: e.target.value })}
                />
              </label>
            </>
          )}
        </div>
      </div>
      {editable && (
        <>
          <div className="labelParts">
            {Object.entries({
              tag: 'Asset ID',
              org: 'Organization',
              serial: 'Serial number',
              category: 'Category',
              barcode: 'Barcode',
              support: 'Support contact',
              logo: 'Logo',
            }).map(([k, v]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={l.visible.includes(k)}
                  onChange={(e) => {
                    target(e.target.checked ? k : 'qr')
                    update({
                      visible: e.target.checked
                        ? [...l.visible, k]
                        : l.visible.filter((x) => x !== k),
                    })
                  }}
                />
                {v}
              </label>
            ))}
          </div>
          <div className="labelCoords">
            <label>
              Position element
              <select value={part} onChange={(e) => target(e.target.value)}>
                {['qr', ...l.visible].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            {['X', 'Y'].map((k, i) => (
              <label key={k}>
                {k} (mm)
                <input
                  type="number"
                  min="0"
                  step=".1"
                  disabled={locked(part)}
                  value={Number(pos[i].toFixed(2))}
                  onChange={(e) =>
                    move(
                      part,
                      i ? pos[0] : Number(e.target.value),
                      i ? Number(e.target.value) : pos[1],
                    )
                  }
                />
              </label>
            ))}
            <label>
              Organization logo
              <input
                type="file"
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file)
                    run(async () => {
                      if (
                        file.size > 130000 ||
                        !['image/png', 'image/jpeg'].includes(file.type)
                      )
                        throw Error('Select a PNG or JPEG logo up to 130 KB.')
                      const reader = new FileReader()
                      reader.onload = () =>
                        update({
                          logo: String(reader.result),
                          visible: [...new Set([...l.visible, 'logo'])],
                        })
                      reader.readAsDataURL(file)
                    })
                }}
              />
            </label>
          </div>
          <div className="labelCoords">
            <button
              type="button"
              disabled={!past.length}
              onClick={() => {
                patch({ label: past[past.length - 1] })
                remember((p) => p.slice(0, -1))
              }}
            >
              Undo layout
            </button>
            <label>
              <input
                type="checkbox"
                checked={locked(part)}
                onChange={(e) =>
                  update({
                    locked: e.target.checked
                      ? [...(l.locked || []), part]
                      : l.locked?.filter((k) => k !== part),
                  })
                }
              />{' '}
              Lock {part}
            </label>
            {l.visible.includes('logo') && (
              <>
                <label>
                  Logo width (mm)
                  <input
                    type="number"
                    min="1"
                    step=".1"
                    max={l.width}
                    value={lw}
                    disabled={locked('logo')}
                    onChange={(e) =>
                      update({
                        logoWidth: Math.min(
                          l.width,
                          Math.max(1, +e.target.value),
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Logo height (mm)
                  <input
                    type="number"
                    min="1"
                    step=".1"
                    max={l.height}
                    value={lh}
                    disabled={locked('logo')}
                    onChange={(e) =>
                      update({
                        logoHeight: Math.min(
                          l.height,
                          Math.max(1, +e.target.value),
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Logo fit
                  <select
                    value={l.logoFit || 'meet'}
                    disabled={locked('logo')}
                    onChange={(e) =>
                      update({
                        logoFit: e.target.value === 'slice' ? 'slice' : 'meet',
                      })
                    }
                  >
                    <option value="meet">Fit within box</option>
                    <option value="slice">Fill and crop</option>
                  </select>
                </label>
              </>
            )}
          </div>
          <p>
            Drag elements in the preview or set their coordinates in
            millimeters. Keep text outside the white QR area.
          </p>
          <h4>Sticker design library</h4>
          <div className="labelLibrary">
            {names.map((n) => {
              const design = preset(s.category, options, n)
              return (
                <button
                  type="button"
                  className={l.design === n ? 'selected' : ''}
                  key={n}
                  onClick={() => {
                    patch({ label: design })
                    target('qr')
                  }}
                >
                  <Preview s={{ ...s, label: design }} />
                  <strong>{n}</strong>
                  <small>
                    {design.width} × {design.height} mm
                  </small>
                </button>
              )
            })}
          </div>
          {c.admin && (
            <div className="apButtons">
              <input
                aria-label="Template name"
                maxLength={60}
                placeholder="Custom template name"
                value={name}
                onChange={(e) => title(e.target.value)}
              />
              {[false, true].map((def) => (
                <button
                  type="button"
                  key={String(def)}
                  onClick={() =>
                    run(async () => {
                      await scan(s)
                      const key =
                        name.trim() || (def ? s.category + ' default' : '')
                      if (
                        !key ||
                        designs.includes(key) ||
                        Object.hasOwn(Object.prototype, key)
                      )
                        throw Error('Enter a unique template name.')
                      const v = { ...l, design: key }
                      await saveSettings({
                        ...options,
                        templates: { ...options.templates, [key]: v },
                        defaults: def
                          ? { ...options.defaults, [s.category]: key }
                          : options.defaults,
                      })
                      patch({ label: v })
                      say('Template saved.')
                    })
                  }
                >
                  {def ? 'Set category default' : 'Save template'}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  )
}

function accessoryLabels(row?: AssetRow) {
  const serials = new Set<string>()
  return [...(row?.sheet?.parts || []), ...(row?.labelParts || [])].filter(
    (part) => {
      const key = part.serial.trim().toLowerCase()
      if (!key) return true
      if (serials.has(key)) return false
      serials.add(key)
      return true
    },
  )
}

export function Center({
  mode,
  selectedIds,
  data,
  c,
  setC,
  close,
  refresh,
}: {
  mode?: string
  selectedIds?: number[]
  data: Workspace
  c: Config
  setC: (v: Config) => void
  close: () => void
  refresh: () => Promise<void>
}) {
  const rows = data.records.filter(
    (r) =>
      r.kind === 'IT assets' &&
      (!r.asset || r.asset.mode === 'Device') &&
      r.actions.includes('View'),
  )
  const [designId, selectDesign] = useState(0)
  const [draft, customize] = useState<Partial<Profile>>({})
  const [opt, setOpt] = useState(c.settings),
    [sel, pick] = useState<number[]>(
      selectedIds ||
        rows
          .filter((r) => r.assetKey)
          .slice(0, 50)
          .map((r) => r.id),
    ),
    [copies, count] = useState(1)
  const [filter, update] = useState<Record<string, string>>({}),
    [labels, setLabels] = useState<Sticker[]>([]),
    [busy, lock] = useState(false),
    [msg, say] = useState(''),
    [preview, confirm] = useState<any[]>([])
  const [loading, load] = useState(true)
  const filtered = rows.filter((r) =>
    Object.entries(filter).every(
      ([k, v]) =>
        !v ||
        (k === 'recent'
          ? v === 'Added'
            ? Date.now() - Date.parse(r.created) < 604800000
            : v === 'Imported'
              ? r.imported
              : !r.assetKey
          : r.asset?.[k] === v),
    ),
  )
  const selected = filtered.filter((r) => sel.includes(r.id))
  const ids = selected.map((r) => r.id).join(',')
  useEffect(() => {
    let active = true
    load(true)
    setLabels([])
    async function read() {
      const result: Sticker[] = []
      const queue = selected.filter((r) => r.assetKey)
      for (let i = 0; i < queue.length && active; i += 5) {
        const batch = await Promise.all(
          queue
            .slice(i, i + 5)
            .map(async (r) =>
              forRow(r, data, c, (await api('assets/' + r.id)).profile),
            ),
        )
        result.push(...batch)
      }
      if (active) {
        setLabels(result)
        load(false)
      }
    }
    read().catch((e) => {
      if (active) {
        say(e.message)
        load(false)
      }
    })
    return () => {
      active = false
    }
  }, [ids, rows.map((r) => r.assetKey).join(','), c.settings.version])
  async function run(task: () => Promise<void>) {
    if (busy) return
    lock(true)
    say('')
    try {
      await task()
    } catch (e) {
      say((e as Error).message)
    } finally {
      lock(false)
      config()
        .then(setC)
        .catch(() => {})
    }
  }
  const jobs = c.jobs
  const printed = jobs
    .filter((j) => j.status === 'Printed')
    .reduce((n, j) => n + j.ids.length * j.copies, 0)
  const missing = selected.filter(
    (r) => !r.assetKey && r.actions.includes('Edit'),
  )
  const [bundle, setBundle] = useState(false)
  const batch = labels.flatMap((sticker) => {
    if (!bundle) return [sticker]
    const parts = accessoryLabels(selected.find((r) => r.id === sticker.id))
    return [
      sticker,
      ...parts.map((part, index) => ({
        ...sticker,
        tag: sticker.tag + '/' + part.kind[0] + (index + 1),
        category: [part.connection, part.kind, part.serial]
          .filter(Boolean)
          .join(' '),
        serial: part.serial,
        label: deviceLabel(
          'Laptop',
          { ...c.settings, templates: {}, defaults: {} },
          true,
        ),
      })),
    ]
  })
  const canPrint =
    !!labels.length &&
    !loading &&
    selected.every((r) => r.actions.includes('Export')) &&
    labels.length === selected.length
  let pages: Sheet[] = [],
    paperError = ''
  try {
    pages = sheets(batch, opt.paper, copies, opt.margin, opt.gap)
    if (batch.length > 250)
      paperError = 'Choose at most 250 labels per batch, including accessories.'
  } catch (e) {
    paperError = (e as Error).message
  }
  const change = (v: Partial<Settings>) => setOpt({ ...opt, ...v })
  const sample = labels.find((l) => l.id === designId) || labels[0]
  return (
    <div className="ap centerPage">
      <button className="apBack" onClick={close}>
        <ArrowLeft size={16} /> IT assets
      </button>
      {!mode && <h1>Sticker center</h1>}
      <div className="labelCounts">
        {Object.entries({
          'Registered devices': rows.length,
          'QR links': rows.filter((r) => r.assetKey).length,
          'Confirmed prints': printed,
          Pending: jobs.filter((j) =>
            ['Pending', 'Dispatching', 'Dialog opened'].includes(j.status),
          ).length,
          Failed: jobs.filter((j) =>
            ['Failed', 'Check printer'].includes(j.status),
          ).length,
          Designs: designs.length + Object.keys(c.settings.templates).length,
          'Direct printers': c.printers.length,
        }).map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      {mode === 'design' && c.admin && (
        <section className="apCard">
          <h2>Label Designer</h2>
          {sample ? (
            <>
              <label>
                Preview device
                <select
                  value={sample.id}
                  onChange={(e) => {
                    selectDesign(+e.target.value)
                    customize({})
                  }}
                >
                  {labels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.tag}
                    </option>
                  ))}
                </select>
              </label>
              <Designer
                key={sample.id}
                s={{ ...sample, label: draft.label || sample.label }}
                c={c}
                p={{
                  key: sample.key,
                  files: [],
                  facts: {},
                  operation: '',
                  printer: opt.printer,
                  auto: opt.auto,
                  copies,
                  label: sample.label,
                  ...draft,
                }}
                patch={(v) => customize((old) => ({ ...old, ...v }))}
                editable
                exportable={
                  !!rows
                    .find((r) => r.id === sample.id)
                    ?.actions.includes('Export')
                }
                saveSettings={async (v) => {
                  const settings = await api('assets/config', v, 'PUT')
                  setOpt(settings)
                  setC({ ...c, settings })
                  say('Template saved.')
                }}
              />
            </>
          ) : (
            <p>
              {loading
                ? 'Loading devices�'
                : 'Select a device with a registered QR link in Generate & bulk print.'}
            </p>
          )}
        </section>
      )}
      <section className="apCard" hidden={mode === 'history'}>
        <h2>
          <Settings2 /> Asset settings
        </h2>
        <div className="apGrid">
          <PrinterSelect
            c={c}
            value={opt.printer}
            onChange={(printer) => change({ printer })}
          />
          <label>
            Paper
            <select
              value={opt.paper}
              onChange={(e) =>
                change({ paper: e.target.value as Settings['paper'] })
              }
            >
              <option value="Label">Roll or individual label</option>
              <option>A4</option>
            </select>
          </label>
          <label>
            Copies per device
            <input
              type="number"
              min={1}
              max={50}
              value={copies}
              onChange={(e) => count(+e.target.value)}
            />
          </label>
          {(['gap', 'margin'] as const).map((k) => (
            <label key={k}>
              A4 {k} (mm)
              <input
                type="number"
                max={k === 'gap' ? 20 : 30}
                min={0}
                step=".5"
                value={opt[k]}
                onChange={(e) => change({ [k]: +e.target.value })}
              />
            </label>
          ))}
          <label className="apToggle">
            <input
              type="checkbox"
              disabled={!c.admin}
              checked={opt.auto}
              onChange={(e) => change({ auto: e.target.checked })}
            />
            Auto print on registration
          </label>
        </div>
        <p>
          {opt.printer === 'Browser' || opt.paper === 'A4'
            ? 'Choose the printer in the browser dialog. Use 100% scale and no extra margins.'
            : 'Direct printing uses the local Windows queue.'}{' '}
          Use A4 for mixed dimensions.
        </p>
        <div className="apButtons">
          {c.admin && (
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const settings = await api('assets/config', opt, 'PUT')
                  setOpt(settings)
                  setC({ ...c, settings })
                  say('Printer settings saved.')
                })
              }
            >
              Save settings
            </button>
          )}
          <button
            disabled={!canPrint || busy}
            onClick={() =>
              run(async () =>
                say(await printLabels(labels.slice(0, 1), opt, 1, true)),
              )
            }
          >
            Test print first label
          </button>
        </div>
      </section>
      <section className="apCard" hidden={!!mode && mode !== 'generate'}>
        <h2>
          <Layers3 /> Bulk label preview
        </h2>
        <div className="apGrid">
          {Object.entries({
            type: 'Category',
            department: 'Department',
            location: 'Location',
            group: 'Group',
            recent: 'Registration',
          }).map(([k, v]) => (
            <label key={k}>
              {v}
              <select
                value={filter[k] || ''}
                onChange={(e) => {
                  update({ ...filter, [k]: e.target.value })
                  confirm([])
                }}
              >
                <option value="">All</option>
                {(k === 'recent'
                  ? ['Imported', 'Added', 'Missing QR']
                  : [
                      ...new Set(
                        rows
                          .map((r) => String(r.asset?.[k] || ''))
                          .filter(Boolean),
                      ),
                    ]
                ).map((t) => (
                  <option key={t} value={t}>
                    {t === 'Added' && k === 'recent'
                      ? 'Added in the last 7 days'
                      : t}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="apButtons">
          <button
            onClick={() => {
              pick(filtered.map((r) => r.id))
              confirm([])
            }}
          >
            Select all {filtered.length}
          </button>
          <button
            onClick={() => {
              pick([])
              confirm([])
            }}
          >
            Clear selection
          </button>
          <span>{selected.length} selected</span>
          {selected.some((r) => accessoryLabels(r).length) && (
            <label>
              <input
                type="checkbox"
                checked={bundle}
                onChange={(e) => setBundle(e.target.checked)}
              />
              Include accessory labels · parent device QR
            </label>
          )}
          {missing.length > 0 && (
            <button
              disabled={busy}
              onClick={() =>
                run(async () =>
                  confirm(
                    await api('assets/identify', {
                      ids: missing.map((r) => r.id),
                    }),
                  ),
                )
              }
            >
              Preview missing IDs and links
            </button>
          )}
        </div>
        <div className="labelPick">
          {filtered.map((r) => (
            <label key={r.id}>
              <input
                type="checkbox"
                checked={sel.includes(r.id)}
                onChange={(e) => {
                  pick(
                    e.target.checked
                      ? [...sel, r.id]
                      : sel.filter((i) => i !== r.id),
                  )
                  confirm([])
                }}
              />
              {r.asset?.tag || r.title}
              {!r.assetKey ? ' · No QR' : ''}
            </label>
          ))}
        </div>
        {!!preview.length && (
          <div className="assetHint">
            {preview.map((x) => {
              const l = preset(x.category, c.settings)
              return (
                <p key={x.id}>
                  {x.tag} · {x.category} · {l.width} × {l.height} mm
                </p>
              )
            })}
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api('assets/identify', {
                    ids: preview.map((x) => x.id),
                    versions: Object.fromEntries(
                      preview.map((x) => [x.id, x.version]),
                    ),
                    confirm: true,
                  })
                  await refresh()
                  confirm([])
                  say('Permanent links registered.')
                })
              }
            >
              Confirm registration
            </button>
          </div>
        )}
        {loading && <p>Generating previews…</p>}
        <div className="labelBatch">
          {batch.map((l) => (
            <div key={l.key + l.tag}>
              <Preview s={l} />
              <strong>{l.tag}</strong>
              <small>
                {l.category} · {l.label.width} × {l.label.height} mm
              </small>
              <div className="apButtons">
                <a href={l.url} target="_blank" rel="noreferrer">
                  Open
                </a>
                {rows
                  .find((r) => r.id === l.id)
                  ?.actions.includes('Export') && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => say(await printLabels([l], opt, copies)))
                    }
                  >
                    Print
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        {opt.paper === 'A4' && (
          <div className="a4preview">
            {pages.map((page, i) => (
              <img key={i} alt={'A4 page ' + (i + 1)} src={uri(page.markup)} />
            ))}
          </div>
        )}
        {paperError && <p role="alert">{paperError}</p>}
        <div className="apButtons">
          <button
            disabled={!labels.length || busy}
            onClick={() =>
              run(async () => {
                for (const l of batch) await scan(l)
                say(
                  batch.length +
                    ' QR codes verified against their contents.',
                )
              })
            }
          >
            Verify QR scans
          </button>
          <button
            className="primary"
            disabled={!canPrint || busy || !!paperError}
            onClick={() =>
              run(async () => say(await printLabels(batch, opt, copies)))
            }
          >
            <Printer size={16} /> Print selected
          </button>
          {['PDF', 'PNG', 'SVG'].map((fmt) => (
            <button
              key={fmt}
              disabled={!canPrint || busy || !!paperError}
              onClick={() =>
                run(async () => {
                  for (const l of batch) await scan(l)
                  await output(pages, fmt)
                })
              }
            >
              Download {fmt}
            </button>
          ))}
        </div>
      </section>
      <section className="apCard" hidden={!!mode && mode !== 'history'}>
        <h2>
          <Printer /> Print queue and history
        </h2>
        <p>
          Last 200 requests. Confirm browser output only after checking the
          printed labels.
        </p>
        {!jobs.length && <p>No print jobs yet.</p>}
        {jobs.map((j) => (
          <div key={j.id} className="apJob">
            <div>
              <strong>
                {j.status} · {j.printer}
              </strong>
              <small>
                {new Date(j.at).toLocaleString()} · {j.test ? 'Test · ' : ''}
                {j.ids.length} labels × {j.copies}
              </small>
            </div>
            <div className="apButtons">
              {j.user === data.user.id &&
                ['Dialog opened', 'Pending'].includes(j.status) &&
                j.printer === 'Browser' &&
                ['Printed', 'Cancelled', 'Failed'].map((status) => (
                  <button
                    key={status}
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api('assets/jobs/' + j.id, { status })
                      })
                    }
                  >
                    {status}
                  </button>
                ))}
              {['Failed', 'Cancelled', 'Printed', 'Spooled'].includes(
                j.status,
              ) &&
                j.ids.every((id) =>
                  rows.find((r) => r.id === id)?.actions.includes('Export'),
                ) && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const batch = await Promise.all(
                          j.ids.map(async (id) =>
                            forRow(
                              rows.find((r) => r.id === id)!,
                              data,
                              c,
                              (await api('assets/' + id)).profile,
                            ),
                          ),
                        )
                        say(
                          await printLabels(
                            batch,
                            {
                              ...opt,
                              printer: j.printer,
                              paper: j.paper as Settings['paper'],
                            },
                            j.copies,
                          ),
                        )
                      })
                    }
                  >
                    {j.status === 'Failed' ? 'Retry' : 'Reprint'}
                  </button>
                )}
            </div>
          </div>
        ))}
      </section>
      {(msg || busy) && (
        <div className="apNotice" role="status">
          {busy ? 'Processing…' : msg}
        </div>
      )}
    </div>
  )
}
