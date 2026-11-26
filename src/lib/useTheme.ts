import { useEffect, useState, useCallback } from "react";

export type Tema = "light" | "dark";

const STORAGE_KEY = "fibracor-tema";

/** Lee el tema guardado; si no hay, usa la preferencia del sistema. */
function temaInicial(): Tema {
  try {
    const guardado = localStorage.getItem(STORAGE_KEY);
    if (guardado === "light" || guardado === "dark") return guardado;
  } catch {
    // localStorage no disponible (modo privado, etc.) — seguimos con el sistema
  }
  try {
    if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) return "dark";
  } catch {
    /* noop */
  }
  return "light";
}

/** Aplica la clase 'dark' al <html> según el tema. */
function aplicar(tema: Tema) {
  const root = document.documentElement;
  if (tema === "dark") root.classList.add("dark");
  else root.classList.remove("dark");
}

/**
 * Tema claro/oscuro para toda la app.
 * Guarda la preferencia por usuario en el navegador (no sale de su equipo).
 */
export function useTheme() {
  const [tema, setTema] = useState<Tema>(() => temaInicial());

  useEffect(() => {
    aplicar(tema);
    try {
      localStorage.setItem(STORAGE_KEY, tema);
    } catch {
      /* si no se puede guardar, igual aplica en esta sesión */
    }
  }, [tema]);

  const alternar = useCallback(() => {
    setTema((t) => (t === "dark" ? "light" : "dark"));
  }, []);

  return { tema, setTema, alternar };
}
