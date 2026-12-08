// ─── EXTRACTOR DE SVG (puro, sin DOM) ───────────────────────────────────────
// Recorre un SVG y extrae las PIEZAS de corte con su geometría vectorial en
// coordenadas absolutas (unidades del SVG), resolviendo transformaciones y
// formas básicas (rect/circle/ellipse/line/polygon/polyline/path). Detecta el
// texto vivo (no convertido a curvas) y la fuente que usa para poder bloquearlo.
//
// Es puro para poder probarlo en Node contra archivos reales. No usa DOMParser
// ni getBBox: implementa su propio recorrido y su propio aplanado de curvas.

import { aplanar, comandosAPath, parsearPath } from "./svgPath";
import { areaAbs, cajaDeAnillo, cajaUnion, puntoEnPoligono, simplificar } from "./geometria";
import type {
  AnalisisCorte,
  Anillo,
  BloqueoPieza,
  Caja,
  ComandoAbs,
  PiezaCorte,
  Punto,
  Subtrazo,
  TipoTrazo,
} from "./tipos";

export type ModoInterpretacion = "contornos" | "grupos";

// ── Árbol XML mínimo ─────────────────────────────────────────────────────────
type Nodo = {
  tag: string;
  attrs: Record<string, string>;
  hijos: Nodo[];
  texto: string; // texto directo (para <text>/<tspan>/<style>)
};

function parsearXml(fuente: string): Nodo {
  const raiz: Nodo = { tag: "#root", attrs: {}, hijos: [], texto: "" };
  const pila: Nodo[] = [raiz];
  let i = 0;
  const n = fuente.length;

  while (i < n) {
    const lt = fuente.indexOf("<", i);
    if (lt === -1) break;
    if (lt > i) {
      // Texto entre etiquetas.
      const txt = fuente.slice(i, lt);
      if (txt.trim()) pila[pila.length - 1].texto += txt;
    }
    if (fuente.startsWith("<!--", lt)) {
      const fin = fuente.indexOf("-->", lt);
      i = fin === -1 ? n : fin + 3;
      continue;
    }
    if (fuente.startsWith("<![CDATA[", lt)) {
      const fin = fuente.indexOf("]]>", lt);
      const contenido = fuente.slice(lt + 9, fin === -1 ? n : fin);
      pila[pila.length - 1].texto += contenido;
      i = fin === -1 ? n : fin + 3;
      continue;
    }
    if (fuente.startsWith("<?", lt) || fuente.startsWith("<!", lt)) {
      const fin = fuente.indexOf(">", lt);
      i = fin === -1 ? n : fin + 1;
      continue;
    }
    const gt = fuente.indexOf(">", lt);
    if (gt === -1) break;
    let contenido = fuente.slice(lt + 1, gt);

    if (contenido.startsWith("/")) {
      // Cierre.
      if (pila.length > 1) pila.pop();
      i = gt + 1;
      continue;
    }

    const autoCierre = contenido.endsWith("/");
    if (autoCierre) contenido = contenido.slice(0, -1);

    const espacio = contenido.search(/\s/);
    const tag = (espacio === -1 ? contenido : contenido.slice(0, espacio)).toLowerCase();
    const attrsStr = espacio === -1 ? "" : contenido.slice(espacio + 1);
    const nodo: Nodo = { tag, attrs: parsearAttrs(attrsStr), hijos: [], texto: "" };
    pila[pila.length - 1].hijos.push(nodo);

    // <style> lleva CSS crudo hasta </style>: se toma tal cual.
    if (tag === "style" && !autoCierre) {
      const cierre = fuente.toLowerCase().indexOf("</style>", gt);
      nodo.texto = fuente.slice(gt + 1, cierre === -1 ? n : cierre);
      i = cierre === -1 ? n : cierre + 8;
      continue;
    }

    if (!autoCierre) pila.push(nodo);
    i = gt + 1;
  }
  return raiz;
}

function parsearAttrs(s: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([\w:-]+)\s*=\s*"([^"]*)"|([\w:-]+)\s*=\s*'([^']*)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const clave = (m[1] ?? m[3]).toLowerCase();
    attrs[clave] = m[2] ?? m[4] ?? "";
  }
  return attrs;
}

// ── Matriz afín 2×3 [a,b,c,d,e,f] ────────────────────────────────────────────
type Matriz = [number, number, number, number, number, number];
const IDENT: Matriz = [1, 0, 0, 1, 0, 0];

