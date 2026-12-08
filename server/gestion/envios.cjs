// Envío de cotizaciones por correo y WhatsApp desde el MCP.
//
// CORREO: se envía server-side con la API REST de EmailJS (mismo servicio y
// plantilla que usa la web). Requiere en EmailJS > Account > Security activar
// "Allow EmailJS API for non-browser applications" y, si está activo el modo
// estricto, definir EMAILJS_PRIVATE_KEY en Vercel. Si falla, se devuelve un
// enlace de Gmail con el correo ya escrito para enviarlo con un toque.
//
// WHATSAPP: WhatsApp no permite enviar mensajes desde un servidor sin la API de
// WhatsApp Business (de pago y con número verificado). Se genera un enlace
// wa.me con el mensaje ya escrito: el usuario lo abre y aprieta "Enviar".

const { getAdminDb } = require('../cotizaciones/firebase-repository.cjs')
const { cargar } = require('./cotizaciones.cjs')
const { clp, texto, urlWhatsApp, urlSeguimiento } = require('./util.cjs')

const EMAILJS_URL = 'https://api.emailjs.com/api/v1.0/email/send'
const EMPRESA = {
  nombre: 'Birth Studio SpA',
  correo: 'bstudio.designe@gmail.com',
  whatsapp: '+56 9 7724 7545',
  web: 'www.bspublicidad.cl',
  rut: '78.534.949-0',
}

function emailjsConfig() {
  return {
    serviceId: process.env.EMAILJS_SERVICE_ID || 'service_qtcrtcr',
    templates: String(process.env.EMAILJS_TEMPLATE_ID || 'kvlfwpb,template_cotizacion').split(',').map(s => s.trim()).filter(Boolean),
    publicKey: process.env.EMAILJS_PUBLIC_KEY || 'x6DqzGj_3ceKhk2NQ',
    privateKey: String(process.env.EMAILJS_PRIVATE_KEY || '').trim(),
  }
}

function escapeHtml(v = '') {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;')
}

function fechaCorta(iso) {
  if (!iso) return '—'
  const [y, m, d] = String(iso).slice(0, 10).split('-')
  return d && m && y ? `${d}/${m}/${y}` : String(iso)
}

function nombreCliente(cot, cliente) {
  return (cliente && cliente.nombre) || cot.clienteNombre || 'Cliente'
}

function textoCorreo(cot, cliente, nota) {
  const items = (cot.items || []).map(i => `- ${i.descripcion}: ${i.cantidad} x ${clp(i.precioUnitario)} = ${clp(i.total)}`).join('\n')
  const L = [
    `Hola ${nombreCliente(cot, cliente)},`,
    '',
    `Te enviamos la cotización #${cot.numero} de Birth Studio SpA.`,
    cot.descripcion ? `Proyecto: ${cot.descripcion}` : null,
    nota ? '' : null,
    nota || null,
    '',
    'Detalle:',
    items,
    '',
    `Subtotal neto: ${clp(cot.subtotal)}`,
    cot.montoDescuento > 0 ? `Descuento (${cot.descuento}%): -${clp(cot.montoDescuento)}` : null,
    cot.traslado > 0 ? `Traslado: ${clp(cot.traslado)}` : null,
    cot.iva > 0 ? `IVA (19%): ${clp(cot.iva)}` : null,
    `TOTAL: ${clp(cot.total)}`,
    `Anticipo 50%: ${clp(cot.anticipo)}`,
    `Saldo contraentrega: ${clp(cot.saldo)}`,
    '',
    cot.formaPago ? `Forma de pago: ${cot.formaPago}` : null,
    cot.plazoEntrega ? `Plazo de entrega: ${cot.plazoEntrega}` : null,
    `Validez: hasta el ${fechaCorta(cot.fechaVencimiento)}`,
    '',
    'Atentamente,',
    EMPRESA.nombre,
    `${EMPRESA.correo} | ${EMPRESA.whatsapp}`,
    EMPRESA.web,
  ]
  return L.filter(l => l !== null).join('\n')
}

