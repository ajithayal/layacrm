import type { CSSProperties } from 'react'
import {
  CirclePause,
  Clock3,
  LogIn,
  LogOut,
  MapPin,
  Play,
  Timer,
} from 'lucide-react'
import './attendance-widget.css'

type Action = 'Punch in' | 'Punch out' | 'Break' | 'Resume'

export type AttendanceWidgetProps = {
  now: number
  status: string
  location?: string
  started?: number
  ended?: number
  worked: number
  target: number
  breakTime: number
  duration: (ms: number) => string
  actions: readonly string[]
  busy: boolean
  gps: boolean
  workMode: string
  modes: string[]
  setWorkMode: (mode: string) => void
  punch: (kind: Action, manual?: boolean) => Promise<void>
}

const clock = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const date = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

function Timestamp({ value }: { value?: number }) {
  return value === undefined ? (
    <span aria-label="No punch recorded">--:--:--</span>
  ) : (
    <time
      dateTime={new Date(value).toISOString()}
      title={date.format(value) + ', ' + clock.format(value) + ' IST'}
    >
      {clock.format(value)}
    </time>
  )
}

export function AttendanceWidget({
  now,
  status,
  location,
  started,
  ended,
  worked,
  target,
  breakTime,
  duration,
  actions,
  busy,
  gps,
  workMode,
  modes,
  setWorkMode,
  punch,
}: AttendanceWidgetProps) {
  const percent = target ? Math.min(100, (worked / target) * 100) : 0
  const outside = location && location !== 'Office'
  const targetText = duration(target)
  const achieved = target > 0 && worked >= target
  const can = (action: Action) => !busy && actions.includes(action)
  const manualPunch = actions.includes('Punch out')
    ? 'Punch out'
    : actions.includes('Punch in')
      ? 'Punch in'
      : undefined
  const gpsRequired =
    gps &&
    (actions.includes('Punch in')
      ? workMode === 'Office'
      : location === 'Office')
  return (
    <section
      className="card essToday attendanceWidget"
      id="ess-attendance"
      aria-labelledby="ess-today-title"
    >
      <div className="attHeading">
        <h3 id="ess-today-title">
          <Timer size={20} aria-hidden="true" /> Today’s attendance
        </h3>
        <div className="attStatus" data-status={status} role="status">
          <span>Attendance status</span>
          <strong>{status}</strong>
        </div>
      </div>
      <p className="attDate">
        {new Date(now).toLocaleDateString('en-IN', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          timeZone: 'Asia/Kolkata',
        })}
      </p>
      <div className="attBody">
        <div className="attChart">
          <div
            className="mDial attDial"
            title={'Progress toward ' + targetText + ' working hours'}
            style={{ '--att-angle': percent * 3.6 + 'deg' } as CSSProperties}
            data-achieved={achieved}
          >
            <div className="attDialCenter">
              <Clock3 size={20} aria-hidden="true" />
              <strong
                className="attElapsed"
                role="timer"
                aria-label="Working time"
              >
                {duration(worked)}
              </strong>
              <span>{Math.floor(percent)}% complete</span>
            </div>
          </div>
          <progress
            id="ess-progress"
            className="attVisuallyHidden"
            aria-label="Daily working hours target"
            value={Math.min(worked, target)}
            max={target || 1}
          />
          <div className="attTarget">
            Daily target <strong>{targetText}</strong>
          </div>
        </div>
        <div className="attDetails">
          <dl className="attStats">
            <div>
              <dt>Check in</dt>
              <dd>
                <Timestamp value={started} />
              </dd>
            </div>
            <div>
              <dt>Check out</dt>
              <dd>
                <Timestamp value={ended} />
              </dd>
            </div>
            <div>
              <dt>{achieved ? 'Overtime' : 'Remaining hours'}</dt>
              <dd
                role="timer"
                aria-label={achieved ? 'Overtime' : 'Remaining hours'}
              >
                {duration(achieved ? worked - target : target - worked)}
              </dd>
            </div>
            <div>
              <dt>Break time</dt>
              <dd>{duration(breakTime)}</dd>
            </div>
          </dl>
          <div className="attLocation">
            <MapPin size={19} aria-hidden="true" />
            <div>
              <span>Working location</span>
              <strong>
                {outside ? 'Out of Office' : location || 'No recorded shift'}
              </strong>
              {outside && location !== 'Out of Office' && (
                <small>{location}</small>
              )}
            </div>
            {actions.includes('Punch in') && modes.length > 0 && (
              <label>
                Work location for check-in
                <select
                  value={workMode}
                  onChange={(event) => setWorkMode(event.target.value)}
                >
                  <option>Office</option>
                  {modes.map((mode) => (
                    <option key={mode}>{mode}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="attActions">
            <button
              type="button"
              className="attPunchIn"
              disabled={!can('Punch in')}
              onClick={() => void punch('Punch in')}
            >
              <LogIn size={17} aria-hidden="true" /> Punch in
            </button>
            <button
              type="button"
              className="attPunchOut"
              disabled={!can('Punch out')}
              onClick={() => void punch('Punch out')}
            >
              <LogOut size={17} aria-hidden="true" /> Punch out
            </button>
            {actions.includes('Break') && (
              <button
                type="button"
                disabled={!can('Break')}
                onClick={() => void punch('Break')}
              >
                <CirclePause size={17} aria-hidden="true" /> Break
              </button>
            )}
            {actions.includes('Resume') && (
              <button
                type="button"
                disabled={!can('Resume')}
                onClick={() => void punch('Resume')}
              >
                <Play size={17} aria-hidden="true" /> Resume
              </button>
            )}
          </div>
          {gpsRequired && (
            <p className="attGps">
              Office punches use GPS to verify the approved work location.
            </p>
          )}
          {gpsRequired && manualPunch && (
            <button
              className="exportLink"
              type="button"
              disabled={busy}
              onClick={() => void punch(manualPunch, true)}
            >
              Request manual {manualPunch.toLowerCase()}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
