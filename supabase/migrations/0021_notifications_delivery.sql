-- MIGRATION 0021 — Estado real de entrega de cada aviso (webhook de Resend)
--
-- Problema: `notifications.status = 'enviado'` solo significa "Resend aceptó el
-- correo", no que llegó. Entre el 2026-10-20 y el 2026-10-28 los 50 correos al
-- dueño figuraron "enviado" y nunca se supo que iban a una casilla equivocada.
--
-- Ahora el webhook /api/webhook/resend guarda aquí lo que Resend informa
-- después: entregado, demorado, rebotado, reportado como spam o fallido.
-- Todas las columnas son nullable: las filas existentes quedan como están.

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS delivery_status text,        -- delivered | delayed | bounced | complained | failed
  ADD COLUMN IF NOT EXISTS delivered_at    timestamptz, -- cuándo Resend informó la entrega
  ADD COLUMN IF NOT EXISTS delivery_error  text,        -- motivo del rebote / demora / falla

  -- Una sola alerta al dueño técnico por incidente de entrega (ver el cron).
  ADD COLUMN IF NOT EXISTS delivery_alerted_at timestamptz;
