# El Menú — Blueprint

> # 🚨 ATENCIÓN — SISTEMA EN PRODUCCIÓN
>
> Este proyecto está **LIVE en https://www.el-menu.cl** procesando pedidos y cobros **reales** con Transbank Webpay Plus en modo producción. El deploy es **manual por CLI** (`npx vercel --prod --yes`): pushear a `master` NO publica nada.
>
> **Un cambio mal hecho puede:**
> - Caerse pagos reales y perderse plata del dueño
> - Romper notificaciones de pedidos al WhatsApp del dueño
> - Bloquear el panel admin y dejar al dueño ciego
> - Tirar el sitio entero (ya pasó: un typo en `NEXT_PUBLIC_SUPABASE_URL` lo tuvo caído 3 días)
>
> **NO HACER sin autorización explícita del dueño:**
> - 🛑 Modificar `proxy.ts`, `lib/notify.ts`, `lib/orderMessage.ts`, `api/checkout/*`, `api/transbank/*`
> - 🛑 Aplicar migraciones nuevas en Supabase
> - 🛑 Cambiar o agregar variables de entorno en Vercel
> - 🛑 Desactivar políticas RLS o borrar columnas de tablas con datos
> - 🛑 Cambiar `TRANSBANK_ENVIRONMENT` a `integration` (corta los pagos)
> - 🛑 Tocar las credenciales de YCloud/Resend, las plantillas aprobadas en Meta o el chip emisor
> - 🛑 Pushear directo a `master` sin haber corrido `npm run build` local y validado que pasa limpio
>
> **Si algo deja de funcionar:** el sitio sirve el último deploy `READY`, no el último commit. Si `master` no compila, producción queda **congelada en un commit viejo** y a veces tarda en notarse. Verificar siempre el estado en Vercel Dashboard antes de asumir que el código actual es el que corre.
>
> **Cambios seguros sin pedir permiso:** copy, textos, estilos, fixes visuales claros. Igual probar local antes y mantener el commit chico.

---

> **Una verdulería online real en operación.** Vende frutas, verduras, hierbas y almacén en Santiago de Chile a clientes minoristas (B2C) y mayoristas (B2B) en simultáneo, desde una sola plataforma.
>
> **Estado:** ENTREGADO y LIVE en producción · https://www.el-menu.cl · pagos reales con Transbank Webpay Plus.

---

## Stack

| Capa | Tecnología |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack) + TypeScript |
| UI | Tailwind v4 + Fraunces/Inter |
| Datos + Auth | Supabase (PostgreSQL + Auth + Storage + Realtime) |
| Pagos | Transbank Webpay Plus (production) + Transferencia bancaria |
| IA conversacional | Anthropic Claude (Menucito web · Sonnet 4.6) |
| Notificaciones | `notify.ts` → YCloud (WhatsApp) + Resend (correo), con bandeja `notifications` y reintentos por cron |
| Hosting | Vercel Pro (deploy manual por CLI) |

---

## Quién usa el sistema

| Actor | Cómo entra | Qué hace |
|---|---|---|
| **Minorista** (B2C) | `/catalogo` sin login | Compra por unidad/kg. Carrito → Webpay o transferencia |
| **Mayorista** (B2B) | `/mayorista/registro` (aprobación instantánea) | Ve precios mayoristas y mínimos distintos, compra caja/saco/malla |
| **Dueño / Admin** | `/login` (rol admin) | Gestiona pedidos en tiempo real, productos, zonas, recetas, mayoristas |
| **Cliente sin saber qué pedir** | Chat web "Menucito" | Le pide al agente IA que arme el pedido por él |

---

## Capacidades core

