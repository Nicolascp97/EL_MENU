-- MIGRATION 0018 — Bandeja de salida de avisos al dueño (reemplaza a n8n)
--
-- Problema: los avisos se mandaban a un webhook de n8n "a ciegas". Cuando n8n
-- se cayó (oct-2026: la instancia cloud dejó de existir, 404 "No instance here")
-- se perdieron TODOS los avisos sin que nadie se enterara: solo quedaba un
-- console.error en los logs de Vercel, que se borran a los pocos días.
--
-- Ahora cada aviso (un WhatsApp o un correo a un destinatario) queda guardado
-- aquí ANTES de enviarse. Si el envío falla con un error transitorio, el cron
-- /api/cron/reintentar-avisos lo reintenta. Así un aviso nunca se pierde en
-- silencio y el panel puede mostrar si cada pedido quedó avisado.

CREATE TABLE IF NOT EXISTS notifications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event            text NOT NULL,                       -- pedido_webpay, stock_bajo, ...
  order_id         uuid REFERENCES orders(id) ON DELETE SET NULL,
  channel          text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  recipient        text NOT NULL,                       -- +569... o correo
  payload          jsonb NOT NULL,                      -- lo necesario para reenviar tal cual
  status           text NOT NULL DEFAULT 'pendiente'
                   CHECK (status IN ('pendiente', 'enviado', 'fallido')),
  attempts         int  NOT NULL DEFAULT 0,
  last_error       text,
  provider_id      text,                                -- id del mensaje en YCloud / Resend
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  sent_at          timestamptz
);

-- El cron busca pendientes cuyo próximo intento ya venció.
CREATE INDEX IF NOT EXISTS notifications_pending_idx
  ON notifications (next_attempt_at)
  WHERE status = 'pendiente';

CREATE INDEX IF NOT EXISTS notifications_order_id_idx
  ON notifications (order_id);

-- Solo el servidor (service role, que salta RLS) escribe. El admin puede leer
-- para ver en el panel si un pedido quedó avisado.
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_read_notifications" ON notifications;
CREATE POLICY "admin_read_notifications" ON notifications
  FOR SELECT TO authenticated
  USING ((SELECT public.is_admin()));
