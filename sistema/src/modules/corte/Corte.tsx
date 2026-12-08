import { useEffect, useMemo, useRef, useState } from "react";
import { Upload, AlertTriangle, Download, Info, CheckCircle2, XCircle, Scissors } from "lucide-react";
import { Icon } from "./ui/icon";
import { cn } from "./lib/cn";
import { comandosAPath } from "./lib/corte/svgPath";
import type { RespuestaCorte } from "./corte.worker";
import {
  exportarMesaSvg,
  exportarMesaDxf,
  exportarMesaPdf,
  nombreArchivoMesa,
  nombreArchivoMesaDxf,
  nombreArchivoMesaPdf,
  MESAS_CORTE_MM,
  SEPARACION_DEFAULT_MM,
  MARGEN_DEFAULT_MM,
  PLANCHA_ORIGEN_MM,
  mitadReservada,
  resumenRecuadro,
  zonaDeCorte,
  type ReservaPlancha,
  type ResultadoCorte,
  type ModoInterpretacion,
  type Rotacion,
  type Mesa,
  type MesaResuelta,
} from "./lib/corte";

// Paleta funcional y sobria para distinguir piezas en la previsualización.
const COLORES_PIEZA = [
  "#0878F5", "#1E7F4F", "#A86A12", "#5B6170", "#7A4FB5",
  "#B8322A", "#0E7490", "#8A6D1E", "#3B5BA5", "#4B7A3A",
];

type Distribucion = "abajo" | "derecha" | "recuadro";
const OPCIONES_RESERVA: { valor: Distribucion | undefined; etiqueta: string }[] = [
  { valor: undefined, etiqueta: "Automático compacto" },
  { valor: "abajo", etiqueta: "Mitad inferior" },
  { valor: "derecha", etiqueta: "Mitad derecha" },
  { valor: "recuadro", etiqueta: "Recuadro a medida" },
];

type ModoEscala = "plancha" | "alto-letra";
type GiroPreset = "ejes" | "cuatro" | "cada45" | "libre";

// Conjuntos de ángulos de rotación permitidos al anidar. Más ángulos = piezas
// más interlazadas y mejor aprovechamiento, a cambio de más tiempo de cálculo.
const ANGULOS: Record<GiroPreset, Rotacion[]> = {
  ejes: [0, 90],
  cuatro: [0, 90, 180, 270],
  cada45: [0, 45, 90, 135, 180, 225, 270, 315],
  libre: Array.from({ length: 24 }, (_, i) => i * 15),
};
const GIRO_LABEL: Record<GiroPreset, string> = {
  ejes: "Ejes (0/90)",
  cuatro: "4 giros",
  cada45: "Cada 45°",
  libre: "360° (ajuste fino)",
};

