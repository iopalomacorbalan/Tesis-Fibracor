import { useState, useMemo } from "react";
import { Search, Package, PenLine, X } from "lucide-react";
import { Input } from "@/components/ui/input";

export interface ProductoOpcion {
  value: string;        // id del inventario
  label: string;        // descripción
  searchText?: string;  // SKU / serie / código, buscable
  hint?: string;        // ej "10 disp."
}

interface Props {
  options: ProductoOpcion[];
  onSelect: (value: string) => void;
  onManual?: () => void;        // si se provee, muestra botón "ítem manual"
  placeholder?: string;
  autoFocus?: boolean;
}

/**
 * Buscador de productos con resultados EN EL FLUJO (no un dropdown flotante).
 * Así nunca se recorta dentro de un diálogo con overflow, ni en web ni en
 * mobile. Pensado para ir fijo arriba de la lista de ítems cargados.
 */
export function BuscadorProductos({
  options, onSelect, onManual, placeholder = "Buscar producto por nombre o código…", autoFocus,
}: Props) {
  const [query, setQuery] = useState("");

  const filtrados = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return options
      .filter(o => `${o.label} ${o.searchText ?? ""}`.toLowerCase().includes(q))
      .slice(0, 30);
  }, [query, options]);

  const elegir = (value: string) => {
    onSelect(value);
    setQuery(""); // limpiar para seguir cargando
  };

  return (
    <div className="rounded-lg border bg-secondary/20 p-2 space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            autoFocus={autoFocus}
            className="pl-8 pr-8 h-10"
            placeholder={placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {onManual && (
          <button type="button" onClick={onManual}
            className="h-10 px-3 shrink-0 rounded-md border bg-background text-sm flex items-center gap-1 text-muted-foreground hover:text-primary hover:border-primary/40">
            <PenLine className="h-4 w-4" /> <span className="hidden sm:inline">Manual</span>
          </button>
        )}
      </div>

      {/* Resultados EN EL FLUJO (no flotante) */}
      {query.trim() !== "" && (
        <div className="rounded-md border bg-background max-h-56 overflow-y-auto divide-y">
          {filtrados.length === 0 ? (
            <div className="px-3 py-4 text-center text-sm text-muted-foreground">
              Sin resultados para “{query}”.
              {onManual && <> Podés cargarlo como <button type="button" onClick={onManual} className="text-primary underline">ítem manual</button>.</>}
            </div>
          ) : filtrados.map(o => (
            <button key={o.value} type="button" onClick={() => elegir(o.value)}
              className="w-full px-3 py-2.5 text-left hover:bg-accent transition-colors flex items-center gap-2">
              <Package className="h-4 w-4 text-primary shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm truncate">{o.label}</div>
                {o.searchText && <div className="text-xs text-muted-foreground truncate">{o.searchText}</div>}
              </div>
              {o.hint && <span className="text-xs text-muted-foreground shrink-0">{o.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
