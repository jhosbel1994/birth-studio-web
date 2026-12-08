// ─── MÓDULO DE CORTE — API pública ──────────────────────────────────────────
// Orquesta el flujo completo: analizar el SVG de origen → determinar la escala
// física (mm por unidad) → anidar por contornos en la mesa elegida → validar →
// (la UI) exportar un SVG por mesa. Todo puro y reutilizable.

import { analizarSvg, cajaDePieza, type ModoInterpretacion } from "./svgDoc";
import { anidar } from "./nest";
import { validarCorte, type ReporteValidacion } from "./validar";
import { exportarMesaSvg, nombreArchivoMesa, type OpcionesExport } from "./exportar";
import { exportarMesaDxf, nombreArchivoMesaDxf } from "./dxf";
import { exportarMesaPdf, nombreArchivoMesaPdf } from "./pdf";
import type { AnalisisCorte, Caja, Mesa, ReservaPlancha, ResultadoNesting, Rotacion } from "./tipos";

export * from "./tipos";
export { analizarSvg, cajaDePieza } from "./svgDoc";
export { anidar } from "./nest";
export { mitadReservada, resumenRecuadro, zonaDeCorte } from "./reserva";
export { validarCorte } from "./validar";
export { exportarMesaSvg, nombreArchivoMesa } from "./exportar";
export { exportarMesaDxf, nombreArchivoMesaDxf } from "./dxf";
export { exportarMesaPdf, nombreArchivoMesaPdf } from "./pdf";
export type { ModoInterpretacion } from "./svgDoc";
export type { ReporteValidacion, Hallazgo, Severidad } from "./validar";
export type { OpcionesExport } from "./exportar";

// Plancha de origen estándar (mm). Área útil ligeramente menor por el borde.
export const PLANCHA_ORIGEN_MM = { ancho: 1222, alto: 2444 } as const;
export const AREA_UTIL_ORIGEN_MM = { ancho: 1220, alto: 2440 } as const;

// Mesas de destino del láser (mm). Se puede añadir una personalizada en la UI.
export const MESAS_CORTE_MM: { ancho: number; alto: number; etiqueta: string }[] = [
  { ancho: 300, alto: 200, etiqueta: "300 × 200" },
  { ancho: 400, alto: 300, etiqueta: "400 × 300" },
  { ancho: 600, alto: 400, etiqueta: "600 × 400" },
  { ancho: 600, alto: 900, etiqueta: "600 × 900" },
  { ancho: 900, alto: 600, etiqueta: "900 × 600" },
  { ancho: 1300, alto: 900, etiqueta: "1300 × 900" },
  { ancho: 1300, alto: 1000, etiqueta: "1300 × 1000" },
  { ancho: 1000, alto: 400, etiqueta: "1000 × 400" },
  { ancho: 1000, alto: 600, etiqueta: "1000 × 600" },
  { ancho: 2200, alto: 1200, etiqueta: "2200 × 1200" },
];

export const SEPARACION_DEFAULT_MM = 0.8;
export const MARGEN_DEFAULT_MM = 5;
export const ROTACIONES_DEFAULT: Rotacion[] = [0, 90];

export type EscalaResultado = {
  mmPorUnidad: number;
  orientacion: "horizontal" | "vertical" | "desconocida";
  /** true si la proporción del viewBox coincide con la plancha de origen. */
  proporcionValida: boolean;
  planchaDetectada?: Mesa;
};

/**
 * Escala física a partir de la plancha de ORIGEN: la orientación se detecta por
 * el viewBox y NO se cambia el tamaño de las piezas. Si la proporción del SVG no
 * coincide con la plancha indicada (±1%), no se garantiza la escala → mmPorUnidad 0.
 */