export function Corte() {
  const [archivo, setArchivo] = useState<{ texto: string; nombre: string; mesaReferencia: Mesa } | null>(null);
  const svgTexto = archivo?.texto;
  const nombreArchivo = archivo?.nombre;
  const [error, setError] = useState("");

  const [modo, setModo] = useState<ModoInterpretacion>("contornos");
  const [modoEscala, setModoEscala] = useState<ModoEscala>("plancha");
  const [altoLetraCm, setAltoLetraCm] = useState("");
  const [planchaOrigen, setPlanchaOrigen] = useState<Mesa>();
  const [mesa, setMesa] = useState({ ancho: 600, alto: 900 });
  const [distribucion, setDistribucion] = useState<Distribucion>();
  const [recuadro, setRecuadro] = useState<Mesa>();
  const reservaPlancha = useMemo<ReservaPlancha | undefined>(() => {
    if (distribucion !== "recuadro") return distribucion;
    return recuadro ?? { ancho: Math.max(1, Math.floor(mesa.ancho * 0.3)), alto: mesa.alto };
  }, [distribucion, recuadro, mesa]);
  const recuadroActivo = typeof reservaPlancha === "object" ? reservaPlancha : undefined;
  const [separacion, setSeparacion] = useState(SEPARACION_DEFAULT_MM);
  const [margen, setMargen] = useState(MARGEN_DEFAULT_MM);
  const [copias, setCopias] = useState(1);
  const [giros, setGiros] = useState<GiroPreset>("libre");
  const [espejar, setEspejar] = useState(false);
  const rotaciones: Rotacion[] = ANGULOS[giros];

  const [resultado, setResultado] = useState<ResultadoCorte | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [intento, setIntento] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cargaActual = useRef(0);
  const planchaDetectada = resultado?.escala.planchaDetectada;
  const planchaMostrada = planchaOrigen ?? planchaDetectada ??
    (resultado?.escala.proporcionValida ? PLANCHA_ORIGEN_MM : undefined);

  const esPreset = MESAS_CORTE_MM.some((m) => m.ancho === mesa.ancho && m.alto === mesa.alto);

  async function cargarArchivo(file: File | undefined) {
    if (!file) return;
    const carga = ++cargaActual.current;
    setError("");
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (ext === "cdr" || ext === "ai") {
      setError(
        `Los archivos .${ext} no se leen en el navegador. Expórtalo a SVG desde ${
          ext === "cdr" ? "CorelDRAW (Archivo → Exportar → SVG)" : "Illustrator (Exportar como → SVG)"
        } y súbelo.`,
      );
      return;
    }
    if (ext !== "svg") {
      setError("Formato no soportado. Sube un archivo .svg.");
      return;
    }
    try {
      const texto = await file.text();
      if (carga !== cargaActual.current) return;
      if (archivo) setPlanchaOrigen(undefined);
      setResultado(null);
      setArchivo({ texto, nombre: file.name, mesaReferencia: mesa });
    } catch {
      if (carga === cargaActual.current) setError("No se pudo leer el archivo SVG.");
    }
  }

  useEffect(() => {
    if (!archivo) return;
    const { texto, mesaReferencia } = archivo;
    let worker: Worker | undefined;
    setCalculando(true);
    setError("");

    const fallar = (mensaje: string) => {
      setError(mensaje);
      setResultado(null);
      setCalculando(false);
      worker?.terminate();
    };
    const tiempo = setTimeout(() => {
      try {
        worker = new Worker(new URL("./corte.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = ({ data }: MessageEvent<RespuestaCorte>) => {
          if ("error" in data) {
            fallar(data.error);
            return;
          }
          setResultado(data.resultado);
          setCalculando(false);
          worker?.terminate();
        };
        worker.onerror = () => fallar("No se pudo iniciar el cálculo de corte. Vuelve a intentarlo.");
        worker.postMessage({
          texto,
          opciones: {
            modo, escala: modoEscala, planchaOrigen, mesaReferencia,
            altoLetraMm: (parseFloat(altoLetraCm) || 0) * 10,
            mesa, reservaPlancha, separacion, margen, copias, rotaciones, giroLibre: giros === "libre", espejar,
          },
        });
      } catch {
        fallar("No se pudo iniciar el cálculo de corte. Vuelve a intentarlo.");
      }
    }, 300);

    return () => {
      clearTimeout(tiempo);
      worker?.terminate();
    };
  }, [archivo, modo, modoEscala, altoLetraCm, planchaOrigen, mesa, reservaPlancha, separacion, margen, copias, rotaciones, giros, espejar, intento]);

  function recalcular() {
    setIntento((n) => n + 1);
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    void cargarArchivo(e.dataTransfer.files?.[0]);
  }

  const totalMesas = resultado?.resultado.mesas.length ?? 1;

  function descargarMesa(m: MesaResuelta, formato: Formato) {
    if (!resultado?.reporte.puedeExportar) return;
    const base = nombreArchivo || "corte";
    if (formato === "svg" || formato === "svg-recuadro") {
      const nombre = nombreArchivoMesa(base, m.indice, totalMesas);
      const opciones = resultado.resultado.opciones;
      const zona = zonaDeCorte(m.mesa, opciones.reservaPlancha) ?? m.mesa;
      const guiaRecuadro = formato === "svg-recuadro"
        ? typeof opciones.reservaPlancha === "string" ? zona : resumenRecuadro(m, zona, opciones.separacion)?.bloque
        : undefined;
      descargar(exportarMesaSvg(m, { guiaRecuadro }),
        guiaRecuadro ? nombre.replace(/\.svg$/, "_guia.svg") : nombre, "image/svg+xml");
    } else if (formato === "dxf") {
      descargar(exportarMesaDxf(m), nombreArchivoMesaDxf(base, m.indice, totalMesas), "application/dxf");
    } else {
      descargar(exportarMesaPdf(m), nombreArchivoMesaPdf(base, m.indice, totalMesas), "application/pdf");
    }
  }

  function descargarTodas(formato: Formato) {
    if (!resultado) return;
    resultado.resultado.mesas.forEach((m, i) => setTimeout(() => descargarMesa(m, formato), i * 150));
  }

  const pill = (activo: boolean) =>
    cn(
      "rounded-full px-3 py-1.5 text-sm transition-colors",
      activo ? "bg-azul text-white" : "border border-borde text-grafito hover:bg-white",
    );

  const rep = resultado?.reporte;
  const errores = rep?.hallazgos.filter((h) => h.severidad === "error") ?? [];
  const advertencias = rep?.hallazgos.filter((h) => h.severidad === "advertencia") ?? [];
  const textosVivos = resultado?.analisis.textosVivos ?? [];
  const fuentesFaltantes = Array.from(new Set(textosVivos.map((t) => t.fuente)));

  return (
    <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
      {/* ══ PANEL IZQUIERDO — siempre visible ══ */}
      <aside className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
        {/* Archivo */}
        <Panel titulo="Archivo">
          <div
            onDrop={onDrop}
            onDragOver={(e) => e.preventDefault()}
            onClick={() => inputRef.current?.click()}
            className="cursor-pointer rounded-lg border-2 border-dashed border-borde p-4 text-center transition-colors hover:border-azul"
          >
            <Icon icon={Upload} size={20} className="mx-auto mb-1.5 text-gris-nodo" />
            <p className="text-xs text-texto-2">
              {nombreArchivo || "Arrastra el .svg o haz clic para elegir"}
            </p>
            <p className="mt-1 text-[11px] text-gris-nodo">
              Exporta el SVG con la mesa de trabajo completa de Illustrator.
            </p>
            <input ref={inputRef} type="file" accept=".svg" className="hidden" onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              void cargarArchivo(file);
            }} />
          </div>
          {error && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-corte-error/30 bg-corte-error/10 px-2.5 py-2 text-xs text-corte-error">
              <Icon icon={AlertTriangle} size={13} className="mt-0.5 shrink-0" /> {error}
            </p>
          )}
        </Panel>

        {modoEscala === "plancha" && (
          <Panel titulo="Plancha de origen (mm)">
            <p className="mb-2 text-xs text-texto-2">
              {planchaDetectada && !planchaOrigen
                ? `Detectada en el SVG: ${planchaDetectada.ancho} × ${planchaDetectada.alto} mm.`
                : "Si no se detecta la medida, ingresa el ancho y alto de la mesa de trabajo del archivo."}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Campo
                label="Ancho de origen (mm)"
                value={planchaMostrada?.ancho || ""}
                onChange={(ancho) => setPlanchaOrigen({ ancho, alto: planchaMostrada?.alto ?? 0 })}
                min={1}
                step={0.1}
              />
              <Campo
                label="Alto de origen (mm)"
                value={planchaMostrada?.alto || ""}
                onChange={(alto) => setPlanchaOrigen({ ancho: planchaMostrada?.ancho ?? 0, alto })}
                min={1}
                step={0.1}
              />
            </div>
            {planchaOrigen && (
              <button type="button" onClick={() => setPlanchaOrigen(undefined)} className="self-start text-xs text-azul hover:underline">
                Detectar automáticamente
              </button>
            )}
          </Panel>
        )}

        {/* Área de trabajo */}
        <Panel titulo="Mesa del láser (mm)">
          <div className="flex flex-wrap gap-1.5">
            {MESAS_CORTE_MM.map((m) => (
              <button
                key={m.etiqueta}
                type="button"
                onClick={() => setMesa({ ancho: m.ancho, alto: m.alto })}
                className={pill(mesa.ancho === m.ancho && mesa.alto === m.alto)}
              >
                {m.etiqueta}
              </button>
            ))}
            <span className={pill(!esPreset)}>Personalizada</span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="number"
              min={1}
              value={mesa.ancho}
              onChange={(e) => setMesa((m) => ({ ...m, ancho: parseFloat(e.target.value) || m.ancho }))}
              className="h-9 w-full rounded-lg border border-borde bg-white px-2 text-sm tabular-nums text-grafito focus:border-azul focus:outline-none"
              aria-label="Ancho de mesa"
            />
            <span className="text-gris-nodo">×</span>
            <input
              type="number"
              min={1}
              value={mesa.alto}
              onChange={(e) => setMesa((m) => ({ ...m, alto: parseFloat(e.target.value) || m.alto }))}
              className="h-9 w-full rounded-lg border border-borde bg-white px-2 text-sm tabular-nums text-grafito focus:border-azul focus:outline-none"
              aria-label="Alto de mesa"
            />
            <span className="text-xs text-texto-2">mm</span>
          </div>
          <Sub titulo="Distribución en la plancha">
            {OPCIONES_RESERVA.map(({ valor, etiqueta }) => (
              <button key={etiqueta} type="button" onClick={() => setDistribucion(valor)}
                aria-pressed={distribucion === valor} className={pill(distribucion === valor)}>
                {etiqueta}
              </button>
            ))}
          </Sub>
          {recuadroActivo && (
            <div className="grid grid-cols-2 gap-2">
              <Campo label="Ancho del recuadro (mm)" value={recuadroActivo.ancho || ""} min={0.1} step={0.1}
                onChange={(ancho) => setRecuadro({ ...recuadroActivo, ancho })} />
              <Campo label="Alto del recuadro (mm)" value={recuadroActivo.alto || ""} min={0.1} step={0.1}
                onChange={(alto) => setRecuadro({ ...recuadroActivo, alto })} />
            </div>
          )}
        </Panel>

        {/* Ajustes */}
        <Panel titulo="Ajustes">
          <Sub titulo="Interpretar piezas">
            <button type="button" onClick={() => setModo("contornos")} className={pill(modo === "contornos")}>Cada contorno</button>
            <button type="button" onClick={() => setModo("grupos")} className={pill(modo === "grupos")}>Grupos del archivo</button>
          </Sub>

          <Sub titulo="Escala física">
            <button type="button" onClick={() => setModoEscala("plancha")} className={pill(modoEscala === "plancha")}>Plancha de origen</button>
            <button type="button" onClick={() => setModoEscala("alto-letra")} className={pill(modoEscala === "alto-letra")}>Alto de letra</button>
            {modoEscala === "alto-letra" && (
              <input
                type="number"
                min={0}
                value={altoLetraCm}
                onChange={(e) => setAltoLetraCm(e.target.value)}
                placeholder="Alto real (cm)"
                className="mt-1 h-9 w-full rounded-lg border border-borde bg-white px-2 text-sm tabular-nums text-grafito focus:border-azul focus:outline-none"
              />
            )}
          </Sub>

          <div className="grid grid-cols-2 gap-3">
            <Campo label="Separación mínima (mm)" value={separacion} onChange={setSeparacion} min={0.1} step={0.1} />
            <Campo label="Margen mesa (mm)" value={margen} onChange={setMargen} min={0} step={0.5} />
            <Campo label="Copias por pieza" value={copias} onChange={(v) => setCopias(Math.max(1, Math.floor(v)))} min={1} step={1} />
          </div>

          <Sub titulo="Giros permitidos">
            {(Object.keys(ANGULOS) as GiroPreset[]).map((g) => (
              <button key={g} type="button" onClick={() => setGiros(g)} className={pill(giros === g)}>
                {GIRO_LABEL[g]}
              </button>
            ))}
          </Sub>

          <label className="flex items-center gap-2 text-sm text-grafito">
            <input type="checkbox" checked={espejar} onChange={(e) => setEspejar(e.target.checked)} className="accent-azul" />
            Permitir espejo
          </label>

          <button
            type="button"
            onClick={recalcular}
            disabled={calculando || !svgTexto}
            className="mt-1 flex items-center justify-center gap-2 rounded-full bg-azul px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-azul-hover disabled:opacity-40"
          >
            <Icon icon={Scissors} size={15} className="text-white" />
            {calculando ? "Calculando anidado…" : svgTexto ? "Recalcular anidado" : "Sube un SVG"}
          </button>
        </Panel>
      </aside>

      {/* ══ COLUMNA DERECHA — lienzo / resultados ══ */}
      <section className="flex min-w-0 flex-col gap-4">
        {!svgTexto && !calculando && (
          <div className="grid min-h-[420px] place-items-center rounded-xl border border-dashed border-borde bg-superficie/40 text-center">
            <div className="max-w-sm px-6">
              <Icon icon={Scissors} size={28} className="mx-auto mb-3 text-gris-nodo" />
              <p className="text-sm font-medium text-grafito">Sube un diseño para anidarlo</p>
              <p className="mt-1 text-xs text-texto-2">
                Ajusta la mesa y los parámetros en el panel de la izquierda. Al subir el SVG se reorganizan los
                contornos en las mesas del láser conservando su tamaño físico real.
              </p>
            </div>
          </div>
        )}

        {calculando && (
          <div className="grid min-h-[420px] place-items-center rounded-xl border border-borde bg-white text-sm text-texto-2">
            Calculando el anidado por contornos…
          </div>
        )}

        {resultado && !calculando && (
          <>
            {/* Origen detectado */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-borde bg-white p-4">
              <div className="flex items-center gap-2 rounded-lg border border-borde bg-superficie/40 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(svgTexto!)}`}
                  alt="Diseño de origen"
                  className="max-h-24 w-auto object-contain"
                />
              </div>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-texto-2">
                <dt>Orientación</dt>
                <dd className="text-right font-medium text-grafito">{resultado.escala.orientacion}</dd>
                <dt>Escala física</dt>
                <dd className="text-right font-medium text-grafito">
                  {resultado.mmPorUnidad > 0 ? `${resultado.mmPorUnidad.toFixed(4)} mm/u` : "sin determinar"}
                </dd>
                <dt>Piezas detectadas</dt>
                <dd className="text-right font-medium text-grafito">
                  {resultado.analisis.piezas.filter((p) => p.subtrazos.length > 0).length}
                </dd>
                <dt>Texto vivo</dt>
                <dd className="text-right font-medium text-grafito">{textosVivos.length}</dd>
              </dl>
            </div>

            {/* Fuentes / texto que requiere intervención */}
            {fuentesFaltantes.length > 0 && (
              <div className="rounded-xl border border-amber-400/50 bg-amber-50 p-4">
                <p className="flex items-center gap-2 text-sm font-medium text-amber-800">
                  <Icon icon={AlertTriangle} size={16} /> Texto sin convertir a curvas — requiere intervención
                </p>
                <p className="mt-1 text-xs text-amber-700">
                  Estas piezas de texto NO se cortan ni se exportan (no se omiten en silencio). Conviértelas a
                  contornos en el diseño (Corel: Ctrl+Q · Illustrator: Objeto → Convertir en contorno) o carga la
                  fuente exacta. Fuente(s): <b>{fuentesFaltantes.join(", ")}</b>.
                </p>
                <ul className="mt-2 flex flex-col gap-0.5 text-xs text-amber-800">
                  {textosVivos.slice(0, 10).map((t, i) => (
                    <li key={i}>“{t.texto}” <span className="text-amber-600">— {t.fuente}</span></li>
                  ))}
                  {textosVivos.length > 10 && <li>… y {textosVivos.length - 10} más</li>}
                </ul>
              </div>
            )}

            <ResultadoNesting
              resultado={resultado}
              planchaOrigen={planchaOrigen}
              modoEscala={modoEscala}
              margen={margen}
              errores={errores}
              advertencias={advertencias}
              onDescargarMesa={descargarMesa}
              onDescargarTodas={descargarTodas}
              hayGrabado={resultado.resultado.mesas.some((m) =>
                m.colocaciones.some((c) => c.subtrazosMm.some((s) => s.tipo === "grabado")),
              )}
            />
          </>
        )}
      </section>
    </div>
  );
}

