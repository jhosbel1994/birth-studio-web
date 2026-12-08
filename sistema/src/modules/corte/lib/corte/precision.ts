import { cajaDeAnillo, cajaUnion, enSolido, segmentosIntersecan } from "./geometria";
import type { Anillo, Caja, Punto, Subtrazo } from "./tipos";

export const TOL_CURVA_MM = 0.01;
// Dos errores de aplanado y redondeo al escribir las coordenadas de exportación.
export const RESGUARDO_MM = 2 * TOL_CURVA_MM + 0.002;

function mitad(a: Punto, b: Punto): Punto {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function dist2(p: Punto, a: Punto, b: Punto): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const largo2 = dx * dx + dy * dy;
  const t = largo2 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / largo2)) : 0;
  return (p.x - a.x - dx * t) ** 2 + (p.y - a.y - dy * t) ** 2;
}

// Subdivide por la envolvente de los puntos de control. La curva queda
// dentro de la tolerancia respecto de cada segmento, incluso si es un lazo.
function aplanarCubica(a: Punto, b: Punto, c: Punto, d: Punto, puntos: Anillo, profundidad = 0): void {
  if (Math.max(dist2(b, a, d), dist2(c, a, d)) <= TOL_CURVA_MM ** 2) {
    puntos.push(d);
    return;
  }
  if (profundidad >= 24) throw new Error("Una curva supera la precisión admitida para el corte.");
  const ab = mitad(a, b), bc = mitad(b, c), cd = mitad(c, d);
  const abc = mitad(ab, bc), bcd = mitad(bc, cd);
  const centro = mitad(abc, bcd);
  aplanarCubica(a, ab, abc, centro, puntos, profundidad + 1);
  aplanarCubica(centro, bcd, cd, d, puntos, profundidad + 1);
}

export function aplanarSubtrazo(comandos: Subtrazo["comandos"]): Anillo {
  const puntos: Anillo = [];
  for (const c of comandos) {
    if (c.t === "Z") continue;
    const fin = { x: c.x, y: c.y };
    const inicio = puntos.at(-1);
    if (c.t === "C" && inicio) {
      aplanarCubica(inicio, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }, fin, puntos);
    } else if (c.t === "Q" && inicio) {
      const b = { x: (inicio.x + 2 * c.x1) / 3, y: (inicio.y + 2 * c.y1) / 3 };
      const d = { x: (fin.x + 2 * c.x1) / 3, y: (fin.y + 2 * c.y1) / 3 };
      aplanarCubica(inicio, b, d, fin, puntos);
    } else {
      puntos.push(fin);
    }
  }
  return puntos.filter((p, i) => i === 0 || Math.hypot(p.x - puntos[i - 1].x, p.y - puntos[i - 1].y) > 1e-8);
}

type Arista = { a: Punto; b: Punto; minX: number; maxX: number; minY: number; maxY: number };

export type Figura = {
  caja: Caja;
  aristas: Arista[];
  franjas: Arista[][];
  alturaFranja: number;
  rellenos: Anillo[];
  puntos: Punto[];
};

export function figuraDeTrazos(trazos: Pick<Subtrazo, "poligono" | "cerrado" | "tipo">[]): Figura {
  const aristas: Arista[] = [];
  for (const { poligono, cerrado } of trazos) {
    for (let i = 0, n = cerrado ? poligono.length : poligono.length - 1; i < n; i++) {
      const a = poligono[i], b = poligono[(i + 1) % poligono.length];
      if (a.x === b.x && a.y === b.y) continue;
      aristas.push({
        a, b, minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
        minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y),
      });
    }
  }
  const caja = cajaUnion(trazos.map((t) => cajaDeAnillo(t.poligono)));
  const alturaFranja = Math.max(0.5, caja.alto / 32);
  const franjas: Arista[][] = Array.from({ length: 33 }, () => []);
  aristas.sort((a, b) => a.minX - b.minX);
  for (const e of aristas) {
    const inicio = Math.floor((e.minY - caja.y) / alturaFranja);
    const fin = Math.min(32, Math.floor((e.maxY - caja.y) / alturaFranja));
    for (let i = inicio; i <= fin; i++) franjas[i].push(e);
  }
  return {
    caja, aristas, franjas, alturaFranja,
    rellenos: trazos.filter((t) => t.cerrado && t.tipo === "corte").map((t) => t.poligono),
    puntos: trazos.flatMap((t) => t.poligono.slice(0, 1)),
  };
}

// dx/dy expresan la posición de B respecto a A. Se prueban aristas de trazos
// abiertos y cerrados, y la contención se evalúa solo en material de corte.
export function figurasInterfieren(a: Figura, b: Figura, dx: number, dy: number, sep: number): boolean {
  const ca = a.caja, cb = b.caja;
  if (ca.x > dx + cb.x + cb.ancho + sep || dx + cb.x > ca.x + ca.ancho + sep ||
      ca.y > dy + cb.y + cb.alto + sep || dy + cb.y > ca.y + ca.alto + sep) return false;
  if (a.puntos.some((p) => enSolido({ x: p.x - dx, y: p.y - dy }, b.rellenos)) ||
      b.puntos.some((p) => enSolido({ x: p.x + dx, y: p.y + dy }, a.rellenos))) return true;
  const sep2 = Math.max(0, sep - 1e-7) ** 2;
  for (const ea of a.aristas) {
    const minX = ea.minX - dx - sep, maxX = ea.maxX - dx + sep;
    const minY = ea.minY - dy - sep, maxY = ea.maxY - dy + sep;
    const inicio = Math.max(0, Math.floor((minY - cb.y) / b.alturaFranja));
    const fin = Math.min(32, Math.floor((maxY - cb.y) / b.alturaFranja));
    for (let i = inicio; i <= fin; i++) {
      for (const eb of b.franjas[i]) {
        if (eb.minX > maxX) break;
        if (eb.maxX < minX || eb.minY > maxY || eb.maxY < minY) continue;
        if (i > inicio && Math.floor((eb.minY - cb.y) / b.alturaFranja) < i) continue;
        const p = { x: eb.a.x + dx, y: eb.a.y + dy };
        const q = { x: eb.b.x + dx, y: eb.b.y + dy };
        if (segmentosIntersecan(ea.a, ea.b, p, q)) return true;
        if (dist2(ea.a, p, q) < sep2 || dist2(ea.b, p, q) < sep2 ||
            dist2(p, ea.a, ea.b) < sep2 || dist2(q, ea.a, ea.b) < sep2) return true;
      }
    }
  }
  return false;
}
