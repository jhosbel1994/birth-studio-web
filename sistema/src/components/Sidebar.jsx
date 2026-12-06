import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { LogOut, KeyRound, ChevronLeft, ChevronRight } from 'lucide-react'
import { doLogout, ModalCambiarPin } from '../pages/Login'
import { NAV_GROUPS } from './navigation'

export default function Sidebar({ collapsed = false, onToggle }) {
  const [modalPin, setModalPin] = useState(false)
  const handleLogout = () => {
    if (!confirm('¿Cerrar sesión?')) return
    doLogout()
    window.location.reload()
  }
  const item = `studio-nav-link ${collapsed ? 'justify-center' : ''}`
  return (
    <>
      {modalPin && <ModalCambiarPin onClose={() => setModalPin(false)} />}
      <aside className={`${collapsed ? 'w-[4.75rem]' : 'w-72'} studio-sidebar fixed inset-y-0 left-0 z-30 flex flex-col`}>
        <div className={`flex items-center border-b border-slate-200 ${collapsed ? 'h-[72px] justify-center' : 'h-[72px] gap-3 px-5'}`}>
          <img src="/cotizador/logo-birth-dark.png" alt="Birth Studio" className="h-8 w-auto object-contain" />
          {!collapsed && <div className="min-w-0"><p className="text-sm font-semibold">Birth Studio</p><p className="text-xs text-slate-600">Sistema interno</p></div>}
        </div>
        <button type="button" onClick={onToggle}
          title={collapsed ? 'Expandir menú' : 'Contraer menú'}
          aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
          aria-expanded={!collapsed}
          className="studio-control absolute right-0 top-[60px] z-10 grid h-6 w-6 translate-x-1/2 place-items-center">
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
        <nav aria-label="Módulos" className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-3">
          {NAV_GROUPS.map(({ label, links }, index) => (
            <div key={label} role="group" aria-label={label} className={index ? 'mt-2 border-t border-slate-200 pt-2' : ''}>
              {!collapsed && <p className="px-3 pb-1 text-xs font-semibold text-slate-600">{label}</p>}
              {links.map(({ to, icon: Icon, label: name }) => (
                <NavLink key={to} to={to} title={collapsed ? name : undefined} aria-label={collapsed ? name : undefined} className={item}>
                  <Icon size={17} strokeWidth={1.65} aria-hidden="true" />
                  {!collapsed && name}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-slate-200 px-2.5 py-2">
          <button type="button" className={`${item} w-full`} onClick={() => setModalPin(true)}
            aria-label={collapsed ? 'Cambiar clave' : undefined} title={collapsed ? 'Cambiar clave' : undefined}>
            <KeyRound size={16} aria-hidden="true" />{!collapsed && 'Cambiar clave'}
          </button>
          <button type="button" className={`${item} w-full`} onClick={handleLogout}
            aria-label={collapsed ? 'Cerrar sesión' : undefined} title={collapsed ? 'Cerrar sesión' : undefined}>
            <LogOut size={16} aria-hidden="true" />{!collapsed && 'Cerrar sesión'}
          </button>
        </div>
      </aside>
    </>
  )
}
