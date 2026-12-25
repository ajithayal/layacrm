import { useState } from 'react'
import { api, type Person } from './main'
import { EmployeePhoto } from './UserAccounts'

export function MyProfile({
  user,
  company,
}: {
  user: Person
  company: string
}) {
  const [message, tell] = useState('')
  const [busy, lock] = useState(false)
  return (
    <section>
      <div className="row heading">
        <h1>My profile</h1>
      </div>
      <section className="card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            marginBottom: 20,
          }}
        >
          <span className="avatar">
            <EmployeePhoto person={user} />
          </span>
          <div>
            <h2>{user.name}</h2>
            <span>{company}</span>
          </div>
        </div>
        <div className="apGrid">
          {Object.entries({
            Username: user.username || user.email,
            Email: user.email,
            Role: user.role,
            Department: user.department,
            Team: user.team,
            Branch: user.branch,
            'Employee number': user.staffNumber,
            'Work phone': user.workPhone,
            Designation: user.designation || user.jobTitle,
          }).map(([label, value]) => (
            <div className="apValue" key={label}>
              <small>{label}</small>
              <span>{value || '—'}</span>
            </div>
          ))}
        </div>
      </section>
      <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault()
          const form = event.currentTarget
          const fields = new FormData(form)
          const replacement = fields.get('replacement'),
            confirm = fields.get('confirm')
          if (replacement !== confirm) return tell('Passwords do not match.')
          lock(true)
          tell('')
          try {
            await api('me/password', { replacement, confirm })
            form.reset()
            tell('Password changed. Other sessions have been signed out.')
          } catch (error) {
            tell((error as Error).message)
          } finally {
            lock(false)
          }
        }}
      >
        <h2>Change password</h2>
        <p>
          Use at least 12 characters. Change your password within 10 minutes of
          signing in.
        </p>
        <div className="apGrid">
          {['New password', 'Confirm password'].map((label, i) => (
            <label key={label}>
              {label}
              <input
                className="field"
                type="password"
                autoComplete="new-password"
                name={i ? 'confirm' : 'replacement'}
                required
                minLength={12}
                maxLength={256}
              />
            </label>
          ))}
        </div>
        <p role="status">{message}</p>
        <button className="primary" disabled={busy}>
          Change password
        </button>
      </form>
    </section>
  )
}
