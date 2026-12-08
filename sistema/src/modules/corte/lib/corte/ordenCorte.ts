import { cajaDeAnillo, puntoEnPoligono } from "./geometria";
import type { Colocacion, MesaResuelta, Subtrazo } from "./tipos";

/** Los contornos interiores salen antes de que se desprenda el material que los rodea. */
export function ordenDeCorte(mesa: MesaResuelta): Colocacion[] {
  const contornos = mesa.colocaciones.flatMap((c) =>
    c.subtrazosMm.filter((s) => s.cerrado && s.tipo === "corte")
      .map((s) => ({ c, s, caja: cajaDeAnillo(s.poligono) })),
  );
  const cuenta = (p: Subtrazo, omitir: (c: Colocacion, s: Subtrazo) => boolean) => {
    const q = p.poligono[0];
    if (!q) return 0;
    return contornos.filter(({ c, s, caja }) =>
      !omitir(c, s) && q.x > caja.x && q.y > caja.y &&
      q.x < caja.x + caja.ancho && q.y < caja.y + caja.alto && puntoEnPoligono(q, s.poligono),
    ).length;
  };

  return mesa.colocaciones.map((c) => ({
    c, profundidad: Math.min(...c.subtrazosMm.map((s) => cuenta(s, (otra) => otra === c))),
  })).sort((a, b) => b.profundidad - a.profundidad).map(({ c }) => ({
    ...c,
    subtrazosMm: c.subtrazosMm.map((s) => ({ s, profundidad: cuenta(s, (otra, trazo) => otra !== c || trazo === s) }))
      .sort((a, b) => b.profundidad - a.profundidad).map(({ s }) => s),
  }));
}
