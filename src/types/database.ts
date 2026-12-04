// Tipos de la base de datos
export type UserArea =
  | "Direccion" | "Operaciones" | "Paniol"
  | "Comercial" | "Contabilidad" | "Tecnico";

/** Permiso a medida por sección: false = sin acceso, "ver" = solo ver, "editar" = ver y editar (true = "ver", versión anterior). */
export type PermisosCustom = Record<string, boolean | "ver" | "editar">;

export type CategoriaItem =
  | "Material" | "Consumo" | "Herramienta" | "Reutilizable" | "Equipo especial";

export type EstadoObra =
  | "Pendiente OIO" | "En ejecucion" | "Para cierre" | "Cerrada" | "Cancelada";

export type TipoMovimiento =
  | "Ingreso_compra" | "Ingreso_inicial" | "Ajuste_positivo" | "Ajuste_negativo"
  | "Retiro" | "Devolucion_pendiente" | "Devolucion" | "Reactivacion" | "Baja"
  | "Transferencia"
  | "Asignacion_personal" | "Devolucion_personal_pendiente" | "Devolucion_personal";

export type EstadoCompra =
  | "Solicitada" | "Aprobada" | "Parcial" | "Recibida" | "Rechazada" | "Cancelada";

export type EstadoSolicitud = "Pendiente" | "Parcial" | "Atendida" | "Cancelada";
export type EstadoItemSol = "pendiente" | "en_oc" | "listo" | "entregado" | "cancelado";
export type PrioridadSol = "Normal" | "Alta" | "Urgente";

export interface Usuario {
  id: string;
  user_id: string;
  nombre: string;
  email: string;
  email_calendar: string | null;        // email real para invitaciones de Calendar; null = usa email
  telefono: string | null;
  area: UserArea;
  rol: string | null;
  activo: boolean;
  ultimo_acceso: string | null;
  /** Permisos puntuales por sección: { "/crm": "ver", "/compras": false }. null = solo por área. */
  modulos_custom: PermisosCustom | null;
  permisos_custom: any | null;
  created_at: string;
  updated_at: string;
}

