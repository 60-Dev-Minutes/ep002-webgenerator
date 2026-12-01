import type { APIRequestContext, BrowserContext } from "@playwright/test";

/** Local-only sign-in: request a magic link, read it from the dev outbox, open it in the browser context. */
export async function signIn(request: APIRequestContext, context: BrowserContext, baseURL: string, email: string) {
  const origin = { Origin: baseURL };
  await request.post("/api/v1/dev/seed-flags", { headers: origin });
  const r = await request.post("/api/auth/sign-in/magic-link", { headers: origin, data: { email, callbackURL: "/projects" } });
  if (!r.ok()) throw new Error(`magic link failed ${r.status()}`);
  const outbox = (await (await request.get("/api/v1/dev/outbox")).json()) as { items: { to: string; text: string }[] };
  const link = outbox.items.reverse().find((m) => m.to === email)!.text.match(/https?:\/\/\S+/)![0];
  const page = await context.newPage();
  await page.goto(link);
  return page;
}
