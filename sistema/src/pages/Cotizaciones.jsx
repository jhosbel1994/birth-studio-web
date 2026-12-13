import { useState, useEffect, useRef } from 'react'
import {
  saveCotizacion, deleteCotizaciones, saveCliente,
  subscribeCotizaciones, subscribeClientes, syncPublicStats,
  saveGasto, deleteGastoConReversa, savePago, deletePago, subscribeGastos, subscribePagos,
  subscribeInventario, saveInventarioItem, updateCotizacionEstado, ensureAcceptedDeposit, ensureCompletedPayment,
  descontarMaterialesTrabajo, revertirMaterialesTrabajo, actualizarFaseCotizacion,
  asegurarSeguimientoToken,
} from '../utils/storage'
import { clp, fechaCorta, hoy, sumarDias, ESTADOS } from '../utils/formatters'
import { FASES, faseLabel, urlSeguimiento } from '../utils/fases'
import QRCode from 'qrcode'
import { generarCotizacionPDF } from '../utils/pdf'
import NombreCliente from '../components/NombreCliente'
import { opcionCliente, datosClienteCotizacion } from '../utils/clienteIdentidad'
import { enviarCotizacionEmailJS, abrirGmailCompose, buildWhatsAppUrl, buildDatosBancariosWhatsAppUrl, formatEmailJSError, buildSeguimientoWhatsAppUrl, buildSeguimientoGmailUrl } from '../utils/email'
import { CATEGORIAS, PRODUCTOS } from '../data/productos'
import { useLocation, useNavigate } from 'react-router-dom'
import AdjuntarPrototipo from '../components/AdjuntarPrototipo'
import ComprobanteCompra from '../components/ComprobanteCompra'
import { cargarDatosTransferencia } from '../utils/datosTransferencia'
import {
  markQuoteSent, shouldAutoReject, autoRejectedQuote, quoteTrackingLabel,
} from '../utils/cotizacionesWorkflow'
import {
  Plus, Download, Trash2, Edit2, X, Search,
  Eye, Mail, MessageCircle, FileText, MoreHorizontal, CheckCircle, AlertCircle, Loader2,
  BookOpen, Wallet, Boxes, ArrowUpFromLine, ArrowDownToLine,
  QrCode, Copy, Check, Link2, Landmark,
} from 'lucide-react'

// Catálogo plano para el selector — excluye calculadoras complejas
const SKIP = new Set(['tarjetas', 'bastidor', 'bandera_vela', 'volantes', 'pendon', 'manual', 'miscelaneos'])
const CATALOGO_PLANO = CATEGORIAS
  .filter(c => !SKIP.has(c.id))
  .flatMap(cat => (PRODUCTOS[cat.id] || []).map(p => ({ ...p, catLabel: cat.label })))

