'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Upload } from 'lucide-react'

type Props = {
  orderId: string
  /** Ya hay un comprobante subido para este pedido. */
  uploaded: boolean
}

// Vercel no deja pasar cuerpos de más de 4,5 MB: el servidor acepta hasta 4 MB.
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
// Una foto de celular pesa 3-8 MB; se reduce en el navegador antes de subirla.
const COMPRESS_OVER_BYTES = 1024 * 1024
const MAX_ORIGINAL_BYTES  = 25 * 1024 * 1024
const MAX_SIDE_PX         = 1800
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf'

/** Reduce una imagen a JPEG de hasta 1800 px de lado. Si algo falla, devuelve el original. */
async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= COMPRESS_OVER_BYTES) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale  = Math.min(1, MAX_SIDE_PX / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width  = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#fff'   // los PNG con transparencia quedarían negros en JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.82))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export default function ComprobanteUploader({ orderId, uploaded }: Props) {
  const router   = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file,    setFile]    = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [done,    setDone]    = useState(uploaded)

  function onPick(f: File | null) {
    setError(null)
    if (f && f.size > MAX_ORIGINAL_BYTES) {
      setFile(null)
      setError('El archivo es demasiado pesado. Prueba con una captura de pantalla o una foto más liviana.')
      return
    }
    setFile(f)
  }

  async function onUpload() {
    if (!file) return
    setLoading(true)
    setError(null)
    try {
      const toSend = await compressImage(file)
      if (toSend.size > MAX_UPLOAD_BYTES) {
        throw new Error('El archivo pesa más de 4 MB. Sube una captura o una foto más liviana.')
      }
      const body = new FormData()
      body.append('orderId', orderId)
      body.append('file', toSend)
      const res  = await fetch('/api/checkout/comprobante', { method: 'POST', body })
      const data = await res.json().catch(() => ({}))
      if (res.status === 413) throw new Error('El archivo es muy pesado. Sube una captura o una foto más liviana.')
      if (!res.ok) throw new Error(data?.error ?? 'No se pudo subir el comprobante.')
      setDone(true)
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
      // Vuelve a pedir la página: el pedido ya tiene comprobante (y el popup recordatorio se va).
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error inesperado.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div id="comprobante" className="mt-4 rounded-xl border border-orange-200 bg-white p-4 text-sm space-y-3 scroll-mt-20">
      {done && (
        <div className="flex items-start gap-2 rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-emerald-900" role="status">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
          <p>
            <strong>¡Recibimos tu comprobante!</strong> Ya le avisamos al restaurante: revisan el pago
            y preparan tu pedido.
          </p>
        </div>
      )}

      <p className="font-semibold text-gray-900">
        {done ? '¿Te equivocaste de archivo? Sube otro' : 'Sube tu comprobante de transferencia'}
      </p>
      <p className="text-xs text-gray-500">Foto, captura o PDF.</p>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        onChange={e => onPick(e.target.files?.[0] ?? null)}
        disabled={loading}
        className="block w-full text-sm text-gray-700 file:mr-3 file:rounded-full file:border-0 file:bg-orange-100 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-orange-900 hover:file:bg-orange-200"
      />

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800" role="alert">
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={onUpload}
        disabled={!file || loading}
        className="inline-flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold text-white disabled:opacity-50"
        style={{ background: '#E8621A' }}
      >
        <Upload size={16} />
        {loading ? 'Subiendo…' : done ? 'Reemplazar comprobante' : 'Enviar comprobante'}
      </button>
    </div>
  )
}
