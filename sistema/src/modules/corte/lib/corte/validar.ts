// ─── VALIDACIÓN PREVIA A EXPORTAR ───────────────────────────────────────────
// Antes de generar los SVG de corte se revisa: escala física válida, texto vivo
// (fuentes sin convertir), geometría no soportada, piezas fuera de mesa, y una
// RE-VERIFICACIÓN geométrica independiente de solapes y separación sobre el
// resultado final (no se confía en el anidado: se comprueba). Si algo crítico
// falla, se bloquea la exportación y se explica qué resolver.

import { distanciaAristas, piezasSolapan } from "./geometria";
import { utilesDeMesa } from "./reserva";
import { aplanarSubtrazo, figuraDeTrazos, figurasInterfieren, RESGUARDO_MM } from "./precision";
import type { AnalisisCorte, PiezaCorte, ResultadoNesting } from "./tipos";

export type Severidad = "error" | "advertencia";

export type Hallazgo = {
  severidad: Severidad;
  codigo:
    | "escala-invalida"
    | "texto-vivo"
    | "geometria-no-soportada"
    | "pieza-fuera-de-mesa"
    | "reserva-invadida"
    | "solape"
    | "separacion"
    | "sin-piezas";
  mensaje: string;
  piezaId?: string;
  fuente?: string;
};

export type ReporteValidacion = {
  /** true si se puede generar el SVG de corte de las piezas colocadas. */
  puedeExportar: boolean;
  hallazgos: Hallazgo[];
};

