import { useState, useEffect } from 'react'
import { api, type Workspace } from './main'

type Request = {
  id: string
  status: string
  at: string
  kind: string
  category?: string
  requester?: string
  reserved?: number
  tag?: string
  branch?: string
  name?: string
  summary: string
  details?: { tag?: string; condition?: string }
}
export function Handover({
  rows,
  status,
  refresh,
}: {
  status?: string
  rows?: Workspace['records']
  refresh?: () => Promise<void>
}) {
  const [list, set] = useState<Request[]>([]),
    [error, fail] = useState(''),
    [busy, lock] = useState(false)
  const stock = rows?.filter(
    (row) =>
      row.stage === 'In stock' &&
      row.asset?.mode === 'Device' &&
      row.asset.tag &&
      row.actions.includes('Assign') &&
      row.actions.includes('Edit'),
  )
  const request =
    status === 'Approved'
      ? new URLSearchParams(location.hash.split('?')[1]).get('request')
      : null
  const path = rows ? 'assets/handover/queue' : 'mobile/history'
  async function load(signal?: AbortSignal) {
    try {
      const items: Request[] = await api(path, undefined, undefined, signal)
      if (!signal?.aborted)
        set(
          items.filter(
            (x) =>
              (rows &&
                (!status ||
                  x.status ===
                    (status === 'Requests' ? 'Approved' : status))) ||
              (!rows &&
                x.kind === 'Request New Asset' &&
                ['Issued', 'Acknowledged'].includes(x.status)),
          ),
        )
    } catch (e) {
      if (!signal?.aborted) fail((e as Error).message)
    }
  }
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [path, status])
  return (
    <section className="card">
      <h3>
        {rows
          ? status === 'Requests'
            ? 'Ready for issue'
            : status === 'Issued'
              ? 'Awaiting acknowledgement'
              : status === 'Acknowledged'
                ? 'Acknowledged handovers'
                : 'Issue & handover'
          : 'My handovers'}
      </h3>
      {error && <p role="alert">{error}</p>}
      {!list.length && !error && <p>No handovers to show.</p>}
      {request && (
        <button
          className="exportLink"
          onClick={() => (location.hash = 'it/issue/issue')}
        >
          Show all approved requests
        </button>
      )}
      {request && list.length > 0 && !list.some((r) => r.id === request) && (
        <p>This request is no longer waiting for issue.</p>
      )}
      {list
        .filter((r) => !request || request === r.id)
        .map((r) => (
          <article className="card" key={r.id}>
            <strong>
              {r.name || r.details?.tag} · {r.status}
            </strong>
            <p>{r.summary}</p>
            {r.requester && <p>Requested by {r.requester}</p>}
            <small>
              {r.branch} {r.tag} {r.details?.condition} ·{' '}
              {new Date(r.at).toLocaleDateString()}
            </small>
            {status === 'Requests' ? (
              <button
                className="exportLink"
                onClick={() =>
                  (location.hash = 'it/issue/issue?request=' + r.id)
                }
              >
                Issue device
              </button>
            ) : (
              (rows ? r.status === 'Approved' : r.status === 'Issued') && (
                <form
                  className="ticketForm"
                  onSubmit={async (e) => {
                    e.preventDefault()
                    const fields = new FormData(e.currentTarget)
                    const chosen = stock?.find(
                      (x) => x.id === Number(fields.get('device')),
                    )
                    if (rows && !chosen) return fail('Choose a stock device.')
                    const action = (
                      e.nativeEvent as SubmitEvent
                    ).submitter?.getAttribute('value')
                    lock(true)
                    fail('')
                    try {
                      if (
                        chosen &&
                        (action === 'reserve' || action === 'release')
                      ) {
                        await api('assets/handover/' + r.id + '/reserve', {
                          device: chosen.id,
                          version: chosen.version,
                          release: action === 'release',
                        })
                      } else
                        await api(
                          (rows ? 'assets/handover/' : 'mobile/receipt/') +
                            r.id,
                          chosen
                            ? {
                                device: chosen.id,
                                version: chosen.version,
                                condition: fields.get('condition'),
                              }
                            : {},
                        )
                      await load()
                      await refresh?.()
                    } catch (e) {
                      fail((e as Error).message)
                    } finally {
                      lock(false)
                    }
                  }}
                >
                  {rows ? (
                    <>
                      <label>
                        {r.reserved ? 'Reserved device' : 'Available device'}
                        <select
                          required
                          name="device"
                          key={r.reserved || 0}
                          defaultValue={r.reserved || ''}
                        >
                          <option value="">Choose stock</option>
                          {stock
                            ?.filter(
                              (x) =>
                                (r.reserved
                                  ? x.id === r.reserved
                                  : !x.reserved) &&
                                (!r.category || x.asset?.type === r.category),
                            )
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.asset?.tag} · {x.title} · {x.branch}
                              </option>
                            ))}
                        </select>
                      </label>
                      <button
                        type="submit"
                        disabled={busy}
                        formNoValidate
                        value={r.reserved ? 'release' : 'reserve'}
                      >
                        {r.reserved ? 'Release stock' : 'Reserve stock'}
                      </button>
                      <label>
                        Condition at handover
                        <input name="condition" maxLength={160} required />
                      </label>
                    </>
                  ) : (
                    <label>
                      <input type="checkbox" required /> I received this asset
                      in the recorded condition.
                    </label>
                  )}
                  <button
                    disabled={busy || (!!rows && !stock?.length)}
                    className="primary"
                  >
                    {rows ? 'Issue device' : 'Confirm receipt'}
                  </button>
                </form>
              )
            )}
          </article>
        ))}
    </section>
  )
}

