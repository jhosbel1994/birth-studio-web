// Herramientas MCP de gestión (clientes, cotizaciones, envíos, finanzas e
// inventario). Cada entrada: { def, run } — def es lo que ve Claude y run
// devuelve { isError, text }. api/mcp.js las une a las herramientas originales.

const clientes = require('./clientes.cjs')
const cotizaciones = require('./cotizaciones.cjs')
const envios = require('./envios.cjs')
const finanzas = require('./finanzas.cjs')
const inventario = require('./inventario.cjs')
const { CATEGORIAS } = require('../gastos/gastos-repository.cjs')
const { ESTADO_ETIQUETA } = require('../cotizaciones/consultas.cjs')
const { clp } = require('./util.cjs')

const LECTURA = { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
const ESCRITURA = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
const BORRADO = { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
const EXTERNO = { readOnlyHint: false, destructiveHint: false, openWorldHint: true }

const FOLIO = { type: 'string', description: 'Folio de la cotización (ej: "00312", "312" o "#312")' }
const CONFIRMAR = { type: 'boolean', description: 'Debe ser true para borrar. Sin él, la herramienta solo describe lo que se borraría.' }
const PERIODO = {
  periodo: { type: 'string', enum: ['hoy', 'semana', 'quincena', 'mes', 'personalizado'], description: 'Período. Por defecto "mes".' },
  fecha_inicio: { type: 'string', description: 'YYYY-MM-DD (si periodo = personalizado)' },
  fecha_fin: { type: 'string', description: 'YYYY-MM-DD (si periodo = personalizado)' },
}
const AMBITO = { type: 'string', enum: ['birth', 'personal'], description: 'Birth (empresa) o Personal' }
const ITEM = {
  type: 'object',
  properties: {
    descripcion: { type: 'string' },
    cantidad: { type: 'number' },
    precio_unitario_neto: { type: 'integer', description: 'Precio NETO unitario en CLP, sin IVA' },
  },
  required: ['descripcion', 'cantidad', 'precio_unitario_neto'],
}
const CAMPOS_CLIENTE = {
  nombre: { type: 'string', description: 'Nombre de la persona de contacto' },
  apellido: { type: 'string' },
  empresa: { type: 'string', description: 'Empresa o razón social' },
  rut: { type: 'string' },
  telefono: { type: 'string', description: 'Teléfono / WhatsApp (ej: +56 9 1234 5678)' },
  correo: { type: 'string' },
  direccion: { type: 'string' },
  notas: { type: 'string', description: 'Notas libres (rubro, cómo llegó, preferencias, etc.)' },
}

const err = r => ({ isError: true, text: `⚠️ ${r.message}` + (r.candidatos ? '\n' + r.candidatos.slice(0, 15).map(c => `• ${clientes.nombreCompleto(c)}${c.empresa ? ` (${c.empresa})` : ''}${c.telefono ? ` · ${c.telefono}` : ''} · id ${c.id}`).join('\n') : '') })
const ok = text => ({ isError: false, text })
// Una respuesta de "confirma primero" no es un error: Claude debe preguntar al usuario.
const pedirConfirmacion = r => ok(`❓ ${r.message}`)

const estadoTxt = e => ESTADO_ETIQUETA[e] || 'Por aceptar'
const ambitoTxt = a => (a === 'personal' ? 'Personal' : 'Birth')

function fichaCliente(c) {
  const l = [`👤 ${c.nombre}${c.empresa && c.empresa !== c.nombre ? ` — ${c.empresa}` : ''}`]
  if (c.telefono) l.push(`   📞 ${c.telefono} · WhatsApp: ${c.whatsapp}`)
  if (c.correo) l.push(`   ✉️ ${c.correo}`)
  if (c.rut) l.push(`   RUT: ${c.rut}`)
  if (c.direccion) l.push(`   📍 ${c.direccion}`)
  if (c.notas) l.push(`   📝 ${c.notas}`)
  if (c.cotizaciones && c.cotizaciones.length) {
    l.push(`   Cotizaciones: ${c.cotizaciones.slice(0, 8).map(x => `${x.folio} ${estadoTxt(x.estado)} ${clp(x.total)}`).join(' · ')}${c.cotizaciones.length > 8 ? ' …' : ''}`)
  }
  l.push(`   id: ${c.id}`)
  return l.join('\n')
}

const H = []

// ─── CLIENTES ─────────────────────────────────────────────────────────────────

H.push({
  def: {
    name: 'buscar_clientes',
    title: 'Buscar clientes / contactos',
    description: 'Agenda de clientes de Birth Studio: busca por nombre, empresa, teléfono, correo o RUT y devuelve sus datos de contacto (teléfono, link directo de WhatsApp, correo, dirección, notas) y sus cotizaciones. Úsalo cuando el usuario no encuentre a un cliente en WhatsApp o pida "el número de…". Sin búsqueda lista todos.',
    annotations: LECTURA,
    inputSchema: {
      type: 'object',
      properties: {
        busqueda: { type: 'string', description: 'Texto a buscar (nombre, empresa, teléfono, correo o RUT)' },
        id: { type: 'string', description: 'Id exacto del cliente (opcional)' },
        limite: { type: 'integer', description: '1 a 100. Por defecto 20.' },
      },
    },
  },
  async run(a) {
    const r = await clientes.buscarClientes(a)
    if (!r.items.length) return ok('No encontré clientes con esa búsqueda.')
    return ok(`📇 Clientes — ${r.total}${r.truncado ? ` (mostrando ${r.items.length})` : ''}\n\n${r.items.map(fichaCliente).join('\n\n')}`)
  },
})

H.push({
  def: {
    name: 'crear_cliente',
    title: 'Crear cliente',
    description: 'Crea un cliente/contacto nuevo en Birth Studio. Exige nombre o empresa. Detecta duplicados por RUT, correo o nombre+empresa. Confirma los datos con el usuario antes de crear.',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: { ...CAMPOS_CLIENTE, permitir_duplicado: { type: 'boolean', description: 'Crear aunque exista uno parecido' } },
    },
  },
  async run(a) {
    const r = await clientes.crearCliente(a)
    if (!r.ok) return err(r)
    const c = r.cliente
    return ok(`✅ Cliente creado: ${clientes.nombreCompleto(c)}${c.empresa ? ` (${c.empresa})` : ''}${c.telefono ? ` · ${c.telefono}` : ''}${c.correo ? ` · ${c.correo}` : ''}\nid: ${c.id}`)
  },
})

H.push({
  def: {
    name: 'modificar_cliente',
    title: 'Modificar cliente',
    description: 'Modifica los datos de un cliente (teléfono, correo, empresa, RUT, dirección, notas, nombre). Identifícalo por id o por texto (nombre/empresa/teléfono); si hay varios coincidentes devuelve la lista para elegir. Solo cambia los campos enviados en "cambios".',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id del cliente' },
        cliente: { type: 'string', description: 'Nombre, empresa o teléfono para encontrarlo (si no tienes el id)' },
        cambios: { type: 'object', properties: CAMPOS_CLIENTE, description: 'Solo los campos a cambiar' },
      },
      required: ['cambios'],
    },
  },
  async run(a) {
    const r = await clientes.modificarCliente(a)
    if (!r.ok) return err(r)
    const cambios = Object.keys(a.cambios || {}).map(k => `${k}: "${r.antes[k] || ''}" → "${r.cliente[k] || ''}"`)
    return ok(`✅ Cliente actualizado: ${clientes.nombreCompleto(r.cliente)}\n${cambios.map(x => `• ${x}`).join('\n')}`)
  },
})

