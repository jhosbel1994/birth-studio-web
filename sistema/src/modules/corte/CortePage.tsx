import { Corte } from "./Corte";
import "./corte.css";

export default function CortePage() {
  return (
    <div className="birth-corte">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <div>
          <h1>Corte (anidado real)</h1>
          <p className="mt-1 text-base text-texto-2">
            Reorganiza los contornos del diseño en las mesas del láser conservando su tamaño físico y exporta un SVG por mesa
          </p>
        </div>
        <div className="corte-card bg-white p-5">
          <Corte />
        </div>
      </div>
    </div>
  );
}
