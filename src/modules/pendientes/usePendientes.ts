import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

const KEY = "pendientes";

export interface PresupuestoPendiente {
  id: string;
  presupuesto_id: string;
  fecha: string;
  moneda: string;
  cliente_nombre: string | null;
}

export interface OcPendiente {
  id: string;
  compra_id: string;
  estado: string;
  fecha_solicitud: string | null;
  proveedor_nombre: string | null;
}

export interface RemitoPendiente {
  id: string;
  remito_id: string;
  fecha: string | null;
  cliente_nombre: string | null;
  firma_estado: string | null;
  facturacion_estado: string;
}

export interface PresupuestoPorEntregar {
  id: string;
  presupuesto_id: string;
  cliente_nombre: string | null;
  pendientes: number;      // cantidad de ítems de material sin remitir
  conStock: number;        // cuántos de esos tienen stock suficiente
}

export interface Pendientes {
  presupuestos: PresupuestoPendiente[];
  ocs: OcPendiente[];
  remitosSinFirmar: RemitoPendiente[];
  remitosPorFacturar: RemitoPendiente[];
  porEntregar: PresupuestoPorEntregar[];
}

/** Trae los 4 grupos de pendientes del CRM en una sola consulta por tabla. */
export function usePendientes() {
  return useQuery({
    queryKey: [KEY],
    queryFn: async (): Promise<Pendientes> => {
      // 1) Presupuestos pendientes de aprobar
      const presuProm = supabase
        .from("presupuestos")
        .select("id, presupuesto_id, fecha, moneda, cliente:clientes(nombre)")
        .eq("estado", "Pendiente")
        .order("fecha", { ascending: true });

      // 2) OC pendientes de ingresar (no recibidas del todo ni canceladas)
      const ocProm = supabase
        .from("compras")
        .select("id, compra_id, estado, fecha_solicitud, proveedor:proveedores(nombre)")
        .in("estado", ["Solicitada", "Aprobada", "Parcial"])
        .order("fecha_solicitud", { ascending: true });

      // 3+4) Remitos: sin firmar y firmados por facturar
      const remProm = supabase
        .from("remitos")
        .select(`
          id, remito_id, fecha, firma_estado, facturacion_estado,
          obra:obras(cliente:clientes(nombre)),
          cliente_directo:clientes!remitos_cliente_id_fkey(nombre)
        `)
        .order("fecha", { ascending: true });

      // 5) Presupuestos confirmados con material (de stock, no mano de obra) sin remitir
      const entregaProm = supabase
        .from("presupuestos")
        .select(`
          id, presupuesto_id, cliente:clientes(nombre),
          items:presupuesto_items(id, item_id, es_mano_obra, remitido, cantidad,
            item:inventario(stock_disponible))
        `)
        .eq("estado", "Confirmado")
        .order("fecha", { ascending: true });

      const [presuRes, ocRes, remRes, entregaRes] = await Promise.all([
        presuProm, ocProm, remProm, entregaProm,
      ]);
      if (presuRes.error) throw presuRes.error;
      if (ocRes.error) throw ocRes.error;
      if (remRes.error) throw remRes.error;
      if (entregaRes.error) throw entregaRes.error;

      const presupuestos: PresupuestoPendiente[] = (presuRes.data ?? []).map((p: any) => ({
        id: p.id, presupuesto_id: p.presupuesto_id, fecha: p.fecha, moneda: p.moneda,
        cliente_nombre: p.cliente?.nombre ?? null,
      }));

      const ocs: OcPendiente[] = (ocRes.data ?? []).map((c: any) => ({
        id: c.id, compra_id: c.compra_id, estado: c.estado,
        fecha_solicitud: c.fecha_solicitud, proveedor_nombre: c.proveedor?.nombre ?? null,
      }));

      const remitos: RemitoPendiente[] = (remRes.data ?? []).map((r: any) => ({
        id: r.id, remito_id: r.remito_id, fecha: r.fecha,
        firma_estado: r.firma_estado, facturacion_estado: r.facturacion_estado ?? "pendiente",
        cliente_nombre: r.obra?.cliente?.nombre ?? r.cliente_directo?.nombre ?? null,
      }));

      const remitosSinFirmar = remitos.filter(
        (r) => r.firma_estado !== "firmado",
      );
      const remitosPorFacturar = remitos.filter(
        (r) => r.firma_estado === "firmado" && r.facturacion_estado === "pendiente",
      );

      const porEntregar: PresupuestoPorEntregar[] = (entregaRes.data ?? [])
        .map((p: any) => {
          const mats = (p.items ?? []).filter(
            (it: any) => it.item_id && !it.es_mano_obra && !it.remitido,
          );
          const conStock = mats.filter(
            (it: any) => (it.item?.stock_disponible ?? 0) >= it.cantidad && (it.item?.stock_disponible ?? 0) > 0,
          ).length;
          return {
            id: p.id, presupuesto_id: p.presupuesto_id,
            cliente_nombre: p.cliente?.nombre ?? null,
            pendientes: mats.length, conStock,
          };
        })
        .filter((p: PresupuestoPorEntregar) => p.pendientes > 0);

      return { presupuestos, ocs, remitosSinFirmar, remitosPorFacturar, porEntregar };
    },
  });
}

/** Marca un remito como facturado o como que no requiere factura. */
export function useMarcarFacturacion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { remitoId: string; estado: "facturado" | "no_requiere" | "pendiente" }) => {
      const userResp = await supabase.auth.getUser();
      const patch: any = { facturacion_estado: args.estado };
      if (args.estado === "pendiente") {
        patch.facturado_por = null;
        patch.facturado_at = null;
      } else {
        patch.facturado_por = userResp.data.user?.id ?? null;
        patch.facturado_at = new Date().toISOString();
      }
      const { error } = await supabase.from("remitos").update(patch).eq("id", args.remitoId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [KEY] });
      qc.invalidateQueries({ queryKey: ["remitos"] });
    },
  });
}
