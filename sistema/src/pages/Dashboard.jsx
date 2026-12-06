import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { subscribeCotizaciones, subscribeGastos, subscribePagos, subscribeInventario, syncPublicStats, ensureAcceptedDeposit, ensureCompletedPayment, saveCotizacion } from '../utils/storage'
import { clp, fechaCorta, ESTADOS } from '../utils/formatters'
import { identidadCliente } from '../utils/clienteIdentidad'
import { resumenOperativo } from '../utils/resumenOperativo'
import { shouldAutoReject, autoRejectedQuote } from '../utils/cotizacionesWorkflow'
import { estadoStock } from './Inventario'
import { ArrowRight, CalendarDays, Clock, Package, Plus, Wallet } from 'lucide-react'

const action = 'studio-control inline-flex min-h-10 items-center justify-center gap-2 px-3.5 text-sm font-semibold'
const link = 'inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline'
const row = 'flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50'
const muted = 'text-sm text-slate-600'
const nombre = c => identidadCliente(null, c).principal

function QuoteLink({ quote, mode, children, className }) {
  return <Link to="/cotizaciones" state={{ quoteId: quote.id, open: mode }} className={className}>{children}</Link>
}

function Metric({ label, value, caption, icon: Icon, to, onClick }) {
  const content = (
    <>
      <span className="flex items-center gap-2 text-sm font-medium text-slate-600"><Icon size={16} aria-hidden="true" />{label}</span>
      <strong className="mt-2 block text-2xl leading-tight tracking-tight tabular-nums">{value}</strong>
      <span className="mt-1 block text-xs text-slate-600">{caption}</span>
    </>
  )
  const classes = 'studio-surface min-w-0 px-4 py-3.5 md:px-5 md:py-4'
  return to ? <Link to={to} className={`${classes} block hover:border-slate-400`}>{content}</Link> : onClick ? <button type="button" onClick={onClick} className={`${classes} text-left hover:border-slate-400`}>{content}</button> : <div className={classes}>{content}</div>
}

function PanelHeading({ title, right }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5">
      <h2 className="text-base font-bold">{title}</h2>
      {right}
    </div>
  )
}