export interface Cliente {
  id: string;
  cliente_id: string;
  nombre: string;
  cuit: string | null;
  contacto: string | null;
  email: string | null;
  telefono: string | null;
  direccion: string | null;
  notas: string | null;
  recomendaciones: string | null;
  recomendaciones_prioridad: "normal" | "importante" | "critico" | null;
  condicion_iva: CondicionIva | null;   // condición de IVA por defecto del cliente
  activo: boolean;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Proveedor {
  id: string;
  proveedor_id: string;
  nombre: string;
  cuit: string | null;
  contacto: string | null;
  email: string | null;
  telefono: string | null;
  direccion: string | null;
  rubros: string[] | null;
  notas: string | null;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface Inventario {
  id: string;
  item_id: string;
  descripcion: string;
  categoria: CategoriaItem;
  unidad: string;
  stock_disponible: number;
  stock_en_obra: number;
  stock_fuera_servicio: number;
  stock_minimo: number;
  numero_serie: string | null;
  codigo_barras: string | null;
  marca: string | null;                 // marca / fabricante (p. ej. Fujikura, Panduit)
  sku: string | null;                   // código alternativo / SKU (fabricante o proveedor)
  ficha_tecnica_url: string | null;     // link a la ficha técnica / página oficial
  proveedor_principal_id: string | null;
  precio_costo: number;
  precio_lista: number;
  moneda_costo: "ARS" | "USD";          // moneda en que están cargados los precios de este producto
  ubicacion_fisica: string | null;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface InventarioConProveedor extends Inventario {
  proveedor?: Proveedor | null;
}

export interface Obra {
  id: string;
  obra_id: string;
  cliente_id: string | null;
  nombre_obra: string | null;
  sitio: string | null;
  alcance_tecnico: string | null;
  fecha_inicio_est: string | null;
  fecha_fin_est: string | null;
  fecha_inicio_real: string | null;
  fecha_fin_real: string | null;
  presupuesto: number;
  estado: EstadoObra;
  jefe_obra_id: string | null;
  maps_url: string | null;
  google_calendar_event_id: string | null;
  observaciones: string | null;
  materiales_detalle: string | null;   // materiales a llevar (sin precios)
  mano_obra_detalle: string | null;     // tareas de mano de obra / servicios
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  created_by: string | null;
}

// ====== SERVICIOS (catálogo de mano de obra) ======
export interface Servicio {
  id: string;
  nombre: string;
  descripcion: string | null;
  unidad: string;
  precio_sugerido: number;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ObraConRelaciones extends Obra {
  cliente?: Cliente | null;
  jefe_obra?: Usuario | null;
  tecnicos?: Usuario[];
}

export interface ObraTecnico {
  obra_id: string;
  tecnico_id: string;
  asignado_at: string;
}

export interface Movimiento {
  id: string;
  mov_id: string;
  tipo: TipoMovimiento;
  item_id: string;
  cantidad: number;
  obra_id: string | null;
  tecnico_id: string | null;
  ejecutado_por: string | null;
  compra_id: string | null;
  solicitud_id: string | null;
  remito_id: string | null;
  movimiento_padre_id: string | null;
  estado_herramienta: string | null;
  observaciones: string | null;
  fecha: string;
  created_at: string;
}

export interface MovimientoConRelaciones extends Movimiento {
  item?: Inventario | null;
  obra?: Obra | null;
  tecnico?: Usuario | null;
  ejecutor?: Usuario | null;
}

export interface Solicitud {
  id: string;
  solicitud_id: string;
  obra_id: string | null;
  tecnico_id: string | null;
  destinatario_id: string | null;
  prioridad: PrioridadSol;
  estado: EstadoSolicitud;
  observaciones: string | null;
  fecha_solicitud: string;
  fecha_atencion: string | null;
  created_at: string;
  updated_at: string;
}

export interface SolicitudItem {
  id: string;
  solicitud_id: string;
  item_id: string | null;
  descripcion_libre: string | null;
  cantidad: number;
  unidad: string;
  estado: EstadoItemSol;
  observaciones: string | null;
  created_at: string;
  updated_at: string;
}

export interface SolicitudItemConRelaciones extends SolicitudItem {
  item?: Inventario | null;
}

export interface SolicitudConRelaciones extends Solicitud {
  obra?: Obra | null;
  tecnico?: Usuario | null;
  destinatario?: Usuario | null;
  items?: SolicitudItemConRelaciones[];
}

export interface Compra {
  id: string;
  compra_id: string;
  proveedor_id: string | null;
  obra_id: string | null;
  fecha_solicitud: string;
  fecha_aprobacion: string | null;
  fecha_recepcion: string | null;
  estado: EstadoCompra;
  solicitado_por: string | null;
  aprobador_id: string | null;
  total_estimado: number | null;
  moneda: "ARS" | "USD";
  tc_billete?: number | null;
  observaciones: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompraItem {
  id: string;
  compra_id: string;
  item_id: string;
  descripcion: string;
  cantidad_solicitada: number;
  cantidad_recibida: number;
  precio_unitario: number;
  observaciones: string | null;
  created_at: string;
}

export interface CompraItemConRelaciones extends CompraItem {
  item?: Inventario | null;
}

export interface CompraConRelaciones extends Compra {
  proveedor?: Proveedor | null;
  obra?: Obra | null;
  solicitante?: Usuario | null;
  items?: CompraItemConRelaciones[];
}

// ====== PENDIENTES / URGENTES ======
export type TipoPedidoPendiente = "material" | "asistencia" | "reparacion" | "otro";
export type PrioridadPendiente = "normal" | "urgente";
export type EstadoPendiente = "abierto" | "resuelto" | "cancelado";

export interface Pendiente {
  id: string;
  reporte_id: string | null;
  obra_id: string | null;
  tipo_pedido: TipoPedidoPendiente;
  descripcion: string;
  responsable_id: string | null;
  prioridad: PrioridadPendiente;
  vence_el: string | null;          // fecha (ej. +48hs)
  estado: EstadoPendiente;
  resuelto_at: string | null;
  creado_por: string | null;
  created_at: string;
  updated_at: string;
}

export interface PendienteConRelaciones extends Pendiente {
  obra?: Obra | null;
  responsable?: Usuario | null;
  creador?: Usuario | null;
}

export type TipoReporte = "general" | "actuacion" | "avance";
export type EstadoFinalReporte = "resuelto" | "provisorio" | "pendiente";

export interface Reporte {
  id: string;
  reporte_id: string;
  obra_id: string;
  tecnico_id: string | null;
  fecha: string;
  tipo: TipoReporte;                 // plantilla del reporte
  descripcion: string | null;
  trabajos_realizados: string | null;
  pendientes: string | null;
  hora_entrada: string | null;  // formato "HH:MM:SS"
  hora_salida: string | null;
  // Comunes nuevas
  contacto_sitio: string | null;
  materiales_usados: string | null;
  // Actuación técnica
  falla_reportada: string | null;
  causa_encontrada: string | null;
  ubicacion_exacta: string | null;
  pruebas_mediciones: string | null;
  estado_final: EstadoFinalReporte | null;
  foto_antes: boolean;
  foto_despues: boolean;
  foto_etiquetas: boolean;
  // Avance de obra
  sector: string | null;
  avance_canalizacion: string | null;
  avance_tendido: string | null;
  avance_conectorizacion: string | null;
  pct_avance: number | null;
  cambios_plano: string | null;
  demoras_impedimentos: string | null;
  faltantes_urgentes: string | null;
  objetivo_manana: string | null;
  sector_limpio: boolean | null;
  created_at: string;
}

export interface Remito {
  id: string;
  remito_id: string;
  obra_id: string | null;
  cliente_id: string | null;
  fecha: string;
  recibido_por: string | null;
  dni_receptor: string | null;
  fecha_recepcion: string | null;
  observaciones: string | null;
  firma_token: string | null;
  firma_estado: "pendiente" | "firmado" | null;
  firma_nombre: string | null;
  firma_dni: string | null;
  firma_imagen: string | null;
  firma_fecha: string | null;
  firma_items_recibidos: Record<string, boolean> | null;
  firma_observaciones: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

export interface RemitoItem {
  id: string;
  remito_id: string;
  item_id: string | null;
  descripcion_libre: string | null;
  unidad: string | null;
  movimiento_id: string | null;
  cantidad: number;
  observaciones: string | null;
  created_at: string;
}

export interface RemitoItemConRelaciones extends RemitoItem {
  item?: Inventario | null;
}

export interface RemitoConRelaciones extends Remito {
  obra?: Obra | null;
  cliente?: Cliente | null;
  creador?: Usuario | null;
  items?: RemitoItemConRelaciones[];
}

export interface ReporteFoto {
  id: string;
  reporte_id: string;
  storage_path: string;
  url: string | null;
  caption: string | null;
  uploaded_at: string;
}

export interface ReporteConRelaciones extends Reporte {
  obra?: Obra | null;
  tecnico?: Usuario | null;
  fotos?: ReporteFoto[];
  tecnicos_presentes?: Usuario[];
}

// ====== PRESUPUESTOS / COTIZACIONES ======
export type EstadoPresupuesto = "Pendiente" | "Confirmado" | "Rechazado";
export type CondicionIva = "Responsable Inscripto" | "Consumidor Final" | "Exento";
/** Alícuotas de IVA admitidas por ítem. */
export type IvaAlicuota = 0 | 10.5 | 21 | 27;
export const IVA_ALICUOTAS: IvaAlicuota[] = [21, 10.5, 27, 0];

export interface Presupuesto {
  id: string;
  presupuesto_id: string;            // PRES-001
  cliente_id: string | null;
  fecha: string;
  validez_dias: number;
  moneda: "ARS" | "USD";
  margen_global: number;             // % por defecto
  estado: EstadoPresupuesto;
  mostrar_stock_pdf: boolean;
  observaciones: string | null;
  condicion_iva: CondicionIva;       // RI discrimina; CF/Exento muestran total final
  tc_billete: number | null;         // TC BNA Billete Venta manual (USD→ARS)
  obra_id: string | null;            // se llena al confirmar (Etapa 2)
  remito_id: string | null;          // remito generado al confirmar (Etapa 2)
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PresupuestoItem {
  id: string;
  presupuesto_id: string;            // FK a presupuestos.id
  item_id: string | null;            // FK a inventario (null = manual)
  descripcion: string;
  unidad: string;
  cantidad: number;
  costo_unitario: number;            // NETO (sin IVA), en la moneda del ítem (ver moneda_costo)
  moneda_costo: "ARS" | "USD" | null; // moneda del costo; null = usa la del presupuesto
  margen: number | null;             // % del ítem; null = usa margen_global
  iva_alicuota: IvaAlicuota;         // % de IVA del ítem
  orden: number;
  comprar: boolean;                  // Etapa 2
  cantidad_comprar: number | null;   // Etapa 2
  remitido: boolean;                 // ya incluido en un remito
  es_mano_obra: boolean;             // true = no remitible
  created_at: string;
  // relación opcional
  item?: Inventario | null;
}

export interface PresupuestoConRelaciones extends Presupuesto {
  cliente?: Cliente | null;
  items?: PresupuestoItem[];
  creador?: Usuario | null;
}

// Database type permisivo para Supabase
export interface Database {
  public: { Tables: Record<string, any> };
}