function Panel({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-borde bg-superficie/40 p-4">
      <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-texto-2">{titulo}</p>
      <div className="flex flex-col gap-3">{children}</div>
    </div>
  );
}

function Sub({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-texto-2">{titulo}</p>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function Campo({
  label,
  value,
  onChange,
  min,
  step,
}: {
  label: string;
  value: number | "";
  onChange: (v: number) => void;
  min: number;
  step?: number;
}) {
  return (
    <label>
      <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-texto-2">{label}</span>
      <input
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
        className="h-9 w-full rounded-lg border border-borde bg-white px-2 text-sm tabular-nums text-grafito focus:border-azul focus:outline-none"
      />
    </label>
  );
}

type Formato = "svg" | "dxf" | "pdf" | "svg-recuadro";

function ResultadoNesting({
  resultado,
  planchaOrigen,
  modoEscala,
  margen,
  errores,
  advertencias,
  onDescargarMesa,
  onDescargarTodas,
  hayGrabado,
}: {
  resultado: ResultadoCorte;
  planchaOrigen?: Mesa;
  modoEscala: ModoEscala;
  margen: number;
  errores: { mensaje: string }[];
  advertencias: { mensaje: string }[];
  onDescargarMesa: (m: MesaResuelta, f: Formato) => void;
  onDescargarTodas: (f: Formato) => void;
  hayGrabado: boolean;
}) {
  const { resultado: res, reporte } = resultado;
  const totalColocadas = res.mesas.reduce((s, m) => s + m.colocaciones.length, 0);

  if (resultado.mmPorUnidad <= 0) {
    return (
      <div className="rounded-xl border border-corte-error/30 bg-corte-error/10 p-4 text-sm text-corte-error">
        <p className="flex items-center gap-2 font-medium">
          <Icon icon={XCircle} size={16} /> No se pudo determinar la escala física.
        </p>
        <p className="mt-1 text-xs">
          {modoEscala === "alto-letra"
            ? "Indica el alto real de la letra más alta en centímetros."
            : resultado.analisis.viewBox
              ? planchaOrigen && planchaOrigen.ancho > 0 && planchaOrigen.alto > 0
                ? `La proporción del SVG no coincide con ${planchaOrigen.ancho} × ${planchaOrigen.alto} mm. Comprueba las medidas de la mesa de trabajo del archivo.`
                : "Ingresa las medidas del archivo en Plancha de origen o usa el alto real de la letra más alta."
              : "El SVG no trae un lienzo utilizable. Expórtalo usando la mesa de trabajo completa."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Resumen */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-borde bg-white p-4">
        <Dato etiqueta="Mesas" valor={String(res.mesas.length)} />
        <Dato etiqueta="Piezas colocadas" valor={String(totalColocadas)} />
        <Dato etiqueta="No caben" valor={String(res.noCaben.length)} alerta={res.noCaben.length > 0} />
        <Dato
          etiqueta="Aprovechamiento medio"
          valor={
            res.mesas.length
              ? `${Math.round((res.mesas.reduce((s, m) => s + m.aprovechamiento, 0) / res.mesas.length) * 100)}%`
              : "—"
          }
        />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {reporte.puedeExportar ? (
            <span className="flex items-center gap-1.5 text-sm text-ok"><Icon icon={CheckCircle2} size={16} /> Listo para exportar</span>
          ) : (
            <span className="flex items-center gap-1.5 text-sm text-corte-error"><Icon icon={XCircle} size={16} /> Exportación bloqueada</span>
          )}
          <span className="text-xs text-texto-2">Descargar todas:</span>
          {(["svg", "dxf", "pdf"] as Formato[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onDescargarTodas(f)}
              disabled={!reporte.puedeExportar || res.mesas.length === 0}
              className="flex items-center gap-1.5 rounded-full bg-grafito px-3 py-2 text-xs font-medium uppercase text-white transition-colors hover:bg-azul disabled:opacity-40"
            >
              <Icon icon={Download} size={14} className="text-white" /> {f}
            </button>
          ))}
        </div>
      </div>

      {/* Leyenda de capas */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-texto-2">
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-4 rounded-sm border border-grafito bg-transparent" /> Corte (negro)</span>
        {hayGrabado && (
          <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-4 rounded-sm border" style={{ borderColor: "#e11", background: "#e111" }} /> Grabado (rojo)</span>
        )}
        <span>· El grabado viaja con su pieza · Exporta en SVG, DXF y PDF a tamaño real.</span>
      </div>

      {/* Hallazgos */}
      {(errores.length > 0 || advertencias.length > 0) && (
        <div className="flex flex-col gap-2">
          {errores.map((h, i) => (
            <p key={`e${i}`} className="flex items-start gap-1.5 rounded-lg border border-corte-error/30 bg-corte-error/10 px-3 py-2 text-xs text-corte-error">
              <Icon icon={XCircle} size={14} className="mt-0.5 shrink-0" /> {h.mensaje}
            </p>
          ))}
          {advertencias.map((h, i) => (
            <p key={`a${i}`} className="flex items-start gap-1.5 rounded-lg border border-borde bg-superficie px-3 py-2 text-xs text-texto-2">
              <Icon icon={Info} size={14} className="mt-0.5 shrink-0" /> {h.mensaje}
            </p>
          ))}
        </div>
      )}

      {/* Aviso de compatibilidad */}
      <p className="flex items-start gap-1.5 rounded-lg border border-borde bg-superficie/60 px-3 py-2 text-xs text-texto-2">
        <Icon icon={Info} size={14} className="mt-0.5 shrink-0" />
        Los SVG salen en milímetros reales, con las piezas exactamente como en esta vista previa y sin texto
        editable. La compatibilidad final (capas de corte vs. grabado, unidades, velocidades) depende del
        software/controlador del láser: revisa el archivo antes de cortar.
      </p>

      {res.opciones.reservaPlancha && res.mesas.length > 1 && (
        <p className="text-sm text-texto-2">
          Se usaron {res.mesas.length} mesas para respetar
          {typeof res.opciones.reservaPlancha === "object" ? " el recuadro en cada una." : " la mitad libre en cada una."}
        </p>
      )}

      {/* Previsualización: UNA mesa por fila (vista grande de cada tamaño) */}
      <div className="flex flex-col gap-4">
        {res.mesas.map((m) => (
          <VistaMesa key={m.indice} mesa={m} margen={margen} puedeExportar={reporte.puedeExportar}
            reservaPlancha={res.opciones.reservaPlancha} separacion={res.opciones.separacion}
            onDescargar={(f) => onDescargarMesa(m, f)} />
        ))}
      </div>
    </div>
  );
}

function Dato({ etiqueta, valor, alerta }: { etiqueta: string; valor: string; alerta?: boolean }) {
  return (
    <div>
      <p className="text-xs text-texto-2">{etiqueta}</p>
      <p className={cn("text-lg font-semibold tabular-nums", alerta ? "text-corte-error" : "text-grafito")}>{valor}</p>
    </div>
  );
}

function VistaMesa({ mesa, margen, puedeExportar, reservaPlancha, separacion, onDescargar }: {
  mesa: MesaResuelta;
  margen: number;
  puedeExportar: boolean;
  reservaPlancha?: ReservaPlancha;
  separacion: number;
  onDescargar: (f: Formato) => void;
}) {
  const { ancho, alto } = mesa.mesa;
  const trazo = Math.max(0.6, ancho / 500);
  const reserva = mitadReservada(mesa.mesa, reservaPlancha);
  const material = zonaDeCorte(mesa.mesa, reservaPlancha) ?? mesa.mesa;
  const aMedida = typeof reservaPlancha === "object";
  const resumen = resumenRecuadro(mesa, material, separacion);
  const sobrante = resumen?.libre;
  const haySobrante = sobrante && sobrante.ancho > 0 && sobrante.alto > 0;
  const enHuecos = mesa.colocaciones.filter((c) => c.dentroDe).length;
  const espejadas = mesa.colocaciones.filter((c) => c.espejo).length;
  return (
    <div className="flex flex-col rounded-xl border border-borde bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-semibold text-grafito">
          Mesa {mesa.indice + 1} <span className="font-normal text-texto-2">· {ancho}×{alto} mm</span>
        </p>
        <div className="flex items-center gap-3">
          <span className="text-xs text-texto-2">
            {mesa.colocaciones.length} pieza(s) · aprovechamiento {Math.round(mesa.aprovechamiento * 100)}%
            {enHuecos > 0 && ` · ${enHuecos} en huecos`}
            {espejadas > 0 && ` · ${espejadas} en espejo`}
          </span>
          <div className="flex items-center gap-1.5">
            {(["svg", "dxf", "pdf"] as Formato[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => onDescargar(f)}
                disabled={!puedeExportar}
                className="flex items-center gap-1 rounded-full border border-borde px-2.5 py-1.5 text-xs font-medium uppercase text-grafito transition-colors hover:border-azul hover:text-azul disabled:opacity-40"
              >
                <Icon icon={Download} size={13} /> {f}
              </button>
            ))}
          </div>
        </div>
      </div>
      {reserva ? (
        <p className="mb-2 text-xs font-medium text-texto-2">
          Media plancha reservada de {reserva.ancho} × {reserva.alto} mm
        </p>
      ) : resumen && (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-texto-2">
          {aMedida && <p>Material disponible de {material.ancho} × {material.alto} mm</p>}
          <p className="font-semibold text-grafito">Bloque de corte de {resumen.bloque.ancho} × {resumen.bloque.alto} mm</p>
          {haySobrante && <p>Sobrante recto de {sobrante.ancho} × {sobrante.alto} mm</p>}
        </div>
      )}
      {resumen && (
        <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
          <button type="button" disabled={!puedeExportar} onClick={() => onDescargar("svg-recuadro")}
            className="flex items-center gap-1 rounded-full border border-borde px-2.5 py-1.5 text-xs font-medium text-grafito hover:border-azul disabled:opacity-40">
            <Icon icon={Download} size={13} /> SVG con recuadro
          </button>
          <span className="text-xs text-texto-2">Guía para Illustrator · Usa el SVG normal para el láser.</span>
        </div>
      )}
      <div className="rounded-lg border border-borde bg-superficie/40 p-2">
        <svg
          viewBox={`0 0 ${ancho} ${alto}`}
          className="mx-auto block h-auto w-full"
          style={{ maxHeight: 520, aspectRatio: `${ancho} / ${alto}` }}
          preserveAspectRatio="xMidYMid meet"
        >
          <rect x={0} y={0} width={ancho} height={alto} fill="#ffffff" stroke="#E1E3E8" strokeWidth={Math.max(0.5, ancho / 600)} />
          {margen > 0 && (
            <rect
              x={margen}
              y={margen}
              width={ancho - 2 * margen}
              height={alto - 2 * margen}
              fill="none"
              stroke="#E1E3E8"
              strokeDasharray={`${ancho / 120} ${ancho / 120}`}
              strokeWidth={Math.max(0.4, ancho / 900)}
            />
          )}
          {reserva && (
            <g aria-hidden="true">
              <rect x={reserva.x} y={reserva.y} width={reserva.ancho} height={reserva.alto}
                fill="#0878F5" fillOpacity={0.07} />
              <line x1={reserva.x} y1={reserva.y}
                x2={reservaPlancha === "abajo" ? ancho : reserva.x}
                y2={reservaPlancha === "derecha" ? alto : reserva.y}
                stroke="#0878F5" strokeWidth={trazo} strokeDasharray={`${trazo * 5} ${trazo * 4}`} />
              <text x={reserva.x + reserva.ancho / 2} y={reserva.y + reserva.alto / 2}
                textAnchor="middle" dominantBaseline="middle" fontSize={ancho / 35} fill="#5B6170">
                Mitad reservada
              </text>
            </g>
          )}
          {!reserva && resumen && (
            <g aria-hidden="true">
              {haySobrante && <rect x={sobrante.x} y={sobrante.y} width={sobrante.ancho} height={sobrante.alto}
                fill="#1E7F4F" fillOpacity={0.07} />}
              {aMedida && <rect x={0} y={0} width={material.ancho} height={material.alto}
                fill="none" stroke="#858994" strokeWidth={trazo * 0.7} strokeDasharray={`${trazo * 5} ${trazo * 4}`} />}
              <rect x={0} y={0} width={resumen.bloque.ancho} height={resumen.bloque.alto}
                fill="none" stroke="#0878F5" strokeWidth={trazo} />
            </g>
          )}
          {mesa.colocaciones.map((c, i) => {
            const color = COLORES_PIEZA[i % COLORES_PIEZA.length];
            const dCorte = c.subtrazosMm.filter((s) => s.tipo === "corte").map((s) => comandosAPath(s.comandos)).join(" ");
            const dGrabado = c.subtrazosMm.filter((s) => s.tipo === "grabado").map((s) => comandosAPath(s.comandos)).join(" ");
            return (
              <g key={c.piezaId}>
                {dCorte && <path d={dCorte} fill={color} fillOpacity={0.14} stroke={color} strokeWidth={trazo} />}
                {dGrabado && <path d={dGrabado} fill="none" stroke="#e11d1d" strokeWidth={trazo} />}
                <title>
                  {c.etiqueta} · {(c.caja.ancho / 10).toFixed(1)}×{(c.caja.alto / 10).toFixed(1)} cm{c.rot ? ` · ${c.rot}°` : ""}{c.espejo ? " · Espejo" : ""}{c.dentroDe ? " · Dentro de un hueco" : ""}
                </title>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function descargar(contenido: string | Uint8Array, nombre: string, mime: string) {
  const blob = new Blob([contenido as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
