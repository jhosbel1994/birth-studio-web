import { nestearPiezas, type PiezaMm } from "../pricing/nesting";
import { areaAbs, cajaDeAnillo, cajaUnion, enSolido, puntoEnPoligono, rotar, trasladar } from "./geometria";
import { aplanarSubtrazo, figuraDeTrazos, figurasInterfieren, RESGUARDO_MM, TOL_CURVA_MM } from "./precision";
import { utilesDeMesa } from "./reserva";
import { desplazarComando, transformarComando } from "./transformar";
import type { Anillo, Caja, Colocacion, OpcionesNesting, PiezaCorte, Punto, ResultadoNesting } from "./tipos";

type Variante = {
  rot: number;
  espejo: boolean;
  figura: ReturnType<typeof figuraDeTrazos>;
  trazos: SubtrazoMm[];
  dx: number;
  dy: number;
  ancho: number;
  alto: number;
};
type SubtrazoMm = { poligono: Anillo; cerrado: boolean; tipo: "corte" | "grabado" };
type Item = {
  pieza: PiezaCorte;
  area: number;
  variantes: Variante[];
  orientar: (rot: number, espejo: boolean) => Variante;
};
type Posicion = { x: number; y: number; v: Variante };
type Puesta = Posicion & { item: Item; dentroDe?: string };
type Hueco = { pieza: Puesta; anillo: Anillo; caja: Caja; area: number };
type Limites = {
  ancho: number;
  alto: number;
  sep: number;
  franja?: "derecha" | "abajo";
  compacto?: number;
};

function preparar(pieza: PiezaCorte, escala: number, opciones: OpcionesNesting): Item {
  const trazos = pieza.subtrazos.map((s) => ({
    poligono: aplanarSubtrazo(s.comandos.map((c) => transformarComando(c, escala, 0))),
    cerrado: s.cerrado,
    tipo: s.tipo,
  }));
  const reserva = pieza.subtrazos.some((s) => s.comandos.some((c) => c.t === "C" || c.t === "Q"))
    ? TOL_CURVA_MM + 0.001 : 0;
  const cortes = trazos.filter((s) => s.cerrado && s.tipo === "corte");
  const area = cortes.reduce((total, { poligono }, i) => {
    const profundidad = cortes.filter((otro, j) => i !== j && puntoEnPoligono(poligono[0], otro.poligono)).length;
    return total + (profundidad % 2 ? -1 : 1) * areaAbs(poligono);
  }, 0);

  const orientar = (rot: number, espejo: boolean): Variante => {
    const orientados = trazos.map((t) => ({
      ...t,
      poligono: rotar(espejo ? t.poligono.map((p) => ({ x: -p.x, y: p.y })) : t.poligono, rot),
    }));
    const caja = cajaUnion(orientados.map((t) => cajaDeAnillo(t.poligono)));
    const dx = -caja.x + reserva;
    const dy = -caja.y + reserva;
    const normalizados = orientados.map((t) => ({ ...t, poligono: trasladar(t.poligono, dx, dy) }));
    return {
      rot, espejo, trazos: normalizados, figura: figuraDeTrazos(normalizados), dx, dy,
      ancho: caja.ancho + 2 * reserva, alto: caja.alto + 2 * reserva,
    };
  };
  const angulos = opciones.rotaciones.length ? opciones.rotaciones : [0];
  const variantes = angulos.map((rot) => orientar(rot, false));
  if (opciones.espejar) variantes.push(...angulos.map((rot) => orientar(rot, true)));
  return { pieza, area: Math.max(0, area), variantes, orientar };
}

function cabe(v: Variante, x: number, y: number, puestas: Puesta[], lim: Limites): boolean {
  return x >= 0 && y >= 0 && x + v.ancho <= lim.ancho + 1e-7 && y + v.alto <= lim.alto + 1e-7 &&
    puestas.every((p) => !figurasInterfieren(v.figura, p.v.figura, p.x - x, p.y - y, lim.sep));
}

