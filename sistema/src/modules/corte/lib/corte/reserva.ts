import { RESGUARDO_MM } from "./precision";
import type { Caja, Mesa, MesaResuelta, OpcionesNesting, ReservaPlancha } from "./tipos";

/** Rectángulo físico que se conserva completo como sobrante. */
export function mitadReservada({ ancho, alto }: Mesa, reserva?: ReservaPlancha): Caja | undefined {
  if (reserva === "abajo") return { x: 0, y: alto / 2, ancho, alto: alto / 2 };
  if (reserva === "derecha") return { x: ancho / 2, y: 0, ancho: ancho / 2, alto };
}

/** Tamaño físico del rectángulo donde se permite colocar piezas. */
export function zonaDeCorte(mesa: Mesa, reserva?: ReservaPlancha): Mesa | undefined {
  if (reserva === "abajo") return { ancho: mesa.ancho, alto: mesa.alto / 2 };
  if (reserva === "derecha") return { ancho: mesa.ancho / 2, alto: mesa.alto };
  if (reserva) {
    if (!(reserva.ancho > 0 && reserva.ancho <= mesa.ancho && reserva.alto > 0 && reserva.alto <= mesa.alto)) {
      throw new Error("El ancho y alto del recuadro deben ser mayores que cero y caber en la mesa.");
    }
    return reserva;
  }
}

export function utilesDeMesa({ mesa, margen, separacion, reservaPlancha }: OpcionesNesting): Mesa {
  const zona = zonaDeCorte(mesa, reservaPlancha) ?? mesa;
  const limiteX = zona.ancho < mesa.ancho ? zona.ancho - separacion : mesa.ancho;
  const limiteY = zona.alto < mesa.alto ? zona.alto - separacion : mesa.alto;
  return {
    ancho: Math.min(mesa.ancho - margen, limiteX) - margen,
    alto: Math.min(mesa.alto - margen, limiteY) - margen,
  };
}

/** Caja que contiene el corte y mayor franja recta libre dentro del material. */
export function resumenRecuadro({ colocaciones }: MesaResuelta, material: Mesa, separacion: number) {
  if (!colocaciones.length) return;
  let derecha = 0, abajo = 0;
  for (const { caja } of colocaciones) {
    derecha = Math.max(derecha, caja.x + caja.ancho);
    abajo = Math.max(abajo, caja.y + caja.alto);
  }
  const holgura = separacion + RESGUARDO_MM;
  const bloque = {
    ancho: Math.min(material.ancho, Math.ceil(derecha + holgura)),
    alto: Math.min(material.alto, Math.ceil(abajo + holgura)),
  };
  const derechaLibre = { x: bloque.ancho, y: 0, ancho: material.ancho - bloque.ancho, alto: material.alto };
  const abajoLibre = { x: 0, y: bloque.alto, ancho: material.ancho, alto: material.alto - bloque.alto };
  const libre = derechaLibre.ancho * derechaLibre.alto > abajoLibre.ancho * abajoLibre.alto ? derechaLibre : abajoLibre;
  return { bloque, libre };
}
