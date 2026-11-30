import { useState, useMemo, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import {
  FileText, Plus, Search, Edit, Trash2, FileDown, Loader2,
  CheckCircle, XCircle, Clock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { puedeEditarModulo } from "@/lib/permisos";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  usePresupuestos, usePresupuesto, useCambiarEstadoPresupuesto, useEliminarPresupuesto,
} from "./usePresupuestos";
import { calcularTotales } from "./calculos";
import { PresupuestoDialog } from "./PresupuestoDialog";
import { ConfirmarPresupuestoDialog } from "./ConfirmarPresupuestoDialog";
import { RemitirMaterialesDialog } from "./RemitirMaterialesDialog";
import { generarPdfPresupuesto } from "@/lib/pdf/presupuestoPdf";
import type { PresupuestoConRelaciones, EstadoPresupuesto } from "@/types/database";

const ESTADO_BADGE: Record<EstadoPresupuesto, { cls: string; icon: any }> = {
  Pendiente: { cls: "bg-warning/15 text-warning border-warning/30", icon: Clock },
  Confirmado: { cls: "bg-success/15 text-success border-success/30", icon: CheckCircle },
  Rechazado: { cls: "bg-destructive/15 text-destructive border-destructive/30", icon: XCircle },
};

export function PresupuestosPage() {
  const { profile } = useAuth();
  const puedeEditar = puedeEditarModulo(profile, "/crm/presupuestos", ["Direccion", "Comercial"]);

  const { data: presupuestos = [], isLoading } = usePresupuestos();
  const cambiarEstado = useCambiarEstadoPresupuesto();
  const eliminar = useEliminarPresupuesto();

  const [search, setSearch] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<string>("todos");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editarId, setEditarId] = useState<string | null>(null);
  const [eliminarItem, setEliminarItem] = useState<PresupuestoConRelaciones | null>(null);
  const [pdfId, setPdfId] = useState<string | null>(null);
  const [confirmarId, setConfirmarId] = useState<string | null>(null);
  const [remitirId, setRemitirId] = useState<string | null>(null);

  // Abrir un presupuesto puntual si viene ?ver=<id> o ?remitir=<id> (desde Pendientes)
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const ver = params.get("ver");
    const remitir = params.get("remitir");
    if (ver || remitir) {
      if (ver) { setEditarId(ver); setDialogOpen(true); }
      if (remitir) setRemitirId(remitir);
      const next = new URLSearchParams(params);
      next.delete("ver"); next.delete("remitir");
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const filtered = useMemo(() => {
    let r = presupuestos;
    if (filtroEstado !== "todos") r = r.filter((p) => p.estado === filtroEstado);
    if (search) {
      const s = search.toLowerCase();
      r = r.filter((p) =>
        p.presupuesto_id?.toLowerCase().includes(s) ||
        p.cliente?.nombre?.toLowerCase().includes(s));
    }
    return r;
  }, [presupuestos, filtroEstado, search]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <FileText className="h-7 w-7 text-primary" /> Presupuestos
          </h1>
          <p className="text-muted-foreground text-sm">Cotizaciones a clientes</p>
        </div>
        {puedeEditar && (
          <Button onClick={() => { setEditarId(null); setDialogOpen(true); }}>
            <Plus className="h-4 w-4 mr-1" /> Nuevo presupuesto
          </Button>
        )}
      </div>

      <div className="flex gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Buscar por código o cliente…"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={filtroEstado} onValueChange={setFiltroEstado}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los estados</SelectItem>
            <SelectItem value="Pendiente">Pendiente</SelectItem>
            <SelectItem value="Confirmado">Confirmado</SelectItem>
            <SelectItem value="Rechazado">Rechazado</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-muted-foreground">
          <FileText className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p>No hay presupuestos.</p>
        </CardContent></Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filtered.map((p) => (
            <PresupuestoCard
              key={p.id}
              presupuesto={p}
              puedeEditar={puedeEditar}
              generandoPdf={pdfId === p.id}
              onEditar={() => { setEditarId(p.id); setDialogOpen(true); }}
              onEliminar={() => setEliminarItem(p)}
              onEstado={(estado) => {
                if (estado === "Confirmado") setConfirmarId(p.id);
                else cambiarEstado.mutate({ id: p.id, estado });
              }}
              onPdf={() => { setPdfId(p.id); }}
              onRemitir={() => setRemitirId(p.id)}
            />
          ))}
        </div>
      )}

      {/* Generador de PDF (carga el detalle y descarga) */}
      {pdfId && <GenerarPdf id={pdfId} onDone={() => setPdfId(null)} />}

      <PresupuestoDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        presupuestoId={editarId}
      />

      <ConfirmarPresupuestoDialog
        open={!!confirmarId}
        onOpenChange={(o) => !o && setConfirmarId(null)}
        presupuestoId={confirmarId}
      />

      <RemitirMaterialesDialog
        open={!!remitirId}
        onOpenChange={(o) => !o && setRemitirId(null)}
        presupuestoId={remitirId}
      />

      <ConfirmDialog
        open={!!eliminarItem}
        onOpenChange={(o) => !o && setEliminarItem(null)}
        title={`¿Eliminar ${eliminarItem?.presupuesto_id}?`}
        description="El presupuesto y sus ítems se eliminan definitivamente."
        confirmText="Eliminar"
        variant="destructive"
        loading={eliminar.isPending}
        onConfirm={async () => {
          if (!eliminarItem) return;
          try {
            await eliminar.mutateAsync(eliminarItem.id);
            toast.success("Presupuesto eliminado");
            setEliminarItem(null);
          } catch (e: any) { toast.error("Error: " + e.message); }
        }}
      />
    </div>
  );
}

