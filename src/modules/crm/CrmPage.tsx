import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Users } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClientesList } from "./clientes/ClientesList";
import { ProveedoresList } from "./proveedores/ProveedoresList";
import { PresupuestosPage } from "@/modules/presupuestos/PresupuestosPage";
import { PendientesPage } from "@/modules/pendientes/PendientesPage";
import { usePendientes } from "@/modules/pendientes/usePendientes";
import { ServiciosPage } from "@/modules/servicios/ServiciosPage";
import { useAuth } from "@/lib/auth";

export default function CrmPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "clientes";
  const { data: pend } = usePendientes();
  const { profile } = useAuth();
  const verServicios = profile && ["Direccion", "Comercial", "Contabilidad"].includes(profile.area);

  // contador visible para el badge (según lo que el área ve se afina en la página;
  // acá mostramos el total general como aviso)
  const totalPend = useMemo(() => {
    if (!pend) return 0;
    return pend.presupuestos.length + pend.ocs.length +
      pend.remitosSinFirmar.length + pend.remitosPorFacturar.length;
  }, [pend]);

  const setTab = (t: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", t);
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-3">
          <Users className="h-8 w-8 text-primary" />
          CRM
        </h1>
        <p className="text-muted-foreground mt-1">
          Gestión de clientes y proveedores
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0 pb-1"><TabsList className="w-max">
          <TabsTrigger value="clientes">👥 Clientes</TabsTrigger>
          <TabsTrigger value="proveedores">🚚 Proveedores</TabsTrigger>
          <TabsTrigger value="presupuestos">📄 Presupuestos</TabsTrigger>
          <TabsTrigger value="pendientes">
            ⏳ Pendientes{totalPend > 0 ? ` (${totalPend})` : ""}
          </TabsTrigger>
          {verServicios && <TabsTrigger value="servicios">🔧 Servicios</TabsTrigger>}
        </TabsList></div>

        <TabsContent value="clientes">
          <ClientesList />
        </TabsContent>

        <TabsContent value="proveedores">
          <ProveedoresList />
        </TabsContent>

        <TabsContent value="presupuestos">
          <PresupuestosPage />
        </TabsContent>

        <TabsContent value="pendientes">
          <PendientesPage />
        </TabsContent>

        {verServicios && (
          <TabsContent value="servicios">
            <ServiciosPage />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
