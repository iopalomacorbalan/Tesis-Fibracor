import { useMemo, useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  FileText, ShoppingCart, ScrollText, Receipt, Loader2, CheckCircle, XCircle, Clock, Package,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { formatDate, cn } from "@/lib/utils";
import { usePendientes, useMarcarFacturacion } from "./usePendientes";
import type { UserArea } from "@/types/database";

type CatKey = "presupuestos" | "ocs" | "porEntregar" | "sinFirmar" | "porFacturar";

/** Qué categorías ve cada área. Dirección ve todo. */
function categoriasPara(area: UserArea | undefined): Record<CatKey, boolean> {
  switch (area) {
    case "Direccion":
      return { presupuestos: true, ocs: true, porEntregar: true, sinFirmar: true, porFacturar: true };
    case "Comercial":
      return { presupuestos: true, ocs: false, porEntregar: true, sinFirmar: false, porFacturar: true };
    case "Contabilidad":
      return { presupuestos: true, ocs: true, porEntregar: false, sinFirmar: false, porFacturar: true };
    case "Operaciones":
      return { presupuestos: false, ocs: true, porEntregar: true, sinFirmar: true, porFacturar: false };
    case "Paniol":
      return { presupuestos: false, ocs: true, porEntregar: true, sinFirmar: true, porFacturar: false };
    default:
      return { presupuestos: false, ocs: false, porEntregar: false, sinFirmar: true, porFacturar: false };
  }
}

const OC_ESTADO_CLS: Record<string, string> = {
  Solicitada: "bg-warning/15 text-warning border-warning/30",
  Aprobada: "bg-primary/15 text-primary border-primary/30",
  Parcial: "bg-primary/15 text-primary border-primary/30",
};

const CAT_META: Record<CatKey, { label: string; icon: any }> = {
  presupuestos: { label: "Presupuestos por aprobar", icon: FileText },
  ocs: { label: "OC por ingresar", icon: ShoppingCart },
  porEntregar: { label: "Material por entregar", icon: Package },
  sinFirmar: { label: "Remitos sin firmar", icon: ScrollText },
  porFacturar: { label: "Listos para facturar", icon: Receipt },
};

export function PendientesPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const { data, isLoading } = usePendientes();
  const marcar = useMarcarFacturacion();

  const ver = useMemo(() => categoriasPara(profile?.area), [profile?.area]);

  const counts: Record<CatKey, number> = {
    presupuestos: data?.presupuestos.length ?? 0,
    ocs: data?.ocs.length ?? 0,
    porEntregar: data?.porEntregar.length ?? 0,
    sinFirmar: data?.remitosSinFirmar.length ?? 0,
    porFacturar: data?.remitosPorFacturar.length ?? 0,
  };

  // categorías visibles para esta área, en orden
  const visibles = (Object.keys(CAT_META) as CatKey[]).filter((k) => ver[k]);

  // categoría seleccionada: arranca en la primera que tenga pendientes, o la primera visible
  const [sel, setSel] = useState<CatKey | null>(null);
  useEffect(() => {
    if (sel && visibles.includes(sel)) return;
    const conPend = visibles.find((k) => counts[k] > 0);
    setSel(conPend ?? visibles[0] ?? null);
  }, [data, profile?.area]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading || !data) {
    return (
      <div className="flex justify-center py-12 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (visibles.length === 0) {
    return (
      <Card><CardContent className="py-10 text-center text-muted-foreground">
        <p>No hay pendientes para tu área.</p>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Clock className="h-6 w-6 text-primary" /> Pendientes
        </h1>
        <p className="text-muted-foreground text-sm">Elegí qué querés revisar.</p>
      </div>

      {/* Barra de navegación de categorías, cada una con su contador */}
      <div className="flex gap-2 flex-wrap">
        {visibles.map((k) => {
          const { label, icon: Icon } = CAT_META[k];
          const n = counts[k];
          const activo = sel === k;
          return (
            <button
              key={k}
              onClick={() => setSel(k)}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors",
                activo
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card hover:border-primary/40 text-foreground",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
              <span className={cn(
                "ml-1 min-w-5 h-5 px-1.5 rounded-full text-xs font-semibold flex items-center justify-center",
                activo
                  ? "bg-primary-foreground/20"
                  : n > 0 ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
              )}>
                {n}
              </span>
            </button>
          );
        })}
      </div>

      {/* Lista de la categoría seleccionada */}
      <Card>
        <CardContent className="p-3 sm:p-4 space-y-1.5">
          {sel === "presupuestos" && (
            counts.presupuestos === 0 ? <Vacio /> :
            data.presupuestos.map((p) => (
              <FilaPendiente
                key={p.id}
                onClick={() => navigate(`/crm?tab=presupuestos&ver=${p.id}`)}
                titulo={p.presupuesto_id}
                sub={`${p.cliente_nombre ?? "—"} · ${formatDate(p.fecha)}`}
                extra={<Badge variant="outline">{p.moneda}</Badge>}
              />
            ))
          )}

          {sel === "ocs" && (
            counts.ocs === 0 ? <Vacio /> :
            data.ocs.map((c) => (
              <FilaPendiente
                key={c.id}
                onClick={() => navigate(`/compras?oc=${c.id}`)}
                titulo={c.compra_id}
                sub={`${c.proveedor_nombre ?? "—"}${c.fecha_solicitud ? ` · ${formatDate(c.fecha_solicitud)}` : ""}`}
                extra={<Badge variant="outline" className={OC_ESTADO_CLS[c.estado] ?? ""}>{c.estado}</Badge>}
              />
            ))
          )}

          {sel === "porEntregar" && (
            counts.porEntregar === 0 ? <Vacio /> :
            data.porEntregar.map((p) => (
              <FilaPendiente
                key={p.id}
                onClick={() => navigate(`/crm?tab=presupuestos&remitir=${p.id}`)}
                titulo={p.presupuesto_id}
                sub={`${p.cliente_nombre ?? "—"} · ${p.pendientes} material(es) sin remitir`}
                extra={
                  p.conStock > 0
                    ? <Badge variant="outline" className="bg-success/15 text-success border-success/30">{p.conStock} con stock</Badge>
                    : <Badge variant="outline" className="bg-warning/15 text-warning border-warning/30">sin stock</Badge>
                }
              />
            ))
          )}

          {sel === "sinFirmar" && (
            counts.sinFirmar === 0 ? <Vacio /> :
            data.remitosSinFirmar.map((r) => (
              <FilaPendiente
                key={r.id}
                onClick={() => navigate(`/remitos?remito=${r.id}`)}
                titulo={r.remito_id}
                sub={`${r.cliente_nombre ?? "—"}${r.fecha ? ` · ${formatDate(r.fecha)}` : ""}`}
                extra={<Badge variant="outline" className="bg-warning/15 text-warning border-warning/30">Sin firmar</Badge>}
              />
            ))
          )}

          {sel === "porFacturar" && (
            counts.porFacturar === 0 ? <Vacio /> :
            data.remitosPorFacturar.map((r) => (
              <div key={r.id} className="rounded-lg border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button onClick={() => navigate(`/remitos?remito=${r.id}`)} className="min-w-0 text-left flex-1">
                    <div className="font-semibold text-sm">{r.remito_id}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {r.cliente_nombre ?? "—"}{r.fecha ? ` · ${formatDate(r.fecha)}` : ""}
                    </div>
                  </button>
                  <Badge variant="outline" className="bg-success/15 text-success border-success/30 shrink-0">
                    <CheckCircle className="h-3 w-3 mr-1" /> Firmado
                  </Badge>
                </div>
                <div className="flex gap-1.5 mt-2">
                  <Button
                    variant="outline" size="sm" className="h-7 text-xs"
                    disabled={marcar.isPending}
                    onClick={async () => {
                      try {
                        await marcar.mutateAsync({ remitoId: r.id, estado: "facturado" });
                        toast.success(`${r.remito_id} marcado como facturado`);
                      } catch (e: any) { toast.error("Error: " + e.message); }
                    }}
                  >
                    <Receipt className="h-3.5 w-3.5 mr-1" /> Facturado
                  </Button>
                  <Button
                    variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground"
                    disabled={marcar.isPending}
                    onClick={async () => {
                      try {
                        await marcar.mutateAsync({ remitoId: r.id, estado: "no_requiere" });
                        toast.success(`${r.remito_id}: no requiere factura`);
                      } catch (e: any) { toast.error("Error: " + e.message); }
                    }}
                  >
                    <XCircle className="h-3.5 w-3.5 mr-1" /> No requiere
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Vacio() {
  return (
    <div className="py-8 text-center text-muted-foreground">
      <CheckCircle className="h-8 w-8 mx-auto mb-2 text-success opacity-60" />
      <p className="text-sm">Nada pendiente en esta categoría.</p>
    </div>
  );
}

function FilaPendiente({
  titulo, sub, extra, onClick,
}: {
  titulo: string; sub: string; extra?: React.ReactNode; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full text-left flex items-center justify-between gap-2 rounded-lg border p-2.5 hover:border-primary/50 transition-colors"
    >
      <div className="min-w-0">
        <div className="font-semibold text-sm">{titulo}</div>
        <div className="text-xs text-muted-foreground truncate">{sub}</div>
      </div>
      {extra && <div className="shrink-0">{extra}</div>}
    </button>
  );
}
