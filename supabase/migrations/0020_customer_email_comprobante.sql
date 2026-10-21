-- MIGRATION 0020 — Correo del cliente + comprobante de transferencia subido desde la web
--
-- 1. orders.customer_email: el correo es obligatorio en los pedidos nuevos (a ese
--    correo va la confirmación). Nullable porque los pedidos viejos no lo tienen.
--
-- 2. orders.comprobante_path / comprobante_at: el cliente que paga por
--    transferencia sube la foto o PDF del comprobante desde la web (antes tenía
--    que mandarlo por WhatsApp, imposible desde un PC sin WhatsApp vinculado).
--
-- 3. Bucket PRIVADO `comprobantes`. Sin policies: solo el servidor (service role,
--    que salta RLS) sube y firma URLs. El admin los ve vía
--    /api/admin/comprobante, que genera una URL firmada de 60 s.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_email   text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS comprobante_path text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS comprobante_at   timestamptz;

INSERT INTO storage.buckets (id, name, public)
VALUES ('comprobantes', 'comprobantes', false)
ON CONFLICT DO NOTHING;