function multiplicar(m1: Matriz, m2: Matriz): Matriz {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function parsearTransform(valor: string): Matriz {
  let m = IDENT;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let tk: RegExpExecArray | null;
  while ((tk = re.exec(valor)) !== null) {
    const nums = tk[2].split(/[\s,]+/).map(Number).filter((x) => Number.isFinite(x));
    let local: Matriz = IDENT;
    switch (tk[1]) {
      case "matrix":
        if (nums.length === 6) local = nums as Matriz;
        break;
      case "translate":
        local = [1, 0, 0, 1, nums[0] || 0, nums[1] || 0];
        break;
      case "scale":
        local = [nums[0] ?? 1, 0, 0, nums[1] ?? nums[0] ?? 1, 0, 0];
        break;
      case "rotate": {
        const r = ((nums[0] || 0) * Math.PI) / 180;
        const c = Math.cos(r), s = Math.sin(r);
        if (nums.length >= 3) {
          const cx = nums[1], cy = nums[2];
          local = multiplicar([1, 0, 0, 1, cx, cy], multiplicar([c, s, -s, c, 0, 0], [1, 0, 0, 1, -cx, -cy]));
        } else {
          local = [c, s, -s, c, 0, 0];
        }
        break;
      }
      case "skewX":
        local = [1, 0, Math.tan(((nums[0] || 0) * Math.PI) / 180), 1, 0, 0];
        break;
      case "skewY":
        local = [1, Math.tan(((nums[0] || 0) * Math.PI) / 180), 0, 1, 0, 0];
        break;
    }
    m = multiplicar(m, local);
  }
  return m;
}

function aplicar(m: Matriz, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

function transformarComandos(comandos: ComandoAbs[], m: Matriz): ComandoAbs[] {
  if (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0) {
    return comandos;
  }
  return comandos.map((c): ComandoAbs => {
    switch (c.t) {
      case "M": { const p = aplicar(m, c.x, c.y); return { t: "M", x: p.x, y: p.y }; }
      case "L": { const p = aplicar(m, c.x, c.y); return { t: "L", x: p.x, y: p.y }; }
      case "C": {
        const p1 = aplicar(m, c.x1, c.y1), p2 = aplicar(m, c.x2, c.y2), p = aplicar(m, c.x, c.y);
        return { t: "C", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, x: p.x, y: p.y };
      }
      case "Q": {
        const p1 = aplicar(m, c.x1, c.y1), p = aplicar(m, c.x, c.y);
        return { t: "Q", x1: p1.x, y1: p1.y, x: p.x, y: p.y };
      }
      case "Z": return { t: "Z" };
    }
  });
}

// ── Formas → comandos ────────────────────────────────────────────────────────
const CONTENEDORES_IGNORADOS = new Set(["defs", "clippath", "mask", "symbol", "style", "metadata", "title", "desc"]);

function numAttr(nodo: Nodo, clave: string, def = 0): number {
  const v = parseFloat(nodo.attrs[clave]);
  return Number.isFinite(v) ? v : def;
}

function formaAComandos(nodo: Nodo): ComandoAbs[] | null {
  switch (nodo.tag) {
    case "path": {
      const d = nodo.attrs.d;
      return d ? parsearPath(d) : null;
    }
    case "rect": {
      const x = numAttr(nodo, "x"), y = numAttr(nodo, "y");
      const w = numAttr(nodo, "width"), h = numAttr(nodo, "height");
      if (w <= 0 || h <= 0) return null;
      return [
        { t: "M", x, y }, { t: "L", x: x + w, y }, { t: "L", x: x + w, y: y + h },
        { t: "L", x, y: y + h }, { t: "Z" },
      ];
    }
    case "circle": {
      const cx = numAttr(nodo, "cx"), cy = numAttr(nodo, "cy"), r = numAttr(nodo, "r");
      if (r <= 0) return null;
      return elipseComandos(cx, cy, r, r);
    }
    case "ellipse": {
      const cx = numAttr(nodo, "cx"), cy = numAttr(nodo, "cy");
      const rx = numAttr(nodo, "rx"), ry = numAttr(nodo, "ry");
      if (rx <= 0 || ry <= 0) return null;
      return elipseComandos(cx, cy, rx, ry);
    }
    case "line": {
      return [
        { t: "M", x: numAttr(nodo, "x1"), y: numAttr(nodo, "y1") },
        { t: "L", x: numAttr(nodo, "x2"), y: numAttr(nodo, "y2") },
      ];
    }
    case "polygon":
    case "polyline": {
      const pts = (nodo.attrs.points ?? "").trim().split(/[\s,]+/).map(Number).filter((x) => Number.isFinite(x));
      if (pts.length < 4) return null;
      const cmds: ComandoAbs[] = [{ t: "M", x: pts[0], y: pts[1] }];
      for (let k = 2; k + 1 < pts.length; k += 2) cmds.push({ t: "L", x: pts[k], y: pts[k + 1] });
      if (nodo.tag === "polygon") cmds.push({ t: "Z" });
      return cmds;
    }
    default:
      return null;
  }
}

function elipseComandos(cx: number, cy: number, rx: number, ry: number): ComandoAbs[] {
  const k = 0.5522847498307936; // 4/3·tan(π/8): control de Bézier para un cuarto de elipse
  return [
    { t: "M", x: cx + rx, y: cy },
    { t: "C", x1: cx + rx, y1: cy + ry * k, x2: cx + rx * k, y2: cy + ry, x: cx, y: cy + ry },
    { t: "C", x1: cx - rx * k, y1: cy + ry, x2: cx - rx, y2: cy + ry * k, x: cx - rx, y: cy },
    { t: "C", x1: cx - rx, y1: cy - ry * k, x2: cx - rx * k, y2: cy - ry, x: cx, y: cy - ry },
    { t: "C", x1: cx + rx * k, y1: cy - ry, x2: cx + rx, y2: cy - ry * k, x: cx + rx, y: cy },
    { t: "Z" },
  ];
}

// ── CSS: mapa clase → estilo (font-family, stroke, fill) ─────────────────────
type EstiloCss = { fontFamily?: string; stroke?: string; fill?: string };

function mapaEstilos(raiz: Nodo): Record<string, EstiloCss> {
  const mapa: Record<string, EstiloCss> = {};
  const visitar = (nodo: Nodo) => {
    if (nodo.tag === "style" && nodo.texto) {
      // Cada bloque puede declarar varias clases (".a, .b { … }").
      const re = /([.][\w-]+(?:\s*,\s*[.][\w-]+)*)\s*\{([^}]*)\}/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(nodo.texto)) !== null) {
        const cuerpo = m[2];
        const ff = /font-family\s*:\s*([^;]+)/.exec(cuerpo);
        const st = /stroke\s*:\s*([^;]+)/.exec(cuerpo);
        const fi = /fill\s*:\s*([^;]+)/.exec(cuerpo);
        for (const sel of m[1].split(",")) {
          const clase = sel.trim().replace(/^\./, "");
          if (!clase) continue;
          const est = mapa[clase] ?? {};
          if (ff) est.fontFamily = ff[1].trim();
          if (st) est.stroke = st[1].trim();
          if (fi) est.fill = fi[1].trim();
          mapa[clase] = est;
        }
      }
    }
    nodo.hijos.forEach(visitar);
  };
  visitar(raiz);
  return mapa;
}