H.push({
  def: {
    name: 'eliminar_cliente',
    title: 'Eliminar cliente',
    description: 'Elimina un cliente. Primero llámala SIN confirmar para ver qué se borrará, pregunta al usuario, y luego llámala con confirmar=true. Sus cotizaciones no se borran.',
    annotations: BORRADO,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, cliente: { type: 'string', description: 'Nombre/empresa si no tienes el id' }, confirmar: CONFIRMAR },
    },
  },
  async run(a) {
    const r = await clientes.eliminarCliente(a)
    if (r.code === 'CONFIRM') return pedirConfirmacion(r)
    if (!r.ok) return err(r)
    return ok(`🗑️ Cliente eliminado: ${clientes.nombreCompleto(r.cliente)}.` + (r.cotizacionesHuerfanas ? ` Sus ${r.cotizacionesHuerfanas} cotización(es) se conservan.` : ''))
  },
})

// ─── COTIZACIONES ─────────────────────────────────────────────────────────────

function textoDetalle(r) {
  const c = r.cotizacion
  const cl = r.cliente || {}
  const l = [
    `📄 Cotización #${c.numero} — ${r.estadoEtiqueta}${['aceptada', 'terminada'].includes(c.estado) ? ` · Fase: ${r.faseEtiqueta}` : ''}`,
    `Cliente: ${cl.nombre || c.clienteNombre || '—'}${cl.empresa ? ` (${cl.empresa})` : ''}`,
  ]
  if (cl.telefono || cl.correo) l.push(`Contacto: ${[cl.telefono, cl.correo].filter(Boolean).join(' · ')}`)
  l.push(`Proyecto: ${c.descripcion || '—'} · Tipo: ${c.tipoProyecto || 'publicidad'}`)
  l.push(`Fecha: ${c.fecha || '—'} · Vence: ${c.fechaVencimiento || '—'}${c.enviadaAt ? ` · Enviada: ${String(c.enviadaAt).slice(0, 10)}` : ''}`)
  l.push('Ítems:')
  ;(c.items || []).forEach((i, n) => l.push(`  ${n + 1}. ${i.descripcion} — ${i.cantidad} × ${clp(i.precioUnitario)} = ${clp(i.total)}`))
  l.push(`Subtotal neto: ${clp(c.subtotal)}${c.montoDescuento > 0 ? ` (desc. ${c.descuento}%: -${clp(c.montoDescuento)})` : ''}${c.traslado > 0 ? ` · Traslado: ${clp(c.traslado)}` : ''}`)
  l.push(`IVA: ${clp(c.iva)} · TOTAL: ${clp(c.total)} · Anticipo: ${clp(c.anticipo)}`)
  l.push(`Pagado: ${clp(r.pagado)} · Saldo pendiente: ${clp(r.saldoPendiente)}`)
  if (r.pagos.length) r.pagos.forEach(p => l.push(`  💰 ${p.fecha} ${p.tipo || 'otro'} ${clp(p.monto)}${p.automatico ? ' (automático)' : ''}`))
  if (c.plazoEntrega) l.push(`Plazo: ${c.plazoEntrega}`)
  if (c.formaPago) l.push(`Pago: ${c.formaPago}`)
  if (Array.isArray(c.faseHistorial) && c.faseHistorial.length) {
    l.push(`Historial de fases: ${c.faseHistorial.map(h => `${cotizaciones.faseLabel(h.fase)} (${String(h.at).slice(0, 10)})`).join(' → ')}`)
  }
  if (r.seguimiento) l.push(`Link de seguimiento del cliente: ${r.seguimiento}`)
  return l.join('\n')
}

