// ─── GEOMETRÍA DE POLÍGONOS (pura) ──────────────────────────────────────────
// Operaciones vectoriales para el anidado por contornos: área, caja envolvente,
// punto-en-polígono, intersección de segmentos, solape de polígonos simples
// (cóncavos incluidos) y distancia mínima entre polígonos para respetar la
// separación. Sin dependencias externas: todo es testeable en Node.

import type { Anillo, Caja, Punto } from "./tipos";

const EPS = 1e-9;

export function area(poligono: Anillo): number {
  // Shoelace. Devuelve valor con signo; usar Math.abs para el área geométrica.
  let s = 0;
  for (let i = 0, n = poligono.length; i < n; i++) {
    const a = poligono[i];
    const b = poligono[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export function areaAbs(poligono: Anillo): number {
  return Math.abs(area(poligono));
}

export function cajaDeAnillo(poligono: Anillo): Caja {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poligono) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, ancho: maxX - minX, alto: maxY - minY };
}

export function cajaUnion(cajas: Caja[]): Caja {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of cajas) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x + c.ancho > maxX) maxX = c.x + c.ancho;
    if (c.y + c.alto > maxY) maxY = c.y + c.alto;
  }
  return { x: minX, y: minY, ancho: maxX - minX, alto: maxY - minY };
}

export function cajasSolapan(a: Caja, b: Caja, holgura = 0): boolean {
  return (
    a.x < b.x + b.ancho + holgura &&
    a.x + a.ancho + holgura > b.x &&
    a.y < b.y + b.alto + holgura &&
    a.y + a.alto + holgura > b.y
  );
}

export function trasladar(poligono: Anillo, dx: number, dy: number): Anillo {
  return poligono.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

export function escalar(poligono: Anillo, factor: number): Anillo {
  return poligono.map((p) => ({ x: p.x * factor, y: p.y * factor }));
}

/** Rota un punto los grados dados alrededor del origen (ejes SVG: y hacia abajo). */
export function rotarPunto(p: Punto, grados: number): Punto {
  switch (((grados % 360) + 360) % 360) {
    case 0:
      return { x: p.x, y: p.y };
    case 90:
      return { x: -p.y, y: p.x };
    case 180:
      return { x: -p.x, y: -p.y };
    case 270:
      return { x: p.y, y: -p.x };
    default: {
      const r = (grados * Math.PI) / 180;
      const c = Math.cos(r), s = Math.sin(r);
      return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
    }
  }
}

export function rotar(poligono: Anillo, grados: number): Anillo {
  return poligono.map((p) => rotarPunto(p, grados));
}

/** Punto dentro de polígono simple (regla par/impar por rayo horizontal). */
export function puntoEnPoligono(p: Punto, poligono: Anillo): boolean {
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const a = poligono[i];
    const b = poligono[j];
    const cruza = a.y > p.y !== b.y > p.y;
    if (cruza) {
      const xCorte = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < xCorte) dentro = !dentro;
    }
  }
  return dentro;
}

function orientacion(a: Punto, b: Punto, c: Punto): number {
  const v = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
  if (v > EPS) return 1;
  if (v < -EPS) return -1;
  return 0;
}

function enSegmento(a: Punto, b: Punto, p: Punto): boolean {
  return (
    Math.min(a.x, b.x) - EPS <= p.x &&
    p.x <= Math.max(a.x, b.x) + EPS &&
    Math.min(a.y, b.y) - EPS <= p.y &&
    p.y <= Math.max(a.y, b.y) + EPS
  );
}

/** ¿Se cruzan los segmentos p1p2 y p3p4? (incluye toques colineales) */
export function segmentosIntersecan(p1: Punto, p2: Punto, p3: Punto, p4: Punto): boolean {
  const o1 = orientacion(p1, p2, p3);
  const o2 = orientacion(p1, p2, p4);
  const o3 = orientacion(p3, p4, p1);
  const o4 = orientacion(p3, p4, p2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && enSegmento(p1, p2, p3)) return true;
  if (o2 === 0 && enSegmento(p1, p2, p4)) return true;
  if (o3 === 0 && enSegmento(p3, p4, p1)) return true;
  if (o4 === 0 && enSegmento(p3, p4, p2)) return true;
  return false;
}

/**
 * ¿Se solapan dos polígonos simples (posiblemente cóncavos)?
 * Verdadero si alguna arista se cruza o si uno contiene un vértice del otro.
 */
export function poligonosSolapan(a: Anillo, b: Anillo): boolean {
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j];
      const b2 = b[(j + 1) % b.length];
      if (segmentosIntersecan(a1, a2, b1, b2)) return true;
    }
  }
  // Sin cruces: uno puede estar totalmente dentro del otro.
  if (a.length && puntoEnPoligono(a[0], b)) return true;
  if (b.length && puntoEnPoligono(b[0], a)) return true;
  return false;
}

function distanciaPuntoSegmento(p: Punto, a: Punto, b: Punto): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const largo2 = dx * dx + dy * dy;
  if (largo2 < EPS) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / largo2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// ─── Piezas con huecos (regla par/impar) ────────────────────────────────────
// Una pieza puede tener varios anillos: el exterior y sus huecos. El MATERIAL
// (sólido) es donde un punto está dentro de un número IMPAR de anillos. Así, una
// pieza colocada dentro del hueco de otra NO se considera solapada.

