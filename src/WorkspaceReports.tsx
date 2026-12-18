import { useState } from 'react'
import { BarChart3, Download } from 'lucide-react'
import type { Workspace } from './main'

export function WorkspaceReports({
  data,
  initialRegister,
  open,
  money,
}: {
  data: Workspace
  initialRegister?: string
  open: (page: string) => void
  money: (value: number) => string
}) {
  const registers = Object.keys(data.stages)
  const [register, setRegister] = useState(
    initialRegister || registers[0] || '',
  )
  const [branch, setBranch] = useState('')
  const all = data.records.filter((record) => record.kind === register)
  const branches = [
    ...new Set(all.map((record) => record.branch).filter(Boolean)),
  ].sort()
  const visible = all.filter((record) => !branch || record.branch === branch)
  const counts = new Map(
    (data.stages[register] || []).map((stage) => [stage, 0]),
  )
  for (const record of visible)
    counts.set(record.stage, (counts.get(record.stage) || 0) + 1)
  const amounts = visible.filter((record) => record.actions.includes('Value'))
  const canValue = data.money.includes(register) && amounts.length > 0
  return (
    <div className="menuDirectory">
      <section className="card menuFilters">
        <label>
          Register
          <select
            value={register}
            onChange={(event) => {
              setRegister(event.target.value)
              setBranch('')
            }}
          >
            {registers.map((kind) => (
              <option key={kind}>{kind}</option>
            ))}
          </select>
        </label>
        <label>
          Branch
          <select
            value={branch}
            onChange={(event) => setBranch(event.target.value)}
          >
            <option value="">All visible branches</option>
            {branches.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </section>
      <section className="card">
        <h2>
          <BarChart3 size={18} aria-hidden="true" /> {register} by stage
        </h2>
        <p>
          {visible.length} visible records
          {canValue && (
            <>
              {' '}
              · {money(
                amounts.reduce((sum, record) => sum + record.amount, 0),
              )}{' '}
              total visible record value
            </>
          )}
        </p>
        {[...counts].map(([stage, count]) => (
          <div className="line" key={stage}>
            <span>{stage}</span>
            <strong>{count}</strong>
          </div>
        ))}
      </section>
      <section className="card menuReportLinks">
        <button onClick={() => open(register)}>Open register</button>
        {data.permissions[register]?.includes('Export') && (
          <>
            <a
              className="exportLink"
              href={'/api/v1/export/' + encodeURIComponent(register)}
            >
              <Download size={15} /> Export register CSV
            </a>
            <a
              className="exportLink"
              href={
                '/api/v1/export/' + encodeURIComponent(register) + '?excel=true'
              }
            >
              Export register Excel
            </a>
          </>
        )}
      </section>
    </div>
  )
}
