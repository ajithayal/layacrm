import { useEffect, useRef, useState } from 'react'
import { api } from './main'

type Preview = { count: number; rows: { title: string; stage: string }[] }

export function RegisterImport({
  kind,
  columns,
  close,
  refresh,
}: {
  kind: string
  columns: string[]
  close: () => void
  refresh: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [csv, setCsv] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  async function run(confirm: boolean) {
    setBusy(true)
    setError('')
    try {
      const result: Preview = await api('import/' + encodeURIComponent(kind), {
        csv,
        confirm,
      })
      if (confirm) {
        setCsv('')
        setPreview(undefined)
        setMessage(`Imported ${result.count} records.`)
        await refresh()
      } else {
        setPreview(result)
      }
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy && csv) void run(Boolean(preview))
        }}
      >
        <h2>Import {kind}</h2>
        <p>
          Use a UTF-8 CSV with a header and up to 100 records. Imported records
          are assigned to you.
        </p>
        <a
          download="import-template.csv"
          href={
            'data:text/csv;charset=utf-8,' +
            encodeURIComponent(columns.join(',') + '\r\n')
          }
        >
          Download CSV template
        </a>
        <label>
          CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={async (event) => {
              setPreview(undefined)
              setCsv('')
              setError('')
              setMessage('')
              const file = event.target.files?.[0]
              if (!file) return
              if (file.size > 180_000) {
                setError('Choose a CSV file no larger than 180 KB.')
                return
              }
              try {
                const text = new TextDecoder('utf-8', { fatal: true }).decode(
                  await file.arrayBuffer(),
                )
                setCsv(text)
              } catch {
                setError('Save the file as a UTF-8 CSV and try again.')
              }
            }}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        {preview && (
          <div aria-label="Import preview">
            <h3>{preview.count} records ready to import</h3>
            <ul style={{ maxHeight: 200, overflow: 'auto' }}>
              {preview.rows.map((row, index) => (
                <li key={index}>
                  {row.title} · {row.stage}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="row">
          <button type="button" disabled={busy} onClick={close}>
            Close
          </button>
          <button className="primary" disabled={!csv || busy}>
            {preview ? 'Confirm import' : 'Preview CSV'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
