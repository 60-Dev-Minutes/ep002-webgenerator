import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Upload, Sparkles, Trash2 } from "lucide-react";
import type { QuestionnaireDraft } from "@siteforge/contracts";
import { localeLabel, SUPPORTED_CONTENT_LOCALES } from "@siteforge/i18n";
import { api, ApiError, errorMessage, newIdempotencyKey } from "../api.js";
import { Alert, Button, Card, Field, Input, Select, Spinner, Textarea } from "../components/ui.js";
import { useProject } from "./Project.js";

type SaveState = "idle" | "saving" | "saved" | "conflict" | "error";
const GOALS = [["leads", "Get enquiries / leads"], ["information", "Inform customers"], ["sales_enquiries", "Sales enquiries"], ["portfolio", "Show my work"], ["bookings_enquiries", "Booking requests"]] as const;
const TONES = ["friendly", "professional", "playful", "luxurious", "technical", "warm", "bold", "calm"] as const;
const PAGES = ["home", "about", "services", "pricing", "gallery", "faq", "contact", "blog"] as const;

export function Questionnaire() {
  const { project, reload } = useProject();
  const nav = useNavigate();
  const [data, setData] = useState<QuestionnaireDraft | null>(null);
  const [version, setVersion] = useState(0);
  const [save, setSave] = useState<SaveState>("idle");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [assets, setAssets] = useState<{ id: string; purpose: string; name: string; mime: string }[]>([]);
  const dirty = useRef(false);
  const versionRef = useRef(0);

  useEffect(() => {
    api<{ version: number; data: QuestionnaireDraft }>(`/projects/${project.id}/questionnaire`).then((r) => {
      setData({ businessName: project.name, defaultLocale: "en-NZ", locales: ["en-NZ"], goals: [], singlePage: true, ...r.data });
      setVersion(r.version);
      versionRef.current = r.version;
    });
    api<{ items: typeof assets }>(`/projects/${project.id}/assets`).then((r) => setAssets(r.items));
  }, [project.id, project.name]);

  // Debounced autosave with optimistic concurrency.
  useEffect(() => {
    if (!data || !dirty.current || save === "conflict") return;
    const t = setTimeout(async () => {
      setSave("saving");
      try {
        const r = await api<{ version: number }>(`/projects/${project.id}/questionnaire`, { method: "PUT", json: { baseVersion: versionRef.current, data: clean(data) } });
        versionRef.current = r.version;
        setVersion(r.version);
        dirty.current = false;
        setSave("saved");
        setErrors({});
      } catch (e) {
        if (e instanceof ApiError && e.code === "STALE_REVISION") setSave("conflict");
        else {
          setSave("error");
          if (e instanceof ApiError && e.fieldErrors) setErrors(Object.fromEntries(Object.entries(e.fieldErrors).map(([k, v]) => [k.replace(/^data\./, ""), v[0] ?? ""])));
        }
      }
    }, 800);
    return () => clearTimeout(t);
  }, [data, project.id, save]);

  if (!data) return <Spinner />;
  const set = <K extends keyof QuestionnaireDraft>(k: K, v: QuestionnaireDraft[K]) => {
    dirty.current = true;
    setSave("idle");
    setData({ ...data, [k]: v });
  };
  const toggle = <T extends string>(k: "goals" | "tone" | "pages", v: T, max: number) => {
    const cur = (data[k] as T[] | undefined) ?? [];
    set(k, (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v].slice(0, max)) as never);
  };

  const upload = async (file: File, purpose: "logo" | "photo") => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("purpose", purpose);
    fd.append("rightsAttested", data.uploadRightsAttested ? "true" : "false");
    try {
      const r = await api<{ id: string }>(`/projects/${project.id}/assets`, { body: fd });
      setAssets([...assets, { id: r.id, purpose, name: file.name, mime: file.type }]);
      if (purpose === "logo") set("logoAssetId", r.id);
      else set("photoAssetIds", [...(data.photoAssetIds ?? []), r.id]);
    } catch (e) {
      setSubmitError(errorMessage(e));
    }
  };

  const generate = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (dirty.current) {
        const r = await api<{ version: number }>(`/projects/${project.id}/questionnaire`, { method: "PUT", json: { baseVersion: versionRef.current, data: clean(data) } });
        versionRef.current = r.version;
        dirty.current = false;
      }
      const v = await api<{ ok: boolean; fieldErrors?: Record<string, string> }>(`/projects/${project.id}/questionnaire/validate`, { json: {} });
      if (!v.ok) { setErrors(v.fieldErrors ?? {}); setSubmitError("Please complete the highlighted questions."); return; }
      await api(`/projects/${project.id}/concept-jobs`, { json: { confirmCredit: false }, idem: newIdempotencyKey("concepts") });
      await reload();
      nav(`/projects/${project.id}/concepts`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "ENTITLEMENT_REQUIRED" && confirm(`${e.message}`)) {
        await api(`/projects/${project.id}/concept-jobs`, { json: { confirmCredit: true }, idem: newIdempotencyKey("concepts") }).then(() => nav(`/projects/${project.id}/concepts`)).catch((x) => setSubmitError(errorMessage(x)));
      } else setSubmitError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const saveLabel = { idle: dirty.current ? "Unsaved changes" : version ? "All changes saved" : "", saving: "Saving…", saved: "All changes saved", conflict: "Changed in another tab: reload to continue", error: "Couldn't save. Check the highlighted fields." }[save];
  const err = (k: string) => errors[k];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
      <div className="space-y-6">
        {save === "conflict" && <Alert tone="warn" title="This questionnaire changed elsewhere">Your latest edits weren't saved. <button className="underline" onClick={() => location.reload()}>Reload</button> to see the newest version.</Alert>}
        <Card title="Your business" description="The minimum: name, description, goal and language. Everything else improves the result.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name" required error={err("businessName")}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!err("businessName")} value={data.businessName ?? ""} onChange={(e) => set("businessName", e.target.value)} maxLength={120} />}</Field>
            <Field label="Tagline" hint="Optional short slogan">{(id, d) => <Input id={id} aria-describedby={d} value={data.tagline ?? ""} onChange={(e) => set("tagline", e.target.value)} maxLength={160} />}</Field>
            <Field label="Industry">{(id) => <Input id={id} value={data.industry ?? ""} onChange={(e) => set("industry", e.target.value)} maxLength={120} placeholder="e.g. Landscape design" />}</Field>
            <Field label="Region you serve">{(id) => <Input id={id} value={data.region ?? ""} onChange={(e) => set("region", e.target.value)} maxLength={200} />}</Field>
          </div>
          <div className="mt-4 space-y-4">
            <Field label="What does the business do?" required hint="A few sentences. We won't invent facts beyond what you write." error={err("description")}>{(id, d) => <Textarea id={id} aria-describedby={d} aria-invalid={!!err("description")} value={data.description ?? ""} onChange={(e) => set("description", e.target.value)} maxLength={3000} />}</Field>
            <Field label="Who are your customers?">{(id) => <Textarea id={id} value={data.targetAudience ?? ""} onChange={(e) => set("targetAudience", e.target.value)} maxLength={1000} className="min-h-16" />}</Field>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Main goals of the website <span className="text-red-600" aria-hidden>*</span></legend>
              <div className="flex flex-wrap gap-2">{GOALS.map(([v, l]) => <Chip key={v} on={(data.goals ?? []).includes(v)} onClick={() => toggle("goals", v, 5)}>{l}</Chip>)}</div>
              {err("goals") && <p className="mt-1 text-xs text-red-700" role="alert">{err("goals")}</p>}
            </fieldset>
          </div>
        </Card>

        <Card title="Products and services" description="List what you actually offer. Price notes are only shown if you add them.">
          <ServicesEditor value={data.productsServices ?? []} onChange={(v) => set("productsServices", v)} />
        </Card>

        <Card title="Contact and preview privacy">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contact email">{(id) => <Input id={id} type="email" value={data.contact?.email ?? ""} onChange={(e) => set("contact", { ...data.contact, email: e.target.value })} />}</Field>
            <Field label="Phone">{(id) => <Input id={id} value={data.contact?.phone ?? ""} onChange={(e) => set("contact", { ...data.contact, phone: e.target.value })} maxLength={40} />}</Field>
            <Field label="Address">{(id) => <Input id={id} value={data.contact?.address ?? ""} onChange={(e) => set("contact", { ...data.contact, address: e.target.value })} maxLength={300} />}</Field>
            <Field label="Preferred call to action">{(id) => (
              <Select id={id} value={data.ctaType ?? "contact_form"} onChange={(e) => set("ctaType", e.target.value as QuestionnaireDraft["ctaType"])}>
                <option value="contact_form">Contact form</option><option value="call">Phone call</option><option value="email">Email</option><option value="visit">Visit us</option>
              </Select>
            )}</Field>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={!!data.showRealDataInPreview} onChange={(e) => set("showRealDataInPreview", e.target.checked)} />
            <span>Show my real contact details on the shareable preview. <span className="text-zinc-500">Off by default: preview links are public to anyone who has them.</span></span>
          </label>
        </Card>

        <Card title="Look, language and pages">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Main language" required error={err("defaultLocale")}>{(id) => (
              <Select id={id} value={data.defaultLocale ?? "en-NZ"} onChange={(e) => set("defaultLocale", e.target.value)}>
                {SUPPORTED_CONTENT_LOCALES.map((l) => <option key={l} value={l}>{localeLabel(l)} ({l})</option>)}
              </Select>
            )}</Field>
            <Field label="Style words" hint="e.g. natural, calm, earthy">{(id) => <Input id={id} value={data.styleDescriptors ?? ""} onChange={(e) => set("styleDescriptors", e.target.value)} maxLength={500} />}</Field>
          </div>
          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-medium">Website languages <span className="text-zinc-500">(translations are drafts until you review them)</span></legend>
            <div className="flex flex-wrap gap-2">{SUPPORTED_CONTENT_LOCALES.map((l) => <Chip key={l} on={(data.locales ?? []).includes(l)} onClick={() => toggle("locales" as "pages", l as never, 6)}>{localeLabel(l)}</Chip>)}</div>
            {err("locales") && <p className="mt-1 text-xs text-red-700" role="alert">{err("locales")}</p>}
          </fieldset>
          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-medium">Tone of voice (up to 3)</legend>
            <div className="flex flex-wrap gap-2">{TONES.map((t) => <Chip key={t} on={(data.tone ?? []).includes(t)} onClick={() => toggle("tone", t, 3)}>{t}</Chip>)}</div>
          </fieldset>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="sp" checked={data.singlePage !== false} onChange={() => set("singlePage", true)} /> Single page</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="sp" checked={data.singlePage === false} onChange={() => set("singlePage", false)} /> Multiple pages</label>
          </div>
          {data.singlePage === false && <div className="mt-3 flex flex-wrap gap-2">{PAGES.map((p) => <Chip key={p} on={(data.pages ?? []).includes(p)} onClick={() => toggle("pages", p, 9)}>{p}</Chip>)}</div>}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Preferred brand colour" hint="Optional">{(id) => <Input id={id} type="color" className="h-10 w-20 p-1" value={data.preferredColors?.[0] ?? "#2F5D50"} onChange={(e) => set("preferredColors", [e.target.value.toUpperCase()])} />}</Field>
            <Field label="Layout references" hint="Describe or paste links. We store them as text only and never fetch them.">{(id) => <Input id={id} value={(data.layoutReferences ?? []).join(" | ")} onChange={(e) => set("layoutReferences", e.target.value ? e.target.value.split("|").map((x) => x.trim()).slice(0, 5) : [])} />}</Field>
          </div>
        </Card>

        <Card title="Logo and photos" description="PNG, JPEG, WebP or simple SVG, up to 10 MB. Metadata like location is stripped.">
          <label className="mb-3 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={!!data.uploadRightsAttested} onChange={(e) => set("uploadRightsAttested", e.target.checked)} />
            <span>I own these files or have permission to use them on my website.</span>
          </label>
          <div className="flex flex-wrap gap-3">
            <FileButton label="Upload logo" disabled={!data.uploadRightsAttested} onFile={(f) => upload(f, "logo")} />
            <FileButton label="Upload photos" disabled={!data.uploadRightsAttested} onFile={(f) => upload(f, "photo")} />
          </div>
          {data.logoAssetId && <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!data.preserveLogo} onChange={(e) => set("preserveLogo", e.target.checked)} /> Keep my logo exactly as it is</label>}
          {assets.length > 0 && <ul className="mt-3 space-y-1 text-sm">{assets.map((a) => <li key={a.id} className="flex items-center gap-2"><span className="text-zinc-500">{a.purpose}:</span> {a.name} <button aria-label={`Remove ${a.name}`} className="text-zinc-400 hover:text-red-600" onClick={async () => { await api(`/assets/${a.id}`, { method: "DELETE" }); setAssets(assets.filter((x) => x.id !== a.id)); }}><Trash2 className="size-3.5" /></button></li>)}</ul>}
        </Card>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <Card>
          <p className="text-sm text-zinc-600" aria-live="polite">{saveLabel}</p>
          <Button className="mt-3 w-full" onClick={generate} loading={submitting}><Sparkles className="size-4" aria-hidden /> Generate 3 concepts</Button>
          <p className="mt-2 text-xs text-zinc-500">Usually takes 1–3 minutes. Your first concept batch is included.</p>
          {submitError && <div className="mt-3"><Alert tone="error">{submitError}</Alert></div>}
        </Card>
        <Alert tone="info">Missing copy can be suggested by AI and is clearly marked as a placeholder. We never invent reviews, prices or credentials.</Alert>
      </aside>
    </div>
  );
}

