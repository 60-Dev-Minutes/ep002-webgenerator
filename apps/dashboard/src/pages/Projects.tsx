import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Plus } from "lucide-react";
import { api, errorMessage, type Project } from "../api.js";
import { Alert, Badge, Button, Card, Field, Input, Spinner, statusTone } from "../components/ui.js";

export function Projects() {
  const [items, setItems] = useState<Project[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nav = useNavigate();
  useEffect(() => {
    api<{ items: Project[] }>("/projects").then((r) => setItems(r.items)).catch((e) => setError(errorMessage(e)));
  }, []);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const p = await api<Project>("/projects", { json: { name } });
      nav(`/projects/${p.id}/questionnaire`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Your projects</h1>
        <p className="text-sm text-zinc-500">Each project is one business: questionnaire → three concepts → website, brand kit and hosting.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <Card title="Start a new project">
        <form onSubmit={create} className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <Field label="Business or project name" required>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Kōwhai Garden Studio" />}</Field>
          </div>
          <Button type="submit" loading={busy} disabled={!name.trim()}><Plus className="size-4" aria-hidden /> Create project</Button>
        </form>
      </Card>
      {!items ? <Spinner /> : items.length === 0 ? (
        <p className="text-sm text-zinc-500">No projects yet.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((p) => (
            <li key={p.id}>
              <Link to={`/projects/${p.id}`} className="block rounded-xl border border-zinc-200 bg-white p-5 shadow-sm hover:border-zinc-400">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold">{p.name}</h2>
                  <Badge tone={statusTone(p.status)}>{p.status.replace(/_/g, " ")}</Badge>
                </div>
                <p className="mt-2 text-xs text-zinc-500">Updated {new Date(p.updatedAt).toLocaleString()}</p>
                {p.expiresAt && <p className="mt-1 text-xs text-amber-700">Preview expires {new Date(p.expiresAt).toLocaleDateString()}</p>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
