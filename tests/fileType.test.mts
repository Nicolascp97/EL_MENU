import assert from 'node:assert/strict'
import test from 'node:test'
import { detectFileType } from '../src/lib/fileType.ts'

const bytes = (...b: number[]) => new Uint8Array(b)

test('detecta jpeg, png, webp y pdf por su firma', () => {
  assert.deepEqual(detectFileType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)), { mime: 'image/jpeg', ext: 'jpg' })
  assert.deepEqual(detectFileType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)), { mime: 'image/png', ext: 'png' })
  assert.deepEqual(
    detectFileType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50)),
    { mime: 'image/webp', ext: 'webp' },
  )
  assert.deepEqual(detectFileType(bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31)), { mime: 'application/pdf', ext: 'pdf' })
})

test('rechaza lo que no es un comprobante válido', () => {
  assert.equal(detectFileType(bytes()), null)
  assert.equal(detectFileType(new TextEncoder().encode('<html><script>alert(1)</script>')), null)
  // RIFF que no es WebP (ej: un .wav o .avi renombrado)
  assert.equal(detectFileType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45)), null)
  // MZ (ejecutable de Windows) con extensión .jpg
  assert.equal(detectFileType(bytes(0x4d, 0x5a, 0x90, 0)), null)
})