function mapaFuentes(raiz: Nodo): Record<string, string> {
  const estilos = mapaEstilos(raiz);
  const mapa: Record<string, string> = {};
  for (const [clase, est] of Object.entries(estilos)) {
    if (est.fontFamily) mapa[clase] = est.fontFamily;
  }
  return mapa;
}

// ── Color efectivo y clasificación corte/grabado ─────────────────────────────
function estiloDe(nodo: Nodo, mapaCss: Record<string, EstiloCss>): EstiloCss {
  const est: EstiloCss = {};
  // Prioridad: CSS de la clase → atributos de presentación → style inline.
  for (const cls of (nodo.attrs.class ?? "").split(/\s+/)) {
    if (mapaCss[cls]) Object.assign(est, mapaCss[cls]);
  }
  if (nodo.attrs.stroke) est.stroke = nodo.attrs.stroke;
  if (nodo.attrs.fill) est.fill = nodo.attrs.fill;
  const inlineStroke = /(?:^|;)\s*stroke\s*:\s*([^;]+)/.exec(nodo.attrs.style ?? "");
  const inlineFill = /(?:^|;)\s*fill\s*:\s*([^;]+)/.exec(nodo.attrs.style ?? "");
  if (inlineStroke) est.stroke = inlineStroke[1].trim();
  if (inlineFill) est.fill = inlineFill[1].trim();
  return est;
}