function extension(puestas: Puesta[]) {
  let ancho = 0, alto = 0;
  for (const p of puestas) {
    ancho = Math.max(ancho, p.x + p.v.ancho);
    alto = Math.max(alto, p.y + p.v.alto);
  }
  return { ancho, alto };
}

function puntaje(v: Variante, x: number, y: number, usado: ReturnType<typeof extension>, lim: Limites): number {
  const ancho = Math.max(usado.ancho, x + v.ancho);
  const alto = Math.max(usado.alto, y + v.alto);
  if (lim.compacto) {
    const lado = Math.max(ancho / Math.sqrt(lim.compacto), alto * Math.sqrt(lim.compacto));
    return ancho * alto + 0.4 * lado * lado + 0.03 * (x + y) + (v.espejo ? 0.001 : 0);
  }
  // Primero deja una franja continua grande; dentro de ella agrupa cerca del origen.
  const franja = lim.franja === "derecha" ? ancho * lim.alto
    : lim.franja === "abajo" ? alto * lim.ancho
    : Math.min(ancho * lim.alto, alto * lim.ancho);
  return franja + 0.45 * ancho * alto + 0.03 * (x + y) + (v.espejo ? 0.001 : 0);
}

type Ancla = { x: number; y: number; ax?: number; ay?: number };
function anclasDeMesa(puestas: Puesta[], usado: ReturnType<typeof extension>, lim: Limites): Ancla[] {
  const d = lim.sep;
  const anclas: Ancla[] = [{ x: 0, y: 0 }, { x: usado.ancho + d, y: 0 }, { x: 0, y: usado.alto + d }];
  for (const p of puestas) {
    const der = p.x + p.v.ancho, abajo = p.y + p.v.alto;
    anclas.push(
      { x: der + d, y: p.y }, { x: der + d, y: abajo, ay: 1 }, { x: der + d, y: 0 },
      { x: p.x, y: abajo + d }, { x: der, y: abajo + d, ax: 1 }, { x: 0, y: abajo + d },
      { x: p.x - d, y: abajo, ax: 1, ay: 1 }, { x: der, y: p.y - d, ax: 1, ay: 1 },
    );
    for (const ring of p.v.figura.rellenos) {
      const box = cajaDeAnillo(ring);
      const centro = { x: box.x + box.ancho / 2, y: box.y + box.alto / 2 };
      if (p.v.figura.rellenos.some((otro) => otro !== ring && puntoEnPoligono(ring[0], otro))) {
        anclas.push(
          { x: p.x + centro.x, y: p.y + centro.y, ax: 0.5, ay: 0.5 },
          { x: p.x + box.x + d, y: p.y + box.y + d },
        );
      }
      // Busca el espacio libre de una concavidad vertical u horizontal.
      for (const fx of [0.25, 0.5, 0.75]) {
        for (const fy of [0.25, 0.5, 0.75]) {
          const q = { x: box.x + fx * box.ancho, y: box.y + fy * box.alto };
          if (!enSolido(q, p.v.figura.rellenos)) anclas.push({ x: p.x + q.x, y: p.y + q.y, ax: 0.5, ay: 0.5 });
        }
      }
    }
  }
  if (lim.compacto && puestas.length > 3) {
    // Explora también espacios interiores entre varias piezas, donde no hay
    // necesariamente una esquina de otra caja que sirva de ancla.
    const pasos = 7;
    for (let i = 1; i < pasos; i++) {
      for (let j = 1; j < pasos; j++) {
        anclas.push({ x: usado.ancho * i / pasos, y: usado.alto * j / pasos, ax: 0.5, ay: 0.5 });
      }
    }
  }
  return anclas;
}

