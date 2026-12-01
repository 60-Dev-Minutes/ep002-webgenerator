import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ExternalLink, Search, Download } from "lucide-react";
import { api, errorMessage, newIdempotencyKey } from "../api.js";
import { Alert, Badge, Button, Card, Field, Input, Spinner, statusTone } from "../components/ui.js";
import { useProject } from "./Project.js";
import { useSession } from "../main.js";

interface Deployment { id: string; status: string; url: string | null; provider: string; createdAt: string; isRollback: boolean }
interface Quote { domain: string; ascii: string; display: string; registrable: boolean; reason?: string; currency?: string; registrationCost?: string; renewalCost?: string; quoteId: string | null; mode: string; premiumNotSupported: boolean; renewalNote: string }
interface DomainRow { id: string; hostname: string; display_hostname: string; status: string; instructions: { verify: { type: string; name: string; value: string }; route: { note?: string; type: string; name: string; value?: string }; untouched: string } }

export function Publish() {
  const { project } = useProject();
  const { ent } = useSession();
  const [deploys, setDeploys] = useState<Deployment[] | null>(null);
  const [domains, setDomains] = useState<{ items: DomainRow[]; orders: { id: string; display_hostname: string; status: string; provider_mode: string }[] } | null>(null);
  const [query, setQuery] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [connect, setConnect] = useState("");
  const [msg, setMsg] = useState<{ tone: "info" | "error" | "success" | "warn"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reg, setReg] = useState({ name: "", organization: "", email: "", phone: "", street: "", city: "", state: "", postalCode: "", countryCode: "NZ" });
  const paid = ent.capabilities.includes("custom_domain");

  const load = async () => {
    setDeploys((await api<{ items: Deployment[] }>(`/projects/${project.id}/deployments`)).items);
    setDomains(await api(`/projects/${project.id}/domains`));
  };
  useEffect(() => void load().catch((e) => setMsg({ tone: "error", text: errorMessage(e) })), [project.id]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setMsg(null);
    try { await fn(); } catch (e) { setMsg({ tone: "error", text: errorMessage(e) }); } finally { setBusy(null); }
  };
  const check = (e: FormEvent) => { e.preventDefault(); void run("check", async () => setQuote(await api<Quote>(`/projects/${project.id}/domains/check`, { json: { domain: query } }))); };
  const order = () => run("order", async () => {
    if (!quote?.quoteId) return;
    if (!confirm(`Confirm ${quote.mode === "live" ? "REAL" : "SANDBOX (simulated)"} registration of ${quote.display} for ${quote.registrationCost} ${quote.currency} (1 year). Registrations are non-refundable.`)) return;
    const r = await api<{ status: string; message?: string }>(`/projects/${project.id}/domains/orders`, { idem: newIdempotencyKey("dom"), json: { quoteId: quote.quoteId, confirm: { domain: quote.ascii, price: quote.registrationCost, currency: quote.currency, termYears: 1, registrantIsCustomer: true, acceptRegistrarTerms: true, understandNonRefundable: true }, registrant: { ...reg, organization: reg.organization || undefined } } });
    setMsg({ tone: "success", text: `${r.message ?? "Order submitted"} Status: ${r.status}.` });
    setQuote(null);
    await load();
  });
  const doConnect = (e: FormEvent) => { e.preventDefault(); void run("connect", async () => { await api(`/projects/${project.id}/domains/connect`, { json: { domain: connect } }); setConnect(""); await load(); }); };
  const verify = (d: DomainRow) => run(`v-${d.id}`, async () => { const r = await api<{ verified: boolean; message?: string; status: string }>(`/projects/${project.id}/domains/${d.id}/verify`, { json: {} }); setMsg({ tone: r.verified ? "success" : "warn", text: r.message ?? `Status: ${r.status}` }); await load(); });
  const detach = (d: DomainRow) => run(`d-${d.id}`, async () => { if (!confirm(`Disconnect ${d.display_hostname}? You keep ownership of the domain.`)) return; const r = await api<{ message: string }>(`/projects/${project.id}/domains/${d.id}`, { method: "DELETE" }); setMsg({ tone: "info", text: r.message }); await load(); });

  if (!deploys || !domains) return <Spinner />;
  const ready = deploys.find((d) => d.status === "ready");
  return (
    <div className="space-y-6">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card title="Preview website" description="Hosted on Cloudflare Pages. Preview sites are labelled as demos, excluded from search engines, and the form doesn't send messages.">
        {ready?.url ? (
          <div className="flex flex-wrap items-center gap-3">
            <a href={ready.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 font-medium underline"><ExternalLink className="size-4" aria-hidden /> {ready.url}</a>
            {ready.provider === "fixture" && <Badge tone="amber">FIXTURE deployment (not a real URL)</Badge>}
          </div>
        ) : <p className="text-sm text-zinc-500">No successful publish yet.</p>}
        <p className="mt-3 text-xs text-zinc-500">Anyone with this link can open it. It's not private, so real contact details are hidden unless you chose to show them.</p>
        <ul className="mt-4 space-y-1 text-sm">{deploys.slice(0, 5).map((d) => <li key={d.id} className="flex gap-2"><Badge tone={statusTone(d.status)}>{d.status}</Badge><span className="text-xs text-zinc-500">{new Date(d.createdAt).toLocaleString()}</span>{d.isRollback && <Badge tone="violet">rollback</Badge>}</li>)}</ul>
      </Card>

      <Card title="Go live" description="Publishing on your own domain needs a paid plan. Live commercial publishing isn't enabled in this demo environment yet.">
        <div className="flex flex-wrap gap-3">
          <Link to="/billing"><Button variant={paid ? "secondary" : "primary"}>{paid ? "Manage plan" : "See plans"}</Button></Link>
          {ent.capabilities.includes("source_export") && <a href={`/api/v1/projects/${project.id}/export`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 text-sm font-medium hover:bg-zinc-100"><Download className="size-4" aria-hidden /> Export website (ZIP)</a>}
        </div>
      </Card>

      <Card title="Register a new domain" description="Availability and prices come from Cloudflare Registrar. In this environment orders run in the registrar SANDBOX: nothing is bought.">
        <form onSubmit={check} className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1"><Field label="Domain name">{(id) => <Input id={id} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="kowhaigarden.com" />}</Field></div>
          <Button type="submit" variant="secondary" loading={busy === "check"} disabled={query.length < 4}><Search className="size-4" aria-hidden /> Check</Button>
        </form>
        {quote && (
          <div className="mt-4 rounded-lg border border-zinc-200 p-4 text-sm">
            <p className="font-medium">{quote.display}{quote.display !== quote.ascii && <span className="text-zinc-500"> ({quote.ascii})</span>}</p>
            {quote.registrable && quote.quoteId ? (
              <>
                <p className="mt-1">Available · {quote.registrationCost} {quote.currency} first year · renews at {quote.renewalCost} {quote.currency}/year <Badge tone={quote.mode === "live" ? "red" : "amber"}>{quote.mode === "live" ? "LIVE" : "SANDBOX"}</Badge></p>
                <p className="mt-1 text-xs text-zinc-500">{quote.renewalNote} Quote valid 5 minutes. Taxes and fees are shown at confirmation where applicable.</p>
                <fieldset className="mt-4 grid gap-3 sm:grid-cols-2">
                  <legend className="mb-1 text-sm font-medium">Registrant (the legal owner of the domain: you)</legend>
                  {([["name", "Full name"], ["organization", "Organisation (optional)"], ["email", "Email"], ["phone", "Phone (+64.211234567)"], ["street", "Street address"], ["city", "City"], ["state", "Region (optional)"], ["postalCode", "Postcode"], ["countryCode", "Country code (e.g. NZ)"]] as const).map(([k, l]) => (
                    <Field key={k} label={l}>{(id) => <Input id={id} value={reg[k]} onChange={(e) => setReg({ ...reg, [k]: k === "countryCode" ? e.target.value.toUpperCase().slice(0, 2) : e.target.value })} />}</Field>
                  ))}
                  <p className="text-xs text-zinc-500 sm:col-span-2">These details go straight to the registrar and aren't stored by SiteForge.</p>
                </fieldset>
                <Button className="mt-3" onClick={order} loading={busy === "order"} disabled={!paid && quote.mode === "live"}>{quote.mode === "live" ? "Buy domain" : "Run sandbox registration"}</Button>
              </>
            ) : <p className="mt-1 text-red-700">Not available{quote.reason ? `: ${quote.reason.replace(/_/g, " ")}` : ""}{quote.premiumNotSupported ? " (premium domains aren't supported)" : ""}. Try another name or connect a domain you already own.</p>}
          </div>
        )}
        {domains.orders.length > 0 && <ul className="mt-4 space-y-1 text-sm">{domains.orders.map((o) => <li key={o.id} className="flex gap-2"><Badge tone={statusTone(o.status)}>{o.status}</Badge> {o.display_hostname} <Badge tone="amber">{o.provider_mode}</Badge></li>)}</ul>}
      </Card>

      <Card title="Connect a domain you already own" description="We'll show you exactly which DNS records to add. We never change your other records (like email).">
        {!paid && <Alert tone="info">Connecting a domain needs a paid plan.</Alert>}
        <form onSubmit={doConnect} className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1"><Field label="Domain or subdomain" hint="Tip: use www.yourdomain.com if your DNS isn't on Cloudflare.">{(id, d) => <Input id={id} aria-describedby={d} value={connect} onChange={(e) => setConnect(e.target.value)} placeholder="www.example.com" disabled={!paid} />}</Field></div>
          <Button type="submit" variant="secondary" disabled={!paid || connect.length < 4} loading={busy === "connect"}>Connect</Button>
        </form>
        <ul className="mt-4 space-y-4">
          {domains.items.map((d) => (
            <li key={d.id} className="rounded-lg border border-zinc-200 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{d.display_hostname}</span><Badge tone={statusTone(d.status)}>{d.status.replace(/_/g, " ")}</Badge>
                <div className="ml-auto flex gap-2"><Button size="sm" variant="secondary" onClick={() => verify(d)} loading={busy === `v-${d.id}`}>Check DNS</Button><Button size="sm" variant="ghost" onClick={() => detach(d)}>Disconnect</Button></div>
              </div>
              <p className="mt-3 font-medium">1. Prove ownership: add this TXT record</p>
              <code className="mt-1 block overflow-x-auto rounded bg-zinc-100 p-2 text-xs">{d.instructions.verify.type} {d.instructions.verify.name} "{d.instructions.verify.value}"</code>
              <p className="mt-3 font-medium">2. Point the domain at your site</p>
              <p className="text-xs text-zinc-600">{d.instructions.route.note ?? `${d.instructions.route.type} ${d.instructions.route.name} → ${d.instructions.route.value}`}</p>
              <p className="mt-2 text-xs text-zinc-500">{d.instructions.untouched}</p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
