import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, KeyRound, Pencil, Trash2, Undo2, X } from 'lucide-react'
import { api, type Person } from './main'
import './user-accounts.css'

type Action = 'profile' | 'password' | 'delete' | 'restore'
type Edit = { person: Person; action: Action }
type PasswordMode = 'temporary' | 'permanent' | 'email'

export function EmployeePhoto({
  person,
  preview,
}: {
  person: Person
  preview?: string
}) {
  const src =
    preview ??
    (person.photoId ? '/api/v1/employee-photo/' + person.photoId : '')
  const [failed, setFailed] = useState('')
  return src && src !== failed ? (
    <img
      className="employeePortrait"
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailed(src)}
    />
  ) : (
    <>{person.name[0]?.toUpperCase()}</>
  )
}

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
  const [deleted, setDeleted] = useState(false)
  const messageRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (notice) messageRef.current?.scrollIntoView({ block: 'nearest' })
  }, [notice])
  const rows = people.filter((p) => !!p.deletedAt === deleted)
  const deletedCount = people.filter((p) => p.deletedAt).length
  function start(person: Person, action: Action) {
    setNotice('')
    setEdit({ person, action })
  }
  async function saved(message: string) {
    setEdit(undefined)
    try {
      await refresh()
      setNotice(message)
    } catch {
      setNotice(message + ' Refresh the page to reload the directory.')
    }
  }
  return (
    <div className="userAccounts">
      <div className="accountIntro">
        <div className="employeeFilter" role="group" aria-label="Employee list">
          <button
            aria-pressed={!deleted}
            onClick={() => {
              setDeleted(false)
              setNotice('')
            }}
          >
            Employees <span>{people.length - deletedCount}</span>
          </button>
          <button
            aria-pressed={deleted}
            onClick={() => {
              setDeleted(true)
              setNotice('')
            }}
          >
            Deleted <span>{deletedCount}</span>
          </button>
        </div>
        <small>
          {deleted
            ? 'Restore an employee to return them to the directory.'
            : 'Search by name, employee number, username, phone or email'}
        </small>
      </div>
      {notice && (
        <p role="status" ref={messageRef}>
          {notice}
        </p>
      )}
      <div className="scroll">
        <table className="directory">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Username</th>
              <th>Department / team</th>
              <th>Branch</th>
              <th>Role</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {!rows.length && (
              <tr>
                <td colSpan={6}>
                  {deleted
                    ? 'No deleted employees found'
                    : 'No matching accounts'}
                </td>
              </tr>
            )}
            {rows.map((person) => (
              <tr key={person.id}>
                <td>
                  <div className="personCell">
                    <span className="initial">
                      <EmployeePhoto person={person} />
                    </span>
                    <span>
                      {person.name}
                      {person.id === adminId && ' (you)'}
                      <small>{person.email}</small>
                      {person.staffNumber && (
                        <small>{person.staffNumber}</small>
                      )}
                      {person.deletedAt ? (
                        <small>
                          Deleted{' '}
                          {new Date(person.deletedAt).toLocaleDateString(
                            'en-GB',
                          )}
                        </small>
                      ) : (
                        person.active === false && <small>Suspended</small>
                      )}
                    </span>
                  </div>
                </td>
                <td data-label="Username">{person.username || 'Email only'}</td>
                <td data-label="Department / team">
                  {person.department}
                  <small>{person.team}</small>
                </td>
                <td data-label="Branch">{person.branch}</td>
                <td data-label="Role">
                  <span className="employeeRole">{person.role}</span>
                </td>
                <td>
                  <div className="accountButtons">
                    {deleted ? (
                      <button
                        className="uiControl"
                        onClick={() => start(person, 'restore')}
                      >
                        <Undo2 size={14} />
                        Restore
                      </button>
                    ) : (
                      <>
                        <button
                          className="uiControl"
                          onClick={() => start(person, 'profile')}
                        >
                          <Pencil size={14} />
                          Edit info
                        </button>
                        <button
                          className="uiControl"
                          onClick={() => start(person, 'password')}
                        >
                          <KeyRound size={14} />
                          {person.id === adminId
                            ? 'Change password'
                            : 'Reset password'}
                        </button>
                        {person.canDelete && person.id !== adminId && (
                          <button
                            className="uiControl deleteEmployee"
                            onClick={() => start(person, 'delete')}
                          >
                            <Trash2 size={14} />
                            Delete
                          </button>
                        )}
                      </>
                    )}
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
  action,
  own,
  close,
  saved,
}: Edit & {
  own: boolean
  close: () => void
  saved: (message: string) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<string>()
  const [mode, setMode] = useState<PasswordMode>(
    own ? 'permanent' : 'temporary',
  )
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const stale =
    error.includes('Refresh the list') ||
    error.includes('Refresh the employee list')
  const profile = action === 'profile'
  const reset = action === 'password'
  const byMail = reset && mode === 'email'
  const emailBlock = person.active === false
    ? 'Email reset is unavailable while this account is suspended.'
    : person.email.toLowerCase().endsWith('.invalid')
      ? 'To send a reset link, add a working email address in Edit info.'
      : ''
  const submitLabel = profile
    ? 'Save changes'
    : action === 'delete'
      ? 'Delete employee'
      : action === 'restore'
        ? 'Restore employee'
        : own
          ? 'Change password'
          : byMail
            ? 'Send reset link'
            : mode === 'permanent'
              ? 'Set password'
              : 'Reset password'
  const title = profile
    ? 'Edit employee profile'
    : reset && !own
      ? 'Reset password'
      : submitLabel
  useEffect(() => {
    const current = dialog.current!
    current.showModal()
    return () => current.close()
  }, [])
  async function choosePhoto(file: File) {
    setError('')
    if (
      !['image/jpeg', 'image/png'].includes(file.type) ||
      file.size > 1024 * 1024 ||
      !file.size
    )
      return setError('Choose a JPG or PNG photo up to 1 MB.')
    setReading(true)
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      const test = new Image()
      test.src = data
      await test.decode()
      if (test.naturalWidth * test.naturalHeight > 16000000)
        return setError('Choose a photo up to 16 megapixels.')
      setPhoto(data)
    } catch {
      setError('Choose a valid JPG or PNG photo.')
    } finally {
      setReading(false)
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || reading || stale) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (reset && !byMail && fields.newPassword !== fields.confirm)
      return setError('The new passwords must match.')
    setError('')
    setBusy(true)
    try {
      const changes = profile
        ? {
            info: {
              name: fields.name,
              email: fields.email,
              username: fields.username,
              staffNumber: fields.staffNumber,
              workPhone: fields.workPhone,
              ...(photo === undefined
                ? {}
                : {
                    photo: photo.split(',')[1] || '',
                    photoId: person.photoId,
                  }),
            },
          }
        : reset && !byMail
          ? { newPassword: fields.newPassword, passwordMode: mode }
          : { action: byMail ? 'email' : action }
      const { temporary } = await api(
        'employees',
        {
          id: person.id,
          version: person.accountVersion,
          password: fields.adminPassword,
          ...changes,
        },
        'PUT',
      )
      await saved(
        profile
          ? 'Account details saved.'
          : action === 'delete'
            ? person.name + ' moved to Deleted. Sign-in has been disabled.'
            : action === 'restore'
              ? person.name + ' restored to the employee directory.'
              : byMail
                ? 'Reset email queued for ' + person.email + '.'
                : temporary
                  ? 'Temporary password set for ' +
                    person.name +
                    '. It expires in seven days.'
                  : own
                    ? 'Your password was changed.'
                    : 'Permanent password set for ' + person.name + '.',
      )
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <dialog
      className={'accountDialog' + (profile ? ' profileEdit' : '')}
      ref={dialog}
      aria-labelledby="accountHeading"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form onSubmit={submit}>
        <header>
          <h2 id="accountHeading">{title}</h2>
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
          <span className="initial">
            <EmployeePhoto person={person} preview={photo} />
          </span>
          <div>
            <strong>{person.name}</strong>
            <small>
              {person.email} · {person.role}
            </small>
            {profile && (
              <>
                <div className="photoActions">
                  <input
                    hidden
                    ref={upload}
                    type="file"
                    accept="image/png,image/jpeg"
                    aria-label="Employee photo"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file) void choosePhoto(file)
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy || reading}
                    className="uiControl"
                    onClick={() => upload.current?.click()}
                  >
                    <Camera size={14} />
                    {reading
                      ? 'Checking…'
                      : (photo ?? person.photoId)
                        ? 'Replace photo'
                        : 'Upload photo'}
                  </button>
                  {(photo ?? person.photoId) && (
                    <button
                      type="button"
                      disabled={busy || reading}
                      onClick={() => {
                        setPhoto('')
                        setError('')
                      }}
                    >
                      Remove photo
                    </button>
                  )}
                  {photo !== undefined && (
                    <button
                      type="button"
                      disabled={busy || reading}
                      onClick={() => {
                        setPhoto(undefined)
                        setError('')
                      }}
                    >
                      Undo
                    </button>
                  )}
                </div>
                <small>JPG or PNG, up to 1 MB</small>
              </>
            )}
          </div>
        </div>
        {profile ? (
          <>
            <div className="profileFields">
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
                Employee number
                <input
                  name="staffNumber"
                  defaultValue={person.staffNumber || ''}
                  maxLength={40}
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
                Work phone
                <input
                  type="tel"
                  name="workPhone"
                  defaultValue={person.workPhone || ''}
                  maxLength={32}
                />
              </label>
              <label>
                Username
                <input
                  name="username"
                  defaultValue={person.username}
                  readOnly={own}
                  maxLength={64}
                  placeholder="Blank for email only"
                />
              </label>
              <div className="accountUnit">
                <small>
                  {person.branch} · {person.department} · {person.team}
                </small>
                {person.manager && <small>Reports to {person.manager}</small>}
                {person.joined && <small>Joined {person.joined}</small>}
                {person.employment && person.employment !== 'Unspecified' && (
                  <small>{person.employment}</small>
                )}
              </div>
            </div>
            <small>
              {own && 'Your administrator username is fixed. '}Changing the
              email or username ends other sessions and cancels previous reset
              links.
            </small>
          </>
        ) : reset ? (
          <>
            {!own && (
              <label>
                Reset method
                <select
                  name="passwordMode"
                  value={mode}
                  disabled={busy}
                  onChange={(e) => {
                    setMode(e.target.value as PasswordMode)
                    setError('')
                  }}
                >
                  <option value="temporary">Set temporary password</option>
                  <option value="permanent">Set permanent password</option>
                  <option value="email" disabled={!!emailBlock}>
                    Email reset link
                  </option>
                </select>
                {emailBlock && <small>{emailBlock}</small>}
              </label>
            )}
            <small>
              {own
                ? 'This signs you out on other devices.'
                : byMail
                  ? 'Send a single-use link to ' +
                    person.email +
                    '. It expires in 30 minutes. The password stays unchanged until the employee uses it.'
                  : mode === 'temporary'
                    ? 'The employee will be signed out and must change this password at the next sign-in within seven days. Share it privately.'
                    : 'The employee will be signed out. They can use this password without a required change at the next sign-in.'}
            </small>
            {!byMail && (
              <div key={mode} className="passwordFields">
                <label>
                  {own
                    ? 'New password'
                    : mode === 'temporary'
                      ? 'Temporary password'
                      : 'Permanent password'}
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
              </div>
            )}
          </>
        ) : action === 'delete' ? (
          <p>
            Move {person.name} to Deleted? This ends all sessions, cancels
            outstanding sign-in links and blocks access. Their records,
            assignments and history will be kept. You can restore the account
            later.
          </p>
        ) : (
          <p>
            Return {person.name} to Employees with the previous password, role
            and access status? Previously suspended accounts will stay
            suspended.
          </p>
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
          {stale ? (
            <button
              className="primary"
              type="button"
              onClick={() =>
                void saved('Reopen the employee to review the latest details.')
              }
            >
              Refresh list
            </button>
          ) : (
            <button className="primary" disabled={busy || reading}>
              {busy ? 'Saving…' : submitLabel}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  )
}
