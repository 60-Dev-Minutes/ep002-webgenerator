import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Undo2, Redo2, Wand2, Languages, History, Rocket, ExternalLink, Trash2, Plus, Search as SearchIcon, PanelRight } from "lucide-react";
import type { PatchOp, Site, Section, SectionKind } from "@siteforge/contracts";
import { SECTION_VARIANTS } from "@siteforge/contracts";
import { localeLabel } from "@siteforge/i18n";
import { pagePath } from "@siteforge/renderer";
import { api, ApiError, errorMessage, newIdempotencyKey, type Entitlements } from "../api.js";
import { Alert, Badge, Button, Card, Field, Input, Select, Spinner, Textarea, statusTone } from "../components/ui.js";
import { useJob, useProject } from "./Project.js";
import { useSession } from "../main.js";

interface Head { id: string; version: number; site: Site; publishIssues: string[] }
interface RevMeta { id: string; version: number; source: string; createdAt: string; createdBy: string }
interface Deployment { id: string; revisionId: string; status: string; url: string | null; provider: string; isRollback: boolean; createdAt: string; failure: { class: string; message: string } | null }
type Tab = "edit" | "sections" | "ai" | "languages" | "seo" | "history";

const LONG = /body|answer|quote|description|intro|subheading|consentText|text/;

