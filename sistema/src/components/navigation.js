import { LayoutDashboard, Calculator, Shapes, Users, FileText, ScrollText, Wallet, Boxes, Truck, Image, Box, Frame, Scissors, ClipboardList } from 'lucide-react'

export const NAV_GROUPS = [
  { label: 'Operación', links: [
    { to: '/dashboard', icon: LayoutDashboard, label: 'Inicio' },
    { to: '/cotizador', icon: Calculator, label: 'Cotizador' },
    { to: '/tarifario', icon: ClipboardList, label: 'Tarifario taller' },
    { to: '/cotizaciones', icon: FileText, label: 'Cotizaciones' },
    { to: '/costeo-letras', icon: Shapes, label: 'Costeo de letras' },
    { to: '/corte', icon: Scissors, label: 'Corte' },
  ] },
  { label: 'Administración', links: [
    { to: '/clientes', icon: Users, label: 'Clientes' },
    { to: '/contratos', icon: ScrollText, label: 'Contratos' },
    { to: '/gastos', icon: Wallet, label: 'Finanzas' },
    { to: '/inventario', icon: Boxes, label: 'Inventario' },
    { to: '/proveedores', icon: Truck, label: 'Proveedores' },
  ] },
  { label: 'Diseño', links: [
    { to: '/galeria', icon: Image, label: 'Galería' },
    { to: '/prototipo', icon: Box, label: 'Prototipo de logo' },
    { to: '/mockup-vitrina', icon: Frame, label: 'Mockup de vitrina' },
  ] },
]

const links = NAV_GROUPS.flatMap(group => group.links)
export const MOBILE_NAV = ['/dashboard', '/cotizador', '/cotizaciones', '/gastos']
  .map(to => links.find(link => link.to === to))
