import { useEffect, useRef, useState } from "react";

interface TurnstileApi {
  render(el: HTMLElement, opts: { sitekey: string; action: string; callback: (t: string) => void; "expired-callback": () => void; "error-callback": () => void }): string;
  reset(id?: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

/** Loads Cloudflare Turnstile only when the server provides a site key (staging/production). */
export function useTurnstile(container: React.RefObject<HTMLDivElement | null>, action: string) {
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
      widget.current = window.turnstile.render(container.current, { sitekey: siteKey, action, callback: setToken, "expired-callback": () => setToken(null), "error-callback": () => setToken(null) });
    };
    if (window.turnstile) render();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    }
  }, [siteKey, container, action]);
  const reset = () => { setToken(null); if (widget.current) window.turnstile?.reset(widget.current); };
  return { required: !!siteKey, ready: siteKey !== undefined, token, reset };
}
