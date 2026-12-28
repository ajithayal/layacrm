import test from 'node:test'
import assert from 'node:assert/strict'
import QRCode from 'qrcode'
import decode from 'jsqr'
import { assetText } from '../src/assetQR.ts'

const device = { tag: 'TEST-01', title: 'Demo\nLaptop', model: 'M1',
  serial: 'ABC', price: 'private', custodian: 'private', custom: 'private' }

test('plain QR decodes to selected fields only and keeps the scanner ID first', () => {
  const text = assetText(['title', 'serial', 'price', 'custom', 'custodian', 'floor'], device)
  const m = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules
  const side = (m.size + 8) * 6
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let y = 24; y < side - 24; y++)
    for (let x = 24; x < side - 24; x++)
      if (m.get(Math.floor(y / 6) - 4, Math.floor(x / 6) - 4)) {
        const start = (y * side + x) * 4
        pixels.fill(0, start, start + 3)
      }
  assert.equal(decode(pixels, side, side)?.data,
    'Asset ID: TEST-01\nAsset name: Demo Laptop\nSerial number: ABC')
})

test('an empty selection is ID only and defaults omit protected fields', () => {
  assert.equal(assetText([], device), 'Asset ID: TEST-01')
  assert.equal(assetText(undefined, device), 'Asset ID: TEST-01\nModel: M1\nSerial number: ABC')
})
