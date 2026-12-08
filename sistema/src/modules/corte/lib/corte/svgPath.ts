// ─── PARSER DE TRAZADOS SVG (path "d") ──────────────────────────────────────
// Convierte el atributo `d` de un <path> en comandos ABSOLUTOS (M/L/C/Q/Z),
// resolviendo comandos relativos, taquigrafías (H/V/S/T/A) y arcos elípticos.
// Después, `aplanar` muestrea las curvas a polilíneas con una tolerancia en las
// unidades del propio SVG para el cálculo de colisiones. La geometría original
// (comandos absolutos con curvas) se conserva aparte para exportar sin pérdida.

import type { Anillo, ComandoAbs, Punto } from "./tipos";

type Token = { comando: string; args: number[] };

// Cada letra de comando puede ir seguida de un número variable de parámetros.
const PARAMS: Record<string, number> = {
  M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0,
};

function tokenizar(d: string): Token[] {
  const tokens: Token[] = [];
  // Números en notación SVG (admite exponentes, signos y decimales pegados).
  const re = /([MmLlHhVvCcSsQqTtAaZz])|(-?\d*\.?\d+(?:[eE][+-]?\d+)?)/g;
  let match: RegExpExecArray | null;
  let comandoActual = "";
  let args: number[] = [];
  let esperados = 0;

  // Solo se emiten comandos COMPLETOS (args.length === esperados). Los grupos de
  // parámetros repetidos tras un mismo comando encadenan; "M/m" encadenan como
  // "L/l" (repetición implícita del estándar SVG).
  while ((match = re.exec(d)) !== null) {
    if (match[1]) {
      comandoActual = match[1];
      args = [];
      esperados = PARAMS[comandoActual.toUpperCase()] ?? 0;
      if (esperados === 0) {
        tokens.push({ comando: comandoActual, args: [] });
        comandoActual = "";
      }
    } else if (comandoActual) {
      args.push(parseFloat(match[2]));
      if (args.length === esperados) {
        tokens.push({ comando: comandoActual, args });
        if (comandoActual === "M") comandoActual = "L";
        else if (comandoActual === "m") comandoActual = "l";
        args = [];
      }
    }
  }
  return tokens;
}

/** Convierte los tokens a comandos absolutos, resolviendo relativos y taquigrafías. */
export function parsearPath(d: string): ComandoAbs[] {
  const tokens = tokenizar(d);
  const salida: ComandoAbs[] = [];
  let cx = 0, cy = 0; // posición actual
  let ix = 0, iy = 0; // inicio del subtrazo actual
  let prevCtrl: Punto | null = null; // control reflejado para S/T
  let prevTipo = "";

  for (const { comando, args } of tokens) {
    const rel = comando === comando.toLowerCase() && comando !== "Z" && comando !== "z";
    const C = comando.toUpperCase();
    switch (C) {
      case "M": {
        cx = rel ? cx + args[0] : args[0];
        cy = rel ? cy + args[1] : args[1];
        ix = cx; iy = cy;
        salida.push({ t: "M", x: cx, y: cy });
        prevCtrl = null;
        break;
      }
      case "L": {
        cx = rel ? cx + args[0] : args[0];
        cy = rel ? cy + args[1] : args[1];
        salida.push({ t: "L", x: cx, y: cy });
        prevCtrl = null;
        break;
      }
      case "H": {
        cx = rel ? cx + args[0] : args[0];
        salida.push({ t: "L", x: cx, y: cy });
        prevCtrl = null;
        break;
      }
      case "V": {
        cy = rel ? cy + args[0] : args[0];
        salida.push({ t: "L", x: cx, y: cy });
        prevCtrl = null;
        break;
      }
      case "C": {
        const x1 = rel ? cx + args[0] : args[0];
        const y1 = rel ? cy + args[1] : args[1];
        const x2 = rel ? cx + args[2] : args[2];
        const y2 = rel ? cy + args[3] : args[3];
        cx = rel ? cx + args[4] : args[4];
        cy = rel ? cy + args[5] : args[5];
        salida.push({ t: "C", x1, y1, x2, y2, x: cx, y: cy });
        prevCtrl = { x: x2, y: y2 };
        break;
      }
      case "S": {
        // Primer control = reflejo del control previo (si el previo fue C/S).
        const reflejo: Punto =
          prevTipo === "C" || prevTipo === "S"
            ? { x: 2 * cx - (prevCtrl?.x ?? cx), y: 2 * cy - (prevCtrl?.y ?? cy) }
            : { x: cx, y: cy };
        const x2 = rel ? cx + args[0] : args[0];
        const y2 = rel ? cy + args[1] : args[1];
        cx = rel ? cx + args[2] : args[2];
        cy = rel ? cy + args[3] : args[3];
        salida.push({ t: "C", x1: reflejo.x, y1: reflejo.y, x2, y2, x: cx, y: cy });
        prevCtrl = { x: x2, y: y2 };
        break;
      }
      case "Q": {
        const x1 = rel ? cx + args[0] : args[0];
        const y1 = rel ? cy + args[1] : args[1];
        cx = rel ? cx + args[2] : args[2];
        cy = rel ? cy + args[3] : args[3];
        salida.push({ t: "Q", x1, y1, x: cx, y: cy });
        prevCtrl = { x: x1, y: y1 };
        break;
      }
      case "T": {
        const reflejo: Punto =
          prevTipo === "Q" || prevTipo === "T"
            ? { x: 2 * cx - (prevCtrl?.x ?? cx), y: 2 * cy - (prevCtrl?.y ?? cy) }
            : { x: cx, y: cy };
        cx = rel ? cx + args[0] : args[0];
        cy = rel ? cy + args[1] : args[1];
        salida.push({ t: "Q", x1: reflejo.x, y1: reflejo.y, x: cx, y: cy });
        prevCtrl = { x: reflejo.x, y: reflejo.y };
        break;
      }
      case "A": {
        const rxAbs = Math.abs(args[0]);
        const ryAbs = Math.abs(args[1]);
        const rotEje = args[2];
        const grande = args[3] !== 0;
        const barrido = args[4] !== 0;
        const x = rel ? cx + args[5] : args[5];
        const y = rel ? cy + args[6] : args[6];
        for (const c of arcoABezier(cx, cy, rxAbs, ryAbs, rotEje, grande, barrido, x, y)) {
          salida.push(c);
        }
        cx = x; cy = y;
        prevCtrl = null;
        break;
      }
      case "Z": {
        salida.push({ t: "Z" });
        cx = ix; cy = iy;
        prevCtrl = null;
        break;
      }
    }
    prevTipo = C;
  }
  return salida;
}

