// ─── EXPORTACIÓN A DXF POR MESA ─────────────────────────────────────────────
// Genera un DXF (AutoCAD R2000/AC1015) por mesa, en milímetros, con dos capas:
// CORTE (color 7) y GRABADO (color 1 = rojo). Cada subtrazo se emite como
// LWPOLYLINE aplanada. DXF no guarda curvas de Bézier en LWPOLYLINE, así que las
// curvas se aproximan con una tolerancia fina y documentada; el SVG y el PDF sí
// conservan las curvas. El eje Y se invierte respecto al SVG (SVG crece hacia
// abajo; DXF hacia arriba) para que el archivo coincida con la vista previa.

import { ordenDeCorte } from "./ordenCorte";
import { aplanarSubtrazo } from "./precision";
import type { Anillo, MesaResuelta } from "./tipos";

export function exportarMesaDxf(mesa: MesaResuelta): string {
  const alto = mesa.mesa.alto;
  const flipY = (y: number) => alto - y; // DXF Y hacia arriba

  const entidades: string[] = [];
  for (const c of ordenDeCorte(mesa)) {
    for (const s of c.subtrazosMm) {
      const capa = s.tipo === "grabado" ? "GRABADO" : "CORTE";
      // Aplana los comandos (con curvas) a puntos finos para el DXF.
      const puntos = aplanarSubtrazo(s.comandos);
      const ultimo = puntos.at(-1);
      if (s.cerrado && ultimo && Math.hypot(puntos[0].x - ultimo.x, puntos[0].y - ultimo.y) < 1e-8) puntos.pop();
      if (puntos.length >= 2) entidades.push(lwpolyline(puntos, s.cerrado, capa, flipY));
    }
  }

  return construirDxf(entidades);
}

function lwpolyline(pts: Anillo, cerrado: boolean, capa: string, flipY: (y: number) => number): string {
  const l: string[] = [
    "0", "LWPOLYLINE",
    "8", capa,
    "100", "AcDbEntity",
    "100", "AcDbPolyline",
    "90", String(pts.length),
    "70", cerrado ? "1" : "0",
  ];
  for (const p of pts) {
    l.push("10", fmt(p.x), "20", fmt(flipY(p.y)));
  }
  return l.join("\n");
}

function fmt(v: number): string {
  return (Math.round(v * 1000) / 1000).toFixed(3);
}

function construirDxf(entidades: string[]): string {
  const header = [
    "0", "SECTION", "2", "HEADER",
    "9", "$ACADVER", "1", "AC1015",
    "9", "$INSUNITS", "70", "4", // 4 = milímetros
    "0", "ENDSEC",
  ];

  // Tabla de capas: CORTE (7) y GRABADO (1 = rojo).
  const tables = [
    "0", "SECTION", "2", "TABLES",
    "0", "TABLE", "2", "LAYER", "70", "2",
    ...capa("CORTE", 7),
    ...capa("GRABADO", 1),
    "0", "ENDTAB",
    "0", "ENDSEC",
  ];

  const entities = ["0", "SECTION", "2", "ENTITIES", ...entidades.flatMap((e) => e.split("\n")), "0", "ENDSEC"];
  const eof = ["0", "EOF"];

  return [...header, ...tables, ...entities, ...eof].join("\n") + "\n";
}

function capa(nombre: string, color: number): string[] {
  return [
    "0", "LAYER",
    "2", nombre,
    "70", "0",
    "62", String(color),
    "6", "CONTINUOUS",
  ];
}

export function nombreArchivoMesaDxf(base: string, indice: number, total: number): string {
  const limpio = base.replace(/\.svg$/i, "").replace(/[^\w.-]+/g, "_").slice(0, 40) || "corte";
  return `${limpio}_mesa_${String(indice + 1).padStart(2, "0")}_de_${total}.dxf`;
}
