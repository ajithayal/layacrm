import { useState } from 'react'
import { api, type Workspace } from './main'
import {
  type Catalog,
  type Row,
  Field,
  Pick,
  Text,
  types,
} from './HardwareFields'
const flags: Record<string, string> = {
  active: 'Active',
  required: 'Required',
  unique: 'Unique',
  readonly: 'Read only',
  search: 'Searchable',
  filter: 'Filterable',
  sort: 'Sortable',
  listing: 'Asset list',
  details: 'Details',
  add: 'Add form',
  edit: 'Edit form',
  template: 'Excel template',
  importable: 'Import',
  export: 'Export',
  bulk: 'Bulk update',
  report: 'Reports',
}
const fresh = (category: string): Row => ({
  category,
  key: '',
  label: '',
  kind: 'Single Line Text',
  group: 'Specifications',
  rules: [],
  roles: [],
  options: [],
  width: 1,
  ...Object.fromEntries(
    Object.keys(flags).map((k) => [
      k,
      !['required', 'unique', 'readonly', 'listing'].includes(k),
    ]),
  ),
})
const condition = { field: 'type', op: 'Equals', value: '' }
function Checks({
  options,
  value,
  change,
}: {
  options: string[]
  value: string[]
  change: (v: string[]) => void
}) {
  return (
    <div className="hwChecks">
      {options.map((x) => (
        <label key={x}>
          <input
            type="checkbox"
            checked={value.includes(x)}
            onChange={() =>
              change(
                value.includes(x)
                  ? value.filter((y) => y !== x)
                  : [...value, x],
              )
            }
          />
          {x}
        </label>
      ))}
    </div>
  )
}
export function Designer({
  data,
  cat,
  setCatalog,
  initial = '',
  action = '',
}: {
  data: Workspace
  cat: Catalog
  setCatalog: (x: Catalog) => void
  initial?: string
  action?: string
}) {
  const [draft, setDraft] = useState<Row | undefined>(cat.draft)
  const pending: Row[] = draft?.fields || (draft?.field ? [draft.field] : [])
  const c = cat.config,
    fields: Row[] = c.fields
  const [category, choose] = useState(initial),
    [group, groupBy] = useState('Processor'),
    [f, set] = useState<Row | undefined>(
      action === '+ Add New Field' ? fresh(initial) : undefined,
    ),
    [index, at] = useState(-1),
    [message, say] = useState(''),
    [busy, lock] = useState(false),
    [q, search] = useState(''),
    [sample, preview] = useState<string>(),
    [selected, select] = useState(
      action === '+ Add Field Group' ? 'Field group' : 'Category',
    ),
    [name, rename] = useState(''),
    [drag, from] = useState(-1)
  const categories = Object.keys(c.categories)
  const patch = (v: Row) => set({ ...f, ...v })
  const save = async (v: Row, then?: () => void) => {
    lock(true)
    say('')
    try {
      const config = await api('assets/hardware/schema', { ...c, ...v }, 'PUT')
      const remaining = (await api('assets/hardware/schema')).draft
      setDraft(remaining)
      setCatalog({ ...cat, config, draft: remaining })
      say('Saved configuration · Version ' + config.version)
      then?.()
    } catch (e) {
      say((e as Error).message)
    } finally {
      lock(false)
    }
  }
  function add() {
    const n = name.trim()
    if (!n || ['__proto__', 'constructor', 'prototype'].includes(n)) return
    const changed: Row = {
      Category: { categories: { ...c.categories, [n]: [] } },
      Subcategory: {
        categories: {
          ...c.categories,
          [category]: [...(c.categories[category] || []), n],
        },
      },
      'Component group': { types: { ...c.types, [n]: [] } },
      'Component type': {
        types: { ...c.types, [group]: [...c.types[group], n] },
      },
      'Field group': { groups: [...c.groups, n] },
      Unit: { units: [...c.units, n] },
    }
    if (
      (
        {
          Category: categories,
          Subcategory: c.categories[category] || [],
          'Component group': Object.keys(c.types),
          'Component type': types(c),
          'Field group': c.groups,
          Unit: c.units,
        } as Row
      )[selected].some((v: string) => v.toLowerCase() === n.toLowerCase())
    ) {
      say('This name already exists.')
      return
    }
    save(changed[selected], () => {
      rename('')
      if (selected === 'Category') choose(n)
      if (selected === 'Component group') groupBy(n)
    })
  }
  const move = (a: number, b: number) => {
    if (a < 0 || b < 0 || a === b || b >= fields.length) return
    const next = fields.slice()
    next.splice(b, 0, ...next.splice(a, 1))
    save({ fields: next })
  }
  const finish = () => {
    set(undefined)
    at(-1)
    preview(undefined)
  }
  async function completeDraft(publish: boolean) {
    if (!draft || busy) return
    if (
      !confirm(
        publish
          ? 'Publish all listed fields as one version?'
          : 'Discard all unpublished changes in this draft?',
      )
    )
      return
    lock(true)
    try {
      const result = await api(
        'assets/hardware/form-draft' + (publish ? '/publish' : ''),
        { base: draft.base, revision: draft.revision },
        publish ? 'POST' : 'DELETE',
      )
      setDraft(undefined)
      setCatalog({
        ...cat,
        config: publish ? result : cat.config,
        draft: undefined,
      })
      say(
        publish
          ? 'Published form version ' + result.version
          : 'Draft discarded.',
      )
    } catch (e) {
      say((e as Error).message)
    } finally {
      lock(false)
    }
  }
  const submit = async (again: boolean) => {
    if (!f) return
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(f.key) || !f.label.trim())
      return say(
        'Enter a name and a lowercase key starting with a letter. Use letters, digits and underscores.',
      )
    if (index >= 0 && fields[index].active && !f.active) {
      try {
        const count = await api('assets/hardware/usage?index=' + index)
        if (
          !confirm(
            'Disable this field? Values in ' +
              count.total +
              ' records will be retained.',
          )
        )
          return
      } catch (e) {
        say((e as Error).message)
        return
      }
    }
    save(
      {
        fields:
          index < 0
            ? [...fields, f]
            : fields.map((x, i) => (i === index ? f : x)),
      },
      () => {
        finish()
        choose(f.category)
        if (again) set(fresh(f.category))
      },
    )
  }
  const msg = message && <p role="status">{message}</p>
  if (f) {
    return (
      <div className="hw">
        <h3>{index >= 0 ? 'Edit field' : 'Add New Field'}</h3>
        {msg}
        <div className="formBuilder">
          <aside>
            <h4>Field types</h4>
            {cat.kinds.map((k) => (
              <button
                key={k}
                disabled={index >= 0}
                aria-pressed={f.kind === k}
                onClick={() => patch({ kind: k })}
              >
                {k}
              </button>
            ))}
          </aside>
          <section>
            <h4>Form preview</h4>
            <p>
              {f.category || 'All categories'} / {f.group}
            </p>
            <Field data={data} f={f} v={sample || ''} set={preview} />
          </section>
          <section>
            <h4>Field settings</h4>
            <div className="hwGrid">
              {Object.entries({
                label: 'Field display name',
                key: 'Internal key',
                description: 'Description',
                placeholder: 'Placeholder',
                help: 'Help text',
                default: 'Default value',
                minimum: 'Minimum',
                maximum: 'Maximum',
                calculation: 'Calculation (key * key)',
              }).map(([k, n]) => (
                <Text
                  key={k}
                  name={n}
                  value={f[k]}
                  locked={index >= 0 && k === 'key'}
                  set={(v) => patch({ [k]: v })}
                />
              ))}
              <Pick
                name="Field type"
                locked={index >= 0}
                options={cat.kinds}
                value={f.kind}
                set={(kind) => patch({ kind })}
              />
              <Pick
                name="Field group"
                options={c.groups}
                value={f.group}
                set={(group) => patch({ group })}
              />
              <Pick
                name="Category"
                locked={index >= 0}
                options={categories}
                empty="All categories"
                value={f.category}
                set={(category) => patch({ category, sub: '' })}
              />
              <Pick
                name="Subcategory"
                locked={index >= 0}
                options={c.categories[f.category] || []}
                empty="All subcategories"
                value={f.sub}
                set={(sub) => patch({ sub })}
              />
              <Pick
                name="Component type"
                locked={index >= 0}
                options={['*', ...types(c)]}
                empty="Asset field"
                value={f.part}
                set={(part) => patch({ part })}
              />
              <Pick
                name="Unit"
                options={c.units}
                empty="No unit"
                value={f.unit}
                set={(unit) => patch({ unit })}
              />
              <Pick
                name="Column width"
                options={['1', '2', '3']}
                value={String(f.width)}
                set={(width) => patch({ width: Number(width) })}
              />
              <Text
                name="Dropdown options (separate with |)"
                value={f.options.join('|')}
                set={(v) => patch({ options: v.split('|') })}
              />
            </div>
            <h4>Visibility and editing</h4>
            <div className="hwChecks">
              {Object.entries(flags).map(([k, n]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={!!f[k]}
                    onChange={() => patch({ [k]: !f[k] })}
                  />
                  {n}
                </label>
              ))}
            </div>
            <h4>Restrict to selected authorized roles · blank includes both</h4>
            <Checks
              options={cat.roles}
              value={f.roles}
              change={(roles) => patch({ roles })}
            />
            <h4>Validation rules</h4>
            {f.rules.map((r: Row, i: number) => {
              const rule = (v: Row) =>
                patch({
                  rules: f.rules.map((a: Row, j: number) =>
                    i === j ? { ...a, ...v } : a,
                  ),
                })
              return (
                <section key={i}>
                  {r.when.map((w: Row, j: number) => {
                    const when = (v: Row) =>
                      rule({
                        when: r.when.map((a: Row, k: number) =>
                          k === j ? { ...w, ...v } : a,
                        ),
                      })
                    return (
                      <div className="hwGrid" key={j}>
                        <Pick
                          name="If"
                          options={[
                            'type',
                            'subcategory',
                            'stage',
                            'condition',
                            ...Object.values(cat.fields).flat(),
                            ...fields.map((a) => a.key),
                          ]}
                          value={w.field}
                          set={(field) => when({ field })}
                        />
                        <Pick
                          name="Condition"
                          options={[
                            'Equals',
                            'Not Equals',
                            'Contains',
                            'Greater Than',
                            'Less Than',
                            'Is Empty',
                            'Is Not Empty',
                          ]}
                          value={w.op}
                          set={(op) => when({ op })}
                        />
                        <Text
                          name="Compare to"
                          value={w.value}
                          set={(value) => when({ value })}
                        />
                      </div>
                    )
                  })}
                  <div className="hwBar">
                    <Pick
                      name="Match"
                      value={r.logic}
                      options={['AND', 'OR']}
                      set={(logic) => rule({ logic })}
                    />
                    <button
                      onClick={() => rule({ when: [...r.when, condition] })}
                    >
                      Add condition
                    </button>
                    <Pick
                      name="Then"
                      options={[
                        'Show',
                        'Hide',
                        'Mandatory',
                        'Optional',
                        'Read only',
                        'Default',
                        'Filter',
                      ]}
                      value={r.action}
                      set={(action) => rule({ action })}
                    />
                    <Text
                      name="Value / options"
                      value={r.value}
                      set={(value) => rule({ value })}
                    />
                    <button
                      onClick={() =>
                        patch({
                          rules: f.rules.filter((_: Row, j: number) => i !== j),
                        })
                      }
                    >
                      Remove rule
                    </button>
                  </div>
                </section>
              )
            })}
            <button
              onClick={() =>
                patch({
                  rules: [
                    ...f.rules,
                    {
                      when: [condition],
                      logic: 'AND',
                      action: 'Mandatory',
                      value: '',
                    },
                  ],
                })
              }
            >
              Add rule
            </button>
          </section>
        </div>
        <footer>
          <button onClick={finish}>Cancel</button>
          <button
            disabled={busy}
            onClick={async () => {
              lock(true)
              try {
                const d = await api(
                  'assets/hardware/form-draft',
                  { base: c.version, revision: draft?.revision || 0, field: f },
                  'PUT',
                )
                setDraft(d)
                setCatalog({ ...cat, draft: d })
                finish()
                say('Draft saved. Add another field or publish the form.')
              } catch (e) {
                say((e as Error).message)
              } finally {
                lock(false)
              }
            }}
          >
            Save draft
          </button>
          <button disabled={busy} onClick={() => submit(true)}>
            Save and Add Another
          </button>
          <button
            className="hwPrimary"
            disabled={busy}
            onClick={() => submit(false)}
          >
            Publish field
          </button>
        </footer>
      </div>
    )
  }
  const switches = [
    'required',
    'details',
    'edit',
    'search',
    'importable',
    'export',
    'bulk',
    'report',
  ]
  const visible = fields
    .map((x, i) => ({ x, i }))
    .filter(
      ({ x }) =>
        (!category || category === x.category || !x.category) &&
        [x.label, x.key, x.group, x.part]
          .join(' ')
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
  return (
    <div className="hw">
      {draft && (
        <section className="draftReview">
          <header>
            <strong>
              Draft {draft.revision} · {pending.length} unpublished{' '}
              {pending.length === 1 ? 'field' : 'fields'}
            </strong>
            <div className="hwBar">
              <button disabled={busy} onClick={() => completeDraft(false)}>
                Discard draft
              </button>
              <button
                className="hwPrimary"
                disabled={busy || draft.base !== c.version}
                onClick={() => completeDraft(true)}
              >
                Publish form
              </button>
            </div>
          </header>
          {pending.map((item: Row, i: number) => (
            <div className="draftLine" key={i}>
              <div>
                <strong>{item.label}</strong>
                <small>
                  {[
                    item.category || 'All categories',
                    item.sub,
                    item.part,
                    item.group,
                    item.kind,
                    item.active ? '' : 'Retire',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <button
                disabled={busy}
                onClick={() => {
                  at(
                    fields.findIndex((x) =>
                      ['part', 'sub', 'category', 'key'].every(
                        (k) => x[k] === item[k],
                      ),
                    ),
                  )
                  set(item)
                  say('')
                }}
              >
                {draft.base === c.version ? 'Resume draft' : 'Review field'}
              </button>
            </div>
          ))}
          {draft.base !== c.version && (
            <p role="alert">
              The published form changed. Review the fields and discard this
              stale draft before saving another.
            </p>
          )}
        </section>
      )}
      <h3>Asset Configuration · v{c.version}</h3>
      {msg}
      <div className="hwBar">
        <Pick
          name="Category"
          value={category}
          options={categories}
          set={choose}
          empty="All categories"
        />
        <Pick
          name="Create"
          options={[
            'Category',
            'Subcategory',
            'Field group',
            'Component group',
            'Component type',
            'Unit',
          ]}
          value={selected}
          set={select}
        />
        {selected === 'Component type' && (
          <Pick
            name="Component group"
            value={group}
            options={Object.keys(c.types)}
            set={groupBy}
          />
        )}
        <Text name="New name" value={name} set={rename} />
        <button
          disabled={
            busy || !name.trim() || (selected === 'Subcategory' && !category)
          }
          onClick={add}
        >
          Add {selected.toLowerCase()}
        </button>
      </div>
      {category && (
        <details>
          <summary>
            {category} ·{' '}
            {c.categories[category]?.join(', ') || 'No subcategories'} · Allowed
            component types
          </summary>
          <p>Clear the selection to allow all types.</p>
          <Checks
            options={types(c)}
            value={c.allowed[category] || []}
            change={(v) => {
              if (!busy) save({ allowed: { ...c.allowed, [category]: v } })
            }}
          />
        </details>
      )}
      <div className="hwBar">
        <Pick
          name="Serial uniqueness"
          value={c.serial}
          options={['Serial', 'Manufacturer', 'Manufacturer and type']}
          set={(serial) => save({ serial })}
        />
        <Text name="Find fields" value={q} set={search} />
        <button
          className="hwPrimary"
          onClick={() => {
            say('')
            set(fresh(category))
          }}
        >
          + Add New Field
        </button>
        <a href="#it/exchange/excel-templates">Excel templates</a>
      </div>
      <h4>Form layout · drag rows or use arrows to reorder</h4>
      <div className="hwScroll">
        <table>
          <thead>
            <tr>
              {[
                'Order',
                'Field',
                'Category',
                'Component',
                'Group',
                'Type',
                'Actions',
                ...switches.map((k) => flags[k]),
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ x, i }, j) => (
              <tr
                key={i}
                draggable
                onDragStart={() => from(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => move(drag, i)}
              >
                <td>
                  <button
                    disabled={busy || !j}
                    aria-label="Move up"
                    onClick={() => move(i, visible[j - 1].i)}
                  >
                    ↑
                  </button>
                  <button
                    disabled={busy || j === visible.length - 1}
                    aria-label="Move down"
                    onClick={() => move(i, visible[j + 1].i)}
                  >
                    ↓
                  </button>
                </td>
                <td>
                  {x.label}
                  {x.required ? ' *' : ''}
                  <small>
                    {x.key}
                    {!x.active ? ' · Disabled' : ''}
                  </small>
                </td>
                <td>
                  {x.category || 'All'} {x.sub}
                </td>
                <td>{x.part || '—'}</td>
                <td>{x.group}</td>
                <td>{x.kind}</td>
                <td>
                  <button
                    onClick={() => {
                      at(i)
                      set(x)
                      say('')
                    }}
                  >
                    Edit
                  </button>
                  <button
                    onClick={() =>
                      set({ ...x, key: '', label: x.label + ' copy' })
                    }
                  >
                    Clone
                  </button>
                </td>
                {switches.map((k) => (
                  <td key={k}>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={x[k]}
                      aria-label={x.label + ' ' + flags[k]}
                      onChange={() =>
                        save({
                          fields: fields.map((v, l) =>
                            l === i ? { ...x, [k]: !x[k] } : v,
                          ),
                        })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
