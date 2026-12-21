import { useEffect, useRef, useState, type FormEvent } from 'react'
import { KeyRound, Pencil, X } from 'lucide-react'
import { api, type Person } from './main'
import './user-accounts.css'

type Edit = { person: Person; reset: boolean }

export function UserAccounts({
  people,
  adminId,
  refresh,
}: {
  people: Person[]
  adminId: number
  refresh: () => Promise<void>
}) {
  const [edit, setEdit] = useState<Edit>()
  const [notice, setNotice] = useState('')
  function start(person: Person, reset: boolean) {
    setNotice('')
    setEdit({ person, reset })
  }
  async function saved(message: string) {
    setEdit(undefined)
    setNotice(message)
    try {
      await refresh()
    } catch {
      setNotice(message + ' Refresh the page to reload the directory.')
    }
  }
  return (
    <div className="userAccounts">
      <div className="accountIntro">
        <small>
          {people.length} accounts · Search by name, username or email
        </small>
        <small>Passwords are private. Reset them individually.</small>
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className="scroll">
        <table className="directory">
          <thead>
            <tr>
              <th>Name and email</th>
              <th>Username</th>
              <th>Department and team</th>
              <th>Branch</th>
              <th>Role</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {!people.length && (
              <tr>
                <td colSpan={6}>No matching accounts</td>
              </tr>
            )}
            {people.map((person) => (
              <tr key={person.id}>
                <td>
                  <div className="personCell">
                    <span className="initial">
                      {person.name[0]?.toUpperCase()}
                    </span>
                    <span>
                      {person.name}
                      {person.id === adminId && ' (you)'}
                      <small>{person.email}</small>
                    </span>
                  </div>
                </td>
                <td data-label="Username">{person.username || 'Email only'}</td>
                <td data-label="Department and team">
                  {person.department}
                  <small>{person.team}</small>
                </td>
                <td data-label="Branch">{person.branch}</td>
                <td data-label="Role">{person.role}</td>
                <td>
                  <div className="accountButtons">
                    <button
                      className="uiControl"
                      onClick={() => start(person, false)}
                    >
                      <Pencil size={14} />
                      Edit info
                    </button>
                    <button
                      className="uiControl"
                      onClick={() => start(person, true)}
                    >
                      <KeyRound size={14} />
                      {person.id === adminId
                        ? 'Change password'
                        : 'Reset password'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && (
        <AccountDialog
          {...edit}
          own={edit.person.id === adminId}
          close={() => setEdit(undefined)}
          saved={saved}
        />
      )}
    </div>
  )
}

function AccountDialog({
  person,
  reset,
  own,
  close,
  saved,
}: Edit & {
  own: boolean
  close: () => void
  saved: (message: string) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const action = reset
    ? own
      ? 'Change password'
      : 'Reset password'
    : 'Save changes'
  useEffect(() => {
    const current = dialog.current!
    current.showModal()
    return () => current.close()
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (reset && fields.newPassword !== fields.confirm)
      return setError('The new passwords must match.')
    setError('')
    setBusy(true)
    try {
      const { temporary } = await api(
        'employees',
        {
          id: person.id,
          version: person.accountVersion,
          password: fields.adminPassword,
          ...(reset
            ? { newPassword: fields.newPassword }
            : {
                info: {
                  name: fields.name,
                  email: fields.email,
                  username: fields.username,
                },
              }),
        },
        'PUT',
      )
      await saved(
        temporary
          ? 'Temporary password set for ' +
              person.name +
              '. It expires in seven days.'
          : reset
            ? 'Your password was changed.'
            : 'Account details saved.',
      )
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <dialog
      className="accountDialog"
      ref={dialog}
      aria-labelledby="accountHeading"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form onSubmit={submit}>
        <header>
          <h2 id="accountHeading">
            {reset ? action : 'Edit basic information'}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <X size={18} />
          </button>
        </header>
        <div className="accountIdentity">
          <strong>{person.name}</strong>
          <small>
            {person.email} · {person.role}
          </small>
        </div>
        {reset ? (
          <>
            <small>
              {own
                ? 'This will sign you out on other devices.'
                : 'This signs the user out on all devices. They must replace the temporary password at their next sign-in within seven days. Share it privately.'}
            </small>
            <label>
              {own ? 'New password' : 'Temporary password'}
              <input
                type="password"
                name="newPassword"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={256}
                placeholder="At least 12 characters"
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                name="confirm"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={256}
              />
            </label>
          </>
        ) : (
          <>
            <label>
              Full name
              <input
                name="name"
                defaultValue={person.name}
                required
                maxLength={100}
              />
            </label>
            <label>
              Email address
              <input
                type="email"
                name="email"
                defaultValue={person.email}
                required
                maxLength={250}
              />
            </label>
            <label>
              Username
              <input
                name="username"
                defaultValue={person.username}
                readOnly={own}
                maxLength={64}
                placeholder="Leave blank for email sign-in only"
              />
            </label>
            <small>
              {own && 'Your administrator username is fixed. '}Changing a
              sign-in address or username closes other sessions and cancels old
              reset links. Access permissions stay the same.
            </small>
          </>
        )}
        <label>
          Your current admin password
          <input
            type="password"
            name="adminPassword"
            autoComplete="current-password"
            maxLength={256}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button
            type="button"
            className="uiControl"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Saving…' : action}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
