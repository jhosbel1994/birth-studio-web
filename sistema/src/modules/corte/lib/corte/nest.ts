// Selecciona el anidado por contorno para separaciones submilimétricas,
// giro fino o espejo. Los ajustes de ejes y separaciones mayores también
// pueden usar el raster como alternativa rápida.

import {
  cajaDeAnillo,
  cajaUnion,
  escalar,
  rotar,
  simplificar,
  trasladar,
} from "./geometria";
import { anidarPorContornos } from "./nestPreciso";
import { desplazarComando, transformarComando } from "./transformar";
import type {
  Anillo,
  Colocacion,
  MesaResuelta,
  OpcionesNesting,
  PiezaCorte,
  ResultadoNesting,
  Rotacion,
  Subtrazo,
} from "./tipos";

type PiezaPreparada = {
  id: string;
  etiqueta: string;
  areaMm: number;
  // Variante por cada rotación permitida, con la geometría normalizada al origen.
  variantes: Variante[];
};

type Variante = {
  rot: Rotacion;
  anillos: Anillo[]; // material de corte, en mm, bbox con esquina en (0,0)
  subtrazos: Subtrazo[]; // geometría original en mm, misma normalización
  ancho: number;
  alto: number;
};

// Tolerancia (mm) de simplificación del polígono de COLISIÓN. La geometría
// exportada usa los comandos originales (curvas intactas); esta simplificación
// solo afecta al cálculo de solapes/separación y acelera el anidado.
const TOL_COLISION_MM = 0.5;

function prepararPieza(pieza: PiezaCorte, mmPorUnidad: number, rotaciones: Rotacion[]): PiezaPreparada {
  const variantes: Variante[] = [];
  const rots: Rotacion[] = rotaciones.length ? rotaciones : [0];
  for (const rot of rots) {
    const subtrazosRot: Subtrazo[] = [];
    const anillosCorte: Anillo[] = []; // colisión: SOLO el contorno de corte
    for (const s of pieza.subtrazos) {
      const escaladoPoly = simplificar(escalar(s.poligono, mmPorUnidad), TOL_COLISION_MM);
      const poly = rot ? rotar(escaladoPoly, rot) : escaladoPoly;
      // Toda la geometría (corte + grabado) se escala y rota igual y viaja junta.
      subtrazosRot.push({
        comandos: s.comandos.map((c) => transformarComando(c, mmPorUnidad, rot)),
        poligono: poly,
        cerrado: s.cerrado,
        tipo: s.tipo,
      });
      if (s.tipo === "corte") anillosCorte.push(poly);
    }
    // Si la pieza no tiene corte (solo grabado), su footprint es todo el grabado.
    const footprint = anillosCorte.length ? anillosCorte : subtrazosRot.map((s) => s.poligono);
    const caja = cajaUnion(footprint.map(cajaDeAnillo));
    // Normaliza para que la caja arranque en (0,0).
    const dx = -caja.x;
    const dy = -caja.y;
    variantes.push({
      rot,
      anillos: footprint.map((a) => trasladar(a, dx, dy)),
      subtrazos: subtrazosRot.map((s) => ({
        comandos: s.comandos.map((c) => desplazarComando(c, dx, dy)),
        poligono: trasladar(s.poligono, dx, dy),
        cerrado: s.cerrado,
        tipo: s.tipo,
      })),
      ancho: caja.ancho,
      alto: caja.alto,
    });
  }
  const cortePolys = pieza.subtrazos.filter((s) => s.tipo === "corte").map((s) => escalar(s.poligono, mmPorUnidad));
  const areaMm = areaDeAnillos(cortePolys.length ? cortePolys : pieza.subtrazos.map((s) => escalar(s.poligono, mmPorUnidad)));
  return { id: pieza.id, etiqueta: pieza.etiqueta, areaMm, variantes };
}

