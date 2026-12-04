import { useState } from "react";
import { RefreshCw, Search, Package, AlertCircle, Tag, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  useProductosProveedor, useUltimaSync, useConteoProveedor, useSincronizarProveedor,
} from "./useProductosProveedor";
import { useAuth } from "@/lib/auth";
import { formatDate, formatCurrency } from "@/lib/utils";

const PROVEEDOR = "MASNET";

/**
 * Catálogo del PROVEEDOR (MASNET), separado del stock propio de FIBRACOR.
 * Muestra claramente que es stock/precio del proveedor, no propio.
 */
export function CatalogoProveedorTab() {
  const { profile } = useAuth();
  const puedeSincronizar = profile && ["Direccion", "Operaciones"].includes(profile.area);

  const [busqueda, setBusqueda] = useState("");
  const { data: productos = [], isLoading } = useProductosProveedor(busqueda, PROVEEDOR);
  const { data: ultima } = useUltimaSync(PROVEEDOR);
  const { data: total = 0 } = useConteoProveedor(PROVEEDOR);
  const sincronizar = useSincronizarProveedor();

  const handleSync = async () => {
    try {
      const r = await sincronizar.mutateAsync();
      toast.success(`Catálogo ${PROVEEDOR} actualizado: ${r.total} productos (${r.con_cambio_precio} con cambio de precio)`);
    } catch (e: any) {
      toast.error("Error al sincronizar: " + e.message);
    }
  };

  return (
    <div className="space-y-4">
      {/* Encabezado: estado de la sincronización */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-semibold">
              <Tag className="h-4 w-4 text-primary" />
              Catálogo {PROVEEDOR} (precios y stock del proveedor)
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              {total} productos cargados.{" "}
              {ultima?.fin
                ? <>Última actualización: <b>{formatDate(ultima.fin)}</b>{ultima.ok === false && <span className="text-destructive"> (con error)</span>}</>
                : "Todavía no se sincronizó."}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              Estos precios y cantidades son del proveedor, no de tu stock propio.
            </div>
          </div>
          {puedeSincronizar && (
            <Button onClick={handleSync} disabled={sincronizar.isPending} className="shrink-0">
              {sincronizar.isPending
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <RefreshCw className="h-4 w-4" />}
              Actualizar ahora
            </Button>
          )}
        </CardContent>
      </Card>

      {ultima?.ok === false && ultima?.mensaje && (
        <Card className="border-destructive">
          <CardContent className="py-3 flex items-start gap-2 text-destructive text-sm">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <div>{ultima.mensaje}</div>
          </CardContent>
        </Card>
      )}

      {/* Buscador */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder={`Buscar en el catálogo de ${PROVEEDOR} por descripción, código o marca...`}
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Resultados */}
      {busqueda.trim().length < 2 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground text-sm">
            Escribí al menos 2 letras para buscar en el catálogo del proveedor.
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Card><CardContent className="py-10 text-center text-muted-foreground">Buscando...</CardContent></Card>
      ) : productos.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground text-sm">
            Sin resultados. {total === 0 && "Todavía no hay productos sincronizados — tocá \"Actualizar ahora\"."}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {productos.map((p) => (
            <Card key={p.id}>
              <CardContent className="p-3 flex items-center gap-3">
                <Package className="h-4 w-4 text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{p.descripcion}</div>
                  <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3">
                    <span>Cód. {p.codigo_prov}</span>
                    {p.marca && <span>{p.marca}</span>}
                    <span className="inline-flex items-center gap-1">
                      <Tag className="h-3 w-3" /> {PROVEEDOR}
                    </span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  {p.precio != null && (
                    <div className="text-sm font-semibold">
                      {formatCurrency(p.precio, (p.moneda === "USD" ? "USD" : "ARS"))}
                    </div>
                  )}
                  <div className="text-[11px] text-muted-foreground">
                    Stock prov.: {p.stock_prov ?? "—"}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
