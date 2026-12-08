// ─── EXPORTACIÓN A PDF POR MESA ─────────────────────────────────────────────
// PDF 1.4 mínimo y autocontenido (sin dependencias), una página por mesa a
// ESCALA REAL: el MediaBox mide la mesa en puntos (1 mm = 2.834645 pt), así que
// impreso al 100% sale a tamaño físico. Conserva las curvas (operador "c" de
// PDF). Corte en negro, grabado en rojo. El eje Y del PDF crece hacia arriba, se
// invierte respecto al SVG para que coincida con la vista previa.

import { ordenDeCorte } from "./ordenCorte";
import type { ComandoAbs, MesaResuelta } from "./tipos";

const MM_A_PT = 2.834645669; // 72 / 25.4

export function exportarMesaPdf(mesa: MesaResuelta): Uint8Array {
  const anchoPt = mesa.mesa.ancho * MM_A_PT;
  const altoPt = mesa.mesa.alto * MM_A_PT;
  const flipY = (yMm: number) => (mesa.mesa.alto - yMm) * MM_A_PT;
  const X = (xMm: number) => xMm * MM_A_PT;

  const grabado: string[] = [];
  const corte: string[] = [];
  for (const c of ordenDeCorte(mesa)) {
    for (const s of c.subtrazosMm) {
      const ops = comandosAPdf(s.comandos, X, flipY);
      if (ops) (s.tipo === "grabado" ? grabado : corte).push(ops);
    }
  }

  // Contenido: primero grabado (rojo), luego corte (negro). Trazo fino.
  const contenido =
    `${(0.28).toFixed(2)} w\n` +
    (grabado.length ? `1 0 0 RG\n${grabado.join("\n")}\nS\n` : "") +
    (corte.length ? `0 0 0 RG\n${corte.join("\n")}\nS\n` : "");

  return construirPdf(anchoPt, altoPt, contenido);
}

function comandosAPdf(comandos: ComandoAbs[], X: (x: number) => number, Y: (y: number) => number): string | null {
  const out: string[] = [];
  const nn = (v: number) => (Math.round(v * 1000) / 1000).toFixed(3);
  let abierto = false;
  let cx = 0, cy = 0;
  for (const c of comandos) {
    switch (c.t) {
      case "M":
        out.push(`${nn(X(c.x))} ${nn(Y(c.y))} m`);
        cx = c.x; cy = c.y;
        abierto = true;
        break;
      case "L":
        out.push(`${nn(X(c.x))} ${nn(Y(c.y))} l`);
        cx = c.x; cy = c.y;
        break;
      case "C":
        out.push(`${nn(X(c.x1))} ${nn(Y(c.y1))} ${nn(X(c.x2))} ${nn(Y(c.y2))} ${nn(X(c.x))} ${nn(Y(c.y))} c`);
        cx = c.x; cy = c.y;
        break;
      case "Q": {
        // PDF no tiene cuadrática: se convierte a la cúbica exacta equivalente.
        const c1x = cx + (2 / 3) * (c.x1 - cx), c1y = cy + (2 / 3) * (c.y1 - cy);
        const c2x = c.x + (2 / 3) * (c.x1 - c.x), c2y = c.y + (2 / 3) * (c.y1 - c.y);
        out.push(`${nn(X(c1x))} ${nn(Y(c1y))} ${nn(X(c2x))} ${nn(Y(c2y))} ${nn(X(c.x))} ${nn(Y(c.y))} c`);
        cx = c.x; cy = c.y;
        break;
      }
      case "Z":
        out.push("h");
        break;
    }
  }
  return abierto ? out.join("\n") : null;
}

function construirPdf(anchoPt: number, altoPt: number, contenido: string): Uint8Array {
  const enc = new TextEncoder();
  const objetos: string[] = [];
  objetos.push("<< /Type /Catalog /Pages 2 0 R >>");
  objetos.push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  objetos.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${anchoPt.toFixed(3)} ${altoPt.toFixed(3)}] ` +
      `/Contents 4 0 R /Resources << >> >>`,
  );
  const stream = contenido;
  objetos.push(`<< /Length ${enc.encode(stream).length} >>\nstream\n${stream}\nendstream`);

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objetos.forEach((cuerpo, i) => {
    offsets.push(enc.encode(pdf).length);
    pdf += `${i + 1} 0 obj\n${cuerpo}\nendobj\n`;
  });

  const xrefPos = enc.encode(pdf).length;
  pdf += `xref\n0 ${objetos.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return enc.encode(pdf);
}

export function nombreArchivoMesaPdf(base: string, indice: number, total: number): string {
  const limpio = base.replace(/\.svg$/i, "").replace(/[^\w.-]+/g, "_").slice(0, 40) || "corte";
  return `${limpio}_mesa_${String(indice + 1).padStart(2, "0")}_de_${total}.pdf`;
}
