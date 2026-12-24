import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Columns3, Search, X } from 'lucide-react'
import { api, type Workspace } from './main'

export type Field = {
  key: string
  label: string
  group: string
  width: number
  alias?: string
}
const widths: Record<string, number> = {
  title: 146,
  custodian: 196,
  purchaseDate: 134,
  term: 110,
  warrantyEnd: 162,
  stage: 106,
}
const standard = [
  'title',
  'custodian',
  'purchaseDate',
  'term',
  'warrantyEnd',
  'stage',
]
const aliases: Record<string, string> = {
  tag: 'asset code number',
  type: 'category',
  custodian: 'employee assigned to holder',
  make: 'brand manufacturer OEM',
  area: 'room',
  stage: 'status',
  cpu: 'processor',
  os: 'operating system',
  ram: 'memory',
  hdd: 'hard drive graphics card',
  warrantyEnd: 'expiry',
  lan: 'wired mac',
  wlan: 'wireless mac',
  price: 'purchase price',
  assignedDate: 'issue date',
}
export function inventoryLayout(data: Workspace) {
  const caps = data.assetWorkspace
  const permissions = data.permissions['IT assets'] || []
  const fields: Field[] = []
  function group(group: string, entries: Record<string, string>) {
    for (const [key, label] of Object.entries(entries))
      fields.push({
        key,
        label,
        group,
        alias: aliases[key],
        width:
          widths[key] || Math.max(150, Math.min(300, label.length * 8 + 46)),
      })
  }
  group('Asset information', {
    title: 'Asset Name',
    tag: 'Asset ID',
    serial: 'Serial Number',
    type: 'Type',
    subcategory: 'Subcategory',
    make: 'Manufacturer',
    model: 'Model',
    quantity: 'Quantity',
    condition: 'Condition',
    stage: 'Status',
    issue: 'Issue',
    group: 'Group',
    description: 'Description',
    tags: 'Asset Tags',
    created: 'Registered On',
    due: 'Follow-up Date',
    source: 'Related Record',
  })
  group('Assignment & location', {
    custodian: 'Asset User',
    assignedDate: 'Assignment Date',
    manager: 'Reporting Manager',
    owner: 'Record Owner',
    department: 'Department',
    division: 'Division',
    org: 'Organization',
    siteBranch: 'Branch',
    location: 'Work Location',
    building: 'Building',
    floor: 'Floor',
    area: 'Room / Area',
    rack: 'Rack Location',
  })
  if (permissions.includes('Value'))
    group('Purchase & finance', {
      vendor: 'Vendor',
      purchaseOrder: 'Purchase Order',
      invoice: 'Invoice Number',
      purchaseDate: 'Purchase Date',
      price: 'Unit Price (₹)',
      gst: 'GST (%)',
      total: 'Total Value (₹)',
      payment: 'Payment Status',
      depreciation: 'Depreciation Method',
      usefulLife: 'Useful Life (years)',
      residual: 'Residual Value (₹)',
    })
  group('Warranty & AMC', {
    term: 'Warranty',
    warrantyType: 'Warranty Type',
    warrantyStart: 'Warranty Start Date',
    warrantyEnd: 'Warranty End Date',
    provider: 'AMC Provider',
    amcStart: 'AMC Start Date',
    amcEnd: 'AMC End Date',
    support: 'Support Contact',
  })
  group('Technical specifications', {
    cpu: 'CPU',
    ram: 'RAM',
    ssd: 'SSD',
    hdd: 'HDD / Graphics',
    os: 'OS',
    mouse: 'Mouse',
    bag: 'Laptop Bag',
    raid: 'RAID',
    power: 'Power',
    battery: 'Battery',
    interface: 'Interface',
    sensor: 'Sensor',
    dpi: 'DPI',
    layout: 'Keyboard Layout',
    keys: 'Keys',
    screen: 'Screen',
    resolution: 'Resolution',
    refresh: 'Refresh Rate',
    ports: 'Ports',
    technology: 'Technology',
    speed: 'Speed',
    cartridge: 'Cartridge',
    duplex: 'Duplex',
    poe: 'PoE',
    managed: 'Managed',
    wan: 'WAN',
    wifi: 'Wi-Fi Standard',
    throughput: 'Throughput',
    firmware: 'Firmware',
    subscription: 'Subscription',
    bays: 'Drive Bays',
    capacity: 'Capacity',
    runtime: 'Runtime',
    voltage: 'Voltage',
    lens: 'Lens',
    night: 'Night Vision',
    storage: 'Storage',
    frequency: 'Frequency',
    rackUnits: 'Rack Units',
    dimensions: 'Dimensions',
    material: 'Material',
    specification: 'Specification',
  })
  if (permissions.includes('Notes')) {
    group('Network & notes', {
      lan: 'LAN MAC Address',
      wlan: 'WLAN MAC Address',
      physicalIp: 'Physical IP',
      ip: 'IP Address',
      remarks: 'Asset Remarks',
      comments: 'Comments',
      notes: 'Internal Notes',
    })
    group(
      'Custom fields',
      Object.fromEntries(
        (caps?.customColumns || []).map((k) => [k, k.slice(7)]),
      ),
    )
  }
  group('Import history', {
    legacy: 'Legacy ID',
    originalTag: 'Original Asset ID',
    sheetStatus: 'Original Status',
    ownership: 'Ownership',
    sheetRow: 'Source Row',
  })
  group(
    'Hardware fields',
    Object.fromEntries(
      Object.entries(caps?.listingFields || {}).map(([k, label]) => [
        'hw:' + k,
        label,
      ]),
    ),
  )
  const byKey = new Map(fields.map((f) => [f.key, f]))
  const listed = new Set(
    data.records.flatMap((r) => Object.keys(r.hardwareList || {})),
  )
  const defaults = [
    ...standard,
    ...Array.from(listed, (k) => 'hw:' + k),
  ].filter((k) => byKey.has(k))
  const saved = (caps?.columns || []).filter((k) => byKey.has(k))
  const active = saved.length ? saved : defaults
  return {
    fields,
    byKey,
    defaults,
    active,
    columns: active.map((k) => byKey.get(k)!),
  }
}