function htmlCorreo(cot, cliente, nota) {
  const filas = (cot.items || []).map(i => `<tr>
<td style="padding:10px 12px;border-bottom:1px solid #eee;font-size:13px;">${escapeHtml(i.descripcion)}</td>
<td style="padding:10px 8px;border-bottom:1px solid #eee;font-size:13px;text-align:center;color:#666;">${escapeHtml(i.cantidad)}</td>
<td style="padding:10px 8px;border-bottom:1px solid #eee;font-size:13px;text-align:right;color:#666;">${clp(i.precioUnitario)}</td>
<td style="padding:10px 12px;border-bottom:1px solid #eee;font-size:13px;text-align:right;font-weight:700;">${clp(i.total)}</td></tr>`).join('')
  const fila = (k, v, extra = '') => `<tr><td style="padding:5px 0;text-align:right;font-size:13px;color:#666;${extra}">${k}</td><td style="padding:5px 0 5px 18px;text-align:right;font-size:13px;color:#666;width:130px;${extra}">${v}</td></tr>`
  return `<!doctype html><html lang="es"><head><meta charset="UTF-8"></head>
<body style="margin:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#0a0a0a;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0;"><tr><td>
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #e8e8e8;">
<tr><td style="background:#0a0a0a;padding:22px 28px;"><table width="100%"><tr>
<td style="color:#fff;font-size:22px;font-weight:800;letter-spacing:1px;">BIRTH STUDIO</td>
<td style="text-align:right;"><div style="font-size:10px;text-transform:uppercase;letter-spacing:2px;color:rgba(255,255,255,.45);">Cotización</div>
<div style="font-size:26px;font-weight:800;color:#e8000d;">#${escapeHtml(cot.numero)}</div></td></tr></table></td></tr>
<tr><td style="padding:28px 28px 8px;"><p style="margin:0 0 8px;font-size:15px;">Hola <strong>${escapeHtml(nombreCliente(cot, cliente))}</strong>,</p>
<p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#666;">Te enviamos la cotización solicitada de Birth Studio SpA.
${cot.descripcion ? `<br><span style="color:#999;">${escapeHtml(cot.descripcion)}</span>` : ''}
${nota ? `<br><br>${escapeHtml(nota)}` : ''}</p></td></tr>
<tr><td style="padding:0 28px 18px;"><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e8e8e8;">
<thead><tr style="background:#0a0a0a;color:#fff;font-size:10px;text-transform:uppercase;"><th style="padding:10px 12px;text-align:left;">Descripción</th><th style="padding:10px 8px;">Cant.</th><th style="padding:10px 8px;text-align:right;">P. unit.</th><th style="padding:10px 12px;text-align:right;">Total</th></tr></thead>
<tbody>${filas}</tbody></table></td></tr>
<tr><td style="padding:0 28px 22px;"><table width="100%" cellpadding="0" cellspacing="0">
${fila('Subtotal neto', clp(cot.subtotal))}
${cot.montoDescuento > 0 ? fila(`Descuento (${cot.descuento}%)`, '-' + clp(cot.montoDescuento)) : ''}
${cot.traslado > 0 ? fila('Traslado', clp(cot.traslado)) : ''}
${cot.iva > 0 ? fila('IVA (19%)', clp(cot.iva)) : ''}
<tr><td style="padding:12px 0 4px;border-top:2px solid #0a0a0a;text-align:right;font-size:18px;font-weight:800;">TOTAL</td><td style="padding:12px 0 4px 18px;border-top:2px solid #0a0a0a;text-align:right;font-size:18px;font-weight:800;color:#e8000d;">${clp(cot.total)}</td></tr>
${fila('Anticipo 50%', clp(cot.anticipo), 'font-size:12px;color:#999;')}
${fila('Saldo contraentrega', clp(cot.saldo), 'font-size:12px;color:#999;')}
</table></td></tr>
<tr><td style="padding:0 28px 26px;"><div style="background:#f5f5f5;border-left:4px solid #e8000d;padding:14px 16px;font-size:13px;line-height:1.55;color:#666;">
${cot.formaPago ? `<div><strong style="color:#0a0a0a;">Forma de pago:</strong> ${escapeHtml(cot.formaPago)}</div>` : ''}
${cot.plazoEntrega ? `<div><strong style="color:#0a0a0a;">Plazo de entrega:</strong> ${escapeHtml(cot.plazoEntrega)}</div>` : ''}
<div><strong style="color:#0a0a0a;">Validez:</strong> hasta el ${fechaCorta(cot.fechaVencimiento)}</div></div></td></tr>
<tr><td style="background:#0a0a0a;padding:20px 28px;text-align:center;"><p style="margin:0 0 5px;color:#fff;font-size:13px;font-weight:700;">${EMPRESA.nombre}</p>
<p style="margin:0;color:rgba(255,255,255,.52);font-size:11px;">RUT ${EMPRESA.rut} · ${EMPRESA.correo} · ${EMPRESA.whatsapp} · ${EMPRESA.web}</p></td></tr>
</table></td></tr></table></body></html>`
}

