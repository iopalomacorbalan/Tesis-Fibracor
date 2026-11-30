import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/useTheme";
import { cn } from "@/lib/utils";

/** Botón para alternar tema claro/oscuro. */
export function ThemeToggle({
  variant = "boton",
  className,
}: {
  /** "boton" = fila ancha con texto (sidebar); "icono" = solo ícono (header) */
  variant?: "boton" | "icono";
  className?: string;
}) {
  const { tema, alternar } = useTheme();
  const esOscuro = tema === "dark";

  if (variant === "icono") {
    return (
      <button
        type="button"
        onClick={alternar}
        title={esOscuro ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
        aria-label={esOscuro ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
        className={cn(
          "h-9 w-9 rounded-md hover:bg-accent flex items-center justify-center text-muted-foreground",
          className,
        )}
      >
        {esOscuro ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
      </button>
    );
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={alternar}
      className={cn("w-full justify-start text-muted-foreground hover:text-foreground", className)}
    >
      {esOscuro ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      {esOscuro ? "Modo claro" : "Modo oscuro"}
    </Button>
  );
}