export function escalaDesdePlancha(
  viewBox: Caja | null,
  plancha: Mesa = PLANCHA_ORIGEN_MM,
): EscalaResultado {
  if (!viewBox || ![viewBox.ancho, viewBox.alto, plancha.ancho, plancha.alto].every((v) => Number.isFinite(v) && v > 0)) {
    return { mmPorUnidad: 0, orientacion: "desconocida", proporcionValida: false };
  }
  const horizontal = viewBox.ancho >= viewBox.alto;
  const menor = Math.min(plancha.ancho, plancha.alto);
  const mayor = Math.max(plancha.ancho, plancha.alto);
  const anchoPlancha = horizontal ? mayor : menor;
  const altoPlancha = horizontal ? menor : mayor;
  const escalaX = anchoPlancha / viewBox.ancho;
  const escalaY = altoPlancha / viewBox.alto;
  const proporcionValida = Math.abs(escalaX - escalaY) / Math.max(escalaX, escalaY) <= 0.01;
  return {
    mmPorUnidad: proporcionValida ? (escalaX + escalaY) / 2 : 0,
    orientacion: horizontal ? "horizontal" : "vertical",
    proporcionValida,
  };
}

// La conversión de puntos solo se usa con una medida conocida o cuando
// el archivo presenta las marcas de exportación de Illustrator.
const MM_POR_PUNTO = 25.4 / 72;
const TOLERANCIA_DETECCION_MM = 0.05;

function detectarPlancha(analisis: AnalisisCorte, referencia?: Mesa): Mesa | undefined {
  const { viewBox, lienzoResponsivo, dimensionesMm, exportadoPorIllustrator } = analisis;
  if (dimensionesMm) return dimensionesMm;
  if ((!lienzoResponsivo && !exportadoPorIllustrator) || !viewBox || viewBox.ancho <= 0 || viewBox.alto <= 0) return;

  const anchoSvg = viewBox.ancho * MM_POR_PUNTO;
  const altoSvg = viewBox.alto * MM_POR_PUNTO;
  const referencias = referencia
    ? [referencia, PLANCHA_ORIGEN_MM, ...MESAS_CORTE_MM]
    : [PLANCHA_ORIGEN_MM, ...MESAS_CORTE_MM];

  for (const { ancho, alto } of referencias) {
    if (ancho <= 0 || alto <= 0) continue;
    if (Math.abs(anchoSvg - ancho) <= TOLERANCIA_DETECCION_MM &&
        Math.abs(altoSvg - alto) <= TOLERANCIA_DETECCION_MM) return { ancho, alto };
    if (Math.abs(anchoSvg - alto) <= TOLERANCIA_DETECCION_MM &&
        Math.abs(altoSvg - ancho) <= TOLERANCIA_DETECCION_MM) return { ancho: alto, alto: ancho };
  }
  const largo = Math.max(anchoSvg, altoSvg);
  const corto = Math.min(anchoSvg, altoSvg);
  const dentro = largo >= 300 - TOLERANCIA_DETECCION_MM && largo <= 2200 + TOLERANCIA_DETECCION_MM &&
    corto >= 200 - TOLERANCIA_DETECCION_MM && corto <= 1200 + TOLERANCIA_DETECCION_MM;
  if (exportadoPorIllustrator && dentro) {
    return { ancho: Math.round(anchoSvg * 100) / 100, alto: Math.round(altoSvg * 100) / 100 };
  }
}

function esLienzoAnterior(analisis: AnalisisCorte): boolean {
  const { viewBox, lienzoResponsivo } = analisis;
  if (!viewBox || !lienzoResponsivo) return false;
  // Mantiene la calibración de los SVG usados por el flujo antiguo de plancha estándar.
  const lados = [viewBox.ancho, viewBox.alto].sort((a, b) => a - b);
  return Math.abs(lados[0] - 3401.57) <= 0.05 && Math.abs(lados[1] - 6803.15) <= 0.05;
}

/** Escala a partir del alto real de la letra más alta (modo alternativo). */
export function escalaDesdeAltoLetra(analisis: AnalisisCorte, altoRealMm: number): number {
  const alturas = analisis.piezas
    .map((p) => cajaDePieza(p)?.alto ?? 0)
    .filter((h) => h > 0);
  const maxUnidades = alturas.length ? Math.max(...alturas) : 0;
  if (maxUnidades <= 0 || altoRealMm <= 0) return 0;
  return altoRealMm / maxUnidades;
}