1. **Catálogo dual** — Minorista y mayorista comparten DB pero ven precios distintos. Productos pueden marcarse `wholesale_only` (caja/saco) o `featured` (sección Ofertas).
2. **Checkout end-to-end** — Carrito Zustand persistente · validación server-side de stock/precios/zona · pago real con Webpay o transferencia con datos bancarios reales · idempotencia con `transbank_token`.
3. **Menucito (chat IA)** — Claude con tool use: `buscar_productos`, `ver_zonas`, `agregar_al_carrito`. FAB en cada página excepto admin. Bienvenida automática.
4. **Notificación automática al dueño por WhatsApp y correo** — 6 eventos: `pedido_transferencia`, `pedido_webpay`, `comprobante_recibido`, `registro_mayorista`, `mayorista_aprobado` (solo correo), `stock_bajo`. Incluye la nota del cliente. Con la ventana de 24 h abierta llega la lista de productos ordenada (texto libre); con la ventana cerrada llega una plantilla resumen con botón "Ver productos" que responde la lista. Sin n8n.
5. **Confirmación al cliente (sin depender de WhatsApp)** — El correo del cliente es obligatorio en el checkout (`orders.customer_email`) y el teléfono se normaliza siempre a E.164 (`lib/phone.ts`). Al crear el pedido (transferencia) o al aprobarse el pago (Webpay) se le manda un correo "Recibimos tu pedido" (evento `confirmacion_cliente`, `Reply-To` = correo del negocio). La página `/checkout/confirmacion` dice que el pedido ya llegó al restaurante; WhatsApp es solo un canal de consulta (botón secundario + QR en pantallas anchas para abrirlo desde el celular).
5b. **Comprobante de transferencia subido desde la web** — En una transferencia el cliente sube la foto/PDF del comprobante en la página de confirmación (`POST /api/checkout/comprobante`, máx. 4 MB, tipo verificado por firma de bytes, bucket privado `comprobantes`). Al subirlo, Celso recibe aviso `comprobante_recibido` (WhatsApp + correo) y en el correo hay un enlace a `GET /api/admin/comprobante?orderId=…`, que exige rol admin y redirige a una URL firmada de 60 s.
6. **Panel admin** — Kanban de pedidos en tiempo real (Realtime), edición inline de productos/zonas, toggle activo/destacado/stock, aprobación de mayoristas, cancelación con doble confirmación.
7. **Recetas semanales con IA** — Cron Vercel lunes 6:00 AM genera 6 recetas con Claude usando productos en temporada. Listadas en el home.
8. **Modo mantenimiento** — Variable de entorno `MAINTENANCE_MODE=true` activa una página 503 desde `proxy.ts` sin necesidad de redeploy.

---

## Arquitectura (alto nivel)

```
Cliente (web)         Cliente (WhatsApp)              Dueño
    │                         │                         │
    ▼                         ▼                         ▼
┌──────────────────────────────────────────────────────────┐
│      Next.js 16 / App Router  ─  Vercel  ─  master       │
│  Catálogo · Menucito · Checkout · Panel admin · APIs     │
└──────────────────────────┬───────────────────────────────┘
                           │
        ┌──────────────────┼──────────────────┐
        ▼                  ▼                  ▼
   ┌─────────┐       ┌──────────┐      ┌─────────────────┐
   │Supabase │       │Transbank │      │ YCloud + Resend │
   │ DB+Auth │       │ Webpay+  │      │  → WA + correo  │
   │+Realtime│       │  Plus    │      │  → dueño        │
   └─────────┘       └──────────┘      └─────────────────┘
        ▲                                       ▲
        │                                       │
   Anthropic                              Botón naranjo
   Claude (Menucito)                      (cliente envía
                                           desde su WA)
```

---

## Modelo de datos (resumen)

- `products` — 144 ítems · `price` minorista, `price_wholesale` opcional, `unit` (kg/unid/paq/…), `stock`, `featured`, `wholesale_only`, `active`
- `orders` — `items` JSONB con `unit_price` por línea · `customer_type` ('minorista'|'mayorista') · `name`, `phone` (siempre E.164), `customer_email` (migración 0020; nullable: los pedidos anteriores no lo tienen), `address`, `commune`, `total`, `payment_method`, `payment_status`, `status` (kanban: nuevo→preparando→listo→en_camino→entregado/cancelado) · campos Transbank al pagar · `comprobante_path` / `comprobante_at` (transferencia, migración 0020)
- `notifications` (0018) — bandeja de salida de avisos con reintentos; `delivery_status` (delivered/delayed/bounced/complained/failed), `delivered_at`, `delivery_error` y `delivery_alerted_at` (0021) guardan lo que Resend informa DESPUÉS del envío · `whatsapp_contacts` (0019) — ventana de 24 h del dueño
- Storage: bucket público `product-images`; bucket PRIVADO `comprobantes` (solo service role; ruta `<orderId>/<timestamp>.<ext>`)
- `zones` — 27 comunas RM, `delivery_price`, `min_order`, `min_order_wholesale`
- `profiles` — extiende `auth.users` con `role` ('minorista'|'mayorista'|'admin')
- `categories`, `recipes` (IA), `conversations` (Menucito web)

