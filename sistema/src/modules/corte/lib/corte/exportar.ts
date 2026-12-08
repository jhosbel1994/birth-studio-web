// ─── EXPORTACIÓN A SVG POR MESA ─────────────────────────────────────────────
// Genera un SVG por cada mesa resuelta, en MILÍMETROS reales: width/height en mm
// y viewBox coherente (0 0 ancho alto en mm). Cada pieza se emite como un <g>
// con su geometría ORIGINAL (comandos con curvas intactas), ya posicionada como
// en la vista previa. No se emite ningún <text>: el texto vivo se bloquea antes
// de llegar aquí, así que el archivo nunca lleva texto editable pendiente.

import { ordenDeCorte } from "./ordenCorte";
import { comandosAPath } from "./svgPath";
import type { Mesa, MesaResuelta } from "./tipos";

export type OpcionesExport = {
  /** Dibujar el rectángulo del área útil (margen) como guía (capa aparte). */
  guiaMargen?: boolean;
  margen?: number;
  guiaRecuadro?: Mesa;
  /** Color del trazo de corte (negro por defecto). */
  colorCorte?: string;
  /** Color del trazo de grabado (rojo por defecto). */
  colorGrabado?: string;
};

/** Redondea a 3 decimales para un SVG limpio. */
function n(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}

/**
 * Construye el SVG de UNA mesa. Las coordenadas de `subtrazosMm` ya están en mm
 * y en la posición final, por eso se serializan con escala 1 y sin desplazar.
 */
export function exportarMesaSvg(mesa: MesaResuelta, opciones: OpcionesExport = {}): string {
  const { ancho, alto } = mesa.mesa;
  const colorCorte = opciones.colorCorte ?? "#000000";
  const colorGrabado = opciones.colorGrabado ?? "#ff0000";
  const partes: string[] = [];

  partes.push(
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ` +
      `version="1.1" width="${n(ancho)}mm" height="${n(alto)}mm" viewBox="0 0 ${n(ancho)} ${n(alto)}">`,
    `  <title>Mesa ${mesa.indice + 1} — ${n(ancho)}×${n(alto)} mm</title>`,
  );

  if (opciones.guiaMargen && opciones.margen && opciones.margen > 0) {
    const m = opciones.margen;
    partes.push(
      `  <!-- Guía de área útil (no es corte) -->`,
      `  <rect data-guia="margen" x="${n(m)}" y="${n(m)}" width="${n(ancho - 2 * m)}" height="${n(alto - 2 * m)}" ` +
        `fill="none" stroke="#cccccc" stroke-width="0.2" stroke-dasharray="2 2"/>`,
    );
  }

  const guia = opciones.guiaRecuadro;
  if (guia) {
    partes.push(
      '  <g id="GUIA_RECUADRO" inkscape:groupmode="layer" inkscape:label="GUÍA · RECUADRO" data-guia="recuadro">',
      `    <rect x="0" y="0" width="${n(guia.ancho)}" height="${n(guia.alto)}" fill="none" stroke="#999999" stroke-width="0.2"/>`,
      '  </g>',
    );
  }

  // Dos capas: corte (negro) y grabado (rojo). El controlador del láser asigna
  // cada color/capa a su proceso.
  const colocaciones = ordenDeCorte(mesa);
  const capa = (tipo: "corte" | "grabado", color: string, nombre: string) => {
    const filas: string[] = [];
    for (const c of colocaciones) {
      const d = c.subtrazosMm
        .filter((s) => s.tipo === tipo)
        .map((s) => comandosAPath(s.comandos))
        .join(" ");
      if (d.trim()) filas.push(`    <path data-pieza="${escapar(c.piezaId)}" d="${d}"/>`);
    }
    if (!filas.length) return;
    partes.push(
      `  <g inkscape:groupmode="layer" inkscape:label="${nombre}" data-capa="${tipo}" ` +
        `fill="none" stroke="${color}" stroke-width="0.1" stroke-linejoin="round" stroke-linecap="round">`,
      ...filas,
      `  </g>`,
    );
  };
  capa("corte", colorCorte, "CORTE");
  capa("grabado", colorGrabado, "GRABADO");

  partes.push(`</svg>`, "");
  return partes.join("\n");
}

function escapar(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Nombre de archivo sugerido para una mesa. */
export function nombreArchivoMesa(base: string, indice: number, total: number): string {
  const limpio = base.replace(/\.svg$/i, "").replace(/[^\w.-]+/g, "_").slice(0, 40) || "corte";
  const num = String(indice + 1).padStart(2, "0");
  return `${limpio}_mesa_${num}_de_${total}.svg`;
}
