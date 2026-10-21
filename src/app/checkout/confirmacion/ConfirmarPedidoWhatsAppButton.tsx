import { MessageCircle } from 'lucide-react'

type Props = {
  /** Enlace wa.me al chat del negocio (se arma en el servidor). */
  href: string
  /** Código QR del mismo enlace, en SVG, para abrirlo desde el celular. */
  qrSvg?: string | null
}

/**
 * WhatsApp es solo un canal de consulta: el pedido ya le llegó al restaurante
 * por el servidor, no depende de que el cliente toque este botón.
 *
 * El QR solo se muestra en pantallas anchas (un PC no tiene WhatsApp vinculado,
 * pero el celular del cliente sí puede escanearlo). Se decide con CSS, no con
 * el user-agent.
 */
export default function ConfirmarPedidoWhatsAppButton({ href, qrSvg }: Props) {
  return (
    <div className="mt-6 flex flex-col items-center gap-3 text-center">
      <p className="text-sm text-gray-600">¿Dudas con tu pedido?</p>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center justify-center gap-2 rounded-full border border-emerald-600 px-5 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
      >
        <MessageCircle size={16} />
        Escríbenos por WhatsApp
      </a>

      {qrSvg && (
        <div className="hidden md:flex flex-col items-center gap-2 pt-2">
          <div
            className="h-40 w-40 rounded-lg border border-gray-200 bg-white p-1 [&>svg]:h-full [&>svg]:w-full"
            role="img"
            aria-label="Código QR para abrir el chat de WhatsApp con el pedido"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
          <p className="max-w-[260px] text-xs text-gray-500">
            ¿Estás en un computador? Escanea este código con la cámara de tu celular
            para abrir el chat con tu pedido.
          </p>
        </div>
      )}
    </div>
  )
}