export function Editor() {
  const { project, reload } = useProject();
  const { ent, refresh: refreshSession } = useSession();
  const [head, setHead] = useState<Head | null>(null);
  const [pending, setPending] = useState<PatchOp[]>([]);
  const [redo, setRedo] = useState<PatchOp[]>([]);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty" | "conflict" | "error">("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pageId, setPageId] = useState("home");
  const [locale, setLocale] = useState<string>("");
  const [selected, setSelected] = useState<{ section: string; field: string | null } | null>(null);
  const [tab, setTab] = useState<Tab>("edit");
  const [deploys, setDeploys] = useState<Deployment[]>([]);
  const [deployJob, setDeployJob] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const iframe = useRef<HTMLIFrameElement>(null);

  const loadHead = useCallback(async () => {
    const h = await api<Head>(`/projects/${project.id}/revisions/head`);
    setHead(h);
    setLocale((l) => l || h.site.defaultLocale);
    const t = await api<{ url: string }>(`/projects/${project.id}/preview-token`, { json: { version: h.version } });
    setPreviewUrl(t.url);
  }, [project.id]);
  const loadDeploys = useCallback(async () => setDeploys((await api<{ items: Deployment[] }>(`/projects/${project.id}/deployments`)).items), [project.id]);
  useEffect(() => { void loadHead(); void loadDeploys(); }, [loadHead, loadDeploys]);

  // Local optimistic view = head + pending ops (applied client-side for the form; server re-validates).
  const site = useMemo(() => (head ? applyLocal(head.site, pending) : null), [head, pending]);

  // Debounced autosave: pending ops → new immutable revision against the base version.
  useEffect(() => {
    if (!head || pending.length === 0 || saveState === "conflict" || saveState === "saving") return;
    setSaveState("dirty");
    const t = setTimeout(async () => {
      setSaveState("saving");
      try {
        await api(`/projects/${project.id}/revisions`, { json: { baseVersion: head.version, ops: pending }, headers: { "If-Match": `"v${head.version}"` } });
        setPending([]);
        setRedo([]);
        setSaveState("saved");
        setSaveError(null);
        await loadHead();
        await reload();
      } catch (e) {
        if (e instanceof ApiError && e.code === "STALE_REVISION") setSaveState("conflict");
        else { setSaveState("error"); setSaveError(errorMessage(e)); }
      }
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, head?.version]);

  // Visual editor bridge: typed messages from the sandboxed preview (opaque origin → verify window identity).
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!iframe.current || e.source !== iframe.current.contentWindow) return;
      const m = e.data as { sf?: number; type?: string; section?: unknown; field?: unknown };
      if (m?.sf !== 1 || m.type !== "select" || typeof m.section !== "string" || !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(m.section)) return;
      const [p, s] = m.section.split("/");
      setPageId(p!);
      setSelected({ section: s!, field: typeof m.field === "string" ? m.field.slice(0, 80) : null });
      setTab("edit");
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  const deployJobView = useJob(deployJob, async () => { setDeployJob(null); await loadDeploys(); await reload(); });

  if (!head || !site) return <Spinner label="Loading editor" />;
  const page = site.pages.find((p) => p.id === pageId) ?? site.pages[0]!;
  const push = (op: PatchOp) => { setPending((p) => [...p, op]); setRedo([]); };
  const undo = () => { setPending((p) => { if (!p.length) return p; setRedo((r) => [p[p.length - 1]!, ...r]); return p.slice(0, -1); }); };
  const redoOp = () => { setRedo((r) => { if (!r.length) return r; setPending((p) => [...p, r[0]!]); return r.slice(1); }); };
  const full = ent.capabilities.includes("cms_full");

  const framePath = previewUrl ? `${previewUrl.replace(/\/$/, "")}${pagePath(site, page, locale || site.defaultLocale, site.locales.map((l) => l.code))}` : null;
  const latestReady = deploys.find((d) => d.status === "ready");
  const publish = async () => {
    setNotice(null);
    try {
      const r = await api<{ jobId: string }>(`/projects/${project.id}/deployments`, { json: { revisionId: head.id, environment: "demo" }, idem: newIdempotencyKey("deploy") });
      setDeployJob(r.jobId);
    } catch (e) { setNotice(errorMessage(e)); }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white p-2">
          <Select aria-label="Page" className="w-40" value={page.id} onChange={(e) => setPageId(e.target.value)}>
            {site.pages.map((p) => <option key={p.id} value={p.id}>{p.navLabel[site.defaultLocale] ?? p.id}</option>)}
          </Select>
          <Select aria-label="Language" className="w-44" value={locale} onChange={(e) => setLocale(e.target.value)}>
            {site.locales.map((l) => <option key={l.code} value={l.code}>{localeLabel(l.code)} ({l.status})</option>)}
          </Select>
          <span className="ml-1 text-xs text-zinc-500" aria-live="polite">{{ saved: `Saved · v${head.version}`, saving: "Saving…", dirty: "Unsaved changes…", conflict: "Conflict", error: "Save failed" }[saveState]}</span>
          <div className="ml-auto flex gap-1">
            <Button variant="ghost" size="sm" onClick={undo} disabled={!pending.length} aria-label="Undo"><Undo2 className="size-4" /></Button>
            <Button variant="ghost" size="sm" onClick={redoOp} disabled={!redo.length} aria-label="Redo"><Redo2 className="size-4" /></Button>
            {latestReady?.url && <a href={latestReady.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-sm text-zinc-700 hover:bg-zinc-100"><ExternalLink className="size-4" aria-hidden /> Live preview</a>}
            <Button size="sm" onClick={publish} loading={!!deployJob} disabled={pending.length > 0}><Rocket className="size-4" aria-hidden /> Publish preview</Button>
          </div>
        </div>
        {saveState === "conflict" && <Alert tone="warn" title="Someone else changed this site">Your {pending.length} unsaved change(s) are kept here. <button className="font-medium underline" onClick={async () => { await loadHead(); setSaveState("dirty"); }}>Re-apply them to the latest version</button> or <button className="underline" onClick={async () => { setPending([]); await loadHead(); setSaveState("saved"); }}>discard them</button>.</Alert>}
        {saveError && <Alert tone="error">{saveError}</Alert>}
        {notice && <Alert tone="error">{notice}</Alert>}
        {deployJobView && deployJob && <Alert tone="info">Publishing preview… {deployJobView.status}</Alert>}
        {head.publishIssues.length > 0 && (
          <details className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <summary className="cursor-pointer font-medium">{head.publishIssues.length} item(s) to fix before going live</summary>
            <ul className="mt-2 list-disc pl-5">{head.publishIssues.map((i) => <li key={i}>{i}</li>)}</ul>
          </details>
        )}
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <p className="border-b border-zinc-100 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-500">Private draft preview (only you can see this). Click any text or section to edit it.</p>
          {framePath ? (
            <iframe ref={iframe} key={framePath} src={framePath} title="Draft preview" sandbox="allow-scripts" className="h-[75vh] w-full bg-white" />
          ) : <Spinner />}
        </div>
      </div>

      <aside className="space-y-3">
        <div role="tablist" aria-label="Editor panels" className="flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-white p-1">
          {([["edit", "Edit", PanelRight], ["sections", "Sections", ArrowDown], ["ai", "AI edit", Wand2], ["languages", "Languages", Languages], ["seo", "SEO", SearchIcon], ["history", "History", History]] as const).map(([k, l, I]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm ${tab === k ? "bg-zinc-900 text-white" : "text-zinc-700 hover:bg-zinc-100"}`}><I className="size-3.5" aria-hidden /> {l}</button>
          ))}
        </div>
        <div role="tabpanel">
          {tab === "edit" && <SectionForm site={site} pageId={page.id} sectionId={selected?.section ?? page.sections[0]?.id} focusField={selected?.field ?? null} locale={locale} onOp={push} onPick={(s) => setSelected({ section: s, field: null })} />}
          {tab === "sections" && <SectionsPanel site={site} pageId={page.id} onOp={push} full={full} locale={site.defaultLocale} />}
          {tab === "ai" && <AiPanel projectId={project.id} baseVersion={head.version} locale={locale} credits={ent.credits.balance} disabled={pending.length > 0} onApplied={async () => { await loadHead(); await refreshSession(); }} />}
          {tab === "languages" && <LanguagesPanel projectId={project.id} site={site} baseVersion={head.version} onOp={push} onDone={loadHead} disabled={pending.length > 0} />}
          {tab === "seo" && <SeoPanel site={site} pageId={page.id} locale={locale} onOp={push} />}
          {tab === "history" && <HistoryPanel projectId={project.id} deploys={deploys} headVersion={head.version} onRollback={(jobId) => setDeployJob(jobId)} />}
        </div>
        {!full && <Alert tone="info">Free plan: edit text, images, SEO and languages. Layout and theme changes need Sponsored Starter or a paid plan.</Alert>}
      </aside>
    </div>
  );
}

/** Mirror of server-side applyPatch for instant feedback (server remains the authority). */
function applyLocal(site: Site, ops: PatchOp[]): Site {
  const s: Site = structuredClone(site);
  for (const op of ops) {
    if (op.op === "set_seo") { const p = s.pages.find((x) => x.id === op.pageId); if (p) p.seo[op.locale] = op.seo; continue; }
    if (op.op === "set_locale_status") { const l = s.locales.find((x) => x.code === op.locale); if (l) { l.status = op.status; if (op.enabled !== undefined) l.enabled = op.enabled; } continue; }
    if (op.op === "set_theme") { s.theme = { ...s.theme, ...op.theme, colors: { ...s.theme.colors, ...(op.theme.colors ?? {}) }, fonts: { ...s.theme.fonts, ...(op.theme.fonts ?? {}) } }; continue; }
    const p = s.pages.find((x) => x.id === op.pageId);
    if (!p) continue;
    if (op.op === "add_section") { p.sections.splice(op.index, 0, op.section); continue; }
    const i = p.sections.findIndex((x) => x.id === op.sectionId);
    if (i < 0) continue;
    const sec = p.sections[i]!;
    if (op.op === "set_visibility") sec.visible = op.visible;
    else if (op.op === "remove_section") p.sections.splice(i, 1);
    else if (op.op === "move_section") { p.sections.splice(i, 1); p.sections.splice(op.toIndex, 0, sec); }
    else if (op.op === "set_variant") (sec as { variant: string }).variant = op.variant;
    else if (op.op === "set_field") {
      const content = ((sec.content as Record<string, Record<string, unknown>>)[op.locale] ??= structuredClone(Object.values(sec.content)[0] as Record<string, unknown>));
      const parts = op.path.split(".");
      let cur: Record<string, unknown> = content;
      for (const k of parts.slice(0, -1)) cur = cur[k] as Record<string, unknown>;
      cur[parts[parts.length - 1]!] = op.value;
    }
  }
  return s;
}

function SectionForm({ site, pageId, sectionId, focusField, locale, onOp, onPick }: { site: Site; pageId: string; sectionId: string | undefined; focusField: string | null; locale: string; onOp: (o: PatchOp) => void; onPick: (s: string) => void }) {
  const page = site.pages.find((p) => p.id === pageId)!;
  const section = page.sections.find((s) => s.id === sectionId) ?? page.sections[0];
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusField) return;
    const el = formRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(focusField)}"]`);
    el?.focus();
  }, [focusField, sectionId]);
  if (!section) return <Card><p className="text-sm text-zinc-500">This page has no sections.</p></Card>;
  const content = (section.content as Record<string, Record<string, unknown>>)[locale] ?? (section.content as Record<string, Record<string, unknown>>)[site.defaultLocale] ?? {};
  const missing = !(section.content as Record<string, unknown>)[locale];
  return (
    <Card title={<span className="capitalize">{section.kind.replace("-", " ")}</span>} description={`${page.navLabel[site.defaultLocale] ?? page.id} · ${localeLabel(locale)}`} actions={
      <Select aria-label="Section" className="h-8 w-36 text-xs" value={section.id} onChange={(e) => onPick(e.target.value)}>{page.sections.map((s) => <option key={s.id} value={s.id}>{s.kind}: {s.id}</option>)}</Select>
    }>
      {missing && <div className="mb-3"><Alert tone="warn">Not translated yet. Editing creates the {localeLabel(locale)} version from the default language.</Alert></div>}
      {Object.values(section.provenance).includes("placeholder") && <div className="mb-3"><Alert tone="warn">Contains placeholder suggestions. Replace them with real details before going live.</Alert></div>}
      <div ref={formRef} key={`${section.id}:${locale}`} className="space-y-3">
        <Fields value={content} path="" onChange={(path, value) => onOp({ op: "set_field", pageId, sectionId: section.id, locale, path, value })} />
      </div>
    </Card>
  );
}

function Fields({ value, path, onChange }: { value: Record<string, unknown>; path: string; onChange: (path: string, v: string | boolean) => void }) {
  return (
    <>
      {Object.entries(value).map(([k, v]) => {
        const p = path ? `${path}.${k}` : k;
        if (k === "assetId" || k === "fields" || k === "icon") return null;
        if (typeof v === "string") return (
          <Field key={p} label={labelFor(k)}>{(id) => LONG.test(k) || v.length > 90
            ? <Textarea id={id} data-path={p} defaultValue={v} onBlur={(e) => e.target.value !== v && onChange(p, e.target.value)} />
            : <Input id={id} data-path={p} defaultValue={v} onBlur={(e) => e.target.value !== v && onChange(p, e.target.value)} />}
          </Field>
        );
        if (typeof v === "boolean") return k === "isSample" ? (v ? <Badge key={p} tone="amber">Sample testimonial: replace before going live</Badge> : null) : (
          <label key={p} className="flex items-center gap-2 text-sm"><input type="checkbox" defaultChecked={v} onChange={(e) => onChange(p, e.target.checked)} /> {labelFor(k)}</label>
        );
        if (Array.isArray(v)) return (
          <fieldset key={p} className="space-y-2 rounded-lg border border-zinc-200 p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{labelFor(k)}</legend>
            {v.map((item, i) => typeof item === "string"
              ? <Input key={i} aria-label={`${labelFor(k)} ${i + 1}`} data-path={`${p}.${i}`} defaultValue={item} onBlur={(e) => e.target.value !== item && onChange(`${p}.${i}`, e.target.value)} />
              : item && typeof item === "object" ? <div key={i} className="space-y-2 border-t border-zinc-100 pt-2 first:border-0 first:pt-0"><Fields value={item as Record<string, unknown>} path={`${p}.${i}`} onChange={onChange} /></div> : null)}
          </fieldset>
        );
        if (v && typeof v === "object") return <fieldset key={p} className="space-y-2 rounded-lg border border-zinc-200 p-3"><legend className="px-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{labelFor(k)}</legend><Fields value={v as Record<string, unknown>} path={p} onChange={onChange} /></fieldset>;
        return null;
      })}
    </>
  );
}
const labelFor = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).replace("Cta", "Button").replace("Href", "Link");

const NEW_SECTION: Partial<Record<SectionKind, (l: string) => Record<string, unknown>>> = {
  cta: (l) => ({ [l]: { heading: "Ready to get started?", cta: { label: "Contact us", href: "#contact" } } }),
  faq: (l) => ({ [l]: { heading: "Questions", items: [{ question: "Your question?", answer: "Your answer." }] } }),
  features: (l) => ({ [l]: { heading: "Why choose us", items: [{ title: "Feature", description: "Describe it." }] } }),
  about: (l) => ({ [l]: { heading: "About us", body: "Tell your story." } }),
};

function SectionsPanel({ site, pageId, onOp, full, locale }: { site: Site; pageId: string; onOp: (o: PatchOp) => void; full: boolean; locale: string }) {
  const page = site.pages.find((p) => p.id === pageId)!;
  const [kind, setKind] = useState<SectionKind>("cta");
  return (
    <Card title="Sections" description="Reorder, hide, change layout variant or add sections.">
      <ol className="space-y-2">
        {page.sections.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2 rounded-lg border border-zinc-200 p-2 text-sm">
            <span className="flex-1"><span className="font-medium capitalize">{s.kind}</span> <span className="text-zinc-400">#{s.id}</span>{!s.visible && <Badge>hidden</Badge>}</span>
            <Select aria-label={`Layout of ${s.id}`} className="h-8 w-28 text-xs" disabled={!full} value={s.variant} onChange={(e) => onOp({ op: "set_variant", pageId, sectionId: s.id, variant: e.target.value })}>{SECTION_VARIANTS[s.kind].map((v) => <option key={v}>{v}</option>)}</Select>
            <Button variant="ghost" size="sm" aria-label={`Move ${s.id} up`} disabled={!full || i === 0} onClick={() => onOp({ op: "move_section", pageId, sectionId: s.id, toIndex: i - 1 })}><ArrowUp className="size-4" /></Button>
            <Button variant="ghost" size="sm" aria-label={`Move ${s.id} down`} disabled={!full || i === page.sections.length - 1} onClick={() => onOp({ op: "move_section", pageId, sectionId: s.id, toIndex: i + 1 })}><ArrowDown className="size-4" /></Button>
            <Button variant="ghost" size="sm" aria-label={s.visible ? `Hide ${s.id}` : `Show ${s.id}`} onClick={() => onOp({ op: "set_visibility", pageId, sectionId: s.id, visible: !s.visible })}>{s.visible ? <Eye className="size-4" /> : <EyeOff className="size-4" />}</Button>
            <Button variant="ghost" size="sm" aria-label={`Remove ${s.id}`} disabled={!full || s.kind === "hero"} onClick={() => confirm(`Remove the ${s.kind} section?`) && onOp({ op: "remove_section", pageId, sectionId: s.id })}><Trash2 className="size-4" /></Button>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex items-end gap-2">
        <Field label="Add section">{(id) => <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as SectionKind)} disabled={!full}>{Object.keys(NEW_SECTION).map((k) => <option key={k}>{k}</option>)}</Select>}</Field>
        <Button variant="secondary" disabled={!full} onClick={() => {
          const id = `${kind}-${Math.random().toString(36).slice(2, 6)}`;
          onOp({ op: "add_section", pageId, index: Math.max(0, page.sections.length - 1), section: { id, kind, variant: SECTION_VARIANTS[kind][0]!, visible: true, provenance: {}, content: NEW_SECTION[kind]!(locale) } as Section });
        }}><Plus className="size-4" aria-hidden /> Add</Button>
      </div>
    </Card>
  );
}

function AiPanel({ projectId, baseVersion, locale, credits, disabled, onApplied }: { projectId: string; baseVersion: number; locale: string; credits: number; disabled: boolean; onApplied: () => Promise<void> }) {
  const [request, setRequest] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const job = useJob(jobId);
  const proposal = job?.status === "succeeded" ? (job.result as { proposal: { summary: string; diff: { op: string; target: string; before?: unknown; after?: unknown }[]; cannotDo: string[]; rejected: { reason: string }[] }; baseVersion: number; source: string }) : null;
  const ask = async () => {
    setError(null);
    try { setJobId((await api<{ jobId: string }>(`/projects/${projectId}/ai-edits`, { json: { baseVersion, locale, request }, idem: newIdempotencyKey("aiedit") })).jobId); }
    catch (e) { setError(errorMessage(e)); }
  };
  const apply = async () => {
    setApplying(true);
    try { await api(`/projects/${projectId}/ai-edits/${jobId}/apply`, { json: {} }); setJobId(null); setRequest(""); await onApplied(); }
    catch (e) { setError(errorMessage(e)); }
    finally { setApplying(false); }
  };
  return (
    <Card title="AI edit" description={`Describe a change. You'll review it before anything is applied. ${credits} credit(s) left; each request uses 1.`}>
      <Field label="What should change?">{(id) => <Textarea id={id} value={request} onChange={(e) => setRequest(e.target.value)} maxLength={2000} placeholder='e.g. Change the headline to "Gardens for busy people" and make the colours warmer' />}</Field>
      <Button className="mt-3" onClick={ask} disabled={disabled || request.trim().length < 3 || credits < 1 || (!!jobId && !proposal && job?.status !== "failed")} loading={!!jobId && !job?.status?.match(/succeeded|failed/)}><Wand2 className="size-4" aria-hidden /> Propose changes</Button>
      {disabled && <p className="mt-2 text-xs text-zinc-500">Wait for your manual edits to save first.</p>}
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      {job?.status === "failed" && <div className="mt-3"><Alert tone="error">{job.error?.message ?? "Failed"}. The credit was refunded.</Alert></div>}
      {proposal && (
        <div className="mt-4 space-y-3">
          {proposal.source === "fixture" && <Badge tone="amber">FIXTURE provider (not AI)</Badge>}
          <p className="text-sm font-medium">{proposal.proposal.summary}</p>
          {proposal.proposal.diff.length === 0 ? <Alert tone="warn">No supported changes were proposed.</Alert> : (
            <table className="w-full text-left text-xs">
              <thead><tr className="text-zinc-500"><th className="py-1">Where</th><th>Before</th><th>After</th></tr></thead>
              <tbody>{proposal.proposal.diff.map((d, i) => <tr key={i} className="border-t border-zinc-100 align-top"><td className="py-1 pr-2 font-mono">{d.target}</td><td className="pr-2 text-red-700 line-through">{fmt(d.before)}</td><td className="text-emerald-700">{fmt(d.after)}</td></tr>)}</tbody>
            </table>
          )}
          {proposal.proposal.cannotDo.length > 0 && <Alert tone="info" title="Not possible with AI edits">{proposal.proposal.cannotDo.join("; ")}</Alert>}
          <div className="flex gap-2">
            <Button onClick={apply} loading={applying} disabled={proposal.proposal.diff.length === 0}>Apply changes</Button>
            <Button variant="secondary" onClick={() => setJobId(null)}>Discard</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
const fmt = (v: unknown) => (v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v).slice(0, 200));

function LanguagesPanel({ projectId, site, baseVersion, onOp, onDone, disabled }: { projectId: string; site: Site; baseVersion: number; onOp: (o: PatchOp) => void; onDone: () => Promise<void>; disabled: boolean }) {
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const job = useJob(jobId, async () => { setJobId(null); await onDone(); });
  const translate = async (code: string) => {
    if (!confirm(`Machine-translate all content into ${localeLabel(code)}? Uses 1 credit. Translations stay drafts until you review them.`)) return;
    try { setJobId((await api<{ jobId: string }>(`/projects/${projectId}/translate`, { json: { baseVersion, locale: code, confirmCredit: true }, idem: newIdempotencyKey("tr") })).jobId); }
    catch (e) { setError(errorMessage(e)); }
  };
  return (
    <Card title="Languages" description="A language goes live only when it's enabled and you've reviewed it.">
      {error && <Alert tone="error">{error}</Alert>}
      {job && <Alert tone="info">Translating… {job.status}</Alert>}
      <ul className="space-y-2">
        {site.locales.map((l) => (
          <li key={l.code} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 p-2 text-sm">
            <span className="flex-1 font-medium">{localeLabel(l.code)} <span className="text-zinc-400">{l.code}{l.code === site.defaultLocale ? " · default" : ""}{l.dir === "rtl" ? " · RTL" : ""}</span></span>
            <Badge tone={l.status === "reviewed" ? "green" : l.status === "draft" ? "amber" : "red"}>{l.status}</Badge>
            {l.code !== site.defaultLocale && <Button size="sm" variant="secondary" disabled={disabled || !!jobId} onClick={() => translate(l.code)}>Translate</Button>}
            {l.status !== "reviewed" && <Button size="sm" variant="secondary" onClick={() => onOp({ op: "set_locale_status", locale: l.code, status: "reviewed" })}>Mark reviewed</Button>}
            {l.code !== site.defaultLocale && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={l.enabled} onChange={(e) => onOp({ op: "set_locale_status", locale: l.code, status: l.status, enabled: e.target.checked })} /> enabled</label>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SeoPanel({ site, pageId, locale, onOp }: { site: Site; pageId: string; locale: string; onOp: (o: PatchOp) => void }) {
  const page = site.pages.find((p) => p.id === pageId)!;
  const seo = page.seo[locale] ?? page.seo[site.defaultLocale] ?? { title: "", description: "" };
  const [title, setTitle] = useState(seo.title);
  const [desc, setDesc] = useState(seo.description);
  useEffect(() => { setTitle(seo.title); setDesc(seo.description); }, [seo.title, seo.description]);
  return (
    <Card title="Search engines" description={`${page.navLabel[site.defaultLocale]} · ${localeLabel(locale)}. Preview sites are never indexed.`}>
      <div className="space-y-3">
        <Field label="Title" hint={`${title.length}/60 recommended`}>{(id, d) => <Input id={id} aria-describedby={d} value={title} maxLength={70} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Description" hint={`${desc.length}/155 recommended`}>{(id, d) => <Textarea id={id} aria-describedby={d} value={desc} maxLength={170} onChange={(e) => setDesc(e.target.value)} />}</Field>
        <div className="rounded-lg border border-zinc-200 p-3 text-sm"><p className="text-blue-800">{title || "(no title)"}</p><p className="text-xs text-zinc-600">{desc}</p></div>
        <Button onClick={() => onOp({ op: "set_seo", pageId, locale, seo: { title: title || page.id, description: desc } })} disabled={!title.trim()}>Save SEO</Button>
      </div>
    </Card>
  );
}

function HistoryPanel({ projectId, deploys, headVersion, onRollback }: { projectId: string; deploys: Deployment[]; headVersion: number; onRollback: (jobId: string) => void }) {
  const [revs, setRevs] = useState<RevMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<{ items: RevMeta[] }>(`/projects/${projectId}/revisions`).then((r) => setRevs(r.items)); }, [projectId, headVersion]);
  const deployedRevs = new Set(deploys.filter((d) => d.status === "ready").map((d) => d.revisionId));
  const rollback = async (id: string) => {
    if (!confirm("Re-publish this earlier version to your preview site? Your editing history is kept.")) return;
    try { onRollback((await api<{ jobId: string }>(`/projects/${projectId}/rollback`, { json: { revisionId: id }, idem: newIdempotencyKey("rb") })).jobId); }
    catch (e) { setError(errorMessage(e)); }
  };
  return (
    <Card title="History" description="Every save is a version. Published versions can be restored exactly.">
      {error && <Alert tone="error">{error}</Alert>}
      <h3 className="mb-1 text-xs font-semibold uppercase text-zinc-500">Publishes</h3>
      <ul className="mb-4 space-y-1 text-sm">{deploys.slice(0, 8).map((d) => <li key={d.id} className="flex items-center gap-2"><Badge tone={statusTone(d.status)}>{d.status}</Badge>{d.isRollback && <Badge tone="violet">rollback</Badge>}{d.provider === "fixture" && <Badge tone="amber">fixture</Badge>}<span className="text-xs text-zinc-500">{new Date(d.createdAt).toLocaleString()}</span>{d.url && d.status === "ready" && <a className="text-xs underline" href={d.url} target="_blank" rel="noreferrer">open</a>}{d.failure && <span className="text-xs text-red-700">{d.failure.message}</span>}</li>)}</ul>
      <h3 className="mb-1 text-xs font-semibold uppercase text-zinc-500">Versions</h3>
      {!revs ? <Spinner /> : (
        <ul className="max-h-80 space-y-1 overflow-y-auto text-sm">{revs.map((r) => (
          <li key={r.id} className="flex items-center gap-2"><span className="w-10 font-mono text-xs">v{r.version}</span><Badge>{r.source}</Badge><span className="flex-1 text-xs text-zinc-500">{new Date(r.createdAt).toLocaleString()}</span>
            {deployedRevs.has(r.id) && r.version !== headVersion && <Button size="sm" variant="secondary" onClick={() => rollback(r.id)}>Restore</Button>}
          </li>
        ))}</ul>
      )}
    </Card>
  );
}

export type { Entitlements };
