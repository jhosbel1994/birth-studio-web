import { NavLink } from 'react-router-dom'
import { MOBILE_NAV } from './navigation'

export default function BottomNav() {
  return (
    <nav aria-label="Accesos rápidos" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
      {MOBILE_NAV.map(({ to, icon: Icon, label }) => (
        <NavLink key={to} to={to}
          className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-1 border-t-2 px-1 text-[11px] font-medium ${isActive ? 'border-primary text-primary' : 'border-transparent text-slate-600'}`}>
          <Icon size={17} aria-hidden="true" />{label}
        </NavLink>
      ))}
    </nav>
  )
}
