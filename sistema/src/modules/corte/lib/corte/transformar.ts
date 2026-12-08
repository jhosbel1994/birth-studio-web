import type { Rotacion, Subtrazo } from "./tipos";

export function transformarComando(c: Subtrazo["comandos"][number], escala: number, rot: Rotacion, espejo = false) {
  const ang = ((rot % 360) + 360) % 360;
  const cos = ang === 0 ? 1 : ang === 90 ? 0 : ang === 180 ? -1 : ang === 270 ? 0 : Math.cos((ang * Math.PI) / 180);
  const sin = ang === 0 ? 0 : ang === 90 ? 1 : ang === 180 ? 0 : ang === 270 ? -1 : Math.sin((ang * Math.PI) / 180);
  const r = (x: number, y: number) => {
    const px = x * escala * (espejo ? -1 : 1), py = y * escala;
    return { x: px * cos - py * sin, y: px * sin + py * cos };
  };
  switch (c.t) {
    case "M": { const p = r(c.x, c.y); return { t: "M" as const, x: p.x, y: p.y }; }
    case "L": { const p = r(c.x, c.y); return { t: "L" as const, x: p.x, y: p.y }; }
    case "C": {
      const p1 = r(c.x1, c.y1), p2 = r(c.x2, c.y2), p = r(c.x, c.y);
      return { t: "C" as const, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, x: p.x, y: p.y };
    }
    case "Q": {
      const p1 = r(c.x1, c.y1), p = r(c.x, c.y);
      return { t: "Q" as const, x1: p1.x, y1: p1.y, x: p.x, y: p.y };
    }
    case "Z": return { t: "Z" as const };
  }
}

export function desplazarComando(c: Subtrazo["comandos"][number], dx: number, dy: number) {
  switch (c.t) {
    case "M": return { t: "M" as const, x: c.x + dx, y: c.y + dy };
    case "L": return { t: "L" as const, x: c.x + dx, y: c.y + dy };
    case "C": return { t: "C" as const, x1: c.x1 + dx, y1: c.y1 + dy, x2: c.x2 + dx, y2: c.y2 + dy, x: c.x + dx, y: c.y + dy };
    case "Q": return { t: "Q" as const, x1: c.x1 + dx, y1: c.y1 + dy, x: c.x + dx, y: c.y + dy };
    case "Z": return { t: "Z" as const };
  }
}

