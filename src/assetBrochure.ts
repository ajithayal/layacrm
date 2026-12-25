import { matrix, type Sticker } from './labels'
import type { Profile } from './StickerDesigner'

type Row = [string, string]
type Section = { name: string; rows: Row[] }

// Read only the sections already authorized for this device, including inactive sections.
export function reportSections(): Section[] {
  const sections: Section[] = []
  for (const block of document.querySelectorAll(
    '.apProfile .apSections > .apCard',
  )) {
    if (
      [
        'block-sticker',
        'block-timeline',
        'block-documents',
        'block-summary',
        'block-repairs',
      ].includes(block.id)
    )
      continue
    const rows: Row[] = []
    for (const el of block.querySelectorAll(
      '.apValue, .avLog li, .apEvents li, label:has(> strong)',
    )) {
      const key = el.firstElementChild?.textContent?.trim() || 'Details'
      const value = Array.from(el.children)
        .slice(1)
        .map((c) => c.textContent?.trim())
        .filter(Boolean)
        .join('  /  ')
      if (
        value &&
        value !== '—' &&
        !/password|secret|token|account login|user account|admin account/i.test(
          key,
        )
      )
        rows.push([key, value])
    }
    for (const tr of block.querySelectorAll('tbody tr')) {
      const values = Array.from(tr.querySelectorAll('td'))
        .filter((td) => !td.querySelector('button'))
        .map((td) =>
          Array.from(td.childNodes, (child) => child.textContent?.trim())
            .filter(Boolean)
            .join(' '),
        )
      if (values.length)
        rows.push([
          values[0] || 'Component',
          values.slice(1).filter(Boolean).join('  /  '),
        ])
    }
    if (rows.length)
      sections.push({
        name: block.querySelector('h2')?.textContent?.trim() || 'Details',
        rows,
      })
  }
  return sections
}

