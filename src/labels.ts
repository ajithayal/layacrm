import { assetText, type QRField } from './assetQR'
import QRCode from 'qrcode'
import JsBarcode from 'jsbarcode'
import { api } from './main'
import type { Workspace } from './main'
export type AssetRow = Workspace['records'][number]
export const categories: Record<string, [number, number, string, string]> = {
  Laptop: [50, 25, 'Branded', 'cpu ram ssd hdd os mouse bag lan wlan'],
  Desktop: [60, 30, 'Corporate', 'cpu ram ssd hdd os mouse lan wlan'],
  Server: [
    75,
    35,
    'Rack',
    'cpu ram ssd hdd os raid power lan physicalIp ip login',
  ],
  Mouse: [20, 20, 'Micro', 'interface sensor dpi battery'],
  Keyboard: [40, 15, 'Horizontal', 'interface layout keys battery'],
  Monitor: [50, 25, 'Horizontal', 'screen resolution refresh ports'],
  Printer: [
    60,
    30,
    'Corporate',
    'technology speed cartridge duplex interface ip lan',
  ],
  Switch: [50, 20, 'Rack', 'ports speed poe managed ip lan'],
  Router: [40, 25, 'Corporate', 'ports wan speed wifi ip lan wlan'],
  Firewall: [
    50,
    25,
    'Corporate',
    'ports throughput firmware subscription ip lan',
  ],
  NAS: [75, 35, 'Rack', 'cpu ram bays hdd ssd raid lan ip'],
  UPS: [75, 40, 'Industrial', 'capacity battery runtime power voltage'],
  'CCTV Camera': [
    30,
    20,
    'Compact',
    'resolution lens night storage poe ip lan',
  ],
  'Access Point': [40, 25, 'Category', 'wifi frequency poe throughput ip lan'],
  'Mobile Phone': [25, 15, 'Micro', 'os screen ram storage wlan'],
  Tablet: [40, 25, 'Compact', 'cpu os screen ram storage wlan'],
  Rack: [100, 50, 'Rack', 'rackUnits dimensions capacity'],
  Furniture: [60, 30, 'Corporate', 'material dimensions'],
  'Other Equipment': [50, 25, 'Custom', 'specification'],
}
export function family(type: string) {
  const aliases: Record<string, string> = {
    'Network Switch': 'Switch',
    Printers: 'Printer',
    'Access Points': 'Access Point',
    "CCTV Cam's": 'CCTV Camera',
    'Storage / NAS': 'NAS',
    'Wall mounted TV': 'Monitor',
    IFPDisplay: 'Monitor',
  }
  return Object.hasOwn(categories, type)
    ? type
    : Object.hasOwn(aliases, type)
      ? aliases[type]
      : /rack/i.test(type)
        ? 'Rack'
        : 'Other Equipment'
}
export const designs = [
  'Corporate',
  'Branded',
  'Micro',
  'Horizontal',
  'Vertical',
  'Industrial',
  'Rack',
  'Category',
  'Thermal',
  'Compact',
  'Custom',
]
export type Label = {
  description?: string
  category?: string
  revision?: number
  uid?: string
  archived?: boolean
  createdBy?: number
  createdAt?: string
  updatedAt?: string
  scanFields?: string[] | null
  align?: 'start' | 'middle' | 'end'
  italic?: boolean
  custom?: string
  design: string
  width: number
  height: number
  qr: number
  ink: string
  bg: string
  font: string
  size: number
  border: string
  logoWidth?: number
  logoHeight?: number
  logoFit?: 'meet' | 'slice'
  centerLogo?: boolean
  locked?: string[]
  logo: string
  visible: string[]
  positions: Record<string, [number, number]>
}
export type Settings = {
  scanFields?: string[] | null
  columns?: number
  rows?: number
  sheetWidth?: number
  sheetHeight?: number
  qrFields?: QRField[]
  version: number
  templates: Record<string, Label>
  defaults: Record<string, string>
  fields: Record<string, string[]>
  auto: boolean
  printer: string
  paper: 'A4' | 'Label' | 'A5' | 'Custom'
  gap: number
  margin: number
}
export type Job = {
  id: string
  ids: number[]
  copies: number
  printer: string
  paper: string
  status: string
  at: string
  user: number
  test: boolean
}
export type Config = {
  settings: Settings
  admin: boolean
  printers: string[]
  jobs: Job[]
  draft: boolean
  base: string
}
export const baseSettings: Settings = {
  version: 0,
  templates: {},
  defaults: {},
  fields: {},
  auto: false,
  printer: 'Browser',
  paper: 'Label',
  gap: 3,
  margin: 8,
}
export async function config(): Promise<Config> {
  const c = await api('assets/config')
  return { ...c, settings: { ...baseSettings, ...c.settings } }
}
export type Sticker = {
  companyLogo?: string
  key: string
  url: string
  values?: Record<string, string>
  information?: string
  tag: string
  serial: string
  category: string
  support: string
  org: string
  label: Label
  id: number
}
export function link(base: string, slug: string, key: string) {
  return (
    (/^https:\/\//i.test(base) ? base : location.origin) +
    '/org/' +
    encodeURIComponent(slug) +
    '/login#scan/' +
    key
  )
}
export function preset(
  type: string,
  s?: Settings,
  design?: string,
  width?: number,
  height?: number,
): Label {
  const [w, h, builtin] = categories[family(type)]
  const name = design || s?.defaults[type] || builtin
  const saved = s?.templates[name]
  if (saved && !saved.archived && typeof saved === 'object')
    return structuredClone(saved)
  const vertical = name === 'Vertical'
  const W = width || (vertical ? Math.min(w, h) : w),
    H = height || (vertical ? Math.max(w, h) : h)
  const compact = W <= H * 1.25
  const q = Math.max(
    11.8,
    Math.round(
      Math.min(
        H - (compact ? 5 : 2),
        W * (compact ? 0.85 : 0.54),
        name === 'Micro' ? 17 : 33,
      ) * 10,
    ) / 10,
  )
  const x = compact ? 1 : q + 1.7
  const size = Math.max(
    1.2,
    Math.min(3.8, Math.round(Math.min(W - x, H) * 0.117 * 10) / 10),
  )
  const top = compact ? q + 1.6 : H * 0.14
  const visible = ['tag']
  if (H - top > size * 2.7 && name !== 'Micro') visible.push('org')
  if (H - top > size * 4 && name !== 'Micro')
    visible.push(name === 'Rack' ? 'serial' : 'category')
  if (['Industrial', 'Rack'].includes(name) && H - top > size * 5.7)
    visible.push('barcode')
  const palette = ['#174993', '#235642', '#853772', '#90421d']
  const ink =
    name === 'Category'
      ? palette[type.length % 4]
      : name === 'Branded'
        ? '#142c52'
        : name === 'Rack'
          ? '#163c55'
          : '#101520'
  const pos: Label['positions'] = {
    qr: [compact ? (W - q) / 2 : 0.8, compact ? 0.6 : (H - q) / 2],
    org: [x, top],
    tag: [x, top + (visible.includes('org') ? size * 1.3 : 0)],
    category: [x, top + size * 2.75],
    serial: [x, top + size * 2.75],
    support: [x, top + size * 4],
    barcode: [x, H * 0.72],
    logo: [W - Math.min(8, W * 0.18) - 1, 1],
  }
  if (name === 'Horizontal' && !compact) {
    pos.qr = [W - q - 0.8, (H - q) / 2]
    for (const k of ['tag', 'org', 'category', 'serial']) pos[k][0] = 1
  }
  return {
    design: name,
    width: W,
    height: H,
    qr: q,
    size,
    ink: name === 'Thermal' ? '#000000' : ink,
    bg:
      name === 'Industrial'
        ? '#fff1a8'
        : name === 'Category'
          ? '#f3f7fe'
          : '#ffffff',
    font: ['Rack', 'Thermal', 'Industrial'].includes(name)
      ? 'monospace'
      : 'Arial',
    border:
      name === 'Industrial' ? 'double' : name === 'Micro' ? 'none' : 'solid',
    visible,
    positions: pos,
    logo: '',
  }
}
export function deviceLabel(
  type: string,
  settings: Settings,
  imported: boolean,
) {
  const label = preset(type, settings)
  if (
    !imported ||
    settings.templates[label.design] ||
    !['Laptop', 'Desktop'].includes(type)
  )
    return label
  // Reserve a full-width strip below the QR quiet zone for Code 128.
  label.qr = label.height - 8
  label.positions.qr = [0.8, 0.8]
  label.positions.barcode = [2, label.height - 6]
  label.visible = ['tag', 'org', 'category', 'barcode']
  return label
}

// Keep the authenticated link for Open, but encode only public asset fields.
export function withDetails(s: Sticker, settings: Settings): Sticker {
  return {
    ...s,
    information: assetText(
      s.label.scanFields ?? settings.scanFields ?? settings.qrFields,
      {
        ...s.values,
        tag: s.tag,
        org: s.org,
        type: s.category,
        serial: s.serial,
      },
    ),
  }
}
export function forRow(
  r: AssetRow,
  data: Workspace,
  c: Config,
  profile?: any,
): Sticker {
  const a = r.asset,
    category = String(a?.type || 'Other Equipment'),
    key = r.assetKey || ''
  return withDetails(
    {
      id: r.id,
      companyLogo: data.company?.logo,
      key: r.qrToken ?? key,
      url: link(c.base, data.company!.slug, r.qrToken ?? key),
      values: { ...a, ...profile?.facts, title: r.title, stage: r.stage },
      tag: String(a?.tag || r.title),
      org: data.company!.display,
      serial: String(a?.serial || ''),
      category,
      support: profile?.facts?.support || '',
      label: profile?.label || deviceLabel(category, c.settings, !!r.sheet),
    },
    c.settings,
  )
}
const esc = (t: string) =>
  String(t)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
const cache = new Map<string, { path: string; count: number }>()
export function matrix(url: string, branded = false) {
  const level = branded ? 'H' : 'M'
  const key = level + url
  let value = cache.get(key)
  if (!value) {
    const m = QRCode.create(url, { errorCorrectionLevel: level }).modules
    let path = ''
    for (let y = 0; y < m.size; y++)
      for (let x = 0; x < m.size; x++)
        if (m.get(y, x)) path += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'
    value = { path, count: m.size + 8 }
    if (cache.size > 500) cache.clear()
    cache.set(key, value)
  }
  return value
}
export function stickerLogo(s: Sticker) {
  const image = s.label.logo || s.companyLogo || ''
  return /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(image)
    ? image
    : ''
}
export function readable(s: Sticker) {
  const l = s.label,
    [x, y] = l.positions.qr
  if (!s.key) return 'Register a QR link before printing.'
  if (
    l.width < 12 ||
    l.height < 12 ||
    l.width > 200 ||
    l.height > 280 ||
    l.size < 1 ||
    l.size > 12
  )
    return 'Check dimensions and font size.'
  if (s.url.endsWith('#scan/')) return 'This scan token is revoked.'
  if (l.centerLogo && !stickerLogo(s))
    return 'Upload an organization logo or disable the center logo.'
  const modules = matrix(s.information ?? s.url, l.centerLogo).count
  if (l.qr / modules < 0.25)
    return 'Increase QR size to at least ' + Math.ceil(modules * 0.25) + ' mm.'
  if (x < 0 || y < 0 || x + l.qr > l.width + 0.01 || y + l.qr > l.height + 0.01)
    return 'Move or resize the QR code to fit the label.'
  return ''
}
const frame = (w: number, h: number, body: string) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="' +
  w +
  'mm" height="' +
  h +
  'mm" viewBox="0 0 ' +
  w +
  ' ' +
  h +
  '">' +
  body +
  '</svg>'
export function arrange(l: Label): Label {
  const wide = l.width >= l.height * 1.35
  const keys = [
    'custom',
    'logo',
    'org',
    'tag',
    ...l.visible.filter(
      (k) => !['logo', 'org', 'custom', 'tag', 'barcode'].includes(k),
    ),
    'barcode',
  ].filter((k) => l.visible.includes(k))
  const qr = Math.max(
    10,
    Math.min(
      l.height - 2,
      l.width - 2,
      wide ? l.width * 0.47 : l.height * 0.58,
    ),
  )
  const x = wide ? qr + 2 : 1,
    top = wide ? 1 : qr + 1.5
  const step = (l.height - top - 1) / Math.max(1, keys.length)
  const positions: Label['positions'] = {
    ...l.positions,
    qr: [wide ? 1 : (l.width - qr) / 2, wide ? (l.height - qr) / 2 : 1],
  }
  keys.forEach((k, i) => (positions[k] = [x, top + i * step]))
  return {
    ...l,
    positions,
    qr,
    size: Math.max(1, Math.min(step * 0.65, 3)),
    logoWidth: Math.max(1, l.width - x - 1),
    logoHeight: step * 0.9,
  }
}
export function svg(s: Sticker) {
  const l = s.label
  const w = l.width,
    h = l.height,
    q = matrix(s.information ?? s.url, l.centerLogo),
    [qx, qy] = l.positions.qr
  let body = '<rect width="100%" height="100%" fill="' + esc(l.bg) + '"/>'
  if (l.border !== 'none')
    body +=
      '<rect x=".22" y=".22" width="' +
      (w - 0.44) +
      '" height="' +
      (h - 0.44) +
      '" rx=".5" fill="none" stroke="' +
      esc(l.ink) +
      '" stroke-width="' +
      (l.border === 'double' ? 0.42 : 0.18) +
      '" ' +
      (l.border === 'dashed' ? 'stroke-dasharray="1 0.6"' : '') +
      '/>'
  const values: Record<string, string> = {
    ...s.values,
    custom: l.custom || '',
    icon: '◆',
    tag: s.tag,
    serial: s.serial || '—',
    category: s.category,
    support: s.support,
    org: s.org,
  }
  for (const key of l.visible) {
    const position = l.positions[key]
    if (!position) continue
    const [x, y] = position
    const room = Math.max(1, (x < qx && y < qy + l.qr ? qx : w) - x - 0.8)
    const below = l.visible
      .map((k) => l.positions[k])
      .filter((p) => p && p[1] > y && Math.abs(p[0] - x) < room)
      .map((p) => p[1] - y)
    const space = Math.max(0.1, Math.min(h - y - 0.4, ...below))
    let el =
      key === 'line'
        ? '<path d="M0 0h' +
          room +
          '" stroke="' +
          esc(l.ink) +
          '" stroke-width=".2"/>'
        : ''
    if (key === 'logo' && l.logo.startsWith('data:image/'))
      el =
        '<image href="' +
        esc(l.logo) +
        '" width="' +
        Math.max(0, Math.min(w - x, l.logoWidth || Math.min(8, w * 0.18))) +
        '" preserveAspectRatio="xMidYMid ' +
        (l.logoFit === 'slice' ? 'slice' : 'meet') +
        '" height="' +
        Math.max(0, Math.min(h - y, l.logoHeight || Math.min(5, h * 0.2))) +
        '"/>'
    if (key === 'barcode' && s.tag && /^[ -~]+$/.test(s.tag)) {
      const bar = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      JsBarcode(bar, s.tag, {
        format: 'CODE128',
        displayValue: false,
        margin: 0,
        height: 32,
        width: 1,
      })
      const bw = bar.getAttribute('width')?.replace('px', '') || '180'
      el =
        '<svg viewBox="0 0 ' +
        bw +
        ' 32" width="' +
        room +
        '" height="' +
        Math.min(h * 0.2, space * 0.88) +
        '" preserveAspectRatio="none">' +
        bar.innerHTML +
        '</svg>'
    }
    if (values[key]) {
      const size = Math.min(
        l.size * (key === 'tag' ? 1.12 : 0.88),
        space * 0.78,
        room / (String(values[key]).length * 0.72),
      )
      el =
        '<text font-style="' +
        (l.italic ? 'italic' : 'normal') +
        '" text-anchor="' +
        (l.align || 'start') +
        '" x="' +
        (l.align === 'middle' ? room / 2 : l.align === 'end' ? room : 0) +
        '" y="' +
        size +
        '" font-family="' +
        esc(l.font) +
        '" font-size="' +
        size +
        '" font-weight="' +
        (key === 'tag' ? 700 : 500) +
        '" fill="' +
        esc(l.ink) +
        '">' +
        esc(String(values[key])) +
        '</text>'
    }
    body +=
      '<g data-part="' +
      esc(key) +
      '" transform="translate(' +
      x +
      ' ' +
      y +
      ')">' +
      el +
      '</g>'
  }
  // Draw the QR last, with a four-module white quiet zone independent of the design.
  body +=
    '<g data-part="qr" transform="translate(' +
    qx +
    ' ' +
    qy +
    ') scale(' +
    l.qr / q.count +
    ')"><rect width="' +
    q.count +
    '" height="' +
    q.count +
    '" fill="white"/><path d="' +
    q.path +
    '" fill="black" shape-rendering="crispEdges"/>'
  const logo = l.centerLogo && stickerLogo(s)
  if (logo) {
    // Bound the knockout to the center of the symbol, excluding its quiet zone.
    const span = (q.count - 8) * 0.23
    const mid = q.count / 2
    body += `<g transform="translate(${mid} ${mid}) scale(${span})">
      <rect x="-.5" y="-.36" width="1" height=".72" fill="white"/>
      <image x="-.46" y="-.32" width=".92" height=".64" preserveAspectRatio="xMidYMid meet" href="${logo}"/>
    </g>`
  }
  body += '</g>'
  return frame(w, h, body)
}
export function uri(markup: string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup)
}
export async function raster(markup: string, w: number, h: number, dpi = 300) {
  const img = new Image()
  img.src = uri(markup)
  await img.decode()
  const c = document.createElement('canvas')
  c.width = Math.round((w * dpi) / 25.4)
  c.height = Math.round((h * dpi) / 25.4)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return c
}
export async function scan(s: Sticker) {
  const err = readable(s)
  if (err) throw Error(err)
  const { default: decode } = await import('jsqr')
  const canvas = await raster(svg(s), s.label.width, s.label.height)
  const [x, y] = s.label.positions.qr
  const box = Math.floor((s.label.qr * 300) / 25.4)
  const pixels = canvas
    .getContext('2d')!
    .getImageData(
      Math.round((x * 300) / 25.4),
      Math.round((y * 300) / 25.4),
      box,
      box,
    )
  if (decode(pixels.data, box, box)?.data !== (s.information ?? s.url))
    throw Error('QR scan failed. Increase its size and try again.')
  return s.information ?? s.url
}
export type Sheet = { width: number; height: number; markup: string }
export function sheets(
  labels: Sticker[],
  paper: string,
  copies: number,
  margin: number,
  gap: number,
  opt: Partial<Settings> = {},
): Sheet[] {
  const W =
      paper === 'A5' ? 148 : paper === 'Custom' ? opt.sheetWidth || 210 : 210,
    H = paper === 'A5' ? 210 : paper === 'Custom' ? opt.sheetHeight || 297 : 297
  let col = 0,
    row = 0
  if (
    !Number.isInteger(copies) ||
    copies < 1 ||
    copies > 50 ||
    margin < 0 ||
    margin > 30 ||
    gap < 0 ||
    gap > 20
  )
    throw Error('Check copies, margins and spacing.')
  const pages: Sheet[] = []
  let x = margin,
    y = margin,
    line = 0,
    body = ''
  function finish() {
    if (body) pages.push({ width: W, height: H, markup: frame(W, H, body) })
    body = ''
    col = row = 0
    x = margin
    y = margin
    line = 0
  }
  for (const item of labels) {
    const { width: w, height: h } = item.label,
      markup = svg(item)
    for (let i = 0; i < copies; i++) {
      if (paper === 'Label') {
        pages.push({ width: w, height: h, markup })
        continue
      }
      if (w > W - 2 * margin || h > H - 2 * margin)
        throw Error('Label exceeds the printable area.')
      if (x + w > W - margin + 0.01 || (opt.columns && col >= opt.columns)) {
        x = margin
        col = 0
        row++
        y += line + gap
        line = 0
      }
      if (y + h > H - margin + 0.01 || (opt.rows && row >= opt.rows)) finish()
      col++
      body += markup
        .replace('<svg ', '<svg x="' + x + '" y="' + y + '" ')
        .replaceAll('mm"', '"')
      x += w + gap
      line = Math.max(line, h)
    }
  }
  finish()
  return pages
}
export function download(file: string, data: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data)
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export async function labelPDF(pages: Sheet[]) {
  if (!pages.length) throw Error('Select a device first.')
  const { jsPDF } = await import('jspdf')
  const opt = (p: Sheet) => ({
    unit: 'mm' as const,
    orientation:
      p.width > p.height ? ('landscape' as const) : ('portrait' as const),
    format: [p.width, p.height],
  })
  const pdf = new jsPDF(opt(pages[0]))
  for (const [i, p] of pages.entries()) {
    if (i) pdf.addPage(opt(p).format, opt(p).orientation)
    const c = await raster(p.markup, p.width, p.height)
    pdf.addImage(
      c.toDataURL('image/png'),
      'PNG',
      0,
      0,
      p.width,
      p.height,
      undefined,
      'FAST',
    )
  }
  return pdf.output('blob')
}
export async function output(
  pages: Sheet[],
  format: string,
  name = 'Asset labels',
) {
  if (!pages.length) throw Error('Select a device first.')
  if (format === 'PDF') {
    download(name + '.pdf', await labelPDF(pages))
    return
  }
  const blobs: Blob[] = []
  for (const p of pages) {
    if (format === 'SVG')
      blobs.push(new Blob([p.markup], { type: 'image/svg+xml' }))
    else {
      const c = await raster(p.markup, p.width, p.height)
      blobs.push(
        await new Promise<Blob>((resolve, reject) =>
          c.toBlob((b) =>
            b ? resolve(b) : reject(Error('Image encoding failed')),
          ),
        ),
      )
    }
  }
  if (blobs.length === 1) {
    download(name + '.' + format.toLowerCase(), blobs[0])
    return
  }
  const { zipSync } = await import('fflate')
  const entries: Record<string, Uint8Array> = {}
  for (const [i, b] of blobs.entries())
    entries['sheet-' + (i + 1) + '.' + format.toLowerCase()] = new Uint8Array(
      await b.arrayBuffer(),
    )
  download(
    name + '.zip',
    new Blob([new Uint8Array(zipSync(entries))], { type: 'application/zip' }),
  )
}
export async function printLabels(
  labels: Sticker[],
  opt: Settings,
  copies: number,
  test = false,
) {
  if (!labels.length) throw Error('Select a device first.')
  if (
    opt.paper === 'Label' &&
    opt.printer === 'Browser' &&
    labels.some(
      (x) =>
        x.label.width !== labels[0].label.width ||
        x.label.height !== labels[0].label.height,
    )
  )
    throw Error('Choose a sheet for mixed label sizes.')
  const pages = sheets(labels, opt.paper, copies, opt.margin, opt.gap, opt)
  if (pages.length > 500) throw Error('Print up to 500 pages at once.')
  const id = crypto.randomUUID(),
    printer = opt.paper !== 'Label' ? 'Browser' : opt.printer
  const change = (status: string, images?: unknown[]) =>
    api('assets/jobs/' + id, { status, pages: images || [] })
  await api('assets/jobs/create', {
    id,
    printer,
    copies,
    ids: labels.map((l) => l.id),
    paper: opt.paper,
    test,
  })
  let claimed = false
  try {
    for (const label of labels) await scan(label)
    if (printer !== 'Browser') {
      const images = []
      for (const l of labels) {
        const { width, height } = l.label
        const c = await raster(svg(l), width, height)
        images.push({ width, height, data: c.toDataURL().split(',')[1] })
      }
      claimed = true
      const job = await change('Dispatch', images)
      return job.status === 'Spooled'
        ? 'Sent to the Windows spooler.'
        : 'Check the printer before retrying.'
    }
    const f = document.createElement('iframe')
    f.style.cssText =
      'position:fixed;bottom:0;right:0;width:1px;height:1px;border:0;opacity:0'
    document.body.appendChild(f)
    const d = f.contentDocument!
    const style = d.createElement('style')
    style.textContent =
      '@page{margin:0;size:' +
      pages[0].width +
      'mm ' +
      pages[0].height +
      'mm}body{margin:0}img{display:block;break-after:page}img:last-child{break-after:auto}'
    d.head.appendChild(style)
    for (const p of pages) {
      const img = d.createElement('img')
      img.src = uri(p.markup)
      img.style.width = p.width + 'mm'
      img.style.height = p.height + 'mm'
      d.body.appendChild(img)
      await img.decode()
    }
    f.contentWindow!.focus()
    f.contentWindow!.print()
    claimed = true
    setTimeout(() => f.remove(), 60000)
    await change('Dialog opened')
    return 'Print dialog opened. Confirm the result in Sticker center.'
  } catch (e) {
    if (!claimed) await change('Failed').catch(() => {})
    throw e
  }
}