**RLS habilitada en todas.** El admin escribe con su JWT (no service role) gracias al helper `is_admin()` y políticas dedicadas (migraciones 0006 + 0007).

---

## Estructura del repo

```
elmenu-app/
├── src/
│   ├── app/
│   │   ├── (catalog)/_components/HomeClient.tsx   # home (~1000 líneas, CSS embebido)
│   │   ├── catalogo/, mayorista/                  # vistas catálogo
│   │   ├── checkout/, checkout/confirmacion/      # compra y resultado
│   │   ├── admin/{productos,zonas,recetas,mayoristas,_components}
│   │   ├── pedido/[id]/                           # detalle público del pedido
│   │   └── api/
│   │       ├── chat/                              # Menucito (tool use loop)
│   │       ├── checkout/, checkout/transfer/      # creación de orden
│   │       ├── checkout/comprobante/              # subida del comprobante de transferencia
│   │       ├── admin/comprobante/                 # admin → URL firmada (60 s) del comprobante
│   │       ├── transbank/return/                  # commit + idempotencia
│   │       ├── admin/, notify/registro/           # endpoints internos
│   │       ├── webhook/ycloud/                    # eventos de WhatsApp (ventana 24 h, botón)
│   │       ├── webhook/resend/                    # eventos de entrega del correo (firma Svix)
│   │       └── cron/{generar-recetas,reintentar-avisos}/  # semanal / cada 5 min
│   ├── components/{catalog,checkout,chat,admin}/
│   ├── lib/
│   │   ├── notify.ts          # avisos al dueño: bandeja notifications + reintentos
│   │   ├── ownerMessages.ts   # texto de los avisos (WhatsApp y correo)
│   │   ├── whatsapp.ts, email.ts  # clientes YCloud y Resend
│   │   ├── resendWebhook.ts   # firma Svix, mapeo de eventos de entrega y reglas de alerta (puro, con tests)
│   │   ├── customerMessages.ts  # correo de confirmación al CLIENTE
│   │   ├── phone.ts, emailAddress.ts, checkoutContact.ts  # validación de contacto (puros, con tests)
│   │   ├── fileType.ts, bankData.ts  # tipo real de archivo por bytes; datos bancarios compartidos
│   │   ├── orderMessage.ts    # mensaje wa.me del cliente (botón de consulta y QR)
│   │   ├── transbank.ts, csrf.ts, generateRecipes.ts
│   │   └── supabase/{client,server,admin}.ts
│   ├── hooks/                 # Zustand: useCart, useChat, useChatStore
│   ├── proxy.ts               # sesiones Supabase + MAINTENANCE_MODE (Next 16)
│   └── types/database.ts
├── supabase/
│   ├── schema.sql, seed.sql
│   └── migrations/0001..0009  # incluye RLS admin + name + customer_type
├── public/{logo,steps,placeholders}/
├── AGENTS.md       # advertencia: Next 16 rompe APIs viejas
├── CLAUDE.md       # → AGENTS.md
└── vercel.json     # cron lunes 6am
```

---

## Sistemas externos (importantes para entender el flujo completo)