function buscarPosicion(item: Item, puestas: Puesta[], lim: Limites, giroLibre: boolean): Posicion | undefined {
  const usado = extension(puestas);
  const unicas = new Map<string, Ancla>();
  for (const p of anclasDeMesa(puestas, usado, lim)) {
    unicas.set(`${p.x.toFixed(3)}:${p.y.toFixed(3)}:${p.ax ?? 0}:${p.ay ?? 0}`, p);
  }
  const anclas = [...unicas.values()];
  const exteriores = anclas.slice(0, 3);
  let mejor: Posicion | undefined;
  let menor = Infinity;
  const probar = (v: Variante, puntos: Ancla[], limite = Infinity) => {
    if (v.ancho > lim.ancho + 1e-7 || v.alto > lim.alto + 1e-7) return;
    const candidatas: { x: number; y: number; score: number }[] = [];
    const vistas = new Set<string>();
    for (const { x: px, y: py, ax = 0, ay = 0 } of puntos) {
      const x = Math.max(0, Math.min(lim.ancho - v.ancho, px - ax * v.ancho));
      const y = Math.max(0, Math.min(lim.alto - v.alto, py - ay * v.alto));
      const score = puntaje(v, x, y, usado, lim);
      if (score >= menor - 1e-7) continue;
      const clave = `${x.toFixed(3)}:${y.toFixed(3)}`;
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      candidatas.push({ x, y, score });
    }
    candidatas.sort((a, b) => a.score - b.score);
    let revisadas = 0;
    for (const { x, y, score } of candidatas) {
      if (revisadas++ >= limite) break;
      if (!cabe(v, x, y, puestas, lim)) continue;
      menor = score;
      mejor = { x, y, v };
      break;
    }
  };

  // Mantén siempre una opción junto al material ya ocupado. En las áreas
  // densas dedica más intentos a las orientaciones que prometen mejor encaje.
  for (const v of item.variantes) probar(v, exteriores);
  const limite = puestas.length > 10 ? 22 : Infinity;
  for (const v of item.variantes) probar(v, anclas, limite);
  if (!mejor && limite !== Infinity) {
    for (const v of item.variantes) {
      probar(v, anclas);
      if (mejor) break;
    }
  }
  const inicial = mejor as Posicion | undefined;
  if (giroLibre && inicial && puestas.length) {
    const puntos = [
      { x: inicial.x, y: inicial.y },
      { x: inicial.x + inicial.v.ancho / 2, y: inicial.y + inicial.v.alto / 2, ax: 0.5, ay: 0.5 },
      { x: inicial.x + inicial.v.ancho, y: inicial.y + inicial.v.alto, ax: 1, ay: 1 },
    ];
    for (const delta of [-7, -4, -2, -1, 1, 2, 4, 7]) {
      probar(item.orientar((inicial.v.rot + delta + 360) % 360, inicial.v.espejo), puntos);
    }
  }
  if (giroLibre && !mejor && !puestas.length) {
    // Si las variantes gruesas no caben en una plancha vacía, barre el resto del giro.
    for (let rot = 0; rot < 360; rot++) {
      probar(item.orientar(rot, false), anclas);
    }
  }
  return mejor;
}

function acercar(p: Puesta, otras: Puesta[], lim: Limites): void {
  // Ajusta ambos ejes usando el contorno, con precisión independiente del tamaño de mesa.
  for (const eje of ["y", "x"] as const) {
    const libre = (valor: number) => eje === "x"
      ? cabe(p.v, valor, p.y, otras, lim)
      : cabe(p.v, p.x, valor, otras, lim);
    if (libre(0)) {
      p[eje] = 0;
      continue;
    }
    let limite = p[eje];
    for (let paso = Math.min(16, limite / 2); paso > 0.008; paso /= 2) {
      // Los saltos pequeños también avanzan por entrantes que bloquean un salto grande.
      let intentos = 0;
      while (limite >= paso && intentos++ < 3 && libre(limite - paso)) limite -= paso;
    }
    p[eje] = limite;
  }
}

