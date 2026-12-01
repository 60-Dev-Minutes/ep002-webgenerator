import { useEffect, useState } from "react";
import { api, errorMessage } from "../api.js";
import { Alert, Badge, Button, Card, Field, Input, Spinner } from "../components/ui.js";

interface Status {
  environment: string;
  jobs: { status: string; n: number }[];
  pagesProjects: { used: number; limit: number; reserve: number };
  flags: { key: string; enabled: number; reason: string | null; updated_at: string }[];
  budget: { day: string; spentMicros: number; capMicros: number; pct: number; capReason: string | null; alert: string | null };
  providers: { text: string; deploy: string; registrar: string };
}
const ALL_FLAGS = ["ai_generation", "deployments", "public_signup", "email_delivery", "stripe_checkout", "registrar_sandbox", "registrar_live", "custom_domains", "live_publishing", "real_contact_forms"];

interface Mfa { enrolled: boolean; pending: boolean; stepUpUntil: string | null }

/** Authenticator enrollment and per-session step-up (required for any admin change). */
function MfaPanel({ mfa, onChange }: { mfa: Mfa; onChange: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const verify = async () => {
    setErr(null);
    try { await api("/admin/mfa/verify", { json: { code } }); setCode(""); setSetup(null); onChange(); } catch (e) { setErr(errorMessage(e)); }
  };
  return (
    <Card title="Admin security" description="Admin tools need an authenticator app. Every admin change needs a code from it, valid for 10 minutes in this session.">
      {!mfa.enrolled && !setup && <Button onClick={async () => { try { setSetup(await api("/admin/mfa/enroll", { json: {} })); } catch (e) { setErr(errorMessage(e)); } }}>Set up authenticator</Button>}
      {setup && (
        <div className="space-y-2 text-sm">
          <p>Add this key to your authenticator app (1Password, Google Authenticator, …), or open the link on your phone:</p>
          <code className="block rounded bg-zinc-100 p-2 font-mono tracking-wider">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          <a className="text-xs underline" href={setup.otpauthUri}>Open in authenticator app</a>
        </div>
      )}
      {(setup || mfa.enrolled) && (
        <div className="mt-3 flex items-end gap-2">
          <Field label={mfa.stepUpUntil ? `Confirmed until ${new Date(mfa.stepUpUntil).toLocaleTimeString()}` : "6-digit code"}>{(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="w-32" />}</Field>
          <Button onClick={verify} disabled={code.length !== 6}>{setup ? "Finish setup" : "Confirm"}</Button>
        </div>
      )}
      {err && <div className="mt-3"><Alert tone="error">{err}</Alert></div>}
    </Card>
  );
}

export function Admin() {
  const [s, setS] = useState<Status | null>(null);
  const [mfa, setMfa] = useState<Mfa | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setError(null);
    const m = await api<Mfa>("/admin/mfa").catch((e) => { setError(errorMessage(e)); return null; });
    setMfa(m);
    if (m?.enrolled) await api<Status>("/admin/status").then(setS).catch((e) => setError(errorMessage(e)));
  };
  useEffect(() => void load(), []);
  const flip = async (key: string, enabled: boolean) => {
    const reason = prompt(`Reason for ${enabled ? "enabling" : "disabling"} ${key}?`);
    if (!reason) return;
    try { await api("/admin/flags", { json: { key, enabled, reason } }); await load(); } catch (e) { setError(errorMessage(e)); }
  };
  if (!mfa) return error ? <Alert tone="error">{error}</Alert> : <Spinner />;
  if (!mfa.enrolled || !s) return <div className="space-y-4">{error && <Alert tone="error">{error}</Alert>}<MfaPanel mfa={mfa} onChange={load} /></div>;
  const flag = (k: string) => s.flags.find((f) => f.key === k);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Operations ({s.environment})</h1>
      {error && <Alert tone="error">{error}</Alert>}
      <MfaPanel mfa={mfa} onChange={load} />
      <div className="grid gap-4 md:grid-cols-3">
        <Card title="AI budget today">
          <p className="text-2xl font-semibold">${(s.budget.spentMicros / 1e6).toFixed(2)} <span className="text-sm text-zinc-500">of ${(s.budget.capMicros / 1e6).toFixed(2)}</span></p>
          {s.budget.alert && <Badge tone="red">alert {s.budget.alert}</Badge>}
          {s.budget.capReason && <Alert tone="warn">{s.budget.capReason}: AI calls are blocked (fail closed).</Alert>}
        </Card>
        <Card title="Hosting capacity"><p className="text-2xl font-semibold">{s.pagesProjects.used} <span className="text-sm text-zinc-500">/ {s.pagesProjects.limit - s.pagesProjects.reserve} usable (reserve {s.pagesProjects.reserve})</span></p></Card>
        <Card title="Providers"><p className="text-sm">AI: <Badge tone={s.providers.text === "fixture" ? "amber" : "green"}>{s.providers.text}</Badge></p><p className="text-sm">Deploy: <Badge tone={s.providers.deploy === "fixture" ? "amber" : "green"}>{s.providers.deploy}</Badge></p><p className="text-sm">Registrar: <Badge tone="amber">{s.providers.registrar}</Badge></p></Card>
      </div>
      <Card title="Jobs"><ul className="flex flex-wrap gap-3 text-sm">{s.jobs.map((j) => <li key={j.status}><Badge>{j.status}</Badge> {j.n}</li>)}</ul></Card>
      <Card title="Kill switches and feature flags" description="Deny by default. Changes are audited and need a recent sign-in.">
        <ul className="divide-y divide-zinc-100">
          {ALL_FLAGS.map((k) => {
            const f = flag(k);
            const on = f?.enabled === 1;
            return (
              <li key={k} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="w-44 font-mono">{k}</span>
                <Badge tone={on ? "green" : "neutral"}>{on ? "on" : "off"}</Badge>
                <span className="flex-1 text-xs text-zinc-500">{f?.reason ?? ""}</span>
                <Button size="sm" variant={on ? "danger" : "secondary"} onClick={() => flip(k, !on)}>{on ? "Turn off" : "Turn on"}</Button>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