/** ¿Está el punto en el material (sólido) definido por los anillos? */
export function enSolido(p: Punto, anillos: Anillo[]): boolean {
  let dentro = false;
  for (const a of anillos) if (puntoEnPoligono(p, a)) dentro = !dentro;
  return dentro;
}

/** ¿Cruza alguna arista de A con alguna de B? (contacto/solape de líneas) */
export function aristasCruzan(anillosA: Anillo[], anillosB: Anillo[]): boolean {
  for (const a of anillosA) {
    for (let i = 0; i < a.length; i++) {
      const a1 = a[i];
      const a2 = a[(i + 1) % a.length];
      for (const b of anillosB) {
        for (let j = 0; j < b.length; j++) {
          if (segmentosIntersecan(a1, a2, b[j], b[(j + 1) % b.length])) return true;
        }
      }
    }
  }
  return false;
}

/**
 * ¿Se solapa el MATERIAL de dos piezas (con huecos)? Verdadero si sus líneas se
 * cruzan o si una está dentro del SÓLIDO de la otra. Una pieza dentro del HUECO
 * de otra NO solapa.
 */
export function piezasSolapan(anillosA: Anillo[], anillosB: Anillo[]): boolean {
  if (aristasCruzan(anillosA, anillosB)) return true;
  // Sin cruces: una pieza está enteramente en una región de la otra.
  const pa = anillosA[0]?.[0];
  const pb = anillosB[0]?.[0];
  if (pa && enSolido(pa, anillosB)) return true;
  if (pb && enSolido(pb, anillosA)) return true;
  return false;
}

/** Distancia mínima ARISTA-ARISTA entre dos conjuntos de anillos (ignora la
 *  contención: una pieza en un hueco mide su distancia a la línea del hueco). */
export function distanciaAristas(anillosA: Anillo[], anillosB: Anillo[]): number {
  let min = Infinity;
  for (const a of anillosA) {
    for (let i = 0; i < a.length; i++) {
      const a1 = a[i];
      const a2 = a[(i + 1) % a.length];
      for (const b of anillosB) {
        for (let j = 0; j < b.length; j++) {
          const b1 = b[j];
          const b2 = b[(j + 1) % b.length];
          const d = Math.min(
            distanciaPuntoSegmento(a1, b1, b2),
            distanciaPuntoSegmento(a2, b1, b2),
            distanciaPuntoSegmento(b1, a1, a2),
            distanciaPuntoSegmento(b2, a1, a2),
          );
          if (d < min) min = d;
          if (min <= EPS) return 0;
        }
      }
    }
  }
  return min;
}

/**
 * Distancia mínima entre los bordes de dos polígonos. Si se solapan devuelve 0.
 * Se usa para exigir la separación mínima entre piezas.
 */
export function distanciaPoligonos(a: Anillo, b: Anillo): number {
  if (poligonosSolapan(a, b)) return 0;
  let min = Infinity;
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j];
      const b2 = b[(j + 1) % b.length];
      const d = Math.min(
        distanciaPuntoSegmento(a1, b1, b2),
        distanciaPuntoSegmento(a2, b1, b2),
        distanciaPuntoSegmento(b1, a1, a2),
        distanciaPuntoSegmento(b2, a1, a2),
      );
      if (d < min) min = d;
      if (min <= EPS) return 0;
    }
  }
  return min;
}

/**
 * ¿Están dos polígonos más cerca que `sep` (o solapados)? Igual que
 * `distanciaPoligonos(a,b) < sep` pero con salida temprana: en cuanto encuentra
 * una violación devuelve true, sin medir todas las parejas de aristas. Es el
 * predicado caliente del anidado.
 */
export function demasiadoCerca(a: Anillo, b: Anillo, sep: number): boolean {
  if (poligonosSolapan(a, b)) return true;
  if (sep <= 0) return false;
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j];
      const b2 = b[(j + 1) % b.length];
      const d = Math.min(
        distanciaPuntoSegmento(a1, b1, b2),
        distanciaPuntoSegmento(a2, b1, b2),
        distanciaPuntoSegmento(b1, a1, a2),
        distanciaPuntoSegmento(b2, a1, a2),
      );
      if (d < sep) return true;
    }
  }
  return false;
}

/**
 * Simplifica una polilínea (Ramer–Douglas–Peucker) para acelerar colisiones sin
 * perder fidelidad relevante. La tolerancia se expresa en las mismas unidades
 * que los puntos.
 */
export function simplificar(puntos: Anillo, tolerancia: number): Anillo {
  if (puntos.length <= 3 || tolerancia <= 0) return puntos;
  const mantener = new Array(puntos.length).fill(false);
  mantener[0] = true;
  mantener[puntos.length - 1] = true;

  const pila: [number, number][] = [[0, puntos.length - 1]];
  while (pila.length) {
    const [ini, fin] = pila.pop()!;
    let maxDist = 0;
    let idx = -1;
    for (let i = ini + 1; i < fin; i++) {
      const d = distanciaPuntoSegmento(puntos[i], puntos[ini], puntos[fin]);
      if (d > maxDist) {
        maxDist = d;
        idx = i;
      }
    }
    if (maxDist > tolerancia && idx !== -1) {
      mantener[idx] = true;
      pila.push([ini, idx], [idx, fin]);
    }
  }
  return puntos.filter((_, i) => mantener[i]);
}
