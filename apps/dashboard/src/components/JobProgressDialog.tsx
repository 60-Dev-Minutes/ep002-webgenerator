import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Circle, Loader2, X, AlertTriangle } from "lucide-react";
import type { JobView } from "../api.js";
import { Button } from "./ui.js";

/**
 * Modal progress for long generation jobs (concepts, build). The server reports a coarse, monotonic
 * `progress.stage`/`pct`; this component maps stages to plain-language steps and eases the bar between
 * reported points so it keeps moving during long AI calls and certificate waits.
 */

interface StageDef { key: string; label: string; detail?: string; pct: number; expectSec: number }

const localeName = (l: string) => {
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(l) ?? l; } catch { return l; }
};

export function stagesFor(kind: string, locales: string[] = []): StageDef[] {
  if (kind === "concepts") {
    return [
      { key: "queued", label: "Starting", pct: 3, expectSec: 5 },
      { key: "concepts", label: "Designing three directions", detail: "Claude reads your answers and proposes three distinct looks", pct: 10, expectSec: 60 },
      { key: "mockups", label: "Drawing the mockups", pct: 85, expectSec: 5 },
    ];
  }
  return [
    { key: "queued", label: "Starting", pct: 3, expectSec: 5 },
    { key: "content", label: "Writing your website content", detail: "Every page, written from your questionnaire answers", pct: 10, expectSec: 100 },
    { key: "assets", label: "Preparing images and laying out pages", pct: 35, expectSec: 8 },
    ...locales.map((l, i) => ({ key: `translate_${l}`, label: `Translating into ${localeName(l)}`, pct: 45 + i * 10, expectSec: 45 })),
    { key: "brand_kit", label: "Creating your brand kit", detail: "Logos, colours, business card, email signature and guidelines", pct: 70, expectSec: 20 },
    { key: "publish", label: "Publishing your preview website", pct: 80, expectSec: 20 },
    { key: "verify", label: "Checking the preview is live", detail: "A new site needs a security certificate. This step can take a few minutes.", pct: 88, expectSec: 120 },
  ];
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function JobProgressDialog({ job, kind, title, subtitle, locales, typical, onHide, onCancel, onClose }: {
  job: JobView | null;
  kind: "concepts" | "build";
  title: string;
  subtitle?: string;
  /** Extra (non-default) site locales, for build translation steps. */
  locales?: string[];
  typical: string;
  onHide: () => void;
  onCancel: () => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const stages = useMemo(() => stagesFor(kind, locales), [kind, locales]);
  const [now, setNow] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState(false);
  const stageSince = useRef<{ key: string; at: number }>({ key: "", at: Date.now() });

  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close(); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);

  const status = job?.status ?? "queued";
  const finished = status === "succeeded";
  const failed = status === "failed" || status === "cancelled";
  const reported = job?.progress?.stage ?? (status === "running" ? stages[1]!.key : "queued");
  const normalized = reported === "deploy" ? "publish" : reported;
  let idx = stages.findIndex((s) => s.key === normalized);
  if (idx < 0) idx = stages.reduce((best, s, i) => (s.pct <= (job?.progress?.pct ?? 0) ? i : best), 0);
  if (stageSince.current.key !== stages[idx]!.key) stageSince.current = { key: stages[idx]!.key, at: Date.now() };

  // Ease from this stage's start towards the next stage's start (never reaching it) based on time in stage.
  const cur = stages[idx]!;
  const next = stages[idx + 1]?.pct ?? 99;
  const inStage = (now - stageSince.current.at) / 1000;
  const eased = Math.max(cur.pct, job?.progress?.pct ?? 0) + (next - Math.max(cur.pct, job?.progress?.pct ?? 0)) * 0.9 * (1 - Math.exp(-inStage / cur.expectSec));
  const value = finished ? 100 : Math.min(99, eased);
  const started = job?.createdAt ? Date.parse(job.createdAt) : NaN;
  const elapsed = Number.isFinite(started) ? Math.max(0, (now - started) / 1000) : null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="jp-title"
      aria-describedby="jp-sub"
      onCancel={(e) => { e.preventDefault(); if (finished || failed) onClose(); else onHide(); }}
      className="m-auto w-[min(560px,calc(100vw-2rem))] rounded-2xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-zinc-950/55 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-6 pb-4 pt-5">
        <div>
          <h2 id="jp-title" className="text-lg font-semibold">{finished ? (kind === "build" ? "Your website is ready" : "Your concepts are ready") : failed ? (status === "cancelled" ? "Cancelled" : "Something went wrong") : title}</h2>
          <p id="jp-sub" className="mt-0.5 text-sm text-zinc-500">{subtitle}</p>
        </div>
        {!finished && !failed && (
          <button onClick={onHide} className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Hide progress and keep working"><X className="size-4" aria-hidden /></button>
        )}
      </div>

      <div className="space-y-5 px-6 py-5">
        <div>
          <div className="mb-1.5 flex items-baseline justify-between text-sm">
            <span className="font-medium" aria-live="polite">{finished ? "Done" : failed ? "Stopped" : cur.label}</span>
            <span className="tabular-nums text-zinc-500">{Math.round(value)}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-zinc-200" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} aria-label="Overall progress">
            <div className={`h-full rounded-full transition-[width] duration-500 ease-out ${failed ? "bg-red-500" : finished ? "bg-emerald-600" : "bg-zinc-900"}`} style={{ width: `${Math.max(2, value)}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            {elapsed !== null && <span className="tabular-nums">{fmt(elapsed)} elapsed</span>}
            {!finished && !failed && <> · {typical}</>}
          </p>
        </div>

        <ol className="space-y-2.5" aria-label="Steps">
          {stages.slice(1).map((s, i0) => {
            const i = i0 + 1;
            const state = finished || i < idx ? "done" : i === idx ? (failed ? "failed" : "active") : "todo";
            return (
              <li key={s.key} className="flex gap-3" aria-current={state === "active" ? "step" : undefined}>
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center">
                  {state === "done" && <span className="grid size-5 place-items-center rounded-full bg-emerald-600 text-white"><Check className="size-3.5" aria-hidden /></span>}
                  {state === "active" && <Loader2 className="size-5 animate-spin text-zinc-900" aria-hidden />}
                  {state === "failed" && <AlertTriangle className="size-5 text-red-600" aria-hidden />}
                  {state === "todo" && <Circle className="size-4 text-zinc-300" aria-hidden />}
                </span>
                <div className="min-w-0">
                  <p className={`text-sm ${state === "todo" ? "text-zinc-400" : "font-medium"}`}>
                    {s.label}<span className="sr-only"> ({state === "todo" ? "pending" : state})</span>
                    {s.key === "verify" && state === "active" && (job?.progress?.attempt ?? 0) > 1 && <span className="ml-1 font-normal text-zinc-500">(check {job?.progress?.attempt})</span>}
                  </p>
                  {s.detail && state === "active" && <p className="text-xs text-zinc-500">{s.detail}</p>}
                </div>
              </li>
            );
          })}
        </ol>

        {failed && job?.error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            {job.error.message}. Any credit used has been refunded, so you can try again.
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 bg-zinc-50 px-6 py-3.5">
        {finished || failed ? (
          <>
            <span className="text-xs text-zinc-500">{finished && kind === "build" ? "Opening the editor…" : ""}</span>
            <Button onClick={onClose} autoFocus>{finished && kind === "build" ? "Open the editor" : "Close"}</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" size="sm" loading={cancelling} onClick={async () => {
              if (!confirm(kind === "build" ? "Stop building this website? Any credit used is refunded." : "Stop generating concepts? Any credit used is refunded.")) return;
              setCancelling(true);
              try { await onCancel(); } finally { setCancelling(false); }
            }}>Cancel</Button>
            <Button variant="secondary" size="sm" onClick={onHide} autoFocus>Keep working in the background</Button>
          </>
        )}
      </div>
    </dialog>
  );
}