H.push({
  def: {
    name: 'ver_cotizacion',
    title: 'Ver cotización (detalle)',
    description: 'Muestra el detalle completo de una cotización por folio: cliente y contacto, ítems, totales, pagos, saldo, estado, fase del trabajo, historial y link de seguimiento. Úsalo antes de modificarla.',
    annotations: LECTURA,
    inputSchema: { type: 'object', properties: { folio: FOLIO }, required: ['folio'] },
  },
  async run(a) {
    const r = await cotizaciones.verCotizacion(a)
    return r.ok ? ok(textoDetalle(r)) : err(r)
  },
})

H.push({
  def: {
    name: 'modificar_cotizacion',
    title: 'Modificar cotización',
    description: 'Modifica una cotización existente por folio. Puedes cambiar descripción, cliente, ítems (reemplazar todos, agregar o quitar por número de línea), IVA, descuento %, traslado, plazo, forma de pago y validez. Recalcula totales igual que la web; si ya estaba aceptada/terminada ajusta los pagos automáticos. Para cambiar el estado usa cambiar_estado_cotizacion; para la fase, cambiar_fase_trabajo. Muestra los cambios al usuario y confírmalos antes.',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: {
        folio: FOLIO,
        cambios: {
          type: 'object',
          properties: {
            descripcion: { type: 'string', description: 'Descripción del proyecto' },
            cliente: { type: 'string', description: 'Cambiar a otro cliente (nombre/empresa)' },
            cliente_id: { type: 'string', description: 'Cambiar a otro cliente (id)' },
            tipo_proyecto: { type: 'string', enum: ['publicidad', 'estructuras'] },
            items: { type: 'array', items: ITEM, description: 'Reemplaza TODOS los ítems' },
            agregar_items: { type: 'array', items: ITEM, description: 'Ítems a agregar al final' },
            quitar_items: { type: 'array', items: { type: 'integer' }, description: 'Números de línea a quitar (1 = primera)' },
            con_iva: { type: 'boolean' },
            descuento_pct: { type: 'number', description: 'Descuento en % (0 a 100)' },
            traslado: { type: 'integer', description: 'Monto neto de traslado en CLP' },
            plazo_entrega: { type: 'string' },
            forma_pago: { type: 'string' },
            validez_dias: { type: 'integer' },
            incluye: { type: 'string' },
            no_incluye: { type: 'string' },
            fecha_inicio: { type: 'string', description: 'YYYY-MM-DD' },
            fecha_entrega: { type: 'string', description: 'YYYY-MM-DD' },
          },
        },
      },
      required: ['folio', 'cambios'],
    },
  },
  async run(a) {
    const r = await cotizaciones.modificarCotizacion(a)
    if (!r.ok) return err(r)
    const c = r.cotizacion
    let t = `✅ Cotización #${c.numero} actualizada (${Object.keys(a.cambios || {}).join(', ')}).`
    if (r.recalculado) t += `\nTotal: ${clp(r.antes.total)} → ${clp(c.total)} (neto ${clp(c.subtotal)} + IVA ${clp(c.iva)})`
    return ok(t)
  },
})

