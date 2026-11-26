import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  FileText, ShoppingCart, ScrollText, Receipt, Loader2, CheckCircle, XCircle, Clock,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/utils";
import { usePendientes, useMarcarFacturacion } from "./usePendientes";
import type { UserArea } from "@/types/database";

/** Qué categorías ve cada área. Dirección ve todo. */
function categoriasPara(area: UserArea | undefined) {
  const todas = { presupuestos: true, ocs: true, sinFirmar: true, porFacturar: true };
  switch (area) {
    case "Direccion":
      return todas;
    case "Comercial":
      return { presupuestos: true, ocs: false, sinFirmar: false, porFacturar: true };
    case "Contabilidad":
      return { presupuestos: true, ocs: true, sinFirmar: false, porFacturar: true };
    case "Operaciones":
      return { presupuestos: false, ocs: true, sinFirmar: true, porFacturar: false };
    case "Paniol":
      return { presupuestos: false, ocs: true, sinFirmar: true, porFacturar: false };
    default:
      return { presupuestos: false, ocs: false, sinFirmar: true, porFacturar: false };
  }
}

const OC_ESTADO_CLS: Record<string, string> = {
  Solicitada: "bg-warning/15 text-warning border-warning/30",
  Aprobada: "bg-primary/15 text-primary border-primary/30",
  Parcial: "bg-primary/15 text-primary border-primary/30",
};

export function PendientesPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const { data, isLoading } = usePendientes();
  const marcar = useMarcarFacturacion();

  const ver = useMemo(() => categoriasPara(profile?.area), [profile?.area]);

  if (isLoading || !data) {
    return (
      <div className="flex justify-center py-12 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  const nada =
    (!ver.presupuestos || data.presupuestos.length === 0) &&
    (!ver.ocs || data.ocs.length === 0) &&
    (!ver.sinFirmar || data.remitosSinFirmar.length === 0) &&
    (!ver.porFacturar || data.remitosPorFacturar.length === 0);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Clock className="h-6 w-6 text-primary" /> Pendientes
        </h1>
        <p className="text-muted-foreground text-sm">Lo que falta resolver, según tu área.</p>
      </div>

      {nada && (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            <CheckCircle className="h-10 w-10 mx-auto mb-2 text-success opacity-70" />
            <p>No tenés pendientes. Todo al día.</p>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Presupuestos pendientes de aprobar */}
        {ver.presupuestos && (
          <CategoriaCard
            icon={FileText}
            titulo="Presupuestos por aprobar"
            count={data.presupuestos.length}
          >
            {data.presupuestos.map((p) => (
              <FilaPendiente
                key={p.id}
                onClick={() => navigate("/crm?tab=presupuestos")}
                titulo={p.presupuesto_id}
                sub={`${p.cliente_nombre ?? "—"} · ${formatDate(p.fecha)}`}
                extra={<Badge variant="outline">{p.moneda}</Badge>}
              />
            ))}
          </CategoriaCard>
        )}

        {/* OC pendientes de ingresar */}
        {ver.ocs && (
          <CategoriaCard
            icon={ShoppingCart}
            titulo="OC por ingresar"
            count={data.ocs.length}
          >
            {data.ocs.map((c) => (
              <FilaPendiente
                key={c.id}
                onClick={() => navigate("/compras")}
                titulo={c.compra_id}
                sub={`${c.proveedor_nombre ?? "—"}${c.fecha_solicitud ? ` · ${formatDate(c.fecha_solicitud)}` : ""}`}
                extra={<Badge variant="outline" className={OC_ESTADO_CLS[c.estado] ?? ""}>{c.estado}</Badge>}
              />
            ))}
          </CategoriaCard>
        )}

        {/* Remitos sin firmar */}
        {ver.sinFirmar && (
          <CategoriaCard
            icon={ScrollText}
            titulo="Remitos sin firmar"
            count={data.remitosSinFirmar.length}
          >
            {data.remitosSinFirmar.map((r) => (
              <FilaPendiente
                key={r.id}
                onClick={() => navigate("/remitos")}
                titulo={r.remito_id}
                sub={`${r.cliente_nombre ?? "—"}${r.fecha ? ` · ${formatDate(r.fecha)}` : ""}`}
                extra={<Badge variant="outline" className="bg-warning/15 text-warning border-warning/30">Sin firmar</Badge>}
              />
            ))}
          </CategoriaCard>
        )}

        {/* Remitos firmados listos para facturar */}
        {ver.porFacturar && (
          <CategoriaCard
            icon={Receipt}
            titulo="Listos para facturar"
            count={data.remitosPorFacturar.length}
          >
            {data.remitosPorFacturar.map((r) => (
              <div key={r.id} className="rounded-lg border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() => navigate("/remitos")}
                    className="min-w-0 text-left flex-1"
                  >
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
            ))}
          </CategoriaCard>
        )}
      </div>
    </div>
  );
}

function CategoriaCard({
  icon: Icon, titulo, count, children,
}: {
  icon: any; titulo: string; count: number; children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold flex items-center gap-2">
            <Icon className="h-4 w-4 text-primary" /> {titulo}
          </h2>
          <Badge variant={count > 0 ? "default" : "outline"}>{count}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-1.5">
        {count === 0 ? (
          <p className="text-sm text-muted-foreground py-2">Nada pendiente.</p>
        ) : children}
      </CardContent>
    </Card>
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