function PresupuestoCard({
  presupuesto: p, puedeEditar, generandoPdf, onEditar, onEliminar, onEstado, onPdf, onRemitir,
}: {
  presupuesto: PresupuestoConRelaciones;
  puedeEditar: boolean;
  generandoPdf: boolean;
  onEditar: () => void;
  onEliminar: () => void;
  onEstado: (e: EstadoPresupuesto) => void;
  onPdf: () => void;
  onRemitir: () => void;
}) {
  const badge = ESTADO_BADGE[p.estado];
  const Icon = badge.icon;

  return (
    <Card className="hover:border-primary/40 transition-colors">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold">{p.presupuesto_id}</span>
              <Badge variant="outline" className={badge.cls}>
                <Icon className="h-3 w-3 mr-1" /> {p.estado}
              </Badge>
              <Badge variant="outline">{p.moneda}</Badge>
            </div>
            <p className="text-sm mt-1">{p.cliente?.nombre ?? "—"}</p>
            <p className="text-xs text-muted-foreground">
              {formatDate(p.fecha)}{p.creador ? ` · ${p.creador.nombre}` : ""}
            </p>
          </div>
          {puedeEditar && (
            <div className="flex gap-1 shrink-0">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onEditar}>
                <Edit className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={onEliminar}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 mt-3 flex-wrap">
          <Button variant="outline" size="sm" onClick={onPdf} disabled={generandoPdf}>
            {generandoPdf ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <FileDown className="h-4 w-4 mr-1" />}
            PDF
          </Button>
          {puedeEditar && p.estado === "Pendiente" && (
            <>
              <Button variant="outline" size="sm" className="text-success border-success/30"
                onClick={() => onEstado("Confirmado")}>
                <CheckCircle className="h-4 w-4 mr-1" /> Confirmar
              </Button>
              <Button variant="outline" size="sm" className="text-destructive border-destructive/30"
                onClick={() => onEstado("Rechazado")}>
                <XCircle className="h-4 w-4 mr-1" /> Rechazar
              </Button>
            </>
          )}
          {puedeEditar && p.estado === "Confirmado" && (
            <Button variant="outline" size="sm" className="text-primary border-primary/30"
              onClick={onRemitir}>
              <FileText className="h-4 w-4 mr-1" /> Remitir
            </Button>
          )}
          {puedeEditar && p.estado !== "Pendiente" && (
            <Button variant="ghost" size="sm" onClick={() => onEstado("Pendiente")}>
              Volver a pendiente
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** Diálogo de opciones del PDF y descarga. */
function GenerarPdf({ id, onDone }: { id: string; onDone: () => void }) {
  const { data } = usePresupuesto(id);
  const [equivalencia, setEquivalencia] = useState(false);
  const [bancos, setBancos] = useState(true);
  const [mostrarStock, setMostrarStock] = useState<boolean | null>(null);
  const [generando, setGenerando] = useState(false);

  // default de stock = el guardado en el presupuesto
  const stockVal = mostrarStock ?? data?.mostrar_stock_pdf ?? false;
  const tc = data?.tc_billete ?? null;

  const descargar = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const doc = await generarPdfPresupuesto({
        presupuesto: data,
        options: { mostrarStock: stockVal, incluirEquivalencia: equivalencia, incluirBancos: bancos },
      });
      doc.save(`${data.presupuesto_id}.pdf`);
      onDone();
    } catch (e: any) {
      toast.error("Error generando PDF: " + e.message);
      setGenerando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onDone()}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-md">
        <h2 className="text-lg font-bold mb-1">PDF de {data?.presupuesto_id ?? "presupuesto"}</h2>
        <p className="text-sm text-muted-foreground mb-3">Elegí qué incluir antes de descargar.</p>
        {!data ? (
          <div className="py-6 flex justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : (
          <div className="space-y-2.5">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={stockVal}
                onChange={(e) => setMostrarStock(e.target.checked)} />
              Mostrar stock de cada ítem
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={bancos}
                onChange={(e) => setBancos(e.target.checked)} />
              Incluir datos para transferencia (Santander + Macro)
            </label>
            <label className={`flex items-center gap-2 text-sm ${!tc ? "opacity-50" : ""}`}>
              <input type="checkbox" checked={equivalencia} disabled={!tc}
                onChange={(e) => setEquivalencia(e.target.checked)} />
              Mostrar equivalencia en {data.moneda === "USD" ? "pesos" : "dólares"} (con el TC)
            </label>
            {!tc && (
              <p className="text-[11px] text-muted-foreground pl-6">
                Cargá un TC en el presupuesto para poder incluir la equivalencia.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" onClick={onDone} disabled={generando}>Cancelar</Button>
              <Button onClick={descargar} disabled={generando}>
                {generando && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                <FileDown className="h-4 w-4 mr-1" /> Descargar PDF
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