H.push({
  def: {
    name: 'cambiar_estado_cotizacion',
    title: 'Cambiar estado de cotización',
    description: 'Cambia el estado de una cotización: por_aceptar, aceptada, terminada o rechazada. Igual que la web: al ACEPTAR crea el abono automático del 50%; al TERMINAR registra el saldo final y pone la fase en "Entregado"; al reabrir revierte el saldo automático. Solo una aceptada puede pasar a terminada. Confirma con el usuario antes.',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: {
        folio: FOLIO,
        estado: { type: 'string', enum: ['por_aceptar', 'aceptada', 'terminada', 'rechazada'] },
        motivo: { type: 'string', description: 'Motivo (solo si es rechazada, opcional)' },
      },
      required: ['folio', 'estado'],
    },
  },
  async run(a) {
    const r = await cotizaciones.cambiarEstado(a)
    if (!r.ok) return err(r)
    const c = r.cotizacion
    let t = `✅ #${c.numero} (${c.clienteNombre || 'cliente'}): ${estadoTxt(r.antes)} → ${estadoTxt(c.estado)}`
    if (r.anticipo) t += `\n💰 Abono automático registrado: ${clp(r.anticipo.monto)}`
    if (r.pago) t += `\n💰 Saldo final registrado: ${clp(r.pago.monto)}`
    if (r.revertidos && r.revertidos.length) t += `\n↩️ Se revirtió el saldo automático.`
    if (c.estado === 'terminada') t += `\n📦 Fase: Entregado`
    return ok(t)
  },
})