- **YCloud (WhatsApp Business API)** — WABA `1924387368966214`, número emisor +56978025768 (chip dedicado del negocio, display name "Agente Ia"). Plantillas UTILITY aprobadas: `pedido_web_resumen` (8 vars + botón "Ver productos"), `alerta_stock_bajo`, `registro_mayorista_nuevo`, `comprobante_recibido` (3 vars: nº de pedido, cliente, total). Costo ≈ US$0,02 por plantilla; el texto libre dentro de la ventana de 24 h es gratis. Recargar saldo en el panel de YCloud. Su webhook apunta a `/api/webhook/ycloud` (valida `YCloud-Signature` con `YCLOUD_WEBHOOK_SECRET`).
- **Ventana de 24 h:** el dueño la abre escribiéndole al número emisor o tocando un botón. `whatsapp_contacts` guarda cuándo. Con ventana abierta el pedido llega como lista ordenada; con ventana cerrada, como plantilla resumen. Las variables de plantilla no admiten saltos de línea, por eso no se usan para la lista de productos.
- **Resend** — correo con el detalle completo del pedido desde `avisos@el-menu.cl` (dominio verificado, región sa-east-1). Los avisos al dueño van a `OWNER_EMAIL_TO` = **verdurerias.elmenu@gmail.com** (el correo del negocio; el mismo del Reply-To y de los datos bancarios). Del 2026-10-20 al 2026-10-28 estuvo mal puesto como `verduleriaelmenu@gmail.com` (sin punto, casilla que no se sabe si existe): 50 avisos con datos de clientes fueron ahí. La API key es "sending only": no sirve para consultar entregas ni crear webhooks por API.
- **Tabla `notifications`** — cada aviso se guarda antes de enviarse; si falla queda `pendiente` y `/api/cron/reintentar-avisos` (cada 5 min) lo reintenta. Para auditar: `select event,status,attempts,last_error from notifications order by created_at desc`.
- **"enviado" NO es "entregado".** `status='enviado'` solo significa que Resend aceptó el correo. La entrega real llega por el webhook `POST /api/webhook/resend` (firma Svix con `RESEND_WEBHOOK_SECRET`, endpoint creado a mano en el dashboard de Resend con los eventos delivered, delivery_delayed, bounced, complained, failed): guarda `delivery_status/delivered_at/delivery_error` por `provider_id`, no retrocede estados finales y, si un correo al dueño rebota/es spam/falla, pone `status='fallido'`. Para auditar entrega: `select event,recipient,delivery_status,delivery_error from notifications where channel='email' order by created_at desc`.
- **Alerta de correo no entregado:** el cron `/api/cron/reintentar-avisos` revisa los correos al dueño de las últimas 24 h; si hay rebotado/spam/fallido, o uno lleva más de 30 min "enviado" sin evento, manda UN WhatsApp (plantilla UTILITY `alerta_correo_no_entregado`, 2 vars: cuántos y motivo) a `ALERT_WHATSAPP_TO` (Nico, no el dueño). Una alerta por incidente: queda abierto hasta que un correo al dueño se entregue después de la última alerta. Sin `RESEND_WEBHOOK_SECRET` no corre. El panel admin muestra en cada pedido si su correo al dueño llegó, va en camino o falló.
- **n8n:** ya NO se usa para los avisos (la instancia cloud dejó de existir en oct-2026). Solo el bot de WhatsApp "Meni" (`/api/webhook/whatsapp`) lo esperaba como transporte y nunca llegó a funcionar en producción.

---

## Cobro de la mensualidad de El Menú a Nexo (aviso del panel admin)

No tiene que ver con los pagos de los pedidos (eso es Transbank). Es lo que Celso le paga a Nexo por el sistema.

- **Mensualidad: $40.000 IVA incluido desde el 1-nov-2026** (antes $20.000). El `amount_clp` de la tabla local `subscription` (migración 0016) todavía dice $20.500: es el camino viejo y no se usa si hay cobrador.
- **Fuente del estado:** con `NEXO_COBROS_URL` + `NEXO_COBROS_API_KEY` definidas, `src/lib/subscription.ts` lee `GET /api/estado` del **cobrador central de Nexo** (proyecto `PROYECTOS/nexo-cobros`, Cloudflare Worker). Él lleva las cuotas, genera el link de pago de Mercado Pago con el total exacto, confirma el pago solo por webhook y manda los recordatorios por correo desde Nexo. Esta app solo *muestra* el aviso.
- **Fail-open:** si el cobrador no responde (3 s), no hay aviso; el panel funciona igual. Con el cobrador configurado **no** se cae a la tabla local (podría mostrar rojo a quien ya pagó).
- **Marcha atrás:** quitar las dos variables y vuelve la tabla local + `NEXT_PUBLIC_MP_PAYMENT_LINK` + `/api/suscripcion/confirmar`, que siguen en el repo.
- Piezas: `src/lib/subscription-cobrador.ts` (mapeo puro, con prueba en `tests/`), `getMonthSales()` (pedidos del mes junto al cobro; cuenta pedidos **no cancelados**, incluye transferencias porque solo Webpay pasa a `payment_status='pagado'`), `SubscriptionNotice.tsx` (estados `active/grace/overdue/review`).
- Estas dos variables están en la lista de "no cargar en Vercel sin autorización".

