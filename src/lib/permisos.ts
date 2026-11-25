import type { PermisosCustom, Usuario } from "@/types/database";

/**
 * Permisos por sección. Cada persona tiene lo que le corresponde por su ÁREA y, además,
 * Dirección puede ajustarle una sección puntual (Usuarios > Editar > Permisos):
 *   - "ninguno": no la ve ni puede usarla
 *   - "ver":     la ve pero no crea ni modifica nada
 *   - "editar":  la ve y puede crear y modificar
 * En la base se guarda en usuarios.modulos_custom como { "/ruta": false | "ver" | "editar" }.
 * (true, de la primera versión, se lee como "ver").
 */
export type NivelAcceso = "ninguno" | "ver" | "editar";

/** Lo que dice el permiso a medida para esa sección (undefined = sin personalizar, manda el área). */
export function nivelPersonalizado(
  custom: PermisosCustom | null | undefined,
  ruta: string,
): NivelAcceso | undefined {
  const v = custom?.[ruta];
  if (v === false) return "ninguno";
  if (v === "ver" || v === true) return "ver";
  if (v === "editar") return "editar";
  return undefined;
}

/**
 * Nivel de acceso de una persona a una sección.
 * @param areasEditan áreas que pueden crear/modificar (por defecto)
 * @param areasVen    áreas que solo pueden ver; si no se indica, ven las mismas que editan
 */
export function nivelAcceso(
  profile: Pick<Usuario, "area" | "modulos_custom"> | null | undefined,
  ruta: string,
  areasEditan: string[],
  areasVen: string[] = areasEditan,
): NivelAcceso {
  if (!profile) return "ninguno";
  const personalizado = nivelPersonalizado(profile.modulos_custom, ruta);
  if (personalizado) return personalizado;
  if (areasEditan.includes(profile.area)) return "editar";
  if (areasVen.includes(profile.area)) return "ver";
  return "ninguno";
}

/** ¿Tiene un permiso a medida que le deja ver TODO lo de la sección (aunque por su área solo vea lo propio)? */
export const veTodo = (
  profile: Pick<Usuario, "area" | "modulos_custom"> | null | undefined,
  ruta: string,
) => {
  const n = nivelPersonalizado(profile?.modulos_custom, ruta);
  return n === "ver" || n === "editar";
};

export const puedeVerModulo = (
  profile: Pick<Usuario, "area" | "modulos_custom"> | null | undefined,
  ruta: string, areasEditan: string[], areasVen?: string[],
) => nivelAcceso(profile, ruta, areasEditan, areasVen) !== "ninguno";

export const puedeEditarModulo = (
  profile: Pick<Usuario, "area" | "modulos_custom"> | null | undefined,
  ruta: string, areasEditan: string[], areasVen?: string[],
) => nivelAcceso(profile, ruta, areasEditan, areasVen) === "editar";
