import { useState } from 'react'
import { api, type Workspace } from './main'

type Result = {
  status: string
  policy?: number
  priority?: number
  levels: { name: string; id: number; eligible: boolean }[][]
}

export function ApprovalSimulation({ data }: { data: Workspace }) {
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="menuDirectory">
      <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault()
          setBusy(true)
          setResult(undefined)
          setError('')
          try {
            const values = new FormData(event.currentTarget)
            setResult(
              await api('reviews/simulate', {
                requester: Number(values.get('requester')),
                kind: values.get('kind'),
                amount: Number(values.get('amount')),
              }),
            )
          } catch (cause) {
            setError((cause as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <p>
          Check which policy would route a proposed request. This preview
          creates no request. Live submission also checks the record version and
          its contributors.
        </p>
        <div className="menuFilters">
          <label>
            Requester
            <select name="requester" required defaultValue="">
              <option value="">Select employee</option>
              {data.staff
                .filter(
                  (person) => !['Customer', 'Vendor'].includes(person.role),
                )
                .map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name} · {person.department}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Record type
            <select name="kind" required>
              {Object.keys(data.stages).map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
              {data.permissions['Commercial cases']?.includes('View') && (
                <>
                  <option>Commercial quotation</option>
                  <option>Commercial purchase</option>
                </>
              )}
            </select>
          </label>
          <label>
            Request amount (INR)
            <input
              name="amount"
              type="number"
              min="0"
              max="2000000000"
              step="1"
              required
              defaultValue="0"
            />
          </label>
        </div>
        <button className="primary" disabled={busy}>
          Simulate route
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
      {result && (
        <section className="card" aria-label="Simulation result">
          <h2>{result.status}</h2>
          {result.policy && (
            <p>
              Policy #{result.policy} · Priority {result.priority}
            </p>
          )}
          {result.levels.map((level, index) => (
            <section key={index}>
              <h3>Level {index + 1}</h3>
              {level.map((reviewer) => (
                <div className="line" key={reviewer.id}>
                  <span>{reviewer.name}</span>
                  <strong>
                    {reviewer.eligible ? 'Eligible' : 'Ineligible'}
                  </strong>
                </div>
              ))}
            </section>
          ))}
        </section>
      )}
    </div>
  )
}
