import { useEffect, useState } from 'react'
import { api, usePageRead } from './main'

export type MenuShortcut = {
  label: string
  group: string
  target: string
  role: string
  branch: string
  department: string
}
type Options = {
  revision: number
  shortcuts: MenuShortcut[]
  roles: string[]
  branches: string[]
  departments: string[]
  targets: string[]
}
const empty = {
  label: '',
  group: '',
  target: '',
  role: '',
  branch: '',
  department: '',
}

export function MenuManagement({ refresh }: { refresh: () => Promise<void> }) {
  const read = usePageRead()
  const [options, setOptions] = useState<Options>()
  const [rows, setRows] = useState<MenuShortcut[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  async function load() {
    const next: Options = await read('menu/shortcuts')
    setOptions(next)
    setRows(next.shortcuts)
  }
  useEffect(() => {
    load().catch((cause: Error) => setError(cause.message))
  }, [])
  function change(index: number, field: keyof MenuShortcut, value: string) {
    setRows((current) =>
      current.map((row, offset) =>
        offset === index ? { ...row, [field]: value } : row,
      ),
    )
  }
  function reorder(index: number, delta: number) {
    setRows((current) => {
      const next = [...current]
      const [row] = next.splice(index, 1)
      next.splice(index + delta, 0, row)
      return next
    })
  }
  return (
    <form
      className="menuDirectory"
      onSubmit={async (event) => {
        event.preventDefault()
        if (!options || busy) return
        setBusy(true)
        setError('')
        setMessage('')
        try {
          await api(
            'menu/shortcuts',
            { revision: options.revision, shortcuts: rows },
            'PUT',
          )
          await load()
          await refresh()
          setMessage('Menu shortcuts saved.')
        } catch (cause) {
          setError((cause as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <section className="card">
        <p>
          Group and order shortcuts to existing pages. People see a shortcut
          when they match its audience and have access to the destination.
        </p>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {options && (
          <div className="menuReportLinks">
            <button
              type="button"
              disabled={busy || rows.length >= 40}
              onClick={() => setRows([...rows, { ...empty }])}
            >
              Add shortcut
            </button>
            <button className="primary" disabled={busy}>
              Save shortcuts
            </button>
          </div>
        )}
      </section>
      {options &&
        rows.map((row, index) => (
          <section
            className="card"
            key={index}
            aria-label={row.label || 'New shortcut'}
          >
            <div className="menuFilters">
              <label>
                Label
                <input
                  maxLength={80}
                  required
                  value={row.label}
                  onChange={(event) =>
                    change(index, 'label', event.target.value)
                  }
                />
              </label>
              <label>
                Group
                <input
                  maxLength={80}
                  required
                  value={row.group}
                  onChange={(event) =>
                    change(index, 'group', event.target.value)
                  }
                />
              </label>
              {(
                [
                  ['Destination', 'target', options.targets],
                  ['Role', 'role', options.roles],
                  ['Branch', 'branch', options.branches],
                  ['Department', 'department', options.departments],
                ] as const
              ).map(([label, field, values]) => (
                <label key={field}>
                  {label}
                  <select
                    required={field === 'target'}
                    value={row[field]}
                    onChange={(event) =>
                      change(index, field, event.target.value)
                    }
                  >
                    <option value="">
                      {field === 'target' ? 'Choose a page' : 'Any'}
                    </option>
                    {values.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="menuReportLinks">
              <button
                type="button"
                disabled={busy || index === 0}
                onClick={() => reorder(index, -1)}
              >
                Move up
              </button>
              <button
                type="button"
                disabled={busy || index === rows.length - 1}
                onClick={() => reorder(index, 1)}
              >
                Move down
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setRows(rows.filter((_, offset) => offset !== index))
                }
              >
                Remove shortcut
              </button>
            </div>
          </section>
        ))}
    </form>
  )
}
