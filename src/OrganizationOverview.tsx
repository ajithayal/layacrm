import { useState } from 'react'
import type { Workspace } from './main'

export function OrganizationOverview({
  data,
  initialMode,
  open,
}: {
  data: Workspace
  initialMode?: string
  open: (page: string) => void
}) {
  const [mode, setMode] = useState(
    initialMode === 'department' ? 'department' : 'branch',
  )
  const groups = new Map<string, { people: number; records: number }>()
  const personGroups = new Map(
    data.staff.map((person) => [
      person.id,
      mode === 'branch' ? person.branch : person.department,
    ]),
  )
  function group(name: string) {
    const key = name || 'Unspecified'
    if (!groups.has(key)) groups.set(key, { people: 0, records: 0 })
    return groups.get(key)!
  }
  for (const value of personGroups.values()) group(value).people++
  for (const record of data.records)
    group(
      mode === 'branch' ? record.branch : personGroups.get(record.owner) || '',
    ).records++
  return (
    <div className="menuDirectory">
      <section className="card">
        <p>Totals use the employees and records visible to your role.</p>
        <label>
          Group by
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value)}
          >
            <option value="branch">Branch</option>
            <option value="department">Department</option>
          </select>
        </label>
      </section>
      <section className="card">
        <h2>{mode === 'branch' ? 'Branch' : 'Department'} activity</h2>
        {Array.from(groups)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, counts]) => (
            <div className="line" key={name}>
              <strong>{name}</strong>
              <span>
                {counts.people} employees · {counts.records} visible records
              </span>
            </div>
          ))}
        <div className="menuReportLinks">
          <button onClick={() => open('Reports')}>Open register reports</button>
          {data.directory && (
            <button onClick={() => open('Organization')}>
              Open organization directory
            </button>
          )}
        </div>
      </section>
    </div>
  )
}
