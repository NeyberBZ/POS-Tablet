import { useCallback, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";

export type EstadoPatron = "neutral" | "error" | "success";

interface PatronAcceso3x3Props {
  onCompletar: (secuencia: number[], clave: string) => void | Promise<void>;
  onCambio?: (secuencia: number[]) => void;
  estado?: EstadoPatron;
  bloqueado?: boolean;
  minNodos?: number;
  className?: string;
}

interface Punto {
  id: number;
  x: number;
  y: number;
}

const TAMANO_GRID = 300;
const RADIO_DETECCION = 34;

const PUNTOS: Punto[] = Array.from({ length: 9 }, (_, idx) => {
  const fila = Math.floor(idx / 3);
  const col = idx % 3;
  return {
    id: idx + 1,
    x: 50 + col * 100,
    y: 50 + fila * 100,
  };
});

const INTERMEDIOS: Record<string, number> = {
  "1-3": 2,
  "3-1": 2,
  "4-6": 5,
  "6-4": 5,
  "7-9": 8,
  "9-7": 8,
  "1-7": 4,
  "7-1": 4,
  "2-8": 5,
  "8-2": 5,
  "3-9": 6,
  "9-3": 6,
  "1-9": 5,
  "9-1": 5,
  "3-7": 5,
  "7-3": 5,
};

function obtenerIntermedio(origen: number, destino: number): number | null {
  return INTERMEDIOS[`${origen}-${destino}`] ?? null;
}

export default function PatronAcceso3x3({
  onCompletar,
  onCambio,
  estado = "neutral",
  bloqueado = false,
  minNodos = 4,
  className = "",
}: PatronAcceso3x3Props) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const secuenciaRef = useRef<number[]>([]);
  const arrastrandoRef = useRef(false);

  const [secuencia, setSecuencia] = useState<number[]>([]);
  const [arrastrando, setArrastrando] = useState(false);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);

  const mapaPuntos = useMemo(
    () => new Map(PUNTOS.map((p) => [p.id, p])),
    [],
  );

  const actualizarSecuencia = useCallback(
    (siguiente: number[]) => {
      secuenciaRef.current = siguiente;
      setSecuencia(siguiente);
      onCambio?.(siguiente);
    },
    [onCambio],
  );

  const limpiarPatron = useCallback(() => {
    arrastrandoRef.current = false;
    pointerIdRef.current = null;
    setArrastrando(false);
    setCursor(null);
    actualizarSecuencia([]);
  }, [actualizarSecuencia]);

  const convertirCoordenadas = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        x: ((clientX - rect.left) / rect.width) * TAMANO_GRID,
        y: ((clientY - rect.top) / rect.height) * TAMANO_GRID,
      };
    },
    [],
  );

  const agregarNodoSiAplica = useCallback(
    (nodoId: number) => {
      const actual = secuenciaRef.current;
      if (actual.includes(nodoId)) return;

      const siguiente = [...actual];
      const ultimo = siguiente[siguiente.length - 1];

      if (ultimo !== undefined) {
        const intermedio = obtenerIntermedio(ultimo, nodoId);
        if (intermedio && !siguiente.includes(intermedio)) {
          siguiente.push(intermedio);
        }
      }

      siguiente.push(nodoId);
      actualizarSecuencia(siguiente);
    },
    [actualizarSecuencia],
  );

  const detectarNodoEnPunto = useCallback((x: number, y: number) => {
    for (const punto of PUNTOS) {
      const dist = Math.hypot(punto.x - x, punto.y - y);
      if (dist <= RADIO_DETECCION) {
        return punto.id;
      }
    }
    return null;
  }, []);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (bloqueado) return;
    e.preventDefault();

    const coords = convertirCoordenadas(e.clientX, e.clientY);
    if (!coords) return;

    svgRef.current?.setPointerCapture(e.pointerId);
    pointerIdRef.current = e.pointerId;
    arrastrandoRef.current = true;
    setArrastrando(true);
    setCursor(coords);

    const nodoInicial = detectarNodoEnPunto(coords.x, coords.y);
    if (nodoInicial !== null) {
      actualizarSecuencia([nodoInicial]);
    } else {
      actualizarSecuencia([]);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!arrastrandoRef.current || pointerIdRef.current !== e.pointerId || bloqueado) {
      return;
    }
    const coords = convertirCoordenadas(e.clientX, e.clientY);
    if (!coords) return;

    setCursor(coords);
    const nodo = detectarNodoEnPunto(coords.x, coords.y);
    if (nodo !== null) {
      agregarNodoSiAplica(nodo);
    }
  };

  const finalizarGesto = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!arrastrandoRef.current) return;
    if (
      pointerIdRef.current !== null &&
      svgRef.current?.hasPointerCapture(pointerIdRef.current)
    ) {
      svgRef.current.releasePointerCapture(pointerIdRef.current);
    }

    arrastrandoRef.current = false;
    pointerIdRef.current = null;
    setArrastrando(false);
    setCursor(null);

    const final = secuenciaRef.current;
    if (final.length === 0) return;

    if (final.length < minNodos) {
      onCompletar(final, "");
      return;
    }

    void onCompletar(final, final.join("-"));
  };

  const colorTrazo =
    estado === "error"
      ? "#e11d48"
      : estado === "success"
        ? "#059669"
        : "#1c273a";

  const ultimoPunto =
    secuencia.length > 0
      ? mapaPuntos.get(secuencia[secuencia.length - 1])
      : undefined;

  return (
    <div className={`space-y-2.5 select-none ${className}`}>
      <div className="rounded-[28px] bg-white/90 border border-white shadow-xs p-4 flex items-center justify-center">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${TAMANO_GRID} ${TAMANO_GRID}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finalizarGesto}
          onPointerCancel={finalizarGesto}
          role="group"
          aria-label="Patrón de acceso 3 por 3"
          className={`w-full max-w-[270px] aspect-square touch-none ${
            bloqueado ? "opacity-50 cursor-not-allowed" : "cursor-crosshair"
          }`}
        >
          {/* Líneas entre nodos seleccionados */}
          {secuencia.length > 1 &&
            secuencia.slice(0, -1).map((idActual, idx) => {
              const p1 = mapaPuntos.get(idActual);
              const p2 = mapaPuntos.get(secuencia[idx + 1]);
              if (!p1 || !p2) return null;
              return (
                <line
                  key={`line-${idActual}-${secuencia[idx + 1]}`}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={colorTrazo}
                  strokeWidth={6}
                  strokeLinecap="round"
                  strokeOpacity={0.85}
                />
              );
            })}

          {/* Segmento activo hacia el dedo/cursor */}
          {arrastrando && ultimoPunto && cursor && (
            <line
              x1={ultimoPunto.x}
              y1={ultimoPunto.y}
              x2={cursor.x}
              y2={cursor.y}
              stroke={colorTrazo}
              strokeWidth={5}
              strokeLinecap="round"
              strokeOpacity={0.45}
              strokeDasharray="6 6"
            />
          )}

          {/* 9 nodos del patrón */}
          {PUNTOS.map((punto, idx) => {
            const orden = secuencia.indexOf(punto.id);
            const activo = orden !== -1;

            return (
              <g key={punto.id} transform={`translate(${punto.x}, ${punto.y})`}>
                {/* Área táctil invisible */}
                <circle r={RADIO_DETECCION} fill="transparent" />

                {/* Halo exterior cuando está activo */}
                {activo && (
                  <circle
                    r={22}
                    fill={colorTrazo}
                    fillOpacity={0.14}
                  />
                )}

                {/* Anillo base */}
                <circle
                  r={14}
                  fill="#ffffff"
                  stroke={activo ? colorTrazo : "#cbd5e1"}
                  strokeWidth={activo ? 3 : 2}
                />

                {/* Centro */}
                <circle
                  r={activo ? 6 : 4.5}
                  fill={activo ? colorTrazo : "#64748b"}
                />

                {/* Orden discreto para accesibilidad/depuración */}
                {activo && (
                  <text
                    y={-26}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill={colorTrazo}
                  >
                    {idx === 0 && orden === 0 ? orden + 1 : orden + 1}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex items-center justify-between px-1 text-[11px] text-slate-500">
        <span>
          {secuencia.length === 0
            ? `Arrastra al menos ${minNodos} puntos`
            : `${secuencia.length} punto(s) conectados`}
        </span>

        <button
          type="button"
          disabled={bloqueado || secuencia.length === 0}
          onClick={limpiarPatron}
          className="inline-flex items-center gap-1 font-semibold text-[#2f4364] hover:underline disabled:opacity-40"
        >
          <RotateCcw className="w-3 h-3" strokeWidth={1.8} />
          Limpiar
        </button>
      </div>
    </div>
  );
}