import { StrictMode, createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router";
import { LogOut, LayoutGrid, CreditCard, Shield } from "lucide-react";
import "./styles.css";
import { api, type Me, type Entitlements } from "./api.js";
import { Badge, Spinner } from "./components/ui.js";
import { SignIn } from "./pages/SignIn.js";
import { Projects } from "./pages/Projects.js";
import { ProjectLayout } from "./pages/Project.js";
import { Billing } from "./pages/Billing.js";
import { Admin } from "./pages/Admin.js";

interface Session { me: Me; ent: Entitlements; refresh: () => Promise<void> }
const SessionCtx = createContext<Session | null>(null);
export const useSession = () => useContext(SessionCtx)!;

function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ me: Me; ent: Entitlements } | null | "loading">("loading");
  const refresh = useCallback(async () => {
    try {
      const [me, ent] = await Promise.all([api<Me>("/me"), api<Entitlements>("/entitlements")]);
      setState({ me, ent });
    } catch {
      setState(null);
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);
  if (state === "loading") return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (!state) return <SignIn />;
  return <SessionCtx.Provider value={{ ...state, refresh }}>{children}</SessionCtx.Provider>;
}

function Shell({ children }: { children: ReactNode }) {
  const { me, ent } = useSession();
  const loc = useLocation();
  const signOut = async () => {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    location.href = "/";
  };
  const nav = (to: string, label: string, Icon: typeof LayoutGrid) => (
    <NavLink to={to} className={({ isActive }) => `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-zinc-900 text-white" : "text-zinc-700 hover:bg-zinc-100"}`}>
      <Icon className="size-4" aria-hidden /> {label}
    </NavLink>
  );
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      {me.demoMode && (
        <div className="bg-amber-300 px-4 py-1.5 text-center text-xs font-medium text-amber-950">
          DEMO ENVIRONMENT ({me.environment}): payments are in Stripe test mode, domain orders are sandbox simulations, and previews are temporary.
        </div>
      )}
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <Link to="/" className="mr-4 flex items-center gap-2 font-semibold tracking-tight">
            <img src="/favicon.svg" alt="" className="size-7" /> SiteForge
          </Link>
          <nav aria-label="Main" className="flex gap-1">
            {nav("/projects", "Projects", LayoutGrid)}
            {nav("/billing", "Plan & billing", CreditCard)}
            {me.platformRole && nav("/admin", "Admin", Shield)}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <Badge tone={ent.plan === "free" ? "neutral" : ent.plan === "sponsored_starter" ? "violet" : "green"}>{ent.plan.replace("_", " ")}{ent.testMode ? " (test)" : ""}</Badge>
            <span className="hidden text-zinc-600 sm:inline">{me.email}</span>
            <button onClick={signOut} className="rounded-lg p-2 text-zinc-600 hover:bg-zinc-100" aria-label="Sign out"><LogOut className="size-4" /></button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl px-4 py-6" key={loc.pathname.split("/").slice(0, 3).join("/")}>{children}</main>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Shell>
          <Routes>
            <Route path="/" element={<Navigate to="/projects" replace />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:id/*" element={<ProjectLayout />} />
            <Route path="/billing" element={<Billing />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<p role="alert">Page not found. <Link className="underline" to="/projects">Go to projects</Link></p>} />
          </Routes>
        </Shell>
      </SessionProvider>
    </BrowserRouter>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
