// ─── MÓDULO DE CORTE (anidado real por contornos) ───────────────────────────
// Tipos compartidos por el motor de corte. Todo el motor es geometría pura en
// milímetros: no depende de React, del DOM ni del navegador, para poder probarlo
// con Vitest en Node y reutilizarlo en servidor o cliente.
//
// Diferencia con `lib/pricing/nesting.ts`: aquel empaqueta CAJAS rectangulares
// para ESTIMAR planchas y precio. Este módulo distribuye las piezas por su
// CONTORNO real, conserva su geometría vectorial y exporta un SVG por mesa listo
// para revisar antes de enviarlo al software del láser.

/** Punto en milímetros (espacio de la mesa). */
export type Punto = { x: number; y: number };

/** Anillo poligonal cerrado (lista de vértices, sin repetir el primero al final). */
export type Anillo = Punto[];

/** Caja envolvente en mm. */
export type Caja = { x: number; y: number; ancho: number; alto: number };

/**
 * Comando de trazado ya normalizado a coordenadas ABSOLUTAS en el espacio de la
 * pieza (unidades originales del SVG). Se conserva para reconstruir el trazado
 * exacto en la exportación, sin perder curvas.
 */
export type ComandoAbs =
  | { t: "M"; x: number; y: number }
  | { t: "L"; x: number; y: number }
  | { t: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { t: "Q"; x1: number; y1: number; x: number; y: number }
  | { t: "Z" };

/** Tipo de proceso del trazo: corte (negro) o grabado (rojo). */
export type TipoTrazo = "corte" | "grabado";

/**
 * Un subtrazado de una pieza: sus comandos absolutos (para exportar con curvas
 * intactas) y su polilínea aplanada (para calcular colisiones). Un carácter
 * hueco como la "O" produce dos anillos (exterior + interior).
 */
export type Subtrazo = {
  comandos: ComandoAbs[];
  poligono: Anillo;
  cerrado: boolean;
  /** corte = línea de corte (negro) · grabado = línea interior (rojo). */
  tipo: TipoTrazo;
};

/**
 * Pieza detectada en el SVG de origen. Sus coordenadas están en el espacio de
 * usuario del SVG (unidades originales); el motor las escala a mm con el factor
 * mmPorUnidad calculado a partir de la plancha de origen.
 */
export type PiezaCorte = {
  id: string;
  etiqueta: string;
  /** Subtrazos que forman la pieza (una unidad indivisible: se mueve completa). */
  subtrazos: Subtrazo[];
  /** Origen del grupo del archivo, si la pieza vino de un <g> (para trazabilidad). */
  grupoId?: string;
  /** Advertencias propias de la pieza (p. ej. texto vivo dentro del grupo). */
  bloqueos: BloqueoPieza[];
};

/** Motivo por el que una pieza no puede exportarse tal cual. */
export type BloqueoPieza = {
  tipo: "texto-vivo" | "sin-geometria" | "geometria-no-soportada";
  detalle: string;
  /** Fuente involucrada, cuando el bloqueo es por texto sin convertir a curvas. */
  fuente?: string;
};

/** Resultado del análisis de un SVG de origen. */
export type AnalisisCorte = {
  piezas: PiezaCorte[];
  viewBox: Caja | null;
  /** El SVG define el lienzo solo con viewBox, sin ancho ni alto explícitos. */
  lienzoResponsivo: boolean;
  exportadoPorIllustrator?: boolean;
  dimensionesMm?: Mesa;
  /** Orientación detectada de la plancha de origen. */
  orientacion: "horizontal" | "vertical" | "desconocida";
  /** Textos vivos (no convertidos a curvas) encontrados, con su fuente. */
  textosVivos: { texto: string; fuente: string }[];
  advertencias: string[];
};

/** Dimensiones de una mesa de corte, en mm. */
export type Mesa = { ancho: number; alto: number };

/** Una mitad libre o las medidas del recuadro de corte en la esquina superior izquierda. */
export type ReservaPlancha = "abajo" | "derecha" | Mesa;

/** Rotación permitida al anidar, en grados (0–359). Puede ser cualquier ángulo:
 *  con 0/90/180/270 el corte respeta ejes; con ángulos libres (p. ej. cada 15°)
 *  las piezas se interlazan más y se aprovecha mejor la plancha. */
export type Rotacion = number;

/** Opciones del anidado. */
export type OpcionesNesting = {
  mesa: Mesa;
  /** Separación mínima entre piezas y contra el borde útil, en mm. */
  separacion: number;
  /** Margen interior de la mesa (zona no utilizable del borde), en mm. */
  margen: number;
  /** Rotaciones que el motor puede aplicar a cada pieza. */
  rotaciones: Rotacion[];
  reservaPlancha?: ReservaPlancha;
  /** Concentrar el corte por contornos dentro de la zona disponible. */
  compacto?: boolean;
  giroLibre?: boolean;
  espejar?: boolean;
  /** Tolerancia de aplanado de curvas, en mm (documentada). */
  tolerancia?: number;
  /** Presupuesto de tiempo del optimizador, en ms. Más = más denso y más lento. */
  presupuestoMs?: number;
};

/** Colocación concreta de una pieza en una mesa. */
export type Colocacion = {
  piezaId: string;
  etiqueta: string;
  /** Traslación aplicada (mm) tras rotar respecto al origen de la mesa. */
  dx: number;
  dy: number;
  rot: Rotacion;
  espejo?: boolean;
  /** Pieza cuyo hueco contiene este contorno, cuando existe. */
  dentroDe?: string;
  /** Subtrazos ya escalados a mm y transformados a la posición final. */
  subtrazosMm: Subtrazo[];
  /** Caja envolvente final en la mesa (mm). */
  caja: Caja;
};

/** Una mesa resuelta con sus piezas colocadas. */
export type MesaResuelta = {
  indice: number;
  mesa: Mesa;
  colocaciones: Colocacion[];
  /** Aprovechamiento = área de piezas / área útil de la mesa (0..1). */
  aprovechamiento: number;
};

/** Resultado completo del anidado. */
export type ResultadoNesting = {
  mesas: MesaResuelta[];
  /** Piezas que no caben en la mesa elegida (más grandes que el área útil). */
  noCaben: { piezaId: string; etiqueta: string; ancho: number; alto: number }[];
  opciones: OpcionesNesting;
};
