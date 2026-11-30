import { useState } from "react";
import { Wrench, Plus, Edit, Loader2, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { formatCurrency } from "@/lib/utils";
import { useServicios, useGuardarServicio, useToggleServicio, type ServicioInput } from "./useServicios";
import type { Servicio } from "@/types/database";

const AREAS_EDITAN = ["Direccion", "Comercial", "Contabilidad"];

export function ServiciosPage() {
  const { profile } = useAuth();
  const puedeEditar = profile && AREAS_EDITAN.includes(profile.area);
  const { data: servicios = [], isLoading } = useServicios(false); // todos (activos e inactivos)
  const toggle = useToggleServicio();

  const [editar, setEditar] = useState<Servicio | null>(null);
  const [nuevoOpen, setNuevoOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Wrench className="h-6 w-6 text-primary" /> Servicios / Mano de obra
          </h1>
          <p className="text-muted-foreground text-sm">Catálogo para armar presupuestos (fusión, certificación, etc.).</p>
        </div>
        {puedeEditar && (
          <Button onClick={() => setNuevoOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> Nuevo servicio
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : servicios.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-muted-foreground">
          <Wrench className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p>No hay servicios cargados.</p>
        </CardContent></Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {servicios.map((s) => (
            <Card key={s.id} className={s.activo ? "" : "opacity-60"}>
              <CardContent className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold">{s.nombre}</div>
                    <div className="text-xs text-muted-foreground">
                      {s.unidad}{s.precio_sugerido > 0 ? ` · sug. ${formatCurrency(s.precio_sugerido, "ARS")}` : ""}
                    </div>
                    {s.descripcion && <div className="text-xs text-muted-foreground mt-1">{s.descripcion}</div>}
                    {!s.activo && <Badge variant="outline" className="mt-1">Inactivo</Badge>}
                  </div>
                  {puedeEditar && (
                    <div className="flex gap-1 shrink-0">
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditar(s)}>
                        <Edit className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8"
                        onClick={async () => {
                          try { await toggle.mutateAsync({ id: s.id, activo: !s.activo }); }
                          catch (e: any) { toast.error("Error: " + e.message); }
                        }}>
                        {s.activo ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {(nuevoOpen || editar) && (
        <ServicioDialog
          servicio={editar}
          onClose={() => { setNuevoOpen(false); setEditar(null); }}
        />
      )}
    </div>
  );
}

function ServicioDialog({ servicio, onClose }: { servicio: Servicio | null; onClose: () => void }) {
  const guardar = useGuardarServicio();
  const [form, setForm] = useState<ServicioInput>({
    nombre: servicio?.nombre ?? "",
    descripcion: servicio?.descripcion ?? "",
    unidad: servicio?.unidad ?? "ud.",
    precio_sugerido: servicio?.precio_sugerido ?? 0,
  });

  const submit = async () => {
    if (!form.nombre.trim()) { toast.error("Poné un nombre"); return; }
    try {
      await guardar.mutateAsync({ id: servicio?.id, datos: { ...form, nombre: form.nombre.trim() } });
      toast.success(servicio ? "Servicio actualizado" : "Servicio creado");
      onClose();
    } catch (e: any) { toast.error("Error: " + e.message); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-md">
        <h2 className="text-lg font-bold mb-3">{servicio ? "Editar servicio" : "Nuevo servicio"}</h2>
        <div className="space-y-3">
          <div>
            <Label>Nombre *</Label>
            <Input value={form.nombre} placeholder="Ej: Fusión de fibra óptica"
              onChange={(e) => setForm(f => ({ ...f, nombre: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Unidad</Label>
              <Input value={form.unidad ?? ""} placeholder="fusión, hs, ud."
                onChange={(e) => setForm(f => ({ ...f, unidad: e.target.value }))} />
            </div>
            <div>
              <Label>Precio sugerido</Label>
              <Input type="number" value={form.precio_sugerido ?? 0}
                onChange={(e) => setForm(f => ({ ...f, precio_sugerido: Number(e.target.value) || 0 }))} />
            </div>
          </div>
          <div>
            <Label>Descripción (opcional)</Label>
            <Input value={form.descripcion ?? ""} placeholder="Detalle del servicio"
              onChange={(e) => setForm(f => ({ ...f, descripcion: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t">
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button onClick={submit} disabled={guardar.isPending}>
              {guardar.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              Guardar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