H.push({
  def: {
    name: 'cambiar_fase_trabajo',
    title: 'Cambiar fase del trabajo',
    description: 'Actualiza la fase de avance de un trabajo aceptado: inicial (Fase inicial), mitad (A mitad de fase), termino (En término) o entregado. Guarda fecha y hora, activa el link público de seguimiento y devuelve un link de WhatsApp con el aviso al cliente ya escrito.',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: { folio: FOLIO, fase: { type: 'string', enum: ['inicial', 'mitad', 'termino', 'entregado'] } },
      required: ['folio', 'fase'],
    },
  },
  async run(a) {
    const r = await cotizaciones.cambiarFase(a)
    if (!r.ok) return err(r)
    const c = r.cotizacion
    return ok(
      `✅ #${c.numero}: ${cotizaciones.faseLabel(r.anterior)} → ${cotizaciones.faseLabel(c.fase)}\n` +
      `Seguimiento del cliente: ${r.seguimiento}\n` +
      `Avisar por WhatsApp (abre y aprieta Enviar): ${r.avisoWhatsApp}`)
  },
})

H.push({
  def: {
    name: 'eliminar_cotizacion',
    title: 'Eliminar cotización',
    description: 'Elimina una cotización por folio (y sus pagos automáticos). Primero llámala SIN confirmar para ver el resumen, pregunta al usuario, y luego con confirmar=true. No se puede deshacer.',
    annotations: BORRADO,
    inputSchema: { type: 'object', properties: { folio: FOLIO, confirmar: CONFIRMAR }, required: ['folio'] },
  },
  async run(a) {
    const r = await cotizaciones.eliminarCotizacion(a)
    if (r.code === 'CONFIRM') return pedirConfirmacion(r)
    if (!r.ok) return err(r)
    return ok(`🗑️ Cotización #${r.cotizacion.numero} eliminada.` + (r.ingresosManuales ? ` Quedan ${r.ingresosManuales} ingreso(s) manual(es) que estaban vinculados; revísalos con consultar_ingresos.` : ''))
  },
})

// ─── ENVÍOS ───────────────────────────────────────────────────────────────────

H.push({
  def: {
    name: 'enviar_cotizacion_correo',
    title: 'Enviar cotización por correo',
    description: 'Envía una cotización por correo al cliente (o a correo_destino) con el formato de Birth Studio: ítems, totales, anticipo, plazo y validez. Antes de enviar, confirma con el usuario el destinatario. Si el envío automático falla, devuelve un link de Gmail con el correo listo; en ese caso puedes ofrecer enviarlo con el conector de Gmail usando el texto devuelto.',
    annotations: EXTERNO,
    inputSchema: {
      type: 'object',
      properties: {
        folio: FOLIO,
        correo_destino: { type: 'string', description: 'Correo destino (por defecto el del cliente)' },
        asunto: { type: 'string', description: 'Asunto (por defecto "Cotización #N - Birth Studio SpA")' },
        mensaje: { type: 'string', description: 'Nota personal opcional que va al inicio' },
      },
      required: ['folio'],
    },
  },
  async run(a) {
    const r = await envios.enviarCorreo(a)
    if (r.enviado) return ok(`✅ Cotización #${r.cotizacion.numero} enviada a ${r.destino}.\nAsunto: ${r.asunto}`)
    if (!r.gmail) return err(r)
    return {
      isError: true,
      text:
        `⚠️ No se pudo enviar automáticamente (${r.error}).\n` +
        `Envíala con un toque desde Gmail: ${r.gmail}\n\n` +
        `Destinatario: ${r.destino}\nAsunto: ${r.asunto}\n\n${r.cuerpoTexto}`,
    }
  },
})