function colocacion(p: Puesta, escala: number, margen: number): Colocacion {
  const { v, item } = p;
  const x = p.x + margen, y = p.y + margen;
  const dx = x + v.dx, dy = y + v.dy;
  return {
    piezaId: item.pieza.id, etiqueta: item.pieza.etiqueta, dx, dy, rot: v.rot, espejo: v.espejo,
    dentroDe: p.dentroDe,
    caja: { ...v.figura.caja, x: x + v.figura.caja.x, y: y + v.figura.caja.y },
    subtrazosMm: item.pieza.subtrazos.map((s, i) => ({
      ...s,
      comandos: s.comandos.map((c) => desplazarComando(transformarComando(c, escala, v.rot, v.espejo), dx, dy)),
      poligono: trasladar(v.trazos[i].poligono, x, y),
    })),
  };
}

function distribuir(items: Item[], lim: Limites, giroLibre: boolean, maxMesas = Infinity, exigirTodas = false) {
  const mesas: Puesta[][] = [];
  const noCaben: ResultadoNesting["noCaben"] = [];
  for (const item of items) {
    let puesta = false;
    for (const mesa of mesas) {
      const pos = buscarPosicion(item, mesa, lim, giroLibre);
      if (!pos) continue;
      const p = { ...pos, item };
      acercar(p, mesa, lim);
      mesa.push(p);
      puesta = true;
      break;
    }
    if (puesta) continue;
    const pos = buscarPosicion(item, [], lim, giroLibre);
    if (pos) {
      if (mesas.length >= maxMesas) return null;
      mesas.push([{ ...pos, item }]);
    } else {
      if (exigirTodas) return null;
      const { ancho, alto } = item.variantes[0];
      noCaben.push({ piezaId: item.pieza.id, etiqueta: item.pieza.etiqueta, ancho, alto });
    }
  }

  for (const mesa of mesas) acercarConjunto(mesa, lim);
  return { mesas, noCaben };
}

function sobrante(mesas: Puesta[][], lim: Limites): number {
  return mesas.reduce((total, mesa) => {
    const usado = extension(mesa);
    return total + Math.max((lim.ancho - usado.ancho) * lim.alto, (lim.alto - usado.alto) * lim.ancho);
  }, 0);
}

function acercarConjunto(mesa: Puesta[], lim: Limites, fijas?: Set<Puesta>) {
  for (const p of mesa) {
    if (!fijas?.has(p)) acercar(p, mesa.filter((otra) => otra !== p), lim);
  }
}

function huecosDeMesa(mesa: Puesta[]): Hueco[] {
  return mesa.flatMap((pieza) => pieza.v.figura.rellenos.flatMap((anillo, i, anillos) => {
    const profundidad = anillos.filter((otro, j) => j !== i && puntoEnPoligono(anillo[0], otro)).length;
    if (profundidad % 2 === 0) return [];
    return [{ pieza, anillo, caja: cajaDeAnillo(anillo), area: areaAbs(anillo) }];
  })).sort((a, b) => a.area - b.area);
}

function cabeEnCajaDelHueco(v: Variante, h: Hueco, sep: number): boolean {
  return v.ancho + 2 * sep <= h.caja.ancho && v.alto + 2 * sep <= h.caja.alto;
}

function dentroDelHueco(p: Posicion, h: Hueco): boolean {
  const { x, y } = h.pieza;
  const dx = p.x - x, dy = p.y - y;
  return dx >= h.caja.x - 1e-7 && dy >= h.caja.y - 1e-7 &&
    dx + p.v.ancho <= h.caja.x + h.caja.ancho + 1e-7 &&
    dy + p.v.alto <= h.caja.y + h.caja.alto + 1e-7 &&
    p.v.figura.puntos.every((q) => puntoEnPoligono({ x: q.x + dx, y: q.y + dy }, h.anillo));
}

