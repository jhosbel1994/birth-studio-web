# Conector MCP de Birth Studio (`/api/mcp`)

Conector personalizado de Claude. URL: `https://www.bspublicidad.cl/api/mcp`
(con `?token=...` si `MCP_TOKEN` está definido en Vercel).

Usa las mismas colecciones de Firestore que el sistema web: lo que se hace desde
Claude aparece igual en `/cotizador`.

## Herramientas

| Área | Herramienta | Qué hace |
|---|---|---|
| Cotizaciones | `crear_cotizacion` | Crea cotización (por aceptar) |
| | `consultar_cotizaciones` | Lista por estado, empresa, nombre, RUT o folio (incluye fase) |
| | `ver_cotizacion` | Detalle por folio: ítems, pagos, saldo, fase, link de seguimiento |
| | `modificar_cotizacion` | Cambia descripción, cliente, ítems, IVA, descuento, traslado, plazos; recalcula |
| | `cambiar_estado_cotizacion` | por aceptar / aceptada / terminada / rechazada (con pagos automáticos) |
| | `cambiar_fase_trabajo` | inicial / mitad / término / entregado + aviso por WhatsApp |
| | `eliminar_cotizacion` | Borra (pide confirmación) |
| Envíos | `enviar_cotizacion_correo` | Envía por correo (EmailJS); si falla, link de Gmail listo |
| | `enviar_cotizacion_whatsapp` | Link wa.me con el mensaje escrito (el usuario aprieta Enviar) |
| Clientes | `buscar_clientes` | Agenda: teléfono, link de WhatsApp, correo, dirección, cotizaciones |
| | `crear_cliente` / `modificar_cliente` / `eliminar_cliente` | CRUD |
| Finanzas | `registrar_gasto` / `registrar_ingreso` | Birth o Personal (`ambito`) |
| | `consultar_balance` | Totales; filtra o desglosa Birth / Personal |
| | `consultar_gastos` / `consultar_ingresos` | Lista con id |
| | `modificar_gasto` / `eliminar_gasto` | Corrige o borra (revierte stock si aplica) |
| | `modificar_ingreso` / `eliminar_ingreso` | Corrige o borra (retiros borran su gasto vinculado) |
| Inventario | `consultar_inventario` / `consultar_precio` | Lectura |
| | `crear_material` / `modificar_material` / `eliminar_material` | CRUD |
| | `mover_stock` | Entrada o salida con historial (kardex) |

Todas las herramientas de borrado funcionan en dos pasos: sin `confirmar` solo
describen lo que se borraría; con `confirmar=true` borran.

## Correo (configuración necesaria)

El envío usa la API REST de EmailJS (mismo servicio/plantilla que la web).

1. EmailJS → Account → **Security** → activar
   **"Allow EmailJS API for non-browser applications"**.
2. Si en esa misma página está activo **"Use Private Key"**, copiar la Private Key
   (Account → General) a Vercel como `EMAILJS_PRIVATE_KEY` y volver a desplegar.

Opcionales: `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID` (separados por coma),
`EMAILJS_PUBLIC_KEY`. Por defecto usan los de la web.

Si el envío falla, la herramienta devuelve un link de Gmail con el correo escrito.

## WhatsApp

WhatsApp no permite enviar mensajes desde un servidor sin la API de WhatsApp
Business (de pago y con número verificado). Por eso el conector devuelve un link
`wa.me` con el mensaje ya escrito: se abre y se aprieta **Enviar**.