H.push({
  def: {
    name: 'enviar_cotizacion_whatsapp',
    title: 'Enviar cotización por WhatsApp',
    description: 'Prepara el envío de una cotización por WhatsApp al teléfono del cliente (o a telefono_destino): devuelve un link wa.me con el mensaje ya escrito (ítems, total, anticipo, validez). WhatsApp no permite enviar automáticamente desde un servidor: el usuario abre el link y aprieta "Enviar". Muestra el link al usuario como enlace clicable.',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: {
        folio: FOLIO,
        telefono_destino: { type: 'string', description: 'Teléfono destino (por defecto el del cliente)' },
        mensaje: { type: 'string', description: 'Nota personal opcional' },
        solo_resumen: { type: 'boolean', description: 'true = mensaje corto (solo total y validez) en vez del detalle' },
        marcar_enviada: { type: 'boolean', description: 'Marca la cotización como enviada (inicia el plazo de vigencia). Por defecto true.' },
      },
      required: ['folio'],
    },
  },
  async run(a) {
    const r = await envios.enviarWhatsApp(a)
    if (!r.ok) return err(r)
    return ok(
      (r.sinTelefono ? '⚠️ El cliente no tiene teléfono guardado: el link abre WhatsApp para elegir el contacto.\n' : '') +
      `📲 Abre este link y aprieta Enviar:\n${r.url}\n\nMensaje:\n${r.mensaje}`)
  },
})

// ─── GASTOS E INGRESOS ───────────────────────────────────────────────────────

H.push({
  def: {
    name: 'consultar_gastos',
    title: 'Consultar gastos (lista)',
    description: 'Lista los gastos uno por uno (con su id) de Birth o Personal en un período. Úsalo para revisar, corregir o eliminar un gasto. Para totales por categoría usa consultar_balance.',
    annotations: LECTURA,
    inputSchema: {
      type: 'object',
      properties: {
        ...PERIODO,
        ambito: AMBITO,
        categoria: { type: 'string', enum: [...CATEGORIAS, 'Retiro'] },
        busqueda: { type: 'string', description: 'Texto en descripción o notas' },
        limite: { type: 'integer', description: '1 a 200. Por defecto 30.' },
      },
    },
  },
  async run(a) {
    const r = await finanzas.listarGastos(a)
    if (!r.items.length) return ok(`No hay gastos en ${r.etiqueta} con esos filtros.`)
    const l = r.items.map(g => `• ${g.fecha} · ${g.descripcion} · ${clp(g.monto)} · ${g.categoria || 'Otros'} · ${ambitoTxt(g.ambito)}${g.notas ? ` · ${g.notas}` : ''}\n  id: ${g.id}`)
    return ok(`🧾 Gastos — ${r.etiqueta}: ${r.cantidad} por ${clp(r.total)}${r.truncado ? ` (mostrando ${r.items.length})` : ''}\n${l.join('\n')}`)
  },
})

H.push({
  def: {
    name: 'modificar_gasto',
    title: 'Modificar gasto',
    description: 'Corrige un gasto por su id (obtenlo con consultar_gastos): descripción, monto, fecha, categoría, notas o ámbito (birth/personal).',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        cambios: {
          type: 'object',
          properties: {
            descripcion: { type: 'string' }, monto: { type: 'integer' }, fecha: { type: 'string' },
            categoria: { type: 'string', enum: CATEGORIAS }, notas: { type: 'string' }, ambito: AMBITO,
          },
        },
      },
      required: ['id', 'cambios'],
    },
  },
  async run(a) {
    const r = await finanzas.modificarGasto(a)
    if (!r.ok) return err(r)
    const g = r.gasto
    return ok(`✅ Gasto actualizado: ${g.descripcion} · ${clp(g.monto)} · ${g.fecha} · ${g.categoria} · ${ambitoTxt(g.ambito)}`)
  },
})