export function DeviceColumns({
  layout,
  refresh,
  onSave,
}: {
  layout: ReturnType<typeof inventoryLayout>
  refresh: () => Promise<void>
  onSave: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [draft, set] = useState<string[]>([])
  const [query, filter] = useState('')
  const [busy, working] = useState(false)
  const [error, report] = useState('')
  const { fields, byKey, defaults, active } = layout
  const matched = fields.filter((f) =>
    query
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .every((word) =>
        [f.label, f.group, f.alias, f.key]
          .join(' ')
          .toLowerCase()
          .includes(word),
      ),
  )
  const groups = Array.from(new Set(matched.map((f) => f.group)))
  function remove(key: string) {
    set(draft.filter((k) => k !== key))
  }
  function move(i: number, offset: number) {
    const next = [...draft]
    next.splice(i + offset, 0, ...next.splice(i, 1))
    set(next)
  }
  async function save() {
    if (busy || !draft.length) return
    working(true)
    report('')
    try {
      await api('assets/inventory-columns', { columns: draft }, 'PUT')
      await refresh()
      onSave()
      dialog.current?.close()
    } catch (e) {
      report((e as Error).message || 'Could not save columns. Try again.')
    } finally {
      working(false)
    }
  }
  return (
    <>
      <button
        className="uiControl deviceColumns"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          set(active)
          filter('')
          report('')
          dialog.current?.showModal()
          search.current?.focus()
        }}
      >
        <Columns3 size={16} /> Columns <span>{active.length}</span>
      </button>
      <dialog
        ref={dialog}
        className="inventoryPicker"
        aria-labelledby="inventoryPickerTitle"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
      >
        <header>
          <div>
            <h2 id="inventoryPickerTitle">Choose columns</h2>
            <p>Save a personal layout for the asset inventory.</p>
          </div>
          <button
            type="button"
            aria-label="Close column settings"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        <div className="pickerPanes">
          <section>
            <div className="pickerSearch">
              <Search size={16} />
              <input
                type="search"
                ref={search}
                aria-label="Search fields"
                placeholder="Search fields"
                value={query}
                onChange={(e) => filter(e.target.value)}
              />
            </div>
            <div className="pickerTools">
              <strong>{matched.length} fields</strong>
              <button
                type="button"
                disabled={!matched.length || busy}
                onClick={() =>
                  set(
                    Array.from(
                      new Set([...draft, ...matched.map((f) => f.key)]),
                    ),
                  )
                }
              >
                Select {query.trim() ? 'matches' : 'all'}
              </button>
            </div>
            <div className="pickerScroll" key={query}>
              {!matched.length && <p>No matching fields</p>}
              {groups.map((group) => (
                <div key={group}>
                  <h3>{group}</h3>
                  {matched
                    .filter((f) => f.group === group)
                    .map((f) => (
                      <label key={f.key}>
                        <input
                          type="checkbox"
                          checked={draft.includes(f.key)}
                          disabled={busy}
                          onChange={(e) =>
                            e.target.checked
                              ? set([...draft, f.key])
                              : remove(f.key)
                          }
                        />
                        {f.label}
                      </label>
                    ))}
                </div>
              ))}
            </div>
          </section>
          <section>
            <div className="pickerTools">
              <strong>Selected ({draft.length})</strong>
              <button
                disabled={busy || !draft.length}
                type="button"
                onClick={() => set([])}
              >
                Clear all
              </button>
            </div>
            <div className="pickerScroll" aria-label="Column order">
              {!draft.length && <p>Select at least one field to display.</p>}
              {draft.map((key, i) => {
                const name = byKey.get(key)?.label || key
                return (
                  <div className="pickedColumn" key={key}>
                    <small>{i + 1}</small>
                    <span>{name}</span>
                    <button
                      type="button"
                      aria-label={'Move ' + name + ' up'}
                      disabled={busy || !i}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={'Move ' + name + ' down'}
                      disabled={busy || i === draft.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={'Remove ' + name}
                      disabled={busy}
                      onClick={() => remove(key)}
                    >
                      <X size={15} />
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              set(defaults)
              filter('')
            }}
          >
            Restore defaults
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            className="primary"
            type="button"
            disabled={busy || !draft.length}
            onClick={save}
          >
            {busy ? 'Saving…' : 'Save columns'}
          </button>
        </footer>
      </dialog>
    </>
  )
}
