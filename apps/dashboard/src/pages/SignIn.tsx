import { useEffect, useRef, useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { Alert, Button, Field, Input } from "../components/ui.js";

interface TurnstileApi {
  render(el: HTMLElement, opts: { sitekey: string; action: string; callback: (t: string) => void; "expired-callback": () => void; "error-callback": () => void }): string;
  reset(id?: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

/** Loads Cloudflare Turnstile only when the server provides a site key (staging/production). */
function useTurnstile(container: React.RefObject<HTMLDivElement | null>) {
  const [siteKey, setSiteKey] = useState<string | null | undefined>(undefined);
  const [token, setToken] = useState<string | null>(null);
  const widget = useRef<string | null>(null);
  useEffect(() => {
    fetch("/api/public-config").then((r) => r.json()).then((c: { turnstileSiteKey: string | null }) => setSiteKey(c.turnstileSiteKey)).catch(() => setSiteKey(null));
  }, []);
  useEffect(() => {
    if (!siteKey || !container.current) return;
    const render = () => {
      if (!window.turnstile || !container.current || widget.current) return;
      widget.current = window.turnstile.render(container.current, { sitekey: siteKey, action: "sign-in", callback: setToken, "expired-callback": () => setToken(null), "error-callback": () => setToken(null) });
    };
    if (window.turnstile) render();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    }
  }, [siteKey, container]);
  const reset = () => { setToken(null); if (widget.current) window.turnstile?.reset(widget.current); };
  return { required: !!siteKey, ready: siteKey !== undefined, token, reset };
}

export function SignIn() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const captcha = useTurnstile(box);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState("sending");
    setError(null);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (captcha.token) headers["x-captcha-response"] = captcha.token;
    const res = await fetch("/api/auth/sign-in/magic-link", { method: "POST", headers, body: JSON.stringify({ email, callbackURL: "/projects" }) });
    if (res.ok) setState("sent");
    else {
      setState("error");
      captcha.reset();
      setError(res.status === 429 ? "Too many attempts. Please wait a few minutes." : res.status === 403 || res.status === 400 ? "The security check didn't complete. Please try again." : "We couldn't send the link. Check the address and try again.");
    }
  };
  return (
    <main className="grid min-h-screen place-items-center bg-zinc-100 px-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-10" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">SiteForge</h1>
            <p className="text-sm text-zinc-500">Website, brand kit and hosting, generated from a short questionnaire.</p>
          </div>
        </div>
        {state === "sent" ? (
          <Alert tone="success" title="Check your email">
            If {email} can sign in, a link is on its way. It works once and expires in 15 minutes.
          </Alert>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <Field label="Email address" required error={error ?? undefined}>
              {(id, d) => <Input id={id} aria-describedby={d} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" />}
            </Field>
            <div ref={box} aria-label="Security check" />
            <Button type="submit" className="w-full" loading={state === "sending"} disabled={!email.includes("@") || !captcha.ready || (captcha.required && !captcha.token)}>
              <Mail className="size-4" aria-hidden /> Email me a sign-in link
            </Button>
            <p className="text-xs text-zinc-500">No password needed. We'll only email you about your account. This is a demonstration service: nothing you build here is published commercially without a paid plan.</p>
          </form>
        )}
      </div>
    </main>
  );
}