H.push({
  def: {
    name: 'eliminar_gasto',
    title: 'Eliminar gasto',
    description: 'Elimina un gasto por id. Primero SIN confirmar para ver el resumen, pregunta al usuario, y luego con confirmar=true. Si el gasto movió inventario, revierte el stock.',
    annotations: BORRADO,
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, confirmar: CONFIRMAR }, required: ['id'] },
  },
  async run(a) {
    const r = await finanzas.eliminarGasto(a)
    if (r.code === 'CONFIRM') return pedirConfirmacion(r)
    if (!r.ok) return err(r)
    return ok(`🗑️ Gasto eliminado: ${r.gasto.descripcion} (${clp(r.gasto.monto)}).` + (r.stockRevertido ? ' Stock de inventario revertido.' : ''))
  },
})

H.push({
  def: {
    name: 'consultar_ingresos',
    title: 'Consultar ingresos (lista)',
    description: 'Lista los ingresos/pagos recibidos uno por uno (con su id) de Birth o Personal en un período, con la cotización vinculada. Úsalo para revisar, corregir o eliminar un ingreso.',
    annotations: LECTURA,
    inputSchema: {
      type: 'object',
      properties: { ...PERIODO, ambito: AMBITO, folio: FOLIO, limite: { type: 'integer', description: '1 a 200. Por defecto 30.' } },
    },
  },
  async run(a) {
    const r = await finanzas.listarIngresos(a)
    if (!r.items.length) return ok(`No hay ingresos en ${r.etiqueta} con esos filtros.`)
    const l = r.items.map(p => `• ${p.fecha} · ${clp(p.monto)} · ${p.tipo || 'otro'} · ${ambitoTxt(p.ambito)}${p.folio ? ` · ${p.folio} ${p.clienteNombre}` : ''}${p.automatico ? ' · automático' : ''}${p.notas ? ` · ${p.notas}` : ''}\n  id: ${p.id}`)
    return ok(`💵 Ingresos — ${r.etiqueta}: ${r.cantidad} por ${clp(r.total)}${r.truncado ? ` (mostrando ${r.items.length})` : ''}\n${l.join('\n')}`)
  },
})

H.push({
  def: {
    name: 'modificar_ingreso',
    title: 'Modificar ingreso',
    description: 'Corrige un ingreso por su id (obtenlo con consultar_ingresos): monto, fecha, tipo, notas, ámbito o folio de la cotización vinculada.',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        cambios: {
          type: 'object',
          properties: {
            monto: { type: 'integer' }, fecha: { type: 'string' },
            tipo: { type: 'string', enum: ['anticipo', 'saldo', 'total', 'otro'] },
            notas: { type: 'string' }, ambito: AMBITO,
            folio: { type: 'string', description: 'Folio a vincular ("" para desvincular)' },
          },
        },
      },
      required: ['id', 'cambios'],
    },
  },
  async run(a) {
    const r = await finanzas.modificarIngreso(a)
    if (!r.ok) return err(r)
    const p = r.ingreso
    return ok(`✅ Ingreso actualizado: ${clp(p.monto)} · ${p.fecha} · ${p.tipo} · ${ambitoTxt(p.ambito)}` +
      (r.automatico ? '\nℹ️ Era un pago automático de cotización.' : ''))
  },
})

H.push({
  def: {
    name: 'eliminar_ingreso',
    title: 'Eliminar ingreso',
    description: 'Elimina un ingreso por id. Primero SIN confirmar para ver el resumen, pregunta al usuario, y luego con confirmar=true. Si era un retiro Birth→Personal, borra también su gasto vinculado.',
    annotations: BORRADO,
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, confirmar: CONFIRMAR }, required: ['id'] },
  },
  async run(a) {
    const r = await finanzas.eliminarIngreso(a)
    if (r.code === 'CONFIRM') return pedirConfirmacion(r)
    if (!r.ok) return err(r)
    return ok(`🗑️ Ingreso eliminado: ${clp(r.ingreso.monto)} (${r.ingreso.fecha}).`)
  },
})

// ─── INVENTARIO ───────────────────────────────────────────────────────────────