export function validarCorte(params: {
  analisis: AnalisisCorte;
  piezas: PiezaCorte[]; // piezas del modo actual (con y sin geometría)
  resultado: ResultadoNesting;
  mmPorUnidad: number;
}): ReporteValidacion {
  const { analisis, piezas, resultado, mmPorUnidad } = params;
  const hallazgos: Hallazgo[] = [];
  const sep = Math.max(0, resultado.opciones.separacion);
  const reservaPlancha = resultado.opciones.reservaPlancha;
  const preciso = resultado.opciones.compacto || !!reservaPlancha || sep < 1 || resultado.opciones.giroLibre || resultado.opciones.espejar;

  // 1) Escala física.
  if (!(mmPorUnidad > 0) || !Number.isFinite(mmPorUnidad)) {
    hallazgos.push({
      severidad: "error",
      codigo: "escala-invalida",
      mensaje:
        "No se pudo determinar la escala física (mm por unidad). Confirma que el SVG conserva la proporción de la plancha de origen o indica el alto real.",
    });
  }

  // 2) Texto vivo / fuentes. Se reporta como error informativo: esas piezas NO
  //    se incluyen en el corte (no se omiten en silencio: aquí se listan).
  for (const t of analisis.textosVivos) {
    hallazgos.push({
      severidad: "error",
      codigo: "texto-vivo",
      fuente: t.fuente,
      mensaje:
        `Texto sin convertir a curvas (“${recortar(t.texto)}”, fuente: ${t.fuente}). ` +
        `No se corta ni se exporta: conviértelo a contornos en el diseño o carga la fuente exacta.`,
    });
  }

  // 3) Piezas con bloqueo (p. ej. grupo con texto) y piezas sin geometría.
  for (const p of piezas) {
    for (const b of p.bloqueos) {
      if (b.tipo === "texto-vivo") continue; // ya listado arriba de forma global
      hallazgos.push({
        severidad: "error",
        codigo: "geometria-no-soportada",
        piezaId: p.id,
        mensaje: `${p.etiqueta}: ${b.detalle}`,
      });
    }
    if (p.subtrazos.length === 0 && p.bloqueos.length === 0) {
      hallazgos.push({
        severidad: "advertencia",
        codigo: "geometria-no-soportada",
        piezaId: p.id,
        mensaje: `${p.etiqueta}: no tiene geometría cortable; se ignora.`,
      });
    }
  }

  // 4) Piezas que no caben en la mesa.
  for (const nc of resultado.noCaben) {
    hallazgos.push({
      severidad: "error",
      codigo: "pieza-fuera-de-mesa",
      piezaId: nc.piezaId,
      mensaje:
        `${nc.etiqueta} mide ${(nc.ancho / 10).toFixed(1)}×${(nc.alto / 10).toFixed(1)} cm y no cabe en el área útil ` +
        (typeof reservaPlancha === "object"
          ? "del recuadro. Aumenta sus medidas o elige otra distribución."
          : reservaPlancha
          ? "de la mitad elegida. Cambia la orientación de la reserva o vuelve a Automático."
          : `de la mesa (${resultado.opciones.mesa.ancho}×${resultado.opciones.mesa.alto} mm con ${resultado.opciones.margen} mm de margen). No se incluye.`),
    });
  }

  // 5) Re-verificación geométrica dura del resultado (defensa en profundidad).
  const totalColocadas = resultado.mesas.reduce((s, m) => s + m.colocaciones.length, 0);
  if (totalColocadas === 0) {
    hallazgos.push({
      severidad: "error",
      codigo: "sin-piezas",
      mensaje: "No hay piezas colocadas para exportar.",
    });
  }

  for (const mesa of resultado.mesas) {
    const { ancho, alto } = mesa.mesa;
    const margen = resultado.opciones.margen;
    for (const c of mesa.colocaciones) {
      const fuera =
        c.caja.x < margen - 0.05 ||
        c.caja.y < margen - 0.05 ||
        c.caja.x + c.caja.ancho > ancho - margen + 0.05 ||
        c.caja.y + c.caja.alto > alto - margen + 0.05;
      if (fuera) {
        hallazgos.push({
          severidad: "error",
          codigo: "solape",
          piezaId: c.piezaId,
          mensaje: `${c.etiqueta}: quedó fuera del área útil de la mesa ${mesa.indice + 1}.`,
        });
      }
    }
    // Solape y separación entre parejas (broad-phase por caja). Se comparan las
    // PIEZAS como conjuntos de anillos de corte (con huecos): una pieza dentro
    // del hueco de otra NO solapa, pero sí debe respetar la separación contra la
    // línea del hueco. El grabado es interior y no participa.
    const cols = mesa.colocaciones;
    const figuras = preciso ? cols.map((c) => figuraDeTrazos(c.subtrazosMm.map((s) => ({
      ...s, poligono: aplanarSubtrazo(s.comandos),
    })))) : null;
    if (reservaPlancha && figuras) {
      const util = utilesDeMesa({ ...resultado.opciones, mesa: mesa.mesa, separacion: sep });
      for (let i = 0; i < figuras.length; i++) {
        const caja = figuras[i].caja;
        const invade = caja.y + caja.alto > margen + util.alto + 1e-6 ||
          caja.x + caja.ancho > margen + util.ancho + 1e-6;
        if (invade) hallazgos.push({
          severidad: "error", codigo: "reserva-invadida", piezaId: cols[i].piezaId,
          mensaje: `${cols[i].etiqueta} supera la zona de corte de la mesa ${mesa.indice + 1}.`,
        });
      }
    }
    const anillosCorte = (c: (typeof cols)[number]) => {
      const corte = c.subtrazosMm.filter((s) => s.tipo === "corte");
      return (corte.length ? corte : c.subtrazosMm).map((s) => s.poligono);
    };
    for (let i = 0; i < cols.length; i++) {
      for (let j = i + 1; j < cols.length; j++) {
        if (figuras) {
          if (!figurasInterfieren(figuras[i], figuras[j], 0, 0, sep + RESGUARDO_MM - 1e-6)) continue;
          hallazgos.push({
            severidad: "error",
            codigo: "separacion",
            mensaje: `Las piezas ${cols[i].etiqueta} y ${cols[j].etiqueta} no respetan la separación mínima de ${sep} mm.`,
          });
          continue;
        }
        if (!cajasCerca(cols[i].caja, cols[j].caja, sep)) continue;
        const ai = anillosCorte(cols[i]);
        const aj = anillosCorte(cols[j]);
        const solapa = piezasSolapan(ai, aj);
        const violaSep = !solapa && distanciaAristas(ai, aj) < sep - 0.05;
        if (solapa) {
          hallazgos.push({
            severidad: "error",
            codigo: "solape",
            mensaje: `Las piezas ${cols[i].etiqueta} y ${cols[j].etiqueta} se solapan en la mesa ${mesa.indice + 1}.`,
          });
        } else if (violaSep) {
          hallazgos.push({
            severidad: "error",
            codigo: "separacion",
            mensaje: `Las piezas ${cols[i].etiqueta} y ${cols[j].etiqueta} no respetan la separación mínima de ${sep} mm.`,
          });
        }
      }
    }
  }

  const hayErroresDeMesa = hallazgos.some(
    (h) => h.severidad === "error" && (h.codigo === "solape" || h.codigo === "separacion" || h.codigo === "escala-invalida" || h.codigo === "sin-piezas" || h.codigo === "reserva-invadida"),
  );
  // El texto vivo y las piezas que no caben se REPORTAN pero no impiden exportar
  // las piezas que sí son válidas (no se incluyen las bloqueadas). Un solape o
  // una separación violada sí bloquean: nunca se exporta geometría inválida.
  const reservaIncompleta = reservaPlancha && resultado.noCaben.length > 0;
  return { puedeExportar: totalColocadas > 0 && !hayErroresDeMesa && !reservaIncompleta, hallazgos };
}

function cajasCerca(a: { x: number; y: number; ancho: number; alto: number }, b: typeof a, sep: number): boolean {
  return (
    a.x < b.x + b.ancho + sep &&
    a.x + a.ancho + sep > b.x &&
    a.y < b.y + b.alto + sep &&
    a.y + a.alto + sep > b.y
  );
}

function recortar(s: string, max = 24): string {
  return s.length > max ? s.slice(0, max) + "…" : s;
}
