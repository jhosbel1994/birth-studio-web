import { doc, getDocFromServer } from 'firebase/firestore'
import { db } from '../firebase'

const campos = ['bancoTitular', 'bancoRut', 'banco', 'tipoCuenta', 'numeroCuenta', 'correoPagos']

export async function cargarDatosTransferencia() {
  const snap = await getDocFromServer(doc(db, 'settings', 'datosTransferencia'))
  const texto = snap.data()?.datos
  if (typeof texto !== 'string') throw new Error('Datos de transferencia no configurados.')
  const datos = JSON.parse(texto)
  if (!datos || campos.some(campo => typeof datos[campo] !== 'string' || !datos[campo].trim())) {
    throw new Error('Datos de transferencia incompletos.')
  }
  return Object.fromEntries(campos.map(campo => [campo, datos[campo].trim()]))
}