---

## Lo que NO es (importante para no asumir)

- ❌ **No es multi-tenant.** Es una sola verdulería. No hay separación por organización.
- ❌ **No es marketplace.** El dueño es el único vendedor.
- ❌ **No tiene app mobile nativa.** Es web responsive.
- ❌ **No integra logística externa** (Uber, Rappi). El dueño coordina despacho a mano.
- ❌ **No procesa devoluciones automáticas.** Se manejan offline por WhatsApp.
- ❌ **No manda WhatsApp al cliente.** Al dueño le llega WhatsApp + correo; al cliente, correo (Resend) y la página de confirmación. El WhatsApp al cliente queda pendiente hasta que Meta apruebe el nombre comercial "El Menú" (hoy "Agente Ia").

---

## Convenciones críticas

- **Next.js 16** rompe APIs antiguas. Antes de tocar cualquier cosa de Next, leer `node_modules/next/dist/docs/` (ver `AGENTS.md`).
- **`proxy.ts` es el único middleware permitido en Next 16.** `middleware.ts` fue eliminado y NO debe volver. El modo mantenimiento vive dentro de `proxy.ts`.
- **El panel admin escribe con el client del navegador**, no con service role. Toda escritura admin requiere su política RLS (`is_admin()`). Si una operación admin del panel falla silenciosamente, lo más probable es RLS.
- **Todo `notify*()` va dentro de `after()`** de `next/server` y la ruta declara `maxDuration = 30`: en Vercel la función se congela al responder y un fetch suelto muere a medio vuelo (fue la causa de los avisos perdidos de agosto). El texto de los avisos al dueño vive en `ownerMessages.ts`; el correo al cliente, en `customerMessages.ts`; el mensaje wa.me del cliente, en `orderMessage.ts`.
- **El pedido NO depende de que el cliente toque WhatsApp:** el aviso al dueño sale del servidor. No reintroducir textos tipo "tu pedido todavía no llega al restaurante".
- **Subidas a Vercel: tope real 4,5 MB por request.** Por eso el comprobante acepta 4 MB y el navegador comprime las fotos grandes antes de subir.
- **`transbank/return` selecciona columnas a mano:** toda columna nueva que necesite el aviso (ej. `customer_email`) hay que agregarla a ambos `select`, y la migración debe estar aplicada ANTES de desplegar (si no, se rompe el retorno de Webpay).
- **Las plantillas de WhatsApp NO permiten saltos de línea, tabs ni 4+ espacios en variables**, y Meta recategoriza como MARKETING (más caro) las plantillas de texto genérico. Un nombre de plantilla borrado no se puede reusar por 30 días. Editar una plantilla obliga a re-aprobarla; el texto fijo copiado en `whatsapp.ts → TEMPLATES` debe coincidir.
- **El admin hace updates optimistas** en `ProductsAdminClient.tsx` sin chequear el resultado del UPDATE — un riesgo conocido pendiente de hardening.

---

## Cómo correr local

```bash
cd elmenu-app
npm install
# .env.local necesita:
#   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
#   ANTHROPIC_API_KEY
#   NEXT_PUBLIC_APP_URL (en dev: http://localhost:3000)
#   TRANSBANK_ENVIRONMENT=integration  (NUNCA production en dev)
#   CRON_SECRET
#   YCLOUD_API_KEY, YCLOUD_FROM, YCLOUD_WEBHOOK_SECRET, OWNER_WHATSAPP_TO, OWNER_EMAIL_TO, RESEND_API_KEY, NOTIFY_EMAIL_FROM,
#   RESEND_WEBHOOK_SECRET, ALERT_WHATSAPP_TO
#   (si faltan, notify.ts lo registra con console.error y no rompe el pedido; ver .env.example)
npm run dev
```

Build de producción: `npm run build` (debe pasar limpio antes de pushear a master).
