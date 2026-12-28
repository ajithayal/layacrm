import { useEffect, useState, useRef } from 'react'
import { api } from './main'
import './assetFlow.css'
import {
  ServiceDashboard,
  type DeskOptions,
  type Repair,
} from './ServiceDashboard'

type Policy = {
  version: number
  domains: string
  retention: number
  publish: boolean
  labels: boolean
  onboarding: boolean
  purge: boolean
  simulation: boolean
  google: boolean
  microsoft: boolean
  issueNotifications: boolean
  events: boolean
  approvalSubject: string
  approvalBody: string
}
type Governance = {
  policy: Policy
  dispatch: boolean
  configured: string[]
  redirect: string
  lab: boolean
  service?: string
  allowSetup: boolean
  mail: {
    event: string
    ref: string
    subject?: string
    senderId?: number
    attempts: number
    at: string
    actor: string
    status: string
    reason?: string
    due?: number
    sender: string
    recipient: string
  }[]
  events: { action: string; at: string }[]
}
function usePanel<T>(path: string) {
  const [info, set] = useState<T>(),
    [busy, lock] = useState(false),
    [msg, say] = useState(''),
    [error, fail] = useState('')
  async function load() {
    set(await api(path))
  }
  useEffect(() => {
    load().catch((e) => fail(e.message))
  }, [path])
  async function save(
    body: object,
    method = 'POST',
    endpoint = path,
    notice = 'Saved',
  ) {
    if (busy) return
    lock(true)
    fail('')
    say('')
    try {
      await api(endpoint, body, method)
      await load()
      say(notice)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  const alerts = (
    <>
      {error && <p role="alert">{error}</p>}
      {msg && <p role="status">{msg}</p>}
      {!info && !error && <p>Loading…</p>}
    </>
  )
  return {
    info,
    busy,
    save,
    alerts,
    reload: async () => {
      lock(true)
      fail('')
      say('')
      try {
        await load()
      } catch (e) {
        fail((e as Error).message)
      } finally {
        lock(false)
      }
    },
  }
}

export function Governance({
  tab,
  branding,
  roles,
}: {
  tab: string
  branding: () => void
  roles?: () => void
}) {
  const { info, busy, save, alerts } = usePanel<Governance>('governance')
  const config = info?.policy
  const flags =
    tab === 'Mail Setup'
      ? {
          simulation: 'Test mode',
          events: 'Manager approval notifications',
          issueNotifications: 'Asset issue notifications',
          google: 'Gmail',
          microsoft: 'Microsoft 365',
        }
      : {
          onboarding: 'Team laptop requests and manager review',
          publish: 'Allow authorized form publishing',
          labels: 'Allow authorized label publishing',
          purge: 'Allow MD permanent removal after retention',
        }
  return (
    <section className="card flow">
      {tab === 'Asset Governance' && (
        <div className="hwBar">
          <button onClick={branding}>Manage company branding</button>
          {roles && <button onClick={roles}>Manage role permissions</button>}
        </div>
      )}
      {alerts}
      {config &&
        (tab === 'Audit' ? (
          info.events.length ? (
            info.events.map((x, i) => (
              <p key={i}>
                {new Date(x.at).toLocaleString()} · {x.action}
              </p>
            ))
          ) : (
            <p>No governance changes recorded.</p>
          )
        ) : tab === 'Delivery Monitor' ? (
          <>
            <h3>Business notifications</h3>
            <p>
              {info.policy.simulation
                ? 'Test mode. Only simulated delivery is available.'
                : info.dispatch
                  ? 'Business mail processing enabled.'
                  : 'Dispatch is disabled. Valid events stay queued.'}
            </p>
            {!info.mail.length && <p>No business deliveries recorded.</p>}
            {info.mail.map((x, i) => (
              <article key={i}>
                <b>
                  {x.event} · {x.status}
                </b>
                <p>
                  {x.actor} · {x.sender || 'No connected sender'} →{' '}
                  {x.recipient || 'Unverified recipient'}
                </p>
                {x.subject && <p>{x.subject}</p>}
                <p>
                  Attempt {x.attempts || 1}
                  {x.reason && x.reason !== x.status ? ' · ' + x.reason : ''}
                  {x.due
                    ? ' · Next retry ' + new Date(x.due * 1000).toLocaleString()
                    : ''}
                </p>
                {x.status === 'Delivery uncertain' && (
                  <p role="alert">
                    Check the sender’s Sent folder before taking further action.
                    Automatic retries stopped.
                  </p>
                )}
                <small>{new Date(x.at).toLocaleString()}</small>
                {x.senderId &&
                  x.attempts < 4 &&
                  [
                    'Disconnected',
                    'Reconnect required',
                    'Policy blocked',
                  ].includes(x.status) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        save(
                          { ref: x.ref },
                          'POST',
                          'governance/retry',
                          'Event rechecked',
                        )
                      }
                    >
                      Retry with original sender
                    </button>
                  )}
              </article>
            ))}
          </>
        ) : (
          <form
            key={tab + config.version}
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const changes = Object.fromEntries(
                Object.keys(flags).map((k) => [k, f.has(k)]),
              )
              save(
                {
                  ...config,
                  ...changes,
                  approvalSubject:
                    f.get('approvalSubject') ?? config.approvalSubject,
                  approvalBody: f.get('approvalBody') ?? config.approvalBody,
                  domains: f.get('domains') ?? config.domains,
                  retention: Number(f.get('retention') ?? config.retention),
                },
                'PUT',
                'governance',
                'Policy saved',
              )
            }}
          >
            <h3>
              {tab} · v{config.version}
            </h3>
            {tab === 'Mail Setup' ? (
              <>
                <label>
                  Allowed work email domains
                  <input
                    name="domains"
                    placeholder="example.org"
                    defaultValue={config.domains}
                  />
                </label>
                <label>
                  Approval subject
                  <input
                    name="approvalSubject"
                    required
                    maxLength={140}
                    defaultValue={config.approvalSubject}
                  />
                </label>
                <label>
                  Approval message
                  <textarea
                    name="approvalBody"
                    required
                    maxLength={1500}
                    defaultValue={config.approvalBody}
                  />
                </label>
                <p>Use {'{reference}'} for the request number.</p>
                <p>
                  Simulation is available only for disposable test users.
                  Outside test mode, sending requires a separately enabled mail
                  processor. Business mail cannot use the activation sender.
                </p>
              </>
            ) : (
              <>
                <p>
                  Team Leaders and Coordinators need their reporting manager’s
                  approval. Managers send requests directly to the Asset
                  Manager.
                </p>
                <label>
                  Minimum retention in days
                  <input
                    type="number"
                    min={30}
                    max={3650}
                    name="retention"
                    defaultValue={config.retention}
                    required
                  />
                </label>
              </>
            )}
            {Object.entries(flags).map(([k, v]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  name={k}
                  defaultChecked={Boolean(config[k as keyof Policy])}
                />{' '}
                {v}
              </label>
            ))}
            <button className="primary" disabled={busy}>
              Save policy
            </button>
          </form>
        ))}
      {info && tab === 'Mail Setup' && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            const body = Object.fromEntries(new FormData(form))
            form.reset()
            save(body, 'PUT', 'governance/provider', 'Application saved')
          }}
        >
          <h3>Delegated applications</h3>
          <p>Registered providers · {info.configured.join(', ') || 'None'}</p>
          {info.allowSetup && location.protocol === 'https:' ? (
            <>
              <p>Redirect URI · {info.redirect}</p>
              <label>
                Provider
                <select name="provider">
                  <option>Microsoft 365</option>
                  <option>Gmail</option>
                </select>
              </label>
              <label>
                Application ID
                <input required minLength={5} maxLength={512} name="clientId" />
              </label>
              <label>
                Application secret
                <input
                  autoComplete="new-password"
                  required
                  minLength={5}
                  maxLength={2048}
                  type="password"
                  name="secret"
                />
              </label>
              <button disabled={busy}>Save application</button>
            </>
          ) : (
            <p>
              Application registration requires an HTTPS workspace outside the
              test database.
            </p>
          )}
        </form>
      )}
      {info && tab === 'Mail Setup' && (
        <section>
          <h3>Service mailbox</h3>
          <p>
            Device issue messages use a dedicated service account. Approval
            messages always use the approving manager.
          </p>
          {info.service ? (
            <>
              <p>{info.service}</p>
              <button
                disabled={busy}
                onClick={() =>
                  save({ connect: false }, 'POST', 'governance/service')
                }
              >
                Disconnect service mailbox
              </button>
            </>
          ) : info.lab && info.policy.simulation && info.policy.google ? (
            <button
              disabled={busy}
              onClick={() =>
                save({ connect: true }, 'POST', 'governance/service')
              }
            >
              Simulate service mailbox
            </button>
          ) : info.allowSetup &&
            !info.policy.simulation &&
            info.configured.length > 0 &&
            location.protocol === 'https:' ? (
            <ConnectMailbox email="" providers={info.configured} system />
          ) : (
            <p>Service mailbox disconnected.</p>
          )}
        </section>
      )}
    </section>
  )
}