function clean(d: QuestionnaireDraft): QuestionnaireDraft {
  const c = { ...d };
  if (c.productsServices) c.productsServices = c.productsServices.filter((s) => s.name.trim());
  if (c.contact) c.contact = Object.fromEntries(Object.entries(c.contact).filter(([, v]) => v !== "")) as QuestionnaireDraft["contact"];
  return c;
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-3 py-1 text-sm ${on ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-500"}`}>{children}</button>;
}

function FileButton({ label, onFile, disabled }: { label: string; onFile: (f: File) => void; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} tabIndex={-1} aria-hidden />
      <Button type="button" variant="secondary" disabled={disabled} onClick={() => ref.current?.click()}><Upload className="size-4" aria-hidden /> {label}</Button>
    </>
  );
}

function ServicesEditor({ value, onChange }: { value: NonNullable<QuestionnaireDraft["productsServices"]>; onChange: (v: NonNullable<QuestionnaireDraft["productsServices"]>) => void }) {
  return (
    <div className="space-y-3">
      {value.map((s, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_120px_auto]">
          <Input aria-label={`Service ${i + 1} name`} value={s.name} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Name" maxLength={120} />
          <Input aria-label={`Service ${i + 1} description`} value={s.description ?? ""} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder="Short description" maxLength={500} />
          <Input aria-label={`Service ${i + 1} price note`} value={s.priceNote ?? ""} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, priceNote: e.target.value || undefined } : x)))} placeholder="Price (optional)" maxLength={60} />
          <Button type="button" variant="ghost" size="sm" aria-label={`Remove service ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" disabled={value.length >= 20} onClick={() => onChange([...value, { name: "" }])}>Add a service</Button>
    </div>
  );
}
