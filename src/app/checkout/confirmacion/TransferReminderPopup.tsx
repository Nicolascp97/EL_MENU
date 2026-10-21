'use client'
import { useEffect, useState } from 'react'
import { X, Upload } from 'lucide-react'

type Props = {
  orderId: string
  /** Enlace wa.me: alternativa si no puede subir el archivo. */
  whatsappHref: string
  /** Si ya subió el comprobante no hay nada que recordar. */
  hasComprobante: boolean
}

export default function TransferReminderPopup({ orderId, whatsappHref, hasComprobante }: Props) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 3000)
    return () => clearTimeout(t)
  }, [])

  if (!visible || hasComprobante) return null

  const shortId = orderId.slice(0, 8).toUpperCase()

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.55)' }}
      onClick={() => setVisible(false)}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        {/* Close */}
        <div className="flex justify-end">
          <button
            onClick={() => setVisible(false)}
            className="text-gray-400 hover:text-gray-600 transition-colors"
            aria-label="Cerrar"
          >
            <X size={20} />
          </button>
        </div>

        {/* Icon + title */}
        <div className="text-center space-y-2">
          <div
            className="mx-auto w-14 h-14 rounded-full flex items-center justify-center"
            style={{ background: '#FDE8D8' }}
          >
            <Upload size={28} style={{ color: '#E8621A' }} />
          </div>
          <h2 className="text-lg font-bold text-gray-900">
            ¡Recuerda subir el comprobante!
          </h2>
          <p className="text-sm text-gray-600">
            Tu pedido <span className="font-semibold">#{shortId}</span> está registrado, pero
            lo preparamos recién cuando recibamos el comprobante de transferencia.
          </p>
        </div>

        {/* Steps */}
        <ol className="text-sm text-gray-700 space-y-1 list-decimal list-inside">
          <li>Realiza la transferencia por el monto de tu pedido.</li>
          <li>Toma una captura o foto del comprobante.</li>
          <li>Súbela aquí mismo, en la página del pedido.</li>
        </ol>

        {/* CTA */}
        <a
          href="#comprobante"
          onClick={() => setVisible(false)}
          className="flex items-center justify-center gap-2 w-full py-3 rounded-full text-white text-sm font-semibold"
          style={{ background: '#E8621A' }}
        >
          <Upload size={16} />
          Subir comprobante
        </a>

        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="block w-full text-xs text-gray-500 hover:text-gray-700 text-center py-1 underline"
        >
          ¿No puedes subirlo? Envíalo por WhatsApp
        </a>
      </div>
    </div>
  )
}