function areaDeAnillos(anillos: Anillo[]): number {
  // Área neta = suma con signo de anillos (el hueco resta). Se usa solo para
  // ordenar por tamaño y estimar aprovechamiento.
  let total = 0;
  for (const a of anillos) {
    let s = 0;
    for (let i = 0, n = a.length; i < n; i++) {
      const p = a[i];
      const q = a[(i + 1) % n];
      s += p.x * q.y - q.x * p.y;
    }
    total += Math.abs(s / 2);
  }
  // Aproximación: el mayor anillo es el exterior; los internos son huecos.
  const areas = anillos.map((a) => {
    let s = 0;
    for (let i = 0, n = a.length; i < n; i++) {
      const p = a[i];
      const q = a[(i + 1) % n];
      s += p.x * q.y - q.x * p.y;
    }
    return Math.abs(s / 2);
  });
  if (!areas.length) return 0;
  const max = Math.max(...areas);
  const huecos = areas.reduce((acc, v) => acc + v, 0) - max;
  return Math.max(0, max - huecos);
}

// ── Empaquetado por rejilla (raster) ─────────────────────────────────────────
// Cada pieza se convierte en una MÁSCARA de celdas que marca solo el MATERIAL
// (relleno par/impar de sus anillos de corte): los HUECOS reales quedan libres,
// así una pieza pequeña puede caer dentro del hueco de una grande sin tocar sus
// líneas. La separación se garantiza dilatando la máscara de prueba. La rejilla
// solo decide la posición; la geometría exportada sigue siendo la original.

// Máscara de material: lista de celdas + su representación en bits por fila
// (`filas`, `words` palabras de 32 bits por fila) para colisión rapidísima.
// `borde` = celdas de material con algún vecino libre (para el conteo de
// contacto, que solo depende del borde de la pieza).
type Mascara = { cols: number; rows: number; words: number; celdas: number[]; borde: number[]; filas: Uint32Array };
type VarianteMask = { v: Variante; base: Mascara };

/**
 * Devuelve las celdas de MATERIAL de una pieza: relleno par/impar de los anillos
 * MÁS el trazo de sus aristas (para que las líneas finas, más delgadas que una
 * celda, también marquen sus celdas y la separación se respete sobre ellas).
 */