/** Aproxima un arco elíptico SVG con cúbicas de Bézier absolutas. */
function arcoABezier(
  x0: number, y0: number,
  rx: number, ry: number,
  rotDeg: number,
  grande: boolean, barrido: boolean,
  x: number, y: number,
): ComandoAbs[] {
  if (rx === 0 || ry === 0) return [{ t: "L", x, y }];
  const phi = (rotDeg * Math.PI) / 180;
  const cosP = Math.cos(phi), sinP = Math.sin(phi);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2;
  const x1p = cosP * dx + sinP * dy;
  const y1p = -sinP * dx + cosP * dy;

  let rxs = rx, rys = ry;
  const lambda = (x1p * x1p) / (rxs * rxs) + (y1p * y1p) / (rys * rys);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rxs *= s; rys *= s;
  }
  const sign = grande !== barrido ? 1 : -1;
  const num = rxs * rxs * rys * rys - rxs * rxs * y1p * y1p - rys * rys * x1p * x1p;
  const den = rxs * rxs * y1p * y1p + rys * rys * x1p * x1p;
  const co = sign * Math.sqrt(Math.max(0, num / den));
  const cxp = (co * rxs * y1p) / rys;
  const cyp = (-co * rys * x1p) / rxs;
  const cx = cosP * cxp - sinP * cyp + (x0 + x) / 2;
  const cy = sinP * cxp + cosP * cyp + (y0 + y) / 2;

  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let a = Math.acos(Math.max(-1, Math.min(1, dot / len)));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
  };
  const theta1 = ang(1, 0, (x1p - cxp) / rxs, (y1p - cyp) / rys);
  let dtheta = ang((x1p - cxp) / rxs, (y1p - cyp) / rys, (-x1p - cxp) / rxs, (-y1p - cyp) / rys);
  if (!barrido && dtheta > 0) dtheta -= 2 * Math.PI;
  if (barrido && dtheta < 0) dtheta += 2 * Math.PI;

  const segmentos = Math.ceil(Math.abs(dtheta) / (Math.PI / 2));
  const delta = dtheta / segmentos;
  const t = (4 / 3) * Math.tan(delta / 4);
  const comandos: ComandoAbs[] = [];
  let ang1 = theta1;
  let px = x0, py = y0;
  for (let i = 0; i < segmentos; i++) {
    const ang2 = ang1 + delta;
    const cos1 = Math.cos(ang1), sin1 = Math.sin(ang1);
    const cos2 = Math.cos(ang2), sin2 = Math.sin(ang2);
    const e1x = cx + rxs * cosP * cos1 - rys * sinP * sin1;
    const e1y = cy + rxs * sinP * cos1 + rys * cosP * sin1;
    const e2x = cx + rxs * cosP * cos2 - rys * sinP * sin2;
    const e2y = cy + rxs * sinP * cos2 + rys * cosP * sin2;
    const d1x = -rxs * cosP * sin1 - rys * sinP * cos1;
    const d1y = -rxs * sinP * sin1 + rys * cosP * cos1;
    const d2x = -rxs * cosP * sin2 - rys * sinP * cos2;
    const d2y = -rxs * sinP * sin2 + rys * cosP * cos2;
    comandos.push({
      t: "C",
      x1: px + t * d1x, y1: py + t * d1y,
      x2: e2x - t * d2x, y2: e2y - t * d2y,
      x: e2x, y: e2y,
    });
    px = e2x; py = e2y;
    ang1 = ang2;
  }
  return comandos;
}