export default function Dashboard() {
  const [cotizaciones, setCotizaciones] = useState(null)
  const [gastos, setGastos] = useState(null)
  const [pagos, setPagos] = useState(null)
  const [inventario, setInventario] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [expiryTick, setExpiryTick] = useState(() => Date.now())
  const depositsChecked = useRef(new Set())
  const expirationsChecked = useRef(new Set())

  useEffect(() => {
    const u1 = subscribeCotizaciones((data) => { setCotizaciones(data); setLoaded(true) })
    const u2 = subscribeGastos(setGastos)
    const u3 = subscribePagos(setPagos)
    const u4 = subscribeInventario(setInventario)
    return () => { u1(); u2(); u3(); u4() }
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setExpiryTick(Date.now()), 5 * 60 * 1000)
    return () => clearInterval(timer)
  }, [])

  // Repara abonos faltantes y saldos automáticos de trabajos reabiertos.
  // Los IDs deterministas evitan duplicar ingresos al abrir el dashboard.
  useEffect(() => {
    if (!loaded) return
    cotizaciones.forEach(cotizacion => {
      if (['aceptada', 'terminada'].includes(cotizacion.estado)) {
        const key = `${cotizacion.estado}:${cotizacion.id}:${cotizacion.total || 0}:${cotizacion.updatedAt || ''}`
        if (depositsChecked.current.has(key)) return
        depositsChecked.current.add(key)
        const task = cotizacion.estado === 'terminada' ? ensureCompletedPayment(cotizacion) : ensureAcceptedDeposit(cotizacion)
        task.catch(() => depositsChecked.current.delete(key))
        return
      }
      if (!shouldAutoReject(cotizacion, new Date(expiryTick))) return
      const key = `${cotizacion.id}:${cotizacion.updatedAt || ''}`
      if (expirationsChecked.current.has(key)) return
      expirationsChecked.current.add(key)
      saveCotizacion(autoRejectedQuote(cotizacion, new Date(expiryTick)))
        .catch(() => expirationsChecked.current.delete(key))
    })
  }, [loaded, cotizaciones, expiryTick])

  const ahora = new Date(expiryTick)
  const hoyLocal = ahora.toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' })
  const periodo = ahora.toLocaleDateString('es-CL', { month: 'long', year: 'numeric', timeZone: 'America/Santiago' })
  const fechaHoy = ahora.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Santiago' })
  const resumen = resumenOperativo(cotizaciones || [], pagos || [], gastos || [], hoyLocal)

  // El contador público conserva exactamente la fórmula anterior.
  const aceptadas = resumen.enCurso + resumen.terminadas
  useEffect(() => {
    if (loaded) syncPublicStats(aceptadas).catch(() => {})
  }, [loaded, aceptadas])

  const recientes = cotizaciones?.slice(0, 5) || []
  const alertas = inventario?.filter(i => estadoStock(i) === 'rojo' || estadoStock(i) === 'amarillo') || []
  const criticos = alertas.filter(i => estadoStock(i) === 'rojo').length
  const finanzasListas = pagos !== null && gastos !== null
  const cobrosListos = loaded && pagos !== null

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 md:px-7 md:py-7 xl:px-9">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="mb-1 text-sm font-medium first-letter:uppercase text-slate-600">{fechaHoy}</p>
          <h1>Inicio</h1>
          <p className="mt-1 text-sm text-slate-600">Cotizaciones, cobros y entregas de Birth Studio.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/cotizador" className="inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-semibold text-white hover:bg-red-800">
            <Plus size={17} aria-hidden="true" /> Nueva cotización
          </Link>
          <Link to="/gastos" state={{ registro: 'pago' }} className={action}>
            <Wallet size={16} aria-hidden="true" /> Registrar pago
          </Link>
        </div>
      </header>

      <section aria-labelledby="prioridades-inicio" className="space-y-3">
        <h2 id="prioridades-inicio" className="text-base font-bold">Pendientes</h2>
        <div className="grid gap-2.5 sm:grid-cols-3">
          <Metric label="Por responder" value={loaded ? resumen.porAceptar : '—'}
            caption="Cotizaciones por aceptar" icon={Clock} to="/cotizaciones?estado=por_aceptar" />
          <Metric label="Por cobrar" value={cobrosListos ? clp(resumen.saldo) : '—'}
            caption={cobrosListos ? `${resumen.porCobrar.length} ${resumen.porCobrar.length === 1 ? 'cotización pendiente' : 'cotizaciones pendientes'}` : 'Cargando cobros…'} icon={Wallet}
            onClick={cobrosListos && resumen.porCobrar.length ? () => document.getElementById('cobros-inicio')?.scrollIntoView({ block: 'start' }) : undefined} />
          <Metric label="Entregas pendientes" value={loaded ? resumen.entregas.length : '—'}
            caption="Trabajos en curso con fecha" icon={CalendarDays} />
        </div>
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <section className="studio-surface min-w-0 overflow-hidden">
          <PanelHeading title="Cotizaciones recientes" right={<Link to="/cotizaciones" className={link}>Ver todas <ArrowRight size={14} /></Link>} />
          {!loaded || !recientes.length ? (
            <p className={`px-4 py-5 ${muted}`}>{loaded ? 'Todavía no hay cotizaciones.' : 'Cargando cotizaciones…'}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recientes.map(c => {
                const estado = ESTADOS[c.estado]
                return <li key={c.id}>
                  <QuoteLink quote={c} mode="resumen" className={row}>
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold">{nombre(c)}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-slate-600">#{c.numero} · {fechaCorta(c.createdAt)}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold tabular-nums">{clp(c.total)}</p>
                      {estado && <span className={`mt-0.5 inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium ${estado.color}`}>{estado.label}</span>}
                    </div>
                  </QuoteLink>
                </li>
              })}
            </ul>
          )}
        </section>

        <div className="grid min-w-0 gap-4">
          <section className="studio-surface overflow-hidden">
            <PanelHeading title="Agenda de entregas" right={<Link to="/cotizaciones?estado=aceptada" className={link}>En curso <ArrowRight size={14} /></Link>} />
            {!loaded || !resumen.entregas.length ? (
              <p className={`px-4 py-5 ${muted}`}>{loaded ? 'No hay entregas con fecha.' : 'Cargando entregas…'}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {resumen.entregas.slice(0, 4).map(c => {
                  const fecha = c.fechaEntrega.slice(0, 10)
                  return <li key={c.id}>
                    <QuoteLink quote={c} mode="resumen" className={row}>
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold">{nombre(c)}</p><p className="text-xs text-slate-600">#{c.numero}</p>
                      </div>
                      <time dateTime={fecha} className={`shrink-0 text-right text-xs font-semibold ${fecha < hoyLocal ? 'text-primary' : 'text-slate-600'}`}>
                        {fecha < hoyLocal && 'Vencida · '}{fecha === hoyLocal ? 'Hoy' : fechaCorta(`${fecha}T12:00:00`)}
                      </time>
                    </QuoteLink>
                  </li>
                })}
              </ul>
            )}
          </section>

          <section id="cobros-inicio" className="studio-surface overflow-hidden">
            <PanelHeading title="Saldos por cobrar" />
            {!cobrosListos || !resumen.porCobrar.length ? (
              <p className={`px-4 py-5 ${muted}`}>{cobrosListos ? 'No hay saldos pendientes registrados.' : 'Cargando cobros…'}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {resumen.porCobrar.map(({ cotizacion: c, saldo }) => (
                  <li key={c.id}><QuoteLink quote={c} mode="finanzas" className={row}>
                    <span className="min-w-0 break-words text-sm font-semibold">{nombre(c)} <span className="ml-1 text-xs font-normal text-slate-600">#{c.numero}</span></span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{clp(saldo)} <ArrowRight size={13} className="ml-1 inline" aria-hidden="true" /></span>
                  </QuoteLink></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <section className="studio-surface overflow-hidden">
        <PanelHeading title="Balance del mes" right={<Link to="/gastos" className={link}>Ver finanzas <ArrowRight size={14} /></Link>} />
        <p className="px-4 pt-3 text-sm text-slate-600">Birth Studio · {periodo}</p>
        <dl className="grid gap-3 p-4 sm:grid-cols-3">
          {[
            ['Ingresos registrados', resumen.ingresos],
            ['Gastos registrados', resumen.egresos],
            ['Ingresos menos gastos', resumen.ingresos - resumen.egresos],
          ].map(([label, value]) => <div key={label}>
            <dt className="text-sm text-slate-600">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{finanzasListas ? clp(value) : '—'}</dd>
          </div>)}
        </dl>
        <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-600">
          {loaded ? `${resumen.enCurso} ${resumen.enCurso === 1 ? 'trabajo' : 'trabajos'} en curso · ${resumen.terminadas} ${resumen.terminadas === 1 ? 'terminado' : 'terminados'}` : 'Cargando trabajos…'}
        </p>
      </section>

      <section className="studio-surface flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
        <div className="flex items-start gap-2">
          <Package size={17} className="mt-0.5 text-slate-600" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold">Inventario</h2>
            <p className={muted}>{inventario === null ? 'Cargando stock…' : alertas.length
              ? `${criticos} en nivel crítico o agotado · ${alertas.length - criticos} bajo el óptimo`
              : 'Sin alertas de stock.'}</p>
          </div>
        </div>
        <Link to="/inventario" className={link}>Ver inventario <ArrowRight size={14} /></Link>
      </section>
    </div>
  )
}