function rasterizar(anillos: Anillo[], ancho: number, alto: number, celda: number): Mascara {
  const cols = Math.max(1, Math.ceil(ancho / celda));
  const rows = Math.max(1, Math.ceil(alto / celda));
  const set = new Set<number>();
  const marcar = (c: number, r: number) => {
    if (c >= 0 && r >= 0 && c < cols && r < rows) set.add(r * cols + c);
  };

  // 1) Relleno par/impar por scanline.
  for (let r = 0; r < rows; r++) {
    const yc = (r + 0.5) * celda;
    const xs: number[] = [];
    for (const ring of anillos) {
      for (let i = 0; i < ring.length; i++) {
        const p1 = ring[i];
        const p2 = ring[(i + 1) % ring.length];
        if ((p1.y <= yc && p2.y > yc) || (p2.y <= yc && p1.y > yc)) {
          xs.push(p1.x + ((yc - p1.y) / (p2.y - p1.y)) * (p2.x - p1.x));
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.floor(xs[k] / celda));
      const c1 = Math.min(cols, Math.ceil(xs[k + 1] / celda));
      for (let c = c0; c < c1; c++) set.add(r * cols + c);
    }
  }

  // 2) Trazo de las aristas (cubre líneas finas y el borde exacto de corte).
  const paso = celda * 0.5;
  for (const ring of anillos) {
    for (let i = 0; i < ring.length; i++) {
      const p1 = ring[i];
      const p2 = ring[(i + 1) % ring.length];
      const largo = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const n = Math.max(1, Math.ceil(largo / paso));
      for (let s = 0; s <= n; s++) {
        const t = s / n;
        marcar(Math.floor((p1.x + t * (p2.x - p1.x)) / celda), Math.floor((p1.y + t * (p2.y - p1.y)) / celda));
      }
    }
  }

  const celdas = [...set];
  const words = (cols + 31) >> 5;
  const filas = new Uint32Array(rows * words);
  for (const idx of celdas) {
    const c = idx % cols;
    const r = (idx - c) / cols;
    filas[r * words + (c >> 5)] |= 1 << (c & 31);
  }
  // Borde: celdas de material con al menos un vecino 4-conexo libre.
  const borde: number[] = [];
  for (const idx of celdas) {
    const c = idx % cols;
    const r = (idx - c) / cols;
    if (
      c === 0 || c === cols - 1 || r === 0 || r === rows - 1 ||
      !set.has(idx - 1) || !set.has(idx + 1) || !set.has(idx - cols) || !set.has(idx + cols)
    ) {
      borde.push(idx);
    }
  }
  return { cols, rows, words, celdas, borde, filas };
}

type Item = { p: PiezaPreparada; variantes: VarianteMask[] };
type Rejilla = { celda: number; margen: number; usableW: number; usableH: number; rDil: number; gw: number; gh: number; words: number };

/**
 * Anida las piezas por su contorno. Es un OPTIMIZADOR: prueba muchas
 * ordenaciones distintas (heurísticas + aleatorias), coloca cada una con el
 * motor raster rápido y se queda con la que usa menos planchas y deja menos
 * blanco. Al final pule el mejor orden con best-fit (que mete piezas chicas en
 * los huecos). Todo dentro de un presupuesto de tiempo.
 */
export function anidar(
  piezas: PiezaCorte[],
  mmPorUnidad: number,
  opciones: OpcionesNesting,
): ResultadoNesting {
  if (opciones.compacto || opciones.reservaPlancha || opciones.separacion < 1 || opciones.giroLibre || opciones.espejar) {
    return anidarPorContornos(piezas, mmPorUnidad, opciones);
  }
  const sep = Math.max(0, opciones.separacion || 0);
  const margen = Math.max(0, opciones.margen || 0);
  const usableW = opciones.mesa.ancho - 2 * margen;
  const usableH = opciones.mesa.alto - 2 * margen;
  const areaUtil = usableW * usableH;

  const preparadas = piezas
    .filter((p) => p.subtrazos.length > 0)
    .map((p) => prepararPieza(p, mmPorUnidad, opciones.rotaciones))
    .sort((a, b) => b.areaMm - a.areaMm);

  if (usableW <= 0 || usableH <= 0 || preparadas.length === 0) {
    return { mesas: [], noCaben: [], opciones };
  }

  // Resolución de la rejilla. Más celdas = piezas menos "engordadas" = encaje
  // más apretado (y más lento; se compensa con menos intentos). Los bitsets
  // hacen la colisión rápida aun con rejilla fina.
  const objetivo = preparadas.length > 60 ? 220 : 300;
  const celda = Math.min(4, Math.max(1.5, Math.max(usableW, usableH) / objetivo));
  const gw = Math.ceil(usableW / celda);
  const gh = Math.ceil(usableH / celda);
  const words = (gw + 31) >> 5;
  const rDil = Math.ceil(sep / celda) + 1;
  const rej: Rejilla = { celda, margen, usableW, usableH, rDil, gw, gh, words };

  const conMask: Item[] = preparadas.map((p) => ({
    p,
    variantes: p.variantes.map((v): VarianteMask => ({ v, base: rasterizar(v.anillos, v.ancho, v.alto, celda) })),
  }));

  const noCaben: ResultadoNesting["noCaben"] = [];
  const colocables = conMask.filter((c) => {
    const cabe = c.variantes.some((vm) => vm.v.ancho <= usableW + 1e-6 && vm.v.alto <= usableH + 1e-6);
    if (!cabe) {
      const v = c.p.variantes[0];
      noCaben.push({ piezaId: c.p.id, etiqueta: c.p.etiqueta, ancho: v.ancho, alto: v.alto });
    }
    return cabe;
  });

  // Órdenes candidatas: heurísticas + barajados deterministas. Con pocas piezas
  // se usa best-fit en cada intento (rellena huecos); con muchas, first-fit
  // (rápido) para poder explorar más órdenes.
  const bestFitMode = colocables.length <= 24;
  const ordenes = generarOrdenes(colocables);
  const t0 = Date.now();
  const BUDGET_MS = opciones.presupuestoMs && opciones.presupuestoMs > 0
    ? opciones.presupuestoMs
    : bestFitMode ? 1400 : 1500;

  let mejorMesas: MesaRaster[] = [];
  let mejorScore = Infinity;
  for (let k = 0; k < ordenes.length; k++) {
    // Siempre corre el primer orden (área desc); el resto respeta el presupuesto.
    if (k >= 1 && Date.now() - t0 > BUDGET_MS) break;
    const mesas = nestConOrden(ordenes[k], rej, bestFitMode);
    const s = score(mesas, areaUtil);
    if (s < mejorScore) {
      mejorScore = s;
      mejorMesas = mesas;
    }
  }

  // Post-proceso para exprimir el material:
  //  1) Compactar: agrupa las piezas de cada plancha en la esquina → abre
  //     espacio contiguo.
  //  2) Consolidar: mete piezas de las planchas siguientes en los huecos abiertos
  //     de las anteriores; elimina planchas que queden vacías.
  //  3) Recompactar: reagrupa lo que quedó.
  const mapaItems = new Map(colocables.map((it) => [it.p.id, it]));
  mejorMesas = mejorMesas.map((m) => compactarMesa(m, mapaItems, rej));
  mejorMesas = consolidar(mejorMesas, mapaItems, rej);
  mejorMesas = mejorMesas.map((m) => compactarMesa(m, mapaItems, rej));

  const mesasResueltas: MesaResuelta[] = mejorMesas.map((m, i) => ({
    indice: i,
    mesa: opciones.mesa,
    colocaciones: m.colocaciones,
    aprovechamiento: areaUtil > 0 ? Math.min(1, m.areaPiezas / areaUtil) : 0,
  }));

  return { mesas: mesasResueltas, noCaben, opciones };
}

/**
 * Reacomoda las piezas de UNA plancha pegándolas a la esquina (bottom-left) para
 * dejar el resto libre y contiguo. Usa FIRST-FIT (bottom-left), que agrupa las
 * piezas en la esquina superior-izquierda una junto a otra (a diferencia del
 * best-fit, que busca esquinas y las separa). Si reacomodadas no cupieran todas,
 * conserva la plancha original.
 */
function compactarMesa(m: MesaRaster, mapa: Map<string, Item>, rej: Rejilla): MesaRaster {
  const items = m.colocaciones
    .map((c) => mapa.get(c.piezaId))
    .filter((x): x is Item => !!x)
    .sort((a, b) => b.p.areaMm - a.p.areaMm);
  if (items.length !== m.colocaciones.length) return m;

  const { celda, margen, usableW, usableH, rDil, gw, gh, words } = rej;
  const nueva = nuevaMesa(gw, gh, words, rDil);
  for (const item of items) {
    if (!colocarEnMesa(nueva, item, celda, margen, usableW, usableH, rDil, false)) return m;
  }
  return nueva.colocaciones.length === m.colocaciones.length ? nueva : m;
}

/**
 * Consolidación: intenta mover las piezas de las planchas POSTERIORES a los
 * huecos de las ANTERIORES (best-fit, que rellena huecos). Las planchas que
 * quedan vacías se eliminan. Repite hasta que no haya más movimientos.
 */
function consolidar(mesas: MesaRaster[], mapa: Map<string, Item>, rej: Rejilla): MesaRaster[] {
  const { celda, margen, usableW, usableH, rDil, gw, gh, words } = rej;
  // Barre de la última plancha hacia la primera; mueve al hueco contiguo de una
  // plancha anterior (first-fit, que cae en el espacio libre). Reintenta desde
  // el final tras eliminar una plancha vacía.
  for (let intentos = 0; intentos < mesas.length + 2; intentos++) {
    let eliminada = false;
    for (let j = mesas.length - 1; j >= 1; j--) {
      const items = mesas[j].colocaciones
        .map((c) => mapa.get(c.piezaId))
        .filter((x): x is Item => !!x)
        .sort((a, b) => b.p.areaMm - a.p.areaMm);
      const quedan: Item[] = [];
      let movioAlguna = false;
      for (const item of items) {
        let movida = false;
        for (let i = 0; i < j; i++) {
          if (colocarEnMesa(mesas[i], item, celda, margen, usableW, usableH, rDil, false)) {
            movida = true;
            movioAlguna = true;
            break;
          }
        }
        if (!movida) quedan.push(item);
      }
      if (!movioAlguna) continue;
      if (quedan.length === 0) {
        mesas.splice(j, 1);
        eliminada = true;
      } else {
        const nueva = nuevaMesa(gw, gh, words, rDil);
        for (const item of quedan) colocarEnMesa(nueva, item, celda, margen, usableW, usableH, rDil, false);
        mesas[j] = nueva;
      }
    }
    if (!eliminada) break;
  }
  return mesas;
}

/** Coloca las piezas en el orden dado y devuelve las mesas resultantes. */
function nestConOrden(orden: Item[], rej: Rejilla, bestFit: boolean): MesaRaster[] {
  const { celda, margen, usableW, usableH, rDil, gw, gh, words } = rej;
  const mesas: MesaRaster[] = [];
  for (const item of orden) {
    let puesta = false;
    for (const mesa of mesas) {
      if (colocarEnMesa(mesa, item, celda, margen, usableW, usableH, rDil, bestFit)) {
        puesta = true;
        break;
      }
    }
    if (!puesta) {
      const mesa = nuevaMesa(gw, gh, words, rDil);
      colocarEnMesa(mesa, item, celda, margen, usableW, usableH, rDil, bestFit);
      mesas.push(mesa);
    }
  }
  return mesas;
}

// Menos planchas es lo primero; a igualdad, se premia CONCENTRAR el material
// (planchas más llenas → menos blanco repartido).
function score(mesas: MesaRaster[], areaUtil: number): number {
  let concentracion = 0;
  for (const m of mesas) {
    const f = areaUtil > 0 ? m.areaPiezas / areaUtil : 0;
    concentracion += f * f;
  }
  return mesas.length * 1000 - concentracion;
}

function generarOrdenes(items: Item[]): Item[][] {
  const dim = (it: Item) => it.variantes[0].v;
  const heur: Item[][] = [
    [...items].sort((a, b) => b.p.areaMm - a.p.areaMm),
    [...items].sort((a, b) => Math.max(dim(b).ancho, dim(b).alto) - Math.max(dim(a).ancho, dim(a).alto)),
    [...items].sort((a, b) => dim(b).alto - dim(a).alto),
    [...items].sort((a, b) => dim(b).ancho - dim(a).ancho),
  ];
  // Barajados deterministas (LCG) con sesgo a grandes primero: se baraja una
  // copia del orden por área para diversificar sin perder del todo el criterio.
  let seed = 123456789 >>> 0;
  const rnd = () => ((seed = (1103515245 * seed + 12345) >>> 0) / 4294967296);
  const barajados: Item[][] = [];
  const nBaraj = items.length <= 40 ? 40 : 8;
  for (let b = 0; b < nBaraj; b++) {
    const arr = [...heur[0]];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    barajados.push(arr);
  }
  return [...heur, ...barajados];
}

// Ocupación en bits: `occ` = material colocado; `occDil` = ese material dilatado
// por la separación. Una pieza cabe si su material (base) no pisa `occDil`.
type MesaRaster = {
  occDil: Uint32Array;
  gw: number;
  gh: number;
  words: number;
  rDil: number;
  colocaciones: Colocacion[];
  areaPiezas: number;
};

function nuevaMesa(gw: number, gh: number, words: number, rDil: number): MesaRaster {
  return { occDil: new Uint32Array(gh * words), gw, gh, words, rDil, colocaciones: [], areaPiezas: 0 };
}

function bit(grid: Uint32Array, words: number, x: number, y: number): number {
  return (grid[y * words + (x >> 5)] >>> (x & 31)) & 1;
}

// Coloca la pieza. El límite es GEOMÉTRICO (dx + ancho ≤ usableW). Como la
// máscara marca solo el MATERIAL, una pieza pequeña puede caer dentro del hueco
// de otra. En best-fit se elige la posición de mayor CONTACTO (más "abrazada"
// por otras piezas y por los bordes) → rellena huecos y nooks, menos blanco.
function colocarEnMesa(
  mesa: MesaRaster,
  item: { p: PiezaPreparada; variantes: VarianteMask[] },
  celda: number,
  margen: number,
  usableW: number,
  usableH: number,
  rDil: number,
  bestFit: boolean,
): boolean {
  if (mesa.words === 0) return false;
  const { gw, gh } = mesa;
  const aptas = item.variantes
    .filter((vm) => vm.v.ancho <= usableW + 1e-6 && vm.v.alto <= usableH + 1e-6)
    .map((vm) => ({
      vm,
      maxGx: Math.floor((usableW - vm.v.ancho) / celda + 1e-9),
      maxGy: Math.floor((usableH - vm.v.alto) / celda + 1e-9),
    }));
  if (!aptas.length) return false;

  let mejor: { vm: VarianteMask; gx: number; gy: number; score: number } | null = null;
  // Presupuesto de pruebas de colisión: acota el tiempo aunque haya muchos
  // ángulos. Al agotarse se usa la mejor posición hallada hasta ese punto.
  let evals = 0;
  const BUDGET = 150_000;

  scan: for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      for (const { vm, maxGx, maxGy } of aptas) {
        if (gx > maxGx || gy > maxGy) continue;
        evals++;
        if (!cabeEn(mesa, vm.base, gx, gy)) continue;
        if (!bestFit) {
          confirmar(mesa, item.p, vm, gx, gy, celda, margen);
          return true;
        }
        const score = contacto(mesa, vm.base, gx, gy);
        if (!mejor || score > mejor.score) mejor = { vm, gx, gy, score };
      }
      if (bestFit && evals >= BUDGET) break scan;
    }
  }

  if (!mejor) return false;
  confirmar(mesa, item.p, mejor.vm, mejor.gx, mejor.gy, celda, margen);
  return true;
}

