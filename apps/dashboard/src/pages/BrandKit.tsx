import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Download } from "lucide-react";
import { api, errorMessage } from "../api.js";
import { Alert, Badge, Button, Card, Spinner } from "../components/ui.js";
import { useProject } from "./Project.js";

interface Manifest {
  concept: string;
  palette: { name: string; hex: string; rgb: number[]; contrastOnWhite: number }[];
  fonts: { role: string; family: string; licence: string; url: string }[];
  files: { path: string; mime: string; bytes: number; description: string; vector: boolean }[];
  limitations: string[];
  placeholders: string[];
}
interface Kit { status: string; manifest: Manifest | null; download: "commercial" | "evaluation" | null; createdAt?: string }

export function BrandKit() {
  const { project } = useProject();
  const [kit, setKit] = useState<Kit | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<Kit>(`/projects/${project.id}/brand-kit`).then(setKit).catch((e) => setError(errorMessage(e))); }, [project.id]);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!kit) return <Spinner />;
  if (kit.status !== "ready" || !kit.manifest) return <Alert tone="info">Your brand kit is created together with the website. Pick a concept to build it.</Alert>;
  const m = kit.manifest;
  const file = (p: string) => `/api/v1/projects/${project.id}/brand-kit/files/${p}`;
  const images = m.files.filter((f) => f.mime === "image/png" && !f.path.startsWith("favicon/favicon-32") && !f.path.startsWith("email/"));
  return (
    <div className="space-y-6">
      <Card title={`Brand kit: ${m.concept}`} description="Everything below is included in the download. Viewing is free on every plan." actions={
        kit.download ? (
          <a href={`/api/v1/projects/${project.id}/brand-kit/download`} className="inline-flex h-10 items-center gap-2 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-800"><Download className="size-4" aria-hidden /> Download ZIP{kit.download === "evaluation" ? " (evaluation licence)" : ""}</a>
        ) : <Link to="/billing"><Button variant="secondary">Unlock download</Button></Link>
      }>
        {kit.download === "evaluation" && <Alert tone="warn">Sponsored kits use an evaluation licence: fine for trying things out, not for commercial use until you upgrade.</Alert>}
        {m.limitations.length > 0 && <div className="mt-3"><Alert tone="info" title="Limitations">{m.limitations.map((l) => <p key={l}>{l}</p>)}</Alert></div>}
        {m.placeholders.length > 0 && <p className="mt-3 text-xs text-zinc-500">Placeholders to personalise: {m.placeholders.join(", ")}</p>}
      </Card>

      <Card title="Colours">
        <ul className="grid gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {m.palette.map((c) => (
            <li key={c.name} className="text-xs">
              <div className="mb-1 h-16 rounded-lg border border-zinc-200" style={{ background: c.hex }} />
              <p className="font-semibold capitalize">{c.name}</p>
              <p className="font-mono">{c.hex}</p>
              <p className="text-zinc-500">RGB {c.rgb.join(" ")} · {c.contrastOnWhite}:1 on white</p>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Typography">
        <ul className="space-y-1 text-sm">{m.fonts.map((f) => <li key={f.role}><span className="capitalize text-zinc-500">{f.role}:</span> <span style={{ fontFamily: f.family }} className="text-lg">{f.family}</span> <a className="text-xs underline" href={f.url} target="_blank" rel="noreferrer">{f.licence}</a></li>)}</ul>
      </Card>

      <Card title="Logos, icons and social images">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {images.map((f) => (
            <li key={f.path} className="overflow-hidden rounded-lg border border-zinc-200">
              <div className={`grid h-36 place-items-center p-3 ${f.path.includes("dark") || f.path.includes("mono-white") ? "bg-zinc-900" : "bg-[repeating-conic-gradient(#f4f4f5_0_25%,#fff_0_50%)] bg-[length:16px_16px]"}`}>
                <img src={file(f.path)} alt={f.description} className="h-28 w-auto max-w-full object-contain" loading="lazy" />
              </div>
              <p className="p-2 text-xs text-zinc-600">{f.description}</p>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Print, email and guidelines">
        <ul className="divide-y divide-zinc-100 text-sm">
          {m.files.filter((f) => !f.mime.startsWith("image/")).map((f) => (
            <li key={f.path} className="flex items-center gap-3 py-2">
              <span className="flex-1">{f.description}</span>
              {f.vector && <Badge tone="green">vector</Badge>}
              <span className="text-xs text-zinc-500">{Math.ceil(f.bytes / 1024)} KB</span>
              <a className="text-xs underline" href={`${file(f.path)}${f.mime === "application/pdf" ? "" : "?download=1"}`} target="_blank" rel="noreferrer">view</a>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
