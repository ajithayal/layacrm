import { useState, useEffect } from 'react'
import { api, type Workspace } from './main'
export type Entry = {
  id: string
  kind: string
  title: string
  author: string
  mine: boolean
  detail: string
  created: string
  extension: string
  day: string
  project: string
  amount: number | null
  recipients: number[]
}
type Space = {
  events: {
    kind: 'Birthday' | 'Anniversary'
    day: string
    name: string
    years: number | null
  }[]
  entries: Entry[]
  people: { id: number; name: string }[]
}
const path = 'mobile/manage/space'
export const fileUrl = (r: Entry) => '/api/v1/' + path + '/' + r.id
export function useSpace(enabled = true, poll = false) {
  const [space, set] = useState<Space>()
  const [error, fail] = useState('')
  const [revision, refresh] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const c = new AbortController()
    const load = () =>
      api(path, undefined, 'GET', c.signal)
        .then((v) => {
          set(v)
          fail('')
        })
        .catch((e) => {
          if (!c.signal.aborted) fail(e.message)
        })
    void load()
    const interval = poll
      ? window.setInterval(() => {
          if (!document.hidden) void load()
        }, 12000)
      : undefined
    return () => {
      clearInterval(interval)
      c.abort()
    }
  }, [enabled, poll, revision])
  return { space, error, reload: () => refresh((v) => v + 1) }
}
const publish = [
  'Announcement',
  'HR policy',
  'Company policy',
  'Company document',
  'Knowledge article',
  'Employee document',
  'Form 16',
  'Performance review',
]
const meetings = ['Team meeting', 'Project meeting', 'Meeting']
const chat = ['Team chat', 'Project chat', 'Direct message', 'File']
const projects = [
  'Project',
  'Assignment',
  'Milestone',
  'Progress',
  'Timesheet',
  'Project document',
]
const pages: Record<string, string[]> = {
  'My Projects': ['Project', 'Assignment'],
  'Assigned Projects': ['Assignment'],
  'Project Milestones': ['Milestone'],
  'Project Timesheets': ['Timesheet'],
  'Work Progress': ['Progress'],
  'Project Documents': ['Project document'],
  'Project Activity History': projects,
  'Project Updates': projects,
  'Project Timesheet Report': ['Timesheet'],
  'Knowledge Base': ['Knowledge article'],
  'My Chats': chat,
  'Team Chat': ['Team chat'],
  'Project Group Chat': ['Project chat'],
  'Direct Messages': ['Direct message'],
  'File Sharing': ['File'],
  Announcements: ['Announcement'],
  'Company Announcements': ['Announcement'],
  'Meeting Invitations': meetings,
  'Employee Documents': ['Employee document', 'Personal document'],
  'HR Policies': ['HR policy'],
  'Performance Appraisal': ['Appraisal', 'Performance review'],
  'Performance Report': ['Appraisal', 'Performance review'],
  'Tax Declaration': ['Tax declaration'],
  'Form 16': ['Form 16'],
  'Bank Account Details': ['Bank'],
  'Bank Details': ['Bank'],
  'Emergency Contacts': ['Emergency contact'],
  'Education Details': ['Education'],
  'Experience Details': ['Experience'],
  'KYC Documents': ['KYC'],
  'My Documents': ['Personal document', 'Employee document', 'KYC'],
  'Profile Photo': ['Photo'],
  Birthday: ['Birthday'],
  'Team Meetings': ['Team meeting'],
  'Project Meetings': ['Project meeting'],
  'Meeting Schedule': meetings,
  'Meeting History': meetings,
  'Upcoming Events': meetings,
  'My Calendar': meetings,
  'Company Policies': ['Company policy'],
  'Company Documents': ['Company document'],
  'Notification Preferences': ['Notifications'],
  'Language Preferences': ['Language'],
  'All Notifications': [
    'Announcement',
    ...meetings,
    ...chat,
    'Assignment',
    'Performance review',
    'Employee document',
    'Form 16',
  ],
}
const choices: Record<string, string[]> = {
  Language: ['en-IN', 'ta-IN', 'hi-IN'],
  Notifications: ['All', 'Meetings only', 'Muted'],
}
const hints: Record<string, string> = {
  Bank: 'Bank name and last four digits only',
  'Emergency contact': 'Contact name',
  Experience: 'Employer and job title',
  Education: 'Course and institution',
  Appraisal: 'Review period and goal',
  'Tax declaration': 'Financial year and declaration type',
  'Direct message': 'Message',
  'Team chat': 'Message',
  'Project chat': 'Message',
  Project: 'Project name',
  Timesheet: 'Work performed',
  Progress: 'Progress update',
  Photo: 'Photo label',
  Milestone: 'Milestone name',
}
export function EmployeeSpace({
  label,
  data,
}: {
  label: string
  data?: Workspace
}) {
  const admin = !data
  const { space, error, reload } = useSpace(true, true)
  const [selected, select] = useState(publish[0])
  const kinds = admin ? publish : pages[label] || []
  const kind = admin ? selected : kinds[0]
  const [message, tell] = useState('')
  const [issue, fail] = useState('')
  const [busy, lock] = useState(false)
  const [search, find] = useState('')
  const entries = space?.entries || []
  const locale = entries.find((e) => e.kind === 'Language')?.title || 'en-IN'
  const pref = entries.find((e) => e.kind === 'Notifications')?.title || 'All'
  const formatter = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  })
  const calendar = [
    'Upcoming Events',
    'My Calendar',
    'Meeting Schedule',
    'Meeting Invitations',
    'Meeting History',
  ].includes(label)
  const write =
    admin ||
    (!publish.includes(kind) &&
      !['Project', 'Assignment', 'Progress'].includes(kind) &&
      ![
        'Project Activity History',
        'Project Updates',
        'Project Timesheet Report',
        'Performance Report',
        'Meeting Invitations',
        'Meeting History',
        'Upcoming Events',
        'My Calendar',
        'All Notifications',
      ].includes(label))
  const meeting = meetings.includes(kind)
  const project = [
    'Project chat',
    'Project meeting',
    'Milestone',
    'Progress',
    'Project document',
    'Timesheet',
  ].includes(kind)
  const file = [
    'File',
    'Project document',
    'Photo',
    'Personal document',
    'KYC',
    'Form 16',
    'Employee document',
    'Company document',
  ].includes(kind)
  const recipient = admin
    ? publish.indexOf(kind) >= 5
    : chat.includes(kind) || meeting
  const many = !admin && !['Direct message', 'File'].includes(kind)
  const needRecipient = recipient && kind !== 'Meeting'
  const rows = entries.filter((r) => {
    if (!(admin ? r.kind === kind : kinds.includes(r.kind))) return false
    if (
      label === 'All Notifications' &&
      (r.mine ||
        pref === 'Muted' ||
        (pref === 'Meetings only' && !meetings.includes(r.kind)))
    )
      return false
    if (label === 'Meeting Invitations' && r.mine) return false
    if (
      calendar &&
      label !== 'My Calendar' &&
      Date.parse(r.day) < Date.now() !== (label === 'Meeting History')
    )
      return false
    return [r.title, r.author, r.project, r.detail]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase())
  })
  if (calendar)
    rows.sort(
      (a, b) =>
        (label === 'Meeting History' ? -1 : 1) * a.day.localeCompare(b.day),
    )
  const own = data?.records.filter((r) => r.owner === data.user.id) || []
  const register = own.filter((r) => r.kind === 'Projects')
  const names = Array.from(
    new Set([
      ...register.map((r) => r.title),
      ...entries
        .filter((r) => ['Project', 'Assignment'].includes(r.kind))
        .map((r) => r.title),
    ]),
  )
  const report = label === 'Project Timesheet Report'
  const taskDates = [
    'My Calendar',
    'Upcoming Events',
    'All Notifications',
  ].includes(label)
  const send = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    lock(true)
    tell('')
    fail('')
    const form = e.currentTarget,
      f = new FormData(form)
    try {
      const payload: Record<string, unknown> = {
        kind,
        title:
          kind === 'Birthday'
            ? f.get('month') + '-' + f.get('date')
            : String(f.get('title')).trim(),
        detail: f.get('detail') || '',
        project: f.get('project') || '',
        day: f.get('day') || '',
        recipients: f.getAll('recipient').map(Number),
      }
      if (meeting) payload.day = payload.day + ':00+05:30'
      if (f.has('amount')) payload.amount = Number(f.get('amount'))
      if (file) {
        const upload = f.get('file') as File
        if (upload.size > 1048576) throw Error('Choose a file up to 1 MB.')
        payload.extension =
          upload.type === 'image/jpeg'
            ? 'jpg'
            : upload.type === 'image/png'
              ? 'png'
              : 'pdf'
        payload.file = await new Promise<string>((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(String(r.result).split(',')[1])
          r.onerror = () => reject(Error('Cannot read file.'))
          r.readAsDataURL(upload)
        })
      }
      await api(path, payload)
      form.reset()
      tell(
        admin
          ? 'Published.'
          : recipient && f.has('recipient')
            ? 'Sent.'
            : 'Saved.',
      )
      reload()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      lock(false)
    }
  }
  return (
    <section className="card employeeDesk empSpace">
      <h2>{label}</h2>
      {admin && (
        <label>
          Publish to employee portal
          <select
            value={selected}
            onChange={(e) => {
              select(e.target.value)
              tell('')
              fail('')
            }}
          >
            {publish.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      )}
      {(issue || error) && <p role="alert">{issue || error}</p>}
      {message && <p role="status">{message}</p>}
      {!space && !error && <p>Loading…</p>}
      {space && (
        <>
          {[
            'My Projects',
            'Assigned Projects',
            'Project Updates',
            'Work Progress',
          ].includes(label) &&
            register.map((r) => (
              <div key={r.id} className="line">
                {r.title} · {r.stage} · {r.due}
              </div>
            ))}
          {data?.stages.Projects && label === 'My Projects' && (
            <a href="#Projects">Open authorized project register</a>
          )}
          {taskDates &&
            (label !== 'All Notifications' || pref === 'All') &&
            own
              .filter(
                (r) =>
                  r.kind === 'Tasks' &&
                  r.due &&
                  r.stage !== 'Done' &&
                  (label !== 'Upcoming Events' ||
                    r.due >= new Date().toISOString().slice(0, 10)),
              )
              .map((r) => (
                <div key={r.id} className="line">
                  {r.due} · {r.title}
                </div>
              ))}
          {label === 'All Notifications' && <p>Feed preference · {pref}</p>}
          {write && (
            <form key={kind} onSubmit={send}>
              <small>
                {kind === 'Birthday'
                  ? 'Your name and birthday will appear on your team dashboard for 30 days leading up to the event. Remove the entry to stop sharing.'
                  : admin
                    ? recipient
                      ? 'Only the selected employee can receive this item.'
                      : 'Visible to all active employees in this workspace.'
                    : recipient
                      ? 'Only selected teammates receive a copy. Times are in IST.'
                      : kind === 'Language'
                        ? 'Select the date and time language for employee records.'
                        : kind === 'Notifications'
                          ? 'Choose which updates appear in All Notifications.'
                          : kind === 'Appraisal'
                            ? 'Private self-assessment. Reviews issued by your administrator appear below.'
                            : kind === 'Tax declaration'
                              ? 'Private declaration for your records. This does not change payroll.'
                              : 'Private to your account.'}
              </small>
              {recipient && (
                <fieldset>
                  <legend>{many ? 'Participants' : 'Recipient'}</legend>
                  {!space.people.length && <p>No eligible recipients.</p>}
                  {many ? (
                    space.people.map((p) => (
                      <label className="participant" key={p.id}>
                        <input type="checkbox" name="recipient" value={p.id} />
                        {p.name}
                      </label>
                    ))
                  ) : (
                    <select required name="recipient">
                      <option value="">Choose recipient</option>
                      {space.people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </fieldset>
              )}
              {project && (
                <label>
                  Project
                  <input
                    name="project"
                    list="myProjects"
                    required
                    maxLength={150}
                  />
                  <datalist id="myProjects">
                    {names.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </datalist>
                </label>
              )}
              {kind === 'Birthday' ? (
                <div className="birthFields">
                  <label>
                    Month
                    <select
                      name="month"
                      required
                      defaultValue={rows[0]?.title.slice(0, 2) || ''}
                    >
                      <option value="">Month</option>
                      {Array.from({ length: 12 }, (_, i) => (
                        <option key={i} value={String(i + 1).padStart(2, '0')}>
                          {new Date(2000, i, 1).toLocaleString(locale, {
                            month: 'long',
                          })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Day
                    <select
                      name="date"
                      required
                      defaultValue={rows[0]?.title.slice(3) || ''}
                    >
                      <option value="">Day</option>
                      {Array.from({ length: 31 }, (_, i) => (
                        <option key={i} value={String(i + 1).padStart(2, '0')}>
                          {i + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : choices[kind] ? (
                <label>
                  {kind}
                  <select
                    name="title"
                    defaultValue={entries.find((r) => r.kind === kind)?.title}
                  >
                    {choices[kind].map((o) => (
                      <option key={o} value={o}>
                        {(
                          {
                            'en-IN': 'English',
                            'ta-IN': 'தமிழ்',
                            'hi-IN': 'हिन्दी',
                          } as Record<string, string>
                        )[o] || o}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label>
                  {hints[kind] || 'Title'}
                  <input name="title" required maxLength={150} />
                </label>
              )}
              {!choices[kind] &&
                kind !== 'Birthday' &&
                kind !== 'Photo' &&
                kind !== 'Bank' && (
                  <label>
                    {kind === 'Emergency contact'
                      ? 'Phone and relationship'
                      : 'Details'}
                    <textarea
                      name="detail"
                      maxLength={3000}
                      required={[
                        'Emergency contact',
                        'Appraisal',
                        'Tax declaration',
                        'Knowledge article',
                        'Company policy',
                        'HR policy',
                        'Education',
                        'Experience',
                      ].includes(kind)}
                    />
                  </label>
                )}
              {(meeting ||
                ['Timesheet', 'Milestone', 'Assignment', 'Project'].includes(
                  kind,
                )) && (
                <label>
                  {meeting
                    ? 'Start (IST)'
                    : kind === 'Timesheet'
                      ? 'Work date'
                      : 'Due date'}
                  <input
                    type={meeting ? 'datetime-local' : 'date'}
                    name="day"
                    required={kind !== 'Project' && kind !== 'Assignment'}
                  />
                </label>
              )}
              {['Progress', 'Timesheet'].includes(kind) && (
                <label>
                  {kind === 'Progress' ? 'Completed (%)' : 'Minutes worked'}
                  <input
                    type="number"
                    name="amount"
                    min={kind === 'Progress' ? 0 : 1}
                    max={kind === 'Progress' ? 100 : 1440}
                    required
                  />
                </label>
              )}
              {file && (
                <label>
                  Attachment · up to 1 MB
                  <input
                    name="file"
                    type="file"
                    required
                    accept={
                      kind === 'Photo'
                        ? 'image/png,image/jpeg'
                        : 'image/png,image/jpeg,application/pdf'
                    }
                  />
                </label>
              )}
              <button
                className="primary"
                disabled={busy || (needRecipient && !space.people.length)}
              >
                {kind === 'Birthday'
                  ? 'Share birthday with my team'
                  : admin
                    ? 'Publish'
                    : recipient
                      ? 'Send / schedule'
                      : choices[kind]
                        ? 'Save preference'
                        : 'Save ' + kind.toLowerCase()}
              </button>
            </form>
          )}
          {report && (
            <h3>
              Total ·{' '}
              {(rows.reduce((n, r) => n + Number(r.amount), 0) / 60).toFixed(2)}{' '}
              hours
            </h3>
          )}
          <label>
            Search {label.toLowerCase()}
            <input
              type="search"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          {!rows.length && <p>No matching portal entries.</p>}
          {rows.map((r) => (
            <article key={r.id}>
              <small>
                {r.kind} · {r.author} · {formatter.format(new Date(r.created))}
              </small>
              <h3>
                {r.project && r.project + ' · '}
                {r.kind === 'Birthday'
                  ? new Date(
                      '2000-' + r.title + 'T12:00:00',
                    ).toLocaleDateString(locale, {
                      day: 'numeric',
                      month: 'long',
                    })
                  : r.title}{' '}
                {r.amount !== null &&
                  String(r.amount) + (r.kind === 'Progress' ? '%' : ' min')}
              </h3>
              {r.day && (
                <b>
                  {meetings.includes(r.kind)
                    ? formatter.format(new Date(r.day))
                    : r.day}
                </b>
              )}
              <p>{r.detail}</p>
              {r.recipients.length > 0 && (
                <p>
                  To ·{' '}
                  {r.recipients
                    .map(
                      (id) =>
                        space.people.find((p) => p.id === id)?.name ||
                        (id === data?.user.id ? 'You' : 'Participant'),
                    )
                    .join(', ')}
                </p>
              )}
              {r.extension &&
                (r.kind === 'Photo' ? (
                  <img width="80" src={fileUrl(r)} alt="Your profile" />
                ) : (
                  <a className="exportLink" href={fileUrl(r)}>
                    Download {r.extension.toUpperCase()}
                  </a>
                ))}
              {r.mine &&
                !['Project', 'Assignment', 'Progress'].includes(r.kind) && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (
                        !confirm(
                          'Remove this entry for everyone who can see it?',
                        )
                      )
                        return
                      try {
                        await api(path + '/' + r.id, undefined, 'DELETE')
                        tell('Removed.')
                        reload()
                      } catch (e) {
                        fail((e as Error).message)
                      }
                    }}
                  >
                    Remove
                  </button>
                )}
            </article>
          ))}
        </>
      )}
    </section>
  )
}

export function StaffInbox({ data }: { data: Workspace }) {
  const [label, set] = useState('My Chats')
  return (
    <div className="staffInbox">
      <label>
        Employee communications
        <select value={label} onChange={(event) => set(event.target.value)}>
          {[
            'My Chats',
            'Direct Messages',
            'Team Chat',
            'Project Group Chat',
            'File Sharing',
            'My Calendar',
            'Team Meetings',
            'Project Meetings',
            'My Documents',
            'Form 16',
            'Assigned Projects',
            'Company Announcements',
            'Knowledge Base',
            'HR Policies',
            'Company Documents',
            'Company Policies',
            'Performance Report',
          ].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </label>
      <EmployeeSpace key={label} label={label} data={data} />
    </div>
  )
}