// ¿El material (base) cabe en (gx,gy) sin pisar `occDil`? Test por palabras de
// 32 bits: ~32 celdas por operación.
function cabeEn(mesa: MesaRaster, base: Mascara, gx: number, gy: number): boolean {
  const { occDil, words } = mesa;
  const shift = gx & 31;
  const baseWord = gx >> 5;
  for (let r = 0; r < base.rows; r++) {
    const occOff = (gy + r) * words;
    const mOff = r * base.words;
    for (let w = 0; w < base.words; w++) {
      const mw = base.filas[mOff + w];
      if (mw === 0) continue;
      const gwi = baseWord + w;
      if (gwi < words && (occDil[occOff + gwi] & (mw << shift)) !== 0) return false;
      if (shift > 0 && gwi + 1 < words && (occDil[occOff + gwi + 1] & (mw >>> (32 - shift))) !== 0) return false;
    }
  }
  return true;
}

// Celdas de BORDE cuyo vecino (4-conexo) está ocupado o es límite del área útil.
// A mayor contacto, encaje más ajustado (rellena huecos y nooks).
function contacto(mesa: MesaRaster, base: Mascara, gx: number, gy: number): number {
  const { occDil, words, gw, gh } = mesa;
  let c = 0;
  for (const idx of base.borde) {
    const cx = idx % base.cols;
    const ry = (idx - cx) / base.cols;
    const x = gx + cx;
    const y = gy + ry;
    if (x <= 0 || bit(occDil, words, x - 1, y)) c++;
    if (x >= gw - 1 || bit(occDil, words, x + 1, y)) c++;
    if (y <= 0 || bit(occDil, words, x, y - 1)) c++;
    if (y >= gh - 1 || bit(occDil, words, x, y + 1)) c++;
  }
  return c;
}