/**
 * Clasifica un trazo: ROJO → grabado, cualquier otro (negro por defecto) →
 * corte. Se mira primero el stroke (define la línea de corte); si no hay stroke
 * pero el fill es rojo, también es grabado. Un negro de registro como #231f20
 * NO es rojo.
 */
function clasificarTrazo(est: EstiloCss): TipoTrazo {
  const color = est.stroke && est.stroke !== "none" ? est.stroke : est.fill;
  return esRojo(color) ? "grabado" : "corte";
}

function esRojo(color: string | undefined): boolean {
  if (!color) return false;
  const c = color.trim().toLowerCase();
  if (c === "red" || c === "crimson" || c === "firebrick") return true;
  const rgb = aRgb(c);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  // Rojo dominante y claramente por encima de verde/azul.
  return r >= 120 && g <= 90 && b <= 90 && r - Math.max(g, b) >= 60;
}

function aRgb(c: string): [number, number, number] | null {
  let m = /^#([0-9a-f]{3})$/.exec(c);
  if (m) {
    const h = m[1];
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  m = /^#([0-9a-f]{6})$/.exec(c);
  if (m) {
    return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
  }
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(c);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

function fuenteDe(nodo: Nodo, mapaCss: Record<string, string>): string {
  const propia = fuentePropia(nodo, mapaCss);
  if (propia) return propia;
  // La fuente suele estar en los <tspan> hijos, no en el <text>.
  const cola: Nodo[] = [...nodo.hijos];
  while (cola.length) {
    const h = cola.shift()!;
    const f = fuentePropia(h, mapaCss);
    if (f) return f;
    cola.push(...h.hijos);
  }
  return "desconocida";
}

function fuentePropia(nodo: Nodo, mapaCss: Record<string, string>): string | null {
  const inline = /font-family\s*:\s*([^;"]+)/.exec(nodo.attrs.style ?? "");
  if (inline) return limpiarFuente(inline[1]);
  if (nodo.attrs["font-family"]) return limpiarFuente(nodo.attrs["font-family"]);
  for (const cls of (nodo.attrs.class ?? "").split(/\s+/)) {
    if (mapaCss[cls]) return limpiarFuente(mapaCss[cls]);
  }
  return null;
}

function limpiarFuente(f: string): string {
  return f.split(",")[0].replace(/['"]/g, "").trim();
}

function textoDe(nodo: Nodo): string {
  let t = nodo.texto ?? "";
  for (const h of nodo.hijos) t += textoDe(h);
  return t.replace(/\s+/g, " ").trim();
}

// ── Construcción de subtrazos de una forma ───────────────────────────────────
function subtrazosDeForma(nodo: Nodo, m: Matriz, tolerancia: number, tipo: TipoTrazo): Subtrazo[] {
  const base = formaAComandos(nodo);
  if (!base) return [];
  const comandos = transformarComandos(base, m);
  const anillos = aplanar(comandos, tolerancia);
  if (anillos.length === 0) return [];
  // Un único bloque de comandos puede contener varios subtrazos (M…Z M…Z). Se
  // reparten los comandos por subtrazo para conservar cada anillo con su curva.
  const bloques = separarPorSubtrazo(comandos);
  return anillos.map((a, i) => ({
    comandos: bloques[i] ?? comandos,
    poligono: simplificar(a.poligono, tolerancia / 2),
    cerrado: a.cerrado,
    tipo,
  }));
}

function separarPorSubtrazo(comandos: ComandoAbs[]): ComandoAbs[][] {
  const bloques: ComandoAbs[][] = [];
  let actual: ComandoAbs[] = [];
  for (const c of comandos) {
    if (c.t === "M" && actual.length) {
      bloques.push(actual);
      actual = [];
    }
    actual.push(c);
  }
  if (actual.length) bloques.push(actual);
  return bloques;
}

// ── Recorrido y armado de piezas ─────────────────────────────────────────────
type FormaExtraida = {
  subtrazos: Subtrazo[];
  grupoId: string | null;
  tipo: TipoTrazo;
  piezaExportada?: string;
};

/**
 * Analiza el SVG y devuelve las piezas de corte según el modo:
 *  - "contornos": cada forma es una pieza (un path compuesto con hueco = 1 pieza).
 *  - "grupos": cada <g> de primer nivel es una pieza (se mueve entero); las
 *    formas sueltas fuera de grupos también son una pieza cada una.
 */
export function analizarSvg(
  fuente: string,
  modo: ModoInterpretacion = "contornos",
  tolerancia = 1,
): AnalisisCorte {
  const raiz = parsearXml(fuente);
  const svg = buscarSvg(raiz);
  if (!svg) throw new Error("No se encontró un elemento <svg> válido en el archivo.");

  const mapaCss = mapaFuentes(raiz);
  const estilos = mapaEstilos(raiz);
  const viewBox = leerViewBox(svg);
  const orientacion: AnalisisCorte["orientacion"] = viewBox
    ? viewBox.ancho >= viewBox.alto
      ? "horizontal"
      : "vertical"
    : "desconocida";

  const textosVivos: { texto: string; fuente: string }[] = [];

  // Recolecta formas (con su grupo raíz) y textos vivos.
  const formas: FormaExtraida[] = [];
  const textosPorGrupo = new Map<string | null, { texto: string; fuente: string }[]>();

  const exportadoPorCorte = svg.hijos.some((n) => n.tag === "g" && n.attrs["data-capa"] &&
    n.hijos.some((h) => h.attrs["data-pieza"]));
  let contadorGrupo = 0;
  const recorrer = (nodo: Nodo, m: Matriz, grupoRaizId: string | null, capa?: TipoTrazo) => {
    for (const hijo of nodo.hijos) {
      const guia = hijo.attrs["data-guia"];
      if (CONTENEDORES_IGNORADOS.has(hijo.tag) || guia === "margen" || guia === "recuadro") continue;
      if (exportadoPorCorte && nodo === svg && hijo.tag === "rect" &&
          hijo.attrs.stroke === "#cccccc" && hijo.attrs["stroke-dasharray"] === "2 2") continue;
      const mHijo = hijo.attrs.transform
        ? multiplicar(m, parsearTransform(hijo.attrs.transform))
        : m;

      if (hijo.tag === "g") {
        // En modo grupos, el <g> de primer nivel (grupoRaizId aún null) define
        // una pieza que agrupa toda su descendencia.
        const idGrupo =
          modo === "grupos" && grupoRaizId === null
            ? hijo.attrs.id || `grupo_${contadorGrupo++}`
            : grupoRaizId;
        const capaExportada = hijo.attrs["data-capa"];
        const tipoCapa = exportadoPorCorte && (capaExportada === "corte" || capaExportada === "grabado")
          ? capaExportada : capa;
        recorrer(hijo, mHijo, idGrupo, tipoCapa);
        continue;
      }

      if (hijo.tag === "text") {
        const texto = textoDe(hijo);
        if (texto) {
          const registro = { texto, fuente: fuenteDe(hijo, mapaCss) };
          textosVivos.push(registro);
          const lista = textosPorGrupo.get(grupoRaizId) ?? [];
          lista.push(registro);
          textosPorGrupo.set(grupoRaizId, lista);
        }
        continue;
      }

      const tipo = capa ?? clasificarTrazo(estiloDe(hijo, estilos));
      const subtrazos = subtrazosDeForma(hijo, mHijo, tolerancia, tipo);
      if (subtrazos.length) {
        formas.push({ subtrazos, grupoId: grupoRaizId, tipo, piezaExportada: capa && hijo.attrs["data-pieza"] });
      }
    }
  };
  recorrer(svg, IDENT, null);

  const piezas =
    modo === "grupos" && !exportadoPorCorte
      ? armarPiezasPorGrupo(formas, textosPorGrupo)
      : armarPiezasPorContorno(formas, textosVivos);

  const advertencias: string[] = [];
  if (textosVivos.length) {
    const fuentes = Array.from(new Set(textosVivos.map((t) => t.fuente)));
    advertencias.push(
      `Hay ${textosVivos.length} texto(s) sin convertir a curvas (fuente(s): ${fuentes.join(", ")}). ` +
        `No se pueden cortar ni exportar hasta convertirlos a contornos o cargar la fuente exacta.`,
    );
  }

  const responsive = (valor?: string) => valor === undefined || /^\s*\d+(?:\.\d+)?%\s*$/.test(valor);
  const lienzoResponsivo = responsive(svg.attrs.width) && responsive(svg.attrs.height);
  const marcaIllustrator = /<!--[^>]*Generator:\s*Adobe Illustrator\b/i.test(fuente.slice(0, 2048)) ||
    (svg.attrs.xmlns === "http://www.w3.org/2000/svg" &&
      /^(?:Capa|Layer) \d+$/i.test(svg.attrs["data-name"] ?? "") &&
      svg.attrs.id === svg.attrs["data-name"].replace(" ", "_") &&
      Object.keys(estilos).some((clase) => /^cls-\d+$/.test(clase)));
  const coincideConLienzo = (valor: string | undefined, dimension?: number) => {
    const m = /^(\d+(?:\.\d+)?)\s*(?:px)?$/i.exec(valor?.trim() ?? "");
    return m && dimension !== undefined && Math.abs(Number(m[1]) - dimension) <= 0.05;
  };
  const exportadoPorIllustrator = marcaIllustrator && (lienzoResponsivo ||
    !!(coincideConLienzo(svg.attrs.width, viewBox?.ancho) && coincideConLienzo(svg.attrs.height, viewBox?.alto)));
  const anchoMm = medidaMm(svg.attrs.width);
  const altoMm = medidaMm(svg.attrs.height);
  const dimensionesMm = anchoMm && altoMm ? { ancho: anchoMm, alto: altoMm } : undefined;
  return { piezas, viewBox, lienzoResponsivo, exportadoPorIllustrator, dimensionesMm, orientacion, textosVivos, advertencias };
}

function armarPiezasPorContorno(
  formas: FormaExtraida[],
  textosVivos: { texto: string; fuente: string }[],
): PiezaCorte[] {
  // Las formas de CORTE son las piezas. Las de GRABADO se adjuntan a la pieza de
  // corte que las contiene (para que el grabado viaje con su pieza). Un grabado
  // que no cae dentro de ningún corte queda como pieza propia de grabado.
  const cortes = formas.filter((f) => f.tipo === "corte");
  const grabados = formas.filter((f) => f.tipo === "grabado");

  const piezas: PiezaCorte[] = cortes.map((f, i) => ({
    id: `pieza_${i}`,
    etiqueta: `Pieza ${i + 1}`,
    subtrazos: [...f.subtrazos],
    grupoId: f.grupoId ?? undefined,
    bloqueos: [],
  }));

  // Contorno exterior de cada pieza de corte (el subtrazo de mayor área).
  const contornos = piezas.map((p) => anilloMayor(p.subtrazos));
  const grabadosSueltos: FormaExtraida[] = [];
  const porIdExportado = new Map(cortes.flatMap((c, i) => c.piezaExportada ? [[c.piezaExportada, i] as const] : []));
  for (const g of grabados) {
    if (g.piezaExportada) {
      const indice = porIdExportado.get(g.piezaExportada);
      if (indice === undefined) grabadosSueltos.push(g);
      else piezas[indice].subtrazos.push(...g.subtrazos);
      continue;
    }
    const centro = centroide(anilloMayor(g.subtrazos));
    let asignada = -1;
    for (let i = 0; i < contornos.length; i++) {
      if (contornos[i] && puntoEnPoligono(centro, contornos[i]!)) {
        asignada = i;
        break;
      }
    }
    if (asignada >= 0) piezas[asignada].subtrazos.push(...g.subtrazos);
    else grabadosSueltos.push(g);
  }
  grabadosSueltos.forEach((g, i) => {
    piezas.push({
      id: `grabado_${i}`,
      etiqueta: `Grabado suelto ${i + 1}`,
      subtrazos: [...g.subtrazos],
      grupoId: g.grupoId ?? undefined,
      bloqueos: [],
    });
  });

  // Cada texto vivo suelto es una "pieza" bloqueada (sin geometría cortable):
  // no se omite, se reporta.
  textosVivos.forEach((t, i) => {
    piezas.push({
      id: `texto_${i}`,
      etiqueta: `Texto: “${recortar(t.texto)}”`,
      subtrazos: [],
      bloqueos: [{ tipo: "texto-vivo", detalle: `Texto sin convertir a curvas`, fuente: t.fuente }],
    });
  });
  return piezas;
}

function armarPiezasPorGrupo(
  formas: FormaExtraida[],
  textosPorGrupo: Map<string | null, { texto: string; fuente: string }[]>,
): PiezaCorte[] {
  const porGrupo = new Map<string, Subtrazo[]>();
  const sueltas: FormaExtraida[] = [];
  for (const f of formas) {
    if (f.grupoId) {
      const lista = porGrupo.get(f.grupoId) ?? [];
      lista.push(...f.subtrazos);
      porGrupo.set(f.grupoId, lista);
    } else {
      sueltas.push(f);
    }
  }

  const piezas: PiezaCorte[] = [];
  let idx = 0;
  for (const [grupoId, subtrazos] of porGrupo) {
    const textos = textosPorGrupo.get(grupoId) ?? [];
    const bloqueos: BloqueoPieza[] = textos.map((t) => ({
      tipo: "texto-vivo",
      detalle: `El grupo contiene texto sin convertir: “${recortar(t.texto)}”`,
      fuente: t.fuente,
    }));
    piezas.push({
      id: grupoId,
      etiqueta: `Grupo ${++idx}`,
      subtrazos,
      grupoId,
      bloqueos,
    });
  }
  sueltas.forEach((f, i) => {
    piezas.push({
      id: `suelta_${i}`,
      etiqueta: `Pieza suelta ${i + 1}`,
      subtrazos: f.subtrazos,
      bloqueos: [],
    });
  });
  // Textos fuera de todo grupo.
  (textosPorGrupo.get(null) ?? []).forEach((t, i) => {
    piezas.push({
      id: `texto_${i}`,
      etiqueta: `Texto: “${recortar(t.texto)}”`,
      subtrazos: [],
      bloqueos: [{ tipo: "texto-vivo", detalle: "Texto sin convertir a curvas", fuente: t.fuente }],
    });
  });
  return piezas;
}

function recortar(s: string, max = 24): string {
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/** Anillo de mayor área entre los subtrazos (el contorno exterior de la pieza). */
function anilloMayor(subtrazos: Subtrazo[]): Anillo | null {
  let mejor: Anillo | null = null;
  let maxA = -1;
  for (const s of subtrazos) {
    const a = areaAbs(s.poligono);
    if (a > maxA) {
      maxA = a;
      mejor = s.poligono;
    }
  }
  return mejor;
}

function centroide(anillo: Anillo | null): Punto {
  if (!anillo || !anillo.length) return { x: 0, y: 0 };
  let x = 0, y = 0;
  for (const p of anillo) {
    x += p.x;
    y += p.y;
  }
  return { x: x / anillo.length, y: y / anillo.length };
}

function buscarSvg(raiz: Nodo): Nodo | null {
  if (raiz.tag === "svg") return raiz;
  for (const h of raiz.hijos) {
    const r = buscarSvg(h);
    if (r) return r;
  }
  return null;
}

const MM_POR_UNIDAD_SVG: Record<string, number> = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, q: 0.25 };

function medidaMm(valor?: string): number | undefined {
  const m = /^(\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(mm|cm|in|pt|pc|q)$/i.exec(valor?.trim() ?? "");
  if (!m) return;
  const mm = Number(m[1]) * MM_POR_UNIDAD_SVG[m[2].toLowerCase()];
  if (Number.isFinite(mm) && mm > 0) return mm;
}

function leerViewBox(svg: Nodo): Caja | null {
  const vb = svg.attrs.viewbox?.trim().split(/[\s,]+/).map(Number);
  if (vb && vb.length === 4 && vb.every(Number.isFinite)) {
    return { x: vb[0], y: vb[1], ancho: vb[2], alto: vb[3] };
  }
  const anchoMm = medidaMm(svg.attrs.width);
  const altoMm = medidaMm(svg.attrs.height);
  if (anchoMm && altoMm) return { x: 0, y: 0, ancho: anchoMm * 96 / 25.4, alto: altoMm * 96 / 25.4 };
  const w = parseFloat(svg.attrs.width);
  const h = parseFloat(svg.attrs.height);
  if (Number.isFinite(w) && Number.isFinite(h)) return { x: 0, y: 0, ancho: w, alto: h };
  return null;
}

/** Caja envolvente (en unidades del SVG) de una pieza con geometría. */
export function cajaDePieza(pieza: PiezaCorte): Caja | null {
  const cajas = pieza.subtrazos.map((s) => cajaDeAnillo(s.poligono));
  if (!cajas.length) return null;
  return cajaUnion(cajas);
}

export { comandosAPath };
