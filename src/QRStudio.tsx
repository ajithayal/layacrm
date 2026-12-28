import { useEffect, useRef, useState } from 'react'
import { api, type Workspace } from './main'
import { qrChoices, defaultQR } from './assetQR'
import type { Settings } from './labels'
import './qr-studio.css'

const fields: Record<string, string> = {
  tag: 'Asset ID',
  ...qrChoices,
  custodian: 'Assigned employee',
  employeeId: 'Employee ID',
  purchaseDate: 'Purchase date',
  price: 'Purchase cost',
  vendor: 'Vendor',
  invoice: 'Invoice number',
  amc: 'AMC details',
  repairs: 'Repair history',
  issues: 'Issue history',
  returns: 'Return history',
  accessories: 'Accessories',
  software: 'Operating system',
  licenses: 'Linked license products',
  tickets: 'Support tickets',
  updated: 'Last activity',
  custom: 'Configured fields',
}
export function ScanFields({
  settings,
  selection,
  change,
}: {
  settings: Settings
  selection?: string[] | null
  change: (v: string[]) => void
}) {
  const chosen =
    selection ?? settings.scanFields ?? settings.qrFields ?? defaultQR
  return (
    <fieldset className="qrChoices">
      <legend>QR scan information</legend>
      <p>
        Anyone can read the asset ID and selected public details on new labels.
        Fields marked “CRM only” require sign-in and permission. Empty values are omitted.
        Reprint existing stickers to update them.
      </p>
      <div>
        {Object.entries(fields).map(([key, name]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={key === 'tag' || chosen.includes(key)}
              disabled={key === 'tag'}
              onChange={(e) =>
                change(
                  e.target.checked
                    ? [...chosen, key]
                    : chosen.filter((x) => x !== key),
                )
              }
            />
            {name}{key !== 'tag' && !Object.hasOwn(qrChoices, key) ? ' (CRM only)' : ''}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
export function QRScanner({
  data,
  token = '',
}: {
  data: Workspace
  token?: string
}) {
  const video = useRef<HTMLVideoElement>(null),
    generation = useRef(0),
    request = useRef(0)
  const [active, setActive] = useState(false),
    [value, setValue] = useState(''),
    [msg, say] = useState(''),
    [result, show] = useState<{
      key?: string
      id: number
      fields: Record<string, string>
    }>()
  function stop() {
    generation.current++
    const v = video.current
    if (v) {
      ;(v.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop())
      v.srcObject = null
    }
    setActive(false)
  }
  async function lookup(input: string, method: string) {
    stop()
    show(undefined)
    const seq = ++request.current
    say('Looking up asset…')
    try {
      const v = await api('me/asset-scan', { value: input.trim(), method })
      if (seq === request.current) {
        show(v)
        say('')
      }
    } catch (e) {
      if (seq === request.current) say((e as Error).message)
    }
  }
  useEffect(() => {
    if (token) void lookup('#scan/' + token, 'Link')
    const v = video.current
    return () => {
      generation.current++
      request.current++
      ;(v?.srcObject as MediaStream | null)
        ?.getTracks()
        .forEach((t) => t.stop())
    }
  }, [token])
  async function read(image: CanvasImageSource, w: number, h: number) {
    const c = document.createElement('canvas'),
      ratio = Math.min(1, 1400 / Math.max(w, h))
    c.width = w * ratio
    c.height = h * ratio
    const ctx = c.getContext('2d')!
    ctx.drawImage(image, 0, 0, c.width, c.height)
    const decode = (await import('jsqr')).default
    return decode(
      ctx.getImageData(0, 0, c.width, c.height).data,
      c.width,
      c.height,
    )?.data
  }
  async function start() {
    stop()
    show(undefined)
    const g = generation.current
    say('')
    setActive(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      })
      if (g !== generation.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const v = video.current!
      v.srcObject = stream
      await v.play()
      while (g === generation.current) {
        const code =
          v.videoWidth && (await read(v, v.videoWidth, v.videoHeight))
        if (g !== generation.current) return
        if (code) {
          await lookup(code, 'Camera')
          return
        }
        await new Promise((r) => setTimeout(r, 240))
      }
    } catch {
      if (g === generation.current) {
        stop()
        say(
          'Camera unavailable. Allow camera access on HTTPS or localhost, or use an image or asset ID.',
        )
      }
    }
  }
  const row = data.records.find(
    (r) => r.id === result?.id && r.kind === 'IT assets',
  )
  return (
    <section className="apCard qrScanner">
      <h2>QR Scanner</h2>
      <form
        className="apButtons"
        onSubmit={(e) => {
          e.preventDefault()
          void lookup(value, 'Keyboard / USB')
          setValue('')
        }}
      >
        <label>
          Asset ID or USB scanner
          <input
            required
            value={value}
            placeholder="Scan or enter asset ID"
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <button className="primary">Look up</button>
        <button type="button" onClick={active ? stop : start}>
          {active ? 'Stop camera' : 'Use camera'}
        </button>
        <label>
          Scan image
          <input
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              e.target.value = ''
              stop()
              show(undefined)
              try {
                const img = await createImageBitmap(file)
                const code = await read(img, img.width, img.height)
                img.close()
                if (!code) throw Error()
                await lookup(code, 'Image')
              } catch {
                say('No readable QR code. Try a closer image.')
              }
            }}
          />
        </label>
      </form>
      <video
        ref={video}
        muted
        playsInline
        hidden={!active}
        style={{ maxWidth: '100%' }}
      />
      <p role="status">{msg}</p>
      {result && (
        <>
          <h3>{data.company?.display}</h3>
          <div className="apGrid">
            {Object.entries(result.fields).map(([k, v]) => (
              <div key={k} className="apValue">
                <small>{fields[k]}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="apButtons">
            {row && result.key && (
              <>
                <a href={'#asset/' + result.key}>View asset & history</a>
                {row.actions.includes('Export') && row.qrToken !== '' && (
                  <a href={'#it/qr/qr-print-center?device=' + row.id}>
                    Print QR
                  </a>
                )}
                {row.actions.includes('Edit') && (
                  <a href={'#asset/' + result.key + '?edit=1'}>Update asset</a>
                )}
              </>
            )}
            {data.personalAssets && (
              <>
                <a href="#personal-assets/my-assigned-assets">My assets</a>
                <a href="#personal-assets/support-tickets">Support tickets</a>
                <a href="#personal-assets/asset-repair-request">Report issue</a>
                <a href="#personal-assets/asset-replacement-request">
                  Request replacement
                </a>
                <a href="#personal-assets/request-new-asset">
                  Request equipment
                </a>
                <a href="#personal-assets/asset-return-request">
                  Request return
                </a>
              </>
            )}
          </div>
        </>
      )}
    </section>
  )
}
export function QRHistory({ rows }: { rows: Workspace['records'] }) {
  const [events, set] = useState<any[]>([]),
    [error, say] = useState('')
  useEffect(() => {
    api('assets/qr/events')
      .then(set)
      .catch((e) => say(e.message))
  }, [])
  return (
    <section className="apCard">
      <h2>Scan and assignment history</h2>
      {error ||
        (!events.length ? (
          'No activity yet.'
        ) : (
          <div className="qrScroll">
            <table>
              <thead>
                <tr>
                  {[
                    'When',
                    'Asset',
                    'User ID',
                    'Action',
                    'Method',
                    'Version',
                    'Result',
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {events.map((v, i) => (
                  <tr key={i}>
                    <td>{new Date(v.at).toLocaleString()}</td>
                    <td>
                      {String(
                        rows.find((r) => r.id === v.record)?.asset?.tag || '—',
                      )}
                    </td>
                    <td>{v.actor}</td>
                    <td>{v.action}</td>
                    <td>{v.method}</td>
                    <td>{v.revision}</td>
                    <td>{v.result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  )
}