function confirmar(
  mesa: MesaRaster,
  pieza: PiezaPreparada,
  vm: VarianteMask,
  gx: number,
  gy: number,
  celda: number,
  margen: number,
): void {
  const { occDil, words, gw, gh, rDil } = mesa;
  for (const idx of vm.base.celdas) {
    const cx = idx % vm.base.cols;
    const ry = (idx - cx) / vm.base.cols;
    const x = gx + cx;
    const y = gy + ry;
    // Dilata el material `rDil` celdas para reservar la separación.
    const y0 = Math.max(0, y - rDil), y1 = Math.min(gh - 1, y + rDil);
    const x0 = Math.max(0, x - rDil), x1 = Math.min(gw - 1, x + rDil);
    for (let yy = y0; yy <= y1; yy++) {
      const off = yy * words;
      for (let xx = x0; xx <= x1; xx++) occDil[off + (xx >> 5)] |= 1 << (xx & 31);
    }
  }
  const dx = margen + gx * celda;
  const dy = margen + gy * celda;
  const v = vm.v;
  mesa.colocaciones.push({
    piezaId: pieza.id,
    etiqueta: pieza.etiqueta,
    dx,
    dy,
    rot: v.rot,
    subtrazosMm: v.subtrazos.map((s) => ({
      comandos: s.comandos.map((cmd) => desplazarComando(cmd, dx, dy)),
      poligono: trasladar(s.poligono, dx, dy),
      cerrado: s.cerrado,
      tipo: s.tipo,
    })),
    caja: { x: dx, y: dy, ancho: v.ancho, alto: v.alto },
  });
  mesa.areaPiezas += pieza.areaMm;
}