type Contact = {
  profile: {
    email?: string
    provider?: string
    issueNotifications?: boolean
    notifications: boolean
    simulated?: boolean
  }
  providers: string[]
  simulation: boolean
  lab: boolean
}
export function ContactPanel({ email }: { email: string }) {
  const { info, busy, alerts, save } = usePanel<Contact>('work-mail')
  return (
    <div className="flow">
      {alerts}
      {info && (
        <>
          <h3>Contact</h3>
          <p>Sign-in email · {email}</p>
          <p>Work email · {info.profile.email || 'Unverified'}</p>
          <h3>Connected Mailbox</h3>
          {info.profile.provider ? (
            <>
              <p>
                {info.profile.provider} ·{' '}
                {info.profile.simulated ? 'Simulated' : 'Verified'}
              </p>
              <button
                disabled={busy}
                onClick={() => save({ action: 'disconnect' })}
              >
                Disconnect mailbox
              </button>
            </>
          ) : (
            <>
              <p>
                Disconnected. Approval messages will not be sent from a
                substitute address.
              </p>
              {info.lab && info.simulation ? (
                info.providers.map((provider) => (
                  <button
                    key={provider}
                    disabled={busy}
                    onClick={() =>
                      save({ action: 'simulate', email, provider })
                    }
                  >
                    Simulate {provider}
                  </button>
                ))
              ) : !info.lab &&
                !info.simulation &&
                location.protocol === 'https:' &&
                info.providers.length ? (
                <ConnectMailbox
                  providers={info.providers}
                  email={info.profile.email || email}
                />
              ) : (
                <p>
                  Delegated authorization requires an enabled provider and HTTPS
                  outside test mode.
                </p>
              )}
            </>
          )}
          <h3>Notification Preferences</h3>
          <label>
            <input
              type="checkbox"
              checked={info.profile.notifications}
              disabled={busy}
              onChange={(e) =>
                save({ action: 'preferences', notifications: e.target.checked })
              }
            />{' '}
            Approval notifications
          </label>
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={info.profile.issueNotifications ?? true}
              onChange={(e) =>
                save({
                  action: 'issuePreferences',
                  issueNotifications: e.target.checked,
                })
              }
            />{' '}
            Asset issue notifications
          </label>
        </>
      )}
    </div>
  )
}
type Request = {
  id: string
  version: number
  name: string
  summary: string
  status: string
  reason: string
  mine: boolean
}
export function TeamRequests() {
  const { info, busy, save, alerts } = usePanel<{
    people: { name: string; id: number }[]
    route: string
    rows: Request[]
  }>('assets/team')
  return (
    <div className="flow">
      {alerts}
      {info && (
        <>
          {info.route ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                save(
                  {
                    beneficiary: Number(f.get('employee')),
                    summary: f.get('summary'),
                  },
                  'POST',
                  'assets/team',
                  'Request submitted',
                )
              }}
            >
              <h3>New employee laptop</h3>
              <label>
                Beneficiary
                <select name="employee" required>
                  <option value="">Choose employee</option>
                  {info.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Business reason
                <input name="summary" minLength={3} maxLength={500} required />
              </label>
              <p>Next · {info.route}</p>
              <button className="primary" disabled={busy}>
                Request laptop
              </button>
            </form>
          ) : (
            <p role="alert">No responsible manager is assigned. Contact HR.</p>
          )}
          {info.rows.map((x) => (
            <article key={x.id}>
              <b>
                {x.name} · {x.status}
              </b>
              <p>{x.summary}</p>
              {x.reason && <p>{x.reason}</p>}
              {!x.mine && x.status === 'Pending' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    save(
                      {
                        reason: new FormData(e.currentTarget).get('reason'),
                        version: x.version,
                        approve:
                          (
                            e.nativeEvent as SubmitEvent
                          ).submitter?.getAttribute('value') === 'yes',
                      },
                      'POST',
                      'assets/team/' + x.id,
                      'Decision saved',
                    )
                  }}
                >
                  <label>
                    Decision reason
                    <input name="reason" required minLength={2} />
                  </label>
                  <button disabled={busy} value="yes" className="primary">
                    Approve laptop
                  </button>{' '}
                  <button disabled={busy} value="no">
                    Reject laptop
                  </button>
                </form>
              )}
            </article>
          ))}
        </>
      )}
    </div>
  )
}
export function Repairs({ dashboard }: { dashboard?: DeskOptions }) {
  const { info, alerts, busy, save, reload } = usePanel<Repair[]>(
    'assets/repair-queue',
  )
  if (dashboard)
    return (
      <>
        {alerts}
        {info && (
          <ServiceDashboard
            options={dashboard}
            tickets={info}
            reload={reload}
            busy={busy}
            render={(r) => (
              <RepairRow
                key={r.id}
                r={r}
                busy={busy}
                save={save}
                editable={dashboard.edit}
              />
            )}
          />
        )}
      </>
    )
  return (
    <section className="card flow">
      <h3>Internal repairs · {info?.length ?? '…'}</h3>
      {alerts}
      {info?.length === 0 && <p>No internal repairs.</p>}
      {info?.map((r) => (
        <RepairRow key={r.id} r={r} busy={busy} save={save} editable />
      ))}
    </section>
  )
}
function RepairRow({
  r,
  busy,
  save,
  editable,
}: {
  r: Repair
  busy: boolean
  save: (body: object) => Promise<void>
  editable: boolean
}) {
  const status = r.details.state || 'New'
  const next: Record<string, string> = {
    New: 'Start',
    Assigned: 'Start',
    Approved: 'Start',
    Reopened: 'Start',
    'In progress': 'Resolve',
    Resolved: 'Close',
    'Waiting for user': 'Start',
  }
  return (
    <article key={r.id}>
      <strong>
        {r.tag} · {r.name} · {status}
      </strong>
      <p>{r.summary}</p>
      {r.details.messages?.map((m, i) => (
        <p key={i}>
          {m.actor} · {m.message}
        </p>
      ))}
      {editable && !['Closed', 'Rejected'].includes(status) && (
        <form
          key={r.details.version}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            save({
              id: r.id,
              version: r.details.version,
              action: f.get('action'),
              message: f.get('message'),
            })
          }}
        >
          <label>
            Ticket action
            <select name="action">
              {next[status] && <option>{next[status]}</option>}
              <option>Reply</option>
              {status === 'In progress' && <option>Wait for user</option>}
            </select>
          </label>
          <label>
            Public reply
            <input name="message" required maxLength={2000} />
          </label>
          <button className="primary" disabled={busy}>
            Update repair
          </button>
        </form>
      )}
    </article>
  )
}

