import { useState } from "react";
import {
  Banknote,
  Smartphone,
  CreditCard,
  Wallet,
  QrCode,
  type LucideIcon,
} from "lucide-react";

export type MetodoPago =
  | "efectivo"
  | "yape"
  | "plin"
  | "tarjeta"
  | "dale"
  | "sip";

export interface ConfigMetodoPago {
  id: MetodoPago;
  label: string;
  src: string;
  fallbackIcon: LucideIcon;
  esFoto?: boolean;
}

export const METODOS_PAGO: ConfigMetodoPago[] = [
  {
    id: "efectivo",
    label: "Efectivo",
    src: "/pagos/efectivo.svg",
    fallbackIcon: Banknote,
    esFoto: false,
  },
  {
    id: "yape",
    label: "Yape",
    src: "/pagos/yape.png",
    fallbackIcon: Smartphone,
    esFoto: false,
  },
  {
    id: "plin",
    label: "Plin",
    src: "/pagos/plin.png",
    fallbackIcon: Smartphone,
    esFoto: false,
  },
  {
    id: "tarjeta",
    label: "Tarjeta",
    src: "/pagos/tarjeta.svg",
    fallbackIcon: CreditCard,
    esFoto: false,
  },
  {
    id: "dale",
    label: "Dale",
    src: "/pagos/dale.jpg",
    fallbackIcon: Wallet,
    esFoto: true,
  },
  {
    id: "sip",
    label: "SIP",
    src: "/pagos/sip.jpg",
    fallbackIcon: QrCode,
    esFoto: true,
  },
];

export function obtenerEtiquetaMetodo(metodo?: string | null): string {
  const limpio = (metodo ?? "").trim().toLowerCase();
  const encontrado = METODOS_PAGO.find((m) => m.id === limpio);
  if (encontrado) return encontrado.label;
  return (metodo ?? "").replace("_", "/").toUpperCase();
}

export function IconoMetodoPago({
  metodo,
  className = "w-6 h-6",
}: {
  metodo: MetodoPago | string;
  className?: string;
}) {
  const [errorImagen, setErrorImagen] = useState(false);
  const limpio = (metodo ?? "").trim().toLowerCase();
  const config = METODOS_PAGO.find((m) => m.id === limpio) ?? METODOS_PAGO[0];
  const FallbackIcon = config.fallbackIcon;

  if (!errorImagen && config.src) {
    return (
      <img
        src={config.src}
        alt={config.label}
        loading="lazy"
        decoding="async"
        onError={() => setErrorImagen(true)}
        className={`${className} rounded-lg shrink-0 ${
          config.esFoto ? "object-cover" : "object-contain"
        }`}
      />
    );
  }

  return <FallbackIcon className={className} strokeWidth={1.6} />;
}
