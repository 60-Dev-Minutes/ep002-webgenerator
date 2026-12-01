import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { api, errorMessage, newIdempotencyKey } from "../api.js";
import { Alert, Badge, Button, Card, Spinner } from "../components/ui.js";
import { useSession } from "../main.js";

interface Plans { currencyNote: string; testMode: boolean; plans: { code: string; indicativeMonthlyNzdMinor: number | null; capabilities: string[]; purchasable: boolean }[] }
const NAMES: Record<string, string> = { free: "Free", sponsored_starter: "Sponsored Starter", starter: "Starter", business: "Business" };
const CAP_LABEL: Record<string, string> = { concepts: "Three design concepts", demo_site: "Working preview website", cvi_view: "Brand kit preview", cvi_download_evaluation: "Brand kit download (evaluation licence)", cvi_download_commercial: "Brand kit download (commercial)", cms_basic: "Edit text, images, SEO", cms_full: "Full CMS (layout, theme, sections)", ai_edits: "AI edits (credits)", live_hosting: "Live hosting", custom_domain: "Your own domain", domain_purchase: "Domain registration", source_export: "Website export (ZIP)", rights_assignment: "Rights in your deliverables", real_contact_forms: "Working contact form" };

export function Billing() {
  const { ent, refresh } = useSession();
  const [plans, setPlans] = useState<Plans | null>(null);
  const [msg, setMsg] = useState<{ tone: "info" | "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    api<Plans>("/plans").then(setPlans);
    const q = new URLSearchParams(location.search);
    if (q.get("checkout") === "success") {
      setMsg({ tone: "info", text: "Payment received by Stripe. Confirming… Your plan updates as soon as Stripe confirms the payment." });
      api("/billing/reconcile", { json: {} }).then(() => refresh()).catch(() => {});
    }
  }, [refresh]);
  const checkout = async (plan: string) => {
    setBusy(plan);
    try { const r = await api<{ url: string }>("/billing/checkout", { json: { plan }, idem: newIdempotencyKey("co") }); location.href = r.url; }
    catch (e) { setMsg({ tone: "error", text: errorMessage(e) }); setBusy(null); }
  };
  const claim = async () => {
    setBusy("claim");
    try {
      const r = await api<{ eligible: boolean; message?: string; validUntil?: string }>("/sponsorship/claim", { json: {} });
      setMsg(r.eligible ? { tone: "success", text: `Sponsored Starter is active until ${new Date(r.validUntil!).toLocaleDateString()}.` } : { tone: "info", text: r.message ?? "Not eligible" });
      await refresh();
    } catch (e) { setMsg({ tone: "error", text: errorMessage(e) }); } finally { setBusy(null); }
  };
  if (!plans) return <Spinner />;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Plan & billing</h1>
        <p className="text-sm text-zinc-500">Current plan: <Badge>{NAMES[ent.plan]}</Badge>{ent.testMode && <Badge tone="amber">Stripe test mode</Badge>} · {ent.credits.balance} credit(s)</p>
      </div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {plans.testMode && <Alert tone="warn" title="Test mode">Checkout uses Stripe test mode. Use card 4242 4242 4242 4242. No real money moves, and test plans never authorise live publishing or real domain purchases.</Alert>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.plans.map((p) => (
          <Card key={p.code} title={NAMES[p.code]} description={p.indicativeMonthlyNzdMinor === null ? "Quote" : p.indicativeMonthlyNzdMinor === 0 ? "NZ$0" : `~NZ$${(p.indicativeMonthlyNzdMinor / 100).toFixed(0)}/month (indicative)`} className={ent.plan === p.code ? "ring-2 ring-zinc-900" : ""}>
            <ul className="space-y-1.5 text-sm">{p.capabilities.map((c) => <li key={c} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />{CAP_LABEL[c] ?? c}</li>)}</ul>
            <div className="mt-4">
              {p.code === "sponsored_starter" && ent.plan === "free" && <Button className="w-full" variant="secondary" onClick={claim} loading={busy === "claim"}>I subscribe to 60 Dev Minutes</Button>}
              {p.purchasable && ent.plan !== p.code && <Button className="w-full" onClick={() => checkout(p.code)} loading={busy === p.code}>Choose {NAMES[p.code]}</Button>}
              {(p.code === "starter" || p.code === "business") && !p.purchasable && <p className="text-xs text-zinc-500">Not available for purchase yet.</p>}
            </div>
          </Card>
        ))}
      </div>
      <p className="text-xs text-zinc-500">{plans.currencyNote} Domains are charged separately. Prices are illustrative and not an offer; final terms need legal review before launch.</p>
      {ent.sources.includes("stripe") && <Button variant="secondary" onClick={async () => { const r = await api<{ url: string }>("/billing/portal", { json: {} }); location.href = r.url; }}>Manage subscription</Button>}
    </div>
  );
}