export async function brochure(
  asset: Sticker,
  title: string,
  status: string,
  files: Profile['files'],
  sections: Section[],
) {
  const metrics = Array.from(
    document.querySelectorAll('.apProfile .avSummary > div'),
    (el) => [
      el.firstElementChild?.textContent || '',
      el.lastElementChild?.textContent || '—',
    ],
  )
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ compress: true, precision: 4 })
  pdf.setProperties({ title: asset.tag + ' - ' + title, author: asset.org })
  const navy = '#112746',
    teal = '#007872',
    grey = '#506581',
    light = '#f1f5fa'
  const date = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  function box(x: number, y: number, w: number, h: number, color: string) {
    pdf.setFillColor(color)
    pdf.rect(x, y, w, h, 'F')
  }
  function text(
    value: string,
    x: number,
    y: number,
    size = 10,
    color = navy,
    bold = false,
    width = 180,
  ) {
    pdf
      .setFont('helvetica', bold ? 'bold' : 'normal')
      .setFontSize(size)
      .setTextColor(color)
    const line = value.replaceAll('₹', 'INR ').replace(/\s+/g, ' ').trim()
    if (/[^\x20-\x7E\xA0-\xFF]/.test(line)) {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.font = (bold ? 'bold ' : '') + size * 4 + 'px Arial'
      canvas.width = Math.ceil(ctx.measureText(line).width) + 8
      canvas.height = size * 6
      ctx.font = (bold ? 'bold ' : '') + size * 4 + 'px Arial'
      ctx.fillStyle = color
      ctx.fillText(line, 2, size * 4.5)
      pdf.addImage(
        canvas,
        'PNG',
        x,
        y - size * 0.397,
        Math.min(width, canvas.width * 0.0882),
        size * 0.529,
      )
    } else if (line)
      pdf.text(line, x, y, {
        horizontalScale: Math.min(1, width / pdf.getTextWidth(line)),
      })
  }
  async function photo(
    data: string,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    const image = new Image()
    image.src = data
    try {
      await image.decode()
      const scale = Math.min(w / image.width, h / image.height)
      const pw = image.width * scale,
        ph = image.height * scale
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(pw * 10)
      canvas.height = Math.ceil(ph * 10)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      pdf.addImage(
        canvas.toDataURL('image/jpeg', 0.94),
        'JPEG',
        x + (w - pw) / 2,
        y + (h - ph) / 2,
        pw,
        ph,
      )
    } catch {
      text('Image unavailable', x + 3, y + h / 2, 9, grey)
    }
  }
  let y = 0
  function header(first = false) {
    if (!first) pdf.addPage()
    box(0, 0, 210, 23, navy)
    box(0, 23, 210, 1, teal)
    text(asset.org, 14, 14, 14, '#ffffff', true, 114)
    text(first ? 'ASSET PROFILE' : asset.tag, 137, 14, 10, '#b3e7e1', true, 59)
    y = 33
  }
  header(true)
  const photos = files.filter(
    (f) => f.kind === 'Asset photograph' && f.data.startsWith('data:image/'),
  )
  box(14, 31, 182, 53, light)
  if (photos.length) await photo(photos[0].data, 17, 34, 53, 47)
  const left = photos.length ? 75 : 20
  text(asset.category.toUpperCase(), left, 43, 9, teal, true, 145 - left)
  text(title, left, 54, 19, navy, true, 145 - left)
  text(asset.tag, left, 63, 11, navy, true, 145 - left)
  text(
    'Serial: ' + (asset.serial || 'Not recorded'),
    left,
    71,
    9,
    grey,
    false,
    145 - left,
  )
  text(status, left, 79, 10, teal, true, 145 - left)
  if (asset.key) {
    const code = matrix(asset.information ?? asset.url)
    const unit = 42 / code.count
    box(150, 35, 42, 42, '#ffffff')
    for (const cell of code.path.matchAll(/M(\d+) (\d+)h1/g))
      box(
        150 + Number(cell[1]) * unit,
        35 + Number(cell[2]) * unit,
        unit + 0.02,
        unit + 0.02,
        '#000000',
      )
    text(
      asset.information ? 'Scan for asset details' : 'Scan to open asset',
      153,
      81,
      8,
      grey,
      false,
      37,
    )
  }
  metrics.slice(0, 4).forEach(([label, value], i) => {
    const x = 14 + i * 46
    box(x, 90, 44, 22, light)
    box(x, 90, 44, 1, ['#1269ad', teal, '#ee792b', '#7463aa'][i])
    text(label, x + 3, 98, 8, grey, false, 38)
    text(value, x + 3, 107, 11, navy, true, 38)
  })
  y = 121
  function heading(name: string) {
    if (y > 252) header()
    box(14, y, 1.2, 6, teal)
    text(name, 18, y + 5, 12, navy, true, 175)
    y += 10
  }
  if (files.length)
    sections.push({
      name: 'Documents & attachments',
      rows: files.map((f) => [f.kind, f.name]),
    })
  for (const { name, rows } of sections) {
    if (!rows.length) continue
    heading(name)
    let alternate = false
    for (const [key, value] of rows) {
      pdf.setFont('helvetica', 'normal').setFontSize(10)
      const lines: string[] = pdf.splitTextToSize(
        value.replaceAll('₹', 'INR '),
        115,
      )
      while (lines.length) {
        if (y > 267) {
          header()
          heading(name + ' (continued)')
        }
        const part = lines.splice(0, Math.floor((278 - y - 5) / 5))
        const height = 5 + part.length * 5
        box(14, y, 182, height, alternate ? '#fbfcfe' : light)
        text(key, 17, y + 6.5, 9, grey, true, 55)
        part.forEach((line, i) =>
          text(line, 76, y + 6.5 + i * 5, 10, navy, false, 116),
        )
        alternate = !alternate
        y += height
      }
    }
    y += 6
  }
  if (photos.length > 1) {
    header()
    heading('Asset photographs')
    for (const [i, file] of photos.slice(1).entries()) {
      if (y > 160) {
        header()
        heading('Asset photographs')
      }
      box(14, y, 182, 102, light)
      await photo(file.data, 17, y + 3, 176, 96)
      text(
        'Photo ' + (i + 2) + '  /  ' + file.name,
        14,
        y + 108,
        9,
        grey,
        false,
        175,
      )
      y += 116
    }
  }
  const total = pdf.getNumberOfPages()
  for (let i = 1; i <= total; i++) {
    pdf.setPage(i)
    box(14, 283, 182, 0.25, '#d6e0eb')
    text(
      'INTERNAL   /   ' + asset.tag + '   /   ' + date,
      14,
      290,
      8,
      grey,
      false,
      148,
    )
    text('Page ' + i + ' of ' + total, 169, 290, 8, grey, true, 27)
  }
  pdf.save(asset.tag.replaceAll('/', '-') + '.pdf')
}