export function ReviewRoute() {
  const [reviewers, set] =
    useState<{ id: number; name: string; mapped: boolean }[]>()
  const [error, fail] = useState('')
  useEffect(() => {
    const c = new AbortController()
    api('mobile/assets/approvers', undefined, undefined, c.signal)
      .then(set)
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message)
      })
    return () => c.abort()
  }, [])
  return (
    <label>
      Approval route
      <select required name="approver" defaultValue="">
        <option value="">Choose a route</option>
        <option value="direct">Direct to IT · administrator review</option>
        {reviewers?.map((r) => (
          <option key={r.id} value={r.id}>
            {r.mapped ? 'Reporting manager' : 'Manager approval'} · {r.name}
          </option>
        ))}
      </select>
      {error && <small role="alert">{error}</small>}
      {!reviewers?.length && reviewers && (
        <small>No eligible manager in your reporting scope.</small>
      )}
    </label>
  )
}

export function AssetDecisions({ status }: { status: string }) {
  const [rows, set] = useState<Request[]>(),
    [error, fail] = useState('')
  useEffect(() => {
    const c = new AbortController()
    api('assets/requests/history', undefined, undefined, c.signal)
      .then(set)
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message)
      })
    return () => c.abort()
  }, [])
  const visible = rows?.filter(
    (row) =>
      status === 'Approval History' ||
      (status === 'Approved'
        ? row.status !== 'Rejected'
        : row.status === 'Rejected'),
  )
  return (
    <section className="card">
      <h3>My asset decisions</h3>
      {error ? (
        <p role="alert">{error}</p>
      ) : !visible ? (
        <p>Loading decisions�</p>
      ) : !visible.length ? (
        <p>No matching decisions.</p>
      ) : (
        visible.map((row) => (
          <article key={row.id} className="card">
            <strong>
              {row.name} � {row.status}
            </strong>
            <p>{row.summary}</p>
            <small>Requested {new Date(row.at).toLocaleString()}</small>
          </article>
        ))
      )}
    </section>
  )
}

export function AssetReviews() {
  const [pending, set] = useState<Request[]>([]),
    [error, fail] = useState(''),
    [busy, lock] = useState(false)
  useEffect(() => {
    const c = new AbortController()
    api('assets/requests/pending', undefined, undefined, c.signal)
      .then(set)
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message)
      })
    return () => c.abort()
  }, [])
  return (
    <section>
      <h3>Asset approvals</h3>
      {error && <p role="alert">{error}</p>}
      {!pending.length && !error && <p>No requests awaiting your approval.</p>}
      {pending.map((r) => (
        <form
          className="card ticketForm"
          key={r.id}
          onSubmit={async (e) => {
            e.preventDefault()
            const fields = new FormData(e.currentTarget)
            lock(true)
            fail('')
            try {
              await api(
                'assets/requests/' + r.id + '/decision',
                Object.fromEntries(fields),
              )
              set((items) => items.filter((x) => x.id !== r.id))
            } catch (e) {
              fail((e as Error).message)
            } finally {
              lock(false)
            }
          }}
        >
          <strong>
            {r.name} · {new Date(r.at).toLocaleDateString()}
          </strong>
          <p>{r.summary}</p>
          <label>
            Decision
            <select name="result" required defaultValue="">
              <option value="">Choose decision</option>
              <option>Approved</option>
              <option>Rejected</option>
            </select>
          </label>
          <label>
            Reason
            <textarea required name="reason" maxLength={500} />
          </label>
          <button className="primary" disabled={busy}>
            Record decision
          </button>
        </form>
      ))}
    </section>
  )
}