function buscarEnHueco(p: Puesta, h: Hueco, otras: Puesta[], lim: Limites, giroLibre: boolean, fin: number): Posicion | undefined {
  const margen = lim.sep;
  const x0 = h.pieza.x + h.caja.x + margen;
  const y0 = h.pieza.y + h.caja.y + margen;
  const probar = (v: Variante): Posicion | undefined => {
    if (!cabeEnCajaDelHueco(v, h, margen)) return;
    const dx = h.caja.ancho - 2 * margen - v.ancho;
    const dy = h.caja.alto - 2 * margen - v.alto;
    for (const fx of [0.5, 0, 1, 0.25, 0.75, 0.125, 0.875]) {
      for (const fy of [0.5, 0, 1, 0.25, 0.75, 0.125, 0.875]) {
        const pos = { v, x: x0 + fx * dx, y: y0 + fy * dy };
        if (dentroDelHueco(pos, h) && cabe(v, pos.x, pos.y, otras, lim)) return pos;
      }
    }
  };
  for (const v of new Set([p.v, ...p.item.variantes])) {
    if (Date.now() >= fin) return;
    const pos = probar(v);
    if (pos) return pos;
  }
  if (giroLibre) {
    const girosProbados = new Set(p.item.variantes.map((v) => v.rot));
    const espejos = p.item.variantes.some((v) => v.espejo) ? [false, true] : [false];
    for (const espejo of espejos) {
      for (let rot = 0; rot < 360; rot += 5) {
        if (Date.now() >= fin) return;
        if (girosProbados.has(rot)) continue;
        const pos = probar(p.item.orientar(rot, espejo));
        if (pos) return pos;
      }
    }
  }
}

function aprovecharHuecos(mesa: Puesta[], lim: Limites, giroLibre: boolean) {
  const huecos = huecosDeMesa(mesa);
  if (!huecos.length) return;
  const fijas = new Set<Puesta>();
  for (const p of mesa) {
    const hueco = huecos.find((h) => h.pieza !== p && dentroDelHueco(p, h));
    if (!hueco) continue;
    p.dentroDe = hueco.pieza.item.pieza.id;
    fijas.add(p);
    fijas.add(hueco.pieza);
  }

  const fin = Date.now() + 1600;
  let movidas = 0;
  for (const h of huecos) {
    if (Date.now() >= fin) break;
    if (h.pieza.dentroDe) continue; // El hueco ya no está en su posición inicial si movimos su pieza.
    const candidatas = mesa.filter((p) => p !== h.pieza && !fijas.has(p) && p.item.area < h.area &&
      p.item.variantes.some((v) => cabeEnCajaDelHueco(v, h, lim.sep)));
    const total = extension(mesa);
    const borde = (p: Puesta) => Number(p.x + p.v.ancho >= total.ancho - lim.sep) +
      Number(p.y + p.v.alto >= total.alto - lim.sep);
    candidatas.sort((a, b) => borde(b) - borde(a) || b.item.area - a.item.area);

    for (const p of candidatas) {
      if (Date.now() >= fin) break;
      const pos = buscarEnHueco(p, h, mesa.filter((otra) => otra !== p), lim, giroLibre, fin);
      if (!pos) continue;
      Object.assign(p, pos, { dentroDe: h.pieza.item.pieza.id });
      fijas.add(p);
      fijas.add(h.pieza);
      movidas++;
    }
  }
  if (movidas) acercarConjunto(mesa, lim, fijas);
}

type Distribucion = NonNullable<ReturnType<typeof distribuir>>;

