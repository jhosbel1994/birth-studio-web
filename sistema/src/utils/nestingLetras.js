// ─── ANÁLISIS SVG + NESTING PARA LETRAS CORPÓREAS ────────────────────────────
// Lógica pura (sin React). Usa solo APIs nativas del navegador: DOMParser,
// SVGGraphicsElement.getBBox()/getTotalLength() y cajas envolventes.
// No es un anidado por contornos ni un archivo de producción.

const SELECTOR_PIEZAS = 'path, polygon, polyline, rect, circle, ellipse'

function esFormaValida(el) {
  return !el.closest('defs, clipPath, mask, symbol')
}

// Parsea el SVG, detecta una pieza por cada forma de nivel de corte (un <path>
// compuesto con hueco — ej. la "O" de un logo — ya es un solo elemento, por lo
// tanto una sola pieza, sin lógica adicional) y devuelve sus bbox/perímetro en
// las unidades originales del SVG.
export function parseSvgPiezas(svgText) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  if (doc.querySelector('parsererror')) {
    throw new Error('El archivo SVG no se pudo leer (formato inválido).')
  }

  const original = doc.documentElement
  if (original.localName !== 'svg') throw new Error('El archivo no es un SVG.')
  if (original.querySelector('text, use, image, foreignObject, svg svg')) {
    throw new Error('Exporta solo las piezas de corte como curvas, sin imágenes, símbolos ni texto editable.')
  }
  const originales = Array.from(original.querySelectorAll(SELECTOR_PIEZAS)).filter(esFormaValida)
  if (!originales.length || originales.length > 400) throw new Error('Usa un SVG de 1 a 400 formas de corte.')
  // No se adjunta el SVG suministrado al DOM: solo se copian atributos geométricos.
  const ns = 'http://www.w3.org/2000/svg'
  const svgEl = document.createElementNS(ns, 'svg')
  const atributos = ['d','points','x','y','width','height','cx','cy','r','rx','ry','fill-rule','transform']
  const copiar = (origen, destino, lista) => {
    for (const attr of lista) if (origen.hasAttribute(attr)) destino.setAttribute(attr, origen.getAttribute(attr))
  }
  for (const forma of originales) {
    let actual = document.createElementNS(ns, forma.localName)
    copiar(forma, actual, atributos)
    for (let p = forma.parentElement; p; p = p === original ? null : p.parentElement) {
      if (!p.hasAttribute('transform')) continue
      const g = document.createElementNS(ns, 'g')
      copiar(p, g, ['transform'])
      g.appendChild(actual)
      actual = g
    }
    svgEl.appendChild(actual)
  }
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;'
  host.appendChild(svgEl)
  document.body.appendChild(host)
  try {
    const nodos = Array.from(svgEl.querySelectorAll(SELECTOR_PIEZAS))
    const piezas = nodos
      .map((el, i) => {
        const bbox = el.getBBox()
        const m = el.getCTM()
        const sx = Math.hypot(m.a, m.b), sy = Math.hypot(m.c, m.d)
        if (!sx || !sy || Math.abs(sx - sy) > 0.0001 || Math.abs(m.a * m.c + m.b * m.d) > 0.0001) {
          throw new Error('Expande las transformaciones del SVG y vuelve a exportarlo para medir el perímetro.')
        }
        const puntos = [[bbox.x,bbox.y],[bbox.x+bbox.width,bbox.y],[bbox.x,bbox.y+bbox.height],[bbox.x+bbox.width,bbox.y+bbox.height]]
          .map(([x,y]) => new DOMPoint(x,y).matrixTransform(m))
        const xs = puntos.map(p => p.x), ys = puntos.map(p => p.y)
        const x = Math.min(...xs), y = Math.min(...ys)
        const perimetro = (typeof el.getTotalLength === 'function' ? el.getTotalLength() : 2 * (bbox.width + bbox.height)) * sx
        return { id: `pieza_${i}`, x, y, w: Math.max(...xs)-x, h: Math.max(...ys)-y, perimetro }
      })
      .filter(p => p.w > 0 && p.h > 0)

    if (piezas.length === 0) {
      throw new Error('Las piezas detectadas no tienen área (¿SVG vacío o solo trazos sin relleno?).')
    }

    const minX = Math.min(...piezas.map(p => p.x))
    const minY = Math.min(...piezas.map(p => p.y))
    const maxX = Math.max(...piezas.map(p => p.x + p.w))
    const maxY = Math.max(...piezas.map(p => p.y + p.h))
    const bboxUnion = { x: minX, y: minY, width: maxX - minX, height: maxY - minY }

    return { piezas, bboxUnion }
  } finally {
    document.body.removeChild(host)
  }
}