// ─── SELECTOR DE PRODUCTOS DEL CATÁLOGO ──────────────────────────────────────
function CatalogoPicker({ onAgregar, onClose }) {
  const [buscar, setBuscar] = useState('')

  const filtrados = buscar.length >= 1
    ? CATALOGO_PLANO.filter(p =>
        p.nombre.toLowerCase().includes(buscar.toLowerCase()) ||
        p.catLabel.toLowerCase().includes(buscar.toLowerCase())
      )
    : CATALOGO_PLANO

  const handleSelect = (producto) => {
    const needsDims = ['m2', 'ml'].includes(producto.unidad)
    const desc = needsDims
      ? `${producto.nombre} (ingresar medidas)`
      : producto.nombre
    const total = needsDims || producto.unidad === 'libre' ? 0 : producto.precio

    onAgregar({
      descripcion: desc,
      cantidad: 1,
      precioUnitario: producto.precio,
      total,
    })
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/60 z-[60] flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={onClose}>
      <div className="glass-panel bg-white/90 w-full md:max-w-md rounded-t-[32px] md:rounded-widget shadow-2xl flex flex-col max-h-[80vh]"
        onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div className="px-4 py-3 border-b border-white/50 flex items-center gap-3 shrink-0">
          <div className="flex-1 flex items-center gap-2 bg-white/50 rounded px-3 py-2">
            <Search size={14} className="text-on-surface-variant shrink-0" />
            <input
              value={buscar}
              onChange={e => setBuscar(e.target.value)}
              placeholder="Buscar producto o servicio..."
              autoFocus
              className="flex-1 bg-transparent text-sm font-dm focus:outline-none placeholder-on-surface-variant"
            />
          </div>
          <button onClick={onClose} className="text-on-surface-variant hover:text-on-surface p-1"><X size={16} /></button>
        </div>

        {/* Lista */}
        <div className="overflow-y-auto flex-1">
          {filtrados.length === 0 ? (
            <p className="py-10 text-center text-on-surface-variant text-sm font-dm">Sin resultados</p>
          ) : (
            filtrados.map(p => (
              <button key={p.id} onClick={() => handleSelect(p)}
                className="w-full flex items-center justify-between px-4 py-3 border-b border-white/50 hover:bg-white/50 active:bg-white/70 text-left transition-colors">
                <div className="flex-1 min-w-0 mr-3">
                  <p className="text-sm font-dm font-medium text-on-surface leading-snug">{p.nombre}</p>
                  <p className="text-[11px] text-on-surface-variant font-dm mt-0.5">{p.catLabel}</p>
                </div>
                <div className="text-right shrink-0">
                  {p.precio > 0 && (
                    <p className="text-sm font-dm font-semibold text-on-surface">
                      {clp(p.precio)}
                      <span className="text-[10px] text-on-surface-variant ml-1 font-normal">/{p.unidad}</span>
                    </p>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
        <div className="pb-safe shrink-0 h-2" />
      </div>
    </div>
  )
}

const EMPTY_COT = {
  clienteId: '', clienteNombre: '', clienteEmpresa: '', descripcion: '',
  fecha: hoy(), validez: 15,
  items: [],
  formaPago: 'Transferencia bancaria — 50% anticipo, 50% contra entrega',
  plazoEntrega: '', incluye: '', noIncluye: '',
  conIva: true, estado: 'por_aceptar',
  fechaInicio: '', fechaEntrega: '',
  descuento: 0, traslado: 0,
  tipoProyecto: 'publicidad', // 'publicidad' (Birth Studio) | 'estructuras' (Tensión)
}

// Debe replicar exactamente el cálculo de la creación (Cotizador.jsx) para que
// editar no altere los totales: aplica descuento sobre el subtotal bruto y suma
// el traslado a la base afecta a IVA (el traslado es un servicio afecto).
function calcularTotales(items, conIva, descuento = 0, traslado = 0) {
  const subtotalBruto = items.reduce((s, i) => s + (i.total || 0), 0)
  const pctDesc = Math.min(Math.max(parseFloat(descuento) || 0, 0), 100)
  const montoDescuento = pctDesc > 0 ? Math.round(subtotalBruto * pctDesc / 100) : 0
  const subtotal = subtotalBruto - montoDescuento
  const montoTraslado = Math.round(parseFloat(traslado) || 0)
  const baseAfecta = subtotal + montoTraslado
  const iva = conIva ? Math.round(baseAfecta * 0.19) : 0
  const total = baseAfecta + iva
  const anticipo = Math.round(total * 0.5)
  const saldo = total - anticipo
  return {
    subtotalBruto, subtotal, iva, total, anticipo, saldo,
    descuento: pctDesc, montoDescuento, traslado: montoTraslado,
  }
}

// ─── MODAL RESUMEN INLINE (sin PDF) ──────────────────────────────────────────
function ModalResumen({ cotizacion, cliente, onClose }) {
  const est = ESTADOS[cotizacion.estado] || ESTADOS.por_aceptar
  return (
    <div className="fixed inset-0 bg-black/60 flex items-end md:items-center justify-center z-50 p-0 md:p-4">
      <div className="glass-panel bg-white/90 w-full md:max-w-lg shadow-xl max-h-[92vh] overflow-y-auto rounded-t-[32px] md:rounded-widget">
        {/* Header */}
        <div className="sticky top-0 bg-on-surface px-5 py-4 flex items-center justify-between rounded-t-[32px] md:rounded-t-widget">
          <div>
            <p className="text-white/50 text-[10px] font-dm uppercase tracking-wider">Cotización</p>
            <h2 className="text-white font-barlow text-2xl font-bold tracking-wider">#{cotizacion.numero}</h2>
          </div>
          <div className="flex items-center gap-3">
            <span className={`text-xs px-2 py-1 rounded border ${est.color}`}>{est.label}</span>
            <button type="button" aria-label="Cerrar resumen" onClick={onClose} className="text-white/75 hover:text-white"><X size={18} /></button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Cliente + fecha */}
          <div className="grid grid-cols-2 gap-3 text-sm font-dm">
            <div>
              <p className="text-[10px] text-on-surface-variant uppercase tracking-wider mb-0.5">Cliente</p>
              <NombreCliente cliente={cliente} cotizacion={cotizacion} />
            </div>
            <div>
              <p className="text-[10px] text-on-surface-variant uppercase tracking-wider mb-0.5">Fecha</p>
              <p className="font-medium text-on-surface">{fechaCorta(cotizacion.fecha)}</p>
              {cotizacion.fechaVencimiento && <p className="text-xs text-on-surface-variant">Vence: {fechaCorta(cotizacion.fechaVencimiento)}</p>}
            </div>
          </div>

          {cotizacion.descripcion && (
            <div>
              <p className="text-[10px] text-on-surface-variant uppercase tracking-wider mb-1">Proyecto</p>
              <p className="text-sm text-on-surface-variant font-dm">{cotizacion.descripcion}</p>
            </div>
          )}

          {/* Items */}
          <div>
            <p className="text-[10px] text-on-surface-variant uppercase tracking-wider mb-2">Ítems</p>
            <div className="border border-white/50 rounded overflow-hidden">
              {(cotizacion.items || []).map((item, i) => (
                <div key={i} className={`flex items-center justify-between px-3 py-2.5 text-sm font-dm ${i > 0 ? 'border-t border-white/50' : ''}`}>
                  <div className="flex-1 min-w-0 mr-3">
                    <p className="font-medium text-on-surface truncate">{item.descripcion}</p>
                    <p className="text-xs text-on-surface-variant">{item.cantidad} × {clp(item.precioUnitario)}</p>
                  </div>
                  <span className="font-bold shrink-0">{clp(item.total)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Totales */}
          <div className="bg-white/50 rounded p-4 space-y-1.5">
            <div className="flex justify-between text-sm font-dm text-on-surface-variant">
              <span>Subtotal neto</span><span>{clp(cotizacion.subtotal)}</span>
            </div>
            {cotizacion.iva > 0 && (
              <div className="flex justify-between text-sm font-dm text-on-surface-variant">
                <span>IVA (19%)</span><span>{clp(cotizacion.iva)}</span>
              </div>
            )}
            <div className="flex justify-between font-barlow text-xl font-bold pt-1 border-t border-white/50">
              <span>TOTAL</span><span className="text-primary">{clp(cotizacion.total)}</span>
            </div>
            <div className="flex justify-between text-xs font-dm text-on-surface-variant">
              <span>Anticipo 50%</span><span>{clp(cotizacion.anticipo)}</span>
            </div>
          </div>

          {cotizacion.formaPago && (
            <div className="text-sm font-dm">
              <span className="text-on-surface-variant">Forma de pago: </span>
              <span className="text-on-surface">{cotizacion.formaPago}</span>
            </div>
          )}
          {cotizacion.plazoEntrega && (
            <div className="text-sm font-dm">
              <span className="text-on-surface-variant">Plazo: </span>
              <span className="text-on-surface">{cotizacion.plazoEntrega}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── MODAL PREVIEW PDF ────────────────────────────────────────────────────────
function ModalPreviewPDF({ url, filename, onClose, onDownload }) {
  return (
    <div className="fixed inset-0 bg-black/95 z-[60] flex flex-col">
      <div className="bg-on-surface px-4 py-3 flex items-center justify-between shrink-0">
        <div>
          <p className="text-white font-barlow text-base font-bold tracking-wide">VISTA PREVIA</p>
          <p className="text-white/30 text-[10px] font-dm truncate max-w-[200px]">{filename}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={onDownload}
            className="flex items-center gap-1.5 bg-primary text-white px-3 py-2 rounded text-xs font-dm hover:bg-red-700 transition-colors">
            <Download size={13} /> Descargar
          </button>
          <button onClick={onClose}
            className="p-2 text-white/40 hover:text-white border border-white/15 rounded transition-colors">
            <X size={15} />
          </button>
        </div>
      </div>
      <iframe src={url} className="flex-1 w-full bg-white" title="Vista previa" />
    </div>
  )
}

function ToastEnvio({ estado, onClose }) {
  if (!estado) return null
  const Icon = estado.tipo === 'enviando' ? Loader2 : estado.tipo === 'ok' ? CheckCircle : AlertCircle
  return (
    <div className="fixed left-2 right-2 bottom-[76px] md:left-auto md:right-5 md:bottom-5 md:w-80 z-[70]">
      <div className={`flex items-center gap-3 px-4 py-3 rounded-md border shadow-lg ${
        estado.tipo === 'error'
          ? 'bg-white border-primary text-on-surface'
          : 'bg-on-surface border-on-surface text-white'
      }`}>
        <Icon size={18} className={`${estado.tipo === 'enviando' ? 'animate-spin' : ''} ${estado.tipo === 'ok' ? 'text-primary' : ''}`} />
        <p className="flex-1 text-sm font-dm leading-snug">{estado.mensaje}</p>
        {estado.tipo !== 'enviando' && (
          <button onClick={onClose} className="text-current/45 hover:text-current"><X size={15} /></button>
        )}
      </div>
    </div>
  )
}

function ActionPill({ icon: Icon, label, tone = 'neutral', onClick, disabled }) {
  const styles = {
    neutral: 'bg-white/50 text-on-surface border-white/60 active:border-primary',
    black: 'bg-on-surface text-white border-on-surface active:bg-primary',
    red: 'bg-primary text-white border-primary active:bg-on-surface',
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`h-10 px-3 rounded-full border flex items-center justify-center gap-2 text-xs font-dm font-medium transition-colors disabled:opacity-45 ${styles[tone]}`}
    >
      <Icon size={15} strokeWidth={2} />
      <span>{label}</span>
    </button>
  )
}

// ─── MENÚ DE ACCIONES ─────────────────────────────────────────────────────────
function AccionesMenu({ cotizacion, clientes, onResumen, onVerPDF, onDescargar, onComprobante, onEditar, onEliminar, onEnviarEmail, onEnviarWhatsApp, onEnviarDatosBancarios, onFinanzas, onTerminar, onMateriales, onSeguimiento, onClose }) {
  const cliente = clientes.find(c => c.id === cotizacion.clienteId) || null

  const acciones = [
    {
      grupo: 'Ver',
      items: [
        { icon: Eye, label: 'Ver resumen', desc: 'Inline sin PDF', onClick: onResumen },
        { icon: Wallet, label: 'Finanzas del proyecto', desc: 'Abonos, materiales y residual', onClick: onFinanzas },
        { icon: FileText, label: 'Ver PDF', desc: 'Vista previa', onClick: onVerPDF },
        { icon: Download, label: 'Descargar PDF', desc: 'Guardar archivo', onClick: onDescargar },
        { icon: FileText, label: 'Comprobante de compra', desc: 'Documento no tributario', onClick: onComprobante },
      ]
    },
    {
      grupo: 'Compartir',
      items: [
        { icon: Mail, label: 'Enviar por email', desc: cliente?.correo || 'Pedir email', onClick: onEnviarEmail },
        { icon: MessageCircle, label: 'Enviar por WhatsApp', desc: cliente?.telefono || 'Sin teléfono guardado', onClick: onEnviarWhatsApp },
        { icon: Landmark, label: 'Enviar datos bancarios', desc: 'Cuenta lista para WhatsApp', onClick: onEnviarDatosBancarios },
      ]
    },
    {
      grupo: 'Gestión',
      items: [
        cotizacion.estado === 'aceptada' && { icon: CheckCircle, label: 'Trabajo terminado', desc: 'Registrar saldo pendiente', onClick: onTerminar },
        ['aceptada', 'terminada'].includes(cotizacion.estado) && { icon: QrCode, label: 'Fases / Seguimiento', desc: cotizacion.fase ? `Avance: ${faseLabel(cotizacion.fase)}` : 'Compartir avance con el cliente', onClick: onSeguimiento },
        ['aceptada', 'terminada'].includes(cotizacion.estado) && { icon: Boxes, label: 'Materiales del trabajo', desc: cotizacion.materialesDescontados ? 'Descontados del inventario' : 'Descontar del inventario', onClick: onMateriales },
        { icon: Edit2, label: 'Editar', desc: '', onClick: onEditar },
        { icon: Trash2, label: 'Eliminar', desc: '', onClick: onEliminar, danger: true },
      ].filter(Boolean)
    },
  ]

  return (
    <div className="fixed inset-0 bg-black/40 z-40 flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={onClose}>
      <div
        className="glass-panel bg-white/90 w-full md:max-w-xs rounded-t-[32px] md:rounded-widget shadow-2xl flex flex-col max-h-[85vh]"
        onClick={e => e.stopPropagation()}>

        {/* Header del menú — fijo arriba */}
        <div className="px-4 py-3 border-b border-white/50 flex items-center justify-between shrink-0">
          <div>
            <p className="font-barlow font-bold text-on-surface">#{cotizacion.numero}</p>
            <p className="text-xs text-on-surface-variant font-dm">{cotizacion.clienteNombre || '—'} · {clp(cotizacion.total)}</p>
          </div>
          <button onClick={onClose} className="text-on-surface-variant hover:text-on-surface p-1"><X size={16} /></button>
        </div>

        {/* Acciones con scroll si no caben */}
        <div className="overflow-y-auto flex-1">
          {acciones.map(grupo => (
            <div key={grupo.grupo}>
              <p className="px-4 pt-3 pb-1 text-[9px] font-dm uppercase tracking-widest text-on-surface-variant">{grupo.grupo}</p>
              {grupo.items.map(({ icon: Icon, label, desc, onClick, danger }) => (
                <button key={label} onClick={onClick}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-white/50 transition-colors active:bg-white/70 ${danger ? 'text-primary' : 'text-on-surface'}`}>
                  <Icon size={17} strokeWidth={1.75} className={danger ? 'text-primary' : 'text-on-surface-variant'} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-dm font-medium">{label}</p>
                    {desc && <p className="text-[10px] text-on-surface-variant truncate">{desc}</p>}
                  </div>
                </button>
              ))}
            </div>
          ))}
        </div>

        {/* Botón eliminar fijo al fondo — siempre visible */}
        <div className="border-t border-white/50 shrink-0">
          <button onClick={onEliminar}
            className="w-full flex items-center justify-center gap-2 px-4 py-3.5 text-primary hover:bg-red-50 active:bg-red-100 transition-colors">
            <Trash2 size={16} />
            <span className="text-sm font-dm font-semibold">Eliminar cotización</span>
          </button>
          <div className="pb-safe" />
        </div>
      </div>
    </div>
  )
}

// ─── MODAL COTIZACIÓN (crear/editar) ─────────────────────────────────────────
function MobileItemCard({ item, idx, onChange, onDelete }) {
  const set = (k, v) => {
    const updated = { ...item, [k]: v }
    if (k === 'cantidad' || k === 'precioUnitario') {
      updated.total = Math.round((updated.cantidad || 0) * (updated.precioUnitario || 0))
    }
    onChange(idx, updated)
  }
  return (
    <div className="border border-white/50 rounded p-3 space-y-2">
      <div className="flex gap-2">
        <input value={item.descripcion} onChange={e => set('descripcion', e.target.value)}
          placeholder="Descripción del ítem"
          className="flex-1 min-w-0 border border-white/50 rounded px-2 py-1.5 text-sm font-dm focus:outline-none focus:border-on-surface" />
        <button type="button" onClick={() => onDelete(idx)} className="shrink-0 p-1.5 text-on-surface-variant active:text-primary">
          <X size={14} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] text-on-surface-variant font-dm uppercase tracking-wider mb-0.5">Cant.</label>
          <input type="number" min="0" value={item.cantidad} onChange={e => set('cantidad', parseFloat(e.target.value) || 0)}
            className="w-full border border-white/50 rounded px-2 py-1.5 text-sm font-dm text-center focus:outline-none focus:border-on-surface" />
        </div>
        <div>
          <label className="block text-[10px] text-on-surface-variant font-dm uppercase tracking-wider mb-0.5">Precio unit.</label>
          <input type="number" min="0" value={item.precioUnitario} onChange={e => set('precioUnitario', parseFloat(e.target.value) || 0)}
            className="w-full border border-white/50 rounded px-2 py-1.5 text-sm font-dm text-right focus:outline-none focus:border-on-surface" />
        </div>
      </div>
      <div className="flex justify-between items-center pt-0.5 border-t border-white/50">
        <span className="text-xs text-on-surface-variant font-dm">Total</span>
        <span className="font-barlow text-base font-bold text-on-surface">{clp(item.total)}</span>
      </div>
    </div>
  )
}

function ItemRow({ item, idx, onChange, onDelete }) {
  const set = (k, v) => {
    const updated = { ...item, [k]: v }
    if (k === 'cantidad' || k === 'precioUnitario') {
      updated.total = Math.round((updated.cantidad || 0) * (updated.precioUnitario || 0))
    }
    onChange(idx, updated)
  }
  return (
    <tr className="border-b border-white/50">
      <td className="py-2 pr-2">
        <input value={item.descripcion} onChange={e => set('descripcion', e.target.value)}
          className="w-full border border-white/50 rounded px-2 py-1.5 text-sm font-dm focus:outline-none focus:border-on-surface" />
      </td>
      <td className="py-2 px-2 w-16">
        <input type="number" min="0" value={item.cantidad} onChange={e => set('cantidad', parseFloat(e.target.value) || 0)}
          className="w-full border border-white/50 rounded px-2 py-1.5 text-sm font-dm text-center focus:outline-none focus:border-on-surface" />
      </td>
      <td className="py-2 px-2 w-28">
        <input type="number" min="0" value={item.precioUnitario} onChange={e => set('precioUnitario', parseFloat(e.target.value) || 0)}
          className="w-full border border-white/50 rounded px-2 py-1.5 text-sm font-dm text-right focus:outline-none focus:border-on-surface" />
      </td>
      <td className="py-2 pl-2 w-28 text-right font-medium text-sm font-dm pr-2">{clp(item.total)}</td>
      <td className="py-2 w-8">
        <button onClick={() => onDelete(idx)} className="p-1 text-on-surface-variant hover:text-primary"><X size={13} /></button>
      </td>
    </tr>
  )
}

function ModalCotizacion({ cotizacion, clientes, onClose, onSave }) {
  const [form, setForm] = useState(cotizacion?.id ? { ...EMPTY_COT, ...cotizacion } : { ...EMPTY_COT })
  const [nuevoCliente, setNuevoCliente] = useState(false)
  const [ncForm, setNcForm] = useState({ nombre: '', empresa: '', rut: '', ciudad: '', correo: '', telefono: '' })
  const [showCatalog, setShowCatalog] = useState(false)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const totales = calcularTotales(form.items, form.conIva, form.descuento, form.traslado)
  const fechaVencimiento = sumarDias(form.fecha, parseInt(form.validez) || 15)
  const agregarItem = () => set('items', [...form.items, { descripcion: '', cantidad: 1, precioUnitario: 0, total: 0 }])
  const agregarDesde = (item) => set('items', [...form.items, { ...item }])
  const updateItem = (idx, item) => { const items = [...form.items]; items[idx] = item; set('items', items) }
  const deleteItem = (idx) => set('items', form.items.filter((_, i) => i !== idx))

  const handleClienteChange = (id, cliente = clientes.find(c => c.id === id)) => {
    setForm(f => ({ ...f, clienteId: id, ...datosClienteCotizacion(cliente) }))
  }
  const crearCliente = async () => {
    if (!ncForm.nombre.trim()) return
    const c = await saveCliente(ncForm)
    handleClienteChange(c.id, c)
    setNuevoCliente(false)
  }
  const handleSubmit = (e) => {
    e.preventDefault()
    const cliente = clientes.find(c => c.id === form.clienteId)
    onSave({ ...form, ...totales, fechaVencimiento, ...datosClienteCotizacion(cliente, form) })
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-end md:items-center justify-center z-50 overflow-auto">
      <div className="glass-panel bg-white/90 w-full md:max-w-2xl shadow-xl md:my-4 rounded-t-[32px] md:rounded-widget max-h-[95vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/40 sticky top-0 bg-white/90 backdrop-blur-xl rounded-t-[32px] md:rounded-t-widget">
          <h2 className="font-barlow text-xl font-bold tracking-wide">
            {cotizacion?.id ? `EDITAR #${cotizacion.numero}` : 'NUEVA COTIZACIÓN'}
          </h2>
          <button onClick={onClose} className="text-on-surface-variant hover:text-on-surface"><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Tipo de proyecto — define que marca sale en el PDF */}
          <div>
            <label className="block text-xs text-on-surface-variant mb-1.5 font-dm uppercase tracking-wider">¿Qué tipo de proyecto quieres realizar? *</label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => set('tipoProyecto', 'publicidad')}
                className={`px-3 py-2.5 rounded border text-sm font-dm font-medium transition-colors ${
                  form.tipoProyecto === 'publicidad'
                    ? 'border-on-surface bg-on-surface text-white'
                    : 'border-white/50 text-on-surface-variant hover:border-on-surface'
                }`}>
                Publicidad — Birth Studio
              </button>
              <button type="button" onClick={() => set('tipoProyecto', 'estructuras')}
                className={`px-3 py-2.5 rounded border text-sm font-dm font-medium transition-colors ${
                  form.tipoProyecto === 'estructuras'
                    ? 'border-on-surface bg-on-surface text-white'
                    : 'border-white/50 text-on-surface-variant hover:border-on-surface'
                }`}>
                Estructuras — Tensión
              </button>
            </div>
          </div>

          {/* Cliente */}
          <div>
            <label className="block text-xs text-on-surface-variant mb-1.5 font-dm uppercase tracking-wider">Cliente *</label>
            {!nuevoCliente ? (
              <div className="flex gap-2">
                <select value={form.clienteId} onChange={e => handleClienteChange(e.target.value)}
                  className="flex-1 border border-white/50 rounded px-3 py-2.5 text-sm font-dm focus:outline-none focus:border-on-surface bg-white">
                  <option value="">Seleccionar cliente...</option>
                  {clientes.map(c => <option key={c.id} value={c.id}>{opcionCliente(c)}</option>)}
                </select>
                <button type="button" onClick={() => setNuevoCliente(true)}
                  className="px-3 border border-white/50 rounded text-sm font-dm text-on-surface-variant hover:border-on-surface whitespace-nowrap py-2.5">
                  + Nuevo
                </button>
              </div>
            ) : (
              <div className="border border-white/50 rounded p-3 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <input placeholder="Empresa o razón social" value={ncForm.empresa} onChange={e => setNcForm(f => ({ ...f, empresa: e.target.value }))}
                    className="min-w-0 border border-white/50 rounded px-3 py-2 text-sm font-dm focus:outline-none focus:border-on-surface" />
                  <input placeholder="Nombre de contacto *" value={ncForm.nombre} onChange={e => setNcForm(f => ({ ...f, nombre: e.target.value }))}
                    className="min-w-0 border border-white/50 rounded px-3 py-2 text-sm font-dm focus:outline-none focus:border-on-surface" />
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={crearCliente}
                    className="bg-on-surface text-white px-4 py-2 rounded text-sm font-dm hover:bg-primary transition-colors">
                    Crear y seleccionar
                  </button>
                  <button type="button" onClick={() => setNuevoCliente(false)} className="text-sm font-dm text-on-surface-variant">Cancelar</button>
                </div>
              </div>
            )}
          </div>

          {/* Fechas */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Fecha', key: 'fecha', type: 'date' },
              { label: 'Validez (días)', key: 'validez', type: 'number' },
              { label: 'Inicio trabajo', key: 'fechaInicio', type: 'date' },
              { label: 'Fecha entrega', key: 'fechaEntrega', type: 'date' },
            ].map(({ label, key, type }) => (
              <div key={key}>
                <label className="block text-xs text-on-surface-variant mb-1 font-dm uppercase tracking-wider">{label}</label>
                <input type={type} value={form[key]} onChange={e => set(key, type === 'number' ? parseInt(e.target.value) || 15 : e.target.value)}
                  className="w-full border border-white/50 rounded px-3 py-2.5 text-sm font-dm focus:outline-none focus:border-on-surface" />
              </div>
            ))}
          </div>

          {/* Descripción */}
          <div>
            <label className="block text-xs text-on-surface-variant mb-1 font-dm uppercase tracking-wider">Descripción del proyecto</label>
            <textarea value={form.descripcion} onChange={e => set('descripcion', e.target.value)} rows={2}
              className="w-full border border-white/50 rounded px-3 py-2.5 text-sm font-dm focus:outline-none focus:border-on-surface resize-none" />
          </div>

          {/* Prototipo del letrero (opcional) */}
          <AdjuntarPrototipo value={form.prototipoImg || null} onChange={(v) => set('prototipoImg', v)} />

          {/* Ítems */}
          <div>
            {showCatalog && (
              <CatalogoPicker
                onAgregar={agregarDesde}
                onClose={() => setShowCatalog(false)}
              />
            )}
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs text-on-surface-variant font-dm uppercase tracking-wider">Ítems</label>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setShowCatalog(true)}
                  className="flex items-center gap-1 text-xs font-dm text-on-surface border border-white/50 rounded px-2.5 py-1 hover:border-on-surface hover:bg-white/50 transition-colors">
                  <BookOpen size={11} /> Catálogo
                </button>
                <button type="button" onClick={agregarItem}
                  className="flex items-center gap-1 text-xs font-dm text-on-surface hover:text-primary">
                  <Plus size={12} /> Manual
                </button>
              </div>
            </div>
            {/* Móvil: cards */}
            <div className="md:hidden space-y-2">
              {form.items.length === 0 ? (
                <p className="text-center py-5 text-on-surface-variant text-sm font-dm">Sin ítems</p>
              ) : form.items.map((item, idx) => (
                <MobileItemCard key={idx} item={item} idx={idx} onChange={updateItem} onDelete={deleteItem} />
              ))}
            </div>
            {/* Desktop: tabla */}
            <div className="hidden md:block border border-white/50 rounded overflow-hidden overflow-x-auto">
              <table className="w-full text-sm min-w-[400px]">
                <thead className="bg-white/50">
                  <tr>
                    <th className="text-left px-3 py-2 text-xs text-on-surface-variant font-medium uppercase tracking-wider">Descripción</th>
                    <th className="text-center px-2 py-2 text-xs text-on-surface-variant font-medium uppercase tracking-wider w-16">Cant.</th>
                    <th className="text-right px-2 py-2 text-xs text-on-surface-variant font-medium uppercase tracking-wider w-28">P. Unit.</th>
                    <th className="text-right px-2 py-2 text-xs text-on-surface-variant font-medium uppercase tracking-wider w-28">Total</th>
                    <th className="w-8"></th>
                  </tr>
                </thead>
                <tbody className="px-3">
                  {form.items.length === 0 ? (
                    <tr><td colSpan={5} className="text-center py-5 text-on-surface-variant text-sm font-dm">Sin ítems</td></tr>
                  ) : form.items.map((item, idx) => (
                    <ItemRow key={idx} item={item} idx={idx} onChange={updateItem} onDelete={deleteItem} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Forma pago, totales */}
          <div className="flex flex-col md:flex-row items-start gap-4">
            <div className="flex-1 space-y-3">
              <div>
                <label className="block text-xs text-on-surface-variant mb-1 font-dm uppercase tracking-wider">Forma de pago</label>
                <input value={form.formaPago} onChange={e => set('formaPago', e.target.value)}
                  className="w-full border border-white/50 rounded px-3 py-2.5 text-sm font-dm focus:outline-none focus:border-on-surface" />
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1 font-dm uppercase tracking-wider">Plazo de entrega</label>
                <input value={form.plazoEntrega} onChange={e => set('plazoEntrega', e.target.value)} placeholder="5 días hábiles"
                  className="w-full border border-white/50 rounded px-3 py-2.5 text-sm font-dm focus:outline-none focus:border-on-surface" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1 font-dm uppercase tracking-wider">Incluye</label>
                  <textarea value={form.incluye} onChange={e => set('incluye', e.target.value)} rows={2}
                    className="w-full border border-white/50 rounded px-3 py-2 text-sm font-dm focus:outline-none focus:border-on-surface resize-none" />
                </div>
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1 font-dm uppercase tracking-wider">No incluye</label>
                  <textarea value={form.noIncluye} onChange={e => set('noIncluye', e.target.value)} rows={2}
                    className="w-full border border-white/50 rounded px-3 py-2 text-sm font-dm focus:outline-none focus:border-on-surface resize-none" />
                </div>
              </div>
            </div>

            {/* Totales */}
            <div className="w-full md:w-48 border border-white/50 rounded p-4 space-y-2 shrink-0">
              <label className="flex items-center gap-2 text-sm font-dm cursor-pointer mb-3">
                <input type="checkbox" checked={form.conIva} onChange={e => set('conIva', e.target.checked)} className="accent-primary" />
                <span className="text-on-surface-variant">IVA (19%)</span>
              </label>
              <div className="grid grid-cols-2 gap-2 mb-1">
                <div>
                  <label className="block text-[10px] text-on-surface-variant mb-0.5 font-dm uppercase tracking-wider">Desc. %</label>
                  <input type="number" min="0" max="100" step="1" value={form.descuento ?? 0}
                    onChange={e => set('descuento', e.target.value)}
                    className="w-full border border-white/50 rounded px-2 py-1.5 text-sm font-dm focus:outline-none focus:border-on-surface" />
                </div>
                <div>
                  <label className="block text-[10px] text-on-surface-variant mb-0.5 font-dm uppercase tracking-wider">Traslado $</label>
                  <input type="number" min="0" step="1000" value={form.traslado ?? 0}
                    onChange={e => set('traslado', e.target.value)}
                    className="w-full border border-white/50 rounded px-2 py-1.5 text-sm font-dm focus:outline-none focus:border-on-surface" />
                </div>
              </div>
              <div className="flex justify-between text-sm font-dm text-on-surface-variant">
                <span>Subtotal</span><span>{clp(totales.subtotalBruto)}</span>
              </div>
              {totales.montoDescuento > 0 && (
                <div className="flex justify-between text-sm font-dm text-on-surface-variant">
                  <span>Descuento ({totales.descuento}%)</span><span>-{clp(totales.montoDescuento)}</span>
                </div>
              )}
              {totales.traslado > 0 && (
                <div className="flex justify-between text-sm font-dm text-on-surface-variant">
                  <span>Traslado</span><span>{clp(totales.traslado)}</span>
                </div>
              )}
              {form.conIva && (
                <div className="flex justify-between text-sm font-dm text-on-surface-variant">
                  <span>IVA</span><span>{clp(totales.iva)}</span>
                </div>
              )}
              <div className="border-t border-white/50 pt-2 flex justify-between font-barlow text-lg font-bold text-on-surface">
                <span>TOTAL</span><span>{clp(totales.total)}</span>
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1 font-dm uppercase tracking-wider">Estado</label>
                <select value={form.estado} onChange={e => set('estado', e.target.value)}
                  className="w-full border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface bg-white">
                  <option value="por_aceptar">Por aceptar</option>
                  <option value="aceptada">Aceptada</option>
                  {form.estado === 'terminada' && <option value="terminada">Terminada</option>}
                  <option value="rechazada">Rechazada</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-2 border-t border-white/50">
            <button type="submit"
              className="flex-1 bg-on-surface text-white py-3 rounded text-sm font-dm font-medium hover:bg-primary transition-colors">
              {cotizacion?.id ? 'Guardar cambios' : 'Crear cotización'}
            </button>
            <button type="button" onClick={onClose}
              className="px-5 border border-white/50 rounded text-sm font-dm text-on-surface-variant hover:border-on-surface transition-colors">
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── MODAL CONFIRMAR BORRADO ──────────────────────────────────────────────────
function ConfirmDeleteModal({ cotizaciones, onConfirm, onCancel }) {
  const items = cotizaciones || []
  const single = items.length === 1 ? items[0] : null
  return (
    <div className="fixed inset-0 bg-black/60 flex items-end md:items-center justify-center z-[80] p-0 md:p-4">
      <div className="glass-panel bg-white/90 rounded-t-[32px] md:rounded-widget w-full md:max-w-sm shadow-2xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center shrink-0">
            <Trash2 size={18} className="text-primary" />
          </div>
          <div>
            <p className="font-barlow font-bold text-on-surface text-lg leading-tight">
              ¿Eliminar {single ? 'cotización' : `${items.length} cotizaciones`}?
            </p>
            {single && <p className="text-xs text-on-surface-variant font-dm mt-0.5">#{single.numero} · {single.clienteNombre || '—'}</p>}
          </div>
        </div>
        <p className="text-sm text-on-surface-variant font-dm">
          Esta acción no se puede deshacer. También se quitarán sus abonos automáticos; los pagos ingresados manualmente se conservarán.
        </p>
        <div className="flex gap-3 pt-1 pb-safe">
          <button onClick={onCancel}
            className="flex-1 border border-white/50 rounded py-2.5 text-sm font-dm text-on-surface-variant hover:border-on-surface transition-colors">
            Cancelar
          </button>
          <button onClick={onConfirm}
            className="flex-1 bg-primary text-white rounded py-2.5 text-sm font-dm font-medium hover:bg-red-700 transition-colors">
            Sí, eliminar
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── FINANZAS POR COTIZACIÓN ──────────────────────────────────────────────────
// Panel propio de cada cotización: abonos recibidos, materiales comprados
// (gastos etiquetados a esta cotización) y el residual del abono. Los abonos y
// gastos que se registran acá quedan vinculados por `cotizacionId` y ruedan
// automáticamente al Gastos & Finanzas general.
function FinanzasCotizacion({ cotizacion, onClose }) {
  const [gastos, setGastos] = useState([])
  const [pagos, setPagos] = useState([])
  const [inventario, setInventario] = useState([])
  const [formMat, setFormMat] = useState(null)   // { descripcion, monto, fecha, inventarioId, cantidad, movimiento } | null
  const [formAbono, setFormAbono] = useState(null) // { monto, fecha, tipo, notas } | null
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    const u1 = subscribeGastos(setGastos)
    const u2 = subscribePagos(setPagos)
    const u3 = subscribeInventario(setInventario)
    return () => { u1(); u2(); u3() }
  }, [])

  const misGastos = gastos.filter(g => g.cotizacionId === cotizacion.id)
  const misPagos = pagos.filter(p => p.cotizacionId === cotizacion.id)

  const totalMateriales = misGastos.reduce((s, g) => s + (g.monto || 0), 0)
  const totalAbonos = misPagos.reduce((s, p) => s + (p.monto || 0), 0)
  const saldoPorCobrar = (cotizacion.total || 0) - totalAbonos
  const residual = totalAbonos - totalMateriales

  const nuevoFormMat = () => setFormMat({ descripcion: '', monto: '', fecha: hoy(), inventarioId: '', cantidad: '', movimiento: 'descontar' })

  // Al elegir un ítem del inventario: autocompleta nombre y calcula el monto.
  const elegirInventario = (id) => {
    const item = inventario.find(i => i.id === id)
    setFormMat(f => {
      if (!item) return { ...f, inventarioId: '' }
      const cant = parseFloat(f.cantidad) || 1
      return {
        ...f,
        inventarioId: id,
        descripcion: f.descripcion?.trim() ? f.descripcion : item.nombre,
        cantidad: f.cantidad || 1,
        monto: String(Math.round(cant * (item.precio || 0))),
      }
    })
  }

  const cambiarCantidad = (v) => {
    setFormMat(f => {
      const item = inventario.find(i => i.id === f.inventarioId)
      const cant = parseFloat(v) || 0
      // Si hay ítem de inventario, recalcula el monto sugerido
      return { ...f, cantidad: v, monto: item ? String(Math.round(cant * (item.precio || 0))) : f.monto }
    })
  }

  // Ajusta el stock del inventario según el movimiento elegido.
  const moverStock = async (inventarioId, cantidad, movimiento) => {
    if (!inventarioId || !cantidad || movimiento === 'ninguno') return
    const item = inventario.find(i => i.id === inventarioId)
    if (!item) return
    const delta = movimiento === 'sumar' ? cantidad : -cantidad
    await saveInventarioItem({ ...item, cantidad: Math.max(0, (item.cantidad || 0) + delta) })
  }

  const guardarMaterial = async () => {
    const monto = parseFloat(formMat.monto)
    if (!formMat.descripcion?.trim() || isNaN(monto) || monto < 0) return
    const cantidad = parseFloat(formMat.cantidad) || 0
    const vinculado = !!formMat.inventarioId && cantidad > 0
    const movimiento = vinculado ? formMat.movimiento : 'ninguno'
    setGuardando(true)
    try {
      await saveGasto({
        descripcion: formMat.descripcion.trim(),
        monto: Math.round(monto),
        fecha: formMat.fecha || hoy(),
        categoria: 'Materiales',
        notas: `Proyecto #${cotizacion.numero}`,
        cotizacionId: cotizacion.id,
        inventarioId: vinculado ? formMat.inventarioId : null,
        inventarioCantidad: vinculado ? cantidad : null,
        inventarioMovimiento: vinculado ? movimiento : null,
      })
      await moverStock(formMat.inventarioId, cantidad, movimiento)
      setFormMat(null)
    } finally { setGuardando(false) }
  }

  // Borra un material; la reversa del stock la maneja la función centralizada.
  const borrarMaterial = async (g) => {
    await deleteGastoConReversa(g)
  }

  const guardarAbono = async () => {
    const monto = parseFloat(formAbono.monto)
    if (isNaN(monto) || monto <= 0) return
    setGuardando(true)
    try {
      await savePago({
        cotizacionId: cotizacion.id,
        monto: Math.round(monto),
        fecha: formAbono.fecha || hoy(),
        tipo: formAbono.tipo || 'anticipo',
        notas: formAbono.notas || '',
      })
      setFormAbono(null)
    } finally { setGuardando(false) }
  }

  const Card = ({ label, valor, tono }) => (
    <div className="rounded-xl border border-white/50 bg-white/60 px-3 py-2.5">
      <p className="text-[10px] font-dm uppercase tracking-wider text-on-surface-variant">{label}</p>
      <p className={`font-barlow text-lg font-bold ${tono || 'text-on-surface'}`}>{clp(valor)}</p>
    </div>
  )

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[80] p-0 md:p-4">
      <div className="glass-panel bg-white/90 rounded-t-[32px] md:rounded-widget w-full max-w-lg shadow-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 md:px-6 py-4 border-b border-white/40 sticky top-0 bg-white/90 backdrop-blur-xl rounded-t-[32px] md:rounded-t-widget z-10">
          <div>
            <h2 className="font-barlow text-xl font-bold tracking-wide">FINANZAS DEL PROYECTO</h2>
            <p className="text-xs text-on-surface-variant font-dm">#{cotizacion.numero} · {cotizacion.clienteNombre || '—'}</p>
          </div>
          <button onClick={onClose} className="text-on-surface-variant hover:text-on-surface"><X size={18} /></button>
        </div>

        <div className="p-5 md:p-6 space-y-5">
          {/* Resumen */}
          <div className="grid grid-cols-2 gap-2">
            <Card label="Total cotización" valor={cotizacion.total || 0} />
            <Card label="Abonos recibidos" valor={totalAbonos} tono="text-green-700" />
            <Card label="Saldo por cobrar" valor={saldoPorCobrar} tono={saldoPorCobrar > 0 ? 'text-primary' : 'text-green-700'} />
            <Card label="Materiales comprados" valor={totalMateriales} tono="text-on-surface" />
          </div>
          <div className="rounded-xl border-2 border-on-surface bg-on-surface text-white px-4 py-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-dm uppercase tracking-wider text-white/60">Residual del abono</p>
              <p className="text-[11px] font-dm text-white/50">Abonos − materiales</p>
            </div>
            <p className={`font-barlow text-2xl font-bold ${residual >= 0 ? 'text-green-400' : 'text-red-300'}`}>{clp(residual)}</p>
          </div>

          {/* ── Materiales / gastos del proyecto ── */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-barlow text-sm font-bold tracking-wider text-on-surface uppercase">Materiales comprados</h3>
              {!formMat && (
                <button onClick={nuevoFormMat}
                  className="flex items-center gap-1 text-xs font-dm font-medium text-primary hover:underline">
                  <Plus size={14} /> Agregar material
                </button>
              )}
            </div>
            {misGastos.length === 0 && !formMat && (
              <p className="text-xs text-on-surface-variant font-dm py-2">Sin materiales registrados para este proyecto.</p>
            )}
            <div className="space-y-1.5">
              {misGastos.map(g => (
                <div key={g.id} className="flex items-center justify-between gap-2 border border-white/50 rounded-lg px-3 py-2 bg-white/60">
                  <div className="min-w-0">
                    <p className="text-sm font-dm text-on-surface truncate">{g.descripcion}</p>
                    <p className="text-[11px] text-on-surface-variant font-dm">
                      {fechaCorta(g.fecha)}
                      {g.inventarioMovimiento && g.inventarioMovimiento !== 'ninguno' && g.inventarioCantidad != null && (
                        <span className={g.inventarioMovimiento === 'sumar' ? 'text-green-700 ml-1' : 'text-primary ml-1'}>
                          · {g.inventarioMovimiento === 'sumar' ? '+' : '−'}{g.inventarioCantidad} stock
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-dm font-bold text-on-surface">{clp(g.monto)}</span>
                    <button onClick={() => borrarMaterial(g)} title="Borrar (revierte el stock)"
                      className="text-on-surface-variant hover:text-primary"><Trash2 size={14} /></button>
                  </div>
                </div>
              ))}
            </div>
            {formMat && (
              <div className="mt-2 border border-white/50 rounded-lg p-3 bg-white/50 space-y-2">
                <input value={formMat.descripcion} autoFocus placeholder="Descripción del material"
                  onChange={e => setFormMat(f => ({ ...f, descripcion: e.target.value }))}
                  className="w-full border border-white/50 rounded px-3 py-2 text-sm font-dm focus:outline-none focus:border-on-surface" />

                {/* Vínculo con inventario (opcional) */}
                {inventario.length > 0 && (
                  <select value={formMat.inventarioId} onChange={e => elegirInventario(e.target.value)}
                    className="w-full border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface bg-white">
                    <option value="">Del inventario (opcional)…</option>
                    {inventario.map(i => (
                      <option key={i.id} value={i.id}>{i.nombre} — {clp(i.precio)}/{i.tipo} · stock {i.cantidad ?? 0}</option>
                    ))}
                  </select>
                )}

                {formMat.inventarioId && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-dm uppercase tracking-wider text-on-surface-variant mb-0.5">Cantidad</label>
                      <input type="number" min="0" step="0.01" value={formMat.cantidad} onChange={e => cambiarCantidad(e.target.value)}
                        className="w-full border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-dm uppercase tracking-wider text-on-surface-variant mb-0.5">Movimiento de stock</label>
                      <select value={formMat.movimiento} onChange={e => setFormMat(f => ({ ...f, movimiento: e.target.value }))}
                        className="w-full border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface bg-white">
                        <option value="descontar">Descontar (usado)</option>
                        <option value="sumar">Sumar (compra)</option>
                        <option value="ninguno">Ninguno</option>
                      </select>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-on-surface-variant text-xs">$</span>
                    <input type="number" min="0" value={formMat.monto} placeholder="Monto"
                      onChange={e => setFormMat(f => ({ ...f, monto: e.target.value }))}
                      className="w-full border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface" />
                  </div>
                  <input type="date" value={formMat.fecha}
                    onChange={e => setFormMat(f => ({ ...f, fecha: e.target.value }))}
                    className="border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface" />
                </div>
                <div className="flex gap-2">
                  <button onClick={guardarMaterial} disabled={guardando || !formMat.descripcion.trim() || formMat.monto === ''}
                    className="flex-1 bg-primary text-white py-2 rounded-full text-sm font-dm font-medium hover:bg-red-700 disabled:opacity-40 transition-colors">
                    Guardar material
                  </button>
                  <button onClick={() => setFormMat(null)} className="px-4 text-sm font-dm text-on-surface-variant hover:text-on-surface">Cancelar</button>
                </div>
              </div>
            )}
          </div>

          {/* ── Abonos ── */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-barlow text-sm font-bold tracking-wider text-on-surface uppercase">Abonos recibidos</h3>
              {!formAbono && (
                <button onClick={() => setFormAbono({ monto: '', fecha: hoy(), tipo: 'anticipo', notas: '' })}
                  className="flex items-center gap-1 text-xs font-dm font-medium text-primary hover:underline">
                  <Plus size={14} /> Registrar abono
                </button>
              )}
            </div>
            {misPagos.length === 0 && !formAbono && (
              <p className="text-xs text-on-surface-variant font-dm py-2">Sin abonos registrados.</p>
            )}
            <div className="space-y-1.5">
              {misPagos.map(p => (
                <div key={p.id} className="flex items-center justify-between gap-2 border border-white/50 rounded-lg px-3 py-2 bg-white/60">
                  <div className="min-w-0">
                    <p className="text-sm font-dm text-on-surface capitalize">{p.tipo}{p.notas ? ` · ${p.notas}` : ''}</p>
                    <p className="text-[11px] text-on-surface-variant font-dm">{fechaCorta(p.fecha)}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-dm font-bold text-green-700">{clp(p.monto)}</span>
                    <button onClick={() => deletePago(p.id)} title="Borrar"
                      className="text-on-surface-variant hover:text-primary"><Trash2 size={14} /></button>
                  </div>
                </div>
              ))}
            </div>
            {formAbono && (
              <div className="mt-2 border border-white/50 rounded-lg p-3 bg-white/50 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-on-surface-variant text-xs">$</span>
                    <input type="number" min="0" autoFocus value={formAbono.monto} placeholder="Monto"
                      onChange={e => setFormAbono(f => ({ ...f, monto: e.target.value }))}
                      className="w-full border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface" />
                  </div>
                  <select value={formAbono.tipo} onChange={e => setFormAbono(f => ({ ...f, tipo: e.target.value }))}
                    className="border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface bg-white">
                    <option value="anticipo">Anticipo</option>
                    <option value="saldo">Saldo</option>
                    <option value="total">Pago total</option>
                  </select>
                </div>
                <input type="date" value={formAbono.fecha}
                  onChange={e => setFormAbono(f => ({ ...f, fecha: e.target.value }))}
                  className="w-full border border-white/50 rounded px-2 py-2 text-sm font-dm focus:outline-none focus:border-on-surface" />
                <div className="flex gap-2">
                  <button onClick={guardarAbono} disabled={guardando || formAbono.monto === ''}
                    className="flex-1 bg-green-600 text-white py-2 rounded-full text-sm font-dm font-medium hover:bg-green-700 disabled:opacity-40 transition-colors">
                    Guardar abono
                  </button>
                  <button onClick={() => setFormAbono(null)} className="px-4 text-sm font-dm text-on-surface-variant hover:text-on-surface">Cancelar</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── PÁGINA PRINCIPAL ─────────────────────────────────────────────────────────
// Modal para descontar (o devolver) del inventario los materiales de un trabajo.
function MaterialesTrabajoModal({ cot, onClose }) {
  const [inventario, setInventario] = useState([])
  const [rows, setRows] = useState(() => {
    const prev = (cot.materialesUsados || []).map(m => ({ itemId: m.itemId, cantidad: String(m.cantidad ?? '') }))
    return prev.length ? prev : [{ itemId: '', cantidad: '' }]
  })
  const [guardando, setGuardando] = useState(false)
  const descontado = !!cot.materialesDescontados

  useEffect(() => subscribeInventario(setInventario), [])

  const addRow = () => setRows(r => [...r, { itemId: '', cantidad: '' }])
  const setRow = (i, k, v) => setRows(r => r.map((row, idx) => (idx === i ? { ...row, [k]: v } : row)))
  const delRow = (i) => setRows(r => r.filter((_, idx) => idx !== i))
  const itemsOrden = [...inventario].sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''))

  const materiales = rows
    .filter(r => r.itemId && Number(r.cantidad) > 0)
    .map(r => { const it = inventario.find(x => x.id === r.itemId); return { itemId: r.itemId, itemNombre: it?.nombre || '', cantidad: Number(r.cantidad) } })

  const descontar = async () => {
    if (!materiales.length || guardando) return
    setGuardando(true)
    try { await descontarMaterialesTrabajo(cot, materiales); onClose() }
    catch (e) { window.alert(e.message || 'No se pudo descontar del inventario') }
    finally { setGuardando(false) }
  }
  const revertir = async () => {
    if (guardando || !window.confirm('¿Devolver estos materiales al inventario?')) return
    setGuardando(true)
    try { await revertirMaterialesTrabajo(cot); onClose() }
    catch (e) { window.alert(e.message || 'No se pudo devolver al inventario') }
    finally { setGuardando(false) }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[70] p-0 md:p-4" onClick={onClose}>
      <div onClick={e => e.stopPropagation()} className="glass-panel bg-white/90 rounded-t-[32px] md:rounded-widget w-full max-w-lg shadow-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/40 sticky top-0 bg-white/90 backdrop-blur-xl rounded-t-[32px] md:rounded-t-widget">
          <div className="min-w-0">
            <h2 className="font-barlow text-xl font-bold tracking-wide">MATERIALES DEL TRABAJO</h2>
            <p className="text-xs text-on-surface-variant font-dm truncate">#{cot.numero} · {cot.clienteNombre || '—'}</p>
          </div>
          <button onClick={onClose} className="text-on-surface-variant hover:text-on-surface"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-3">
          {descontado ? (
            <>
              <div className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-xs font-dm text-green-800">
                <ArrowUpFromLine size={14} className="mt-0.5 shrink-0" />
                Estos materiales ya se descontaron del inventario para este trabajo.
              </div>
              <div className="divide-y divide-white/50 rounded-xl border border-white/50 bg-white/40">
                {(cot.materialesUsados || []).map((m, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2 text-sm font-dm">
                    <span className="text-on-surface">{m.itemNombre || '—'}</span>
                    <span className="text-on-surface-variant">−{m.cantidad}</span>
                  </div>
                ))}
                {(cot.materialesUsados || []).length === 0 && <p className="px-3 py-3 text-sm text-on-surface-variant font-dm">Sin materiales registrados.</p>}
              </div>
              <button type="button" onClick={revertir} disabled={guardando}
                className="w-full flex items-center justify-center gap-2 border border-white/60 bg-white/50 rounded-full py-2.5 text-sm font-dm text-on-surface hover:border-primary transition-colors disabled:opacity-45">
                <ArrowDownToLine size={15} /> {guardando ? 'Devolviendo…' : 'Devolver al inventario'}
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-on-surface-variant font-dm">Agrega los materiales que consumió este trabajo. Al descontar, se restan del stock y quedan en el kardex de cada material.</p>
              <div className="space-y-2">
                {rows.map((row, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <select value={row.itemId} onChange={e => setRow(i, 'itemId', e.target.value)}
                      className="flex-1 min-w-0 border border-white/60 bg-white/50 rounded-full px-3 py-2 text-sm font-dm focus:outline-none focus:border-primary focus:bg-white">
                      <option value="">Elegir material…</option>
                      {itemsOrden.map(it => <option key={it.id} value={it.id}>{it.nombre} (stock {it.cantidad ?? 0})</option>)}
                    </select>
                    <input type="number" min="0" step="0.01" value={row.cantidad} onChange={e => setRow(i, 'cantidad', e.target.value)}
                      placeholder="Cant." className="w-20 border border-white/60 bg-white/50 rounded-full px-3 py-2 text-sm font-dm text-center focus:outline-none focus:border-primary focus:bg-white" />
                    <button type="button" onClick={() => delRow(i)} className="p-2 text-on-surface-variant hover:text-primary shrink-0"><X size={15} /></button>
                  </div>
                ))}
              </div>
              <button type="button" onClick={addRow}
                className="w-full border border-dashed border-white/70 rounded-full py-2 text-sm font-dm text-on-surface-variant hover:border-primary hover:text-on-surface transition-colors">
                + Agregar material
              </button>
              <button type="button" onClick={descontar} disabled={guardando || materiales.length === 0}
                className="w-full flex items-center justify-center gap-2 bg-primary text-on-primary rounded-full py-2.5 text-sm font-dm font-medium hover:bg-primary-container transition-colors shadow-lg shadow-primary/20 disabled:opacity-45">
                <ArrowUpFromLine size={15} /> {guardando ? 'Descontando…' : 'Descontar del inventario'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── MENÚ COMPACTO DE FILA (escritorio) ──────────────────────────────────────
// Dropdown minimalista anclado al botón "Más": lista simple, sin descripciones
// ni fondo oscuro. En móvil se sigue usando AccionesMenu (hoja inferior).
function MenuMiniFila({ pos, acciones, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50" onClick={onClose}>
      <div className="absolute w-52 bg-white rounded-xl border border-black/10 shadow-xl py-1.5"
        style={{ top: pos.y, left: pos.x }} onClick={e => e.stopPropagation()}>
        {acciones.map((it, i) => it === 'sep'
          ? <div key={`s${i}`} className="my-1 border-t border-black/5" />
          : (
            <button key={i} type="button" onClick={() => { onClose(); it.onClick() }}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-dm hover:bg-black/5 transition-colors ${it.danger ? 'text-primary' : 'text-on-surface'}`}>
              <it.icon size={15} className={it.danger ? '' : 'text-on-surface-variant'} />
              <span>{it.label}</span>
            </button>
          )
        )}
      </div>
    </div>
  )
}

// ─── MODAL DE FASES / SEGUIMIENTO ────────────────────────────────────────────
// Define el avance del trabajo (inicial → mitad → término → entregado) y genera
// el link/QR público que el cliente escanea para ver el avance en vivo. El
// cliente NO ve precios, RUT ni datos internos (la página pública filtra eso).
function SeguimientoModal({ cotizacion, cliente, onClose }) {
  const [cot, setCot] = useState(cotizacion)
  const [guardando, setGuardando] = useState(false)
  const [qr, setQr] = useState('')
  const [copiado, setCopiado] = useState(false)

  const token = cot.seguimientoToken || ''
  const url = token ? urlSeguimiento(token) : ''

  // Genera el link/QR apenas se abre el modal, aunque no haya fase elegida.
  useEffect(() => {
    if (cot.seguimientoToken) return
    let vivo = true
    asegurarSeguimientoToken(cot)
      .then(upd => { if (vivo) setCot(upd) })
      .catch(() => { /* si falla, aparecerá al elegir la primera fase */ })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!url) { setQr(''); return }
    let vivo = true
    QRCode.toDataURL(url, { width: 240, margin: 2, color: { dark: '#0a0a0a', light: '#ffffff' } })
      .then(d => { if (vivo) setQr(d) })
      .catch(() => { if (vivo) setQr('') })
    return () => { vivo = false }
  }, [url])

  const setFase = async (faseId) => {
    if (guardando) return
    setGuardando(true)
    try {
      const upd = await actualizarFaseCotizacion(cot, faseId)
      setCot(upd)
    } catch (e) {
      window.alert(e.message || 'No se pudo actualizar la fase')
    } finally {
      setGuardando(false)
    }
  }

  const copiar = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      window.prompt('Copia el link de seguimiento:', url)
    }
  }

  const idxActual = FASES.findIndex(f => f.id === cot.fase)

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-50 p-0 md:p-4" onClick={onClose}>
      <div className="glass-panel bg-white/95 rounded-t-[32px] md:rounded-widget w-full max-w-md shadow-xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 md:px-6 py-4 border-b border-white/40 sticky top-0 bg-white/95 backdrop-blur-xl rounded-t-[32px] md:rounded-t-widget">
          <div>
            <h2 className="font-barlow text-xl font-bold tracking-wide">FASES DEL TRABAJO</h2>
            <p className="text-xs text-on-surface-variant font-dm">#{cot.numero} · {cot.clienteNombre || '—'}</p>
          </div>
          <button onClick={onClose} className="text-on-surface-variant hover:text-on-surface"><X size={18} /></button>
        </div>

        <div className="p-5 md:p-6 space-y-5">
          <div>
            <label className="block text-xs text-on-surface-variant mb-2 font-dm uppercase tracking-wider">Avance actual</label>
            <div className="space-y-2">
              {FASES.map((f, i) => {
                const activa = i === idxActual
                const hecha = idxActual >= 0 && i < idxActual
                return (
                  <button key={f.id} type="button" disabled={guardando} onClick={() => setFase(f.id)}
                    className={`w-full flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-50 ${activa ? 'border-primary bg-primary/10' : hecha ? 'border-green-200 bg-green-50' : 'border-white/60 bg-white/50 hover:border-primary'}`}>
                    <span className="text-lg">{f.emoji}</span>
                    <span className="flex-1 text-sm font-dm font-medium text-on-surface">{f.label}</span>
                    {activa && <span className="text-[10px] font-dm font-semibold text-primary uppercase tracking-wider">Actual</span>}
                    {hecha && <Check size={16} className="text-green-600" />}
                  </button>
                )
              })}
            </div>
            <p className="text-[11px] text-on-surface-variant font-dm mt-2">
              Toca una fase para actualizar el avance. Se guarda con fecha y hora, y el cliente lo ve al instante.
            </p>
          </div>

          {url ? (
            <div className="border-t border-white/50 pt-4 space-y-3">
              <label className="block text-xs text-on-surface-variant font-dm uppercase tracking-wider">Link para el cliente</label>
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-2 border border-white/60 bg-white/70 rounded-lg px-3 py-2 min-w-0">
                  <Link2 size={14} className="text-on-surface-variant shrink-0" />
                  <span className="text-xs font-dm text-on-surface truncate">{url}</span>
                </div>
                <button type="button" onClick={copiar}
                  className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-on-primary text-xs font-dm font-medium hover:bg-primary-container transition-colors">
                  {copiado ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar</>}
                </button>
              </div>

              {qr && (
                <div className="flex flex-col items-center gap-2 pt-1">
                  <img src={qr} alt="QR de seguimiento" width={200} height={200} className="rounded-lg border border-white/60" />
                  <a href={qr} download={`seguimiento-${cot.numero}.png`}
                    className="inline-flex items-center gap-1.5 text-xs font-dm text-primary hover:underline">
                    <Download size={14} /> Descargar QR
                  </a>
                </div>
              )}

              <div className="pt-1">
                <label className="block text-xs text-on-surface-variant mb-2 font-dm uppercase tracking-wider">Avisar al cliente</label>
                <div className="flex gap-2">
                  <button type="button"
                    onClick={() => window.open(buildSeguimientoWhatsAppUrl(cot, cliente, cot.fase, url), '_blank')}
                    className="flex-1 flex items-center justify-center gap-2 rounded-full bg-[#25D366] text-white py-2.5 text-sm font-dm font-medium hover:brightness-95 transition">
                    <MessageCircle size={16} /> WhatsApp
                  </button>
                  <button type="button"
                    onClick={() => window.open(buildSeguimientoGmailUrl(cot, cliente, cot.fase, url), '_blank')}
                    className="flex-1 flex items-center justify-center gap-2 rounded-full border border-white/60 bg-white/60 text-on-surface py-2.5 text-sm font-dm font-medium hover:border-primary transition">
                    <Mail size={16} /> Correo
                  </button>
                </div>
                <p className="text-[11px] text-on-surface-variant font-dm mt-2 text-center">
                  Se abre con el mensaje y el link ya escritos{cliente?.telefono ? '' : ' (sin teléfono guardado: elige el contacto en WhatsApp)'}. Tú aprietas enviar.
                </p>
              </div>

              <p className="text-[11px] text-on-surface-variant font-dm text-center">
                El cliente solo verá el avance del proyecto. No se muestran precios, RUT ni datos internos.
              </p>
            </div>
          ) : (
            <div className="border-t border-white/50 pt-4">
              <p className="text-xs text-on-surface-variant font-dm text-center">
                Elige una fase para activar el seguimiento y generar el link/QR del cliente.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Cotizaciones() {
  const location = useLocation()
  const navigate = useNavigate()
  const [cotizaciones, setCotizaciones] = useState([])
  const [clientes, setClientes] = useState([])
  const [modal, setModal] = useState(null)
  const [menuAbierto, setMenuAbierto] = useState(null) // cotizacion id
  const [resumen, setResumen] = useState(null) // cotizacion obj
  const [comprobante, setComprobante] = useState(null)
  const [finanzas, setFinanzas] = useState(null) // cotizacion obj (panel de finanzas)
  const [pdfPreview, setPdfPreview] = useState(null) // { url, filename }
  const [envioEstado, setEnvioEstado] = useState(null)
  const filtroEstado = new URLSearchParams(location.search).get('estado') || ''
  const setFiltroEstado = estado => navigate({ search: estado ? `?estado=${estado}` : '' })
  const [busqueda, setBusqueda] = useState('')
  const [confirmDelete, setConfirmDelete] = useState([])
  const [matModal, setMatModal] = useState(null) // id de la cotización cuyos materiales se editan
  const [segCot, setSegCot] = useState(null) // cotización cuyo modal de fases/seguimiento está abierto
  const [menuFila, setMenuFila] = useState(null) // { cot, x, y } — dropdown compacto de "Más" (escritorio)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [cotizacionesCargadas, setCotizacionesCargadas] = useState(false)
  const [expiryTick, setExpiryTick] = useState(() => Date.now())
  const maintenanceRef = useRef(new Set())

  useEffect(() => {
    const { quoteId, open } = location.state || {}
    if (!cotizacionesCargadas || !quoteId) return
    const quote = cotizaciones.find(c => c.id === quoteId)
    if (quote) {
      if (open === 'finanzas') setFinanzas(quote)
      else setResumen(quote)
    }
    // Consume el acceso directo; no vuelve a abrir el cuadro al recargar.
    navigate({ pathname: location.pathname, search: location.search }, { replace: true })
  }, [cotizaciones, cotizacionesCargadas, location, navigate])

  const clienteLocal = (id) => clientes.find(c => c.id === id) || null

  useEffect(() => {
    const u1 = subscribeCotizaciones((data) => { setCotizaciones(data); setCotizacionesCargadas(true) })
    const u2 = subscribeClientes(setClientes)
    if (location.state?.items) {
      setModal({ items: location.state.items, clienteId: location.state.cliente?.id || '', ...datosClienteCotizacion(location.state.cliente) })
    }
    return () => { u1(); u2() }
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setExpiryTick(Date.now()), 5 * 60 * 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!cotizacionesCargadas) return
    cotizaciones.forEach(cotizacion => {
      const action = cotizacion.estado === 'terminada'
        ? 'complete'
        : cotizacion.estado === 'aceptada' ? 'deposit'
        : shouldAutoReject(cotizacion, new Date(expiryTick)) ? 'expire' : null
      if (!action) return
      const key = `${action}:${cotizacion.id}:${cotizacion.total || 0}:${cotizacion.updatedAt || ''}`
      if (maintenanceRef.current.has(key)) return
      maintenanceRef.current.add(key)
      const task = action === 'complete'
        ? ensureCompletedPayment(cotizacion)
        : action === 'deposit'
          ? ensureAcceptedDeposit(cotizacion)
          : saveCotizacion(autoRejectedQuote(cotizacion, new Date(expiryTick)))
      task.catch(() => maintenanceRef.current.delete(key))
    })
  }, [cotizacionesCargadas, cotizaciones, expiryTick])

  // Sincroniza el contador público en el momento exacto en que una
  // cotización pasa a "aceptada" (o cambia de estado) — no depende de que
  // alguien abra el Dashboard después.
  useEffect(() => {
    if (!cotizacionesCargadas) return
    const aceptadas = cotizaciones.filter(c => ['aceptada', 'terminada'].includes(c.estado)).length
    syncPublicStats(aceptadas).catch(() => {})
  }, [cotizacionesCargadas, cotizaciones])

  const handleSave = async (data) => {
    const saved = await saveCotizacion(data)
    if (['aceptada', 'terminada'].includes(saved.estado)) await ensureAcceptedDeposit(saved)
    if (saved.estado === 'terminada') await ensureCompletedPayment(saved)
    setModal(null)
  }
  const handleDelete = (cot) => { setMenuAbierto(null); setMenuFila(null); setConfirmDelete([cot]) }

  // Abre el dropdown compacto anclado al botón "Más" (escritorio). Lo mantiene
  // dentro de la pantalla aunque la fila esté abajo.
  const abrirMenuFila = (e, cot) => {
    const r = e.currentTarget.getBoundingClientRect()
    const ancho = 224, alto = 420
    const left = Math.max(8, r.right - ancho)
    let top = r.bottom + 6
    if (top + alto > window.innerHeight) top = Math.max(8, window.innerHeight - alto - 8)
    setMenuFila({ cot, x: left, y: top })
  }

  // Acciones del dropdown compacto (mismas del menú, sin descripciones).
  const accionesFila = (c) => [
    { icon: Eye, label: 'Ver resumen', onClick: () => setResumen(c) },
    { icon: Wallet, label: 'Finanzas', onClick: () => setFinanzas(c) },
    { icon: FileText, label: 'Ver PDF', onClick: () => handlePDF(c, 'preview') },
    { icon: Download, label: 'Descargar PDF', onClick: () => handlePDF(c, 'download') },
    { icon: FileText, label: 'Comprobante de compra', onClick: () => setComprobante(c) },
    'sep',
    { icon: Mail, label: 'Enviar por email', onClick: () => handleEnviarEmail(c) },
    { icon: MessageCircle, label: 'Enviar por WhatsApp', onClick: () => handleEnviarWhatsApp(c) },
    { icon: Landmark, label: 'Enviar datos bancarios', onClick: () => handleEnviarDatosBancarios(c) },
    'sep',
    c.estado === 'aceptada' && { icon: CheckCircle, label: 'Trabajo terminado', onClick: () => handleEstado(c, 'terminada') },
    ['aceptada', 'terminada'].includes(c.estado) && { icon: QrCode, label: 'Fases / Seguimiento', onClick: () => setSegCot(c) },
    ['aceptada', 'terminada'].includes(c.estado) && { icon: Boxes, label: 'Materiales', onClick: () => setMatModal(c.id) },
    { icon: Edit2, label: 'Editar', onClick: () => setModal({ ...c }) },
    { icon: Trash2, label: 'Eliminar', onClick: () => handleDelete(c), danger: true },
  ].filter(Boolean)
  const handleConfirmDelete = async () => {
    if (!confirmDelete.length) return
    const ids = confirmDelete.map(c => c.id)
    // Cierre optimista: la lista se actualiza sola (onSnapshot quita la fila al
    // instante) y el borrado ocurre por detrás, sin esperar a la base de datos.
    setSelectedIds(current => {
      const next = new Set(current)
      ids.forEach(id => next.delete(id))
      return next
    })
    setConfirmDelete([])
    try {
      await deleteCotizaciones(ids)
    } catch {
      setEnvioEstado({ tipo: 'error', mensaje: 'No se pudo eliminar. Revisa tu conexión e intenta de nuevo.' })
    }
  }

  const handlePDF = async (cot, modo = 'download') => {
    const cliente = clienteLocal(cot.clienteId)
    const result = await generarCotizacionPDF(cot, cliente, modo)
    if (modo === 'preview' && result?.url) {
      setPdfPreview(result)
    }
  }

  const handleEstado = async (cot, estado) => {
    if (estado === 'terminada' && !['aceptada', 'terminada'].includes(cot.estado)) {
      setEnvioEstado({ tipo: 'error', mensaje: 'Primero debes aceptar la cotización antes de marcar el trabajo como terminado.' })
      return
    }
    if (estado === 'terminada' && cot.estado !== 'terminada') {
      const confirmed = window.confirm(
        `¿Marcar el trabajo #${cot.numero} como terminado?\n\nSe registrará automáticamente el saldo pendiente hasta completar el 100% de la cotización.`
      )
      if (!confirmed) return
    }
    // Si se reabre un trabajo terminado, devuelve sus materiales al inventario.
    const reabriendo = cot.estado === 'terminada' && estado !== 'terminada' && cot.materialesDescontados
    try {
      const result = await updateCotizacionEstado(cot, estado)
      if (reabriendo) await revertirMaterialesTrabajo(cot).catch(() => {})
      if (estado === 'aceptada') {
        setEnvioEstado({ tipo: 'ok', mensaje: cot.estado === 'terminada'
          ? `Cotización #${cot.numero} reabierta. Saldo final automático revertido; se conservan el anticipo y los pagos manuales.`
          : `Cotización #${cot.numero} aceptada. Abono inicial del 50% registrado en ingresos.` })
        setTimeout(() => setEnvioEstado(null), 3500)
      } else if (estado === 'terminada') {
        const detalle = result.pago
          ? `Saldo final de ${clp(result.pago.monto)} registrado en ingresos.`
          : 'El trabajo ya estaba pagado completamente; no se agregó un cobro duplicado.'
        setEnvioEstado({ tipo: 'ok', mensaje: `Trabajo #${cot.numero} terminado. ${detalle}` })
        setTimeout(() => setEnvioEstado(null), 4500)
        // Descuento automático de materiales: abre el selector si aún no se hizo.
        if (!cot.materialesDescontados) setMatModal(cot.id)
      }
    } catch (error) {
      setEnvioEstado({ tipo: 'error', mensaje: `No se pudo actualizar la cotización: ${error?.message || 'error desconocido'}` })
    }
  }

  const registrarEnvio = async (cot) => saveCotizacion(markQuoteSent(cot))

  const handleEnviarEmail = async (cot) => {
    const cliente = clienteLocal(cot.clienteId)
    const email = cliente?.correo || prompt('Email del cliente:')
    if (!email) return
    setMenuAbierto(null)
    setEnvioEstado({ tipo: 'enviando', mensaje: `Enviando cotización #${cot.numero} por correo...` })
    try {
      await enviarCotizacionEmailJS(cot, cliente, email)
    } catch (err) {
      abrirGmailCompose(cot, cliente, email)
      setEnvioEstado({ tipo: 'error', mensaje: `EmailJS falló: ${formatEmailJSError(err)}. Abrí Gmail con el correo listo.` })
      return
    }
    try {
      await registrarEnvio(cot)
      setEnvioEstado({ tipo: 'ok', mensaje: `Correo enviado a ${email}. Vigencia de ${cot.validez || 15} días iniciada.` })
      setTimeout(() => setEnvioEstado(null), 3000)
    } catch (err) {
      setEnvioEstado({ tipo: 'error', mensaje: `El correo se envió, pero no se pudo registrar su vigencia: ${err?.message || 'error desconocido'}` })
    }
  }

  const handleEnviarWhatsApp = async (cot) => {
    const cliente = clienteLocal(cot.clienteId)
    setMenuAbierto(null)
    try {
      const { blob, filename } = await generarCotizacionPDF(cot, cliente, 'blob')
      const file = new File([blob], filename, { type: 'application/pdf' })
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        // Móvil: selector nativo del sistema — el usuario elige WhatsApp
        await navigator.share({
          files: [file],
          title: `Cotización #${cot.numero} — Birth Studio`,
          text: `Hola${cot.clienteNombre ? ' ' + cot.clienteNombre : ''}, adjunto la cotización #${cot.numero} de Birth Studio SpA por ${clp(cot.total)}.`,
        })
      } else {
        // Desktop: descarga el PDF y abre WhatsApp con el texto
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
        URL.revokeObjectURL(url)
        setTimeout(() => window.open(buildWhatsAppUrl(cot, cliente), '_blank'), 600)
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        // Si algo falla, fallback al link de WhatsApp normal
        window.open(buildWhatsAppUrl(cot, cliente), '_blank')
      }
      return
    }
    try {
      await registrarEnvio(cot)
      setEnvioEstado({ tipo: 'ok', mensaje: `Envío por WhatsApp preparado. Vigencia de ${cot.validez || 15} días iniciada.` })
      setTimeout(() => setEnvioEstado(null), 3000)
    } catch (err) {
      setEnvioEstado({ tipo: 'error', mensaje: `No se pudo registrar la vigencia del envío: ${err?.message || 'error desconocido'}` })
    }
  }

  const handleEnviarDatosBancarios = async (cot) => {
    const cliente = clienteLocal(cot.clienteId)
    setMenuAbierto(null)
    setMenuFila(null)
    const ventana = window.open('about:blank', '_blank')
    if (!ventana) {
      setEnvioEstado({ tipo: 'error', mensaje: 'Permite abrir ventanas emergentes para preparar el mensaje.' })
      return
    }
    ventana.opener = null
    try {
      const cuenta = await cargarDatosTransferencia()
      ventana.location.replace(buildDatosBancariosWhatsAppUrl(cot, cliente, cuenta))
    } catch {
      ventana.close()
      setEnvioEstado({ tipo: 'error', mensaje: 'No se pudieron cargar los datos de transferencia. Revisa la conexión y vuelve a intentar.' })
    }
  }

  const filtradas = cotizaciones
    .filter(c => !filtroEstado || c.estado === filtroEstado)
    .filter(c => !busqueda || `${c.numero || ''} ${opcionCliente(clienteLocal(c.clienteId), c)}`.toLocaleLowerCase().includes(busqueda.trim().toLocaleLowerCase()))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))

  const statusCounts = cotizaciones.reduce((counts, cotizacion) => {
    counts[cotizacion.estado] = (counts[cotizacion.estado] || 0) + 1
    return counts
  }, {})
  const visibleIds = filtradas.map(c => c.id)
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIds.has(id))
  const selectedQuotes = cotizaciones.filter(c => selectedIds.has(c.id))
  const toggleSelected = (id) => setSelectedIds(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })
  const toggleAllVisible = () => setSelectedIds(current => {
    const next = new Set(current)
    if (allVisibleSelected) visibleIds.forEach(id => next.delete(id))
    else visibleIds.forEach(id => next.add(id))
    return next
  })

  const cotMenu = menuAbierto ? cotizaciones.find(c => c.id === menuAbierto) : null
  const matCot = matModal ? cotizaciones.find(c => c.id === matModal) : null

  return (
    <div className="px-2.5 py-3 md:p-6 lg:p-8">
      <ToastEnvio estado={envioEstado} onClose={() => setEnvioEstado(null)} />

      {modal && (
        <ModalCotizacion
          cotizacion={modal.id ? modal : { ...EMPTY_COT, ...modal }}
          clientes={clientes}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}

      {resumen && (
        <ModalResumen
          cotizacion={resumen}
          cliente={clienteLocal(resumen.clienteId)}
          onClose={() => setResumen(null)}
        />
      )}

      {comprobante && (
        <ComprobanteCompra cotizacion={comprobante} cliente={clienteLocal(comprobante.clienteId)} onClose={() => setComprobante(null)} onFinanzas={() => { setFinanzas(comprobante); setComprobante(null) }} />
      )}

      {finanzas && (
        <FinanzasCotizacion
          cotizacion={finanzas}
          onClose={() => setFinanzas(null)}
        />
      )}

      {pdfPreview && (
        <ModalPreviewPDF
          url={pdfPreview.url}
          filename={pdfPreview.filename}
          onClose={() => { URL.revokeObjectURL(pdfPreview.url); setPdfPreview(null) }}
          onDownload={() => { const a = document.createElement('a'); a.href = pdfPreview.url; a.download = pdfPreview.filename; a.click() }}
        />
      )}

      {confirmDelete.length > 0 && (
        <ConfirmDeleteModal
          cotizaciones={confirmDelete}
          onConfirm={handleConfirmDelete}
          onCancel={() => setConfirmDelete([])}
        />
      )}

      {matCot && (
        <MaterialesTrabajoModal cot={matCot} onClose={() => setMatModal(null)} />
      )}

      {segCot && (
        <SeguimientoModal cotizacion={segCot} cliente={clienteLocal(segCot.clienteId)} onClose={() => setSegCot(null)} />
      )}

      {menuFila && (
        <MenuMiniFila
          pos={{ x: menuFila.x, y: menuFila.y }}
          acciones={accionesFila(menuFila.cot)}
          onClose={() => setMenuFila(null)}
        />
      )}

      {cotMenu && (
        <AccionesMenu
          cotizacion={cotMenu}
          clientes={clientes}
          onResumen={() => { setResumen(cotMenu); setMenuAbierto(null) }}
          onVerPDF={() => { handlePDF(cotMenu, 'preview'); setMenuAbierto(null) }}
          onDescargar={() => { handlePDF(cotMenu, 'download'); setMenuAbierto(null) }}
          onComprobante={() => { setComprobante(cotMenu); setMenuAbierto(null) }}
          onEnviarEmail={() => handleEnviarEmail(cotMenu)}
          onEnviarWhatsApp={() => handleEnviarWhatsApp(cotMenu)}
          onEnviarDatosBancarios={() => handleEnviarDatosBancarios(cotMenu)}
          onFinanzas={() => { setFinanzas(cotMenu); setMenuAbierto(null) }}
          onTerminar={() => { setMenuAbierto(null); handleEstado(cotMenu, 'terminada') }}
          onMateriales={() => { setMatModal(cotMenu.id); setMenuAbierto(null) }}
          onSeguimiento={() => { setSegCot(cotMenu); setMenuAbierto(null) }}
          onEditar={() => { setModal({ ...cotMenu }); setMenuAbierto(null) }}
          onEliminar={() => handleDelete(cotMenu)}
          onClose={() => setMenuAbierto(null)}
        />
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 md:mb-8 px-0.5 md:px-0">
        <div>
          <h1 className="font-barlow text-3xl md:text-4xl font-bold text-on-surface tracking-wide">Cotizaciones</h1>
          <p className="text-on-surface-variant text-xs md:text-sm font-dm mt-1">{cotizaciones.length} cotizaciones</p>
        </div>
        <button onClick={() => setModal({ ...EMPTY_COT })}
          className="flex items-center gap-2 bg-primary text-on-primary px-4 py-2.5 rounded-full text-sm font-dm font-medium hover:bg-primary-container transition-colors shadow-lg shadow-primary/20">
          <Plus size={15} /> <span className="hidden sm:inline">Nueva</span> cotización
        </button>
      </div>

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row gap-2.5 md:gap-3 mb-4 md:mb-5">
        <div className="relative flex-1 md:max-w-xs">
          <Search size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant" />
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} aria-label="Buscar cotizaciones" placeholder="Buscar por cliente o folio…"
            className="w-full pl-9 pr-4 py-2.5 border border-white/60 rounded-full text-sm font-dm focus:outline-none focus:border-primary bg-white/50 focus:bg-white" />
        </div>
        <div className="flex min-w-0 gap-1 overflow-x-auto">
          {[
            { v: '', l: 'Todas', count: cotizaciones.length },
            { v: 'por_aceptar', l: 'Por aceptar', count: statusCounts.por_aceptar || 0 },
            { v: 'aceptada', l: 'Aceptadas', count: statusCounts.aceptada || 0 },
            { v: 'terminada', l: 'Terminadas', count: statusCounts.terminada || 0 },
            { v: 'rechazada', l: 'Rechazadas', count: statusCounts.rechazada || 0 },
          ].map(({ v, l, count }) => (
            <button key={v} type="button" aria-pressed={filtroEstado === v} onClick={() => setFiltroEstado(v)}
              className={`shrink-0 px-3 py-2 rounded-full text-xs font-dm border transition-colors ${filtroEstado === v ? 'bg-primary text-on-primary border-primary' : 'bg-white/50 text-on-surface-variant border-white/60 hover:border-primary'}`}>
              {l} ({count})
            </button>
          ))}
        </div>
      </div>

      {filtradas.length > 0 && (
        <div className="mb-3 md:mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/50 bg-white/40 px-3 py-2.5">
          <label className="flex items-center gap-2 text-xs md:text-sm font-dm text-on-surface cursor-pointer">
            <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible}
              aria-label="Seleccionar todas las cotizaciones visibles" className="w-4 h-4 accent-primary" />
            Seleccionar todas las visibles
          </label>
          {selectedQuotes.length > 0 && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setSelectedIds(new Set())}
                className="px-3 py-1.5 text-xs font-dm text-on-surface-variant hover:text-on-surface">
                Limpiar
              </button>
              <button type="button" onClick={() => setConfirmDelete(selectedQuotes)}
                className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-2 text-xs font-dm font-medium text-white hover:bg-red-700">
                <Trash2 size={14} /> Eliminar ({selectedQuotes.length})
              </button>
            </div>
          )}
        </div>
      )}

      {filtradas.length === 0 ? (
        <div className="glass-panel rounded-widget py-16 text-center text-on-surface-variant text-sm font-dm">Sin cotizaciones</div>
      ) : (
        <>
          {/* Mobile: cards */}
          <div className="md:hidden space-y-2.5">
            {filtradas.map(c => {
              const est = ESTADOS[c.estado] || ESTADOS.por_aceptar
              return (
                <div key={c.id} className="glass-panel rounded-widget overflow-hidden">
                  <div className="px-3 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex items-start gap-2.5">
                        <input type="checkbox" checked={selectedIds.has(c.id)} onChange={() => toggleSelected(c.id)}
                          aria-label={`Seleccionar cotización ${c.numero}`} className="mt-0.5 w-4 h-4 accent-primary shrink-0" />
                        <div className="min-w-0">
                          <p className="font-barlow text-xl leading-none font-bold text-on-surface">#{c.numero}</p>
                          <NombreCliente cliente={clienteLocal(c.clienteId)} cotizacion={c} className="font-dm mt-1" nombreClassName="text-xs font-medium" />
                          <p className="text-[11px] text-on-surface-variant font-dm mt-0.5">{fechaCorta(c.createdAt)}</p>
                          {quoteTrackingLabel(c) && <p className="text-[10px] font-dm text-yellow-700 mt-0.5">Enviada · {quoteTrackingLabel(c)}</p>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-barlow text-xl leading-none font-bold text-primary">{clp(c.total)}</p>
                        <span className={`inline-block mt-1 px-2 py-0.5 text-[10px] rounded border ${est.color}`}>{est.label}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 mt-3">
                      <ActionPill icon={MessageCircle} label="WhatsApp" tone="black" onClick={() => handleEnviarWhatsApp(c)} />
                      <ActionPill icon={Mail} label="Correo" tone="red" onClick={() => handleEnviarEmail(c)} />
                      <ActionPill icon={FileText} label="PDF" onClick={() => handlePDF(c, 'preview')} />
                      <ActionPill icon={MoreHorizontal} label="Más" onClick={() => setMenuAbierto(c.id)} />
                    </div>
                    {c.estado === 'aceptada' && (
                      <button type="button" onClick={() => handleEstado(c, 'terminada')}
                        className="mt-2.5 w-full h-10 rounded-full bg-green-600 text-white flex items-center justify-center gap-2 text-xs font-dm font-medium active:bg-green-700">
                        <CheckCircle size={15} /> Trabajo terminado
                      </button>
                    )}
                  </div>
                  <div className="px-3 pb-3 flex items-center justify-between gap-3">
                    <button onClick={() => setResumen(c)} className="text-xs font-dm text-on-surface-variant underline-offset-2 active:text-primary">
                      Ver resumen
                    </button>
                    <select value={c.estado} onChange={e => handleEstado(c, e.target.value)}
                      className={`text-xs px-2 py-1 rounded border font-dm focus:outline-none ${est.color} bg-transparent`}>
                      <option value="por_aceptar">Por aceptar</option>
                      <option value="aceptada">Aceptada</option>
                      <option value="terminada" disabled={!['aceptada', 'terminada'].includes(c.estado)}>Terminada</option>
                      <option value="rechazada">Rechazada</option>
                    </select>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Desktop: tabla */}
          <div className="hidden md:block glass-panel rounded-widget overflow-hidden">
            <table className="w-full text-sm font-dm">
              <thead>
                <tr className="border-b border-white/50">
                  <th className="pl-4 pr-1 py-3 w-9">
                    <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible}
                      aria-label="Seleccionar todas las cotizaciones visibles" className="w-4 h-4 accent-primary" />
                  </th>
                  <th className="text-left px-5 py-3 text-xs text-on-surface-variant font-medium uppercase tracking-wider">Número</th>
                  <th className="text-left px-3 py-3 text-xs text-on-surface-variant font-medium uppercase tracking-wider">Cliente</th>
                  <th className="text-left px-3 py-3 text-xs text-on-surface-variant font-medium uppercase tracking-wider">Fecha</th>
                  <th className="text-right px-3 py-3 text-xs text-on-surface-variant font-medium uppercase tracking-wider">Total</th>
                  <th className="text-center px-3 py-3 text-xs text-on-surface-variant font-medium uppercase tracking-wider">Estado</th>
                  <th className="px-5 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map(c => {
                  const est = ESTADOS[c.estado] || ESTADOS.por_aceptar
                  return (
                    <tr key={c.id} className={`border-b border-white/50 hover:bg-white/50 ${selectedIds.has(c.id) ? 'bg-red-50/50' : ''}`}>
                      <td className="pl-4 pr-1 py-3">
                        <input type="checkbox" checked={selectedIds.has(c.id)} onChange={() => toggleSelected(c.id)}
                          aria-label={`Seleccionar cotización ${c.numero}`} className="w-4 h-4 accent-primary" />
                      </td>
                      <td className="px-5 py-3 font-medium text-on-surface">#{c.numero}</td>
                      <td className="px-3 py-3"><NombreCliente cliente={clienteLocal(c.clienteId)} cotizacion={c} /></td>
                      <td className="px-3 py-3 text-on-surface-variant">
                        <span>{fechaCorta(c.createdAt)}</span>
                        {quoteTrackingLabel(c) && <span className="block text-[10px] text-yellow-700 mt-0.5">Enviada · {quoteTrackingLabel(c)}</span>}
                      </td>
                      <td className="px-3 py-3 text-right font-medium">{clp(c.total)}</td>
                      <td className="px-3 py-3 text-center">
                        <select value={c.estado} onChange={e => handleEstado(c, e.target.value)}
                          className={`text-xs px-2 py-1 rounded border font-dm cursor-pointer focus:outline-none ${est.color} bg-transparent`}>
                          <option value="por_aceptar">Por aceptar</option>
                          <option value="aceptada">Aceptada</option>
                          <option value="terminada" disabled={!['aceptada', 'terminada'].includes(c.estado)}>Terminada</option>
                          <option value="rechazada">Rechazada</option>
                        </select>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5 justify-end">
                          <button onClick={() => setResumen(c)} title="Ver resumen"
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/50 text-on-surface-variant hover:border-on-surface hover:text-on-surface transition-colors text-[11px] font-dm">
                            <Eye size={13} /> <span>Resumen</span>
                          </button>
                          {['aceptada', 'terminada'].includes(c.estado) && (
                            <button type="button" onClick={() => setSegCot(c)} title="Fases y seguimiento del cliente (QR/link)"
                              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/50 text-on-surface-variant hover:border-primary hover:text-primary transition-colors text-[11px] font-dm">
                              <QrCode size={13} /> <span>Fases</span>
                            </button>
                          )}
                          <button type="button" onClick={(e) => abrirMenuFila(e, c)} title="Más acciones"
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/50 text-on-surface-variant hover:border-on-surface hover:text-on-surface transition-colors text-[11px] font-dm">
                            <MoreHorizontal size={14} /> <span>Más</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
