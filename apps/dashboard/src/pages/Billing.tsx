import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, X } from "lucide-react";
import { api, errorMessage, newIdempotencyKey } from "../api.js";
import { Alert, Badge, Button, Card, Field, Spinner, Textarea } from "../components/ui.js";
import { useTurnstile } from "../components/Turnstile.js";
import { useSession } from "../main.js";

interface Plans { mode: "interest" | "checkout"; currencyNote: string; testMode: boolean; plans: { code: string; indicativeMonthlyNzdMinor: number | null; capabilities: string[]; purchasable: boolean; interest: boolean }[] }
const NAMES: Record<string, string> = { free: "Free", sponsored_starter: "Sponsored Starter", starter: "Starter", business: "Business" };
const CAP_LABEL: Record<string, string> = { concepts: "Three design concepts", demo_site: "Working preview website", cvi_view: "Brand kit preview", cvi_download_evaluation: "Brand kit download (evaluation licence)", cvi_download_commercial: "Brand kit download (commercial)", cms_basic: "Edit text, images, SEO", cms_full: "Full CMS (layout, theme, sections)", ai_edits: "AI edits (credits)", live_hosting: "Live hosting", custom_domain: "Your own domain", domain_purchase: "Domain registration", source_export: "Website export (ZIP)", rights_assignment: "Rights in your deliverables", real_contact_forms: "Working contact form" };

export function Billing() {
  const { ent, refresh } = useSession();
  const [plans, setPlans] = useState<Plans | null>(null);
  const [msg, setMsg] = useState<{ tone: "info" | "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [interestIn, setInterestIn] = useState<string | null>(null);
  const [registered, setRegistered] = useState<string[]>([]);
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
      {plans.mode === "checkout" && plans.testMode && <Alert tone="warn" title="Test mode">Checkout uses Stripe test mode. Use card 4242 4242 4242 4242. No real money moves, and test plans never authorise live publishing or real domain purchases.</Alert>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.plans.map((p) => (
          <Card key={p.code} title={NAMES[p.code]} description={p.indicativeMonthlyNzdMinor === null ? "Quote" : p.indicativeMonthlyNzdMinor === 0 ? "NZ$0" : `~NZ$${(p.indicativeMonthlyNzdMinor / 100).toFixed(0)}/month (indicative)`} className={ent.plan === p.code ? "ring-2 ring-zinc-900" : ""}>
            <ul className="space-y-1.5 text-sm">{p.capabilities.map((c) => <li key={c} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />{CAP_LABEL[c] ?? c}</li>)}</ul>
            <div className="mt-4">
              {p.code === "sponsored_starter" && ent.plan === "free" && <Button className="w-full" variant="secondary" onClick={claim} loading={busy === "claim"}>I subscribe to 60 Dev Minutes</Button>}
              {p.purchasable && ent.plan !== p.code && <Button className="w-full" onClick={() => checkout(p.code)} loading={busy === p.code}>Choose {NAMES[p.code]}</Button>}
              {p.interest && (registered.includes(p.code)
                ? <p className="flex items-center gap-1.5 text-sm text-emerald-700"><Check className="size-4" aria-hidden /> Interest registered</p>
                : <Button className="w-full" onClick={() => setInterestIn(p.code)}>I'm interested</Button>)}
              {(p.code === "starter" || p.code === "business") && !p.purchasable && !p.interest && <p className="text-xs text-zinc-500">Not available for purchase yet.</p>}
            </div>
          </Card>
        ))}
      </div>
      <p className="text-xs text-zinc-500">{plans.currencyNote} Domains are charged separately. Prices are illustrative and not an offer; final terms need legal review before launch.</p>
      {interestIn && (
        <InterestDialog
          plan={interestIn}
          onClose={() => setInterestIn(null)}
          onDone={(plan) => { setRegistered((r) => [...r, plan]); setInterestIn(null); setMsg({ tone: "success", text: `Thanks. We've noted your interest in ${NAMES[plan]} and will contact you by email.` }); }}
        />
      )}
      {ent.sources.includes("stripe") && <Button variant="secondary" onClick={async () => { const r = await api<{ url: string }>("/billing/portal", { json: {} }); location.href = r.url; }}>Manage subscription</Button>}
    </div>
  );
}

/** Paid plans aren't on sale yet: collect interest (with an optional note) behind Turnstile. */
function InterestDialog({ plan, onClose, onDone }: { plan: string; onClose: () => void; onDone: (plan: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const captcha = useTurnstile(box, "plan-interest");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close(); }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      await api("/billing/interest", { json: { plan, note: note.trim() || undefined, captchaToken: captcha.token ?? undefined } });
      onDone(plan);
    } catch (err) {
      setError(errorMessage(err));
      captcha.reset();
    } finally { setSending(false); }
  };
  return (
    <dialog ref={ref} aria-labelledby="int-title" onCancel={(e) => { e.preventDefault(); onClose(); }} className="m-auto w-[min(520px,calc(100vw-2rem))] rounded-2xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-zinc-950/55">
      <form onSubmit={submit}>
        <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-6 pb-4 pt-5">
          <div>
            <h2 id="int-title" className="text-lg font-semibold">Interested in {NAMES[plan]}?</h2>
            <p className="mt-0.5 text-sm text-zinc-500">Paid plans aren't on sale yet. Tell us what you need and we'll email you when it's ready.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Close"><X className="size-4" aria-hidden /></button>
        </div>
        <div className="space-y-4 px-6 py-5">
          <Field label="Anything we should know? (optional)" hint="For example how many sites you need, or when you'd like to launch. Max 1000 characters.">
            {(id, d) => <Textarea id={id} aria-describedby={d} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />}
          </Field>
          <div ref={box} />
          {error && <Alert tone="error">{error}</Alert>}
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-100 bg-zinc-50 px-6 py-3.5">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={sending} disabled={captcha.required && !captcha.token}>Register interest</Button>
        </div>
      </form>
    </dialog>
  );
}