function probarAcomodoDelArchivo(items: Item[], lim: Limites): Distribucion[] {
  const variantes = items[0].variantes.filter((v) => !v.espejo && v.rot % 90 === 0);
  const resultados: Distribucion[] = [];
  for (const { rot } of variantes) {
    const puestas: Puesta[] = [];
    let xMin = Infinity, yMin = Infinity;
    for (const item of items) {
      const v = item.variantes.find((v) => !v.espejo && v.rot === rot)!;
      const x = -v.dx, y = -v.dy;
      xMin = Math.min(xMin, x);
      yMin = Math.min(yMin, y);
      puestas.push({ item, v, x, y });
    }
    for (const p of puestas) {
      p.x -= xMin;
      p.y -= yMin;
    }
    if (!puestas.every((p, i) => cabe(p.v, p.x, p.y, puestas.slice(0, i), lim))) continue;
    acercarConjunto(puestas, lim);
    resultados.push({ mesas: [puestas], noCaben: [] });
  }
  return resultados;
}

function probarAcomodoPorCajas(items: Item[], lim: Limites): Distribucion[] {
  const base = items.map((item) => ({
    item,
    normal: item.variantes.find((v) => !v.espejo && v.rot === 0),
    girada: item.variantes.find((v) => !v.espejo && v.rot === 90),
  }));
  if (base.some((p) => !p.normal || !p.girada)) return [];
  const mapa = new Map(base.map((p) => [p.item.pieza.id, p]));
  const cajas: PiezaMm[] = base.map(({ item, normal }) => {
    const { ancho: w, alto: h } = normal!;
    return { id: item.pieza.id, x: 0, y: 0, w, h, wMm: w, hMm: h, perimetro: 0, perimetroMm: 0 };
  });
  const area = cajas.reduce((a, b) => a + b.w * b.h, 0);
  const resultados: Distribucion[] = [];
  const objetivo = Math.sqrt(area * (lim.compacto ?? 1));
  const anchos = [...new Set([objetivo, 1.18 * objetivo, 0.88 * objetivo, lim.ancho, 0.82 * lim.ancho, 0.66 * lim.ancho, 0.5 * lim.ancho]
    .map((w) => Math.min(Math.floor(w), lim.ancho)))];
  for (const ancho of anchos) {
    if (ancho <= 0) continue;
    let bajo = area / ancho;
    let alto = lim.alto;
    if (bajo > alto) continue;
    let posiciones: ReturnType<typeof nestearPiezas>["mesas"][number]["items"] | undefined;
    for (let intento = 0; intento < 7; intento++) {
      const h = intento === 0 ? alto : (bajo + alto) / 2;
      const r = nestearPiezas(cajas, ancho, h, lim.sep);
      if (r.mesas.length === 1 && !r.piezasGigantes.length) {
        alto = h;
        posiciones = r.mesas[0].items;
      } else {
        bajo = h;
        if (intento === 0) break;
      }
    }
    if (!posiciones) continue;
    const puestas = posiciones.map(({ id, x, y, rot }) => {
      const { item, normal, girada } = mapa.get(id)!;
      return { item, x, y, v: (rot ? girada : normal)! };
    });
    if (!puestas.every((p, i) => cabe(p.v, p.x, p.y, puestas.slice(0, i), lim))) continue;
    acercarConjunto(puestas, lim);
    resultados.push({ mesas: [puestas], noCaben: [] });
  }
  return resultados;
}

function reubicarBorde(mesa: Puesta[], lim: Limites, giroLibre: boolean): Distribucion | undefined {
  const quedan: Puesta[] = [];
  const mover: Puesta[] = [];
  for (const p of mesa) {
    const dentro = p.x + p.v.ancho <= lim.ancho && p.y + p.v.alto <= lim.alto;
    (dentro ? quedan : mover).push({ ...p });
  }
  if (!mover.length) return;
  for (const { item } of mover.sort((a, b) => b.item.area - a.item.area)) {
    const nueva = buscarPosicion(item, quedan, lim, giroLibre);
    if (!nueva) return;
    quedan.push({ ...nueva, item });
  }
  acercarConjunto(quedan, lim);
  return { mesas: [quedan], noCaben: [] };
}