function bezierCubica(p0: Punto, p1: Punto, p2: Punto, p3: Punto, pasos: number): Punto[] {
  const pts: Punto[] = [];
  for (let i = 1; i <= pasos; i++) {
    const t = i / pasos;
    const u = 1 - t;
    pts.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return pts;
}

function bezierCuadratica(p0: Punto, p1: Punto, p2: Punto, pasos: number): Punto[] {
  const pts: Punto[] = [];
  for (let i = 1; i <= pasos; i++) {
    const t = i / pasos;
    const u = 1 - t;
    pts.push({
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    });
  }
  return pts;
}

// Pasos de muestreo por curva en función de su tamaño y la tolerancia deseada.
function pasosPorCurva(cuerda: number, tolerancia: number): number {
  if (tolerancia <= 0) return 24;
  return Math.max(2, Math.min(64, Math.ceil(cuerda / Math.max(tolerancia, 0.01))));
}

/**
 * Aplana comandos absolutos a uno o varios anillos (subtrazos). Cada "M" abre un
 * subtrazo; "Z" lo cierra. Devuelve un anillo por subtrazo con al menos 3 puntos.
 * `tolerancia` está en las unidades del SVG.
 */
export function aplanar(comandos: ComandoAbs[], tolerancia: number): { poligono: Anillo; cerrado: boolean }[] {
  const subtrazos: { poligono: Anillo; cerrado: boolean }[] = [];
  let actual: Anillo = [];
  let cerrado = false;
  let cx = 0, cy = 0;

  const cerrarActual = () => {
    if (actual.length >= 2) subtrazos.push({ poligono: actual, cerrado });
    actual = [];
    cerrado = false;
  };

  for (const c of comandos) {
    switch (c.t) {
      case "M":
        cerrarActual();
        cx = c.x; cy = c.y;
        actual = [{ x: cx, y: cy }];
        break;
      case "L":
        actual.push({ x: c.x, y: c.y });
        cx = c.x; cy = c.y;
        break;
      case "C": {
        const cuerda = Math.hypot(c.x - cx, c.y - cy) + Math.hypot(c.x1 - cx, c.y1 - cy);
        const pasos = pasosPorCurva(cuerda, tolerancia);
        actual.push(...bezierCubica({ x: cx, y: cy }, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }, { x: c.x, y: c.y }, pasos));
        cx = c.x; cy = c.y;
        break;
      }
      case "Q": {
        const cuerda = Math.hypot(c.x - cx, c.y - cy) + Math.hypot(c.x1 - cx, c.y1 - cy);
        const pasos = pasosPorCurva(cuerda, tolerancia);
        actual.push(...bezierCuadratica({ x: cx, y: cy }, { x: c.x1, y: c.y1 }, { x: c.x, y: c.y }, pasos));
        cx = c.x; cy = c.y;
        break;
      }
      case "Z":
        cerrado = true;
        cerrarActual();
        break;
    }
  }
  cerrarActual();
  // Quita el último punto si duplica el primero (anillo cerrado). Se conservan
  // los subtrazos abiertos de 2 puntos (líneas de grabado); los contornos de
  // corte cerrados tienen 3+ puntos de forma natural.
  return subtrazos
    .map(({ poligono, cerrado }) => {
      if (poligono.length > 1) {
        const a = poligono[0];
        const b = poligono[poligono.length - 1];
        if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) poligono.pop();
      }
      return { poligono, cerrado };
    })
    .filter((s) => s.poligono.length >= 2);
}

/** Serializa comandos absolutos de nuevo a un atributo `d` (curvas intactas). */
export function comandosAPath(comandos: ComandoAbs[], escala = 1, dx = 0, dy = 0): string {
  const n = (v: number) => {
    const r = Math.round(v * 1000) / 1000;
    return String(r);
  };
  const partes: string[] = [];
  for (const c of comandos) {
    switch (c.t) {
      case "M": partes.push(`M${n(c.x * escala + dx)},${n(c.y * escala + dy)}`); break;
      case "L": partes.push(`L${n(c.x * escala + dx)},${n(c.y * escala + dy)}`); break;
      case "C":
        partes.push(
          `C${n(c.x1 * escala + dx)},${n(c.y1 * escala + dy)} ${n(c.x2 * escala + dx)},${n(c.y2 * escala + dy)} ${n(c.x * escala + dx)},${n(c.y * escala + dy)}`,
        );
        break;
      case "Q":
        partes.push(`Q${n(c.x1 * escala + dx)},${n(c.y1 * escala + dy)} ${n(c.x * escala + dx)},${n(c.y * escala + dy)}`);
        break;
      case "Z": partes.push("Z"); break;
    }
  }
  return partes.join(" ");
}
