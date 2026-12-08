import { procesarCorte, type ParametrosCorte, type ResultadoCorte } from "./lib/corte";

type EntradaCorte = { texto: string; opciones: ParametrosCorte };
export type RespuestaCorte = { resultado: ResultadoCorte } | { error: string };

self.onmessage = ({ data }: MessageEvent<EntradaCorte>) => {
  let respuesta: RespuestaCorte;
  try {
    respuesta = { resultado: procesarCorte(data.texto, data.opciones) };
  } catch (error) {
    respuesta = { error: error instanceof Error ? error.message : "No se pudo procesar el SVG." };
  }
  self.postMessage(respuesta);
};