function costoDelBloque({ mesas }: Distribucion): number {
  return mesas.reduce((total, mesa) => {
    const { ancho, alto } = extension(mesa);
    // Un bloque repartido a lo largo de un solo eje también deja las piezas
    // lejos entre sí, incluso cuando su área envolvente parece favorable.
    return total + ancho * alto + 0.18 * Math.max(ancho, alto) ** 2;
  }, 0);
}

function mejoraRecuadro(otra: Distribucion, mejor: Distribucion, lim: Limites): boolean {
  if (otra.noCaben.length !== mejor.noCaben.length) return otra.noCaben.length < mejor.noCaben.length;
  if (otra.mesas.length !== mejor.mesas.length) return otra.mesas.length < mejor.mesas.length;
  // La caja ocupada pesa más que conservar una franja larga a costa de dispersar las letras.
  const costo = (r: Distribucion) => costoDelBloque(r) - 0.1 * sobrante(r.mesas, lim);
  return costo(otra) < costo(mejor) - 1e-6;
}

function compactarRecuadro(items: Item[], lim: Limites, giroLibre: boolean, base: Distribucion, presupuestoMs?: number) {
  let mejor = base;
  if (items.length < 2) return mejor;
  const fin = Date.now() + (presupuestoMs ?? 7500);
  const caja = (it: Item) => it.variantes[0].ancho * it.variantes[0].alto;
  const orden = [...items].sort((a, b) => caja(b) - caja(a) || b.area - a.area);
  for (const r of [...probarAcomodoDelArchivo(items, lim), ...probarAcomodoPorCajas(items, lim)]) {
    if (mejoraRecuadro(r, mejor, lim)) mejor = r;
  }
  const probar = (piezas: Item[], zona: Limites, exigirTodas = false) => {
    if (Date.now() >= fin) return false;
    const r = distribuir(piezas, zona, giroLibre, mejor.mesas.length || Infinity, exigirTodas);
    if (r && mejoraRecuadro(r, mejor, lim)) {
      mejor = r;
      return true;
    }
    return false;
  };

  if (mejor.mesas.length === 1 && !mejor.noCaben.length) {
    // Intenta volver a meter las piezas extremas en huecos interiores.
    for (const factor of [0.87, 0.94]) {
      for (const eje of ["alto", "ancho"] as const) {
        if (Date.now() >= fin) break;
        const medida = extension(mejor.mesas[0])[eje];
        const zona = { ...lim, [eje]: medida * factor };
        const r = reubicarBorde(mejor.mesas[0], zona, giroLibre);
        if (r && mejoraRecuadro(r, mejor, lim)) mejor = r;
      }
    }
  } else {
    // Conserva la posibilidad de usar el acomodo anterior cuando la geometría
    // casi llena el material y el bloque equilibrado requiere otra mesa.
    probar(items, { ...lim, compacto: undefined });
  }
  // Un barrido por filas o columnas puede llenar mejor el ancho disponible
  // que un bloque equilibrado, sobre todo en rectángulos altos y estrechos.
  const preferida = lim.ancho <= lim.alto ? "abajo" : "derecha";
  const alternativa = preferida === "abajo" ? "derecha" : "abajo";
  probar(items, { ...lim, compacto: undefined, franja: preferida });
  probar(items, { ...lim, compacto: undefined, franja: alternativa });
  probar(orden, lim);
  if (mejor.mesas.length !== 1 || mejor.noCaben.length) return mejor;

  // Intenta encerrar el mismo conjunto en una caja más pequeña. Se abandona
  // cada intento tan pronto como adelantar una pieza requeriría otra mesa.
  const areaMaterial = items.reduce((sum, item) => sum + item.area, 0);
  for (const eje of ["alto", "ancho", "alto"] as const) {
    const usado = extension(mejor.mesas[0]);
    const otro = eje === "alto" ? "ancho" : "alto";
    const zona = {
      ...lim,
      [eje]: Math.min(lim[eje], usado[eje] * 0.88),
      [otro]: Math.min(lim[otro], usado[otro] * 1.08),
    };
    if (zona.ancho * zona.alto < areaMaterial) continue;
    probar(eje === "alto" ? items : orden, zona, true);
  }
  return mejor;
}

