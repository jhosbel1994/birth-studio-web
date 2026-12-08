// ─── NESTING PARA LETRAS CORPÓREAS (parte pura) ─────────────────────────────
// Escalado + empaque MaxRects (Best Short Side Fit) con rotación 0°/90°, y
// cálculo de cantos. Todo puro y testeable. Las partes que dependen del
// navegador (parseSvgPiezas con DOMParser/getBBox, calcularAreaRellena con
// <canvas>) van en un util cliente aparte al construir la pantalla de costeo.

export type BBox = { x: number; y: number; width: number; height: number };
export type PiezaBase = { id: string; x: number; y: number; w: number; h: number; perimetro: number };
export type PiezaMm = PiezaBase & { wMm: number; hMm: number; perimetroMm: number };
export type ItemColocado = { id: string; x: number; y: number; w: number; h: number; rot: boolean };

// mm por unidad SVG, calibrado con el ancho real del diseño ingresado.
export function calcularEscala(bboxUnion: BBox, anchoRealCm: number): number {
  if (!bboxUnion?.width) return 0;
  return (anchoRealCm * 10) / bboxUnion.width;
}

// El lienzo de origen corresponde a la plancha completa, no al bbox de los
// dibujos. Se admite la misma plancha girada 90°, pero no una proporción
// distinta: escalarla por fuerza deformaría o cambiaría el tamaño del corte.
export function calcularEscalaPlanchaOrigen(
  viewBox: BBox,
  anchoPlanchaMm: number,
  altoPlanchaMm: number,
): number {
  if (viewBox.width <= 0 || viewBox.height <= 0 || anchoPlanchaMm <= 0 || altoPlanchaMm <= 0) return 0;
  const escalaX = anchoPlanchaMm / viewBox.width;
  const escalaY = altoPlanchaMm / viewBox.height;
  return Math.abs(escalaX - escalaY) / Math.max(escalaX, escalaY) <= 0.01 ? (escalaX + escalaY) / 2 : 0;
}

export function escalarPiezas(piezas: PiezaBase[], mmPorUnidad: number): PiezaMm[] {
  return piezas.map((p) => ({
    ...p,
    wMm: p.w * mmPorUnidad,
    hMm: p.h * mmPorUnidad,
    perimetroMm: p.perimetro * mmPorUnidad,
  }));
}

type FreeRect = { x: number; y: number; w: number; h: number };
type Colocable = { id: string; w: number; h: number };
type Mesa = { items: ItemColocado[]; free: FreeRect[] };

// Empaqueta las cajas envolventes lo más apretado posible probando ambas
// orientaciones (0° y 90°). La separación se modela inflando plancha y piezas
// en `sep`, así el borde no pierde material.
export function nestearPiezas(
  piezasMm: PiezaMm[],
  mesaAncho: number,
  mesaAlto: number,
  separacion: number,
): { mesas: { items: ItemColocado[] }[]; piezasGigantes: Colocable[] } {
  const sep = Math.max(0, Number(separacion) || 0);
  const binW = mesaAncho + sep;
  const binH = mesaAlto + sep;

  const piezasGigantes: Colocable[] = [];
  const colocables: Colocable[] = [];
  for (const p of piezasMm) {
    const it = { id: p.id, w: p.wMm, h: p.hMm };
    const cabe = (it.w <= mesaAncho && it.h <= mesaAlto) || (it.h <= mesaAncho && it.w <= mesaAlto);
    if (cabe) colocables.push(it);
    else piezasGigantes.push(it);
  }
  // Piezas más grandes primero: mejor empaque.
  colocables.sort((a, b) => b.w * b.h - a.w * a.h);

  const mesas: Mesa[] = [];
  for (const it of colocables) {
    let colocada = false;
    for (const mesa of mesas) {
      if (colocarMaxRects(mesa, it, sep)) {
        colocada = true;
        break;
      }
    }
    if (!colocada) {
      const mesa: Mesa = { items: [], free: [{ x: 0, y: 0, w: binW, h: binH }] };
      colocarMaxRects(mesa, it, sep);
      mesas.push(mesa);
    }
  }

  return { mesas: mesas.map((m) => ({ items: m.items })), piezasGigantes };
}

