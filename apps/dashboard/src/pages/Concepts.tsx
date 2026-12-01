import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Check, Monitor, Smartphone, RefreshCw } from "lucide-react";
import type { ConceptBrief, QuestionnaireDraft } from "@siteforge/contracts";
import { renderConceptSvg, effectivePalette } from "@siteforge/renderer";
import { FONT_FAMILIES } from "@siteforge/contracts";
import { api, ApiError, errorMessage, newIdempotencyKey } from "../api.js";
import { Alert, Badge, Button, Card, Progress, Spinner } from "../components/ui.js";
import { useJob, useProject } from "./Project.js";

interface ConceptItem { id: string; batchId: string; ordinal: number; brief: ConceptBrief; source: "ai" | "fixture"; current: boolean; createdAt: string }
interface JobSummary { id: string; kind: string; status: string; error: { code: string; message: string } | null }

export function Concepts() {
  const { project, reload } = useProject();
  const nav = useNavigate();
  const [concepts, setConcepts] = useState<ConceptItem[] | null>(null);
  const [q, setQ] = useState<QuestionnaireDraft>({});
  const [activeJob, setActiveJob] = useState<string | null>(null);
  const [lastFailed, setLastFailed] = useState<JobSummary | null>(null);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [error, setError] = useState<string | null>(null);
  const [selecting, setSelecting] = useState<string | null>(null);

  const load = async () => {
    const [c, jobs, qq] = await Promise.all([
      api<{ items: ConceptItem[] }>(`/projects/${project.id}/concepts`),
      api<{ items: JobSummary[] }>(`/projects/${project.id}/jobs`),
      api<{ data: QuestionnaireDraft }>(`/projects/${project.id}/questionnaire`),
    ]);
    setConcepts(c.items);
    setQ(qq.data);
    const running = jobs.items.find((j) => ["queued", "running", "waiting"].includes(j.status));
    setActiveJob(running?.id ?? null);
    const latest = jobs.items[0];
    setLastFailed(latest && latest.status === "failed" ? latest : null);
  };
  useEffect(() => void load().catch((e) => setError(errorMessage(e))), [project.id]);

  const job = useJob(activeJob, async (j) => {
    setActiveJob(null);
    await reload();
    if (j.kind === "build" && j.status === "succeeded") nav(`/projects/${project.id}/site`);
    else await load();
  });

  const current = useMemo(() => (concepts ?? []).filter((c) => c.current).slice(0, 3), [concepts]);
  const older = useMemo(() => (concepts ?? []).filter((c) => !c.current), [concepts]);

  const select = async (c: ConceptItem, confirmCredit = false) => {
    setSelecting(c.id);
    setError(null);
    try {
      const r = await api<{ jobId: string }>(`/projects/${project.id}/concepts/${c.id}/select`, { json: { confirmCredit }, idem: newIdempotencyKey("build") });
      setActiveJob(r.jobId);
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "ENTITLEMENT_REQUIRED" && !confirmCredit && confirm(e.message)) return select(c, true);
      setError(errorMessage(e));
    } finally {
      setSelecting(null);
    }
  };
  const regenerate = async () => {
    if (!confirm("Generate three new concepts? This uses 1 credit.")) return;
    try {
      const r = await api<{ jobId: string }>(`/projects/${project.id}/concept-jobs`, { json: { confirmCredit: true }, idem: newIdempotencyKey("concepts") });
      setActiveJob(r.jobId);
    } catch (e) { setError(errorMessage(e)); }
  };

  if (!concepts) return <Spinner />;
  return (
    <div className="space-y-6">
      {error && <Alert tone="error">{error}</Alert>}
      {lastFailed && !activeJob && <Alert tone="error" title={`The last ${lastFailed.kind} job failed`}>{lastFailed.error?.message ?? "Unknown error"}. Any credit it used was refunded. You can try again.</Alert>}
      {activeJob && (
        <Card title={job?.kind === "build" ? "Building your website and brand kit" : "Designing three concepts"} description={job?.kind === "build" ? "Writing content, translating, creating your brand kit and publishing a preview. This can take several minutes; you can leave this page." : "Usually 1–3 minutes."}>
          <Progress value={job?.progress?.pct ?? (job?.status === "running" ? 15 : 5)} label={(job?.progress?.stage ?? job?.status ?? "queued").replace(/_/g, " ")} />
          {job?.steps && job.steps.length > 0 && (
            <ol className="mt-4 grid gap-1 text-sm sm:grid-cols-2">
              {job.steps.map((s) => <li key={s.step} className="flex items-center gap-2"><Badge tone={s.status === "succeeded" ? "green" : s.status === "failed" ? "red" : "blue"}>{s.status}</Badge> {s.step.replace(/_/g, " ")}{s.attempts > 1 ? ` (attempt ${s.attempts})` : ""}</li>)}
            </ol>
          )}
          <Button variant="ghost" size="sm" className="mt-3" onClick={async () => { await api(`/jobs/${activeJob}/cancel`, { json: {} }); setActiveJob(null); await load(); }}>Cancel</Button>
        </Card>
      )}

      {current.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Pick a direction</h2>
              <p className="text-sm text-zinc-500">These are static design concepts, not live websites. Only the one you pick gets built.</p>
            </div>
            <div className="flex gap-2">
              <div role="group" aria-label="Viewport" className="flex rounded-lg border border-zinc-300 bg-white p-0.5">
                <button aria-pressed={viewport === "desktop"} onClick={() => setViewport("desktop")} className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-sm ${viewport === "desktop" ? "bg-zinc-900 text-white" : ""}`}><Monitor className="size-4" aria-hidden /> Desktop</button>
                <button aria-pressed={viewport === "mobile"} onClick={() => setViewport("mobile")} className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-sm ${viewport === "mobile" ? "bg-zinc-900 text-white" : ""}`}><Smartphone className="size-4" aria-hidden /> Mobile</button>
              </div>
              <Button variant="secondary" onClick={regenerate} disabled={!!activeJob}><RefreshCw className="size-4" aria-hidden /> New concepts</Button>
            </div>
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            {current.map((c) => <ConceptCard key={c.id} c={c} q={q} viewport={viewport} selected={project.selectedConceptId === c.id} onSelect={() => select(c)} busy={selecting === c.id} disabled={!!activeJob} />)}
          </div>
        </>
      )}
      {current.length === 0 && !activeJob && <Alert tone="info">No concepts yet. Finish the questionnaire and generate concepts.</Alert>}
      {older.length > 0 && <p className="text-xs text-zinc-500">{older.length} older concepts from previous questionnaire versions are kept for reference and can't be built.</p>}
    </div>
  );
}

