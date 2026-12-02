import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Check, Monitor, Smartphone, RefreshCw } from "lucide-react";
import type { ConceptBrief, QuestionnaireDraft } from "@siteforge/contracts";
import { renderConceptSvg, effectivePalette } from "@siteforge/renderer";
import { FONT_FAMILIES } from "@siteforge/contracts";
import { api, ApiError, errorMessage, newIdempotencyKey, type JobView } from "../api.js";
import { Alert, Badge, Button, Progress, Spinner } from "../components/ui.js";
import { JobProgressDialog } from "../components/JobProgressDialog.js";
import { useJob, useProject } from "./Project.js";

interface ConceptItem { id: string; batchId: string; ordinal: number; brief: ConceptBrief; source: "ai" | "fixture"; current: boolean; createdAt: string }
interface JobSummary { id: string; kind: string; status: string; error: { code: string; message: string } | null }

export function Concepts() {
  const { project, reload } = useProject();
  const nav = useNavigate();
  const [concepts, setConcepts] = useState<ConceptItem[] | null>(null);
  const [q, setQ] = useState<QuestionnaireDraft>({});
  const [activeJob, setActiveJob] = useState<string | null>(null);
  const [activeKind, setActiveKind] = useState<"concepts" | "build">("concepts");
  const [buildingName, setBuildingName] = useState<string | null>(null);
  // The progress modal can be hidden ("keep working") and stays open after the job ends to show the outcome.
  const [hiddenJob, setHiddenJob] = useState<string | null>(null);
  const hiddenRef = useRef<string | null>(null);
  hiddenRef.current = hiddenJob;
  const [endedJob, setEndedJob] = useState<JobView | null>(null);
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
    const running = jobs.items.find((j) => ["queued", "running", "waiting"].includes(j.status) && (j.kind === "build" || j.kind === "concepts"));
    setActiveJob(running?.id ?? null);
    if (running) setActiveKind(running.kind as "concepts" | "build");
    const latest = jobs.items[0];
    setLastFailed(latest && latest.status === "failed" ? latest : null);
  };
  useEffect(() => void load().catch((e) => setError(errorMessage(e))), [project.id]);

  const polled = useJob(activeJob, async (j) => {
    setActiveJob(null);
    await reload();
    const wasHidden = hiddenRef.current === j.id;
    if (j.kind === "build" && j.status === "succeeded") {
      if (wasHidden) return nav(`/projects/${project.id}/site`);
      setEndedJob(j);
      setTimeout(() => nav(`/projects/${project.id}/site`), 1600);
      return;
    }
    if (j.status !== "succeeded" && !wasHidden) setEndedJob(j);
    await load();
  });
  const job = polled && polled.id === activeJob ? polled : null;

  const current = useMemo(() => (concepts ?? []).filter((c) => c.current).slice(0, 3), [concepts]);
  const older = useMemo(() => (concepts ?? []).filter((c) => !c.current), [concepts]);

  const select = async (c: ConceptItem, confirmCredit = false) => {
    setSelecting(c.id);
    setError(null);
    try {
      const r = await api<{ jobId: string }>(`/projects/${project.id}/concepts/${c.id}/select`, { json: { confirmCredit }, idem: newIdempotencyKey("build") });
      setBuildingName(c.brief.name);
      setActiveKind("build");
      setHiddenJob(null);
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
      setActiveKind("concepts");
      setHiddenJob(null);
      setActiveJob(r.jobId);
    } catch (e) { setError(errorMessage(e)); }
  };

  if (!concepts) return <Spinner />;
  return (
    <div className="space-y-6">
      {error && <Alert tone="error">{error}</Alert>}
      {lastFailed && !activeJob && <Alert tone="error" title={`The last ${lastFailed.kind} job failed`}>{lastFailed.error?.message ?? "Unknown error"}. Any credit it used was refunded. You can try again.</Alert>}
      {activeJob && hiddenJob === activeJob && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-zinc-200 bg-white px-5 py-3.5 shadow-sm" role="status">
          <div className="min-w-[200px] flex-1">
            <Progress value={job?.progress?.pct ?? 5} label={activeKind === "build" ? `Building ${buildingName ?? "your website"}` : "Designing three concepts"} />
          </div>
          <Button variant="secondary" size="sm" onClick={() => setHiddenJob(null)}>Show progress</Button>
        </div>
      )}
      {((activeJob && hiddenJob !== activeJob) || endedJob) && (
        <JobProgressDialog
          key={endedJob?.id ?? activeJob ?? ""}
          job={endedJob ?? job}
          kind={endedJob ? (endedJob.kind === "build" ? "build" : "concepts") : activeKind}
          title={activeKind === "build" ? "Building your website" : "Designing your concepts"}
          subtitle={(() => { const name = buildingName ?? current.find((c) => c.id === project.selectedConceptId)?.brief.name; return [q.businessName, activeKind === "build" && name ? `concept "${name}"` : null].filter(Boolean).join(" · ") || undefined; })()}
          locales={(q.locales ?? []).filter((l) => l !== q.defaultLocale)}
          typical={activeKind === "build" ? "usually about 4 minutes. You can keep working or leave this page." : "usually under a minute."}
          onHide={() => setHiddenJob(activeJob)}
          onCancel={async () => { if (activeJob) await api(`/jobs/${activeJob}/cancel`, { json: {} }); setActiveJob(null); setEndedJob(null); await load(); }}
          onClose={() => { const e = endedJob; setEndedJob(null); if (e?.kind === "build" && e.status === "succeeded") nav(`/projects/${project.id}/site`); }}
        />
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
