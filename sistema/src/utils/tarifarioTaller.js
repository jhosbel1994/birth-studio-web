// Tarifas netas consultivas. Los importes del negocio viven en Firestore, no en el bundle público.
export const SHEET_CM = { width: 122.2, height: 244.4 }
export const SHEET_M2 = SHEET_CM.width * SHEET_CM.height / 10000
export const IVA = .19
// Medidas nominales del equipo; no descuentan márgenes ni fijaciones.
export const LASER_CM = { width: 130, height: 90 }
export const GROUPS = [
  {title:'Impresiones y gráfica', rows:[
    {key:'pvc',name:'Lona PVC',unit:'m²',note:'Sin instalación'},
    {key:'backlight',name:'Lona backlight',unit:'m²',install:true},
    {key:'vinilBlanco',name:'Adhesivo vinil blanco',unit:'m²',install:true},
    {key:'vinilBlancoVolumen',name:'Vinil blanco · más de 5 m²',unit:'m²',install:true,installKey:'vinilBlanco'},
    {key:'vinilTransparente',name:'Adhesivo vinil transparente',unit:'m²',install:true},
    {key:'microperforado',name:'Adhesivo microperforado',unit:'m²',install:true},
    {key:'cierre',name:'Cierre perimetral',unit:'m²'},
  ]},
  {title:'Fabricación y terminaciones',rows:[
    {key:'marcoMetal',name:'Marco tensado metal',unit:'m²',install:true,note:'Instalación aparte'},
    {key:'marcoMadera',name:'Marco tensado madera',unit:'m²'},
    {key:'caja',name:'Caja luminosa',unit:'m²'},
    {key:'cajaDoble',name:'Caja luminosa doble cara',unit:'m²'},
    {key:'paloma',name:'Palomas',unit:'m²'},
    {key:'ojetillo',name:'Ojetillo',unit:'unidad'},
  ]},
  {title:'Máquina láser',rows:[
    {key:'corte',name:'Corte láser',unit:'min'},
    {key:'grabado',name:'Grabado láser',unit:'min'},
  ]},
]
const keys = [...GROUPS.flatMap(g=>g.rows.flatMap(r=>[r.key,...(r.install?[(r.installKey||r.key)+'Inst']:[])])),'acrilico3Costo','acrilico3Venta','acrilico5Costo','acrilico5Venta']
export function rate(value){
  if(value===null||value===undefined||value==='') return null
  const n=Number(value)
  return Number.isFinite(n)&&n>=0?n:null
}
export function sanitizePrices(values={}){
  return Object.fromEntries([...new Set(keys)].map(k=>[k,rate(values[k])]))
}
export function acrylicRate(values,thickness){
  const cost=rate(values['acrilico'+thickness+'Costo'])
  const sale=rate(values['acrilico'+thickness+'Venta'])
  return {cost,sale,costM2:cost===null?null:cost/SHEET_M2,saleM2:sale===null?null:sale/SHEET_M2,gain:cost===null||sale===null?null:sale-cost,margin:cost===null||!sale?null:(sale-cost)/sale}
}
export function calcAcrylic({width,height,quantity,cut,engrave,thickness},values){
  const w=rate(width),h=rate(height),q=rate(quantity),c=rate(cut),g=rate(engrave)
  if(!w||!h||!q||!Number.isInteger(q)||c===null||g===null)return null
  const fits=(w<=SHEET_CM.width&&h<=SHEET_CM.height)||(h<=SHEET_CM.width&&w<=SHEET_CM.height)
  if(!fits)return {error:'La pieza no cabe en una plancha completa.'}
  const laserFits=(w<=LASER_CM.width&&h<=LASER_CM.height)||(h<=LASER_CM.width&&w<=LASER_CM.height)
  const areaPerPiece=w*h/10000
  const minimumSheets=Math.max(1,Math.ceil(q*areaPerPiece/SHEET_M2-1e-9))
  const sale=acrylicRate(values,thickness).saleM2, cutRate=rate(values.corte), engravingRate=rate(values.grabado)
  if(sale===null||(c>0&&cutRate===null)||(g>0&&engravingRate===null))return {error:'Falta definir una tarifa necesaria.'}
  const area=w*h*q/10000
  const material=Math.round(area*sale),cutTotal=Math.round(c*(cutRate??0)),engravingTotal=Math.round(g*(engravingRate??0))
  const net=material+cutTotal+engravingTotal,iva=Math.round(net*IVA)
  return {area,material,cutTotal,engravingTotal,net,iva,total:net+iva,laserFits,minimumSheets,needsYieldReview:q>1||minimumSheets>1}
}