function ConceptCard({ c, q, viewport, selected, onSelect, busy, disabled }: { c: ConceptItem; q: QuestionnaireDraft; viewport: "desktop" | "mobile"; selected: boolean; onSelect: () => void; busy: boolean; disabled: boolean }) {
  // Rendered locally from the validated brief by the same trusted renderer the server uses (all text escaped).
  const svg = useMemo(
    () => renderConceptSvg({ brief: c.brief, businessName: q.businessName ?? "Your business", services: (q.productsServices ?? []).map((s) => s.name), ctaLabel: q.ctaType === "call" ? "Call us" : "Get in touch", label: `Concept ${c.ordinal} of 3` }, viewport),
    [c, q, viewport],
  );
  const p = effectivePalette(c.brief.theme);
  return (
    <article className={`overflow-hidden rounded-xl border bg-white shadow-sm ${selected ? "border-zinc-900 ring-2 ring-zinc-900" : "border-zinc-200"}`} aria-labelledby={`${c.id}-t`}>
      <div className={`concept-svg max-h-[560px] overflow-y-auto border-b border-zinc-100 bg-zinc-100 ${viewport === "mobile" ? "px-16 py-4" : ""}`} dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 id={`${c.id}-t`} className="font-semibold">{c.ordinal}. {c.brief.name}</h3>
          {c.source === "fixture" && <Badge tone="amber">FIXTURE (not AI)</Badge>}
        </div>
        <p className="text-sm text-zinc-600">{c.brief.rationale}</p>
        <div className="flex gap-1.5" aria-label="Palette">{(["primary", "secondary", "accent", "background", "text"] as const).map((k) => <span key={k} title={`${k} ${p[k]}`} className="size-6 rounded-full border border-zinc-200" style={{ background: p[k] }} />)}</div>
        <p className="text-xs text-zinc-500">Type: {FONT_FAMILIES[c.brief.theme.fonts.heading].name} / {FONT_FAMILIES[c.brief.theme.fonts.body].name} · Layout: {c.brief.family.replace("-", " ")}, {c.brief.theme.heroLayout} hero</p>
        <Button className="w-full" variant={selected ? "secondary" : "primary"} onClick={onSelect} loading={busy} disabled={disabled}>
          {selected ? <><Check className="size-4" aria-hidden /> Selected</> : "Build this concept"}
        </Button>
      </div>
    </article>
  );
}