export function escalarPiezas(piezas, mmPorUnidad) {
  return piezas.map(p => ({
    ...p,
    wMm: p.w * mmPorUnidad,
    hMm: p.h * mmPorUnidad,
    perimetroMm: p.perimetro * mmPorUnidad,
  }))
}

// ─── NESTING: MaxRects (Best Short Side Fit) con rotación 0°/90° ──────────────
// Empaqueta las cajas envolventes lo más apretado posible probando ambas
// orientaciones (0° y 90°) para aprovechar mejor la plancha (menos planchas).
// Sigue siendo por CAJA (no por contorno real ni ángulos libres). La separación
// se modela inflando la plancha y cada pieza en `sep`, así el borde no pierde.
export function nestearPiezas(piezasMm, mesaAncho, mesaAlto, separacion) {
  const sep = Math.max(0, Number(separacion) || 0)
  const binW = mesaAncho + sep
  const binH = mesaAlto + sep

  const piezasGigantes = []
  const colocables = []
  for (const p of piezasMm) {
    const it = { id: p.id, w: p.wMm, h: p.hMm }
    const cabe = (it.w <= mesaAncho && it.h <= mesaAlto) || (it.h <= mesaAncho && it.w <= mesaAlto)
    if (cabe) colocables.push(it)
    else piezasGigantes.push(it)
  }
  // Piezas más grandes primero: mejor empaque.
  colocables.sort((a, b) => (b.w * b.h) - (a.w * a.h))

  const mesas = []
  for (const it of colocables) {
    let colocada = false
    for (const mesa of mesas) {
      if (colocarMaxRects(mesa, it, sep)) { colocada = true; break }
    }
    if (!colocada) {
      const mesa = { items: [], free: [{ x: 0, y: 0, w: binW, h: binH }] }
      colocarMaxRects(mesa, it, sep)
      mesas.push(mesa)
    }
  }

  return { mesas: mesas.map(m => ({ items: m.items })), piezasGigantes }
}

function colocarMaxRects(mesa, it, sep) {
  // Elige el free-rect con mejor "short side fit" entre las dos orientaciones.
  let best = null
  const orientaciones = [
    { ow: it.w + sep, oh: it.h + sep, rot: false, rw: it.w, rh: it.h },
    { ow: it.h + sep, oh: it.w + sep, rot: true, rw: it.h, rh: it.w },
  ]
  for (const o of orientaciones) {
    for (const fr of mesa.free) {
      if (o.ow <= fr.w && o.oh <= fr.h) {
        const shortFit = Math.min(fr.w - o.ow, fr.h - o.oh)
        const longFit = Math.max(fr.w - o.ow, fr.h - o.oh)
        if (!best || shortFit < best.shortFit || (shortFit === best.shortFit && longFit < best.longFit)) {
          best = { x: fr.x, y: fr.y, ...o, shortFit, longFit }
        }
      }
    }
  }
  if (!best) return false

  mesa.items.push({ id: it.id, x: best.x, y: best.y, w: best.rw, h: best.rh, rot: best.rot })

  // Recalcula los free-rects: divide los que se solapan con el ocupado.
  const usado = { x: best.x, y: best.y, w: best.ow, h: best.oh }
  const nuevos = []
  for (const fr of mesa.free) {
    if (!seSolapan(fr, usado)) { nuevos.push(fr); continue }
    if (usado.x > fr.x) nuevos.push({ x: fr.x, y: fr.y, w: usado.x - fr.x, h: fr.h })
    if (usado.x + usado.w < fr.x + fr.w) nuevos.push({ x: usado.x + usado.w, y: fr.y, w: fr.x + fr.w - usado.x - usado.w, h: fr.h })
    if (usado.y > fr.y) nuevos.push({ x: fr.x, y: fr.y, w: fr.w, h: usado.y - fr.y })
    if (usado.y + usado.h < fr.y + fr.h) nuevos.push({ x: fr.x, y: usado.y + usado.h, w: fr.w, h: fr.y + fr.h - usado.y - usado.h })
  }
  mesa.free = podarContenidos(nuevos.filter(r => r.w > 1 && r.h > 1))
  return true
}

function seSolapan(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}
function contenidoEn(a, b) {
  return a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h
}
function podarContenidos(rects) {
  return rects.filter((r, i) => !rects.some((o, j) => i !== j && contenidoEn(r, o)))
}
