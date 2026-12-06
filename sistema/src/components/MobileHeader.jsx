import { useEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Menu, X, LogOut, KeyRound } from 'lucide-react'
import { doLogout, ModalCambiarPin } from '../pages/Login'
import { NAV_GROUPS } from './navigation'

export default function MobileHeader() {
  const [open, setOpen] = useState(false)
  const dialog = useRef(null)
  useEffect(() => {
    if (open && !dialog.current.open) dialog.current.showModal()
    if (!open && dialog.current.open) dialog.current.close()
  }, [open])
  const [modalPin, setModalPin] = useState(false)

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)')
    const closeOnDesktop = event => { if (event.matches) setOpen(false) }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  const handleLogout = () => {
    if (!confirm('¿Cerrar sesión?')) return
    doLogout()
    window.location.reload()
  }

  return (
    <>
      {modalPin && <ModalCambiarPin onClose={() => setModalPin(false)} />}

      <header
        className="mobile-app-header sticky top-0 z-50 border-b border-slate-200 bg-white lg:hidden"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="flex h-14 items-center justify-between px-4">
          <img
            src="/cotizador/logo-birth-dark.png"
            alt="Birth Studio"
            className="h-8 w-auto object-contain"
          />
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex h-10 w-10 items-center justify-center studio-control text-on-surface active:bg-primary active:text-white"
            aria-label="Abrir menú"
            aria-expanded={open} aria-controls="mobile-modules"
          >
            <Menu size={21} />
          </button>
        </div>
      </header>

      <dialog id="mobile-modules" ref={dialog} aria-label="Menú del sistema"
        onClose={() => setOpen(false)}
        onClick={e => { if (e.target === e.currentTarget) setOpen(false) }}
        className="studio-mobile-dialog fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 backdrop:bg-black/45 lg:hidden">
          <div className="absolute inset-y-0 right-0 flex w-[86%] max-w-xs flex-col bg-white shadow-xl"
            style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
            <div className="flex h-14 items-center justify-between border-b border-black/10 px-4 shrink-0">
              <img src="/cotizador/logo-birth-dark.png" alt="Birth Studio" className="h-8 w-auto object-contain" />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-black/10 text-on-surface active:bg-primary active:text-white"
                aria-label="Cerrar menú"
              >
                <X size={20} />
              </button>
            </div>

            <nav aria-label="Módulos" className="flex-1 overflow-y-auto p-3">
              {NAV_GROUPS.map(({ label, links }, index) => (
                <div key={label} role="group" aria-label={label} className={index ? 'mt-2 border-t border-slate-200 pt-2' : ''}>
                  <p className="px-3 pb-1 text-xs font-semibold text-slate-600">{label}</p>
                  {links.map(({ to, icon: Icon, label: name }) => (
                    <NavLink key={to} to={to} className="studio-nav-link min-h-11" onClick={() => setOpen(false)}>
                      <Icon size={18} aria-hidden="true" />{name}
                    </NavLink>
                  ))}
                </div>
              ))}
            </nav>

            <div
              className="grid grid-cols-2 gap-2 border-t border-black/10 p-3 shrink-0"
              style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
            >
              <button
                type="button"
                onClick={() => { setOpen(false); setModalPin(true) }}
                className="flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-3 py-2.5 text-xs font-dm text-on-surface-variant active:bg-black/5"
              >
                <KeyRound size={15} />
                Clave
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-3 py-2.5 text-xs font-dm text-primary active:bg-red-50"
              >
                <LogOut size={15} />
                Salir
              </button>
            </div>
          </div>
      </dialog>
    </>
  )
}
