import { useState } from "react";
import { Navigate } from "react-router-dom";
import { ArrowRight, Briefcase, CalendarDays, Eye, EyeOff, Loader2, Lock, Mail, Package } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const AZUL_FIBRACOR = "#063672"; // el azul de la marca: el mismo del fondo del logo

const DESTACADOS = [
  { icono: Briefcase, titulo: "Obras y reportes", texto: "El avance de cada trabajo, con fotos y horas." },
  { icono: CalendarDays, titulo: "Equipo y calendario", texto: "Quién está en cada obra y quién está libre." },
  { icono: Package, titulo: "Stock y remitos", texto: "Materiales, herramientas y entregas al día." },
];

/** Puntos unidos por líneas, como las fibras del logo. Es solo decorativo. */
function Fibras() {
  const puntas = [[40, 60], [150, 20], [300, 90], [420, 40], [470, 210], [60, 300], [210, 380], [390, 330]];
  return (
    <svg viewBox="0 0 500 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true"
      className="absolute inset-0 h-full w-full opacity-20">
      {puntas.map(([x, y], i) => (
        <g key={i}>
          <line x1="250" y1="210" x2={x} y2={y} stroke="white" strokeWidth="1" strokeOpacity="0.5" />
          <circle cx={x} cy={y} r="3.5" fill="white" />
        </g>
      ))}
    </svg>
  );
}

export default function LoginPage() {
  const { user, signIn, loading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [verPassword, setVerPassword] = useState(false);
  const [error, setError] = useState("");

  if (user) return <Navigate to="/" replace />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) {
      setError("Completá el email y la contraseña.");
      return;
    }
    const res = await signIn(email.trim(), password);
    if (res.error) {
      setError(res.error.message === "Invalid login credentials"
        ? "El email o la contraseña no son correctos."
        : res.error.message);
    } else {
      toast.success("Bienvenido");
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.1fr_1fr] bg-background">
      {/* Panel de marca (solo en pantallas grandes) */}
      <aside
        className="relative hidden lg:flex flex-col justify-between overflow-hidden p-12 text-white"
        style={{ background: AZUL_FIBRACOR }}
      >
        <Fibras />
        <img src="/logo-fibracor-transparent.png" alt="FIBRACOR" className="relative -ml-5 w-64 mix-blend-lighten" />

        <div className="relative max-w-md space-y-8">
          <h2 className="text-4xl font-bold leading-tight tracking-tight">
            La operación de Fibracor, en un solo lugar.
          </h2>
          <ul className="space-y-5">
            {DESTACADOS.map(d => (
              <li key={d.titulo} className="flex items-start gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
                  <d.icono className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-semibold">{d.titulo}</span>
                  <span className="block text-sm text-white/85">{d.texto}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/75">Gestión operativa de redes</p>
      </aside>

      {/* Formulario */}
      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-10 flex flex-col items-center gap-3">
            <img src="/logo-fibracor.png" alt="FIBRACOR" className="h-20 w-auto rounded-xl shadow-lg shadow-primary/20" />
            <p className="text-xs text-muted-foreground">Gestión operativa de redes</p>
          </div>

          <h1 className="text-3xl font-bold tracking-tight">Iniciar sesión</h1>
          <p className="mt-2 text-sm text-muted-foreground">Ingresá con tu email y contraseña.</p>

          <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  placeholder="usuario@empresa.com"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(""); }}
                  disabled={loading}
                  className="h-12 pl-10"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Contraseña</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type={verPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Tu contraseña"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(""); }}
                  disabled={loading}
                  className="h-12 pl-10 pr-11"
                />
                <button
                  type="button"
                  onClick={() => setVerPassword(v => !v)}
                  aria-label={verPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  {verPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}

            <Button type="submit" className="h-12 w-full text-base text-white border border-white/20 bg-[#063672] hover:bg-[#0a468f]" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {loading ? "Ingresando..." : "Ingresar"}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          <p className="mt-8 text-center text-xs text-muted-foreground">
            ¿Problemas para entrar? Contactá a Dirección.
          </p>
        </div>
      </main>
    </div>
  );
}
