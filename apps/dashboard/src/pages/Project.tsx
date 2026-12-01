import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useParams } from "react-router";
import { ClipboardList, Palette, Hammer, PencilRuler, Stamp, Globe } from "lucide-react";
import { api, errorMessage, type Project, type JobView } from "../api.js";
import { Alert, Badge, Spinner, statusTone } from "../components/ui.js";
import { Questionnaire } from "./Questionnaire.js";
import { Concepts } from "./Concepts.js";
import { Editor } from "./Editor.js";
import { BrandKit } from "./BrandKit.js";
import { Publish } from "./Publish.js";

interface Ctx { project: Project; reload: () => Promise<void> }
const ProjectCtx = createContext<Ctx | null>(null);
export const useProject = () => useContext(ProjectCtx)!;

/** Poll a job with backoff until it finishes. */
export function useJob(jobId: string | null, onDone?: (j: JobView) => void) {
  const [job, setJob] = useState<JobView | null>(null);
  useEffect(() => {
    if (!jobId) return;
    let stop = false;
    let delay = 1500;
    const tick = async () => {
      try {
        const j = await api<JobView>(`/jobs/${jobId}`);
        if (stop) return;
        setJob(j);
        if (["succeeded", "failed", "cancelled"].includes(j.status)) { onDone?.(j); return; }
      } catch { /* transient: keep polling */ }
      delay = Math.min(delay * 1.3, 8000);
      if (!stop) setTimeout(tick, delay);
    };
    void tick();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);
  return job;
}

export function ProjectLayout() {
  const { id } = useParams();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try { setProject(await api<Project>(`/projects/${id}`)); } catch (e) { setError(errorMessage(e)); }
  }, [id]);
  useEffect(() => void reload(), [reload]);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!project) return <Spinner />;
  const hasSite = project.headRevisionVersion > 0;
  const steps = [
    { to: "questionnaire", label: "1. Questionnaire", Icon: ClipboardList, enabled: true },
    { to: "concepts", label: "2. Concepts", Icon: Palette, enabled: project.status !== "draft" || !!project.selectedConceptId },
    { to: "site", label: "3. Website & CMS", Icon: PencilRuler, enabled: hasSite },
    { to: "brand", label: "4. Brand kit", Icon: Stamp, enabled: hasSite },
    { to: "publish", label: "5. Publish & domain", Icon: Globe, enabled: hasSite },
  ];
  const home = hasSite ? "site" : project.status === "draft" ? "questionnaire" : "concepts";
  return (
    <ProjectCtx.Provider value={{ project, reload }}>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{project.name}</h1>
        <Badge tone={statusTone(project.status)}>{project.status.replace(/_/g, " ")}</Badge>
        {project.status === "building" && <Badge tone="blue"><Hammer className="mr-1 size-3" aria-hidden /> building</Badge>}
      </div>
      <nav aria-label="Project steps" className="mb-6 flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-white p-1">
        {steps.map(({ to, label, Icon, enabled }) =>
          enabled ? (
            <NavLink key={to} to={`/projects/${project.id}/${to}`} className={({ isActive }) => `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-zinc-900 text-white" : "text-zinc-700 hover:bg-zinc-100"}`}>
              <Icon className="size-4" aria-hidden /> {label}
            </NavLink>
          ) : (
            <span key={to} className="flex cursor-not-allowed items-center gap-2 rounded-lg px-3 py-2 text-sm text-zinc-400" aria-disabled="true"><Icon className="size-4" aria-hidden /> {label}</span>
          ),
        )}
      </nav>
      <Routes>
        <Route index element={<Navigate to={home} replace />} />
        <Route path="questionnaire" element={<Questionnaire />} />
        <Route path="concepts" element={<Concepts />} />
        <Route path="site" element={<Editor />} />
        <Route path="brand" element={<BrandKit />} />
        <Route path="publish" element={<Publish />} />
      </Routes>
    </ProjectCtx.Provider>
  );
}
