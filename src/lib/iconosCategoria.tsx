import {
  LayoutGrid,
  Tag,
  CupSoda,
  Coffee,
  UtensilsCrossed,
  Cookie,
  Milk,
  Sparkles,
  Package,
  Candy,
  Wine,
  Sandwich,
  type LucideIcon,
} from "lucide-react";

const MAPA_ICONOS_POR_NOMBRE: Record<string, LucideIcon> = {
  layoutgrid: LayoutGrid,
  tag: Tag,
  cupsoda: CupSoda,
  coffee: Coffee,
  utensilscrossed: UtensilsCrossed,
  cookie: Cookie,
  milk: Milk,
  sparkles: Sparkles,
  package: Package,
  candy: Candy,
  wine: Wine,
  sandwich: Sandwich,
};

function normalizarClave(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function obtenerIconoCategoria(
  categoria: string,
  iconoNombre?: string | null,
): LucideIcon {
  if (iconoNombre && iconoNombre.trim().length > 0) {
    const porNombre = MAPA_ICONOS_POR_NOMBRE[normalizarClave(iconoNombre)];
    if (porNombre) return porNombre;
  }

  const clave = normalizarClave(categoria);

  if (clave === "todas" || clave === "todos") return LayoutGrid;
  if (clave === "general") return Package;

  if (
    clave.includes("bebida") ||
    clave.includes("gaseosa") ||
    clave.includes("refresco") ||
    clave.includes("jugo") ||
    clave.includes("agua")
  ) {
    return CupSoda;
  }

  if (
    clave.includes("cafe") ||
    clave.includes("cafeteria") ||
    clave.includes("te")
  ) {
    return Coffee;
  }

  if (
    clave.includes("licor") ||
    clave.includes("cerveza") ||
    clave.includes("vino")
  ) {
    return Wine;
  }

  if (
    clave.includes("comida") ||
    clave.includes("plato") ||
    clave.includes("menu") ||
    clave.includes("almuerzo") ||
    clave.includes("restaurante")
  ) {
    return UtensilsCrossed;
  }

  if (
    clave.includes("pan") ||
    clave.includes("snack") ||
    clave.includes("bocad")
  ) {
    return Sandwich;
  }

  if (
    clave.includes("galleta") ||
    clave.includes("postre") ||
    clave.includes("pastel")
  ) {
    return Cookie;
  }

  if (
    clave.includes("dulce") ||
    clave.includes("golosina") ||
    clave.includes("caramelo")
  ) {
    return Candy;
  }

  if (
    clave.includes("lacteo") ||
    clave.includes("leche") ||
    clave.includes("queso")
  ) {
    return Milk;
  }

  if (
    clave.includes("limpieza") ||
    clave.includes("hogar") ||
    clave.includes("cuidado")
  ) {
    return Sparkles;
  }

  return Tag;
}

export function IconoCategoria({
  categoria,
  iconoNombre,
  className = "w-3.5 h-3.5",
}: {
  categoria: string;
  iconoNombre?: string | null;
  className?: string;
}) {
  const Icono = obtenerIconoCategoria(categoria, iconoNombre);
  return <Icono className={className} strokeWidth={1.7} />;
}