export type ParametrosCorte = {
  modo: ModoInterpretacion;
  escala: "plancha" | "alto-letra";
  altoLetraMm?: number;
  /** Medidas de la mesa de trabajo del archivo original, independientes del láser. */
  planchaOrigen?: Mesa;
  /** Mesa seleccionada al cargar el archivo. Cambiar el destino no modifica esta referencia. */
  mesaReferencia?: Mesa;
  mesa: Mesa;
  separacion: number;
  margen: number;
  rotaciones: Rotacion[];
  reservaPlancha?: ReservaPlancha;
  giroLibre?: boolean;
  espejar?: boolean;
  /** Copias de CADA pieza a cortar (≥1). El nesting las trata como piezas nuevas. */
  copias?: number;
  /** Presupuesto de tiempo del optimizador, en ms (más = más denso, más lento). */
  presupuestoMs?: number;
};

export type ResultadoCorte = {
  analisis: AnalisisCorte;
  mmPorUnidad: number;
  escala: EscalaResultado;
  resultado: ResultadoNesting;
  reporte: ReporteValidacion;
};

/** Pipeline completo: de texto SVG a resultado anidado + validado. */
export function procesarCorte(fuenteSvg: string, params: ParametrosCorte): ResultadoCorte {
  const analisis = analizarSvg(fuenteSvg, params.modo, 2);
  const planchaDetectada = params.planchaOrigen ? undefined : detectarPlancha(analisis, params.mesaReferencia);
  const origen = params.planchaOrigen ?? planchaDetectada;
  const escala = escalaDesdePlancha(analisis.viewBox, origen);
  if (!origen && !esLienzoAnterior(analisis)) {
    escala.proporcionValida = false;
    escala.mmPorUnidad = 0;
  }
  if (planchaDetectada && analisis.dimensionesMm && analisis.viewBox) {
    const sx = planchaDetectada.ancho / analisis.viewBox.ancho;
    const sy = planchaDetectada.alto / analisis.viewBox.alto;
    if (!(Math.abs(sx - sy) / Math.max(sx, sy) <= 0.01)) {
      escala.proporcionValida = false;
      escala.mmPorUnidad = 0;
    }
  }
  if (planchaDetectada && escala.proporcionValida) {
    escala.planchaDetectada = planchaDetectada;
    if (!analisis.dimensionesMm) escala.mmPorUnidad = MM_POR_PUNTO;
  }
  const mmPorUnidad =
    params.escala === "plancha"
      ? escala.mmPorUnidad
      : escalaDesdeAltoLetra(analisis, params.altoLetraMm ?? 0);

  // Solo se anidan las piezas con geometría y sin bloqueos (el texto vivo y los
  // grupos con texto no se cortan: se reportan en la validación).
  const base = analisis.piezas.filter((p) => p.subtrazos.length > 0 && p.bloqueos.length === 0);
  const copias = Math.max(1, Math.floor(params.copias ?? 1));
  const cortables =
    copias === 1
      ? base
      : base.flatMap((p) =>
          Array.from({ length: copias }, (_, k) =>
            k === 0 ? p : { ...p, id: `${p.id}__c${k + 1}`, etiqueta: `${p.etiqueta} (copia ${k + 1})` },
          ),
        );

  const opciones = {
    mesa: params.mesa,
    separacion: Math.max(0.1, params.separacion),
    margen: Math.max(0, params.margen),
    rotaciones: params.rotaciones,
    reservaPlancha: params.reservaPlancha,
    compacto: true,
    giroLibre: params.giroLibre,
    espejar: params.espejar,
    presupuestoMs: params.presupuestoMs,
  };

  const resultado =
    mmPorUnidad > 0
      ? anidar(cortables, mmPorUnidad, opciones)
      : { mesas: [], noCaben: [], opciones };

  const reporte = validarCorte({ analisis, piezas: analisis.piezas, resultado, mmPorUnidad });

  return { analisis, mmPorUnidad, escala, resultado, reporte };
}

/** Genera los SVG de todas las mesas (para descarga). */
export function exportarTodasLasMesas(
  resultado: ResultadoNesting,
  nombreBase: string,
  opciones: OpcionesExport = {},
): { nombre: string; svg: string }[] {
  const total = resultado.mesas.length;
  return resultado.mesas.map((mesa) => ({
    nombre: nombreArchivoMesa(nombreBase, mesa.indice, total),
    svg: exportarMesaSvg(mesa, opciones),
  }));
}