function colocarMaxRects(mesa: Mesa, it: Colocable, sep: number): boolean {
  // Elige el free-rect con mejor "short side fit" entre las dos orientaciones.
  let best:
    | { x: number; y: number; ow: number; oh: number; rot: boolean; rw: number; rh: number; shortFit: number; longFit: number }
    | null = null;
  const orientaciones = [
    { ow: it.w + sep, oh: it.h + sep, rot: false, rw: it.w, rh: it.h },
    { ow: it.h + sep, oh: it.w + sep, rot: true, rw: it.h, rh: it.w },
  ];
  for (const o of orientaciones) {
    for (const fr of mesa.free) {
      if (o.ow <= fr.w && o.oh <= fr.h) {
        const shortFit = Math.min(fr.w - o.ow, fr.h - o.oh);
        const longFit = Math.max(fr.w - o.ow, fr.h - o.oh);
        if (!best || shortFit < best.shortFit || (shortFit === best.shortFit && longFit < best.longFit)) {
          best = { x: fr.x, y: fr.y, ...o, shortFit, longFit };
        }
      }
    }
  }
  if (!best) return false;

  mesa.items.push({ id: it.id, x: best.x, y: best.y, w: best.rw, h: best.rh, rot: best.rot });

  // Recalcula los free-rects: divide los que se solapan con el ocupado.
  const usado = { x: best.x, y: best.y, w: best.ow, h: best.oh };
  const nuevos: FreeRect[] = [];
  for (const fr of mesa.free) {
    if (!seSolapan(fr, usado)) {
      nuevos.push(fr);
      continue;
    }
    if (usado.x > fr.x) nuevos.push({ x: fr.x, y: fr.y, w: usado.x - fr.x, h: fr.h });
    if (usado.x + usado.w < fr.x + fr.w) nuevos.push({ x: usado.x + usado.w, y: fr.y, w: fr.x + fr.w - usado.x - usado.w, h: fr.h });
    if (usado.y > fr.y) nuevos.push({ x: fr.x, y: fr.y, w: fr.w, h: usado.y - fr.y });
    if (usado.y + usado.h < fr.y + fr.h) nuevos.push({ x: fr.x, y: usado.y + usado.h, w: fr.w, h: fr.y + fr.h - usado.y - usado.h });
  }
  mesa.free = podarContenidos(nuevos.filter((r) => r.w > 1 && r.h > 1));
  return true;
}

function seSolapan(a: FreeRect, b: FreeRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function contenidoEn(a: FreeRect, b: FreeRect): boolean {
  return a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
}
function podarContenidos(rects: FreeRect[]): FreeRect[] {
  return rects.filter((r, i) => !rects.some((o, j) => i !== j && contenidoEn(r, o)));
}

// ─── CANTOS ─────────────────────────────────────────────────────────────────
// tiras: cada una mide el largo de la plancha; tirasPorPlancha: cuántas caben
// apiladas en el otro lado de la mesa.
export function calcularCantos(
  perimetroTotalMm: number,
  mesaAncho: number,
  mesaAlto: number,
  altoCantoMm: number,
  separacion: number,
  largoTiraMm?: number,
): { tiras: number; tirasPorPlancha: number; planchasCantos: number; largoTiraMm: number } {
  const largo = largoTiraMm || mesaAncho;
  if (!perimetroTotalMm || perimetroTotalMm <= 0 || !altoCantoMm) {
    return { tiras: 0, tirasPorPlancha: 0, planchasCantos: 0, largoTiraMm: largo };
  }
  // Cada tira de canto se corta a lo LARGO de un lado de la plancha (122 o 244
  // cm); su ANCHO (el alto del canto) se apila en el lado transversal, con la
  // separación de corte entre tiras. Así, de una plancha salen `tirasPorPlancha`
  // tiras de `largo` cada una. Se necesitan las planchas que cubran el perímetro,
  // y el total de tiras es lo que se corta de esas planchas.
  const ladoTransversal = Math.abs(largo - mesaAlto) < Math.abs(largo - mesaAncho) ? mesaAncho : mesaAlto;
  const tirasPorPlancha = Math.max(1, Math.floor(ladoTransversal / (altoCantoMm + separacion)));
  const cantoPorPlanchaMm = tirasPorPlancha * largo;
  const planchasCantos = Math.max(1, Math.ceil(perimetroTotalMm / cantoPorPlanchaMm));
  const tiras = tirasPorPlancha * planchasCantos;
  return { tiras, tirasPorPlancha, planchasCantos, largoTiraMm: largo };
}