function gmailUrl(to, asunto, cuerpo) {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`
}

// Igual que markQuoteSent(): arranca el conteo de vigencia de la cotización.
async function marcarEnviada(db, cot) {
  if (cot.estado && cot.estado !== 'por_aceptar') return
  const now = new Date().toISOString()
  await db.collection('cotizaciones').doc(cot.id).set(
    { enviadaAt: now, updatedAt: now, rechazoAutomaticoAt: null, rechazoMotivo: null }, { merge: true })
}

async function enviarCorreo(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const fetchFn = options.fetch || fetch
  const r = await cargar(db, input.folio)
  if (r.error) return { ok: false, message: r.error }
  const { cot, cliente } = r
  const destino = texto(input.correo_destino || (cliente && (cliente.correo || cliente.email)), 160).toLowerCase()
  if (!destino || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destino)) {
    return { ok: false, message: `El cliente de la #${cot.numero} no tiene un correo válido. Pásame correo_destino o agrega el correo con modificar_cliente.` }
  }
  const nota = texto(input.mensaje, 1000)
  const asunto = texto(input.asunto, 200) || `Cotización #${cot.numero} - Birth Studio SpA`
  const cuerpoTexto = textoCorreo(cot, cliente, nota)
  const cfg = emailjsConfig()
  const params = {
    to_email: destino, user_email: destino, email: destino,
    to_name: nombreCliente(cot, cliente),
    reply_to: EMPRESA.correo, from_name: EMPRESA.nombre, from_email: EMPRESA.correo,
    numero: cot.numero, subject: asunto, asunto,
    message: cuerpoTexto, cuerpo_html: htmlCorreo(cot, cliente, nota), cuerpo_texto: cuerpoTexto,
    name: EMPRESA.nombre, empresa_email: EMPRESA.correo,
  }

  const errores = []
  for (const template of cfg.templates) {
    try {
      const res = await fetchFn(EMAILJS_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          service_id: cfg.serviceId, template_id: template, user_id: cfg.publicKey,
          ...(cfg.privateKey ? { accessToken: cfg.privateKey } : {}),
          template_params: params,
        }),
      })
      if (res.ok) {
        await marcarEnviada(db, cot)
        return { ok: true, enviado: true, destino, asunto, cotizacion: cot }
      }
      const t = await res.text().catch(() => '')
      errores.push(`${template}: ${res.status} ${t}`.trim())
      if (!(res.status === 400 || res.status === 404 || /template/i.test(t))) break
    } catch (e) {
      errores.push(`${template}: ${e && e.message ? e.message : 'sin respuesta'}`)
      break
    }
  }
  return {
    ok: false, enviado: false, destino, asunto, cotizacion: cot,
    error: errores.join(' | '),
    gmail: gmailUrl(destino, asunto, cuerpoTexto),
    cuerpoTexto,
  }
}

function mensajeWhatsApp(cot, cliente, nota) {
  const lineas = [`Hola ${nombreCliente(cot, cliente)} 👋, te envío la cotización #${cot.numero} de Birth Studio SpA.`]
  if (cot.descripcion) lineas.push(`Proyecto: ${cot.descripcion}`)
  if (nota) lineas.push('', nota)
  lineas.push('')
  for (const i of cot.items || []) lineas.push(`• ${i.descripcion}: ${i.cantidad} x ${clp(i.precioUnitario)} = ${clp(i.total)}`)
  lineas.push('')
  lineas.push(`Subtotal neto: ${clp(cot.subtotal)}`)
  if (cot.iva > 0) lineas.push(`IVA (19%): ${clp(cot.iva)}`)
  lineas.push(`*TOTAL: ${clp(cot.total)}*`)
  lineas.push(`Anticipo 50%: ${clp(cot.anticipo)} · Saldo contra entrega: ${clp(cot.saldo)}`)
  if (cot.plazoEntrega) lineas.push(`Plazo de entrega: ${cot.plazoEntrega}`)
  lineas.push(`Validez: hasta el ${fechaCorta(cot.fechaVencimiento)}`)
  const seg = urlSeguimiento(cot.seguimientoToken)
  if (seg) lineas.push(`Seguimiento del trabajo: ${seg}`)
  lineas.push('', 'Si tienes dudas, feliz te ayudo. — Birth Studio')
  return lineas.join('\n')
}

async function enviarWhatsApp(input = {}, options = {}) {
  const db = options.db || getAdminDb()
  const r = await cargar(db, input.folio)
  if (r.error) return { ok: false, message: r.error }
  const { cot, cliente } = r
  const telefono = texto(input.telefono_destino || (cliente && cliente.telefono), 40)
  const mensaje = input.solo_resumen === true
    ? `Hola ${nombreCliente(cot, cliente)}, te envío la cotización #${cot.numero} de Birth Studio SpA por ${clp(cot.total)}.\nValidez: hasta el ${fechaCorta(cot.fechaVencimiento)}.\nSi tienes dudas, feliz te ayudo.`
    : mensajeWhatsApp(cot, cliente, texto(input.mensaje, 1000))
  if (input.marcar_enviada !== false) await marcarEnviada(db, cot)
  return { ok: true, telefono, url: urlWhatsApp(telefono, mensaje), mensaje, cotizacion: cot, sinTelefono: !telefono }
}

module.exports = {
  enviarCorreo,
  enviarWhatsApp,
  textoCorreo,
  htmlCorreo,
  mensajeWhatsApp,
}