export function anidarPorContornos(piezas: PiezaCorte[], escala: number, opciones: OpcionesNesting): ResultadoNesting {
  const margen = Math.max(0, opciones.margen);
  const sep = Math.max(0, opciones.separacion);
  const util = utilesDeMesa({ ...opciones, margen, separacion: sep + RESGUARDO_MM });
  const { reservaPlancha } = opciones;
  const franja = typeof reservaPlancha === "string" ? reservaPlancha : undefined;
  const recuadro = opciones.compacto || typeof reservaPlancha === "object";
  const compacto = recuadro && util.ancho > 0 && util.alto > 0
    ? Math.max(0.7, Math.min(1.35, util.ancho / util.alto)) : undefined;
  const lim = { ...util, sep: sep + RESGUARDO_MM, franja, compacto };
  const items = piezas.filter((p) => p.subtrazos.length > 0)
    .map((p) => preparar(p, escala, opciones))
    .sort((a, b) => b.area - a.area || b.variantes[0].ancho * b.variantes[0].alto - a.variantes[0].ancho * a.variantes[0].alto);

  const giroLibre = !!opciones.giroLibre;
  const base = distribuir(items, lim, giroLibre);
  if (!base) throw new Error("No se pudo distribuir las piezas.");
  let mejor = base;
  if (recuadro) {
    mejor = compactarRecuadro(items, lim, giroLibre, base, opciones.presupuestoMs);
  } else if (opciones.reservaPlancha && base.mesas.length > 1 && (opciones.presupuestoMs ?? Infinity) > 100) {
    const extensionPieza = (item: Item) => {
      const variantes = item.variantes.filter((v) => v.ancho <= lim.ancho && v.alto <= lim.alto);
      const dimension = franja === "derecha" ? "ancho" : "alto";
      return variantes.length ? Math.min(...variantes.map((v) => v[dimension])) : 0;
    };
    const orden = [...items].sort((a, b) => extensionPieza(b) - extensionPieza(a) || b.area - a.area);
    const otra = distribuir(orden, { ...lim, franja: undefined }, giroLibre, base.mesas.length);
    if (otra && otra.noCaben.length === base.noCaben.length && otra.mesas.length < base.mesas.length) mejor = otra;
  } else if (!opciones.reservaPlancha && items.length > 1 && base.mesas.length && (opciones.presupuestoMs ?? Infinity) > 100) {
    const franja = lim.ancho >= lim.alto ? "derecha" : "abajo";
    for (const factor of [0.64, 0.82]) {
      const zona: Limites = franja === "derecha"
        ? { ...lim, ancho: lim.ancho * factor, franja }
        : { ...lim, alto: lim.alto * factor, franja };
      const otra = distribuir(items, zona, giroLibre, base.mesas.length);
      if (!otra || otra.noCaben.length !== mejor.noCaben.length) continue;
      if (otra.mesas.length < mejor.mesas.length ||
          (otra.mesas.length === mejor.mesas.length && sobrante(otra.mesas, lim) > sobrante(mejor.mesas, lim))) {
        mejor = otra;
        break;
      }
    }
  }
  const { mesas, noCaben } = mejor;
  for (const mesa of mesas) aprovecharHuecos(mesa, lim, giroLibre);
  return {
    mesas: mesas.map((m, indice) => ({
      indice, mesa: opciones.mesa,
      colocaciones: m.map((p) => colocacion(p, escala, margen)),
      aprovechamiento: Math.min(1, m.reduce((total, p) => total + p.item.area, 0) / ((opciones.mesa.ancho - 2 * margen) * (opciones.mesa.alto - 2 * margen))),
    })),
    noCaben,
    opciones,
  };
}