export function FlowDialog({
  name,
  close,
  children,
}: {
  name: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="card flowDialog"
      onCancel={close}
      aria-label={name}
    >
      <div className="row">
        <h2>{name}</h2>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
      {children}
    </dialog>
  )
}

function ConnectMailbox({
  system = false,
  providers,
  email,
}: {
  system?: boolean
  providers: string[]
  email: string
}) {
  const [notice, fail] = useState(''),
    [busy, lock] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        lock(true)
        try {
          const { url } = await api('work-mail/connect', {
            system,
            ...Object.fromEntries(new FormData(e.currentTarget)),
          })
          location.assign(url)
        } catch (err) {
          fail((err as Error).message)
          lock(false)
        }
      }}
    >
      <label>
        Work email
        <input
          type="email"
          name="email"
          defaultValue={email}
          required
          maxLength={254}
        />
      </label>
      <label>
        Mailbox provider
        <select name="provider">
          {providers.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <button disabled={busy}>Connect and verify</button>
      {notice && <p role="alert">{notice}</p>}
    </form>
  )
}

export function MailboxResult() {
  const [text, set] = useState('Verifying your work mailbox…')
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    history.replaceState(null, '', '/mail/callback')
    const code = params.get('code'),
      state = params.get('state')
    if (!code || !state) {
      set('Connection cancelled. Reopen your profile to connect.')
      return
    }
    api('work-mail/complete', { code, state })
      .then(() => set('Work mailbox verified.'))
      .catch(() =>
        set(
          'Mailbox verification failed. Sign in and try again with the same work email.',
        ),
      )
  }, [])
  return (
    <main className="content">
      <section className="card">
        <h1>Connected Mailbox</h1>
        <p role="status">{text}</p>
        <a href="/">Return to workspace</a>
      </section>
    </main>
  )
}