const CAMPOS_MATERIAL = {
  nombre: { type: 'string' },
  grupo: { type: 'string', description: 'Grupo/categoría (ej: Acrílicos, LED)' },
  unidad: { type: 'string', enum: inventario.UNIDADES, description: 'Cómo se mide' },
  cantidad: { type: 'number', description: 'Stock actual' },
  stock_optimo: { type: 'number', description: 'Verde desde esta cantidad' },
  stock_minimo: { type: 'number', description: 'Rojo en esta cantidad o menos' },
  precio_unitario: { type: 'integer', description: 'Costo por unidad en CLP' },
  nota: { type: 'string' },
}

H.push({
  def: {
    name: 'crear_material',
    title: 'Crear material de inventario',
    description: 'Agrega un material nuevo al inventario de Birth Studio.',
    annotations: ESCRITURA,
    inputSchema: { type: 'object', properties: CAMPOS_MATERIAL, required: ['nombre'] },
  },
  async run(a) {
    const r = await inventario.crearMaterial(a)
    if (!r.ok) return err(r)
    const i = r.item
    return ok(`✅ Material creado: ${i.nombre} · ${i.cantidad} ${i.tipo}${i.precio ? ` · ${clp(i.precio)}/${i.tipo}` : ''}\nid: ${i.id}`)
  },
})

H.push({
  def: {
    name: 'modificar_material',
    title: 'Modificar material',
    description: 'Modifica un material del inventario (nombre, grupo, unidad, stock, umbrales, precio, nota). Identifícalo por id o nombre. Para registrar compras o consumos usa mover_stock (deja historial).',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' }, material: { type: 'string', description: 'Nombre del material si no tienes el id' },
        cambios: { type: 'object', properties: CAMPOS_MATERIAL },
      },
      required: ['cambios'],
    },
  },
  async run(a) {
    const r = await inventario.modificarMaterial(a)
    if (!r.ok) return err(r)
    return ok(`✅ Material actualizado: ${r.item.nombre} · stock ${r.item.cantidad} ${r.item.tipo}`)
  },
})

H.push({
  def: {
    name: 'eliminar_material',
    title: 'Eliminar material',
    description: 'Elimina un material del inventario. Primero SIN confirmar, pregunta al usuario, y luego con confirmar=true.',
    annotations: BORRADO,
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, material: { type: 'string' }, confirmar: CONFIRMAR } },
  },
  async run(a) {
    const r = await inventario.eliminarMaterial(a)
    if (r.code === 'CONFIRM') return pedirConfirmacion(r)
    if (!r.ok) return err(r)
    return ok(`🗑️ Material eliminado: ${r.item.nombre}.`)
  },
})

H.push({
  def: {
    name: 'mover_stock',
    title: 'Entrada / salida de stock',
    description: 'Registra una entrada (compra, reposición) o salida (uso en un trabajo, merma) de un material. Actualiza el stock y guarda el movimiento en el historial (kardex).',
    annotations: ESCRITURA,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' }, material: { type: 'string', description: 'Nombre del material si no tienes el id' },
        tipo: { type: 'string', enum: ['entrada', 'salida'] },
        cantidad: { type: 'number' },
        motivo: { type: 'string', description: 'Ej: "Compra Sodimac", "Trabajo #312"' },
        fecha: { type: 'string', description: 'YYYY-MM-DD (por defecto hoy)' },
        costo_unitario: { type: 'integer', description: 'Costo por unidad (opcional, en entradas)' },
        nota: { type: 'string' },
      },
      required: ['tipo', 'cantidad'],
    },
  },
  async run(a) {
    const r = await inventario.moverStock(a)
    if (!r.ok) return err(r)
    return ok(`✅ ${r.movimiento.tipo === 'entrada' ? '➕ Entrada' : '➖ Salida'} de ${r.movimiento.cantidad} ${r.item.tipo || ''} en ${r.item.nombre}: ${r.anterior} → ${r.nueva}`)
  },
})

module.exports = H
