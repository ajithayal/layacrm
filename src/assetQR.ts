export const qrChoices = {
  title: 'Asset name',
  org: 'Organization',
  type: 'Category',
  make: 'Manufacturer',
  model: 'Model',
  serial: 'Serial number',
  condition: 'Condition',
  warrantyEnd: 'Warranty expiry',
  location: 'Site',
  floor: 'Floor',
  department: 'Department',
}
export type QRField = keyof typeof qrChoices
export const defaultQR: QRField[] = ['type', 'make', 'model', 'serial']

// Only explicitly allowed fields can be copied to a public, offline label.
export function assetText(
  fields: QRField[] = defaultQR,
  values: Record<string, unknown>,
) {
  const clean = (value: unknown) =>
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim()
  const lines = ['Asset ID: ' + clean(values.tag)]
  for (const key of Object.keys(qrChoices) as QRField[]) {
    const value = clean(values[key])
    if (fields.includes(key) && value) {
      const chars = Array.from(value)
      lines.push(
        qrChoices[key] +
          ': ' +
          (chars.length > 40 ? chars.slice(0, 39).join('') + '…' : value),
      )
    }
  }
  return lines.join('\n')
}
