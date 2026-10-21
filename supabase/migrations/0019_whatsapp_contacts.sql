-- MIGRATION 0019 — Ventana de 24 h de WhatsApp del dueño
--
-- WhatsApp solo deja mandar texto libre (con saltos de línea, gratis) si el
-- destinatario le escribió al número emisor en las últimas 24 h. Fuera de esa
-- ventana hay que usar plantilla, y las variables de una plantilla no admiten
-- saltos de línea: la lista de productos quedaba como un párrafo ilegible.
--
-- /api/webhook/ycloud anota aquí cada mensaje (o toque de botón) que llega del
-- dueño. notify.ts lo consulta: con la ventana abierta manda el pedido
-- completo y ordenado; con la ventana cerrada, la plantilla resumen con el
-- botón "Ver productos".

CREATE TABLE IF NOT EXISTS whatsapp_contacts (
  phone            text PRIMARY KEY,          -- E.164: +569...
  last_inbound_at  timestamptz NOT NULL
);

-- Sin policies: solo el servidor (service role) lee y escribe.
ALTER TABLE whatsapp_contacts ENABLE ROW LEVEL SECURITY;
