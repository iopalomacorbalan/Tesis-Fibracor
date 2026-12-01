import { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { normalizarTelefono } from "@/lib/whatsapp";
import { MODULOS_CONFIGURABLES, accesoPorArea } from "@/components/layout/Sidebar";
import { nivelPersonalizado } from "@/lib/permisos";
import type { Usuario, UserArea, PermisosCustom } from "@/types/database";
import { useCrearUsuario, useEditarUsuario, useCambiarPassword } from "./useGestionUsuarios";

export const AREAS: { value: UserArea; label: string }[] = [
  { value: "Tecnico", label: "Técnico" },
  { value: "Operaciones", label: "Operaciones" },
  { value: "Paniol", label: "Pañol" },
  { value: "Comercial", label: "Comercial" },
  { value: "Contabilidad", label: "Contabilidad" },
  { value: "Direccion", label: "Dirección" },
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  usuario?: Usuario | null; // si viene, es edición
}

/** Solo se guardan las secciones que se ajustaron; si no hay ninguna, no se guarda nada. */
function limpiarPermisos(p: PermisosCustom, _area: string): PermisosCustom | null {
  return Object.keys(p).length ? p : null;
}

const NIVELES = [
  { value: "area", label: "Según su área" },
  { value: "ninguno", label: "Sin acceso" },
  { value: "ver", label: "Solo ver" },
  { value: "editar", label: "Ver y editar" },
] as const;

const VACIO = { nombre: "", email: "", email_calendar: "", telefono: "", area: "Tecnico" as UserArea, password: "" };

export function UsuarioDialog({ open, onOpenChange, usuario }: Props) {
  const isEdit = !!usuario;
  const { profile } = useAuth();
  const esDireccion = profile?.area === "Direccion";
  const crear = useCrearUsuario();
  const editar = useEditarUsuario();
  const cambiarPassword = useCambiarPassword();

  const [form, setForm] = useState(VACIO);
  const [verPassword, setVerPassword] = useState(false);
  const [permisos, setPermisos] = useState<PermisosCustom>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setForm(usuario
      ? { nombre: usuario.nombre, email: usuario.email, email_calendar: usuario.email_calendar ?? "", telefono: usuario.telefono ?? "", area: usuario.area, password: "" }
      : VACIO);
    setPermisos(usuario?.modulos_custom ?? {});
    setErrors({});
    setVerPassword(false);
  }, [open, usuario]);

  const validar = () => {
    const errs: Record<string, string> = {};
    if (!form.nombre.trim()) errs.nombre = "Ingresá el nombre";
    if (!isEdit && !/^\S+@\S+\.\S+$/.test(form.email.trim())) errs.email = "Email inválido";
    if (!isEdit && form.password.length < 6) errs.password = "Mínimo 6 caracteres";
    if (isEdit && form.password && form.password.length < 6) errs.password = "Mínimo 6 caracteres";
    if (form.email_calendar.trim() && !/^\S+@\S+\.\S+$/.test(form.email_calendar.trim())) errs.email_calendar = "Email inválido";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validar()) return;
    try {
      if (isEdit && usuario) {
        await editar.mutateAsync({
          id: usuario.id,
          nombre: form.nombre.trim(),
          telefono: form.telefono.trim(),
          area: form.area,
          ...(esDireccion && {
            email_calendar: form.email_calendar.trim() || null,
            modulos_custom: limpiarPermisos(permisos, form.area),
          }),
        });
        if (form.password) {
          await cambiarPassword.mutateAsync({ id: usuario.id, password: form.password });
        }
        toast.success("Usuario actualizado");
      } else {
        await crear.mutateAsync({
          nombre: form.nombre.trim(),
          email: form.email.trim(),
          password: form.password,
          area: form.area,
          telefono: form.telefono.trim(),
          ...(esDireccion && {
            email_calendar: form.email_calendar.trim() || null,
            modulos_custom: limpiarPermisos(permisos, form.area),
          }),
        });
        toast.success(`Usuario ${form.nombre.trim()} creado`);
      }
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error: " + e.message);
    }
  };

  const loading = crear.isPending || editar.isPending || cambiarPassword.isPending;
  const telefonoInvalido = form.telefono.trim() !== "" && !normalizarTelefono(form.telefono);
  // Cambiarse el área a uno mismo puede dejarte sin acceso a esta pantalla
  const esUnoMismo = isEdit && usuario?.id === profile?.id;
  // Operaciones solo gestiona técnicos
  const areasDisponibles = esDireccion ? AREAS : AREAS.filter(a => a.value === "Tecnico");

  const grupos = [...new Set(MODULOS_CONFIGURABLES.map(m => m.group))];
  const habilitadas = MODULOS_CONFIGURABLES.filter(m => (nivelPersonalizado(permisos, m.to) ?? (accesoPorArea(m.to, form.area) ? "ver" : "ninguno")) !== "ninguno").length;
  const personalizados = Object.keys(limpiarPermisos(permisos, form.area) ?? {}).length;

  const campoNombre = (
    <div className="space-y-2">
      <Label htmlFor="nombre">Nombre completo *</Label>
      <Input
        id="nombre"
        value={form.nombre}
        onChange={(e) => setForm(f => ({ ...f, nombre: e.target.value }))}
        placeholder="Juan Pérez"
        className={errors.nombre ? "border-destructive" : ""}
        autoFocus
      />
      {errors.nombre && <p className="text-sm text-destructive">{errors.nombre}</p>}
    </div>
  );
  const campoEmail = (
    <div className="space-y-2">
      <Label htmlFor="email">Email *</Label>
      <Input
        id="email" type="email"
        value={form.email}
        onChange={(e) => setForm(f => ({ ...f, email: e.target.value }))}
        placeholder="juan.perez@fibracor.com"
        disabled={isEdit}
        className={errors.email ? "border-destructive" : ""}
      />
      {errors.email && <p className="text-sm text-destructive">{errors.email}</p>}
    </div>
  );
  const campoEmailCalendar = (
    <div className="space-y-2">
      <Label htmlFor="email_calendar">Email real (Calendar)</Label>
      <Input
        id="email_calendar" type="email"
        value={form.email_calendar}
        onChange={(e) => setForm(f => ({ ...f, email_calendar: e.target.value }))}
        placeholder="ej: juan.perez@gmail.com"
        className={errors.email_calendar ? "border-destructive" : ""}
      />
      {errors.email_calendar
        ? <p className="text-sm text-destructive">{errors.email_calendar}</p>
        : <p className="text-[11px] text-muted-foreground">Correo real para invitar a eventos de Calendar. Si lo dejás vacío, se usa el email de arriba. No afecta el acceso.</p>}
    </div>
  );
  const campoTelefono = (
    <div className="space-y-2">
      <Label htmlFor="telefono">Celular (WhatsApp)</Label>
      <Input
        id="telefono"
        value={form.telefono}
        inputMode="tel"
        onChange={(e) => setForm(f => ({ ...f, telefono: e.target.value.replace(/[^\d+()\s-]/g, "") }))}
        placeholder="351 1234567"
      />
      {telefonoInvalido && (
        <p className="text-[11px] text-warning">
          ⚠️ No parece un celular válido. Usá código de área + número, ej: 351 1234567.
        </p>
      )}
    </div>
  );
  const campoArea = (
    <div className="space-y-2">
      <Label>Área *</Label>
      <Select
        value={form.area}
        onValueChange={(v) => setForm(f => ({ ...f, area: v as UserArea }))}
        disabled={areasDisponibles.length === 1 || esUnoMismo}
      >
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          {(esUnoMismo ? AREAS : areasDisponibles).map(a => (
            <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {esUnoMismo && (
        <p className="text-[11px] text-muted-foreground">
          No podés cambiar tu propia área. Pedíselo a otro usuario de Dirección.
        </p>
      )}
    </div>
  );
  const campoPassword = (
    <div className="space-y-2">
      <Label htmlFor="password">{isEdit ? "Nueva contraseña" : "Contraseña *"}</Label>
      <div className="relative">
        <Input
          id="password"
          type={verPassword ? "text" : "password"}
          value={form.password}
          onChange={(e) => setForm(f => ({ ...f, password: e.target.value }))}
          placeholder={isEdit ? "Dejar vacío para no cambiarla" : "Mínimo 6 caracteres"}
          autoComplete="new-password"
          className={errors.password ? "border-destructive pr-10" : "pr-10"}
        />
        <button
          type="button"
          onClick={() => setVerPassword(v => !v)}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          title={verPassword ? "Ocultar" : "Mostrar"}
        >
          {verPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {errors.password && <p className="text-sm text-destructive">{errors.password}</p>}
    </div>
  );

  const datos = (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
      {campoNombre}
      {campoEmail}
      {campoEmailCalendar}
      {campoTelefono}
      {campoArea}
      <div className="sm:col-span-2">{campoPassword}</div>
    </div>
  );

  const panelPermisos = (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Parte de lo que le corresponde por su área ({AREAS.find(a => a.value === form.area)?.label}).
          Para cada sección elegí si no la ve, solo la ve, o la ve y puede editar. En Liquidación de horas y Auditoría solo existe "Solo ver"; en Calendario, Mi Google Calendar y la configuración solo se puede quitar el acceso.
        </p>
        <div className="text-right shrink-0">
          <div className="text-sm font-medium">{habilitadas} de {MODULOS_CONFIGURABLES.length}</div>
          {personalizados > 0 && (
            <button type="button" onClick={() => setPermisos({})} className="text-[11px] text-primary hover:underline">
              Restablecer ({personalizados})
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3">
        {grupos.map(grupo => (
          <div key={grupo} className="rounded-md border border-border p-3 space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground pb-1">{grupo}</div>
            {MODULOS_CONFIGURABLES.filter(m => m.group === grupo).map(m => {
              const porArea = accesoPorArea(m.to, form.area);
              const personalizado = nivelPersonalizado(permisos, m.to);
              const valor = personalizado ?? "area";
              return (
                <div key={m.to}
                  className={cn("flex items-center gap-2 rounded px-2 py-1.5 text-sm", personalizado && "bg-warning/10")}>
                  <span className="flex-1 min-w-0">{m.label}</span>
                  <select
                    value={valor}
                    aria-label={`Acceso a ${m.label}`}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPermisos(p => {
                        const { [m.to]: _quitar, ...resto } = p;
                        if (v === "area") return resto;
                        return { ...resto, [m.to]: v === "ninguno" ? false : (v as "ver" | "editar") };
                      });
                    }}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    {NIVELES.filter(n => n.value === "area" || n.value === "ninguno" || (n.value === "ver" && m.niveles !== "no") || (n.value === "editar" && m.niveles === "ambos")).map(n => (
                      <option key={n.value} value={n.value}>
                        {n.value === "area" ? `Según su área (${porArea ? "sí" : "no"})` : n.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={esDireccion ? "max-w-2xl" : "max-w-md"}>
        <DialogHeader>
          <DialogTitle>{isEdit ? `Editar — ${usuario?.nombre}` : "Nuevo usuario"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Modificá los datos. Dejá la contraseña vacía para no cambiarla."
              : "El usuario va a poder entrar a la app con este email y contraseña."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {esDireccion ? (
            <Tabs defaultValue="datos">
              <TabsList className="grid grid-cols-2 w-full">
                <TabsTrigger value="datos">Datos</TabsTrigger>
                <TabsTrigger value="permisos">
                  Permisos{personalizados > 0 ? ` (${personalizados})` : ""}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="datos">{datos}</TabsContent>
              <TabsContent value="permisos">{panelPermisos}</TabsContent>
            </Tabs>
          ) : (
            <div className="space-y-4">
              {campoNombre}{campoEmail}{campoTelefono}{campoArea}{campoPassword}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {isEdit ? "Guardar cambios" : "Crear usuario"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
